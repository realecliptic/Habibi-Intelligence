var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/access-routes.ts
var LOGOUT_PATH = "/__habibi/logout";
var PROFILE_PATH = "/__habibi/profile";

// functions/_session.ts
var textEncoder = new TextEncoder();
function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}
__name(base64Url, "base64Url");
function fromBase64Url(value) {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")), (character) => character.charCodeAt(0));
}
__name(fromBase64Url, "fromBase64Url");
function hmacKey(secret) {
  return crypto.subtle.importKey("raw", textEncoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
__name(hmacKey, "hmacKey");
async function seal(secret, purpose, value) {
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), textEncoder.encode(`${purpose}:${value}`));
  return `${value}.${base64Url(new Uint8Array(signature))}`;
}
__name(seal, "seal");
async function unseal(secret, purpose, token) {
  const split = token?.lastIndexOf(".") ?? -1;
  if (!token || split < 1 || token.length > 512) return void 0;
  const value = token.slice(0, split);
  const signature = token.slice(split + 1);
  if (!/^[A-Za-z0-9_-]{43}$/u.test(signature)) return void 0;
  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret),
      fromBase64Url(signature),
      textEncoder.encode(`${purpose}:${value}`)
    );
    return valid ? value : void 0;
  } catch {
    return void 0;
  }
}
__name(unseal, "unseal");
function readCookie(request, name) {
  const prefix = `${name}=`;
  return request.headers.get("Cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix))?.slice(prefix.length);
}
__name(readCookie, "readCookie");
function sessionCookie(name, value, age, sameSite) {
  return `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=${sameSite}`;
}
__name(sessionCookie, "sessionCookie");
function epochSeconds() {
  return Math.floor(Date.now() / 1e3);
}
__name(epochSeconds, "epochSeconds");
function isUnexpired(expiry) {
  return /^\d{10,12}$/u.test(expiry ?? "") && Number(expiry) > epochSeconds();
}
__name(isUnexpired, "isUnexpired");

// functions/_discord.ts
var DISCORD_LOGIN_PATH = "/__habibi/discord";
var DISCORD_CALLBACK_PATH = `${DISCORD_LOGIN_PATH}/callback`;
var DISCORD_ACCESS_ROLE = "Habibi Intelligence Access";
var DISCORD_SESSION_COOKIE = "__Host-hi-discord-session";
var DISCORD_STATE_COOKIE = "__Host-hi-discord-state";
var API = "https://discord.com/api/v10";
var AVATAR_CDN = "https://cdn.discordapp.com";
var TOKEN_ENDPOINT = "https://discord.com/api/oauth2/token";
var STATE_AGE = 600;
var SESSION_AGE = 3600;
var snowflake = /^[1-9]\d{16,19}$/u;
var randomValue = /^[A-Za-z0-9_-]{43}$/u;
function discordConfig(env) {
  const clientId = env.DISCORD_CLIENT_ID ?? "";
  const guildId = env.DISCORD_GUILD_ID ?? "";
  const roleId = env.DISCORD_ACCESS_ROLE_ID ?? "";
  const botToken = env.DISCORD_BOT_TOKEN;
  if (![clientId, guildId, roleId].every((id) => snowflake.test(id)) || roleId === guildId || !botToken) return void 0;
  return {
    clientId,
    guildId,
    roleId,
    botToken,
    sessionPurpose: `habibi-discord-v1:${clientId}:${guildId}:${roleId}`,
    statePurpose: `habibi-discord-state-v1:${clientId}:${guildId}:${roleId}`
  };
}
__name(discordConfig, "discordConfig");
function callbackUrl(url) {
  return new URL(DISCORD_CALLBACK_PATH, url.origin).href;
}
__name(callbackUrl, "callbackUrl");
async function startDiscordLogin(url, config, secret) {
  const state = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const token = await seal(secret, config.statePurpose, `${epochSeconds() + STATE_AGE}.${state}.${verifier}`);
  const authorize = new URL("https://discord.com/oauth2/authorize");
  authorize.search = new URLSearchParams({
    client_id: config.clientId,
    response_type: "code",
    redirect_uri: callbackUrl(url),
    scope: "identify",
    state,
    code_challenge: base64Url(new Uint8Array(challenge)),
    code_challenge_method: "S256"
  }).toString();
  return { location: authorize.href, cookie: sessionCookie(DISCORD_STATE_COOKIE, token, STATE_AGE, "Lax") };
}
__name(startDiscordLogin, "startDiscordLogin");
function discordFetch(url, init) {
  const headers = new Headers(init.headers);
  headers.set("User-Agent", "DiscordBot (https://intelligence.habibiland.org, 1.0)");
  return fetch(url, { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(5e3) });
}
__name(discordFetch, "discordFetch");
function unavailable(step, httpStatus) {
  const reference = httpStatus && httpStatus >= 300 ? `${step}-${httpStatus}` : step;
  console.warn(JSON.stringify({ event: "discord_sign_in_unavailable", reference }));
  return { status: "unavailable", reference };
}
__name(unavailable, "unavailable");
async function finishDiscordLogin(request, url, config, secret) {
  const stateData = await unseal(secret, config.statePurpose, readCookie(request, DISCORD_STATE_COOKIE));
  const [expiresAt, state, verifier] = stateData?.split(".") ?? [];
  const code = url.searchParams.get("code");
  const issuer = url.searchParams.get("iss");
  if (!isUnexpired(expiresAt) || !randomValue.test(state ?? "") || !randomValue.test(verifier ?? "") || state !== url.searchParams.get("state") || !code || code.length > 256 || url.searchParams.has("error") || issuer && issuer !== "https://discord.com") return { status: "failed" };
  let step = "D1";
  try {
    const exchange = await discordFetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: config.clientId,
        redirect_uri: callbackUrl(url),
        code,
        code_verifier: verifier
      })
    });
    if (!exchange.ok) return unavailable(step, exchange.status);
    const { access_token: token } = await exchange.json();
    if (typeof token !== "string" || !token) return unavailable(step);
    step = "D2";
    const account = await discordFetch(API + "/users/@me", { headers: { Authorization: `Bearer ${token}` } });
    if (!account.ok) return unavailable(step, account.status);
    const { id } = await account.json();
    if (typeof id !== "string" || !snowflake.test(id)) return unavailable(step);
    step = "D3";
    const guild = `${API}/guilds/${config.guildId}`;
    const headers = { Authorization: `Bot ${config.botToken}` };
    const [member, role] = await Promise.all([
      discordFetch(`${guild}/members/${id}`, { headers }),
      discordFetch(`${guild}/roles/${config.roleId}`, { headers })
    ]);
    if (!role.ok) return unavailable(step, role.status);
    const roleData = await role.json();
    if (roleData.id !== config.roleId || roleData.name !== DISCORD_ACCESS_ROLE) return unavailable(step);
    step = "D4";
    if (member.status === 404) return { status: "role-required" };
    if (!member.ok) return unavailable(step, member.status);
    const membership = await member.json();
    if (!Array.isArray(membership.roles)) return unavailable(step);
    if (membership.pending || !membership.roles.includes(config.roleId)) return { status: "role-required" };
    step = "D5";
    const session = await seal(secret, config.sessionPurpose, `${epochSeconds() + SESSION_AGE}.${id}`);
    return { status: "ok", cookie: sessionCookie(DISCORD_SESSION_COOKIE, session, SESSION_AGE, "Lax") };
  } catch {
    return unavailable(step);
  }
}
__name(finishDiscordLogin, "finishDiscordLogin");
async function readDiscordUser(request, config, secret) {
  const session = await unseal(secret, config.sessionPurpose, readCookie(request, DISCORD_SESSION_COOKIE));
  const [expiresAt, userId] = session?.split(".") ?? [];
  return isUnexpired(expiresAt) && snowflake.test(userId ?? "") ? userId : void 0;
}
__name(readDiscordUser, "readDiscordUser");
async function getDiscordProfile(userId, config) {
  try {
    const response = await discordFetch(`${API}/users/${userId}`, {
      headers: { Authorization: `Bot ${config.botToken}` }
    });
    if (!response.ok) return null;
    const profile = await response.json();
    if (profile.id !== userId || typeof profile.username !== "string" || !profile.username.trim()) return null;
    const legacyTag = typeof profile.discriminator === "string" && /^[0-9]{4}$/u.test(profile.discriminator) && profile.discriminator !== "0000" ? profile.discriminator : "";
    const defaultAvatar = legacyTag ? Number(legacyTag) % 5 : Number((BigInt(userId) >> 22n) % 6n);
    const avatarUrl = typeof profile.avatar === "string" && /^(?:a_)?[a-f0-9]{32}$/u.test(profile.avatar) ? `${AVATAR_CDN}/avatars/${userId}/${profile.avatar}.webp?size=128` : `${AVATAR_CDN}/embed/avatars/${defaultAvatar}.png`;
    return {
      displayName: typeof profile.global_name === "string" && profile.global_name.trim() ? profile.global_name : profile.username,
      username: legacyTag ? `${profile.username}#${legacyTag}` : profile.username,
      avatarUrl
    };
  } catch {
    return null;
  }
}
__name(getDiscordProfile, "getDiscordProfile");

// src/legal-links.ts
var LEGAL_LINKS = [
  { id: "privacy", path: "/legal/privacy", title: "Privacy Policy" },
  { id: "terms", path: "/legal/terms", title: "Terms of Service" },
  { id: "cookies", path: "/legal/cookies", title: "Cookie Policy" }
];

// functions/_legal.ts
var contactEmail = "habibihouse.office@gmail.com";
var contact = `<a href="mailto:${contactEmail}">${contactEmail}</a>`;
var updated = '<time datetime="2026-12-03">3 December 2026</time>';
var policies = {
  privacy: `
    <p>This policy explains how the Habibi Intelligence site team handles information when you visit the workspace, unlock it, or contact us. It covers intelligence.habibiland.org.</p>

    <h2>What we process</h2>
    <ul>
      <li><strong>Workspace access.</strong> When you submit the shared passcode, the site checks it and issues a signed session cookie if it matches. The app\u2019s login diagnostics record configuration checks without the passcode, signing key or session token.</li>
      <li><strong>Discord sign-in.</strong> If you choose Discord sign-in when it is available, we check your Discord user ID and whether you hold the Habibi Intelligence Access role in the Habibi Land Discord server. Your Discord ID is included in a signed workspace session cookie for up to one hour. The app uses Discord\u2019s authorization response to check your identity and discards the OAuth tokens after the check. When you open the signed-in workspace, it retrieves your display name, username and avatar from Discord to show in the sidebar. Your browser loads the avatar from Discord\u2019s image service. See <a href="https://discord.com/privacy">Discord\u2019s privacy policy</a> for its handling of your account information.</li>
      <li><strong>Technical information.</strong> Cloudflare hosts and protects the site. Delivering and securing requests involves information such as IP addresses, browser details and security signals. The app records limited diagnostics to help us investigate errors. Authorization codes, Discord credentials and the PIN are excluded from the app\u2019s diagnostics.</li>
      <li><strong>Messages and preferences.</strong> Messages you enter in the current preview stay in the open page\u2019s memory and are cleared on reload. The app has no active AI provider connection. Your browser keeps your appearance and response-tone preferences locally until you clear site data.</li>
      <li><strong>Support correspondence.</strong> If you email us, we use your email address and what you share to respond and handle the issue.</li>
    </ul>

    <h2>Why we use this information</h2>
    <p>We use access and technical information to provide the workspace, diagnose errors and protect it from misuse. Where UK data protection law applies, we rely on our legitimate interests in operating and securing the service and responding to enquiries.</p>

    <h2>Who handles it and how long it stays</h2>
    <p>Cloudflare processes traffic and stores Worker logs for the site. Its network and storage can involve processing outside your country. See <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare\u2019s privacy policy</a> for details about its handling of information and international transfers.</p>
    <p>Passcode sessions expire after 12 hours. Discord sessions expire after one hour. <a href="https://developers.cloudflare.com/workers/observability/logs/workers-logs/#limits">Cloudflare Workers Logs</a> retain records for up to seven days. We keep support correspondence for as long as needed to resolve the issue and handle any follow-up, or longer if required by law.</p>

    <h2>Your choices and rights</h2>
    <p>You can clear the session and preferences in your browser settings. The <a href="/legal/cookies">Cookie Policy</a> explains how that affects access.</p>
    <p>Depending on the law that applies, you can ask for access to, correction or deletion of your personal information, or ask us to restrict its use. You can object to processing based on legitimate interests. The circumstances of the request determine which rights apply.</p>
    <p>For privacy questions or requests, contact ${contact}. In the UK, you can also <a href="https://ico.org.uk/make-a-complaint/">complain to the Information Commissioner\u2019s Office</a>.</p>
  `,
  terms: `
    <p>These terms apply to Habibi Intelligence at intelligence.habibiland.org, a workspace currently available as a private preview. You can use the workspace passcode or, when enabled, sign in with a Discord account that has the Habibi Intelligence Access role.</p>

    <h2>Access to the workspace</h2>
    <p>Use the workspace only if you have permission to access it. Keep the passcode private and get permission from the site team before sharing it with anyone else. If you think someone has gained access without permission, tell us at ${contact}.</p>

    <h2>Using the service</h2>
    <ul>
      <li>Use the workspace lawfully and respect other people\u2019s privacy and intellectual property.</li>
      <li>Only enter content you have permission to use. Keep passwords, private keys and other sensitive information out of messages.</li>
      <li>Keep requests within normal use. Attempts to bypass access controls, disrupt the service or access someone else\u2019s data may result in restricted access.</li>
    </ul>

    <h2>Your content and the preview</h2>
    <p>You retain any rights you have in the content you enter. Sample conversations are provided to show how the interface works. The preview currently holds your messages on the open page and clears them on reload. Keep your own copy of anything you want to retain.</p>
    <p>Check information before relying on it. Sample material and future AI responses are for general use. For important medical, legal or financial decisions, seek advice from a qualified professional.</p>

    <h2>Changes and availability</h2>
    <p>Preview features may change, pause or be removed. We may restrict access when needed to address misuse or protect the service. If you think a restriction was applied in error, email ${contact}.</p>
    <p>These terms preserve any rights or remedies that the law gives you. We will update the date on this page when the terms change.</p>

    <h2>Privacy and cookies</h2>
    <p>See our <a href="/legal/privacy">Privacy Policy</a> and <a href="/legal/cookies">Cookie Policy</a> for how the workspace handles your information and browser storage.</p>
  `,
  cookies: `
    <p>Habibi Intelligence uses a session cookie to keep the workspace unlocked when you refresh the page. Your browser can also remember a few settings you choose in the workspace.</p>

    <h2>Staying signed in</h2>
    <p>Unlocking the workspace with its shared passcode sets a cookie named <code>hi_session</code> for up to 12 hours. It holds a signed session token so the site can recognise an active session and keep you signed in when you refresh or move between pages.</p>
    <p>When Discord sign-in is enabled, <code>__Host-hi-discord-state</code> connects the sign-in attempt to your browser for up to 10 minutes. Successful sign-in sets <code>__Host-hi-discord-session</code> for one hour. It holds a signed token containing your Discord ID and expiry to keep you signed in when you refresh. Your Discord password stays with Discord.</p>
    <p>Habibi Account and Google Account sign-in are currently unavailable on Habibi Intelligence. When either option becomes available and you use it, we\u2019ll use a session cookie to remember that you\u2019re signed in so you don\u2019t have to log in again every time you refresh. The cookie will save your sign-in state. Your account password stays with your sign-in provider. We\u2019ll update this policy with the names and expiry times of any new cookies when those options launch.</p>

    <h2>Browser settings and security cookies</h2>
    <ul>
      <li><strong>Workspace preferences.</strong> Your browser uses local storage to remember the appearance and response tone you choose. These settings stay on that browser until you clear the site\u2019s data.</li>
      <li><strong>Cloudflare security.</strong> Depending on the security checks applied to your visit, Cloudflare may set cookies such as <code>cf_clearance</code> to remember a completed check. See <a href="https://developers.cloudflare.com/fundamentals/reference/policies-compliances/cloudflare-cookies/">Cloudflare\u2019s cookie documentation</a> for purposes and expiry times.</li>
    </ul>
    <p>The workspace app uses browser storage for sign-in and preferences. It sets no advertising or analytics cookies.</p>

    <h2>Managing cookies</h2>
    <p>Log out in workspace settings to end your session on this browser. Clearing site data for intelligence.habibiland.org also resets stored preferences. If you block the session cookie, you may be asked for the passcode again when you refresh or open another page.</p>
    <p>See the <a href="/legal/privacy">Privacy Policy</a> for more about how we handle your information. Questions about cookies can go to ${contact}.</p>
  `
};
function renderLegalLinks(current) {
  return `<nav class="legal-links" aria-label="Legal">${LEGAL_LINKS.map(
    ({ id, path, title }) => `<a href="${path}"${current === id ? ' aria-current="page"' : ""}>${title}</a>`
  ).join("")}</nav>`;
}
__name(renderLegalLinks, "renderLegalLinks");
function renderLegalPage({ id, title }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="dark">
    <meta name="theme-color" content="#10091c">
    <link rel="icon" type="image/x-icon" href="/favicon.ico?v=hi-purple">
    <link rel="icon" type="image/png" sizes="256x256" href="/habibi-intelligence-logo.png?v=hi-purple">
    <link rel="apple-touch-icon" href="/habibi-intelligence-logo.png?v=hi-purple">
    <title>${title} \xB7 Habibi Intelligence</title>
    <style>
      :root { color-scheme: dark; background: #10091c; color: #faf7ff; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
      * { box-sizing: border-box; }
      body { margin: 0; padding: clamp(16px, 5vw, 64px); background: radial-gradient(ellipse at 15% 0%, #351c53, transparent 60%) no-repeat; }
      .frame { width: min(100%, 780px); margin: 0 auto; }
      header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px 20px; margin-bottom: 20px; }
      .brand { color: #faf7ff; font-weight: 650; text-decoration: none; }
      .legal-links { display: flex; flex-wrap: wrap; gap: 8px 16px; font-size: 13px; }
      a { color: #e4bfff; text-underline-offset: 3px; }
      .legal-links a[aria-current="page"] { color: #faf7ff; font-weight: 650; }
      a:focus-visible { outline: 2px solid #d9b8ff; outline-offset: 4px; }
      main { padding: clamp(20px, 5vw, 52px); border: 1px solid #74578c; border-radius: 22px; background: #1a1128; }
      h1 { margin: 0; font-size: clamp(34px, 6vw, 56px); line-height: 1.05; letter-spacing: -.055em; }
      .updated { margin: 10px 0 28px; color: #c1aacf; font-size: 13px; }
      h2 { margin: 28px 0 7px; font-size: 19px; line-height: 1.3; letter-spacing: -.02em; }
      p, li { color: #e5d9ed; font-size: 15px; line-height: 1.65; }
      p, ul { margin: 0 0 12px; }
      p:last-child { margin-bottom: 0; }
      ul { padding-left: 22px; }
      li + li { margin-top: 8px; }
      strong { color: #faf7ff; }
      code { padding: 2px 4px; border-radius: 4px; background: #332247; font-size: .9em; }
      main a { overflow-wrap: anywhere; }
    </style>
  </head>
  <body>
    <div class="frame">
      <header>
        <a class="brand" href="/">Habibi Intelligence</a>
        ${renderLegalLinks(id)}
      </header>
      <main>
        <h1>${title}</h1>
        <p class="updated">Last updated ${updated}</p>
        ${policies[id]}
      </main>
    </div>
  </body>
</html>`;
}
__name(renderLegalPage, "renderLegalPage");

// functions/_middleware.ts
var LOGIN_PATH = "/__habibi/login";
var PUBLIC_LOGIN_ASSETS = /* @__PURE__ */ new Set([
  "/favicon.ico",
  "/habibi-intelligence-logo.png",
  "/habibi-intelligence-mark.png",
  "/habibi-intelligence-mark.svg"
]);
var SESSION_COOKIE = "hi_session";
var PIN_SESSION_PURPOSE = "habibi-session-v1";
var SESSION_LIFETIME_SECONDS = 60 * 60 * 12;
var textEncoder2 = new TextEncoder();
function responseHeaders(extra) {
  const headers = new Headers(extra);
  headers.set("Cache-Control", "no-store, max-age=0");
  headers.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  return headers;
}
__name(responseHeaders, "responseHeaders");
function htmlResponse(body, status = 200, extra) {
  const headers = responseHeaders(extra);
  headers.set("Content-Type", "text/html; charset=utf-8");
  return new Response(body, { status, headers });
}
__name(htmlResponse, "htmlResponse");
function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}
__name(escapeHtml, "escapeHtml");
function safeReturnPath(value, requestUrl) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
  try {
    const base = new URL(requestUrl);
    const destination = new URL(value, base);
    return destination.origin === base.origin && !destination.pathname.startsWith("//") ? `${destination.pathname}${destination.search}${destination.hash}` : "/";
  } catch {
    return "/";
  }
}
__name(safeReturnPath, "safeReturnPath");
function loginPage(returnTo, { invalid = false, discordEnabled = false, discordStatus = "", discordReference = "" } = {}) {
  const safePath = escapeHtml(returnTo);
  const error = invalid ? '<p id="passcode-error" class="error" role="alert">That passcode could not be verified. Try again.</p>' : "";
  const discordError = discordStatus === "role-required" ? `Discord sign-in requires the ${DISCORD_ACCESS_ROLE} role. You can still use the passcode.` : discordStatus === "unavailable" ? "Discord sign-in is temporarily unavailable. Try again or use the passcode." : discordStatus === "failed" ? "Discord sign-in didn\u2019t finish. Try again or use the passcode." : "";
  const supportReference = discordStatus === "unavailable" && /^D[1-5](?:-[345]\d{2})?$/u.test(discordReference) ? ` Reference: ${discordReference}.` : "";
  return htmlResponse(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="dark">
    <meta name="theme-color" content="#10091c">
    <link rel="icon" type="image/x-icon" href="/favicon.ico?v=hi-purple">
    <link rel="icon" type="image/png" sizes="256x256" href="/habibi-intelligence-logo.png?v=hi-purple">
    <link rel="apple-touch-icon" href="/habibi-intelligence-logo.png?v=hi-purple">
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
      input:focus-visible, button:focus-visible, .discord-login:focus-visible {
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
      .discord-login {
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 46px;
        margin-top: 12px;
        border: 1px solid #8b75a2;
        border-radius: 12px;
        color: #faf7ff;
        font-size: 14px;
        font-weight: 650;
        text-decoration: none;
      }
      a.discord-login:hover { background: #392550; }
      .discord-login[aria-disabled="true"] { color: #c5b0d7; }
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
        <p class="intro">${discordEnabled ? "Use Discord or enter the workspace passcode." : "Enter the workspace passcode to continue."}</p>
        <form action="${LOGIN_PATH}" method="post">
          <input type="hidden" name="returnTo" value="${safePath}">
          <label for="passcode">Passcode</label>
          <input id="passcode" name="passcode" type="password" inputmode="numeric" autocomplete="current-password" required${!discordEnabled || invalid ? " autofocus" : ""}${invalid ? ' aria-invalid="true" aria-describedby="passcode-error"' : ""}>
          <button type="submit">Unlock workspace <span aria-hidden="true">\u2192</span></button>
          ${error}
        </form>
        ${discordEnabled ? `<a class="discord-login" href="${DISCORD_LOGIN_PATH}">Log in with Discord</a>` : '<span class="discord-login" role="button" aria-disabled="true">Log in with Discord \xB7 unavailable</span>'}
        ${discordError ? `<p class="error" role="alert">${discordError}${supportReference}</p>` : ""}
        ${renderLegalLinks()}
      </div>
    </main>
  </body>
</html>`, invalid ? 401 : 200);
}
__name(loginPage, "loginPage");
function redirect(location, ...cookies) {
  const headers = responseHeaders({ Location: location });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}
__name(redirect, "redirect");
async function matchesPasscode(attempt, expected) {
  const normalize = /* @__PURE__ */ __name((value) => value.replace(/\s+/gu, ""), "normalize");
  const [attemptHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", textEncoder2.encode(normalize(attempt))),
    crypto.subtle.digest("SHA-256", textEncoder2.encode(normalize(expected)))
  ]);
  const left = new Uint8Array(attemptHash);
  const right = new Uint8Array(expectedHash);
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}
__name(matchesPasscode, "matchesPasscode");
function unavailableResponse() {
  return htmlResponse('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Temporarily unavailable</title><body><main><h1>Workspace unavailable</h1><p>Access has not been configured yet. Please contact the site owner.</p></main></body></html>', 503, { "Retry-After": "300" });
}
__name(unavailableResponse, "unavailableResponse");
async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const policy = LEGAL_LINKS.find(({ path }) => path === url.pathname);
  if (policy) {
    if (request.method === "HEAD") {
      return new Response(null, { headers: responseHeaders({ "Content-Type": "text/html; charset=utf-8" }) });
    }
    if (request.method !== "GET") {
      return new Response(null, { status: 405, headers: responseHeaders({ Allow: "GET, HEAD" }) });
    }
    return htmlResponse(renderLegalPage(policy));
  }
  if ((request.method === "GET" || request.method === "HEAD") && PUBLIC_LOGIN_ASSETS.has(url.pathname)) {
    return context.next();
  }
  const passcode = env.PASSCODE;
  const sessionSecret = env.SESSION_SECRET;
  const passcodeConfigured = Boolean(passcode);
  const sessionSecretConfigured = Boolean(sessionSecret);
  const sessionSecretLengthValid = (sessionSecret?.length ?? 0) >= 32;
  if (!passcode || !sessionSecret || !sessionSecretLengthValid) {
    console.error(JSON.stringify({
      event: "access_configuration_unavailable",
      passcodeConfigured,
      sessionSecretConfigured,
      sessionSecretLengthValid
    }));
    return unavailableResponse();
  }
  const discord = discordConfig(env);
  const discordEnabled = Boolean(discord);
  if (url.pathname === PROFILE_PATH) {
    const headers = responseHeaders({ "Cross-Origin-Resource-Policy": "same-origin" });
    if (request.method !== "GET") {
      headers.set("Allow", "GET");
      return new Response(null, { status: 405, headers });
    }
    const userId = discord && await readDiscordUser(request, discord, sessionSecret);
    if (!userId || !discord) return new Response(null, { status: 204, headers });
    const profile = await getDiscordProfile(userId, discord);
    return profile ? Response.json(profile, { headers }) : new Response(null, { status: 502, headers });
  }
  if (url.pathname === DISCORD_LOGIN_PATH || url.pathname === DISCORD_CALLBACK_PATH) {
    if (request.method !== "GET") return new Response(null, { status: 405, headers: responseHeaders({ Allow: "GET" }) });
    const clearState = sessionCookie(DISCORD_STATE_COOKIE, "", 0, "Lax");
    if (!discord) return redirect("/?discord=unavailable", clearState);
    if (url.pathname === DISCORD_LOGIN_PATH) {
      const { location, cookie } = await startDiscordLogin(url, discord, sessionSecret);
      return redirect(location, cookie);
    }
    const result = await finishDiscordLogin(request, url, discord, sessionSecret);
    if (result.status === "ok") return redirect("/", clearState, result.cookie);
    const params = new URLSearchParams({ discord: result.status });
    if (result.status === "unavailable") params.set("ref", result.reference);
    return redirect(`/?${params}`, clearState);
  }
  if (url.pathname === LOGOUT_PATH) {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: responseHeaders({ Allow: "POST" }) });
    if (request.headers.get("Origin") !== url.origin) return new Response(null, { status: 403, headers: responseHeaders() });
    return redirect(
      "/",
      sessionCookie(SESSION_COOKIE, "", 0, "Strict"),
      sessionCookie(DISCORD_SESSION_COOKIE, "", 0, "Lax"),
      sessionCookie(DISCORD_STATE_COOKIE, "", 0, "Lax")
    );
  }
  if (url.pathname === LOGIN_PATH) {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: responseHeaders({ Allow: "POST" }) });
    const contentType = request.headers.get("Content-Type") ?? "";
    if (!contentType.toLowerCase().startsWith("application/x-www-form-urlencoded")) {
      return new Response("Unsupported request", { status: 415, headers: responseHeaders() });
    }
    let form;
    try {
      form = await request.formData();
    } catch {
      return new Response("Invalid request", { status: 400, headers: responseHeaders() });
    }
    const entered = form.get("passcode");
    const returnTo2 = safeReturnPath(typeof form.get("returnTo") === "string" ? form.get("returnTo") : null, request.url);
    if (typeof entered !== "string" || !await matchesPasscode(entered, passcode)) {
      return loginPage(returnTo2, { invalid: true, discordEnabled });
    }
    const token = await seal(sessionSecret, PIN_SESSION_PURPOSE, String(epochSeconds() + SESSION_LIFETIME_SECONDS));
    return redirect(returnTo2, sessionCookie(SESSION_COOKIE, token, SESSION_LIFETIME_SECONDS, "Strict"));
  }
  const pinExpiry = await unseal(sessionSecret, PIN_SESSION_PURPOSE, readCookie(request, SESSION_COOKIE));
  if (isUnexpired(pinExpiry) || discord && await readDiscordUser(request, discord, sessionSecret)) return context.next();
  const acceptsHtml = (request.headers.get("Accept") ?? "").includes("text/html");
  const returnTo = acceptsHtml ? safeReturnPath(`${url.pathname}${url.search}`, request.url) : "/";
  return loginPage(returnTo, {
    discordEnabled,
    discordStatus: url.pathname === "/" ? url.searchParams.get("discord") ?? "" : "",
    discordReference: url.searchParams.get("ref") ?? ""
  });
}
__name(onRequest, "onRequest");

// src/worker.ts
var PUBLIC_HOST = "intelligence.habibiland.org";
var worker_default = {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname !== PUBLIC_HOST) {
      url.hostname = PUBLIC_HOST;
      url.protocol = "https:";
      return Promise.resolve(Response.redirect(url.toString(), 308));
    }
    return onRequest({
      request,
      env,
      next: /* @__PURE__ */ __name(() => env.ASSETS.fetch(request), "next")
    });
  }
};

// node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-O7gdTR/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-O7gdTR/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
