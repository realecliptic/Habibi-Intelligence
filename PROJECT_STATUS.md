# Habibi Intelligence project status

Last updated 4 December 2026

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
| Discord identity, login and logout | Completed | Production Discord sign-in and role denial were confirmed before Stage 2. This checkout reuses the Intelligence session and checks expiry and logout in local integration tests. |
| Signed-in Discord profile | Completed | The Discord profile was verified in the live workspace with a real Discord session. |
| Habibi Account identity reuse | Completed | Both apps use the verified Discord ID. Each retains its own session, role checks and data. |
| Private conversations and preferences | Completed | Implemented and locally verified. Discord accounts can create, save, reopen, rename and delete conversations. Provider, theme and response tone persist. The PIN remains a browser-only preview. |
| Database and backups | Completed | SQLite schema, scheduled backup, retention and restore tooling are implemented. The Pi backup timer and encrypted Mac pull are installed. The first off-device snapshot was decrypted and restored successfully. |
| Provider abstraction and usage | Completed | A server-only adapter contract, reservation and error accounting, request limits and quotas were verified locally. All live providers remain unavailable. |
| Administrator permissions and data deletion | Completed | Discord-ID-based administration can configure provider limits. Ownership applies to administrators too. Member data deletion and admin denial passed local integration tests. |
| Request and session security | Completed | Same-origin writes, HTTPS origin forwarding, Access service credentials, private responses, size caps, rate limits, server-only keys and limited logging are implemented and tested locally where applicable. |
| Raspberry Pi, Cloudflare Access and Tunnel | Completed | `ssh pi` reaches the ARM64 host. The backend passed a loopback smoke test with a temporary Node 24 runtime, including saved messages, account isolation, and backup restoration. The permanent Pi service and managed Tunnel are healthy. Cloudflare Access blocks unauthenticated origin requests. A protected origin test verified message saving, retrieval and account isolation. The Worker runtime bindings are configured. |
| End-to-end production acceptance | Completed | The protected production backend is verified. The public Worker is live. Saving and reopening after refresh passed with one real Discord account in Safari. Two-account isolation passed through the production Tunnel with fixture identities. The user confirmed the second real Discord account check. The designated production administrator was verified in the live Usage settings. |

Stage 2 acceptance is met in the local Worker and backend fixture for conversation persistence, user permissions, quotas and errors. Production Cloudflare connectivity and one real signed-in conversation flow are verified. The designated administrator is active in production. The user confirmed that the second real Discord account could save its own conversation and could not see the first account’s history. See [Stage 2 setup and acceptance checks](STAGE2_SETUP.md).

## Stage 3 — Provider integrations, administration and launch

| Feature | Status | Notes |
|---|---|---|
| Gemma 4 on Cloudflare Workers AI | In Progress | Implemented and verified with local streaming fixtures. The Cloudflare account was verified on Workers Free. The deployment uses a Workers AI binding and an authenticated inference relay. |
| Gemini API | Deferred | Gemma 4 is the first integration to meet the free usage requirement. Gemini remains a separate planned model. |
| OpenAI / ChatGPT integration | Planned | Follows the first provider integration. |
| UX, administration, Claude and launch review | Planned | See the original Stage 3 milestones. |

See [Gemma 4 setup and testing](GEMMA_SETUP.md).

## Future features

**Deferred.** Image and document uploads, voice, web search, custom instructions, conversation sharing and summaries, multiple-model collaboration, Habibi Land knowledge, advanced analytics and additional providers.
