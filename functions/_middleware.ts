import { LEGAL_LINKS } from '../src/legal-links';
import { renderLegalLinks, renderLegalPage } from './_legal';

interface AuthEnvironment {
  PASSCODE?: string;
  SESSION_SECRET?: string;
}

interface PagesContext {
  request: Request;
  env: AuthEnvironment;
  next: () => Promise<Response>;
}

const LOGIN_PATH = '/__habibi/login';
const PUBLIC_LOGIN_ASSETS = new Set([
  '/favicon.ico',
  '/habibi-intelligence-logo.png',
  '/habibi-intelligence-mark.png',
  '/habibi-intelligence-mark.svg',
]);
const SESSION_COOKIE = 'hi_session';
const SESSION_LIFETIME_SECONDS = 60 * 60 * 12;
const textEncoder = new TextEncoder();

function responseHeaders(extra?: HeadersInit) {
  const headers = new Headers(extra);
  headers.set('Cache-Control', 'no-store, max-age=0');
  headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  return headers;
}

function htmlResponse(body: string, status = 200, extra?: HeadersInit) {
  const headers = responseHeaders(extra);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  return new Response(body, { status, headers });
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]!);
}

function safeReturnPath(value: string | null, requestUrl: string) {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  try {
    const base = new URL(requestUrl);
    const destination = new URL(value, base);
    return destination.origin === base.origin ? `${destination.pathname}${destination.search}${destination.hash}` : '/';
  } catch {
    return '/';
  }
}

function loginPage(returnTo: string, invalid = false) {
  const safePath = escapeHtml(returnTo);
  const error = invalid ? '<p id="passcode-error" class="error" role="alert">That passcode could not be verified. Try again.</p>' : '';
  return htmlResponse(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="dark">
    <meta name="theme-color" content="#10091c">
    <link rel="icon" type="image/png" href="/habibi-intelligence-logo.png">
    <title>Unlock Habibi Intelligence</title>
    <style>
      :root {
        color-scheme: dark;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
        background: #10091c;
        color: #faf7ff;
        font-synthesis: none;
        -webkit-font-smoothing: antialiased;
      }
      * { box-sizing: border-box; }
      body {
        min-height: 100vh;
        min-height: 100svh;
        margin: 0;
        padding: clamp(16px, 5vw, 72px);
        display: grid;
        place-items: center;
        background:
          radial-gradient(ellipse at 9% 12%, #361b59 0%, transparent 48%),
          radial-gradient(ellipse at 92% 90%, #29133e 0%, transparent 43%),
          #10091c;
      }
      main {
        display: grid;
        grid-template-columns: 1.1fr 1fr;
        width: min(100%, 1000px);
        min-height: 530px;
        overflow: hidden;
        border: 1px solid #e3caff35;
        border-radius: 28px;
        background: #1a1128;
        box-shadow: 0 32px 100px #08041190, 0 0 55px #8c3cd71c;
      }
      .artwork {
        position: relative;
        isolation: isolate;
        display: grid;
        place-items: center;
        overflow: hidden;
        border-inline-end: 1px solid #e3caff29;
        background:
          radial-gradient(ellipse at 50% 47%, #5e2e95 0%, #2a1647 50%, #180f2b 85%);
      }
      .artwork::before {
        content: "";
        position: absolute;
        inset: 0;
        z-index: -1;
        background: radial-gradient(circle, #e7d4ff52 1px, transparent 1.5px) 0 0 / 23px 23px;
        mask-image: radial-gradient(ellipse, #000 15%, transparent 78%);
      }
      .artwork::after {
        content: "";
        position: absolute;
        inset: 0;
        z-index: -1;
        background:
          radial-gradient(circle at 17% 20%, #f0ddff 0 1px, transparent 3px),
          radial-gradient(circle at 82% 29%, #dbb8ff 0 1px, transparent 3px),
          radial-gradient(circle at 14% 70%, #b176e7 0 1px, transparent 3px),
          radial-gradient(circle at 76% 83%, #f0ddff 0 1px, transparent 3px),
          linear-gradient(138deg, transparent 40%, #ca9cff17 49%, #e3b4ff30 50%, transparent 57%);
      }
      .orbit {
        grid-area: 1 / 1;
        position: relative;
        width: 79%;
        max-width: 390px;
        aspect-ratio: 1;
        border-radius: 50%;
        border: 1px solid #d5a9ff35;
        box-shadow: 0 0 58px #ad4fff23, inset 0 0 42px #ad4fff21;
      }
      .orbit::before, .orbit::after {
        content: "";
        position: absolute;
        border: 1px solid #e1bdff35;
        border-radius: 50%;
      }
      .orbit::before { inset: 11%; }
      .orbit::after {
        inset: 27% -11%;
        transform: rotate(-34deg);
        border-color: #e1bdff36 #f3d8ff85 #e1bdff36 #f3d8ff85;
      }
      .orbit-light {
        position: absolute;
        inset: -1px;
        border-radius: 50%;
        animation: orbit 24s linear infinite;
      }
      .orbit-light::before {
        content: "";
        position: absolute;
        inset: -3px calc(50% - 4px) auto;
        height: 8px;
        border-radius: 50%;
        background: #f5e1ff;
        box-shadow: 0 0 8px 2px #f0c0ff, 0 0 25px 5px #a34cff;
      }
      @keyframes orbit { to { transform: rotate(1turn); } }
      .mark-glow, .mark {
        grid-area: 1 / 1;
        width: min(42%, 210px);
        height: auto;
      }
      .mark-glow { opacity: .48; filter: blur(30px); }
      .mark { filter: drop-shadow(0 10px 19px #1a073169); }
      .access {
        align-self: center;
        min-width: 0;
        padding: 46px clamp(28px, 5vw, 68px);
      }
      .brand {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 42px;
        font-size: 15px;
        font-weight: 650;
        letter-spacing: -.02em;
      }
      .brand img {
        display: block;
        border-radius: 11px;
        box-shadow: 0 0 22px #a452ed40;
      }
      h1 {
        margin: 0 0 12px;
        font-size: clamp(36px, 4.4vw, 58px);
        font-weight: 680;
        line-height: .99;
        letter-spacing: -.065em;
      }
      .intro {
        margin: 0 0 32px;
        color: #cdbdda;
        font-size: 15px;
        line-height: 1.55;
      }
      label {
        display: block;
        margin-bottom: 8px;
        color: #f0e6fa;
        font-size: 13px;
        font-weight: 600;
      }
      input, button {
        width: 100%;
        min-height: 52px;
        padding: 0 15px;
        border-radius: 12px;
        font: inherit;
      }
      input {
        border: 1px solid #836b98;
        background: #100a1a;
        color: #faf7ff;
        font-size: 16px;
        letter-spacing: .12em;
      }
      input:focus-visible, button:focus-visible {
        outline: 2px solid #d9b8ff;
        outline-offset: 3px;
      }
      button {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 9px;
        margin-top: 14px;
        border: 1px solid #c9a3ff66;
        background: linear-gradient(110deg, #7932c4, #6627aa);
        box-shadow: 0 7px 24px #8737d73d;
        color: #fff;
        font-size: 15px;
        font-weight: 650;
        cursor: pointer;
        transition: filter .2s ease, box-shadow .2s ease;
      }
      button:hover { filter: brightness(1.12); box-shadow: 0 7px 28px #a556f45e; }
      .legal-links {
        display: flex;
        flex-wrap: wrap;
        gap: 7px 14px;
        margin-top: 24px;
        font-size: 12px;
        line-height: 1.5;
      }
      .legal-links a { color: #e3c6fb; text-underline-offset: 3px; }
      .legal-links a:focus-visible { outline: 2px solid #d9b8ff; outline-offset: 3px; }
      .error { margin: 13px 0 0; color: #ffc0d5; font-size: 13px; line-height: 1.45; }
      @media (max-width: 680px) {
        main { grid-template-columns: minmax(0, 1fr); min-height: auto; max-width: 460px; border-radius: 22px; }
        .artwork { min-height: clamp(170px, 44vw, 235px); border-inline-end: 0; border-bottom: 1px solid #e3caff29; }
        .orbit { width: min(43%, 175px); }
        .mark-glow, .mark { width: min(27%, 100px); }
        .access { padding: 27px clamp(19px, 6vw, 34px) 34px; }
        .brand { margin-bottom: 26px; }
        .brand img { width: 34px; height: 34px; border-radius: 9px; }
        .intro { margin-bottom: 24px; }
      }
      @media (prefers-reduced-motion: reduce) {
        .orbit-light { animation: none; }
        button { transition: none; }
      }
    </style>
  </head>
  <body>
    <main>
      <div class="artwork" aria-hidden="true">
        <div class="orbit"><span class="orbit-light"></span></div>
        <img class="mark-glow" src="/habibi-intelligence-mark.svg" width="168" height="157" alt="">
        <img class="mark" src="/habibi-intelligence-mark.png" width="168" height="157" alt="">
      </div>
      <div class="access">
        <div class="brand"><img src="/habibi-intelligence-logo.png" width="42" height="42" alt="">habibi intelligence</div>
        <h1>Welcome back</h1>
        <p class="intro">Enter the workspace passcode to continue.</p>
        <form action="${LOGIN_PATH}" method="post">
          <input type="hidden" name="returnTo" value="${safePath}">
          <label for="passcode">Passcode</label>
          <input id="passcode" name="passcode" type="password" inputmode="numeric" autocomplete="current-password" required autofocus${invalid ? ' aria-invalid="true" aria-describedby="passcode-error"' : ''}>
          <button type="submit">Unlock workspace <span aria-hidden="true">→</span></button>
          ${error}
        </form>
        ${renderLegalLinks()}
      </div>
    </main>
  </body>
</html>`, invalid ? 401 : 200);
}

function base64Url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

function fromBase64Url(value: string) {
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function hmacKey(secret: string) {
  return crypto.subtle.importKey('raw', textEncoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function createSessionToken(secret: string) {
  const expiresAt = String(Math.floor(Date.now() / 1000) + SESSION_LIFETIME_SECONDS);
  const key = await hmacKey(secret);
  const signature = await crypto.subtle.sign('HMAC', key, textEncoder.encode(`habibi-session-v1:${expiresAt}`));
  return `${expiresAt}.${base64Url(new Uint8Array(signature))}`;
}

async function hasValidSession(request: Request, secret: string) {
  const cookies = request.headers.get('Cookie')?.split(';') ?? [];
  const token = cookies.map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
  if (!token) return false;

  const [expiresAt, signature, extra] = token.split('.');
  if (extra !== undefined || !/^\d{10,12}$/u.test(expiresAt ?? '') || !signature) return false;
  if (Number(expiresAt) <= Math.floor(Date.now() / 1000)) return false;

  try {
    return await crypto.subtle.verify(
      'HMAC',
      await hmacKey(secret),
      fromBase64Url(signature),
      textEncoder.encode(`habibi-session-v1:${expiresAt}`),
    );
  } catch {
    return false;
  }
}

async function matchesPasscode(attempt: string, expected: string) {
  const normalize = (value: string) => value.replace(/\s+/gu, '');
  const [attemptHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', textEncoder.encode(normalize(attempt))),
    crypto.subtle.digest('SHA-256', textEncoder.encode(normalize(expected))),
  ]);
  const left = new Uint8Array(attemptHash);
  const right = new Uint8Array(expectedHash);
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

function unavailableResponse() {
  return htmlResponse('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Temporarily unavailable</title><body><main><h1>Workspace unavailable</h1><p>Access has not been configured yet. Please contact the site owner.</p></main></body></html>', 503, { 'Retry-After': '300' });
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);
  const policy = LEGAL_LINKS.find(({ path }) => path === url.pathname);
  if (policy) {
    if (request.method === 'HEAD') {
      return new Response(null, { headers: responseHeaders({ 'Content-Type': 'text/html; charset=utf-8' }) });
    }
    if (request.method !== 'GET') {
      return new Response(null, { status: 405, headers: responseHeaders({ Allow: 'GET, HEAD' }) });
    }
    return htmlResponse(renderLegalPage(policy));
  }

  const passcode = env.PASSCODE;
  const sessionSecret = env.SESSION_SECRET;
  const passcodeConfigured = Boolean(passcode);
  const sessionSecretConfigured = Boolean(sessionSecret);
  const sessionSecretLengthValid = (sessionSecret?.length ?? 0) >= 32;
  if (!passcode || !sessionSecret || !sessionSecretLengthValid) {
    console.error(JSON.stringify({
      event: 'access_configuration_unavailable',
      passcodeConfigured,
      sessionSecretConfigured,
      sessionSecretLengthValid,
    }));
    return unavailableResponse();
  }

  if (url.pathname === LOGIN_PATH) {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: responseHeaders({ Allow: 'POST' }) });
    const contentType = request.headers.get('Content-Type') ?? '';
    if (!contentType.toLowerCase().startsWith('application/x-www-form-urlencoded')) {
      return new Response('Unsupported request', { status: 415, headers: responseHeaders() });
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return new Response('Invalid request', { status: 400, headers: responseHeaders() });
    }
    const entered = form.get('passcode');
    const returnTo = safeReturnPath(typeof form.get('returnTo') === 'string' ? form.get('returnTo') as string : null, request.url);
    if (typeof entered !== 'string' || !(await matchesPasscode(entered, passcode))) {
      return loginPage(returnTo, true);
    }

    const token = await createSessionToken(sessionSecret);
    return new Response(null, {
      status: 303,
      headers: responseHeaders({
        Location: returnTo,
        'Set-Cookie': `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_LIFETIME_SECONDS}; HttpOnly; Secure; SameSite=Strict`,
      }),
    });
  }

  if (await hasValidSession(request, sessionSecret)) return context.next();

  if (PUBLIC_LOGIN_ASSETS.has(url.pathname)) return context.next();

  const acceptsHtml = (request.headers.get('Accept') ?? '').includes('text/html');
  const returnTo = acceptsHtml ? safeReturnPath(`${url.pathname}${url.search}`, request.url) : '/';
  return loginPage(returnTo, false);
}
