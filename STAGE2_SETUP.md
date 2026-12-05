# Stage 2 setup and acceptance checks

> These instructions describe the earlier access gate. For the Google account release, use the [Google account setup and rollout instructions](GOOGLE_ACCOUNTS.md).

## Architecture

Browser → existing Cloudflare Worker → Cloudflare Access and Tunnel → Raspberry Pi backend → SQLite.

- The Worker serves the React app on the existing HTTPS domain, handles Discord OAuth and the passcode preview, and verifies the Intelligence session before forwarding private API requests. It forwards the verified Discord ID and sends fresh, server-controlled headers. Browser cookies and client-supplied identity headers stay at the Worker.
- Both Habibi Account and Intelligence use Discord. Intelligence uses the same verified Discord ID for identity and keeps its own application, role check and host-only session. There is no cross-domain single sign-on or access to Habibi Land account records. The existing role is checked at each new sign-in. Issued Discord sessions expire within one hour and signing out clears browser cookies.
- The Pi HTTP service binds to `127.0.0.1` only. A service-token-only Access application restricts the tunnel hostname. The backend independently checks a distinct server-side bearer key. The public Worker accepts API mutations only from the workspace origin. Request bodies are bounded at both hops. The PIN path has per-IP edge throttling and the database enforces API request limits per Discord identity.
- SQLite uses foreign keys, prepared statements, WAL, explicit transactions for related writes, and private file permissions. The conversation and message keys include the owner. Role-based administration can update provider limits and has no conversation access across owners. The service stores Discord IDs and workspace data without copying Discord profile records.
- The provider adapter contract covers models, responses, optional streaming, metering and error classification. Stage 2 contains zero real adapters. Messages are saved without an AI reply. Claude is unavailable. Quotas support rolling minute limits, UTC daily and monthly limits per user and provider, and a shared monthly ceiling per provider. Reservations are atomic and failures count toward limits. The provider gateway is tested with an in-process fixture adapter. Real generation and streaming are Stage 3 work.
- Removing saved workspace data deletes live conversations, messages and synced preferences. Current and previous month usage may retain pseudonymous quota counts to prevent resetting quotas by deleting and reopening an account. The production backup schedule limits snapshot retention to 14 days. Operators control database and backup access separately from app administration.

## Run locally

Use Node 24.13 or newer.

```sh
npm ci
npm run build
npm run test:stage2
node tests/local-workspace.mjs
```

Open `http://127.0.0.1:4197/__fixture?user=member`. This fixture binds only to loopback, uses temporary identities and an in-memory database, and exercises the local Worker and backend. Switching the query value to `other`, `admin` or `preview` selects another synthetic account or the passcode view. Restarting the fixture clears the test database. The fixture is outside the deployment and uses no Discord, Access or provider credentials.

1. Save a message and refresh. The same conversation should reopen and the message should still appear.
2. Create an empty conversation. Rename it from **Manage**, refresh, and delete it. In a new conversation, choose ChatGPT and confirm the provider is listed on that entry in Saved conversations. Claude should be disabled.
3. Switch to `other` and confirm the first member’s conversation list is absent. The automated test also checks ownership enforcement on read, rename and delete requests.
4. Switch to `admin`, open **Settings → Usage**, edit the provider limits, and refresh to confirm the values persist. An ordinary member should be able to see their own Usage without the administration form.
5. On an account with disposable fixture data, use **Settings → Privacy → Delete saved data**. Refresh and confirm its saved conversations are gone.
6. Switch to `preview` and verify it offers Discord sign-in for persistence. Confirm typing without pressing Send still survives a refresh in that tab.

## Configure the Pi and Tunnel after production approval

1. Place a supported Node 24 ARM64 runtime at `/opt/habibi-intelligence/runtime/bin/node` and verify it is Node 24.13 or newer. Use the official release downloads and verify the archive checksum. On the Pi, Node 24.23.0 is installed side by side under `/opt/nodejs` and exposed to shell users via `/usr/local/bin`. Existing services that use Debian’s `/usr/bin/node` or their own container runtime keep using their configured version. Create a dedicated system account and group named `habibi-intelligence`. Put the `backend/` directory and `src/workspace-contract.ts` under `/opt/habibi-intelligence` in that layout. Keep the code owned by the system operator and readable by the service account. The backend needs no npm dependencies.
2. Create the root-owned, mode `0600` file `/etc/habibi-intelligence/backend.env`. Set `HI_BACKEND_KEY` and `HI_USAGE_KEY` to two distinct random 32-byte values encoded as 64 lowercase hexadecimal characters. Use the second key only on the Pi and keep it stable for quota tracking. Set `HI_ADMIN_IDS` to a comma-separated list of approved Discord user IDs, or leave it empty. The systemd service uses `/var/lib/habibi-intelligence` for state.
3. Install the unit files from `backend/systemd/` into `/etc/systemd/system/`, run `sudo systemctl daemon-reload`, then run `sudo systemctl enable --now habibi-intelligence.service habibi-intelligence-backup.timer`. Check that the backend listens only on `127.0.0.1:8788`. Start the backup service once manually and verify that it produced a snapshot.
4. In Cloudflare, assign the separate origin hostname `intelligence-origin.habibiland.org` to a tunnel running on the Pi. Route only that hostname to `http://127.0.0.1:8788`. Install cloudflared from Cloudflare’s signed package repository. Store the connector token at `/etc/habibi-intelligence/tunnel-token` with root ownership and mode `0600`, then enable the `habibi-intelligence-tunnel.service` unit. Leave the public Intelligence hostname attached to its Worker. Configure a self-hosted Access application for the whole origin hostname with a **Service Auth** policy permitting only the dedicated Worker service token. The production service token was issued for one year. Rotate its client secret and update the Worker runtime bindings before expiry. Verify a request without that token is denied. [Cloudflare Tunnel setup](https://developers.cloudflare.com/tunnel/get-started/) · [Cloudflare Access service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)
5. In the Production **Variables and secrets** section of the Intelligence Worker, set `HI_BACKEND_URL` to the HTTPS origin without a path and set secret bindings `HI_BACKEND_KEY` (the Pi transport key), `HI_ACCESS_CLIENT_ID`, and `HI_ACCESS_CLIENT_SECRET`. Keep the current PIN, session and Discord runtime bindings. Keep secrets in Cloudflare runtime settings and the Pi environment file.
6. Use an approved deployment and check the live workspace with a Discord account that holds the access role. Repeat save, refresh, rename, delete and member isolation using two real test accounts. Verify PIN preview, admin permission checks, logout, and the error shown when the backend is unavailable. Restore normal connectivity and recheck the same saved message. Verify the backup timer and a restore from the Pi installation.

## Backups and recovery

The daily backup uses SQLite's online backup API, verifies integrity and foreign keys, and publishes a private snapshot without replacing an existing file. The Mac off-device copy uses a daily LaunchAgent named `org.habibiland.intelligence-backup`. It pulls the latest verified Pi snapshot over SSH and encrypts it using AES-256-GCM CMS before writing it under `~/Library/Application Support/Habibi Intelligence Backups/snapshots`. It needs the Mac user session and a connection to the Pi. Both copies expire after 14 days. Monitor the Pi timer and the Mac’s `backup.log`. The private recovery key is restricted to the Mac account and must be backed up separately if the Mac is also a recovery risk.

For a restore drill, stop writes to the recovery instance and restore into a new file using the service account, for example:

```sh
node backend/backup.mjs restore /path/to/verified-snapshot.sqlite /path/to/recovery.sqlite
```

The restore script validates the copy and refuses to replace an existing destination. Point a separate local backend at the restored file and verify ownership and sample conversations. For a live recovery, keep the service stopped while switching databases, preserve the prior files for rollback, and keep its WAL and SHM files with their matching database. A snapshot represents its capture time. Before exposing a live restore, reconcile any requests to delete data received after that snapshot, or keep the recovery instance isolated until the affected records can be removed. Keep recovery copies within the production retention policy.

## Stage 3 handoff

After the live Stage 2 checks pass, add the Gemini adapter first. Choose approved model and token budgets, wire the generation route to the adapter and the conversation writer, and verify quota behavior with real provider usage. OpenAI comes next. Claude stays unavailable until a supported adapter can be verified.

## Implementation files

- **Browser** — `src/App.tsx`, `src/useWorkspace.ts`, `src/workspace-contract.ts`, `src/access-routes.ts`, and the composer, conversation, settings, sidebar and welcome components.
- **Cloudflare** — `src/worker.ts`, `functions/_middleware.ts`, `functions/_workspace.ts`, `functions/_discord.ts`, `functions/_legal.ts` and `wrangler.jsonc`.
- **Raspberry Pi** — `backend/server.mjs`, `backend/storage.mjs`, `backend/schema.sql`, `backend/provider-contract.ts`, `backend/usage.mjs`, `backend/backup.mjs` and `backend/systemd/`.
- **Verification** — `tests/stage2.test.mjs` and `tests/local-workspace.mjs`.
