import { GOOGLE_CLIENT_ID } from '../src/google-contract';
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

function loginPage(clientId: string | undefined, guest?: GuestLogin) {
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

const homeQuestions = [
  ['Can I sign up on my own?', 'Access is by invitation. Ask the Tech Kidz workspace administrator to approve your Google Account, then select that account on the sign-in page. If you see “Access unavailable”, check which account you selected.'],
  ['Do I need a separate AI subscription?', 'Your approved Google Account is enough to access Gemma 4 within the workspace’s usage limits. You don’t need a separate ChatGPT or Gemini subscription.'],
  ['Do I need to install anything?', 'Open Habibi Intelligence in a browser on your phone, tablet, or computer. If you turn on Advanced Account Security, you’ll also need an authenticator app for the extra sign-in code.'],
  ['Can I use my voice?', 'Dictate into the composer and review the text before sending. Use Read aloud to listen to replies. Availability depends on your browser and device.'],
  ['Can I send attachments or ask it to browse the web?', 'Signed-in users can attach a photo, image, PDF, Word document or text file. When web search is enabled, personal chats can use public web results and include clickable citations.'],
  ['Why is a model unavailable or a reply limited?', 'Gemini, ChatGPT and Claude require your own API key. The workspace applies usage limits, and an administrator can pause a provider. Open Usage in Settings to see your request totals and limits.'],
  ['Who can see my saved chats?', 'Saved chats are tied to your account and don’t appear in other members’ histories. The provider you select processes your prompt and recent conversation context. See the <a href="/privacy">Privacy Policy</a> for details.'],
  ['Can I chat without adding it to my history?', 'Choose Temporary chat in the workspace. Messages clear when you leave the conversation or refresh. Your selected AI provider still processes requests, and they count towards workspace limits.'],
  ['Can I export or remove my data?', 'Delete a saved chat from its conversation menu. In Account settings, you can export your data, manage active sessions, or delete your account. See the <a href="/privacy">Privacy Policy</a> for storage, retention, and deletion details.'],
  ['What if an answer is wrong?', 'Gemma 4 can make mistakes. Ask for a clearer explanation or regenerate the latest reply. Check important facts with a source you trust before relying on an answer.'],
] as const;

function homeGuide(entry: string, action: string) {
  return `
      <nav class="home-contents" aria-label="Homepage sections">
        <a href="#workspace-tools">Workspace tools</a>
        <a href="#supported-models">AI models</a>
        <a href="#getting-started">Getting started</a>
        <a href="#about-habibi-land">Habibi Land</a>
        <a href="#questions">Common questions</a>
      </nav>
      <section id="workspace-tools" class="home-guide" aria-labelledby="tools-title">
        <h2 id="tools-title">What you can do</h2>
        <dl class="home-tools">
          <div>
            <dt>Write, learn, and build</dt>
            <dd>Ask for a revision plan, turn rough notes into an outline, or paste a code snippet and ask how it works. Replies can display formatted lists, tables, equations, and code with syntax highlighting.</dd>
          </div>
          <div>
            <dt>Guide the reply</dt>
            <dd>Watch a reply arrive as it’s written. Stop it mid-reply, regenerate the latest answer, copy a response, or ask a follow-up in the same chat.</dd>
          </div>
          <div>
            <dt>Manage your history and account</dt>
            <dd>Search saved chats by title or message, rename them, and delete the ones you’re finished with. Account settings let you export your data and sign out other sessions.</dd>
          </div>
          <div>
            <dt>Listen and speak</dt>
            <dd>Dictate a message instead of typing, and have replies read aloud in English or Polish to match your workspace language.</dd>
          </div>
          <div>
            <dt>Make it yours</dt>
            <dd>Add custom instructions, turn on memory for notes you want it to remember, or switch to the Playful tone for something sillier.</dd>
          </div>
          <div>
            <dt>Set up your workspace</dt>
            <dd>Choose a light, dark, or system theme. The clock and weather widget show local conditions, a forecast, UV, and air quality. Weather starts at Grantham, and you can change the location and temperature units in Settings.</dd>
          </div>
        </dl>
      </section>
      <section id="supported-models" class="home-guide" aria-labelledby="models-title">
        <h2 id="models-title">Supported AI models</h2>
        <ul class="home-models">
          <li><div><strong>Gemma 4</strong><p>Google’s model, run through Cloudflare Workers AI. Powers chat, web search, Compare and file creation in the signed-in workspace.</p></div><span class="home-model-status home-model-live">Supported</span></li>
          <li><div><strong>FLUX.2 Klein 4B</strong><p>Black Forest Labs’ image model, run through Cloudflare Workers AI. Creates images from your descriptions.</p></div><span class="home-model-status home-model-live">Supported</span></li>
          <li><div><strong>Gemini</strong><p>Google</p></div><span class="home-model-status">Personal API key</span></li>
          <li><div><strong>ChatGPT</strong><p>OpenAI API</p></div><span class="home-model-status">Personal API key</span></li>
          <li><div><strong>Claude</strong><p>Anthropic</p></div><span class="home-model-status">Personal API key</span></li>
        </ul>
      </section>
      <section id="getting-started" class="home-guide" aria-labelledby="access-title">
        <h2 id="access-title">Getting started with Tech Kidz</h2>
        <p>Tech Kidz is the private workspace inside Habibi Intelligence. Choose the access option your administrator shared with you.</p>
        <div class="home-access-options">
          <article>
            <h3>Use your approved Google Account</h3>
            <ol>
              <li>Open the sign-in page and choose <strong>Sign in with Google</strong>.</li>
              <li>Select the Google Account your administrator approved. If you’ve enabled Advanced Account Security, enter your authenticator code when asked.</li>
              <li>Choose <strong>New conversation</strong>, select Gemma 4, and send your first message. Saved chats follow your account across devices.</li>
            </ol>
          </article>
          <article>
            <h3>Look around with a guest PIN</h3>
            <p>If your administrator gives you a guest PIN, enter it on the sign-in page and choose <strong>Open guest workspace</strong>.</p>
            <p>Guest access lets you explore the interface and try the message composer. Guest messages clear when you refresh or close the tab. Live AI replies and saved chats require an approved Google Account.</p>
          </article>
        </div>
        <a class="home-button" href="${entry}">${action} <span aria-hidden="true">→</span></a>
      </section>
      <section id="about-habibi-land" class="home-guide home-about" aria-labelledby="habibi-title">
        <div>
          <h2 id="habibi-title">Part of Habibi Land</h2>
          <p>Habibi Land is the parent project behind Habibi Intelligence. Habibi Intelligence is its dedicated space for AI conversations, with a separate sign-in for the Tech Kidz workspace. You can share this homepage so friends can see what it does before asking for an invitation.</p>
        </div>
        <a class="home-link" href="https://habibiland.org/">Visit Habibi Land <span aria-hidden="true">↗</span></a>
      </section>
      <section id="questions" class="home-guide" aria-labelledby="questions-title">
        <h2 id="questions-title">Common questions</h2>
        <div class="home-questions">
          ${homeQuestions.map(([question, answer]) => `<details><summary>${question}</summary><p>${answer}</p></details>`).join('')}
        </div>
        <p class="home-help">Need a hand with the workspace? <a href="/help">Read the workspace help</a>.</p>
      </section>`;
}

function homePage(hasSession: boolean) {
  const entry = hasSession ? '/workspace' : '/login';
  const action = hasSession ? 'Open workspace' : 'Sign in';
  return renderPage('Habibi Intelligence · Private AI workspace', 'home.css', `
  <div class="home-shell">
    <header class="home-header">
      <a class="home-brand" href="/"><img src="/habibi-intelligence-logo.png" width="36" height="36" alt="">Habibi Intelligence</a>
      <a class="home-link" href="${entry}">${action} <span aria-hidden="true">↗</span></a>
    </header>
    <main>
      <section class="home-hero" aria-labelledby="home-title">
        <div class="home-intro">
          <p class="home-eyebrow">A private AI workspace from Habibi Land</p>
          <h1 id="home-title">Think it <span>through.</span></h1>
          <p class="home-description">Ask a tricky question, search the web with sources, create images and files, and pick up your conversations on any device.</p>
          <div class="home-actions">
            <a class="home-button" href="${entry}">${action} <span aria-hidden="true">→</span></a>
            <a class="home-secondary" href="#workspace-features">Explore the workspace <span aria-hidden="true">↓</span></a>
          </div>
          <p class="home-access">Access by invitation</p>
        </div>
        <div class="home-preview">
          <div class="home-orbits" aria-hidden="true"></div>
          <figure class="preview-window">
            <figcaption class="preview-header">
              <img src="/habibi-intelligence-logo.png" width="30" height="30" alt="">
              <span>Workspace preview</span>
              <span class="preview-model">Gemma 4</span>
            </figcaption>
            <div class="preview-conversation">
              <p class="preview-prompt">How can I tell which spot in my room gets the most light for a plant?</p>
              <div class="preview-answer">
                <p class="preview-author"><img src="/habibi-intelligence-mark.svg" width="22" height="21" alt=""> Habibi Intelligence</p>
                <p>Start with a one-day light audit. Check your windowsill, desk and shelf at <strong>9 am, noon and 3 pm.</strong> Note where direct sunlight lands each time. A spot that stays bright without getting hot is a good place to start.</p>
              </div>
            </div>
          </figure>
        </div>
      </section>
      <section id="workspace-features" class="home-features" aria-labelledby="features-title">
        <h2 id="features-title">Inside the workspace</h2>
        <ul>
          <li><h3>Work through ideas with Gemma 4</h3><p>Get help with a first draft, a tricky concept, or a project you’re planning. Turn on Extra Reasoning for harder questions.</p></li>
          <li><h3>Search the web and compare</h3><p>Get answers about current events with clickable sources, or use Compare to line up products spec by spec.</p></li>
          <li><h3>Create images and files</h3><p>Describe an image and FLUX.2 draws it, or ask for a Word document, slide deck, spreadsheet, PDF or code file to download.</p></li>
          <li><h3>Share photos and documents</h3><p>Snap a photo or attach an image, PDF, Word document or text file and ask about it.</p></li>
          <li><h3>Keep your chats organised</h3><p>Search, pin, archive and sort chats into folders. Share a chat with friends as a viewer or editor.</p></li>
          <li><h3>Install it on your phone</h3><p>Add it to your Home Screen for an app-style layout, notifications and encrypted offline copies of your chats.</p></li>
        </ul>
      </section>
      ${homeGuide(entry, action)}
    </main>
    <footer class="home-footer">
      <p>Habibi Land</p>
      ${renderLegalLinks()}
    </footer>
  </div>`, true);
}

export function googlePage(clientId: string | undefined, page: 'home' | 'login' | 'denied' | 'unavailable', hasSession = false, guest?: GuestLogin) {
  if (page === 'login') return loginPage(clientId, guest);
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
