import { WORKSPACE_PATH } from '../src/access-routes';
import { LEGAL_LINKS } from '../src/legal-links';

type LegalLink = (typeof LEGAL_LINKS)[number];

const contactEmail = 'habibihouse.office@gmail.com';
const contact = `<a href="mailto:${contactEmail}">${contactEmail}</a>`;
const updated = '<time datetime="2026-12-04">4 December 2026</time>';

const policies: Record<LegalLink['id'], string> = {
  privacy: `
    <p>This policy explains how the Habibi Intelligence site team handles information when you visit the workspace, unlock it, or contact us. It covers intelligence.habibiland.org.</p>

    <h2>What we process</h2>
    <ul>
      <li><strong>Workspace access.</strong> When you submit the shared passcode, the site checks it and issues a signed session cookie if it matches. The app’s login diagnostics record configuration checks without the passcode, signing key or session token.</li>
      <li><strong>Discord sign-in.</strong> If you choose Discord sign-in when it is available, we check your Discord user ID and whether you hold the Habibi Intelligence Access role in the Habibi Land Discord server. Your Discord ID is included in a signed workspace session cookie for up to one hour. The app uses Discord’s authorization response to check your identity and discards the OAuth tokens after the check. When you open the signed-in workspace, it retrieves your display name, username and avatar from Discord to show in the sidebar. Your browser loads the avatar from Discord’s image service. See <a href="https://discord.com/privacy">Discord’s privacy policy</a> for its handling of your account information.</li>
      <li><strong>Technical information.</strong> Cloudflare hosts and protects the site. Delivering and securing requests involves information such as IP addresses, browser details and security signals. The app records limited diagnostics to help us investigate errors. Authorization codes, Discord credentials and the PIN are excluded from the app’s diagnostics.</li>
      <li><strong>Messages and preferences.</strong> When private history is available, messages saved while signed in with Discord are stored on the workspace server with your Discord user ID, conversation settings and timestamps. Passcode preview messages stay in the open page’s memory. Unsent drafts stay in the browser tab. Preferences are stored locally and can sync to your Discord workspace. If you send a message to Gemma 4, Cloudflare Workers AI processes it together with recent conversation context to generate a reply. Habibi Intelligence stores the reply in your saved conversation.</li>
      <li><strong>Support correspondence.</strong> If you email us, we use your email address and what you share to respond and handle the issue.</li>
    </ul>

    <h2>Why we use this information</h2>
    <p>We use access and technical information to provide the workspace, diagnose errors and protect it from misuse. Where UK data protection law applies, we rely on our legitimate interests in operating and securing the service and responding to enquiries.</p>

    <h2>Who handles it and how long it stays</h2>
    <p>Cloudflare processes traffic and stores Worker logs for the site. Its network and storage can involve processing outside your country. See <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare’s privacy policy</a> for details about its handling of information and international transfers.</p>
    <p>Passcode sessions expire after 12 hours. Discord sessions expire after one hour. <a href="https://developers.cloudflare.com/workers/observability/logs/workers-logs/#limits">Cloudflare Workers Logs</a> retain records for up to seven days. We keep support correspondence for as long as needed to resolve the issue and handle any follow-up, or longer if required by law.</p>

    <p>Saved conversations and synced preferences are kept until you delete them. Deleted copies can remain in restricted backups for up to 14 days. Pseudonymous usage counts, including limits and failed requests, are kept for the current and previous calendar months. Administrators can configure request limits without access to private conversations through the app. Access to the database and backups is restricted to authorised infrastructure operators.</p>

    <h2>Your choices and rights</h2>
    <p>You can delete individual conversations from the workspace or use <strong>Settings → Privacy → Delete saved data</strong> to remove your saved messages and synced preferences. You can clear the session and local preferences in your browser settings. The <a href="/legal/cookies">Cookie Policy</a> explains how that affects access.</p>
    <p>Depending on the law that applies, you can ask for access to, correction or deletion of your personal information, or ask us to restrict its use. You can object to processing based on legitimate interests. The circumstances of the request determine which rights apply.</p>
    <p>For privacy questions or requests, contact ${contact}. In the UK, you can also <a href="https://ico.org.uk/make-a-complaint/">complain to the Information Commissioner’s Office</a>.</p>
  `,
  terms: `
    <p>These terms apply to Habibi Intelligence at intelligence.habibiland.org, a workspace currently available as a private preview. You can use the workspace passcode or, when enabled, sign in with a Discord account that has the Habibi Intelligence Access role.</p>

    <h2>Access to the workspace</h2>
    <p>Use the workspace only if you have permission to access it. Keep the passcode private and get permission from the site team before sharing it with anyone else. If you think someone has gained access without permission, tell us at ${contact}.</p>

    <h2>Using the service</h2>
    <ul>
      <li>Use the workspace lawfully and respect other people’s privacy and intellectual property.</li>
      <li>Only enter content you have permission to use. Keep passwords, private keys and other sensitive information out of messages.</li>
      <li>Keep requests within normal use. Attempts to bypass access controls, disrupt the service or access someone else’s data may result in restricted access.</li>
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
    <p>Habibi Account and Google Account sign-in are currently unavailable on Habibi Intelligence. When either option becomes available and you use it, we’ll use a session cookie to remember that you’re signed in so you don’t have to log in again every time you refresh. The cookie will save your sign-in state. Your account password stays with your sign-in provider. We’ll update this policy with the names and expiry times of any new cookies when those options launch.</p>

    <h2>Browser settings and security cookies</h2>
    <ul>
      <li><strong>Workspace preferences.</strong> Your browser uses local storage to remember the appearance and response tone you choose. These settings stay on that browser until you clear the site’s data.</li>
      <li><strong>Unsent drafts.</strong> Your browser uses session storage to keep unsent text in the current tab across refreshes. The draft stays in your browser and is cleared when you submit it or start a new conversation.</li>
      <li><strong>Cloudflare security.</strong> Depending on the security checks applied to your visit, Cloudflare may set cookies such as <code>cf_clearance</code> to remember a completed check. See <a href="https://developers.cloudflare.com/fundamentals/reference/policies-compliances/cloudflare-cookies/">Cloudflare’s cookie documentation</a> for purposes and expiry times.</li>
    </ul>
    <p>The workspace app uses browser storage for sign-in, preferences and unsent drafts. It sets no advertising or analytics cookies.</p>

    <h2>Managing cookies</h2>
    <p>Log out in workspace settings to end your session on this browser. Clearing site data for intelligence.habibiland.org also resets stored preferences. If you block the session cookie, you may be asked for the passcode again when you refresh or open another page.</p>
    <p>See the <a href="/legal/privacy">Privacy Policy</a> for more about how we handle your information. Questions about cookies can go to ${contact}.</p>
  `,
};

export function renderLegalLinks(current?: LegalLink['id']) {
  return `<nav class="legal-links" aria-label="Legal">${LEGAL_LINKS.map(({ id, path, title }) =>
    `<a href="${path}"${current === id ? ' aria-current="page"' : ''}>${title}</a>`,
  ).join('')}</nav>`;
}

export function renderLegalPage({ id, title }: LegalLink) {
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
    <title>${title} · Habibi Intelligence</title>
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
        <a class="brand" href="${WORKSPACE_PATH}">Habibi Intelligence</a>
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
