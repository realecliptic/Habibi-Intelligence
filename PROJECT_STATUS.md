# Habibi Intelligence project status

Last updated 3 December 2026

## Stage 1 — Website design

| Requirement | Status | Notes |
|---|---|---|
| Visual identity, layout and themes | Completed | Independent React and Vite workspace, purple branding, light, dark and system modes, and responsive sidebar |
| Model selector | Completed | Official Gemini, ChatGPT and Claude logos in the selector and Settings. iPhone checks confirmed by the user. Gemini and ChatGPT remain Planned. Claude remains Coming Soon and unavailable |
| Composer and conversation previews | Completed | Local drafting, Markdown and code examples, copy controls, timestamps, and labelled loading and failed-response previews |
| Settings and public policies | Completed | Appearance, account and usage placeholders, provider availability, and links to privacy, terms and cookie policies |
| Navigation and responsive verification | Completed | Checked at 1440, 820 and 390 pixels. The mobile drawer moves focus on opening, closes on Escape and restores focus |
| Production passcode gate | Completed | Previously verified on the custom HTTPS domain. The deployed preview continues to use the passcode |

The current development checkout meets the Stage 1 visual criteria. Unsent composer text survives a refresh in the same browser tab. Sample conversations and response states are demonstrations. They make no provider requests and store no chat history across refreshes. Open **Preview response: loading** or **Preview response: error** in the sidebar to inspect the two states.

## Stage 2 — Functionality and foundation

| Feature | Status | Notes |
|---|---|---|
| Discord sign-in and logout | Completed | Role-gated OAuth and Intelligence-only sessions are live. Sign-in and role denial were verified on the main domain. Logout passed local checks |
| Discord configuration and real account verification | Completed | Production OAuth succeeded with **Habibi Intelligence Access**. A fresh sign-in after removing the role was denied |
| Signed-in Discord profile | In Progress | The sidebar shows the signed-in user’s avatar, display name and username in the local build. Real account verification is pending |
| Existing Habibi Account integration | Planned | Parent site uses Discord OAuth and host-only cookies. Investigate linking the verified Discord identity without sharing parent cookies, credentials or account records |
| Raspberry Pi backend and Cloudflare Tunnel | Planned | Keep the public frontend and sign-in at the Worker. Define how the backend will verify requests from the Worker before connecting the Pi |
| Database, conversation persistence and backups | Planned | Define an ownership model and verify a backup and restore before using real conversation data |
| Provider abstraction, quotas and usage | Planned | Establish contracts and limits before enabling live providers |
| Administrator permissions and data deletion | Planned | Separate administrator access from conversation ownership |

The shared PIN still unlocks the preview. It supplies no user identity. Discord sign-in uses an Intelligence-specific OAuth application and verifies the configured Discord guild, role ID and exact role name. It issues a signed, host-only session containing the Discord user ID. The site stores no Discord OAuth tokens. The role is checked at every Discord sign-in. An issued session lasts up to one hour.

The next Stage 2 milestone is for a verified Discord user to create a private conversation and retrieve it after refreshing. See [Cloudflare deployment and Discord setup](CLOUDFLARE_DEPLOY.md) for the sign-in configuration and checks.

## Stage 3 — Provider integrations, administration and launch

**Planned.** Gemini first, then OpenAI, followed by the UX and administration work, Claude preparation, and launch review.

## Future features

**Deferred.** Image and document uploads, voice, web search, custom instructions, conversation sharing and summaries, multiple-model collaboration, Habibi Land knowledge, advanced analytics and additional providers.
