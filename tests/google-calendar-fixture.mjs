import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { addDays, localTime, toInstant, weekdayOf } from '../backend/calendar/time.mjs';

export const calendarClientId = '99999-local-calendar.apps.googleusercontent.com';
export const calendarClientSecret = 'fixture-calendar-secret-value';
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const compact = (instant) => new Date(instant).toISOString().replace(/[-:]|\.\d{3}/gu, '');

/**
 * Stands in for Google's consent screen, token service and Calendar API, with everything in memory. It checks what Google
 * checks: PKCE, scopes, access roles, ETags and event IDs. No real account or calendar is ever involved.
 */
export async function startGoogleCalendar({ port = 0 } = {}) {
  const accounts = new Map();
  const codes = new Map();
  const refreshTokens = new Map();
  const accessTokens = new Map();
  const failures = [];
  const log = [];
  let version = 0;
  const etag = () => `"${++version}"`;

  function account(email, { timeZone = 'Europe/London' } = {}) {
    if (!accounts.has(email)) {
      accounts.set(email, { email, calendars: new Map(), events: new Map() });
      addCalendar(email, { id: email, summary: email, primary: true, accessRole: 'owner', selected: true, backgroundColor: '#039be5', timeZone });
    }
    return accounts.get(email);
  }
  function addCalendar(email, calendar) {
    const { calendars, events } = account(email);
    calendars.set(calendar.id, { kind: 'calendar#calendarListEntry', timeZone: 'Europe/London', ...calendar });
    if (!events.has(calendar.id)) events.set(calendar.id, new Map());
  }
  function store(email, calendar, event) {
    const saved = { status: 'confirmed', eventType: 'default', reminders: { useDefault: true }, organizer: { email, self: true },
      id: randomBytes(12).toString('hex'), exceptions: new Map(), ...event, etag: etag() };
    saved.htmlLink ??= 'https://www.google.com/calendar/event?eid=' + saved.id;
    for (const side of ['start', 'end']) saved[side] = normal(saved[side]);
    accounts.get(email).events.get(calendar).set(saved.id, saved);
    return saved;
  }
  /** Google answers with an offset, whatever form it was given. */
  function normal(time) {
    if (time.date) return { date: time.date };
    const zone = time.timeZone ?? 'Europe/London';
    const instant = /(?:Z|[+-]\d{2}:\d{2})$/u.test(time.dateTime) ? Date.parse(time.dateTime) : toInstant(time.dateTime.slice(0, 16), zone);
    return { dateTime: new Date(instant).toISOString(), timeZone: zone };
  }
  const instantOf = (time) => time.date ? Date.parse(time.date + 'T00:00:00Z') : Date.parse(time.dateTime);

  function expand(series, from, to) {
    const rule = series.recurrence?.find((line) => line.startsWith('RRULE:'));
    if (!rule) return [series];
    const parts = Object.fromEntries(rule.slice(6).split(';').map((part) => part.split('=')));
    const allDay = Boolean(series.start.date);
    const zone = series.start.timeZone ?? 'UTC';
    const first = allDay ? series.start.date : localTime(instantOf(series.start), zone);
    const length = instantOf(series.end) - instantOf(series.start);
    const until = parts.UNTIL ? Date.parse(parts.UNTIL.replace(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z)?$/u, (_, y, m, d, h = '23', i = '59', s = '59') => `${y}-${m}-${d}T${h}:${i}:${s}Z`)) : Infinity;
    const days = parts.BYDAY?.split(',') ?? [DAYS[weekdayOf(first.slice(0, 10))]];
    const interval = Number(parts.INTERVAL ?? 1);
    const items = [];
    let count = 0;
    for (let offset = 0; offset < 800 && count < Number(parts.COUNT ?? Infinity); offset += 1) {
      const date = addDays(first.slice(0, 10), offset);
      const week = Math.floor((offset + (weekdayOf(first.slice(0, 10)) + 6) % 7) / 7);
      const matches = parts.FREQ === 'DAILY' ? offset % interval === 0
        : parts.FREQ === 'WEEKLY' ? week % interval === 0 && days.includes(DAYS[weekdayOf(date)])
        : parts.FREQ === 'MONTHLY' ? date.slice(8) === first.slice(8, 10) : date.slice(5) === first.slice(5, 10);
      if (!matches) continue;
      const start = allDay ? Date.parse(date + 'T00:00:00Z') : toInstant(date + first.slice(10), zone);
      if (start > until) break;
      count += 1;
      if (start >= to || start + length <= from) continue;
      const time = (instant) => allDay ? { date: new Date(instant).toISOString().slice(0, 10) } : { dateTime: new Date(instant).toISOString(), timeZone: zone };
      const id = `${series.id}_${allDay ? date.replaceAll('-', '') : compact(start)}`;
      const { recurrence: _, exceptions, ...rest } = series;
      items.push(exceptions.get(id) ?? { ...rest, id, recurringEventId: series.id, originalStartTime: time(start), start: time(start), end: time(start + length) });
    }
    return items;
  }
  const visible = ({ exceptions: _, ...event }) => event;

  function find(events, id) {
    const event = events.get(id);
    if (event) return { event };
    const series = events.get(id.split('_')[0]);
    const instance = series?.recurrence && expand(series, -Infinity, Infinity).find((item) => item.id === id);
    return instance ? { event: instance, series } : {};
  }

  const reply = (response, status, body, headers = {}) => {
    response.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    response.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const refuse = (response, status, reason) => reply(response, status, { error: { code: status, message: 'Fixture', errors: [{ reason }] } });

  async function api(request, response, url, body) {
    const access = accessTokens.get(request.headers.authorization?.slice(7));
    if (!access || access.expires < Date.now()) return refuse(response, 401, 'authError');
    const edits = access.scopes.some((scope) => scope.endsWith('/calendar.events'));
    const owner = accounts.get(access.email);
    const path = url.pathname.slice('/calendar/v3'.length);
    const query = url.searchParams;
    log.push({ method: request.method, path, query: Object.fromEntries(query), etag: request.headers['if-match'], body });
    const failure = failures.findIndex((item) => !item.method || item.method === request.method);
    const planned = failure >= 0 ? failures.splice(failure, 1)[0] : undefined;
    if (planned && !planned.after) return planned.drop ? request.socket.destroy() : refuse(response, planned.status, planned.reason ?? 'backendError');
    if (planned?.after) {
      // The change happens but its answer never arrives.
      response.writeHead = () => response;
      response.end = () => { request.socket.destroy(); return response; };
    }
    if (path === '/users/me/calendarList') return reply(response, 200, { items: [...owner.calendars.values()] });
    const match = /^\/calendars\/([^/]+)\/events(?:\/([^/]+))?(?:\/(move|instances))?$/u.exec(path);
    const calendarId = match && decodeURIComponent(match[1]);
    const calendar = owner.calendars.get(calendarId);
    if (!match || !calendar) return refuse(response, 404, 'notFound');
    const events = owner.events.get(calendarId);
    const id = match[2] && decodeURIComponent(match[2]);
    if (request.method !== 'GET' && !edits) return refuse(response, 403, 'insufficientPermissions');
    if (request.method !== 'GET' && !['owner', 'writer'].includes(calendar.accessRole)) return refuse(response, 403, 'requiredAccessLevel');

    if (!id && request.method === 'GET') {
      const from = Date.parse(query.get('timeMin'));
      const to = Date.parse(query.get('timeMax'));
      const words = query.get('q')?.toLowerCase();
      const items = [...events.values()].flatMap((event) => expand(event, from - 86_400_000, to)).filter((event) => event.status !== 'cancelled' && instantOf(event.start) < to && instantOf(event.end) > from &&
        (!words || [event.summary, event.description, event.location].some((text) => text?.toLowerCase().includes(words))))
        .sort((a, b) => instantOf(a.start) - instantOf(b.start));
      const tag = '"' + createHash('sha256').update(JSON.stringify(items)).digest('hex').slice(0, 16) + '"';
      if (request.headers['if-none-match'] === tag) { response.writeHead(304).end(); return; }
      const size = Math.min(250, Number(query.get('maxResults') ?? 250));
      const at = Number(query.get('pageToken') ?? 0);
      return reply(response, 200, { etag: tag, items: items.slice(at, at + size).map(visible), ...(items.length > at + size && { nextPageToken: String(at + size) }) });
    }
    if (!id) {
      if (body.id && events.has(body.id)) return refuse(response, 409, 'duplicate');
      if (body.id && !/^[a-v0-9]{5,1024}$/u.test(body.id)) return refuse(response, 400, 'invalid');
      const { conferenceData, ...fields } = body;
      const saved = store(access.email, calendarId, { ...fields, ...(conferenceData && query.get('conferenceDataVersion') === '1' && meeting()) });
      return reply(response, 200, visible(saved));
    }
    const { event, series } = find(events, id);
    if (match[3] === 'instances') return reply(response, 200, { items: expand(event, -Infinity, Date.parse(query.get('timeMax') ?? '2100-01-01')).filter((item) => instantOf(item.originalStartTime) < Date.parse(query.get('timeMax'))).map(visible) });
    if (!event || (event.status === 'cancelled' && request.method !== 'GET')) return refuse(response, event ? 410 : 404, event ? 'deleted' : 'notFound');
    if (request.method === 'GET') return reply(response, 200, visible(event));
    if (request.headers['if-match'] && request.headers['if-match'] !== event.etag) return refuse(response, 412, 'conditionNotMet');
    if (match[3] === 'move') {
      const target = owner.events.get(query.get('destination'));
      if (!target) return refuse(response, 404, 'notFound');
      events.delete(id);
      event.etag = etag();
      target.set(id, event);
      return reply(response, 200, visible(event));
    }
    if (request.method === 'DELETE') {
      if (series) { series.exceptions.set(id, { ...event, status: 'cancelled' }); series.etag = etag(); } else event.status = 'cancelled';
      response.writeHead(204).end();
      return;
    }
    if (request.method !== 'PATCH') return refuse(response, 405, 'methodNotAllowed');
    const { conferenceData, start, end, ...fields } = body;
    const next = { ...event, ...fields, etag: etag(), ...(start && { start: normal(start.date ? { date: start.date } : start) }), ...(end && { end: normal(end.date ? { date: end.date } : end) }) };
    if (query.get('conferenceDataVersion') === '1' && conferenceData !== undefined) Object.assign(next, conferenceData ? meeting() : { conferenceData: undefined, hangoutLink: undefined });
    if (instantOf(next.end) <= instantOf(next.start)) return refuse(response, 400, 'timeRangeEmpty');
    if (series) { series.exceptions.set(id, next); series.etag = etag(); } else events.set(id, next);
    return reply(response, 200, visible(next));
  }
  const meeting = () => ({ conferenceData: { conferenceId: 'abc-defg-hij' }, hangoutLink: 'https://meet.google.com/abc-defg-hij' });

  function token(response, form) {
    if (form.get('client_id') !== calendarClientId || form.get('client_secret') !== calendarClientSecret) return reply(response, 401, { error: 'invalid_client' });
    let grant;
    if (form.get('grant_type') === 'authorization_code') {
      grant = codes.get(form.get('code'));
      codes.delete(form.get('code'));
      const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
      if (!grant || grant.challenge !== challenge || grant.redirect !== form.get('redirect_uri')) return reply(response, 400, { error: 'invalid_grant' });
    } else {
      grant = refreshTokens.get(form.get('refresh_token'));
      if (!grant) return reply(response, 400, { error: 'invalid_grant' });
    }
    const access = 'access-' + randomUUID();
    accessTokens.set(access, { email: grant.email, scopes: grant.scopes, expires: Date.now() + 3_600_000 });
    const refresh = form.get('grant_type') === 'authorization_code' ? 'refresh-' + randomUUID() : undefined;
    if (refresh) refreshTokens.set(refresh, grant);
    return reply(response, 200, { access_token: access, expires_in: 3600, token_type: 'Bearer', scope: grant.scopes.join(' '), ...(refresh && { refresh_token: refresh }) });
  }

  /** As at Google, ending one token ends everything the person granted this client. */
  function revokeFor(email) {
    for (const held of [refreshTokens, accessTokens]) for (const [key, grant] of held) if (grant.email === email) held.delete(key);
  }

  /** Approves the consent screen, as a person would. */
  function consent(address, email, { scopes, deny } = {}) {
    const url = new URL(address);
    const answer = new URL(url.searchParams.get('redirect_uri'));
    answer.searchParams.set('state', url.searchParams.get('state'));
    if (deny) { answer.searchParams.set('error', 'access_denied'); return answer; }
    account(email);
    const code = 'code-' + randomUUID();
    codes.set(code, { email, scopes: scopes ?? url.searchParams.get('scope').split(' '), challenge: url.searchParams.get('code_challenge'), redirect: url.searchParams.get('redirect_uri') });
    answer.searchParams.set('code', code);
    return answer;
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString('utf8');
    if (url.pathname === '/auth') {
      response.writeHead(303, { Location: consent(url, url.searchParams.get('login_hint') ?? 'member@gmail.com').href }).end();
      return;
    }
    if (url.pathname === '/token') { token(response, new URLSearchParams(text)); return; }
    if (url.pathname === '/revoke') {
      const value = new URLSearchParams(text).get('token');
      const grant = refreshTokens.get(value) ?? accessTokens.get(value);
      if (grant) revokeFor(grant.email);
      reply(response, grant ? 200 : 400, grant ? {} : { error: 'invalid_token' });
      return;
    }
    if (url.pathname.startsWith('/calendar/v3/')) { await api(request, response, url, text ? JSON.parse(text) : undefined); return; }
    response.writeHead(404).end();
  });
  await new Promise((ready) => server.listen(port, '127.0.0.1', ready));
  const origin = 'http://127.0.0.1:' + server.address().port;
  return {
    endpoints: { consent: origin + '/auth', token: origin + '/token', revoke: origin + '/revoke', api: origin + '/calendar/v3' },
    account, addCalendar, store, consent, revokeFor, failures, log, refreshTokens, accessTokens,
    events: (email, calendar = email) => accounts.get(email).events.get(calendar),
    expireAccess() { for (const grant of accessTokens.values()) grant.expires = 0; },
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }),
  };
}
