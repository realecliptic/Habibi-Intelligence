import { setTimeout as wait } from 'node:timers/promises';
import { CALENDAR_CALLBACK_PATH, CALENDAR_SCOPES } from '../../src/calendar-contract.ts';
import { GOOGLE_CLIENT_ID } from '../../src/google-contract.ts';

export const googleEndpoints = {
  consent: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  revoke: 'https://oauth2.googleapis.com/revoke',
  api: 'https://www.googleapis.com/calendar/v3',
};
const TIMEOUT = 8000;
const MAX_RESPONSE = 8 * 1024 * 1024;

/** Holds only a status and Google's short reason. Never a token, a request or an event. */
export class CalendarApiError extends Error {
  constructor(status, reason, sent = true) {
    super('Google Calendar request failed');
    this.status = status;
    this.reason = reason;
    /** False when Google can't have received the request. */
    this.sent = sent;
  }
}

/** The client secret for Calendar belongs to its own Google Cloud project, so revoking calendar access can't touch sign-in. */
export function configuredCalendar(env) {
  const clientId = env.GOOGLE_CALENDAR_CLIENT_ID;
  const clientSecret = env.GOOGLE_CALENDAR_CLIENT_SECRET;
  if (!clientId && !clientSecret) return;
  const project = (id) => id?.split('-')[0];
  if (!GOOGLE_CLIENT_ID.test(clientId ?? '') || !/^[\w-]{20,200}$/u.test(clientSecret ?? '') || project(clientId) === project(env.GOOGLE_CLIENT_ID)) {
    console.warn(JSON.stringify({ event: 'calendar_configuration_invalid' }));
    return;
  }
  return { clientId, clientSecret, redirectUri: 'https://intelligence.habibiland.org' + CALENDAR_CALLBACK_PATH, endpoints: googleEndpoints };
}

async function readJson(response) {
  const text = await response.text();
  if (text.length > MAX_RESPONSE) throw new CalendarApiError(502, 'response_too_large');
  try { return text ? JSON.parse(text) : {}; } catch { throw new CalendarApiError(502, 'invalid_response'); }
}

export function googleCalendarClient({ clientId, clientSecret, redirectUri, endpoints }) {
  async function send(url, options) {
    try {
      return await fetch(url, { redirect: 'error', cache: 'no-store', ...options,
        signal: AbortSignal.any([AbortSignal.timeout(TIMEOUT), ...(options.signal ? [options.signal] : [])]) });
    } catch (error) {
      options.signal?.throwIfAborted();
      throw new CalendarApiError(503, 'network', !['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN'].includes(error?.cause?.code));
    }
  }

  async function token(parameters, signal) {
    const response = await send(endpoints.token, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...parameters }),
    });
    const body = await readJson(response);
    if (!response.ok) throw new CalendarApiError(response.status, typeof body.error === 'string' ? body.error.slice(0, 60) : 'token');
    if (typeof body.access_token !== 'string' || !Number.isSafeInteger(body.expires_in)) throw new CalendarApiError(502, 'invalid_response');
    return { access: body.access_token, expires: Date.now() + (body.expires_in - 60) * 1000,
      refresh: typeof body.refresh_token === 'string' ? body.refresh_token : undefined,
      scopes: typeof body.scope === 'string' ? body.scope.split(' ') : [] };
  }

  return {
    consentUrl({ level, state, challenge, email }) {
      const url = new URL(endpoints.consent);
      url.search = new URLSearchParams({
        client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: CALENDAR_SCOPES[level].join(' '),
        access_type: 'offline', prompt: 'consent', state, code_challenge: challenge, code_challenge_method: 'S256',
        ...(email && { login_hint: email }),
      }).toString();
      return url.href;
    },
    exchange: (code, verifier) => token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri }),
    refresh: (refreshToken) => token({ grant_type: 'refresh_token', refresh_token: refreshToken }),
    /** True once Google no longer accepts the grant, whether this ended it or it was already gone. */
    async revoke(value) {
      const response = await send(endpoints.revoke, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: value }) });
      const body = await readJson(response).catch(() => ({}));
      return response.ok || body.error === 'invalid_token';
    },
    async request(access, method, path, { query = {}, body, etag, known, signal } = {}) {
      const url = new URL(endpoints.api + path);
      for (const [key, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(key, String(value));
      // Reading again is harmless. A change is sent once, and an unclear answer is looked up instead.
      for (let attempt = 0; ; attempt += 1) {
        let error;
        try {
          const response = await send(url, { method, signal, body: body && JSON.stringify(body), headers: {
            Authorization: 'Bearer ' + access, Accept: 'application/json',
            ...(body && { 'Content-Type': 'application/json' }), ...(etag && { 'If-Match': etag }), ...(known && { 'If-None-Match': known }),
          } });
          if (response.status === 304) { await response.body?.cancel(); return { unchanged: true }; }
          const data = await readJson(response);
          if (response.ok) return { data };
          error = new CalendarApiError(response.status, String(data.error?.errors?.[0]?.reason ?? data.error?.status ?? 'request').slice(0, 60));
        } catch (failure) {
          if (!(failure instanceof CalendarApiError)) throw failure;
          error = failure;
        }
        const busy = error.status === 429 || (error.status === 403 && /rateLimit/iu.test(error.reason));
        if (method !== 'GET' || attempt === 2 || (!busy && error.status < 500)) throw error;
        await wait(250 * 2 ** attempt + Math.random() * 200, undefined, { signal });
      }
    },
  };
}
