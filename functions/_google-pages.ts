import { GOOGLE_CLIENT_ID } from '../src/google-contract';
import { homePage } from './_home-page';
import { renderLegalLinks } from './_legal';

interface GuestLogin {
  enabled: boolean;
  feedback: string | null;
}

function renderPage(title: string, stylesheet: string, body: string, dark = false) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="${dark ? 'dark' : 'light dark'}">
  <link rel="icon" href="/favicon.ico?v=hi-purple" sizes="any">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="apple-touch-icon" href="/pwa/apple-touch-icon.png">
  <meta name="theme-color" content="#15101d">
  <script defer src="/pwa/register.js"></script>
  <link rel="stylesheet" href="/${stylesheet}">
  <title>${title}</title>
</head>
<body${stylesheet === 'google-login.css' ? ' data-mobile-v2-page="auth"' : stylesheet === 'google-access.css' ? ' data-mobile-v2-page="access"' : ''}>${body}</body>
</html>`;
}

const artwork = `<div class="artwork" aria-hidden="true">
      <div class="orbit"><span class="orbit-light"></span></div>
      <img class="mark-glow" src="/habibi-intelligence-mark.svg" width="168" height="157" alt="">
      <img class="mark" src="/habibi-intelligence-mark.svg" width="168" height="157" alt="">
    </div>`;
const brand = '<div class="brand"><img src="/habibi-intelligence-logo.png" width="42" height="42" alt="">habibi intelligence</div>';

function loginPage(clientId: string | undefined, guest?: GuestLogin, securityNotice = false) {
  const configured = GOOGLE_CLIENT_ID.test(clientId ?? '');
  const pinError = guest?.feedback === 'limited'
    ? 'Too many PIN attempts. Wait a minute and try again.'
    : guest?.feedback === 'invalid' ? 'That PIN could not be verified.' : '';
  return renderPage('Welcome back · Habibi Intelligence', 'google-login.css', `
  <main>
    ${artwork}
    <div class="access">
      ${brand}
      <h1>Welcome back</h1>
      <p class="intro">Choose a Google Account approved for the Tech Kidz Workspace.</p>
      ${securityNotice ? '<p class="security-notice" role="status">Google reported a security change to your Google Account, so we signed you out to keep it safe. Sign in with Google again to continue. Your chats and files haven’t changed.</p>' : ''}
      ${guest?.enabled ? `
      <form class="guest-form" action="/guest/login" method="post">
        <label for="passcode">Guest PIN</label>
        <input id="passcode" name="passcode" type="password" autocomplete="current-password" maxlength="128" required${pinError ? ' aria-describedby="guest-error" aria-invalid="true"' : ''}>
        <button class="guest-submit" type="submit">Open guest workspace <span aria-hidden="true">→</span></button>
        ${pinError ? `<p id="guest-error" class="guest-error" role="alert">${pinError}</p>` : ''}
      </form>
      ${configured ? '<p class="auth-divider">OR</p>' : ''}
      ` : ''}
      ${configured ? `
      <div id="google-login" data-client-id="${clientId}" hidden>
        <div class="google-button-frame"><div id="google-button"></div></div>
      </div>
      <p id="google-status" role="status" aria-live="polite">Loading Google sign-in…</p>
      <a id="google-retry" href="/login" hidden>Restart sign-in</a>
      <noscript><p>Enable JavaScript to sign in with Google.</p></noscript>
      <script type="module" src="/google-login.js"></script>` : '<p role="status">Google sign-in is temporarily unavailable.</p>'}
      ${renderLegalLinks()}
      <p class="login-help"><a href="/help#access">Need help signing in?</a></p>
    </div>
  </main>`, true);
}

export function twoFactorPage() {
  return renderPage('Two-factor verification · Habibi Intelligence', 'google-login.css', `
    <main>
      ${artwork}
      <div class="access">
        ${brand}
        <h1>Verify it’s you</h1>
        <p class="intro">Enter the six-digit code from your authenticator app.</p>
        <form class="guest-form" id="two-factor-form" action="/api/workspace/auth/two-factor" method="post">
          <label for="factor-code">Authenticator code</label>
          <input id="factor-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" autocapitalize="none" spellcheck="false" maxlength="48" required>
          <button class="guest-submit" type="submit" disabled>Verify and open workspace <span aria-hidden="true">→</span></button>
          <p id="factor-status" class="guest-error" role="status" aria-live="polite"></p>
        </form>
        <div class="factor-links">
          <button id="factor-method" type="button">Use a recovery code</button>
          <a href="/login">Restart Google sign-in</a>
        </div>
        <noscript><p>Enable JavaScript to verify your sign-in.</p></noscript>
        ${renderLegalLinks()}
        <script type="module" src="/two-factor.js"></script>
      </div>
    </main>`, true);
}

export function googlePage(clientId: string | undefined, page: 'home' | 'login' | 'denied' | 'unavailable', hasSession = false, guest?: GuestLogin, securityNotice = false) {
  if (page === 'login') return loginPage(clientId, guest, securityNotice);
  if (page === 'home') return homePage(hasSession);
  const content = {
    denied: ['Private workspace', 'Access unavailable', 'This Google Account does not have access to the workspace. Try a different account or contact the workspace administrator to check your invitation.', '<a class="button" href="/login">Choose a Google Account</a>'],
    unavailable: ['Private workspace', 'Workspace unavailable', 'The workspace could not be reached. Please try again shortly.', '<a class="button" href="/workspace">Try again</a>'],
  }[page];

  return renderPage(content[1] + ' · Habibi Intelligence', 'google-access.css', `
  <header><a class="brand" href="/"><img width="34" height="34" src="/habibi-intelligence-logo.png" alt="">Habibi Intelligence</a></header>
  <main>
    <div class="intro">
      <p class="eyebrow">${content[0]}</p>
      <h1>${content[1]}</h1>
      <p class="description">${content[2]}</p>
      ${content[3]}
    </div>
    <div class="mark" aria-hidden="true"><img src="/habibi-intelligence-mark.svg" width="180" height="180" alt=""></div>
  </main>
  <footer>${renderLegalLinks()}</footer>
`);
}
