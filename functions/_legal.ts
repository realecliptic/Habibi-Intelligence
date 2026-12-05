import { LEGAL_LINKS } from '../src/legal-links';

type LegalLink = (typeof LEGAL_LINKS)[number];

const contactEmail = 'privacy@habibiland.org';
const contact = `<a href="mailto:${contactEmail}">${contactEmail}</a>`;
const updated = '<time datetime="2026-12-05">5 December 2026</time>';

const policies: Record<LegalLink['id'], string> = {
  privacy: `
    <p>This notice explains how Habibi Intelligence handles information when you use its private AI workspace at intelligence.habibiland.org.</p>

    <h2>Who operates Habibi Intelligence</h2>
    <p>Habibi Land is the operating name used by the individual who runs Habibi Intelligence and acts as its data controller. For privacy questions or requests about your personal data, contact ${contact}.</p>

    <h2>What we collect and why</h2>
    <ul>
      <li><strong>Account information.</strong> When you sign in, Google provides a unique account identifier, verified email address, display name and profile picture URL. We verify Google’s identity response, check your invitation, and use those details to manage access and display your profile. We store your account role, status, preferences and sign-in dates on our Raspberry Pi server in a private SQLite database. Your browser loads your profile picture from Google. Google handles authentication and any multifactor checks. See <a href="https://policies.google.com/privacy">Google’s privacy policy</a>.</li>
      <li><strong>Guest access.</strong> We check the shared PIN and issue a temporary guest session. Guest messages stay in the open browser tab and clear when it reloads or closes.</li>
      <li><strong>Conversations.</strong> The workspace stores your messages, replies, conversation titles, timestamps and selected model under your account so you can reopen chats on another device. When you ask Gemma 4 for a reply, Cloudflare Workers AI processes your prompt and recent conversation context. Browser drafts stay in the current tab.</li>
      <li><strong>Security and usage.</strong> We store session activity and pseudonymous request counters. When Google provides the last authentication time or the method used, we record the time or a method summary with your session to protect authenticator setup. Where the AI provider supplies token counts, we store them to report usage. Administrators can see account access information and usage totals through the app. Access to the database and backups is restricted to authorised infrastructure operators.</li>
      <li><strong>Optional two-factor authentication.</strong> If you enable Advanced Account Security, we store your authenticator setup key encrypted and save hashes of your recovery codes. We record verification attempts to limit guessing. Turning off the feature or deleting your account removes your live two-factor settings.</li>
      <li><strong>Support.</strong> If you email us, we use your email address and the information you provide to respond to your request.</li>
      <li><strong>Weather.</strong> When you search for a place, the workspace sends the search term to Open-Meteo. It sends the selected place’s coordinates to retrieve weather and air quality. The location and temperature unit preferences are stored in your browser.</li>
    </ul>

    <h2>Service providers and transfers</h2>
    <p>Cloudflare hosts and protects the workspace, carries traffic to the backend and provides the Gemma 4 integration. It can process network information, diagnostic data and AI requests outside the UK. See <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare’s privacy policy</a> for its handling of data and international transfers. For information about the safeguards that apply to your data, contact us at ${contact}.</p>

    <h2>Retention and deletion</h2>
    <p>We keep linked account profiles, preferences and saved conversations while your account is active or suspended. You can delete individual conversations, export your data, or delete your account through Settings. Account deletion removes your profile, invitation, preferences, live conversations and sessions. Request counts without the deleted account link remain for shared quota enforcement. Pending invitations stay on the allowlist until they are removed or used to link an account. Usage records cover the current and previous calendar months. Sign-in sessions expire after seven days.</p>
    <p>Routine database backups follow a 14-day rotation. We retain support emails and related records for two years after the request is closed.</p>
    <p>If you used the earlier Discord workspace, its existing saved conversations remain in restricted legacy storage. Contact us to request a copy or deletion of your old history. Before providing an export, we verify that you controlled the original account.</p>

    <h2>Your data protection rights</h2>
    <p>Where UK data protection law applies, we use information to operate and secure the workspace, manage invitations and respond to requests, based on our legitimate interests. Depending on the circumstances, you can request access, correction, erasure, restriction or portability. You can object to processing based on legitimate interests.</p>
    <p>You can exercise these rights by contacting ${contact}. In the UK you can also <a href="https://ico.org.uk/make-a-complaint/">complain to the Information Commissioner’s Office</a>.</p>
  `,
  terms: `
    <p>These terms apply to Habibi Intelligence at intelligence.habibiland.org. Habibi Intelligence is a private AI workspace. Sign in with an approved Google Account for saved chats and AI replies. If you have the workspace PIN, you can open a temporary guest workspace.</p>

    <h2>Using the workspace</h2>
    <ul>
      <li>Keep your account and the shared guest PIN secure. Report suspected unauthorised access to ${contact}.</li>
      <li>Use the workspace lawfully and respect other people’s privacy and intellectual property. Only send material you have permission to use and keep passwords, private keys and sensitive information out of prompts.</li>
      <li>Follow the workspace usage limits and your network’s access rules. Attempts to disrupt the service or access someone else’s data may result in suspended access.</li>
    </ul>

    <h2>Your content and AI replies</h2>
    <p>You retain any rights you have in what you submit. We use messages and conversation context to provide the workspace and generate requested replies. AI responses can contain mistakes. Check important information before relying on it. Keep a copy of anything you need to retain using the export tools in Settings.</p>

    <h2>Availability and privacy</h2>
    <p>Features and providers may change or become temporarily unavailable. These terms preserve the rights and remedies you have under applicable law. For information about personal data and browser storage, see the <a href="/privacy">Privacy Policy</a> and <a href="/legal/cookies">Cookie Policy</a>.</p>
  `,
  cookies: `
    <p>When you sign in with Google, Habibi Intelligence sets a session cookie to remember that you are signed in so you can refresh the page without logging in again. Your Google password stays with Google.</p>
    <h2>Sign-in and session cookies</h2>
    <ul>
      <li><code>__Host-hi-guest</code> keeps the PIN guest workspace open for up to 12 hours.</li>
      <li><code>__Host-hi-google-nonce</code> ties the Google sign-in attempt to your browser for up to five minutes.</li>
      <li><code>__Host-hi-google</code> holds a random session identifier valid for up to seven days. You can sign out in Settings and revoke other sessions from the active session list.</li>
      <li><code>__Host-hi-google-mfa</code> keeps a Google sign-in pending for up to five minutes while you enter an authenticator or recovery code.</li>
      <li>Google and Cloudflare may use cookies for sign-in and security. See <a href="https://policies.google.com/technologies/cookies">Google’s cookie guidance</a> and <a href="https://developers.cloudflare.com/fundamentals/reference/policies-compliances/cloudflare-cookies/">Cloudflare’s cookie documentation</a>.</li>
    </ul>
    <h2>Browser storage</h2>
    <p>Browser storage remembers the current tab’s unsent draft and open conversation, and saves the weather widget’s location and temperature unit on this device. Clearing site data removes those browser copies. Appearance, response tone and selected model are saved to your account along with your conversations.</p>
    <p>See the <a href="/privacy">Privacy Policy</a> for more information. Questions about cookies can go to ${contact}.</p>
  `,
};

export function renderLegalLinks(current?: LegalLink['id']) {
  return `<nav class="legal-links" aria-label="Legal">${LEGAL_LINKS.map(({ id, path, title }) =>
    `<a href="${path}"${current === id ? ' aria-current="page"' : ''}>${title}</a>`,
  ).join('')}</nav>`;
}

export function renderLegalPage({ id, title }: LegalLink) {
  return renderArticle(title, `<p class="updated">Last updated ${updated}</p>${policies[id]}`, id);
}

export function renderHelpPage() {
  return renderArticle('Workspace help', `
    <h2>Sign in to Tech Kidz</h2>
    <p>Use the Google Account approved by your workspace administrator. Guest PIN access opens a temporary space. Guest drafts and messages clear when you refresh or close the tab.</p>
    <h2>Find and manage chats</h2>
    <p>Use New conversation to start a chat, or Search conversations to look through your saved chats. Open the options beside a chat title to rename or delete it. Your Google account syncs saved chats across devices.</p>
    <h2>Try a reply again</h2>
    <p>Use Stop while a reply is being generated. Use Regenerate reply on your latest Gemma answer to try a replacement. If the replacement stops or fails, your previous reply stays saved. The Usage section in Settings shows your request totals.</p>
    <h2>Get help</h2>
    <p>If the workspace is unavailable, try again shortly. For sign-in or access issues, ask your workspace administrator. For privacy and data requests, see the <a href="/privacy">Privacy Policy</a>.</p>
    <p><a href="/workspace">Return to the workspace</a></p>`);
}

function renderArticle(title: string, content: string, id?: LegalLink['id']) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <link rel="icon" type="image/x-icon" href="/favicon.ico?v=hi-purple">
    <link rel="icon" type="image/png" sizes="256x256" href="/habibi-intelligence-logo.png?v=hi-purple">
    <link rel="apple-touch-icon" href="/habibi-intelligence-logo.png?v=hi-purple">
    <title>${title} · Habibi Intelligence</title>
    <style>
      :root {
        color-scheme: light dark;
        --background: #faf8fd; --surface: #fff; --text: #20172b; --secondary: #60556e;
        --accent: #672aaf; --line: #e2d9ed; --code: #f1e9f9;
        background: var(--background); color: var(--text);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      }
      @media (prefers-color-scheme: dark) {
        :root {
          --background: #14101b; --surface: #1d1626; --text: #f6effb; --secondary: #c3b4d1;
          --accent: #dcb4ff; --line: #352a42; --code: #2c2138;
        }
      }
      * { box-sizing: border-box; }
      body { margin: 0; padding: clamp(16px, 5vw, 64px); }
      .frame { width: min(100%, 780px); margin: 0 auto; }
      header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px 20px; margin-bottom: 20px; }
      .brand { color: var(--text); font-weight: 650; text-decoration: none; }
      .legal-links { display: flex; flex-wrap: wrap; gap: 8px 16px; font-size: 13px; }
      a { color: var(--accent); text-underline-offset: 3px; }
      .legal-links a[aria-current="page"] { color: var(--text); font-weight: 650; }
      a:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; }
      main { padding: clamp(20px, 5vw, 52px); border: 1px solid var(--line); border-radius: 14px; background: var(--surface); }
      h1 { margin: 0; font-size: clamp(34px, 6vw, 56px); line-height: 1.05; letter-spacing: -.055em; }
      .updated { margin: 10px 0 28px; color: var(--secondary); font-size: 13px; }
      h2 { margin: 28px 0 7px; font-size: 19px; line-height: 1.3; letter-spacing: -.02em; }
      p, li { color: var(--secondary); font-size: 15px; line-height: 1.65; }
      p, ul { margin: 0 0 12px; }
      p:last-child { margin-bottom: 0; }
      ul { padding-left: 22px; }
      li + li { margin-top: 8px; }
      strong { color: var(--text); }
      code { padding: 2px 4px; border-radius: 4px; background: var(--code); font-size: .9em; }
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
        ${content}
      </main>
    </div>
  </body>
</html>`;
}
