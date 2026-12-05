# Stage 3 release and operations

## Private release scope

Gemma 4 on Cloudflare Workers Free remains the only enabled AI model. The application does not add a paid provider, payment method or fallback. The admin dashboard can pause Gemma, run a short metered connection check and select the default model when the configured adapter has multiple supported choices. Cloudflare's account-wide Workers AI allowance and the workspace's own request quotas are separate.

- [Cloudflare Workers AI pricing and free plan limits](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- [Gemini API tier pricing and data-use differences](https://ai.google.dev/gemini-api/docs/pricing)
- [OpenAI API and ChatGPT billing](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform)

## Release checks

- Run `npm ci`, `npm test`, `npm run build` and `wrangler deploy --dry-run` against the release. The Pi uses its existing Node 24 runtime and `npm ci --omit=dev` for the new release directory.
- Restore a verified Pi backup to a separate SQLite file, open it with the new backend, check schema version 7 and compare account, chat and usage row counts with the snapshot. Schema 7 adds a nullable default model. Existing providers keep their configured first model if no selection is stored.
- Retain the current Worker version and Pi code, manifests, dependencies and pre-migration database for rollback. Install the staged release on the Pi, check the service and Tunnel, then publish the matching Worker. Retain the Worker runtime bindings, existing service configuration and free-plan settings.
- Check the public homepage, login, help and legal pages over HTTPS. An unsigned inference request should be rejected and bear no inference cost. Confirm the Google sign-in challenge reaches the Pi. Run the gated smoke checks below before marking production acceptance complete.

## Live acceptance

On 5 December 2026, the Pi and Worker rollout passed the public route, protected entry point and Google challenge checks. The signed live Gemma relay returned a complete response, and the owner confirmed the dashboard connection check on an iPhone. A post-release encrypted off-device backup was decrypted and restored as schema 7. Test fixtures covered permissions, account isolation, pause and resume, both model choices, connectivity failures and quota limits. The production dependency audit found no known advisories after updating the maths renderer dependency tree.

1. On a desktop browser and an iPhone, sign in to the production site with an approved Google account. Verify that an unapproved account is denied and that the guest PIN opens a temporary workspace with no AI access.
2. Send a test message to Gemma, refresh and reopen it via Search. Try Regenerate and Stop. Confirm the previous answer is retained when stopped. Confirm a second approved member can see only their own chats.
3. As an administrator, open **Settings → Admin** and run **Check connection**. Check its outcome and the requests in **Settings → Usage**. Pause Gemma briefly and confirm the application no longer offers replies. Resume it after the check. Keep the provider settings and the five-person invite list unchanged otherwise.
4. Check the privacy export, session revocation and access suspension with fixture accounts. Review the production results and open issues before sharing access with the approved members.

## Monitoring and recovery

- In Cloudflare, use Worker Observability for Worker errors and the Workers AI dashboard for account-wide inference usage. The workspace’s Usage and Admin sections show internal request totals and provider outcomes. A successful connection check executes inference and consumes quota.
- On the Pi, check `systemctl is-active habibi-intelligence habibi-intelligence-tunnel habibi-intelligence-backup.timer`. Use `journalctl -u habibi-intelligence -u habibi-intelligence-tunnel --since today` for readiness or connection errors. Inspect backup results with `journalctl -u habibi-intelligence-backup --since today`. Keep account identifiers, session credentials and prompts out of incident reports.
- The public help page remains available if the Pi is unreachable. The authenticated workspace returns a 503 page with a retry link. The backend API stays private throughout an outage.
- Backups are verified before publication and the off-device copy is encrypted. Test recovery into a new file first. Rolling back across a database migration requires the matching pre-migration database and backend. Preserve the current database before rollback and reconcile new writes, account changes and deletions before reopening the workspace.

## Owner confirmations before sign-off

- Verify the public policies with the actual operator identity, monitored contact, retention and deletion process, and vendor transfer information. Submit Google brand verification when those details are confirmed and the public pages are ready.
- Have the approved members complete first sign-in and confirm iPhone and desktop behaviour. Report which live checks passed. Leave the provider statuses and outstanding launch checks visible in the project status document.
