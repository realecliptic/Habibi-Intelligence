import { CALENDAR_PATH } from '../../src/calendar-contract.ts';
import { KEY_PROVIDERS } from '../../src/workspace-contract.ts';
import { connectedProviders } from '../provider-credentials.mjs';
import { WorkspaceError } from '../storage.mjs';
import { calendarError, createConnections } from './connection.mjs';
import { mergeDraft, occupies, validDraft } from './events.mjs';
import { googleCalendarClient } from './google.mjs';
import { createProposals } from './proposals.mjs';
import { createReader } from './reading.mjs';
import { addCalendarItem } from './replies.mjs';
import { addDays, localTime, toInstant } from './time.mjs';
import { applyArguments, createToolSession } from './tools.mjs';

const fail = (status, code) => { throw new WorkspaceError(status, code); };
const PROPOSAL = /^\/calendar\/proposals\/([^/]+)\/(edit|pick|confirm|cancel|check)$/u;

export function createCalendar(db, config, { usageKey, lessonSchedule }) {
  const connections = createConnections(db, googleCalendarClient(config), usageKey);
  const reader = createReader(connections);
  const lessonsBetween = (owner, from, to) => {
    try {
      const email = db.prepare('SELECT email FROM google_accounts WHERE owner = ?').get(owner)?.email;
      return lessonSchedule.between?.(owner, email, from, to) ?? null;
    } catch { return null; }
  };
  const proposals = createProposals(db, connections, reader, lessonsBetween);
  proposals.recover();

  async function overview(owner, fresh) {
    const row = connections.connection(owner);
    if (!row) return { status: 'disconnected' };
    const base = { level: row.level, email: row.email, timeZone: row.time_zone, lastSync: row.last_sync };
    if (!row.refresh_token) return { status: 'reconnect', ...base };
    try {
      if (fresh) reader.forget(owner);
      const calendars = await connections.calendars(owner, fresh);
      const { time_zone: timeZone, last_sync: lastSync } = connections.current(owner);
      return { status: 'connected', ...base, timeZone, lastSync, calendars: calendars.map(({ timeZone: _, ...entry }) => entry),
        defaultCalendar: connections.defaultCalendar(owner, calendars), providers: connections.providers(owner) };
    } catch (error) {
      const known = calendarError(error);
      if (!(known instanceof WorkspaceError)) throw error;
      return known.message === 'calendar_reconnect' ? { status: 'reconnect', ...base }
        : { status: 'connected', ...base, problem: known.message, providers: connections.providers(owner) };
    }
  }

  async function agenda(owner) {
    const { time_zone: timeZone } = connections.current(owner);
    const now = Date.now();
    const date = localTime(now, timeZone).slice(0, 10);
    const entries = (await connections.calendars(owner)).filter((entry) => entry.enabled);
    const { events } = await reader.list(owner, entries, { start: toInstant(date, timeZone), end: toInstant(addDays(date, 8), timeZone) });
    const coming = events.filter((event) => !event.declined && Date.parse(event.endsAt) > now).slice(0, 40);
    const taken = [...coming.filter((event) => occupies(event) && !event.allDay),
      ...(lessonsBetween(owner, date, addDays(date, 8)) ?? []).map((lesson) => ({ ...lesson, title: lesson.subject, lesson: true }))];
    return { timeZone, date, events: coming.map((event) => ({ ...event, description: '', attendees: [], guests: [],
      overlaps: event.allDay || !occupies(event) ? [] : taken.filter((other) => other !== event && Date.parse(other.startsAt) < Date.parse(event.endsAt) &&
        Date.parse(other.endsAt) > Date.parse(event.startsAt)).slice(0, 3).map(({ title, startsAt, endsAt, lesson }) => ({ title, startsAt, endsAt, ...(lesson && { lesson }) })) })) };
  }

  /** A change the member starts from an event card. It goes through the same preview and approval as the AI's. */
  async function start(owner, { kind, calendar, event, conversation, message, base, draft }) {
    if (!['update', 'delete'].includes(kind) || typeof calendar !== 'string' || typeof event !== 'string') fail(400, 'invalid_body');
    const chat = typeof conversation === 'string' && typeof message === 'string' &&
      db.prepare('SELECT 1 FROM calendar_replies WHERE owner = ? AND conversation = ? AND message = ?').get(owner, conversation, message) ? conversation : undefined;
    const request = { reference: { calendar, id: event }, conversation: chat };
    const proposal = kind === 'delete' ? await proposals.remove(owner, request)
      : await proposals.update(owner, { ...request, change: mergeDraft(base, validDraft(draft, base?.repeat ?? null)) });
    if (chat) addCalendarItem(db, owner, chat, message, { type: 'proposal', id: proposal.id });
    return proposal;
  }

  return {
    connections, reader,
    available: (owner, provider) => connections.providers(owner).includes(provider),
    lessonsBetween,
    finish: (identity, body, verify) => connections.finish(identity.owner, identity.sessionId, body, verify),
    release: connections.release,
    summary(owner) {
      const row = connections.connection(owner);
      return row ? { level: row.level, email: row.email, connectedAt: row.connected_at, settings: JSON.parse(row.settings) } : null;
    },
    async disconnect(owner) { reader.forget(owner); return connections.disconnect(owner); },
    session: (options) => createToolSession({ ...options, connections, reader, proposals, lessonsBetween }),

    async route({ owner, sessionId }, method, path, body) {
      const action = path.slice(CALENDAR_PATH.length);
      try {
        if (method === 'GET' && action === '') return await overview(owner);
        if (method === 'GET' && action === '/agenda') return await agenda(owner);
        if (method === 'PATCH' && action === '') {
          const unavailable = (body.providers ?? []).some?.((provider) => KEY_PROVIDERS.includes(provider) && !connectedProviders(db, owner).includes(provider));
          if (unavailable) fail(409, 'provider_unavailable');
          await connections.configure(owner, body);
          return await overview(owner);
        }
        if (method === 'DELETE' && action === '') {
          reader.forget(owner);
          return { status: 'disconnected', revoked: await connections.disconnect(owner) };
        }
        if (method !== 'POST') fail(405, 'method_not_allowed');
        if (action === '/connect') {
          if (!['read', 'edit'].includes(body.level) || body.acknowledged !== true) fail(400, 'invalid_body');
          reader.forget(owner);
          return { url: await connections.begin(owner, sessionId, body.level) };
        }
        if (action === '/refresh') return await overview(owner, true);
        if (action === '/proposals') return { proposal: await start(owner, body) };
        const [, id, step] = PROPOSAL.exec(path) ?? [];
        if (step === 'edit') return { proposal: await proposals.edit(owner, id, body) };
        if (step === 'pick') return { proposal: await proposals.pick(owner, id, body.revision, body.index, (changes) => applyArguments(changes, () => changes.calendar)) };
        if (step === 'confirm') return { proposal: await proposals.confirm(owner, id, body) };
        if (step === 'cancel') return { proposal: proposals.cancel(owner, id) };
        if (step === 'check') return { proposal: await proposals.check(owner, id) };
        return fail(404, 'route_not_found');
      } catch (error) {
        if (error.forModel) fail(400, 'calendar_rejected');
        throw calendarError(error);
      }
    },
  };
}
