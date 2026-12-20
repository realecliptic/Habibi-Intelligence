# Habibi Intelligence project status

Last updated 20 December 2026

## Stage 1 — Website design

| Requirement | Status | Notes |
|---|---|---|
| Visual identity, layout and themes | Completed | Independent React and Vite workspace, purple branding, light, dark and system modes, and responsive sidebar |
| Model selector | Completed | Official Gemini, ChatGPT and Claude logos in the selector and Settings. iPhone checks confirmed by the user. Gemini and ChatGPT remain Planned. Claude remains Coming Soon and unavailable |
| Composer and conversations | Completed | Local drafting, Markdown and code formatting, copy controls, timestamps, and loading and error states |
| Settings and public policies | Completed | Appearance, account and usage placeholders, provider availability, and links to privacy, terms and cookie policies |
| Navigation and responsive verification | Completed | Checked at 1440, 820 and 390 pixels. The mobile drawer moves focus on opening, closes on Escape and restores focus |
| Production passcode gate | Completed | Verified on the custom HTTPS domain in the earlier preview release |

The current development checkout meets the Stage 1 visual criteria. Unsent composer text in the signed-in workspace survives a refresh in the same browser tab. The sidebar shows the account’s saved chats. Guest messages stay in the open tab.

## Stage 2 — Functionality and foundation

| Feature | Status | Notes |
|---|---|---|
| Discord identity, login and logout | Completed | Production Discord sign-in and role denial were confirmed before Stage 2. This checkout reuses the Intelligence session and checks expiry and logout in local integration tests. |
| Signed-in Discord profile | Completed | The Discord profile was verified in the live workspace with a real Discord session. |
| Habibi Account identity reuse | Completed | Both apps use the verified Discord ID. Each retains its own session, role checks and data. |
| Private conversations and preferences | Completed | Implemented and locally verified. Discord accounts can create, save, reopen, rename and delete conversations. Provider, theme and response tone persist. The PIN remains a browser-only preview. |
| Database and backups | Completed | SQLite schema, scheduled backup, retention and restore tooling are implemented. The Pi backup timer and encrypted Mac pull are installed. The first off-device snapshot was decrypted and restored successfully. |
| Provider abstraction and usage | Completed | A server-only adapter contract, reservation and error accounting, request limits and quotas were verified locally. Gemma 4 is now the first live provider. |
| Administrator permissions and data deletion | Completed | Discord-ID-based administration can configure provider limits. Ownership applies to administrators too. Member data deletion and admin denial passed local integration tests. |
| Request and session security | Completed | Same-origin writes, HTTPS origin forwarding, Access service credentials, private responses, size caps, rate limits, server-only keys and limited logging are implemented and tested locally where applicable. |
| Raspberry Pi, Cloudflare Access and Tunnel | Completed | `ssh pi` reaches the ARM64 host. The backend passed a loopback smoke test with a temporary Node 24 runtime, including saved messages, account isolation, and backup restoration. The permanent Pi service and managed Tunnel are healthy. Cloudflare Access blocks unauthenticated origin requests. A protected origin test verified message saving, retrieval and account isolation. The Worker runtime bindings are configured. |
| End-to-end production acceptance | Completed | The protected production backend is verified. The public Worker is live. Saving and reopening after refresh passed with one real Discord account in Safari. Two-account isolation passed through the production Tunnel with fixture identities. The user confirmed the second real Discord account check. The designated production administrator was verified in the live Usage settings. |

Stage 2 acceptance is met in the local Worker and backend fixture for conversation persistence, user permissions, quotas and errors. Production Cloudflare connectivity and one real signed-in conversation flow are verified. The designated administrator is active in production. The user confirmed that the second real Discord account could save its own conversation and could not see the first account’s history. See [Stage 2 setup and acceptance checks](STAGE2_SETUP.md).

## Stage 3 — Provider integrations, administration and launch

| Feature | Status | Notes |
|---|---|---|
| Gemma 4 on Cloudflare Workers AI | Completed | Deployed on Workers Free. Verified a real response in Safari, persistence after refresh, and recorded token usage. The production Worker uses an AI binding and a signed relay. |
| Gemini API | Deferred | The Gemini free tier has separate credentials and data-use terms. Gemma 4 remains the only enabled launch provider. |
| OpenAI / ChatGPT integration | Deferred | No free API entitlement is configured for this workspace. OpenAI API billing is separate from ChatGPT. |
| Chat and Settings polish | Completed | The owner confirmed scrolling, Stop, syntax colours, history after signing out and back in, private chats and refresh. The single-line provider label is live. |
| Conversation search | Completed | Shipped on the Pi and Worker. Integration tests cover owner-scoped title and message matches. Production member acceptance is tracked separately. |
| Regenerate reply | Completed | Shipped on the Pi and Worker. The owner verified locally that a replacement uses existing quota and preserves the previous answer on failure or Stop. Production member acceptance is tracked separately. |
| Administration dashboard | Completed | Shipped on the Pi and Worker. It includes status, account totals, usage and provider pause and resume. The owner opened it on the live site. |
| Provider connectivity | Completed | The owner confirmed Connected on iPhone in production. The check uses a fixed prompt and existing quota without using or creating a chat. |
| Provider model management | Completed | Selection governs generation, regeneration, checks and usage. Integration and browser tests cover two fixture models. Gemma 4 is the sole configured production model. |
| Claude | Deferred | Displayed as Coming Soon. Private launch has no Claude credentials or active integration. |
| Help and outage pages | Completed | Public help is live. The Worker serves a 503 page with a retry link when the Pi is unreachable. |
| Expanded Help centre | In Progress | Public help covers sign-in, guest access, chats, troubleshooting, account security, privacy, and support. Linked from sign-in and the workspace. Rollout pending. |
| Advanced admin analytics | In Progress | The dashboard charts aggregated daily outcomes, model activity, reportable tokens and shared limits. Date and provider filters and a daily CSV are available to administrators. Rollout pending. |
| Personalization and appearance | In Progress | New workspaces default to dark. Settings includes curated accents, English and Polish for the main workspace controls, accessibility options, and What’s new. Account settings sync across devices. Rollout pending. |
| Conversation tools | In Progress | Pinned and archived chats, styled folders, temporary chats, editing and branching, and reply feedback. SQLite schema v10 rollout and production acceptance are pending. |
| Sidebar chat actions and interface motion | In Progress | Saved chats use a sidebar context menu for Share, Summarize, Pin, Add to Folder, Archive, Rename and Delete. Desktop Chromium verified right-click, keyboard handling and actions on unopened chats. Phone-sized WebKit verified touch access and reduced motion. Workspace and public pages use short transitions that respect accessibility preferences. Production rollout is pending. |
| Custom instructions | In Progress | Account preferences guide new and regenerated Gemma replies, including temporary chats. Production rollout is pending. |
| Playful tone | In Progress | The response tone menu offers frequent jokes, mango callbacks and a scripted “Who is Johns?” easter egg. It works alongside custom instructions. |
| Habibi Land knowledge | In Progress | Public references and optional Viewer-only Google Drive excerpts can inform relevant signed-in replies. The Habibi Land root requires Viewer access with three limited-access exclusions. Pi credentials and live verification are pending. |
| Expanded Drive file support | In Progress | Native Docs tabs, Sheets tabs and Slides notes plus matching JPEG, PNG and WebP image context. Fixture tests cover format handling and provider input. The Workspace APIs and production rollout still need live verification. |
| Personal provider API keys | In Progress | Gemini, OpenAI and Claude use account-specific encrypted keys and official streaming endpoints. API keys are excluded from exports and backups. Schema v11 and live provider verification are pending. |
| Weather widget | In Progress | Open-Meteo supplies current conditions, forecasts, UV and CAMS air quality. Settings can change the default Grantham location and choose Celsius or Fahrenheit on the current device. Production rollout is pending. |
| Next Lesson widget | In Progress | The signed-in toolbar shows the next room and opens the timetable details. The supplied four timetables are imported privately for the confirmed term. Future term rotation and production rollout are pending. |
| Conversation summaries and memory | In Progress | Saved chats can generate and store a provider-metered recap. Opt-in account memory uses user-managed notes in regular chats. Schema v12 and rollout are pending. |
| Conversation sharing | In Progress | Implemented and tested locally with Owner, Editor and Viewer access, revocable links, live updates, text attachments, and owner-metered editor replies. Schema v13 and production verification are pending. |
| Saved reply recovery and latency | In Progress | Standard and Playful Gemma chats run with reasoning disabled. Relevant Drive lookups get a 4.5-second wait and continue warming in the background. Saved chats recover replies after stream loss without another inference request. Production timing verification is pending. |
| Generation feedback and image recovery | Completed | Waiting text rotates through several phrases. The app preloads Markdown during generation and batches later stream updates. Saved image replies can be recovered without submitting another render after a connection interruption. FLUX retains four steps and both safety checks. The relay distinguishes an incomplete check from an explicit rejection and logs only stages, durations, and error codes. Build and all 61 tests passed. Chromium and mobile WebKit verified progress rotation and recovery after a dropped image response. The deployed Gemma and FLUX smoke tests passed. |
| Installed app, offline copies and Web Push | In Progress | Added install assets, mobile standalone sizing, an encrypted offline vault, device permissions, and a Pi-side notification queue with encrypted VAPID delivery. Schema 18 adds notification preferences, device subscriptions, delivery records, and service announcements. Local checks cover saved generation recovery, session isolation, and notification deduplication. The Worker and Pi are deployed, the post-migration backup completed, and the live browser check passed for offline launch and reconnection. VAPID is configured. Physical device installation and delivery tests are pending. See [PWA setup](PWA_SETUP.md). |
| Mobile UI V2 | In Progress | The installed mobile presentation and offline shell passed local Chromium and WebKit checks. Desktop and mobile-browser screenshots matched the previous build on the pages tested. The Worker is live. Public screenshot comparisons and installed-mode offline recovery passed in live browser emulation. Physical device acceptance is pending. See [Mobile UI V2](MOBILE_UI_V2.md). |
| UI polish pass | In Progress | The composer separates Attach (photos, images, files) from Tools (image, web search, file). Chat column and composer share one width. Phone replies use the full width with icon-only actions. Dates follow UK or Polish format. Guest chats explain that guests get no AI replies, and the Guest label is consistent. Settings icons are distinct and the Admin image card matches the rest of Settings. The homepage lists current features, Help has an install section and logo, and the workspace CSP allows KaTeX's inlined font. Build passed and local Chromium and phone WebKit-sized checks passed. Not yet deployed. |
| Gemma Extra Reasoning | Completed | Personal and temporary Gemma 4 chats can opt in using the response mode picker. The selected mode is saved to the account. Standard remains the default. The production Worker streamed a correct answer with reasoning enabled in the release smoke test. |
| FLUX.1 Schnell image generation | Completed | The production Pi migrated to schema 14 after a rehearsal and rollback backup. An end-to-end backend smoke test generated a real 1024 × 1024 JPEG through the live Worker and recorded estimated neuron usage. Personal image generation is enabled and Guest image generation is off by default. Chromium and phone-sized WebKit passed generation, download, enlargement, regeneration, history and theme checks with the local provider fixture. All 35 automated tests passed. See [FLUX setup](FLUX_SETUP.md). |
| Downloadable file generation | Completed | Supports 16 formats in personal, temporary and shared chats. The Pi renders native files and stores saved downloads with the chat. Exports include recipes for rebuilding them. All 59 automated tests passed, and Chromium and phone-sized WebKit passed download and persistence checks. The Pi migrated to schema 16 with a verified rollback snapshot. A production Gemma request created a Word document, downloaded it through the live Worker using a public share link, and confirmed the revoked link returned HTTP 404. |
| FLUX.2 Klein 4B upgrade | Completed | The live Worker generated a 1024 × 1024 JPEG through both moderation checks. The Pi verified image persistence, model attribution and neuron accounting using an isolated database. The production schema 19 migration preserved existing image bytes, usage and account records. The post-migration backup completed. All 67 automated tests passed. |
| Exa web search and citations | Completed | Personal and temporary chats use Exa Auto for explicit public-web queries and automatic search for time-sensitive questions. The Pi limits Exa attempts to 5 per account per UTC day, 20 per workspace per UTC day, and 300 per workspace per UTC month. The Worker uses the `EXA_API_KEY` runtime secret through a signed relay. The Pi migrated to schema 15 with a verified rollback backup. Production returned four real sources for an automatically detected query and produced a validated inline citation in a Gemma reply. All 39 automated tests passed, and saved citations persisted in fixture checks in Chromium and phone-sized WebKit. |
| Compare response mode | Completed | Personal and temporary chats can use Exa Auto to compare public products. Reuses the web search allowance and citation handling, with a responsive category table and emoji legend. All 60 automated tests passed. Chromium and phone-sized WebKit verified mode persistence, a three-product fixture, citation display, and search opt-out. Deployed the Worker and Pi backend with no schema migration. A production smoke test compared the iPhone 16 Pro Max and Huawei Pura X Max using live Exa and Gemma, and verified a table with inline citations and an emoji legend. |
| Full specification comparisons | Completed | Compare researches up to five individually named products in parallel, reserves one search per product within existing limits, and gives the model longer excerpts and more room to write grouped spec tables. The regression covers exact variants, parallel result coverage, insufficient quota, and a failed product lookup. All 60 tests passed. The deployed four-phone check used two live Exa sources per phone and returned grouped tables with inline citations. Compare has a longer generation window for detailed replies. The Pi remains on schema 16. |
| Admin web search limits | Completed | Admins can set per-account daily and workspace daily and monthly search limits, view workspace usage, or pause searches with a zero limit. Web Search and Compare share these limits. Build and all 61 automated tests passed. Desktop Chromium and mobile WebKit verified that administrators can save limits, pause and resume searches, and see updated usage. The live Pi migrated to schema 17 with existing usage and defaults preserved. A post-migration backup succeeded and the production Worker rejected signed-out updates. |
| Camera, image and document uploads | In Progress | Signed-in chats accept photos, images, PDF, DOCX and text excerpts. Local browser tests cover file selection and previews, and backend tests cover isolation and provider input. A physical camera test and production rollout are pending. |
| Read aloud and voice dictation | In Progress | Read Aloud uses the English or Polish workspace setting. The live Gemma relay verified translation in both directions, and Chromium and mobile WebKit checked the prepared text, matching voice selection, and cached replay with simulated speech output. Dictation still uses browser speech recognition. Physical iPhone playback is pending. |
| Private production rollout | Completed | Worker and Pi updates deployed. The Pi database was rehearsed and upgraded to schema 7. An encrypted off-device backup was decrypted and restored successfully. |
| Member acceptance and brand review | In Progress | The administrator’s live iPhone check passed. First sign-in for the other four approved members, privacy policy publication and brand review are still open. See the [Stage 3 release checklist](STAGE3_RELEASE.md). |

See [Gemma 4 setup and testing](GEMMA_SETUP.md).

## Google authentication and accounts

The Google account release is serving production traffic. Cloudflare Worker version `0a15ff81-125e-4889-bbde-8540fe372af5` is active at 100%. The Pi migrated a copy of the production database to schema v4 and retained a verified schema v3 rollback snapshot.

| Feature | Status | Notes |
|---|---|---|
| Google Identity Services and token validation | Completed | Official popup button, FedCM option, backend verification, nonce and replay checks. Fixture certificate coverage passed and the real administrator signed in on the live origin. |
| Invite-only membership and sessions | Completed | One approved administrator and four approved members in production. Server-managed roles, code-free Google sign-in for Gmail and verified Google-hosted mailboxes, revocation and suspension. |
| Account settings, export and deletion | Completed | Profile menu, account switching, session controls and data management, with local integration coverage. |
| Optional authenticator 2FA | Completed | Advanced Account Security starts off. When enabled, a separate code check follows Google sign-in and is required for private access. Setup includes one-time recovery codes. The owner confirmed rollout testing passed. |
| Google session age and authentication strength | In Progress | The login requests Google's signed claims. Settings shows the available signals, and authenticator enrollment checks freshness on the Pi. Production rollout and a real Google sign-in check are pending. |
| Account-specific chats, settings and usage | Completed | Private, synced storage, explicit legacy import and model-level usage. Existing Gemma adapter and shared quotas retained. |
| Public homepage and legal pages | Completed | Public accessibility and route aliases verified locally. Controller and data-transfer details require owner confirmation. |
| Real Google consent and browser verification | In Progress | The owner signed in on the live origin and confirmed the Administrator role. The Pi confirmed a valid administrator session. The updated Google button opens Google’s account sign-in. First sign-in by the four newly approved members is pending. |
| Production rollout | Completed | The revised login is live. The original guest PIN opens the isolated guest workspace and survives a refresh in WebKit. |
| Google brand review | Planned | Confirm controller and transfer details, then submit for review. |

See the [Google account implementation and rollout report](GOOGLE_ACCOUNTS.md). The preceding Stage 2 notes describe the earlier Discord and passcode release.

## Future features

**Deferred.** Live voice conversations, multiple-model collaboration and additional providers.
