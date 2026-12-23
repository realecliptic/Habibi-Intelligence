import { FLUX_NAME } from '../src/flux-contract';
import { ACCENT_COLORS, KEY_PROVIDERS, LANGUAGE_DETAILS, type KeyProvider } from '../src/workspace-contract';
import { CONTACT_EMAIL, icon, legalLinks, mark, renderPage, wordmark } from './_site';

/** The public home page. Its demonstrations are written in advance and never contact the workspace or an AI model. */

const sections = [['overview', 'Overview'], ['features', 'Features'], ['models', 'Models'], ['privacy', 'Privacy'], ['faq', 'FAQ']] as const;

/** Keyed by the workspace's own provider list, so adding a provider there fails the type check until it is described here. */
const keyProviders: Record<KeyProvider, { maker: string; logo: string }> = {
  Gemini: { maker: 'Google', logo: '/site/gemini.webp' },
  ChatGPT: { maker: 'OpenAI', logo: '/providers/chatgpt.svg' },
  Claude: { maker: 'Anthropic', logo: '/providers/claude.svg' },
};
const providerList = new Intl.ListFormat('en-GB').format(KEY_PROVIDERS);
const eitherProvider = new Intl.ListFormat('en-GB', { type: 'disjunction' }).format(KEY_PROVIDERS);
const languageCount = Object.keys(LANGUAGE_DETAILS).length;

const statusBar = `<div class="status-bar" aria-hidden="true"><span>19:31</span><i></i><svg viewBox="0 0 52 14" fill="currentColor"><rect x="0" y="8" width="3.4" height="5" rx="1"/><rect x="5" y="5.6" width="3.4" height="7.4" rx="1"/><rect x="10" y="3" width="3.4" height="10" rx="1"/><rect x="15" y="0" width="3.4" height="13" rx="1"/><rect x="25.5" y="1" width="22" height="11.5" rx="3.6" fill="none" stroke="currentColor" opacity=".45"/><rect x="27.2" y="2.7" width="18.6" height="8.1" rx="2.2"/><path d="M49 4.8v4c.9-.3 1.5-1.1 1.5-2s-.6-1.7-1.5-2z" opacity=".5"/></svg></div>`;

/** A capture of the real installed app, taken with sample data. */
function capture(name: string, alt: string, className = '', eager = false) {
  return `<div class="device ${className}"><div class="device-screen">
        <picture><source srcset="/site/app-${name}-dark.webp" media="(prefers-color-scheme: dark)"><img src="/site/app-${name}-light.webp" width="720" height="1565" alt="${alt}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"></picture>
        ${statusBar}</div></div>`;
}

function orbits(id: string) {
  const ring = (rx: number, ry: number) => `M${600 - rx} 600a${rx} ${ry} 0 1 1 ${rx * 2} 0a${rx} ${ry} 0 1 1 ${-rx * 2} 0`;
  const rings = [[300, 190, 34, 0], [430, 262, 52, -21], [570, 340, 76, -40]] as const;
  return `<svg class="orbits" viewBox="0 0 1200 1200" fill="none" aria-hidden="true">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2=".25"><stop class="orbit-from"/><stop class="orbit-mid" offset=".5"/><stop class="orbit-to" offset="1"/></linearGradient><radialGradient id="${id}-halo"><stop class="mark-from" stop-opacity=".5"/><stop class="mark-from" offset=".35" stop-opacity=".16"/><stop class="mark-from" offset="1" stop-opacity="0"/></radialGradient></defs>
      <g transform="rotate(-38 600 600)">${rings.map(([rx, ry, seconds, begin]) => `
        <path d="${ring(rx, ry)}" stroke="url(#${id})"/>
        <g class="satellite"><circle r="22" fill="url(#${id}-halo)"/><circle r="3.4"/><animateMotion dur="${seconds}s" begin="${begin}s" repeatCount="indefinite" path="${ring(rx, ry)}"/></g>`).join('')}
      </g></svg>`;
}

function header(entry: string, hasSession: boolean) {
  return `
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="site-header" id="site-header">
    <div class="nav-glass glass">
      <div class="nav-bar">
        <a class="nav-brand" href="/" aria-label="Habibi Intelligence, home">${mark('nav-mark')}<b>${wordmark}</b></a>
        <nav class="nav-links" aria-label="Main">${sections.map(([id, title]) => `<a href="#${id}">${title}</a>`).join('')}</nav>
        <div class="nav-actions">
          ${hasSession ? `<a class="button button-small" href="${entry}">Open workspace</a>`
            : `<a class="nav-sign-in" href="${entry}">Sign in</a><a class="button button-small nav-start" href="#get-started">Get started</a>`}
          <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="nav-menu" aria-label="Menu"><i></i></button>
        </div>
      </div>
      <nav class="nav-menu" id="nav-menu" aria-label="Menu" hidden>
        ${sections.map(([id, title]) => `<a href="#${id}">${title}</a>`).join('')}
        ${hasSession ? '' : '<a href="#get-started">Get started</a>'}
      </nav>
    </div>
  </header>`;
}

function hero(entry: string, hasSession: boolean) {
  return `
    <section class="hero" aria-labelledby="hero-title">
      <div class="hero-light" aria-hidden="true"><i></i><i></i><i></i></div>
      ${orbits('hero-orbit')}
      <div class="hero-copy">
        ${mark('hero-mark', 'mark-draw')}
        <h1 id="hero-title">Intelligence, <span>made personal.</span></h1>
        <p class="lead">Ask, search, create and plan your day in one private workspace. Choose the AI model that suits the question, then make it work the way you do.</p>
        <div class="actions">
          <a class="button" href="${entry}">${hasSession ? 'Open workspace' : 'Sign in'}</a>
          <a class="button button-glass" href="#showcase">Explore features</a>
        </div>
        ${hasSession ? '' : '<p class="hero-note">Access is by invitation from Habibi Land.</p>'}
      </div>
      <div class="hero-stage">
        ${capture('chat', 'A conversation in the app, answering a question about the northern lights with headings and numbered steps.', 'device-left')}
        ${capture('today', 'The Today sheet in the app, with a sample next lesson and the weather in Edinburgh.', 'device-right')}
        ${capture('welcome', 'The app’s welcome screen: the orbital symbol, the greeting Good evening, Sam, and a glass typing field.', 'device-front', true)}
      </div>
      <p class="caption hero-caption">The installed app on a phone, shown with sample information.</p>
    </section>

    <section class="statement wrap" id="overview" aria-label="Overview">
      <p>Some questions need a quick answer. Others need a source, a picture, a spreadsheet or a second opinion. <b>Habibi Intelligence keeps all of it in one conversation</b>, on your phone, tablet or computer.</p>
    </section>`;
}

const modeRows = [['message', 'Standard', 'Clear, measured replies'], ['smile', 'Playful', 'Jokes and a little cringe'],
  ['brain', 'Extra Reasoning', 'Thinks longer on hard questions'], ['scale', 'Compare', 'Products side by side, from the web']] as const;

const scenes = [
  { id: 'ask', title: 'Ask a question', text: 'Type or dictate it. The reply arrives as it’s written, and you can stop it at any point.',
    prompt: 'Which spot in my room is best for a plant?', body: `
      <p class="bubble" data-beat="send">Which spot in my room is best for a plant?</p>
      <div class="reply" data-beat="reply">
        <p>Try a one-day light audit. Check your windowsill, desk and shelf at <strong>9 am, noon and 3 pm</strong>, and note where direct sun lands each time.</p>
        <p>A spot that stays bright without getting hot is a good place to start.</p>
        <p>If the leaves lean towards the window, turn the pot a little each week.</p>
      </div>` },
  { id: 'format', title: 'Get a clear answer', text: 'Headings, tables, equations and code are laid out properly, so long answers stay easy to read.',
    prompt: 'Explain speed, with an example', body: `
      <p class="bubble" data-beat="send">Explain speed, with an example</p>
      <div class="reply" data-beat="reply">
        <h4>Speed</h4>
        <p>Speed is distance divided by time.</p>
        <p class="equation" aria-label="v equals d over t"><i>v</i> = <span><i>d</i><i>t</i></span></p>
        <table><thead><tr><th scope="col">Journey</th><th scope="col">Distance</th><th scope="col">Speed</th></tr></thead><tbody><tr><td>Walk</td><td>5 km in 1 h</td><td>5 km/h</td></tr><tr><td>Cycle</td><td>30 km in 2 h</td><td>15 km/h</td></tr></tbody></table>
        <div class="code"><span>Python</span><code><b>speed</b> = distance / time</code></div>
      </div>` },
  { id: 'models', title: 'Switch models', text: 'Change the model or the response mode from one menu. Tap a row to try it.', prompt: '', body: `
      <div class="menu-demo glass-thick" data-beat="menu">
        <p>Response mode</p>
        ${modeRows.map(([glyph, name, note], index) => `<button type="button" data-pick="mode" data-name="${name}" aria-pressed="${index === 0}">${icon(glyph)}<span><b>${name}</b><small>${note}</small></span>${icon('check', 'tick')}</button>`).join('')}
        <hr>
        <p>Model</p>
        <button type="button" data-pick="model" data-name="Gemma 4" aria-pressed="true">${icon('sparkles')}<span><b>Gemma 4</b><small>Google · Cloudflare Workers AI</small></span>${icon('check', 'tick')}</button>
        <p>API key required</p>
        ${KEY_PROVIDERS.map((name) => `<button type="button" data-pick="model" data-name="${name}" aria-pressed="false"><img class="logo-${name.toLowerCase()}" src="${keyProviders[name].logo}" width="22" height="22" alt="" loading="lazy"><span><b>${name}</b><small>${keyProviders[name].maker}</small></span>${icon('check', 'tick')}</button>`).join('')}
      </div>` },
  { id: 'image', title: 'Create an image', text: `Describe what you have in mind and ${FLUX_NAME} draws it. Download it, or change the prompt and try again.`,
    prompt: 'A quiet lake at dawn, soft violet mist', body: `
      <p class="bubble" data-beat="send">A quiet lake at dawn, soft violet mist</p>
      <figure class="made-image" data-beat="image"><img src="/site/lake.webp" width="880" height="880" alt="Violet mountains and pine trees reflected in a still, misty lake at dawn." loading="lazy" decoding="async"><figcaption>${icon('download')}Download</figcaption></figure>` },
  { id: 'web', title: 'Search the web', text: 'For anything recent, the reply draws on public web pages and numbers its sources so you can check them.',
    prompt: 'How tall is Ben Nevis?', body: `
      <p class="bubble" data-beat="send">How tall is Ben Nevis?</p>
      <p class="searching" data-beat="status">${icon('globe')}Searched the web</p>
      <div class="reply" data-beat="reply">
        <p>Ben Nevis is <strong>1,345 metres</strong> tall, which makes it the highest mountain in the UK. <sup>1</sup></p>
        <p>The figure went up by a metre in 2016, after a new survey was rounded to the nearest whole number. <sup>2</sup></p>
        <ul class="sources"><li><sup>1</sup><span>Sample mountain guide<small>example.org</small></span></li><li><sup>2</sup><span>Sample survey notes<small>example.org</small></span></li></ul>
      </div>` },
  { id: 'files', title: 'Work with documents', text: 'Attach a photo, PDF, Word document or text file. Ask for a finished file and download it from the chat.',
    prompt: 'Turn this into a short quiz', body: `
      <div class="bubble" data-beat="send"><span class="attached">${icon('file')}<span>Plant cells.pdf<small>PDF</small></span></span>Turn this into a short quiz</div>
      <div class="reply" data-beat="reply">
        <p>Here’s a ten-question quiz based on your notes, with the answers on the last page.</p>
        <p class="file-card">${icon('file')}<span>Plant cells quiz.docx<small>Word document</small></span>${icon('download')}</p>
        <p>Would you like a harder version, or one with multiple choice?</p>
      </div>` },
  { id: 'personal', title: 'Make it personal', text: 'Write custom instructions once. Turn on memory if you’d like it to remember the notes you choose.', prompt: '', body: `
      <div class="settings-demo">
        <h4 data-beat="rise">Custom instructions</h4>
        <p class="field" data-beat="rise">Use British spelling. Keep answers short unless I ask for detail. Explain new words the first time.</p>
        <h4 data-beat="rise">Memory</h4>
        <div class="group" data-beat="rise"><p>Use saved memory<i class="switch" data-beat="switch"></i></p><p>I’m learning Italian<small>Added by you</small></p><p>I’m vegetarian<small>Added by you</small></p></div>
        <p class="footnote" data-beat="rise">Memory is off until you turn it on. You can edit or delete every note.</p>
      </div>` },
  { id: 'today', title: 'See your day', text: 'Your next lesson and the local weather sit one tap away from the conversation.', prompt: '', body: `
      <div class="today-demo glass-thick" data-beat="sheet">
        <b class="clock">19:31</b><span class="date">Tuesday 22 December</span>
        <h4>Today</h4>
        <div class="lesson"><small>Next lesson<em>In 29 mins</em></small><strong>Maths<em>M4</em></strong><dl><div><dt>Starts</dt><dd>20:00</dd></div><div><dt>Ends</dt><dd>21:00</dd></div><div><dt>Duration</dt><dd>1 hr</dd></div></dl></div>
        <h4>Weather</h4>
        <div class="weather"><span>Edinburgh<small>Scotland, UK</small></span><strong>6°</strong>${icon('cloud')}<span>Overcast<small>Feels like 3°</small></span></div>
        <div class="forecast">${[['Today', 'cloud', '8°', 100], ['Wed', 'rain', '7°', 82], ['Thu', 'cloudsun', '5°', 60]].map(([name, glyph, high, width]) => `<p><span>${name}</span>${icon(glyph as 'cloud')}<i style="width:${width}%"></i><b>${high}</b></p>`).join('')}</div>
      </div>` },
];

const showcase = `
    <section class="showcase" id="showcase" aria-labelledby="showcase-title">
      <div class="wrap">
        <header class="section-head"><h2 id="showcase-title">Think it through.</h2><p>Eight things you might do on an ordinary day. These are demonstrations: every reply was written in advance, and nothing is sent to an AI model.</p></header>
        <div class="showcase-grid">
          <div class="scene-list">
            <div class="scene-tabs" role="tablist" aria-label="Demonstrations">
              ${scenes.map(({ id, title }, index) => `<button type="button" role="tab" id="tab-${id}" aria-controls="scene-${id}" aria-selected="${index === 0}"${index ? ' tabindex="-1"' : ''}>${title}</button>`).join('')}
            </div>
            <div class="scene-notes">${scenes.map(({ id, text }, index) => `<p data-note="${id}"${index ? ' hidden' : ''}>${text}</p>`).join('')}</div>
            <button class="scene-replay" type="button" id="scene-replay" hidden>${icon('replay')}Play again</button>
          </div>
          <div class="scene-stage">
            <div class="scene-light" aria-hidden="true"></div>
            <div class="device device-demo"><div class="device-screen app" id="demo">
              <div class="app-light" aria-hidden="true"><i></i><i></i><i></i></div>
              ${statusBar}
              <div class="app-head" aria-hidden="true"><span class="round glass"><i class="menu-glyph"></i></span><span class="app-title"><b id="demo-model">Gemma 4</b> <span id="demo-mode">Standard</span>${icon('down')}</span><span class="round glass">${icon('compose')}</span><span class="round avatar">ST</span></div>
              ${scenes.map(({ id, body, prompt }, index) => `<div class="scene" role="tabpanel" id="scene-${id}" aria-labelledby="tab-${id}" data-prompt="${prompt}"${index ? ' hidden' : ''}>${body}</div>`).join('')}
              <div class="app-composer glass" aria-hidden="true">${icon('plus')}<span id="demo-field">Ask anything…</span><i class="mic">${icon('mic')}</i><i class="send">${icon('send')}</i></div>
            </div></div>
          </div>
        </div>
      </div>
    </section>`;

const features = `
    <div id="features">
    <section class="many-models" aria-labelledby="many-title">
      <div class="model-orbit" aria-hidden="true">
        ${orbits('model-orbit')}
        <div class="orbit-logos"><i>${icon('sparkles')}</i>${KEY_PROVIDERS.map((name) => `<i><img class="logo-${name.toLowerCase()}" src="${keyProviders[name].logo}" width="34" height="34" alt="" loading="lazy"></i>`).join('')}</div>
        ${mark('many-mark')}
      </div>
      <div class="many-copy">
        <h2 id="many-title">One place. <span>Multiple models.</span></h2>
        <p class="lead">Start with Gemma 4, which is included. Connect your own ${eitherProvider} key and it joins the same menu, alongside the same history, folders and settings.</p>
      </div>
    </section>

    <section class="more wrap" aria-labelledby="more-title">
      <figure class="more-image" data-reveal>
        <img src="/site/lake.webp" width="880" height="880" alt="" loading="lazy" decoding="async">
        <figcaption class="glass-thick"><b>“A quiet lake at dawn, soft violet mist”</b><small>Artwork drawn for this page, to show how an image prompt works.</small></figcaption>
      </figure>
      <div class="more-copy">
        <h2 id="more-title">More than a&nbsp;conversation.</h2>
        <dl>
          <div data-reveal><dt>${icon('globe')}Search the web</dt><dd>Replies cite their sources with numbered links. Compare mode lines up products, one specification at a time.</dd></div>
          <div data-reveal><dt>${icon('file')}Hand over your files</dt><dd>Attach a photo, PDF, Word document or text file, then ask about what’s inside.</dd></div>
          <div data-reveal><dt>${icon('download')}Take away something finished</dt><dd>Word, PDF, PowerPoint, Excel, plain text, code or a ZIP, ready to download.</dd></div>
        </dl>
      </div>
    </section>

    <section class="understands" aria-labelledby="understands-title">
      <div class="wrap">
        <header class="section-head"><h2 id="understands-title">Intelligence that understands&nbsp;you.</h2><p>Tell it how you like things explained. Save the facts worth remembering. The same question can come back as a very different answer.</p></header>
        <div class="compare" id="compare" data-reveal>
          <label class="compare-switch"><span>Custom instructions<small>“I’m learning guitar. Keep it short and skip the theory.”</small></span><input type="checkbox" role="switch" id="compare-toggle"><i class="switch"></i></label>
          <p class="bubble">How do I get better at barre chords?</p>
          <div class="compare-answers" aria-live="polite">
            <p data-answer="off">Barre chords rely on finger strength, hand position and regular practice. Place your index finger across all six strings close to the fret, keep your thumb low behind the neck, and angle the finger slightly onto its side. Once the chord rings clearly, practise moving the same shape along the neck. It often takes several weeks before the movement feels natural.</p>
            <div data-answer="on" hidden><p>Three things to try tonight:</p><ol><li>Roll your index finger onto its bony side.</li><li>Drop your thumb to the middle of the neck.</li><li>Start at the fifth fret, where the strings press down more easily.</li></ol><p>Five minutes a day beats one long session.</p></div>
          </div>
          <p class="caption">A written example. Memory is separate and stays off until you turn it on.</p>
        </div>
      </div>
    </section>

    <section class="day" id="day" data-hour="0" aria-labelledby="day-title">
      <div class="skies" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div class="wrap day-inner">
        <h2 id="day-title">Your day, at&nbsp;a&nbsp;glance.</h2>
        <p class="lead">The weather where you are and, if your workspace has a timetable, the lesson that’s coming up.</p>
        <div class="day-panel glass">
          <div class="day-now"><b id="day-time">08:10</b><span>Tuesday</span></div>
          <div class="day-weather"><b id="day-temp">4°</b><span id="day-sky">Clear, with frost</span></div>
          <div class="day-lesson"><small id="day-label">Next lesson</small><b id="day-lesson">Physics</b><span id="day-detail">Room S12, in 50 minutes</span></div>
          <label class="day-slider"><span class="sr-only">Time of day</span><input type="range" id="day-range" min="0" max="3" step="1" value="0" aria-valuetext="08:10"><span aria-hidden="true"><i>Morning</i><i>Midday</i><i>Afternoon</i><i>Evening</i></span></label>
        </div>
        <p class="caption">Sample timetable and weather. Slide to move through the day.</p>
      </div>
    </section>

    <section class="agenda wrap" id="calendar" aria-labelledby="agenda-title">
      <div class="agenda-copy">
        <p class="agenda-name"><img src="/providers/google-calendar.svg" width="30" height="30" alt="" loading="lazy">Habibi Intelligence Calendar</p>
        <h2 id="agenda-title">Plans change. Just&nbsp;ask.</h2>
        <p class="lead">Connect your Google Calendar if you’d like to, then ask what’s on, find a free hour or move an event from the chat.</p>
        <dl>
          <div data-reveal><dt>Read only</dt><dd>See your events, get answers about them and find free time.</dd></div>
          <div data-reveal><dt>Read and edit</dt><dd>Also add, change and delete events. Each change waits on a card until you press the button.</dd></div>
          <div data-reveal><dt>Your choice of calendars</dt><dd>Decide which ones appear and which AI models may use them. Disconnect whenever you like.</dd></div>
        </dl>
        <p class="text-links"><a href="/privacy#google-calendar">How we use Google Calendar data</a></p>
      </div>
      <figure class="agenda-demo" data-reveal>
        <p class="bubble">Move the project review to 17:00</p>
        <p>Here’s the change. You’re free at that time.</p>
        <div class="agenda-card">
          <small>Change event</small>
          <b>Project review</b>
          <dl><div><dt>Time</dt><dd><del>15:00 to 16:00</del><span>17:00 to 18:00</span></dd></div><div><dt>Place</dt><dd>Library, room 2</dd></div></dl>
          <p>Nothing has been saved yet.</p>
          <p class="agenda-actions" aria-hidden="true"><i>Cancel</i><i>Save changes</i></p>
        </div>
        <figcaption class="caption">A written example with an invented event.</figcaption>
      </figure>
    </section>

    <section class="yours" id="yours" data-theme="dark" data-accent="purple" aria-labelledby="yours-title">
      <div class="yours-light" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="wrap yours-grid">
        <div class="yours-copy">
          <h2 id="yours-title">Make it yours.</h2>
          <p class="lead">Go light, go dark, or follow your device. Pick an accent and the light in the room changes with it.</p>
          <fieldset class="segments"><legend>Appearance</legend>${['Light', 'Dark'].map((theme) => `<label><input type="radio" name="theme" value="${theme.toLowerCase()}"${theme === 'Dark' ? ' checked' : ''}><span>${icon(theme === 'Dark' ? 'moon' : 'sun')}${theme}</span></label>`).join('')}</fieldset>
          <fieldset class="swatches"><legend>Accent colour</legend>${ACCENT_COLORS.map((accent, index) => `<label data-swatch="${accent}"><input type="radio" name="accent" value="${accent}"${index ? '' : ' checked'}><i>${icon('check')}</i><span>${accent[0].toUpperCase() + accent.slice(1)}</span></label>`).join('')}</fieldset>
          <p class="yours-more">The workspace speaks ${languageCount} languages, from Afrikaans to Welsh, including Arabic, Hindi, Japanese and Spanish.</p>
        </div>
        <div class="yours-window" aria-hidden="true">
          <div class="app-light"><i></i><i></i><i></i></div>
          ${mark('yours-mark')}
          <b>Good evening, Sam</b>
          <span class="suggestion glass">Help me write${icon('down')}</span>
          <div class="app-composer glass">${icon('plus')}<span>Ask anything…</span><i class="mic">${icon('mic')}</i></div>
        </div>
      </div>
    </section>
    </div>`;

const models = `
    <section class="models wrap" id="models" aria-labelledby="models-title">
      <header class="section-head"><h2 id="models-title">Pick the right model.</h2><p>Two models come with the workspace. The others use an API key from your own account with the provider.</p></header>
      <div class="ledger">
        <h3>Included</h3>
        <ul>
          <li>${icon('sparkles', 'ledger-logo')}<div><b>Gemma 4</b><small>Google</small></div><p>Everyday chat, Extra Reasoning, web search, Compare and file creation.</p></li>
          <li>${icon('image', 'ledger-logo')}<div><b>${FLUX_NAME}</b><small>Black Forest Labs</small></div><p>Creates images from your descriptions. It doesn’t edit existing pictures.</p></li>
        </ul>
        <p class="ledger-note">Both run on Cloudflare Workers AI. Members share the allowance, so there are limits on how much each person can use. Your own totals are in Settings.</p>
      </div>
      <div class="ledger">
        <h3>With your own key</h3>
        <ul>
          ${KEY_PROVIDERS.map((name) => `<li><img class="ledger-logo logo-${name.toLowerCase()}" src="${keyProviders[name].logo}" width="30" height="30" alt="" loading="lazy"><div><b>${name}</b><small>${keyProviders[name].maker}</small></div><p>Billed by ${keyProviders[name].maker} to your account, under its own limits.</p></li>`).join('')}
        </ul>
        <p class="ledger-note">The workspace adds no request limit of its own here. An administrator can pause any provider. A consumer subscription isn’t the same as an API key, and providers may charge for API use.</p>
      </div>
      <p class="caption">Product names and logos belong to their owners. Habibi Intelligence is independent and isn’t endorsed by any of them.</p>
    </section>`;

const privacyRows = [
  ['Signing in', 'Members use a Google Account that an administrator has approved. Google checks your password, so we never see it. You can add an authenticator app as a second step.'],
  ['Your conversations', 'Saved chats are kept in a private database run by Habibi Land and don’t appear in other members’ histories. If you share a chat, the people you share it with can read it. Access to the database is limited to the people who maintain it.'],
  ['The model you choose', 'To write a reply, the provider receives your message and recent conversation, plus anything you’ve attached that’s relevant. Its own terms apply to that data.'],
  ['Web searches', 'When a reply needs the web, only the search query goes to our search provider. Your profile, chat history and saved memory are left out.'],
  ['Your API keys', 'Keys are encrypted when stored and used only to contact that provider. They’re left out of data exports and backups, and you can remove them at any time.'],
  ['Your calendar', 'Google Calendar is optional. If you connect it, the events a reply needs go to the AI provider of that chat, if you’ve allowed it. We don’t sell calendar data, use it for ads or train AI models with it.'],
  ['Temporary chats', 'They never join your history, and they clear when you leave or refresh. The provider still processes what you send.'],
  ['Your controls', 'Export your data, sign out other devices, delete a single chat or delete your whole account, all from Settings.'],
] as const;

const privacy = `
    <section class="privacy" id="privacy" aria-labelledby="privacy-title">
      <div class="wrap privacy-grid">
        <header><h2 id="privacy-title">Privacy, in plain&nbsp;English.</h2>
          <p>No service that uses outside AI models can promise that nobody else handles your words. Here’s what actually happens to them.</p>
          <ol class="route" aria-label="The route a message takes">
            <li>${icon('message')}<span>You send a message</span></li><li>${mark('route-mark')}<span>Habibi Intelligence checks it’s you</span></li><li>${icon('sparkles')}<span>Your chosen model writes the reply</span></li><li>${icon('lock')}<span>The chat is saved to your account</span></li>
          </ol>
          <p class="text-links"><a href="/privacy">Read the Privacy Policy</a><a href="/legal/cookies">Cookies</a></p>
        </header>
        <dl class="privacy-rows">${privacyRows.map(([title, text]) => `<div data-reveal><dt>${title}</dt><dd>${text}</dd></div>`).join('')}</dl>
      </div>
    </section>`;

function getStarted(entry: string, hasSession: boolean) {
  return `
    <section class="start wrap" id="get-started" aria-labelledby="start-title">
      <header class="section-head"><h2 id="start-title">Getting started.</h2><p>Habibi Intelligence is private, so you’ll need an invitation. Tech Kidz is the workspace you’ll be joining.</p></header>
      <div class="start-paths">
        <div><h3>As a member</h3>
          <ol><li>Ask your administrator to approve your Google Account.</li><li>Choose <b>Sign in with Google</b> and pick that account.</li><li>Start a conversation. Saved chats follow you to every device.</li></ol>
          <a class="button" href="${entry}">${hasSession ? 'Open workspace' : 'Sign in'}</a></div>
        <div><h3>As a guest</h3>
          <p>If you’ve been given a guest PIN, use it to look around and try the message field. Guest messages clear when you refresh. AI replies and saved chats need an approved account.</p>
          ${hasSession ? '' : `<a class="text-link" href="${entry}">Enter a guest PIN</a>`}</div>
      </div>
    </section>`;
}

const platforms = [
  ['iphone', 'iPhone and iPad', ['Open this site in <b>Safari</b>.', 'Tap <b>Share</b>. If you can’t see it, look behind the <b>•••</b> button.', 'Choose <b>Add to Home Screen</b>, then tap <b>Add</b>.']],
  ['android', 'Android', ['Open this site in <b>Chrome</b>.', 'Tap the <b>⋮</b> menu.', 'Choose <b>Install app</b> or <b>Add to Home screen</b>.']],
  ['mac', 'Mac', ['Open this site in <b>Safari</b>.', 'From the menu bar, choose <b>File</b>, then <b>Add to Dock</b>.', 'Click <b>Add</b>. In Chrome or Edge, use the install button in the address bar.']],
  ['windows', 'Windows', ['Open this site in <b>Edge</b> or <b>Chrome</b>.', 'Select the install button in the address bar.', 'Choose <b>Install</b>. It opens in its own window.']],
] as const;

const install = `
    <section class="install" id="install" aria-labelledby="install-title">
      <div class="wrap">
        <header class="section-head"><h2 id="install-title">At home on every&nbsp;screen.</h2><p>It runs in your browser, and it installs straight from there. There’s no app store and nothing large to download.</p></header>
        <div class="screens" data-reveal>
          <div class="laptop"><picture><source srcset="/site/app-desktop-dark.webp" media="(prefers-color-scheme: dark)"><img src="/site/app-desktop-light.webp" width="1920" height="1200" alt="The workspace on a computer, with saved conversations beside an open chat." loading="lazy" decoding="async"></picture></div>
          <div class="home-screen device" aria-hidden="true"><div class="device-screen">${statusBar}<div class="home-icons">${'<i></i>'.repeat(5)}<span><img src="/pwa/icon-192.png" width="60" height="60" alt="" loading="lazy">H.I.</span>${'<i></i>'.repeat(6)}</div><div class="home-dock">${'<i></i>'.repeat(4)}</div></div></div>
        </div>
        <div class="platforms">
          <div class="platform-tabs" role="tablist" aria-label="Your device">${platforms.map(([id, title], index) => `<button type="button" role="tab" id="tab-${id}" aria-controls="steps-${id}" aria-selected="${index === 0}"${index ? ' tabindex="-1"' : ''}>${title}</button>`).join('')}</div>
          ${platforms.map(([id, , steps], index) => `<div role="tabpanel" id="steps-${id}" aria-labelledby="tab-${id}"${index ? ' hidden' : ''}><ol class="platform-steps">${steps.map((step) => `<li><span>${step}</span></li>`).join('')}</ol></div>`).join('')}
        </div>
        <p class="caption">On a phone, the installed app adds its own full-screen layout, notifications and encrypted offline copies of the chats you choose. Replies always need a connection.</p>
      </div>
    </section>`;

const questions = [
  ['What is Habibi Intelligence?', 'A private AI workspace from Habibi Land. You can chat with several AI models, search the web, create images and files, and keep it all in one organised history.'],
  ['How do I get started?', 'You need an invitation. Ask the Tech Kidz administrator to approve your Google Account, then sign in with that account. If you see “Access unavailable”, check that you picked the right one.'],
  ['Is it free?', `Habibi Land doesn’t charge for the workspace, and Gemma 4 and image creation are included within its limits. If you connect your own ${eitherProvider} key, that provider may charge you for what you use.`],
  ['Which AI models are available?', `Gemma 4 for conversations and ${FLUX_NAME} for images are included. ${providerList} are available with your own API key. An administrator can pause a provider, so the menu shows what’s available today.`],
  ['Do I need my own API key?', `No. You only need one if you want to use ${eitherProvider}. Add or remove keys in Settings, under Integrations.`],
  ['Can I generate images?', `Yes. Describe the picture and ${FLUX_NAME} creates it from scratch. Daily limits apply, and descriptions are screened before an image is made.`],
  ['How is my information handled?', 'Saved chats belong to your account. The AI provider you choose processes your message and recent conversation to write a reply. You can export or delete your data in Settings. The <a href="/privacy">Privacy Policy</a> covers storage, retention and your rights.'],
  ['Can I connect Google Calendar?', 'Yes, with Habibi Intelligence Calendar. Open Settings, then Integrations, and choose “Read only” or “Read and edit”. You can disconnect there or in your Google Account at any time.'],
  ['Can I use it on my phone?', 'Yes, in any modern browser. Install it and you also get a full-screen layout designed for phones.'],
  ['Can I install it as an app?', 'Yes, from your browser. The steps for each device are <a href="#install">just above</a>.'],
  ['How do I manage my account?', 'Open Settings in the workspace to change your preferences, review signed-in devices, add an authenticator, export your data or delete your account.'],
  ['What if an answer is wrong?', 'AI models make mistakes, sometimes confidently. Regenerate the reply, ask for sources, and check anything important before you rely on it.'],
] as const;

const faq = `
    <section class="faq wrap" id="faq" aria-labelledby="faq-title">
      <h2 id="faq-title">Good questions.</h2>
      <div class="faq-list">${questions.map(([question, answer]) => `<details><summary><h3>${question}</h3><i aria-hidden="true"></i></summary><div><p>${answer}</p></div></details>`).join('')}
        <p class="text-links"><a href="/help">Visit the Help centre</a></p></div>
    </section>`;

function closing(entry: string, hasSession: boolean) {
  return `
    <section class="closing" aria-labelledby="closing-title">
      <div class="hero-light" aria-hidden="true"><i></i><i></i><i></i></div>
      ${orbits('closing-orbit')}
      ${mark('closing-mark')}
      <h2 id="closing-title">Ready when you&nbsp;are.</h2>
      <p class="actions"><a class="button" href="${entry}">${hasSession ? 'Open workspace' : 'Sign in'}</a></p>
    </section>`;
}

const footer = `
  <footer class="site-footer">
    <div class="wrap">
      <div class="footer-about" id="about"><a class="nav-brand" href="/" aria-label="Habibi Intelligence, home">${mark('footer-mark')}<b>${wordmark}</b></a>
        <p>Habibi Intelligence is part of <a href="https://habibiland.org/">Habibi Land</a>, its parent project. Know someone who’d like it? Send them this page before they ask for an invitation.</p></div>
      <nav aria-label="Explore"><h2>Explore</h2>${sections.filter(([id]) => id !== 'privacy').map(([id, title]) => `<a href="#${id}">${title}</a>`).join('')}<a href="#install">Install</a></nav>
      <nav aria-label="Support"><h2>Support</h2><a href="/help">Help centre</a><a href="/help#accessibility">Accessibility</a><a href="mailto:${CONTACT_EMAIL}">Contact</a><a href="https://habibiland.org/">Habibi Land</a></nav>
      <nav aria-label="Legal"><h2>Legal</h2>${legalLinks()}</nav>
      <p class="footer-end">Habibi Land</p>
    </div>
  </footer>`;

export function homePage(hasSession: boolean) {
  const entry = hasSession ? '/workspace' : '/login';
  return renderPage({
    title: 'Habibi Intelligence · Private AI workspace',
    description: 'A private AI workspace from Habibi Land. Chat with several AI models, search the web, create images and files, and manage your Google Calendar in one place. Access is by invitation.',
    stylesheet: 'home.css',
    scripts: ['home.js'],
    body: `${header(entry, hasSession)}
  <main id="main">${hero(entry, hasSession)}${showcase}${features}${models}${privacy}${getStarted(entry, hasSession)}${install}${faq}${closing(entry, hasSession)}
  </main>${footer}`,
  });
}
