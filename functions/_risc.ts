import { RISC_BACKEND_PATH, RISC_BODY_LIMIT, SECURITY_EVENT_TOKEN } from '../src/risc-contract';
import { backendRequest, workspaceError, type WorkspaceEnvironment } from './_workspace';

export interface RiscEnvironment extends WorkspaceEnvironment {
  HI_RISC_RATE?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

async function readToken(request: Request) {
  if (!request.body || Number(request.headers.get('Content-Length')) > RISC_BODY_LIMIT) return;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let token = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return (token + decoder.decode()).trim();
      bytes += value.length;
      if (bytes > RISC_BODY_LIMIT) { await reader.cancel(); return; }
      token += decoder.decode(value, { stream: true });
    }
  } catch { return; } finally { reader.releaseLock(); }
}

/**
 * Receives Google's security events. Google can't sign in, so this route is public and carries no cookies or session.
 * The Pi trusts a token only after checking Google's signature. This check only turns away traffic that can't be a token.
 */
export async function receiveSecurityEvent(request: Request, env: RiscEnvironment, local: boolean) {
  if (request.method !== 'POST') return workspaceError(405, 'method_not_allowed', { Allow: 'POST' });
  if (!local && !env.HI_RISC_RATE) return workspaceError(503, 'storage_unavailable');
  const source = request.headers.get('CF-Connecting-IP') ?? '127.0.0.1';
  if (env.HI_RISC_RATE && !(await env.HI_RISC_RATE.limit({ key: 'risc:' + source })).success) {
    return workspaceError(429, 'rate_limited', { 'Retry-After': '60' });
  }
  const token = await readToken(request);
  if (!token || !SECURITY_EVENT_TOKEN.test(token)) return workspaceError(400, 'invalid_request');

  // Google delivers an event again when the response isn't a success, so an outage must never look like one.
  const retry = () => workspaceError(503, 'storage_unavailable', { 'Retry-After': '60' });
  const backend = backendRequest(env, new URL(request.url), local);
  if (!backend) return retry();
  backend.origin.pathname = RISC_BACKEND_PATH;
  backend.headers.set('Content-Type', 'application/secevent+jwt');
  backend.headers.set('X-HI-Auth-Source', source);
  try {
    const upstream = await fetch(backend.origin, {
      method: 'POST', headers: backend.headers, body: token, redirect: 'manual', signal: AbortSignal.timeout(12_000),
    });
    // Access or the Tunnel can answer for the Pi, so only its own JSON replies count.
    if (upstream.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return retry();
    if (upstream.status === 202) return new Response(null, { status: 202, headers: { 'Cache-Control': 'no-store' } });
    if (upstream.status === 400) {
      const { error } = await upstream.json() as { error?: unknown };
      return workspaceError(400, typeof error === 'string' && /^[a-z_]{1,40}$/u.test(error) ? error : 'invalid_request');
    }
    if (upstream.status === 429) return workspaceError(429, 'rate_limited', { 'Retry-After': '60' });
  } catch { /* reported below */ }
  console.warn(JSON.stringify({ event: 'security_event_not_delivered' }));
  return retry();
}
