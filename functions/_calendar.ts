import { CALENDAR_PATH, CALENDAR_RESULTS, type CalendarResult } from '../src/calendar-contract';
import { backendRequest, type WorkspaceEnvironment } from './_workspace';

/**
 * Where Google sends the browser after the consent screen. The one-time code goes on to the Pi, which holds the client
 * secret and checks that this session started the request. The address with the code is replaced straight away.
 */
export async function finishCalendarConnection(url: URL, env: WorkspaceEnvironment, token: string | undefined, local: boolean) {
  const leave = (result: CalendarResult | 'signed-out') => new Response(null, { status: 303, headers: {
    Location: result === 'signed-out' ? '/login' : '/workspace?settings=calendar&result=' + result,
    'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
  } });
  if (!token) return leave('signed-out');
  const answer: Record<string, string> = {};
  for (const name of ['state', 'code', 'error']) {
    const value = url.searchParams.get(name);
    if (value !== null && value.length <= 1000) answer[name] = value;
  }
  const backend = backendRequest(env, url, local);
  if (!backend || !answer.state) return leave('failed');
  const { origin, headers } = backend;
  origin.pathname = CALENDAR_PATH + '/callback';
  headers.set('X-HI-Session', token);
  headers.set('Content-Type', 'application/json');
  try {
    const response = await fetch(origin, { method: 'POST', headers, body: JSON.stringify(answer), redirect: 'manual', signal: AbortSignal.timeout(30_000) });
    if (response.status === 401) return leave('signed-out');
    const { result } = await response.json() as { result?: CalendarResult };
    return leave(response.ok && result && CALENDAR_RESULTS.includes(result) ? result : 'failed');
  } catch {
    console.warn(JSON.stringify({ event: 'calendar_callback_failed' }));
    return leave('failed');
  }
}
