# Gemma 4 on Cloudflare Workers AI

> The provider configuration below also applies to the Google account release. Use the [Google account setup and rollout instructions](GOOGLE_ACCOUNTS.md) for sign-in, the database migration and the current cutover sequence.

Gemma 4 is a Google model. Cloudflare Workers AI runs the `@cf/google/gemma-4-26b-a4b-it` model. The public Worker verifies the Discord session and proxies the stream from the Raspberry Pi. The Pi stores messages and preferences, applies workspace quotas, and sends a signed inference request back to the public Worker. The Worker verifies the signature and runs the fixed Gemma model through its Workers AI binding. The signature covers the timestamp and request body, and it expires after 45 seconds. This uses the existing Pi-to-Worker trust and requires no separate API token. Gemini and ChatGPT conversation data retain their own provider labels.

## Free-plan controls

- Verify that the **Cloudflare account** that owns the Worker is on **Workers Free** before activating Gemma. A Free DNS zone by itself says nothing about the Workers subscription.
- The provider is disabled by default. The server requires both `HI_GEMMA_ENABLED=true` and the operator’s `HI_WORKERS_FREE_VERIFIED=true` assertion at startup. The assertion records an operational check. It does not query Cloudflare billing on its own.
- The backend reserves usage before each request and caps Gemma to 100 workspace requests per UTC day, in addition to the existing per-user and monthly limits. It sends up to 16 recent messages within a 12,000-character context budget and requests up to 2,048 generated tokens. Replies that reach the output limit are labelled and can be continued.
- The workspace request count is separate from Cloudflare’s account-wide 10,000-neuron allowance. Cloudflare is the hard billing stop on Workers Free. A model can be rate limited sooner. Gemma has no alternate paid path in the app. [Pricing and daily reset](https://developers.cloudflare.com/workers-ai/platform/pricing/) · [Gemma 4 model](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/)

## Local testing

```sh
npm run test:stage2
npm run build
HI_FIXTURE_GEMMA=1 node tests/local-workspace.mjs
```

Open `http://127.0.0.1:4197/__fixture?user=member`. Send a message to Gemma 4, watch its fixture reply appear, and refresh. Both messages should remain. Replaying a completed reply request returns the saved reply. A request from another account cannot generate from the conversation. Stopping a reply keeps the user message available for retry. The test fixture uses no real model credentials or external inference.

## Production activation after approval

1. Verify the Workers plan in the account’s billing settings. The Worker’s `AI` binding is declared in Wrangler. [Cloudflare AI bindings](https://developers.cloudflare.com/workers-ai/configuration/bindings/)
2. Take and verify a fresh backup using the existing Pi backup service. Install the updated backend files, including `schema-v2.sql` and the shared workspace contract. The database migrations preserve existing conversations, messages and limits. Schema v3 adds reply completion status. A backend rollback to an older schema requires restoring a compatible snapshot from before the migration. Keep the old data file and the successful migration backup when testing rollback.
3. Set the two activation flags in the Pi’s existing root-only `/etc/habibi-intelligence/backend.env` only on the verified Free plan. The existing `HI_BACKEND_KEY` signs requests to the Worker and stays on the Pi and in Worker runtime secrets.
4. Restart the Pi service and deploy the matching Worker and browser build. Sign in with a real Discord account, send a test prompt, and confirm a real Gemma response streams and reloads. Verify usage in the workspace and the Workers AI dashboard. Confirm Gemini and ChatGPT remain planned, and the passcode preview cannot generate a response.
5. To disable generation, unset `HI_GEMMA_ENABLED` and restart the backend. Existing Gemma chats remain readable.

On 4 December 2026, the account’s Billing → Subscriptions page showed Workers Free. The same day, a signed test reached Gemma 4 in production, an unsigned request was rejected, and a live Discord session saved a real reply in Safari. The reply survived refresh and Settings → Usage recorded its tokens. The daily allowance was not exhausted during the smoke test.
