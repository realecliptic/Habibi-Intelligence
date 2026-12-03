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
  const error = invalid ? '<p class="error" role="alert">That passcode could not be verified. Try again.</p>' : '';
  return htmlResponse(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <title>Unlock Habibi Intelligence</title>
    <style>
      :root { color-scheme: light dark; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; font-synthesis: none; text-rendering: optimizeLegibility; -webkit-font-smoothing: antialiased; --bg: #f5f7f4; --surface: #fcfdfb; --line: #d2ddd6; --text: #202b27; --muted: #596e64; --accent: #246858; --accent-on: #fff; --error: #a64232; }
      @media (prefers-color-scheme: dark) { :root { --bg: #141c19; --surface: #1b2521; --line: #394940; --text: #f1f4f0; --muted: #b2c0b7; --accent: #91cbb3; --accent-on: #17231e; --error: #ffb5a6; } }
      * { box-sizing: border-box; }
      body { display: grid; min-height: 100vh; margin: 0; padding: 24px; place-items: center; background: var(--bg); color: var(--text); }
      main { width: min(100%, 380px); padding: 32px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
      .brand { display: flex; align-items: center; gap: 12px; margin-bottom: 30px; }
      .brand img { width: 42px; height: 42px; border-radius: 7px; object-fit: cover; }
      .brand strong { font-size: 14px; font-weight: 650; letter-spacing: -.02em; }
      h1 { margin: 0 0 8px; font-size: 25px; font-weight: 620; letter-spacing: -.04em; }
      .intro { margin: 0 0 24px; color: var(--muted); font-size: 14px; line-height: 1.55; }
      label { display: block; margin-bottom: 7px; font-size: 12px; font-weight: 600; }
      input { width: 100%; min-height: 44px; padding: 0 12px; border: 1px solid var(--line); border-radius: 7px; background: var(--bg); color: var(--text); font: inherit; font-size: 16px; letter-spacing: .08em; }
      input:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      button { width: 100%; min-height: 44px; margin-top: 13px; padding: 0 14px; border: 0; border-radius: 7px; background: var(--accent); color: var(--accent-on); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
      button:hover { filter: brightness(.96); }
      .error { margin: 12px 0 0; color: var(--error); font-size: 13px; line-height: 1.45; }
      @media (max-width: 420px) { main { padding: 25px 21px; } }
    </style>
  </head>
  <body>
    <main>
      <div class="brand"><img src="/habibi-intelligence-logo.png" alt=""><strong>habibi intelligence</strong></div>
      <h1>Welcome back</h1>
      <p class="intro">Enter the workspace passcode to continue.</p>
      <form action="${LOGIN_PATH}" method="post">
        <input type="hidden" name="returnTo" value="${safePath}">
        <label for="passcode">Passcode</label>
        <input id="passcode" name="passcode" type="password" inputmode="numeric" autocomplete="current-password" required autofocus>
        <button type="submit">Unlock workspace</button>
        ${error}
      </form>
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

  // The logo is deliberately public so the access screen can retain the brand.
  if (url.pathname === '/habibi-intelligence-logo.png' || url.pathname === '/favicon.ico') return context.next();

  const acceptsHtml = (request.headers.get('Accept') ?? '').includes('text/html');
  const returnTo = acceptsHtml ? safeReturnPath(`${url.pathname}${url.search}`, request.url) : '/';
  return loginPage(returnTo, false);
}
