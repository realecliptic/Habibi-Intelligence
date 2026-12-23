import { createHash, hkdfSync, randomBytes } from 'node:crypto';
import { CALENDAR_PROVIDERS, CALENDAR_SCOPES } from '../../src/calendar-contract.ts';
import { seal, unseal } from '../provider-credentials.mjs';
import { transaction, WorkspaceError } from '../storage.mjs';
import { CalendarApiError } from './google.mjs';
import { validZone } from './time.mjs';

const STATE_LIFETIME = 10 * 60_000;
const LIST_AGE = 60_000;
const VAULT = 'calendar';
const hash = (value) => createHash('sha256').update(value).digest('hex');
const fail = (status, code) => { throw new WorkspaceError(status, code); };

/** Google's answers in the terms the app explains to members. */
export function calendarError(error) {
  if (!(error instanceof CalendarApiError)) return error;
  const { status, reason } = error;
  const [answer, code] = status === 401 ? [409, 'calendar_reconnect']
    : status === 429 || (status === 403 && /rateLimit|quota/iu.test(reason)) ? [429, 'calendar_busy']
    : status === 403 ? [403, 'calendar_forbidden']
    : status === 404 || status === 410 ? [404, 'calendar_event_missing']
    : status === 412 ? [409, 'calendar_event_changed']
    : status === 400 ? [422, 'calendar_rejected'] : [409, 'calendar_unavailable'];
  return new WorkspaceError(answer, code);
}

export function createConnections(db, google, usageKey) {
  const vaultKey = Buffer.from(hkdfSync('sha256', Buffer.from(usageKey, 'hex'), Buffer.alloc(0), 'habibi-calendar-tokens-v1', 32));
  const access = new Map();
  const refreshing = new Map();
  const lists = new Map();

  const row = (owner) => db.prepare('SELECT * FROM calendar_connections WHERE owner = ?').get(owner);
  const settingsOf = (connection) => ({ calendars: {}, providers: [], ...JSON.parse(connection.settings) });
  const forget = (owner) => { access.delete(owner); refreshing.delete(owner); lists.delete(owner); };
  const open = (connection) => {
    try { return unseal(connection.refresh_token, vaultKey, connection.owner, VAULT); } catch { return fail(409, 'calendar_reconnect'); }
  };

  /** Google no longer accepts the grant. The member's choices stay for when they connect again. */
  function expire(owner, sealed) {
    const { changes } = db.prepare('UPDATE calendar_connections SET refresh_token = NULL WHERE owner = ? AND refresh_token = ?').run(owner, sealed);
    if (changes) forget(owner);
  }

  function current(owner) {
    const connection = row(owner);
    if (!connection) fail(409, 'calendar_not_connected');
    if (!connection.refresh_token) fail(409, 'calendar_reconnect');
    return connection;
  }

  async function accessToken(owner) {
    const connection = current(owner);
    const held = access.get(owner);
    if (held?.sealed === connection.refresh_token && held.expires > Date.now()) return held;
    const pending = refreshing.get(owner);
    if (pending?.sealed === connection.refresh_token) return pending.promise;
    const sealed = connection.refresh_token;
    const promise = (async () => {
      try {
        const fresh = await google.refresh(open(connection));
        // Disconnecting or reconnecting while this was on its way wins.
        if (row(owner)?.refresh_token !== sealed) fail(409, 'calendar_reconnect');
        const token = { value: fresh.access, expires: fresh.expires, sealed };
        access.set(owner, token);
        return token;
      } catch (error) {
        if (error instanceof CalendarApiError && error.reason === 'invalid_grant') {
          expire(owner, sealed);
          fail(409, 'calendar_reconnect');
        }
        throw error;
      } finally {
        if (refreshing.get(owner)?.sealed === sealed) refreshing.delete(owner);
      }
    })();
    refreshing.set(owner, { sealed, promise });
    return promise;
  }

  /** One authorised request. A rejected access token is replaced once, which Google allows because nothing was done. */
  async function call(owner, method, path, options) {
    for (let attempt = 0; ; attempt += 1) {
      const token = await accessToken(owner);
      try {
        const result = await google.request(token.value, method, path, options);
        db.prepare('UPDATE calendar_connections SET last_sync = ? WHERE owner = ? AND refresh_token = ?')
          .run(new Date().toISOString(), owner, token.sealed);
        return result;
      } catch (error) {
        if (!(error instanceof CalendarApiError) || error.status !== 401) throw error;
        access.delete(owner);
        if (attempt) { expire(owner, token.sealed); throw error; }
      }
    }
  }

  const chosen = (item, saved) => {
    const own = item.accessRole === 'owner' && (item.primary === true || item.selected === true);
    const enabled = saved?.enabled ?? own;
    return { enabled, ai: enabled && (saved?.ai ?? own) };
  };

  function entriesFrom(items, connection) {
    const { calendars } = settingsOf(connection);
    return items.filter((item) => !item.deleted && typeof item.id === 'string').map((item) => ({
      id: item.id, name: String(item.summaryOverride ?? item.summary ?? item.id).slice(0, 200),
      hex: /^#[a-f0-9]{6}$/iu.test(item.backgroundColor) ? item.backgroundColor : '#039be5',
      primary: item.primary === true, shared: item.accessRole !== 'owner',
      writable: connection.level === 'edit' && ['owner', 'writer'].includes(item.accessRole),
      limited: item.accessRole === 'freeBusyReader', timeZone: validZone(item.timeZone) ? item.timeZone : connection.time_zone,
      ...chosen(item, calendars[item.id]),
    })).sort((a, b) => Number(b.primary) - Number(a.primary) || Number(a.shared) - Number(b.shared) || a.name.localeCompare(b.name));
  }

  async function listed(request) {
    const items = [];
    let pageToken;
    do {
      const { data } = await request({ maxResults: 250, pageToken });
      items.push(...data.items ?? []);
      pageToken = data.nextPageToken;
    } while (pageToken && items.length < 1000);
    return items;
  }

  /** Every calendar in the member's list, with what they allowed. Always read together with the connection's level. */
  async function calendars(owner, fresh = false) {
    const connection = current(owner);
    let list = lists.get(owner);
    if (fresh || list?.sealed !== connection.refresh_token || list.read < Date.now() - LIST_AGE) {
      list = { sealed: connection.refresh_token, read: Date.now(),
        items: await listed((query) => call(owner, 'GET', '/users/me/calendarList', { query })) };
      const primary = list.items.find((item) => item.primary);
      if (validZone(primary?.timeZone)) db.prepare('UPDATE calendar_connections SET time_zone = ? WHERE owner = ?').run(primary.timeZone, owner);
      lists.set(owner, list);
    }
    return entriesFrom(list.items, current(owner));
  }

  function defaultCalendar(owner, entries) {
    const usable = entries.filter((entry) => entry.enabled && entry.writable);
    const wanted = settingsOf(current(owner)).defaultCalendar;
    return (usable.find(({ id }) => id === wanted) ?? usable.find(({ primary }) => primary) ?? usable[0])?.id;
  }

  return {
    call, calendars, defaultCalendar, forget, current,
    connection: row,
    providers: (owner) => { const found = row(owner); return found?.refresh_token ? settingsOf(found).providers : []; },

    /** Starts Google's consent screen. Asking for less than before ends the broader permission at Google first. */
    async begin(owner, session, level) {
      const connection = row(owner);
      if (connection?.refresh_token && connection.level === 'edit' && level === 'read') {
        const sealed = connection.refresh_token;
        if (!await google.revoke(open(connection))) fail(409, 'calendar_unavailable');
        transaction(db, () => {
          db.prepare("UPDATE calendar_connections SET refresh_token = NULL, level = 'read' WHERE owner = ? AND refresh_token = ?").run(owner, sealed);
          db.prepare("UPDATE calendar_proposals SET status = 'cancelled' WHERE owner = ? AND status IN ('choose', 'pending')").run(owner);
        });
        forget(owner);
      }
      const state = randomBytes(32).toString('base64url');
      const verifier = randomBytes(48).toString('base64url');
      transaction(db, () => {
        db.prepare('DELETE FROM calendar_oauth WHERE owner = ? OR expires < ?').run(owner, Date.now());
        db.prepare('INSERT INTO calendar_oauth VALUES (?, ?, ?, ?, ?, ?)').run(hash(state), owner, session, verifier, level, Date.now() + STATE_LIFETIME);
      });
      return google.consentUrl({ level, state, challenge: createHash('sha256').update(verifier).digest('base64url'), email: connection?.email });
    },

    /** Finishes a connection the same session started. Returns one of CALENDAR_RESULTS. */
    async finish(owner, session, { state, code, error }, verify) {
      if (typeof state !== 'string' || state.length > 100) return 'failed';
      const started = db.prepare('DELETE FROM calendar_oauth WHERE state_hash = ? AND owner = ? AND session = ? RETURNING *').get(hash(state), owner, session);
      if (!started || started.expires < Date.now()) return 'failed';
      if (error === 'access_denied') return 'cancelled';
      if (typeof code !== 'string' || !code || code.length > 1000) return 'failed';
      let grant;
      try {
        grant = await google.exchange(code, started.verifier);
        const connected = Boolean(row(owner)?.refresh_token);
        if (!CALENDAR_SCOPES[started.level].every((scope) => grant.scopes.includes(scope))) {
          // Ending this partial permission would also end one that already works.
          if (!connected) await google.revoke(grant.access);
          return 'missing';
        }
        if (!grant.refresh) return 'failed';
        const items = await listed((query) => google.request(grant.access, 'GET', '/users/me/calendarList', { query }));
        const primary = items.find((item) => item.primary);
        if (typeof primary?.id !== 'string') return 'failed';
        verify();
        const previous = row(owner);
        const same = previous?.email === primary.id;
        const settings = same ? previous.settings : JSON.stringify({ calendars: {}, providers: ['Gemma'] });
        const sealed = seal(grant.refresh, vaultKey, owner, VAULT);
        transaction(db, () => {
          if (previous && !same) clearRecords(owner);
          db.prepare(`INSERT INTO calendar_connections VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(owner) DO UPDATE SET level = excluded.level, email = excluded.email, time_zone = excluded.time_zone,
              refresh_token = excluded.refresh_token, settings = excluded.settings, connected_at = excluded.connected_at, last_sync = excluded.last_sync`)
            .run(owner, started.level, primary.id, validZone(primary.timeZone) ? primary.timeZone : 'Europe/London', sealed, settings,
              Date.now(), new Date().toISOString());
        });
        forget(owner);
        if (previous?.refresh_token && !same) await google.revoke(open(previous)).catch(() => {});
        return 'connected';
      } catch (failure) {
        if (!(failure instanceof CalendarApiError)) throw failure;
        console.warn(JSON.stringify({ event: 'calendar_connection_failed', status: failure.status }));
        return 'failed';
      }
    },

    /** Changes what the app and each AI provider may use. */
    async configure(owner, changes) {
      const entries = await calendars(owner);
      const next = settingsOf(current(owner));
      if (changes.calendars !== undefined) {
        if (!Array.isArray(changes.calendars) || changes.calendars.length > 1000) fail(400, 'invalid_body');
        for (const change of changes.calendars) {
          const entry = entries.find(({ id }) => id === change?.id);
          if (!entry || typeof change.enabled !== 'boolean' || typeof change.ai !== 'boolean') fail(400, 'invalid_body');
          next.calendars[entry.id] = { enabled: change.enabled, ai: change.enabled && change.ai };
        }
      }
      if (changes.defaultCalendar !== undefined) {
        const enabled = (entry) => next.calendars[entry.id]?.enabled ?? entry.enabled;
        if (!entries.some((entry) => entry.id === changes.defaultCalendar && entry.writable && enabled(entry))) fail(400, 'invalid_body');
        next.defaultCalendar = changes.defaultCalendar;
      }
      if (changes.providers !== undefined) {
        if (!Array.isArray(changes.providers) || changes.providers.some((provider) => !CALENDAR_PROVIDERS.includes(provider))) fail(400, 'invalid_body');
        next.providers = [...new Set(changes.providers)];
      }
      const { changes: saved } = db.prepare('UPDATE calendar_connections SET settings = ? WHERE owner = ? AND refresh_token IS NOT NULL')
        .run(JSON.stringify(next), owner);
      if (!saved) fail(409, 'calendar_reconnect');
    },

    /** Keeps the grant long enough to end it once an account has been deleted. */
    release(owner) {
      const connection = row(owner);
      return async () => {
        forget(owner);
        try { if (connection?.refresh_token) await google.revoke(open(connection)); } catch { /* The account and its token are gone either way. */ }
      };
    },

    /** Deletes everything stored here, then ends the permission at Google. Returns whether Google confirmed that. */
    async disconnect(owner) {
      const connection = row(owner);
      transaction(db, () => {
        db.prepare('DELETE FROM calendar_connections WHERE owner = ?').run(owner);
        db.prepare('DELETE FROM calendar_oauth WHERE owner = ?').run(owner);
        clearRecords(owner);
      });
      forget(owner);
      if (!connection?.refresh_token) return true;
      try { return await google.revoke(open(connection)); } catch { return false; }
    },
  };

  /** Keeps the marks on replies, because their text can still hold calendar details that must stay out of shared chats. */
  function clearRecords(owner) {
    db.prepare('DELETE FROM calendar_proposals WHERE owner = ?').run(owner);
    db.prepare("UPDATE calendar_replies SET items = '[]' WHERE owner = ?").run(owner);
  }
}
