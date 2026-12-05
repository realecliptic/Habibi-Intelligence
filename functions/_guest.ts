import { workspaceError } from './_workspace';

export const GUEST_COOKIE = '__Host-hi-guest';
const LOCAL_GUEST_COOKIE = 'hi-local-guest';
const SESSION_AGE = 12 * 60 * 60;
const enc = new TextEncoder();

export interface GuestEnvironment {
  PASSCODE?: string;
  SESSION_SECRET?: string;
  HI_LOGIN_RATE?: { limit(input: { key: string }): Promise<{ success: boolean }> };
}

export function guestEnabled(env: GuestEnvironment, local: boolean) {
  return Boolean(env.PASSCODE && env.PASSCODE.length <= 128 && (env.SESSION_SECRET?.length ?? 0) >= 32 &&
    (env.HI_LOGIN_RATE || local));
}

function signingKey(secret: string) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function sessionMessage(expiry: string, passcode: string) {
  return enc.encode(`habibi-guest-v1\n${expiry}\n${passcode}`);
}

function guestCookieName(url: URL, local: boolean) {
  return local && url.protocol === 'http:' ? LOCAL_GUEST_COOKIE : GUEST_COOKIE;
}

function guestCookie(url: URL, local: boolean, value: string, age: number) {
  const name = guestCookieName(url, local);
  const secure = name === GUEST_COOKIE ? ' Secure;' : '';
  return `${name}=${value}; Path=/;${secure} HttpOnly; SameSite=Lax; Max-Age=${age}`;
}

export async function validGuest(request: Request, env: GuestEnvironment, local: boolean) {
  if (!guestEnabled(env, local)) return false;
  const name = guestCookieName(new URL(request.url), local);
  const value = request.headers.get('Cookie')?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(name + '='))?.slice(name.length + 1) ?? '';
  const match = /^(\d{1,12})\.([a-f0-9]{64})$/u.exec(value);
  if (!match) return false;
  const [, expiry, signature] = match;
  const now = Math.floor(Date.now() / 1000);
  if (Number(expiry) <= now || Number(expiry) > now + SESSION_AGE) return false;
  const bytes = Uint8Array.from(signature.match(/../gu)!, (pair) => Number.parseInt(pair, 16));
  return crypto.subtle.verify('HMAC', await signingKey(env.SESSION_SECRET!), bytes, sessionMessage(expiry, env.PASSCODE!));
}

async function readPasscode(request: Request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded' ||
      Number(request.headers.get('Content-Length')) > 1024 || !request.body) return null;
  const reader = request.body.getReader();
  const buffer = new Uint8Array(1024);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > buffer.length) {
        await reader.cancel();
        return null;
      }
      buffer.set(value, length);
      length += value.length;
    }
    const passcode = new URLSearchParams(new TextDecoder().decode(buffer.subarray(0, length))).get('passcode');
    return passcode && passcode.length <= 128 ? passcode : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function guestRedirect(location: string, cookie?: string) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store' });
  if (cookie) headers.set('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers });
}

export async function guestAction(request: Request, url: URL, env: GuestEnvironment, local: boolean) {
  if (request.method !== 'POST') return workspaceError(405, 'method_not_allowed');
  if (request.headers.get('Origin') !== url.origin) return workspaceError(403, 'invalid_origin');
  if (url.pathname === '/guest/logout') return guestRedirect('/login', guestCookie(url, local, '', 0));
  if (!guestEnabled(env, local)) return workspaceError(503, 'guest_unavailable');

  const source = request.headers.get('CF-Connecting-IP') ?? '127.0.0.1';
  if (env.HI_LOGIN_RATE && !(await env.HI_LOGIN_RATE.limit({ key: 'guest:' + source })).success) {
    return guestRedirect('/login?guest=limited');
  }

  const attempt = await readPasscode(request);
  if (!attempt) return guestRedirect('/login?guest=invalid');
  const key = await signingKey(env.SESSION_SECRET!);
  const actual = await crypto.subtle.sign('HMAC', key, enc.encode('guest-pin\n' + env.PASSCODE!));
  if (!await crypto.subtle.verify('HMAC', key, actual, enc.encode('guest-pin\n' + attempt))) {
    return guestRedirect('/login?guest=invalid');
  }
  const expiry = String(Math.floor(Date.now() / 1000) + SESSION_AGE);
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, sessionMessage(expiry, env.PASSCODE!)));
  const hex = Array.from(signature, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return guestRedirect('/guest', guestCookie(url, local, expiry + '.' + hex, SESSION_AGE));
}
