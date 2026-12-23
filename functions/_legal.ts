import { LEGAL_LINKS } from '../src/legal-links';

type LegalLink = (typeof LEGAL_LINKS)[number];

const contactEmail = 'privacy@habibiland.org';
const contact = `<a href="mailto:${contactEmail}">${contactEmail}</a>`;
const updated = '<time datetime="2026-12-23">23 December 2026</time>';

const policies: Record<LegalLink['id'], string> = {
  privacy: `
    <p>This notice explains how Habibi Intelligence handles information when you use its private AI workspace at intelligence.habibiland.org.</p>

    <h2>Who operates Habibi Intelligence</h2>
    <p>Habibi Land is the operating name used by the individual who runs Habibi Intelligence and acts as its data controller. For privacy questions or requests about your personal data, contact ${contact}.</p>

    <h2>What we collect and why</h2>
    <ul>
      <li><strong>Account information.</strong> When you sign in, Google provides a unique account identifier, verified email address, display name and profile picture URL. We verify Google’s identity response, check your invitation, and use those details to manage access and display your profile. We store your account role, status, preferences and sign-in dates on our Raspberry Pi server in a private SQLite database. Your browser loads your profile picture from Google. Google handles authentication and any multifactor checks. See <a href="https://policies.google.com/privacy">Google’s privacy policy</a>.</li>
      <li><strong>Guest access.</strong> We check the shared PIN and issue a temporary guest session. Guest messages stay in the open browser tab and clear when it reloads or closes.</li>
      <li><strong>Conversations.</strong> The workspace stores your messages, replies, conversation titles, timestamps and selected model under your account so you can reopen chats on another device. Your selected provider processes your prompt and recent conversation context. Browser drafts stay in the current tab.</li>
      <li><strong>Chat organisation and feedback.</strong> We store your folder names and styles, pinned and archived status, and thumbs-up or thumbs-down ratings on saved replies with your account. Ratings stay in the workspace database. Archiving a chat keeps its messages in your account.</li>
      <li><strong>Temporary chats.</strong> The workspace keeps temporary messages in memory in your open tab. They clear when you leave the conversation or reload the page. The selected provider still receives your prompt and recent context, and the workspace records usage counts and outcomes.</li>
      <li><strong>Custom instructions.</strong> If you save custom instructions, we store them with your workspace preferences and send them to your selected provider when you request a reply, including in a temporary chat. You can edit or clear them in Settings.</li>
      <li><strong>Reduce sensitive content.</strong> We store only whether this setting is on, with your workspace preferences. We don’t keep a separate record of sensitive topics, searches or chats. It adds an instruction to the requests your selected AI provider already receives, and uses no additional moderation service.</li>
      <li><strong>Memory.</strong> Memory is off by default. We store the notes you choose to add to your account. With memory enabled, your selected provider can receive those notes in regular chats. Temporary chats skip memory. You can edit, delete or turn off memory in Settings.</li>
      <li><strong>Chat summaries.</strong> When you request a summary, the conversation’s provider receives its messages or excerpts and we save the result with that conversation. You can delete the summary or conversation from the workspace.</li>
      <li><strong>Shared conversations.</strong> Sharing discloses previous and new messages, attachments, and contributors’ display names and profile pictures to authorised readers. Setting a link to anyone makes that conversation available to anyone holding it. Shared AI requests use the owner’s allowance. The owner controls invitations, links, and personal API key consent in the Share dialog.</li>
      <li><strong>Uploaded photos and documents.</strong> Your browser resizes photos and extracts text from supported documents. Habibi Intelligence receives the resulting image and document excerpts when you send the message. They stay with a saved chat, follow its sharing permissions and are included in exports and backups. Temporary chats keep attachments in the current tab and send relevant context for generation. Your selected AI provider can receive document excerpts and the most recent relevant image when generating a reply.</li>
      <li><strong>Image generation.</strong> When you ask for a generated image, Cloudflare Workers AI screens the description and generates the image with FLUX.2 Klein 4B. The moderation service also checks the result. When the description names a specific product, vehicle, building or place, only that name is sent to Exa to find photos of it. Cloudflare downloads the photos, Gemma chooses up to three and FLUX draws from them. The photos aren’t saved, and the image reply links to the pages they came from. With “Reduce sensitive content” on, the same checks also look for images that could disturb. Saved image replies are stored with the chat and included in backups, exports and sharing. Guest and temporary image replies remain in the open tab. Guest image limits use a server-generated pseudonymous value based on the requesting IP address.</li>
      <li><strong>Generated files.</strong> Your selected AI provider receives the request and relevant chat context. The workspace creates the download on its backend. Files in saved conversations follow the chat’s retention and sharing permissions, including anyone links. Account exports include the content needed to rebuild those files. Temporary files remain in the open chat.</li>
      <li><strong>Dictation and read aloud.</strong> When you choose Read Aloud, Cloudflare Workers AI processes the selected reply text to prepare it in your workspace language. The prepared text stays in the open conversation view for replay and does not replace the saved reply. Your browser or device processes reply text for playback and microphone audio for dictation. It may use a remote speech service under its own privacy terms. Habibi Intelligence does not receive or store the audio. Dictated text stays in the draft until you send it, then follows the same handling as a typed message.</li>
      <li><strong>Device notifications and offline copies.</strong> If you enable notifications, we store browser delivery details and the device label with your session. The browser’s push service delivers encrypted notifications. Notifications use generic wording by default. You can disable notifications, change preview settings or remove devices in Privacy. If you choose to save an offline conversation, its encrypted text copy stays in this browser and needs your separate passphrase.</li>
      <li><strong>Habibi Land knowledge.</strong> For relevant questions, your selected AI provider receives public references and, where configured, excerpts from an approved read-only Google Drive folder. For visual questions, it can also receive one matching image. We keep a short-lived in-memory index of approved sources. Replies that describe or quote these sources can be kept in saved chats like other replies.</li>
      <li><strong>Public web search.</strong> When the feature is enabled, we send the text of the current search query to Exa to retrieve relevant web pages. This can happen automatically for questions that need up-to-date sources, including in temporary chats. With “Reduce sensitive content” on, we also ask Exa to filter unsafe results. We send the query without your workspace profile, chat history, attachments, saved memory, or Google Drive content. Your selected AI provider can receive excerpts from the results, and links to cited pages stay with saved replies. We store search counts to enforce limits.</li>
      <li><strong>Personal API keys.</strong> If you connect a provider in Settings, your key is stored encrypted on the backend and used to authenticate requests to that provider. Account exports and database backups exclude API keys. Removing a key here disconnects it from the workspace. You can revoke it with the provider.</li>
      <li><strong>Google Calendar (optional).</strong> If you connect it, we read your calendar list and events to show them, answer your questions and find free time. With “Read and edit” we also add, change or delete events, each time only after you approve it on a card. We store your permission from Google encrypted, the connected email address, your calendar choices, change previews, and the event cards shown in your chats. We load events when they’re needed and keep them in memory for a short time. We don’t copy your whole calendar. When a reply needs your calendar, the matching events are sent to the AI provider of that chat, if you allowed that provider. You choose the calendars and providers in Settings. Other people in a shared chat don’t see replies that use your calendar. Account exports and backups leave out the permission itself. Disconnecting ends the permission at Google and deletes the connection, previews and event cards. The text of earlier replies stays until you delete the chat.</li>
      <li><strong>Location (optional).</strong> Location Services are off until you turn them on in Settings → Privacy. We use your location only for questions that need it, and for the weather if you choose that. See <a href="#location">Location Services</a>.</li>
      <li><strong>Security and usage.</strong> We store session activity and pseudonymous request counters. When Google provides the last authentication time or the method used, we record the time or a method summary with your session to protect authenticator setup. Where the AI provider supplies token counts, we store them to report usage. Administrators can see account access information and usage totals through the app. Access to the database and backups is restricted to authorised infrastructure operators.</li>
      <li><strong>Google security alerts.</strong> Habibi Intelligence can receive alerts from Google’s Cross-Account Protection service about Google Accounts linked to this workspace. An alert can say that Google ended your sessions, that you removed this app’s access, that your Google Account was disabled or enabled again, or that Google advises changing your password. It identifies you by your Google account identifier and doesn’t include your password, messages or files. We use alerts only for security, preventing abuse and managing sessions. They can sign you out on every device and pause Google sign-in, and they never delete your chats, files or settings. We record the type of alert, when it was sent and received, and what we did. We don’t share alerts with other members or companies. An administrator can see totals, and whether an account’s Google sign-in is paused or needs a check. Google doesn’t send these alerts for Google Workspace accounts. See <a href="https://support.google.com/accounts/answer/112802">Google’s explanation of Cross-Account Protection</a>.</li>
      <li><strong>Optional two-factor authentication.</strong> If you enable Advanced Account Security, we store your authenticator setup key encrypted and save hashes of your recovery codes. We record verification attempts to limit guessing. Turning off the feature or deleting your account removes your live two-factor settings.</li>
      <li><strong>Support.</strong> If you email us, we use your email address and the information you provide to respond to your request.</li>
      <li><strong>Weather.</strong> When you search for a place, the workspace sends the search term to Open-Meteo. It sends the selected place’s coordinates to retrieve weather and air quality. The location and temperature unit preferences are stored in your browser.</li>
    </ul>

    <h2>Service providers and transfers</h2>
    <p>Cloudflare hosts and protects the workspace, carries traffic to the backend and provides the Gemma 4 integration. It can process network information, diagnostic data and AI requests outside the UK. See <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare’s privacy policy</a> for its handling of data and international transfers. For information about the safeguards that apply to your data, contact us at ${contact}.</p>
    <p>When you select a provider connected with your own key, that provider processes your prompt, recent conversation context, and any saved custom instructions. This also applies to temporary chats. Usage is governed by your provider account, including its billing and data handling terms. The providers are Google for Gemini, OpenAI for ChatGPT, and Anthropic for Claude.</p>

    <h2 id="google-calendar">Google Calendar data</h2>
    <p>The Google Calendar connection appears in your Google Account as <strong>Habibi Intelligence Calendar</strong>. Its use and transfer of information received from Google APIs follows the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements. We use calendar data only for the calendar features you see. We don’t sell it, use it for advertising, or use it to train AI models. Nobody at Habibi Intelligence reads it unless you ask us for help and agree, or the law or a security problem requires it. You can end the permission in Settings or in your <a href="https://myaccount.google.com/connections">Google Account</a>. Google may list the calendar and your sign-in to Habibi Intelligence as one entry there. Removing the whole entry then also signs you out here. Your chats stay, and you can sign in again.</p>

    <h2 id="location">Location Services</h2>
    <p>You choose how your location is found. <strong>Approximate</strong> uses the town Cloudflare estimates from your internet connection. <strong>Precise</strong> uses your device, after your browser has asked you. You can also choose a place yourself. We rely on your consent, and you can withdraw it at any time by turning Location Services off or changing your browser’s permission.</p>
    <ul>
      <li><strong>What we keep.</strong> Your location is used to answer one question at a time. We don’t save it on our server, write it to logs or keep a history. This browser stores your location settings and the place you chose, and remembers a position for up to ten minutes while the page is open. A saved chat keeps the search, the area you named and the reference numbers of the places. <strong>Clear saved location</strong> in Settings removes the chosen place.</li>
      <li><strong>AI providers.</strong> They don’t receive your position. They receive the name of your town if you ask where you are, and the weather if you ask about it.</li>
      <li><strong>Google Maps.</strong> Where it’s available, our server sends Google your search words and the area to search, rounded to about 100 metres, without your name or account. Photos load from Google, and if you open the map, your browser connects to Google and shows your position on it. Google then receives your IP address. Place details and maps come from Google Maps. Their use is covered by the <a href="https://maps.google.com/help/terms_maps/">Google Maps/Google Earth Additional Terms of Service</a> and the <a href="https://policies.google.com/privacy">Google Privacy Policy</a>.</li>
      <li><strong>OpenStreetMap.</strong> If Google Maps isn’t available, the same kind of search goes to <a href="https://osmfoundation.org/wiki/Privacy_Policy">OpenStreetMap’s</a> search service instead.</li>
      <li><strong>Towns, postcodes and weather.</strong> Names of towns go to Open-Meteo and UK postcodes to postcodes.io. To name your town or get the weather, they receive a position rounded to about one kilometre.</li>
      <li><strong>Web search.</strong> If you allow it, the name of your town, and nothing more precise, is added to searches about local events and news.</li>
      <li><strong>Shared chats.</strong> Other people in a shared chat don’t see place cards, the search behind them or your location.</li>
    </ul>
    <p>We count searches per account to stay within free limits and delete those counts after about two months. Directions open in the app you choose only when you press the button. That app then has its own privacy terms.</p>

    <h2>Retention and deletion</h2>
    <p>We keep linked account profiles, preferences and saved conversations while your account is active or suspended. You can delete individual conversations, export your data, or delete your account through Settings. Account deletion removes your profile, invitation, preferences, live conversations and sessions. Request counts without the deleted account link remain for shared quota enforcement. Pending invitations stay on the allowlist until they are removed or used to link an account. Usage records cover the current and previous calendar months. Sign-in sessions expire after seven days. Records of Google security alerts are deleted after 90 days. If you delete your account, any that remain are no longer linked to you.</p>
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

    <h2>Places and maps</h2>
    <p>Place details can be wrong or out of date, so check opening hours and prices with the business. Distances are straight lines. If you use the Google Maps features, you agree to the <a href="https://maps.google.com/help/terms_maps/">Google Maps/Google Earth Additional Terms of Service</a>, and the <a href="https://policies.google.com/privacy">Google Privacy Policy</a> applies. Don’t copy or collect place details in bulk.</p>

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
    <p>Browser storage remembers the current tab’s unsent draft and open conversation, and saves the weather widget’s location, the temperature unit and your Location Services settings on this device. Guest personalization preferences stay in the current tab. Clearing site data removes those browser copies. For signed-in users, appearance, language, accessibility, response tone and selected model are saved to the workspace account.</p>
    <p>The installed app stores a public offline screen and remembers whether it has offered notification setup on this installation. Offline conversation copies are optional and encrypted with a separate passphrase. You can remove them under Settings → Privacy.</p>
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
  const topics = [
    ['access', 'Sign-in and guest access'],
    ['install', 'Install on your phone'],
    ['chats', 'Chats and Gemma 4'],
    ['troubleshooting', 'Fix a problem'],
    ['security', 'Account security'],
    ['data', 'Privacy and your data'],
    ['accessibility', 'Accessibility'],
    ['support', 'Contact and support'],
  ];
  return renderArticle('Help centre', `
    <p class="help-intro">Find your way around Tech Kidz, get unstuck, or learn how to manage your Habibi Intelligence account.</p>
    <nav class="help-topics" aria-label="Help topics">
      ${topics.map(([id, title]) => `<a href="#${id}">${title}</a>`).join('')}
    </nav>
    <section id="access" class="help-section">
      <h2>Sign-in and guest access</h2>
      <ol>
        <li>Ask your workspace administrator to approve the Google Account you want to use.</li>
        <li>Open <a href="/login">Sign in</a> and choose <strong>Sign in with Google</strong>. Select the account your administrator approved.</li>
        <li>If you enabled Advanced Account Security, enter the current code from your authenticator app.</li>
      </ol>
      <p>If your administrator gave you a guest PIN, enter it under <strong>Guest PIN</strong> and choose <strong>Open guest workspace</strong>. Guests can try the message composer. Guest messages clear when you refresh or close the tab. Live AI replies and synced history require an approved Google Account.</p>
    </section>
    <section id="install" class="help-section">
      <h2>Install on your phone</h2>
      <p>On iPhone or iPad, open Safari’s Share menu and choose <strong>Add to Home Screen</strong>. On Android, open Chrome’s menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>. Open the H.I. icon to sign in.</p>
      <p>In the installed app, go to <strong>Settings → Privacy → Device permissions</strong> to manage notifications or save an encrypted offline copy of a personal chat. AI replies still need an internet connection.</p>
    </section>
    <section id="chats" class="help-section">
      <h2>Chats and Gemma 4</h2>
      <ul>
        <li><strong>Start a chat.</strong> Choose <strong>New conversation</strong>, select Gemma 4, and type a prompt. Press Enter to send or Shift + Enter for a new line.</li>
        <li><strong>Manage a reply.</strong> Select the stop icon in the composer while a reply is being written, or use <strong>Regenerate reply</strong> to replace the latest completed answer. If regeneration stops or fails, the previous answer stays saved.</li>
        <li><strong>Attach a file.</strong> Select <strong>Attach</strong> to take a photo on supported phones, choose an image, or add a PDF, Word document, or text file. Each message supports up to two attachments, including one image. Long documents are attached as excerpts. For a scanned PDF, attach an image of the page.</li>
        <li><strong>Create an image.</strong> Choose <strong>Attach → Create image</strong> and describe the result. Clear text-to-image requests can also select the tool automatically. Use Download or Expand under the image. Regenerate makes another version, and Revise prompt lets you describe a new one. When you name a specific product, vehicle, building or place, Habibi Intelligence looks for real photos of it first and links to them under the image. If it finds none, it asks before guessing. FLUX creates images from descriptions and does not edit existing images.</li>
        <li><strong>Create a file.</strong> In a signed-in chat, choose <strong>Attach → Create file</strong> and pick a format, or ask for a file directly. Download Word, PDF, PowerPoint, Excel, text, code and ZIP files from the chat. If you share the chat, anyone who can view it can download its files. Save temporary files before refreshing or leaving that chat.</li>
        <li><strong>Extra Reasoning.</strong> With Gemma 4 selected, open the response mode menu and choose <strong>Extra Reasoning</strong> for a problem that needs more analysis. Replies can take longer. Choose Standard to return to quicker everyday replies.</li>
        <li><strong>Search the web.</strong> In a personal or temporary chat, choose <strong>Attach → Search the web</strong> or type “Search the web for:” followed by a short public query. Questions about recent information can trigger search automatically. Click a numbered citation beside a claim to open its source. Include “without searching” to skip search for a message. Search requires the workspace administrator to enable it.</li>
        <li><strong>Compare products.</strong> Select <strong>Compare</strong> in the response mode menu and list the exact models and variants, separated by commas or “vs.”. Add your country if local prices or availability matter. Compare can look up to five named products individually, using one search from your allowance per product. It groups specifications by category with citations and an emoji legend. It works in personal and temporary chats when web search is enabled.</li>
        <li><strong>Use speech.</strong> Choose <strong>Read aloud</strong> under a reply to listen. To dictate a message, select the microphone beside Send and allow microphone access. Stop dictation, review the text in the composer, then send it. If browser dictation is unavailable, try your device keyboard’s microphone.</li>
        <li><strong>Find or organise a chat.</strong> Search by title or message with <strong>Search conversations</strong>. Open the options menu on a saved chat to rename or delete it. Sign in with the same Google Account on another device to find your saved chats.</li>
        <li><strong>Manage a chat.</strong> Right-click a saved chat in the sidebar or select its three-dot button. Share, summarize, pin, move, archive, rename, or delete it from that menu. Archived chats appear under <strong>Archived chats</strong>. Create folders from <strong>Chat folders</strong> in the sidebar.</li>
        <li><strong>Edit or branch.</strong> Use <strong>Branch from here</strong> on a saved message to create a separate chat through that point. <strong>Edit message</strong> updates a user message in place and removes the messages that followed it. You can mark an assistant reply helpful or unhelpful.</li>
      </ul>
      <p>Chat accepts text, including pasted code or excerpts. AI can make mistakes, so check information you plan to rely on. Open <strong>Settings → Integrations</strong> to connect a Gemini, OpenAI, or Claude API key. Requests use your provider account and may incur charges.</p>
      <p>If Google Calendar is available in your workspace, connect it under <strong>Settings → Integrations → Google Calendar</strong>. Then ask things like “What’s on tomorrow?”, “Am I free on Friday afternoon?” or “Add revision on Monday at 17:00”. The AI prepares a card for every change. Nothing happens in your calendar until you press the button on that card. School lessons are shown as lessons and are never added to Google Calendar.</p>
      <p>To ask about places near you, turn on <strong>Settings → Privacy → Location Services</strong>. Then try “Find an Italian restaurant near me rated 4.5 or higher”, “Which ones are open until 22:00?” or “Directions to the second one”. You can also name a town without turning anything on. If your browser blocks location, choose a place yourself on the same page.</p>
      <p>Choose <strong>Summarize</strong> from the chat’s sidebar menu to generate a recap using that chat’s provider. Use <strong>Settings → Memory</strong> to save and manage facts or preferences for future regular chats. Temporary chats skip saved memory.</p>
      <p>Choose <strong>Share</strong> from the chat’s sidebar menu to invite an approved Google account or create a Viewer link. Editors can post messages and upload photos or documents. Editor AI requests use the conversation owner’s allowance and require the owner’s consent for personal API keys. Your invitations appear under <strong>Shared with me</strong>.</p>
      <p>Ask about Habibi Land or HabibiCraft to use official references and approved Google Docs, Sheets and Slides. An exact reference, such as an aircraft registration, can find a matching record. For visual questions, include the Drive image’s name. Your provider receives matching excerpts or one relevant image, and source links let you check the answer.</p>
      <p>Use <strong>Settings → Custom instructions</strong> to set preferences for language, tone, or formatting. Changes apply to future replies, including regenerated replies and replies in temporary chats.</p>
      <p>Open <strong>Temporary chat</strong> in the sidebar to chat without adding the conversation to your history. Temporary messages clear when you leave that chat or refresh. The selected provider processes requests, and they still count towards your limits.</p>
    </section>
    <section id="troubleshooting" class="help-section">
      <h2>Fix a problem</h2>
      <details><summary>I see “Access unavailable”</summary><p>Return to sign-in and choose the exact Google Account your administrator approved. If you still see the message, ask the administrator to check your invitation or account status.</p></details>
      <details><summary>The Google sign-in prompt didn’t open</summary><p>Use <strong>Restart sign-in</strong> if it appears, then try the button again. Check whether your browser blocked the Google prompt or popup.</p></details>
      <details><summary>My authenticator code was rejected</summary><p>Use the current six-digit code for Habibi Intelligence. If it is about to change, wait for the next one. Check that your phone sets its date and time automatically. A saved recovery code can be used once.</p></details>
      <details><summary>Gemma 4 stopped or won’t reply</summary><p>Check the message beside the composer. If you reached a limit, open <strong>Settings → Usage</strong> to see your totals. If the provider is paused or temporarily unavailable, try again later. If a reply reached its length limit, use the option to continue or ask for a shorter answer.</p></details>
      <details><summary>My conversation is missing</summary><p>Check whether you signed in with the same Google Account and try searching by a phrase you remember. Guest messages are temporary. If saved chats are temporarily unavailable, choose <strong>Retry</strong> when it appears.</p></details>
    </section>
    <section id="security" class="help-section">
      <h2>Account security</h2>
      <p>In <strong>Settings → Security</strong>, choose <strong>Set up authenticator</strong>. Scan the QR code with your authenticator app, save the recovery codes somewhere private, and enter the six-digit code to finish. If setup asks for a more recent Google sign-in, start again in a fresh private browser window.</p>
      <p>If you lose access to your authenticator, use a recovery code from the verification screen. In <strong>Settings → Account</strong>, review your active sessions and revoke any you no longer use. Sign out from the account menu on shared devices.</p>
    </section>
    <section id="cross-account-protection" class="help-section">
      <h2>Cross-Account Protection</h2>
      <p>When this is on, Google can tell Habibi Intelligence about a serious security problem with your Google Account. You may be signed out on every device and asked to sign in with Google again. If Google has disabled your account, sign-in here is paused until Google enables it. Your chats, files and settings stay as they are.</p>
      <p>Check whether it’s active for your account in <strong>Settings → Security</strong>. Google doesn’t offer it for Google Workspace accounts. If you’ve recovered your Google Account and still can’t sign in, contact your workspace administrator.</p>
    </section>
    <section id="data" class="help-section">
      <h2>Privacy and your data</h2>
      <p>Saved conversations belong to your workspace account. The selected provider processes your prompt and recent conversation context. <strong>Settings → Privacy</strong> includes account data export and deletion. See the <a href="/privacy">Privacy Policy</a> for storage and retention details and the <a href="/legal/cookies">Cookie Policy</a> for sign-in cookies and browser storage.</p>
    </section>
    <section id="accessibility" class="help-section">
      <h2>Accessibility</h2>
      <p>Habibi Intelligence works with a keyboard and with screen readers, and it follows your device’s reduced motion and contrast settings. In <strong>Settings → Accessibility</strong> you can also change these for the workspace itself.</p>
      <p>If something is difficult to use, tell us what you were doing and which device you were on at ${contact}.</p>
    </section>
    <section id="support" class="help-section">
      <h2>Contact and support</h2>
      <p>For access or workspace problems, contact your Tech Kidz administrator. Include the error message, the time it happened, and the device and browser you used. Keep PINs, authenticator codes, and private conversation contents out of your report.</p>
      <p>For questions about personal data, email ${contact}.</p>
      <p><a href="/workspace">Open workspace</a> · <a href="#help-title">Back to top</a></p>
    </section>`, undefined, true);
}

function renderArticle(title: string, content: string, id?: LegalLink['id'], help = false) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <link rel="icon" type="image/x-icon" href="/favicon.ico?v=hi-purple">
    <link rel="icon" type="image/png" sizes="256x256" href="/habibi-intelligence-logo.png?v=hi-purple">
    <link rel="apple-touch-icon" href="/habibi-intelligence-logo.png?v=hi-purple">
    ${help ? '<script defer src="/pwa/register.js"></script>' : ''}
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
      .brand { display: inline-flex; align-items: center; gap: 10px; color: var(--text); font-weight: 650; text-decoration: none; }
      .brand img { border-radius: 8px; }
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
      ${help ? `
      .help-intro { margin: 14px 0 20px; }
      .help-topics { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr)); gap: 8px; }
      .help-topics a { display: flex; align-items: center; min-height: 44px; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--code); font-weight: 600; font-size: 14px; }
      .help-section { margin-top: 26px; padding-top: 10px; border-top: 1px solid var(--line); scroll-margin-block-start: 14px; }
      .help-section h2 { margin-top: 8px; }
      .help-section ol { padding-inline-start: 22px; }
      .help-section details { border-bottom: 1px solid var(--line); }
      .help-section details p { padding: 0 8px 12px 20px; }
      .help-section summary { padding: 10px 4px; min-height: 44px; cursor: pointer; font-size: 15px; font-weight: 600; }
      .help-section summary::marker { color: var(--accent); }
      .help-section summary:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
      ` : ''}
    </style>
  </head>
  <body${help ? ' data-mobile-v2-page="help"' : ''}>
    <div class="frame">
      <header>
        ${help ? '<a data-mobile-v2-only href="/launch" hidden>Back to workspace</a>' : ''}
        <a class="brand" href="/"><img src="/habibi-intelligence-logo.png" width="30" height="30" alt="">Habibi Intelligence</a>
        ${renderLegalLinks(id)}
      </header>
      <main>
        <h1${help ? ' id="help-title"' : ''}>${title}</h1>
        ${content}
      </main>
    </div>
  </body>
</html>`;
}
