import { API_PATH, BODY_LIMIT, GENERATION_CONTENT_TYPE } from '../src/workspace-contract';

export interface WorkspaceEnvironment {
  HI_BACKEND_URL?: string;
  HI_BACKEND_KEY?: string;
  HI_ACCESS_CLIENT_ID?: string;
  HI_ACCESS_CLIENT_SECRET?: string;
}

export function workspaceError(status: number, code: string, headers?: HeadersInit) {
  const safe = new Headers(headers);
  safe.set('Cache-Control', 'no-store');
  safe.set('X-Content-Type-Options', 'nosniff');
  safe.set('Cross-Origin-Resource-Policy', 'same-origin');
  return Response.json({ error: code }, { status, headers: safe });
}

export async function workspaceProxy(request: Request, env: WorkspaceEnvironment, userId: string) {
  const url = new URL(request.url);
  const write = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method);
  if (!write && request.method !== 'GET') return workspaceError(405, 'method_not_allowed');
  if (write && request.headers.get('Origin') !== url.origin) return workspaceError(403, 'invalid_origin');

  const { HI_BACKEND_URL, HI_BACKEND_KEY, HI_ACCESS_CLIENT_ID, HI_ACCESS_CLIENT_SECRET } = env;
  if (!HI_BACKEND_URL || !/^[a-f0-9]{64}$/u.test(HI_BACKEND_KEY ?? '') ||
      !HI_ACCESS_CLIENT_ID || !HI_ACCESS_CLIENT_SECRET) return workspaceError(503, 'storage_unavailable');

  let origin: URL;
  try {
    origin = new URL(HI_BACKEND_URL);
  } catch {
    return workspaceError(503, 'storage_unavailable');
  }
  if (origin.protocol !== 'https:' || origin.origin === url.origin || origin.username || origin.password ||
      origin.pathname !== '/' || origin.search || origin.hash) return workspaceError(503, 'storage_unavailable');

  let body: Uint8Array<ArrayBuffer> | undefined;
  if (request.body) {
    if (!write || request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return workspaceError(415, 'json_required');
    }
    if (Number(request.headers.get('Content-Length')) > BODY_LIMIT) return workspaceError(413, 'body_too_large');

    const reader = request.body.getReader();
    const buffer = new Uint8Array(BODY_LIMIT);
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (length + value.length > BODY_LIMIT) {
          await reader.cancel();
          return workspaceError(413, 'body_too_large');
        }
        buffer.set(value, length);
        length += value.length;
      }
    } catch {
      return workspaceError(400, 'invalid_body');
    } finally {
      reader.releaseLock();
    }
    body = buffer.subarray(0, length);
  }

  // Assign to an already validated URL so a client path cannot override the origin.
  origin.pathname = url.pathname.slice(API_PATH.length) || '/';
  const headers = new Headers({
    Authorization: `Bearer ${HI_BACKEND_KEY}`,
    'User-Agent': 'Habibi-Intelligence-Worker/1.0',
    'CF-Access-Client-Id': HI_ACCESS_CLIENT_ID,
    'CF-Access-Client-Secret': HI_ACCESS_CLIENT_SECRET,
    'X-HI-Identity': userId,
  });
  if (body) headers.set('Content-Type', 'application/json');

  const streaming = request.method === 'POST' && /^\/conversations\/[a-f0-9-]+\/generate$/u.test(origin.pathname);
  try {
    const upstream = await fetch(origin, {
      method: request.method, headers, body, redirect: 'manual', signal: AbortSignal.any([request.signal, AbortSignal.timeout(streaming ? 70_000 : 8000)]),
    });
    const contentType = upstream.headers.get('Content-Type')?.split(';')[0];
    const validStream = streaming && upstream.status === 200 && contentType === GENERATION_CONTENT_TYPE;
    if ((!validStream && contentType !== 'application/json') || upstream.status === 401 || upstream.status >= 500) return workspaceError(503, 'storage_unavailable');
    const outgoing = {
      'Content-Type': (validStream ? GENERATION_CONTENT_TYPE : 'application/json') + '; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    };
    const retry = upstream.headers.get('Retry-After');
    return new Response(upstream.body, {
      status: upstream.status,
      headers: retry ? { ...outgoing, 'Retry-After': retry } : outgoing,
    });
  } catch {
    console.warn(JSON.stringify({ event: 'workspace_backend_unavailable' }));
    return workspaceError(503, 'storage_unavailable');
  }
}
