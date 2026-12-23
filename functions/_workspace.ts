import { messageBodyLimit } from '../src/attachment-contract';
import { IMPORT_LIMIT, TWO_FACTOR_VERIFY } from '../src/google-contract';
import { FILE_MIME } from '../src/generated-file-contract';
import { SPEECH_TRANSLATION_PATH } from '../src/speech-contract';
import { CALENDAR_PATH } from '../src/calendar-contract';
import { PLACES_PATH } from '../src/location-contract';
import {
  GENERATION_CONTENT_TYPE, GENERATION_LEASE_AGE, PROVIDER_CHECK_PATH, PROVIDER_CHECK_TIMEOUT, TEMPORARY_GENERATION_PATH,
} from '../src/workspace-contract';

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

/** The Pi's validated address and the credentials for Cloudflare Access and the backend, or nothing if they aren't set up. */
export function backendRequest(env: WorkspaceEnvironment, url: URL, local?: boolean) {
  const { HI_BACKEND_URL, HI_BACKEND_KEY, HI_ACCESS_CLIENT_ID, HI_ACCESS_CLIENT_SECRET } = env;
  if (!HI_BACKEND_URL || !/^[a-f0-9]{64}$/u.test(HI_BACKEND_KEY ?? '') ||
      (!local && (!HI_ACCESS_CLIENT_ID || !HI_ACCESS_CLIENT_SECRET))) return;
  let origin: URL;
  try {
    origin = new URL(HI_BACKEND_URL);
  } catch {
    return;
  }
  const localBackend = local && origin.protocol === 'http:' && origin.hostname === '127.0.0.1';
  if ((!localBackend && origin.protocol !== 'https:') || origin.origin === url.origin || origin.username || origin.password ||
      origin.pathname !== '/' || origin.search || origin.hash) return;
  const headers = new Headers({
    Authorization: `Bearer ${HI_BACKEND_KEY}`,
    'User-Agent': 'Habibi-Intelligence-Worker/1.0',
  });
  if (HI_ACCESS_CLIENT_ID && HI_ACCESS_CLIENT_SECRET) {
    headers.set('CF-Access-Client-Id', HI_ACCESS_CLIENT_ID);
    headers.set('CF-Access-Client-Secret', HI_ACCESS_CLIENT_SECRET);
  }
  return { origin, headers };
}

interface WorkspaceForward {
  path: string;
  token?: string;
  nonce?: string;
  source?: string;
  account?: string;
  share?: string;
  local?: boolean;
}

export async function workspaceProxy(request: Request, env: WorkspaceEnvironment, { path, token, nonce, source, account, share, local }: WorkspaceForward) {
  const url = new URL(request.url);
  const limit = path === '/conversations/import' ? IMPORT_LIMIT : messageBodyLimit(path, request.method);
  const write = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method);
  if (!write && request.method !== 'GET') return workspaceError(405, 'method_not_allowed');
  if (write && (request.headers.get('Origin') !== url.origin || request.headers.get('X-HI-CSRF') !== '1')) return workspaceError(403, 'invalid_origin');

  const backend = backendRequest(env, url, local);
  if (!backend) return workspaceError(503, 'storage_unavailable');
  const { origin, headers } = backend;

  let body: Uint8Array<ArrayBuffer> | undefined;
  if (request.body) {
    if (!write) return workspaceError(415, 'json_required');
    const json = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() === 'application/json';
    if (Number(request.headers.get('Content-Length')) > limit) return workspaceError(413, 'body_too_large');

    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.length && !json) {
          await reader.cancel();
          return workspaceError(415, 'json_required');
        }
        if (length + value.length > limit) {
          await reader.cancel();
          return workspaceError(413, 'body_too_large');
        }
        chunks.push(value);
        length += value.length;
      }
    } catch {
      return workspaceError(400, 'invalid_body');
    } finally {
      reader.releaseLock();
    }
    if (length) {
      body = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.length; }
    }
  }

  // Assign to an already validated URL so a client path cannot override the origin.
  origin.pathname = path;
  if (token) headers.set('X-HI-Session', token);
  if (nonce) headers.set('X-HI-Nonce', nonce);
  if (account) headers.set('X-HI-Account', account);
  if (source) headers.set('X-HI-Auth-Source', source);
  if (share) headers.set('X-HI-Share', share);
  const revision = request.headers.get('X-HI-Revision') ?? '';
  if (/^[a-f0-9]{64}$/u.test(revision)) headers.set('X-HI-Revision', revision);
  if (body) headers.set('Content-Type', 'application/json');

  const streaming = request.method === 'POST' && (path === TEMPORARY_GENERATION_PATH ||
    /^\/conversations\/[a-f0-9-]+\/(?:generate|regenerate)$/u.test(origin.pathname) ||
    /^\/sharing\/[a-f0-9-]+\/[a-f0-9-]+\/generate$/u.test(origin.pathname));
  const summarizes = request.method === 'POST' && /^\/conversations\/[a-f0-9-]+\/summary$/u.test(path);
  const generatesImage = request.method === 'POST' && (path.endsWith('/generate-image') || ['/guest/image', '/temporary/image'].includes(path));
  const imageFile = request.method === 'GET' && /^(?:\/generated-image\/|\/public-share\/image\/)/u.test(path);
  const downloadFile = request.method === 'GET' && /^(?:\/generated-file\/|\/public-share\/file\/)/u.test(path);
  const timeout = streaming ? GENERATION_LEASE_AGE + 5000 : summarizes || generatesImage || path === '/account/export' || path === SPEECH_TRANSLATION_PATH ? 70_000
    : path === CALENDAR_PATH || path.startsWith(CALENDAR_PATH + '/') ? 45_000 : path.startsWith(PLACES_PATH + '/') ? 25_000 : path === PROVIDER_CHECK_PATH ? PROVIDER_CHECK_TIMEOUT + 3000 : 8000;
  try {
    const upstream = await fetch(origin, {
      method: request.method, headers, body, redirect: 'manual', signal: AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]),
    });
    const contentType = upstream.headers.get('Content-Type')?.split(';')[0];
    const validStream = streaming && upstream.status === 200 && contentType === GENERATION_CONTENT_TYPE;
    const validImage = imageFile && upstream.status === 200 && contentType === 'image/jpeg';
    const disposition = upstream.headers.get('Content-Disposition') ?? '';
    const validFile = downloadFile && upstream.status === 200 && contentType && Object.values(FILE_MIME).includes(contentType) &&
      /^attachment; filename="[a-zA-Z0-9_-]+\.[a-z0-9]+"$/u.test(disposition);
    if ((!validStream && !validImage && !validFile && contentType !== 'application/json') || (upstream.status >= 500 && !generatesImage && !(path === '/auth/google' && upstream.status === 503))) return workspaceError(503, 'storage_unavailable');
    if (downloadFile && upstream.ok && !validFile) return workspaceError(503, 'storage_unavailable');
    const outgoing = new Headers({
      'Content-Type': validFile ? contentType : validImage ? 'image/jpeg' : (validStream ? GENERATION_CONTENT_TYPE : 'application/json') + '; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    });
    if (validFile) {
      outgoing.set('Content-Disposition', disposition);
      outgoing.set('Content-Security-Policy', "sandbox; default-src 'none'");
    }
    if (upstream.ok && ['/auth/challenge', '/auth/google', TWO_FACTOR_VERIFY, '/account/logout', '/account'].includes(path)) {
      // Workers provides getAll for Set-Cookie on runtimes without getSetCookie.
      const headers = upstream.headers as Headers & { getAll?(name: string): string[] };
      const cookies = headers.getSetCookie?.() ?? headers.getAll?.('Set-Cookie') ?? [];
      for (const cookie of cookies) {
        if (/^__Host-hi-google(?:-nonce|-mfa)?=/u.test(cookie)) outgoing.append('Set-Cookie', cookie);
      }
    }
    if (upstream.ok && path === '/account/export') {
      outgoing.set('Content-Disposition', 'attachment; filename="habibi-intelligence-account.json"');
    }
    const retry = upstream.headers.get('Retry-After');
    if (retry) outgoing.set('Retry-After', retry);
    return new Response(upstream.body, { status: upstream.status, headers: outgoing });
  } catch {
    console.warn(JSON.stringify({ event: 'workspace_backend_unavailable' }));
    return workspaceError(503, 'storage_unavailable');
  }
}
