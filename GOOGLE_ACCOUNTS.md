# Google accounts for Habibi Intelligence

## Implementation report

This release adds invite-only Google sign-in for up to five accounts. The public landing page, sign-in, access-denied page and legal pages are served by the existing Cloudflare Worker. The Worker sends authentication and account requests through the existing service-token-protected Cloudflare Tunnel. The Raspberry Pi checks the Worker bearer, verifies Google ID tokens with the official `google-auth-library`, and uses SQLite to own access decisions, sessions, conversations, preferences and usage. No Google client secret is needed for the GIS ID-token flow. The package added is `google-auth-library` 11.3.4. Node 24.13+ is required by the existing SQLite and TypeScript runtime.

Google renders its own button and account chooser. The popup supports FedCM when available and Google handles any MFA required by the account. The site accepts only same-origin credential submissions with its CSRF header. A five-minute, single-use challenge is bound to the browser by a host-only cookie and checked against the signed token. The backend enforces the configured audience, Google issuer, expiry, subject, verified email and nonce. The Worker applies its existing IP limit and the Pi applies a second, pseudonymous per-source limit. Each browser receives a seven-day session whose random identifier is stored only as a hash in SQLite. The server checks expiry, revocation and account status. Private API requests also carry the account ID that originally loaded the tab so a stale tab cannot start operating on another account after an account switch. The session cookie is Secure, HttpOnly and SameSite=Lax.

Members can sign in and out, switch accounts, manage active sessions, export and delete their data, import approved history exports, and sync chats and preferences. Administrators can approve members, suspend and revoke access, remove accounts, set per-account provider limits and see usage. Approval and role are server-side. The administrator dashboard exposes account and usage information. It does not include private chat content. Gemma 4 continues through the existing signed Workers AI relay. Gemini and ChatGPT are planned and Claude remains unavailable. The app records actual reported token counts and marks missing counts as unavailable. Existing shared quotas continue to apply.

Migration v4 adds `google_allowlist`, `google_accounts`, `google_sessions`, `google_challenges` and `account_provider_limits`. It adds model IDs and token availability metadata to the usage table. Chat records, preference records and previous usage rows remain under their original owners. The current login supports a separate PIN guest workspace. Earlier PIN and Discord session cookies cannot open it or the Google account workspace. Previous Discord conversations stay in SQLite until exported or removed by an operator following identity verification.

### Changed files

| Area | Files |
|---|---|
| Cloudflare pages and forwarding | `src/worker.ts`, `src/google-contract.ts`, `src/legal-links.ts`, `functions/_google-pages.ts`, `functions/_legal.ts`, `functions/_workspace.ts`, `public/google-login.js`, `public/google-access.css`, `wrangler.jsonc`. Removed the obsolete Pages routes and legacy PIN/Discord handlers and route constants. |
| Pi and SQLite | `backend/google-auth.mjs`, `backend/account-routes.mjs`, `backend/account-cli.mjs`, `backend/chat-import.mjs`, `backend/schema-v4.sql`, `backend/storage.mjs`, `backend/server.mjs`, `backend/backup.mjs`, `backend/usage.mjs`, `backend/generation.mjs` |
| React workspace | `src/App.tsx`, `src/useWorkspace.ts`, `src/generation-stream.ts`, `src/workspace-contract.ts`, `src/styles.css`, `src/components/Sidebar.tsx`, `src/components/SettingsView.tsx`, `src/components/AccountSettings.tsx`, `src/components/AccountManagement.tsx`, `src/components/WorkspaceUsage.tsx` |
| Configuration and checks | `.env.example`, `.gitignore`, `package.json`, `package-lock.json`, `tests/google-fixture.mjs`, `tests/google-accounts.test.mjs`, `tests/stage2.test.mjs`, `tests/local-workspace.mjs`, `GOOGLE_ACCOUNTS.md`, `PROJECT_STATUS.md`. The earlier Stage 2, Gemma and Cloudflare runbooks link to this release’s setup. |

## Google Cloud configuration

1. In the production project, open **Google Auth Platform → Clients → Habibi Intelligence Web client**. Confirm **Authorised JavaScript origins** contains exactly the production origin `https://intelligence.habibiland.org`. The origin has no path or trailing slash. This popup callback runs in the page and requires no OAuth redirect URI for this integration.
2. Copy the **Client ID** into the Pi and Worker runtime settings as `GOOGLE_CLIENT_ID`. A client ID is public. Do not use the OAuth client secret. Check that the client and project match the confirmed branding and audience.
3. Use a separate development Google Cloud project and Web application client. Add the exact local origin you will open, such as `http://localhost:8787`. Add the explicit HTTPS localhost origin if testing over HTTPS. If the development app is in Testing, add the people who will perform the real sign-in verification to its test audience.
4. Use only the default Google sign-in identity claims represented by `openid`, `email` and `profile`. The app uses no Google API access tokens or offline grants.

[Google client and origin setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) · [Google JavaScript API](https://developers.google.com/identity/gsi/web/reference/js-reference) · [Server-side verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)

## Local development with real Google sign-in

1. Run `npm ci` and `npm run build`. Copy `.env.example` to ignored `.env.local`. Insert the development client ID and two distinct 64-character hex keys from two separate `openssl rand -hex 32` invocations. Keep `HI_DB_PATH` pointed at a disposable local database. Leave the real AI provider flags off.
2. Start the backend first. It creates the local data directory.

   ```sh
   node --env-file=.env.local backend/server.mjs
   ```

3. In another terminal, create the initial administrator with the email you intend to verify locally.

   ```sh
   node --env-file=.env.local backend/account-cli.mjs bootstrap-admin YOUR_APPROVED_GOOGLE_EMAIL
   ```

   On `/login`, click Google’s sign-in button and choose the exact approved administrator account. Google must be authoritative for the mailbox when first linking an account. This includes verified Gmail and addresses on the signed Google-hosted domain.

4. Create ignored `.dev.vars` using the commented local Worker entries in `.env.example`. Use the same development client ID and transport key as the backend. Run the Worker locally.

   ```sh
   npx --yes wrangler@4 dev --local --ip 127.0.0.1 --port 8787 --infer-origin-from-routes=false
   ```

   Open [http://localhost:8787](http://localhost:8787). Use a locally trusted HTTPS certificate and the matching registered Google origin if your browser requires HTTPS to accept Secure cookies in local development. Keep the Worker and backend on loopback.
5. Invite the remaining participants from **Settings → Access**. Verified Gmail accounts and addresses on a Google-hosted domain verified by the sign-in response can link directly. Linked accounts keep the original Google subject. If the address on a linked account changes, contact the operator before changing the allowlist.

### Legacy chat transfer

Verify independently that the requester controls the original Discord account. Use only that user’s verified numeric Discord ID and a trusted copy of a current SQLite snapshot. Generate a private export using the new CLI. Provide the export to that owner through a secure private channel.

```sh
HI_DB_PATH=/path/to/verified-snapshot.sqlite node backend/account-cli.mjs \
  export-legacy VERIFIED_DISCORD_USER_ID /private/path/chat-history.json
```

The owner signs in to Google and chooses **Settings → Privacy → Import conversations**. Import copies chats into the new account, leaves the original rows intact and skips previously imported chat IDs. A Habibi Intelligence account export can use the same import path. The browser importer handles up to 250 conversations and 200 MB per file, with 12 MiB allowed per conversation request. If a legacy account export is large, repeat the CLI with a single conversation ID as the optional last argument. Prior unsent drafts were held in their browser tab. Users should copy any open unsent text they want before switching.

## Raspberry Pi and Cloudflare rollout

### Advanced Account Security

The optional authenticator feature adds migration v8. Test the migration on a restored copy, then deploy the matching Pi backend and Worker. Existing accounts and sessions start with the feature off. The backend derives an authenticator encryption key from its server-only `HI_USAGE_KEY`. Keep that key available securely for recovery alongside the encrypted database. Rotating it without migrating authenticator secrets would prevent enrolled accounts from using their authenticator apps.

The [v8 rollout commands](TWO_FACTOR_ROLLOUT.md) cover the authenticator release. The general rollout notes later in this document describe the earlier Google account release.

### Google session age and authentication strength

Google Identity Services requests `auth_time` and `amr`. Google requires the app to be published and verified and both claims to be enabled in Google Auth Platform. Google may omit signals, so Settings shows which ones are available for the current session. See [Google's security bundle documentation](https://developers.google.com/identity/siwg/security-bundle).

Schema v9 adds two nullable columns to the live session table for the verified authentication timestamp and a method summary. Existing sessions remain valid and show the signals after a new sign-in that includes them. Backups still exclude all sessions. Authenticating to Google with MFA or a security key still requires the Habibi Intelligence authenticator code for accounts that have enabled it.

Authenticator enrollment requires a workspace sign-in within the last ten minutes. When Google reports an authentication time, that event must also be within ten minutes, or within five minutes if the method summary is Password. These checks apply both when setup starts and when the authenticator code is confirmed. With no Google timestamp, the existing workspace freshness check applies. If Google reports an older event, sign into the workspace in a fresh private browsing session and complete setup from there.

For rollout, verify a restricted pre-migration v8 backup and test v9 on a copy. Deploy the matching Pi code and Worker after approval. A rollback to the v8 Pi requires a v8 database snapshot. After rollout, sign out and sign back in with Google, open **Settings → Security**, and check the timestamp and method on the Google sign-in row. Confirm an account with Advanced Account Security enabled still requires its authenticator code.

In **Settings → Security**, sign in with Google again if prompted, set up an authenticator, save the displayed recovery codes and confirm with a fresh six-digit code. Enabling the feature revokes other sessions. A new Google sign-in issues a short-lived cookie and opens `/two-factor`. Private APIs require a full session, which is issued only after successful verification. A recovery code is consumed once and leaves the feature enabled. Turning it off requires an authenticator or unused recovery code and revokes other sessions. Backups keep the enabled encrypted factors and remove incomplete setups and sign-in sessions.

For a future cutover, schedule a short maintenance window for the Pi and Worker.

1. Validate the procedure on a separate restored database and a local Worker using a development client. Keep the public site reachable for legal review. At the start of the approved maintenance window, stop the Pi backend and take a verified snapshot before replacing application files or running the migration. Retain the prior Worker version, Pi code, environment settings and verified pre-migration DB for rollback. The older Pi backend expects schema v3. Rolling it back would require the v3 snapshot. Preserve any v4 data before rollback and reconcile new changes and deletion requests.
2. Install the matching repository revision on the Pi as root-owned application files under `/opt/habibi-intelligence`. Include `backend/`, the package manifests and the shared files `src/google-contract.ts`, `src/workspace-contract.ts` and `src/gemma-relay-contract.ts`. Run `npm ci --omit=dev` using the existing Node 24 runtime. Keep the service account and the systemd units unchanged.
3. In the root-owned, mode 0600 `/etc/habibi-intelligence/backend.env`, set the production `GOOGLE_CLIENT_ID`. Preserve `HI_BACKEND_KEY`, `HI_USAGE_KEY`, and the existing Gemma flags. Run the bootstrap command against the correct database as the service account. The database directory should be mode 0700 and its files mode 0600. The service binds to `127.0.0.1:8788`.

   ```sh
   sudo -u habibi-intelligence env HI_DB_PATH=/var/lib/habibi-intelligence/workspace.sqlite \
     /opt/habibi-intelligence/runtime/bin/node \
     /opt/habibi-intelligence/backend/account-cli.mjs bootstrap-admin YOUR_APPROVED_GOOGLE_EMAIL
   ```

4. In the Worker’s Production **Settings → Variables and secrets**, set the same production `GOOGLE_CLIENT_ID` as a text variable. Retain `HI_BACKEND_URL` with its HTTPS origin and the runtime secrets `HI_BACKEND_KEY`, `HI_ACCESS_CLIENT_ID` and `HI_ACCESS_CLIENT_SECRET`. Preserve the Workers AI binding and the `HI_LOGIN_RATE` binding. Omit `HI_LOCAL_DEVELOPMENT` from production. Retain prior PIN and Discord secrets privately during the rollback window. The new Worker does not read them.
5. Keep the existing origin hostname behind the service-token-only Cloudflare Access application and Tunnel. Map the origin to Pi loopback. Keep the public Worker domain on HTTPS and keep the origin name separately protected. If using an extra reverse proxy, preserve the Worker authorization and internal account/session headers on the restricted Pi route and strip them from any public entry point. Exclude authentication headers, cookies and payloads from request logging and disable caching for auth/API responses. The public homepage and legal routes must be reachable without Access sign-in.
6. Start `habibi-intelligence.service` and deploy the matching Worker and assets in the approved maintenance window. Check the service readiness event and verify the date/version of its active Worker deployment. Check real sign-in as the first admin, an approved member and an unapproved Google user. Then check chat reload, real Gemma generation, mobile sign-in, logout and suspension. Verify that old PIN/Discord cookies cannot use the workspace and that an unauthenticated request cannot trigger model usage.

The existing backup timer and encrypted Mac copy remain the deployment backup path. V4 backups omit live session hashes, pending challenges and ownership codes. Restored users must sign in again. Verify restoration into a new file, check mode and integrity, and reconcile access changes and deletions received since the snapshot before serving through the public Worker. Continue the current 14-day rotation.

## Verification checklist

Local verification passed with Node 24.23.0 and Wrangler 4.171.0. All 11 automated tests passed. The production frontend build, TypeScript checks and Wrangler dry run passed. Local workerd tests checked the public assets, protected workspace/API, Pi challenge forwarding, cookie attributes and session revocation. Chromium and WebKit checks at 1,440 and 393 pixels covered public and account settings screens, SDK network failure, the Gemma fixture’s Markdown and math, history reload and sign-out. The dependency audit reported four low-severity advisories in the existing math-rendering dependency chain. The first production administrator completed real Google sign-in. Safari/iPhone sign-in and live provider checks for this release remain pending.

- Run `npm test` and `npm run build`. The build runs TypeScript checks. The repo has no separate lint script. The Node tests exercise the real official token verifier with local signing keys and a fixture certificate source. They cover invalid claims and signature, expiration, verification of Google-hosted mailboxes, allowlist capacity, replay, CSRF and auth throttling, revocation, account switching, enforcement of ownership and role, export/import, deletion, backups, provider quota handling and Gemma’s streaming and truncation paths.
- For a browser-only fixture, run `HI_FIXTURE_GEMMA=1 node tests/local-workspace.mjs` after the build. Open `http://127.0.0.1:4197/__fixture?user=admin`. The isolated fixture stores its data in memory. It exercises the current UI and emits synthetic provider replies. Use `user=member` and `user=other` to check that histories stay separate. For a loopback HTTPS fixture, provide `HI_FIXTURE_TLS_CERT` and `HI_FIXTURE_TLS_KEY` with local certificate and key paths.
- With the real development OAuth client and disposable approved Google accounts, check Google’s chooser and MFA when enabled. Confirm sign-in works with desktop Chrome and Safari on a real iPhone. Cancel the popup, disable network temporarily, switch accounts on the same browser, revoke a second browser session and suspend a test member. Verify that the previous account’s tab cannot work under the new account. Then verify a real Gemma response on the approved deployment.
- Account and legacy data exports contain private information. Use throwaway accounts for deletion tests.

### Brand verification and owner confirmation

- Confirm the public landing page explains the purpose and names Habibi Intelligence. Test `/`, `/privacy` and `/terms` in a signed-out private window on the production domain after an approved deployment.
- Under Google Auth Platform branding, check the application name, verified domain, support email, developer contact, logo, homepage URL, privacy policy URL and Terms URL. Confirm the production Client ID uses that project and the matching JavaScript origin. Use the dashboard’s verification controls once the public URLs and policy are ready.
- The owner confirmed Habibi Land as the public operating name, `privacy@habibiland.org` as the privacy contact, a two-year support retention period and a 14-day rotation for routine backups. Before submitting for brand verification, review the controller disclosure, documented lawful bases, applicable Cloudflare and Google transfer safeguards, mailbox operation, and retention procedures for legacy data and manual rollback copies.
- Real-device Google popup behaviour and Google brand verification remain pending.

[Google policy and brand verification](https://developers.google.com/identity/verification/authentication-policy-compliance) · [Google sign-in best practices](https://developers.google.com/identity/siwg/best-practices) · [ICO privacy notice requirements](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/the-right-to-be-informed/what-privacy-information-should-we-provide/)

## Production rollout on 4 December 2026

The initial Google accounts release used Cloudflare Worker version `a9d8fe9e-b369-443b-ada5-91477fe74f9f`. The Pi backend migrated a verified copy of the schema v3 database to v4. The pre-cutover database and application files are retained in a restricted rollback directory on the Pi. The live landing, privacy, terms and login pages returned HTTP 200. Google rendered its official sign-in button. The login challenge reached the Pi through Cloudflare Access and issued a Secure, HttpOnly cookie. The unauthenticated workspace API and cross-origin challenge were rejected. The owner completed Google sign-in and saw the Administrator role. The Pi confirmed the active administrator session and the provisioning code was removed after use. Authenticated Gemma generation and brand verification remain pending.

## Guest PIN and member approvals

The guest form uses Worker runtime bindings `PASSCODE` and `SESSION_SECRET` with the existing per-IP login rate limiter. Reuse the existing production bindings to keep the original guest PIN. A PIN session lasts up to 12 hours and opens a separate workspace at `/guest`. Guest messages stay in the open tab. The guest cookie cannot access account history, administration or AI endpoints. Rotating the PIN or session secret ends existing guest sessions. The loopback-only fixture can read a privately supplied PIN from a file named by `HI_FIXTURE_PIN_FILE`. Keep that file outside the repository with mode 0600. The standalone test fixture uses PIN `246810` when run without a PIN file.

The Google workspace supports one initial administrator and the four additional requested members. With the existing administrator linked, run `backend/account-cli.mjs approve-members` against the intended database with the private `HI_GOOGLE_MEMBER_EMAILS` variable set to the comma-separated member addresses. The command adds member approvals in one transaction. It preserves existing roles and suspensions and reports the number of approvals added. The four requested member approvals are present in production. The invite list is kept in an ignored local environment file.

The guest login release uses Cloudflare Worker version `9857d986-d0c2-4b8c-99f9-bafa85056535` at 100%. It reuses the original production PIN and signing secret. The original PIN was verified on the live site, including a WebKit refresh at phone width. The live Google button opened Google’s account sign-in and the Pi confirmed the five approved Google accounts. First sign-in by the new members has yet to be verified.
