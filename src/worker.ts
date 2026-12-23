import { relayFlux, type FluxBinding } from '../functions/_flux';
import type { ImagesBinding } from '../functions/_image-reference';
import { FLUX_RELAY_PATH, LEGACY_FLUX_RELAY_PATH } from './flux-contract';
import { relayGemma, type GemmaBinding } from '../functions/_gemma';
import { guestAction, guestEnabled, validGuest, type GuestEnvironment } from '../functions/_guest';
import { googlePage, twoFactorPage } from '../functions/_google-pages';
import { renderHelpPage, renderLegalPage } from '../functions/_legal';
import { workspaceError, workspaceProxy } from '../functions/_workspace';
import { GEMMA_RELAY_PATH } from './gemma-relay-contract';
import { GOOGLE_CHALLENGE, GOOGLE_CLIENT_ID, GOOGLE_PENDING, GOOGLE_SESSION, SESSION_TOKEN, TWO_FACTOR_PAGE, TWO_FACTOR_VERIFY } from './google-contract';
import { LEGAL_LINKS } from './legal-links';
import { API_PATH } from './workspace-contract';
import { WEATHER_LOCATIONS_PATH, WEATHER_PATH } from './weather-contract';
import { findWeatherLocations, workspaceWeather } from '../functions/_weather';
import { sharedLinkPage } from '../functions/_sharing-page';
import { relayExa } from '../functions/_exa';
import { finishCalendarConnection } from '../functions/_calendar';
import { CALENDAR_CALLBACK_PATH } from './calendar-contract';
import { receiveSecurityEvent, type RiscEnvironment } from '../functions/_risc';
import { GOOGLE_SECURITY_REASON, RISC_PATH } from './risc-contract';
import { EXA_RELAY_PATH } from './web-search-contract';
import { notificationTarget } from './notification-contract';
import { APPROXIMATE_LOCATION_PATH, PLACES_MAP_PATH } from './location-contract';
import { approximateLocation, placesMapPage } from '../functions/_location';

interface WorkerEnvironment extends RiscEnvironment, GuestEnvironment {
  GOOGLE_CLIENT_ID?: string;
  HI_LOCAL_DEVELOPMENT?: string;
  AI?: GemmaBinding & FluxBinding;
  IMAGES?: ImagesBinding;
  HI_WORKERS_FREE_VERIFIED?: string;
  EXA_API_KEY?: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const PUBLIC_HOST = 'intelligence.habibiland.org';
const publicAssets = new Set(['/favicon.ico', '/habibi-intelligence-logo.png', '/habibi-intelligence-mark.svg',
  '/habibi-intelligence-mark.png', '/google-login.js', '/two-factor.js', '/google-login.css', '/google-access.css', '/site.css', '/home.css', '/home.js',
  '/providers/chatgpt.svg', '/providers/claude.svg', '/providers/google-calendar.svg', '/site/gemini.webp', '/site/lake.webp',
  ...['chat', 'today', 'welcome', 'desktop'].flatMap((name) => ['dark', 'light'].map((scheme) => `/site/app-${name}-${scheme}.webp`)),
  '/shared-conversation.css', '/shared-conversation.js', '/manifest.webmanifest', '/service-worker.js', '/pwa/register.js',
  '/pwa/icon-192.png', '/pwa/icon-512.png', '/pwa/apple-touch-icon.png', '/pwa/maskable-512.png', '/pwa/badge-96.png',
  '/pwa/offline', '/pwa/offline.css', '/pwa/offline.js', '/pwa/vault.js', '/pwa/mobile-ui-v2.css', '/places-map.js']);

function documentHeaders(headers: Headers, login: boolean, workspace = false, shared = false) {
  headers.set('Cache-Control', 'private, no-store');
  headers.set('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'" + (login ? ' https://accounts.google.com/gsi/client' : ''),
    "style-src 'self' 'unsafe-inline'" + (login ? ' https://accounts.google.com/gsi/style' : ''),
    "img-src 'self' https://lh3.googleusercontent.com" + (workspace ? " blob: data:" : shared ? " blob: data:" : ""),
    // KaTeX ships one small maths font inlined as a data: URL in the reply stylesheet.
    "font-src 'self'" + (workspace || shared ? " data:" : ""),
    "connect-src 'self'" + (login ? ' https://accounts.google.com/gsi/' : ''),
    "frame-src " + (login ? 'https://accounts.google.com/gsi/' : workspace ? "'self'" : "'none'"),
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '));
  headers.set('Cross-Origin-Opener-Policy', login ? 'same-origin-allow-popups' : 'same-origin');
  const identity = login ? 'identity-credentials-get=(self "https://accounts.google.com")' : 'identity-credentials-get=()';
  headers.set('Permissions-Policy', identity + (workspace ? ', microphone=(self), camera=(self), geolocation=(self)' : ', microphone=(), camera=(), geolocation=()'));
  headers.set('Referrer-Policy', login ? 'strict-origin-when-cross-origin' : 'same-origin');
  headers.set('X-Content-Type-Options', 'nosniff');
}

function html(body: string, status = 200, login = false, head = false, localHttp = false) {
  const headers = new Headers({ 'Content-Type': 'text/html; charset=utf-8' });
  documentHeaders(headers, login);
  if (login && localHttp) headers.set('Referrer-Policy', 'no-referrer-when-downgrade');
  return new Response(head ? null : body, { headers, status });
}

function cookie(request: Request, name: string) {
  const prefix = name + '=';
  const token = request.headers.get('Cookie')?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(prefix))?.slice(prefix.length);
  return token && SESSION_TOKEN.test(token) ? token : undefined;
}

async function handle(request: Request, env: WorkerEnvironment, url: URL, local: boolean) {
  const path = url.pathname;
  if (path === FLUX_RELAY_PATH || path === LEGACY_FLUX_RELAY_PATH) {
    return relayFlux(request, env.HI_BACKEND_KEY, env.AI, env.HI_WORKERS_FREE_VERIFIED === 'true', path === LEGACY_FLUX_RELAY_PATH,
      { apiKey: env.EXA_API_KEY, images: env.IMAGES });
  }
  if (path === GEMMA_RELAY_PATH) return relayGemma(request, env.HI_BACKEND_KEY, env.AI);
  if (path === EXA_RELAY_PATH) return relayExa(request, env.HI_BACKEND_KEY, env.EXA_API_KEY);

  if (path === RISC_PATH) return receiveSecurityEvent(request, env, local);

  if (path === '/guest/login' || path === '/guest/logout') return guestAction(request, url, env, local);
  const token = cookie(request, GOOGLE_SESSION);
  const pending = cookie(request, GOOGLE_PENDING);
  if (path === CALENDAR_CALLBACK_PATH) {
    if (request.method !== 'GET') return workspaceError(405, 'method_not_allowed');
    return finishCalendarConnection(url, env, token, local);
  }
  if (path === '/api/guest-image') {
    if (!await validGuest(request, env, local)) return workspaceError(401, 'sign_in_required');
    return workspaceProxy(request, env, { path: '/guest/image', source: request.headers.get('CF-Connecting-IP') ?? '127.0.0.1', local });
  }
  if (path === '/api/public-share' || /^\/api\/public-share\/(?:image\/[a-f0-9-]+|file\/[a-f0-9-]+\/[a-f0-9-]+)$/u.test(path)) {
    if (request.method !== 'GET') return workspaceError(405, 'method_not_allowed');
    const share = request.headers.get('X-HI-Share') ?? '';
    if (!/^[a-f0-9]{64}$/u.test(share)) return workspaceError(404, 'conversation_not_found');
    return workspaceProxy(request, env, {
      path: path.slice(4), token, share, source: request.headers.get('CF-Connecting-IP') ?? '127.0.0.1', local,
    });
  }
  if (path === WEATHER_PATH || path === WEATHER_LOCATIONS_PATH) {
    if (request.method !== 'GET') return workspaceError(405, 'method_not_allowed');
    if (!token && !await validGuest(request, env, local)) return workspaceError(401, 'sign_in_required');
    const source = request.headers.get('CF-Connecting-IP') ?? '127.0.0.1';
    if (env.HI_LOGIN_RATE && !(await env.HI_LOGIN_RATE.limit({ key: `weather:${path}:${source}` })).success) {
      return workspaceError(429, 'rate_limited', { 'Retry-After': '60' });
    }
    return path === WEATHER_PATH ? workspaceWeather(url.searchParams) : findWeatherLocations(url.searchParams);
  }
  if (path === APPROXIMATE_LOCATION_PATH) {
    if (request.method !== 'GET') return workspaceError(405, 'method_not_allowed');
    if (!token) return workspaceError(401, 'sign_in_required');
    return approximateLocation(request);
  }
  if (path === API_PATH || path.startsWith(API_PATH + '/')) {
    const upstreamPath = path.slice(API_PATH.length) || '/';
    if (upstreamPath === TWO_FACTOR_VERIFY) {
      if (request.method !== 'POST') return workspaceError(405, 'method_not_allowed');
      if (!pending) return workspaceError(401, 'sign_in_required');
      return workspaceProxy(request, env, { path: upstreamPath, token: pending, local });
    }
    if (['/auth/google', '/auth/challenge'].includes(upstreamPath)) {
      if (request.method !== 'POST') return workspaceError(405, 'method_not_allowed');
      if (request.headers.get('Origin') !== url.origin || request.headers.get('X-HI-CSRF') !== '1') {
        return workspaceError(403, 'invalid_origin');
      }
      if (!GOOGLE_CLIENT_ID.test(env.GOOGLE_CLIENT_ID ?? '') || (!local && !env.HI_LOGIN_RATE)) {
        return workspaceError(503, 'storage_unavailable');
      }
      const source = request.headers.get('CF-Connecting-IP') ?? '127.0.0.1';
      if (env.HI_LOGIN_RATE && !(await env.HI_LOGIN_RATE.limit({ key: source })).success) {
        return workspaceError(429, 'rate_limited', { 'Retry-After': '60' });
      }
      return workspaceProxy(request, env, { path: upstreamPath, token, nonce: cookie(request, GOOGLE_CHALLENGE), source, local });
    }
    if (!token) return workspaceError(401, 'sign_in_required');
    const account = request.headers.get('X-HI-Account') ?? undefined;
    if (account && !/^[a-f0-9-]{36}$/u.test(account)) return workspaceError(400, 'invalid_account');
    return workspaceProxy(request, env, { path: upstreamPath, token, account, local });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return workspaceError(405, 'method_not_allowed');
  const head = request.method === 'HEAD';
  const redirect = (location: string) => new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store' } });
  if (path === '/launch') {
    if (token) return redirect('/workspace');
    if (pending) return redirect(TWO_FACTOR_PAGE);
    return await validGuest(request, env, local) ? redirect('/guest') : redirect('/login');
  }
  if (path === '/share') {
    const page = html(sharedLinkPage(), 200, false, head);
    documentHeaders(page.headers, false, false, true);
    page.headers.set('Referrer-Policy', 'no-referrer');
    return page;
  }
  if (path === TWO_FACTOR_PAGE) {
    if (token) return redirect('/workspace');
    return pending ? html(twoFactorPage(), 200, false, head) : redirect('/login');
  }
  const legal = LEGAL_LINKS.find((link) => link.path === path || '/legal/' + link.id === path);
  if (legal) return html(renderLegalPage(legal), 200, false, head);
  if (path === '/help') return html(renderHelpPage(), 200, false, head);
  if (path === '/') return html(googlePage(undefined, 'home', Boolean(token)), 200, false, head);
  if (path === '/login') return html(googlePage(env.GOOGLE_CLIENT_ID, 'login', false, {
    enabled: guestEnabled(env, local), feedback: url.searchParams.get('guest'),
  }, url.searchParams.get('notice') === GOOGLE_SECURITY_REASON), 200, true, head, local && url.protocol === 'http:');
  if (path === '/access-denied') return html(googlePage(undefined, 'denied'), 403, false, head);
  if (path === PLACES_MAP_PATH) return placesMapPage(head);
  if (path === '/pwa/offline.html') return redirect('/pwa/offline');
  if (publicAssets.has(path)) {
    const asset = await env.ASSETS.fetch(request);
    if (!['/manifest.webmanifest', '/service-worker.js', '/pwa/offline'].includes(path)) return asset;
    const headers = new Headers(asset.headers);
    if (path === '/pwa/offline') documentHeaders(headers, false);
    else {
      headers.set('Cache-Control', 'no-cache');
      if (path === '/manifest.webmanifest') headers.set('Content-Type', 'application/manifest+json; charset=utf-8');
    }
    return new Response(asset.body, { status: asset.status, headers });
  }

  if (path === '/guest/session') {
    return await validGuest(request, env, local)
      ? Response.json({ guest: true }, { headers: { 'Cache-Control': 'no-store' } })
      : workspaceError(401, 'sign_in_required');
  }
  const guestPage = path === '/guest' || path === '/guest/';
  const workspace = path === '/workspace' || path === '/workspace/' || path === '/index.html';
  const privateAsset = path.startsWith('/assets/') || path.startsWith('/providers/') || path === '/tech-kidz-workspace.png';
  if (!workspace && !guestPage && !privateAsset) return new Response('Not found', { status: 404 });
  const next = workspace && url.search ? notificationTarget('/workspace' + url.search) : undefined;
  const nextQuery = next && next !== '/workspace' ? '?next=' + encodeURIComponent(next) : '';
  const signIn = () => redirect('/login' + nextQuery);
  if (guestPage && !await validGuest(request, env, local)) return signIn();
  if (workspace && !token) return pending ? redirect(TWO_FACTOR_PAGE + nextQuery) : signIn();
  if (privateAsset && !token && !await validGuest(request, env, local)) return workspaceError(401, 'sign_in_required');
  // Validate against the Pi on every workspace document load. Bundled assets are
  // static files with no user data. Account data comes only from the protected API.
  if (workspace) {
    const check = await workspaceProxy(new Request(url), env, { path: '/auth/session', token, local });
    if (check.status === 401) {
      const { reason } = await check.json() as { reason?: string };
      return reason === GOOGLE_SECURITY_REASON ? redirect('/login?notice=' + reason + nextQuery.replace('?', '&')) : signIn();
    }
    if (!check.ok) return html(googlePage(undefined, 'unavailable'), 503, false, head);
  }
  const asset = await env.ASSETS.fetch(guestPage ? new Request(new URL('/workspace', url), request) : request);
  const headers = new Headers(asset.headers);
  if (headers.get('Content-Type')?.startsWith('text/html')) {
    if (!workspace && !guestPage) return new Response('Not found', { status: 404 });
    documentHeaders(headers, false, true);
  }
  else headers.set('Cache-Control', 'private, no-store');
  return new Response(asset.body, { status: asset.status, headers });
}

export default {
  async fetch(request: Request, env: WorkerEnvironment): Promise<Response> {
    const url = new URL(request.url);
    const local = env.HI_LOCAL_DEVELOPMENT === 'true' && ['localhost', '127.0.0.1'].includes(url.hostname);
    if (!local && (url.hostname !== PUBLIC_HOST || url.protocol !== 'https:' || url.port)) {
      url.host = PUBLIC_HOST;
      url.protocol = 'https:';
      url.port = '';
      return Response.redirect(url.toString(), 308);
    }
    const response = await handle(request, env, url, local);
    if (local) return response;
    const outgoing = new Response(response.body, response);
    outgoing.headers.set('Strict-Transport-Security', 'max-age=31536000');
    return outgoing;
  },
};
