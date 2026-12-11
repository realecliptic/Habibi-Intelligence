# Habibi Intelligence installed app and Web Push

## Installed app

On iPhone or iPad, open Habibi Intelligence in Safari and choose **Share → Add to Home Screen**. Open the new H.I. icon and sign in there. The installed app uses the existing Google or Guest sign-in flow and the site’s normal session expiry and authenticator checks. Safari and the installed app may use separate session storage depending on OS version. Opening or closing the app does not explicitly end a session.

Android and desktop Chromium can install from the browser’s app menu when the install action is available. Apple Developer membership and App Store distribution are unnecessary. The icon, manifest, launch route and theme colour provide the launch appearance the browser supports. There is no separately rasterised splash screen per iOS device, vibration simulation, or native operating system settings link.

## Offline copies

**Settings → Privacy → Device permissions** offers a per-conversation action to save an encrypted text copy. Pick a regular personal chat and create a separate passphrase of at least 12 characters. Reuse that passphrase for the same vault. The app stores messages, titles and a snapshot timestamp, including up to 100 messages per selected chat and up to 15 conversations within a 512 KiB plaintext limit. It uses AES-GCM with a passphrase-derived key and random salt and IV. The passphrase and decrypted data are not stored.

Offline copies are read-only. Save a fresh copy to refresh it, or remove all copies in Privacy. At 15 conversations, the vault rejects new copies and keeps the existing ones. You can still refresh an existing copy. The vault expires seven days after the last save. Switching accounts, entering the Guest workspace or signing out clears it. Revocation on another device can only be detected once this installation reconnects. A passphrase is needed each time the offline screen is opened. Attachments, shared chats and generated assets stay online. The service worker caches the public offline shell only. It does not cache private pages, API responses, sign-in information, or AI credentials.

## Enable server-driven notifications

Production already loads its VAPID pair from the root-only `/etc/habibi-intelligence/push.env` through the `70-web-push.conf` systemd drop-in. Reuse that pair across deployments. For a new environment, install dependencies using the release lockfile and generate one pair in the release checkout. A protected temporary file avoids printing the private key.

```sh
umask 077
node --input-type=module -e 'import { generateVAPIDKeys } from "web-push"; const k = generateVAPIDKeys(); console.log("HI_VAPID_PUBLIC_KEY=" + k.publicKey); console.log("HI_VAPID_PRIVATE_KEY=" + k.privateKey)' > vapid-keys.private
```

Set the following in the Raspberry Pi service’s private environment file, normally `/etc/habibi-intelligence/backend.env`. Use a real contact address for the VAPID subject and keep the file accessible only to the service operator.

```dotenv
HI_VAPID_SUBJECT=mailto:privacy@habibiland.org
HI_VAPID_PUBLIC_KEY=
HI_VAPID_PRIVATE_KEY=
```

Copy the two generated values into that file using a local editor, then remove the temporary file. The public key is provided by the authenticated settings endpoint. The private key stays on the Pi. If you rotate the pair, registered browsers must unsubscribe and enable notifications again.

The Pi needs outbound HTTPS access to browser push services. The existing Cloudflare Worker proxies the authenticated notification routes through the existing Access policy and Tunnel. The app manifest, service worker and offline files are public Worker assets. No new inbound Pi port, Cloudflare secret or Cloudflare binding is required.

## Release and migration

1. Build the frontend and run `npm test`. Install the release dependencies on the Pi with `npm ci --omit=dev` in its staging checkout.
2. Rehearse the schema 17 → 18 migration on a copy of the Pi SQLite database. Run SQLite’s integrity and foreign-key checks and check account and conversation counts. Keep the matching Pi code and pre-migration snapshot for rollback.
3. Start the schema-18 backend. It creates notification preferences, session-bound devices, the delivery queue and service announcements. Backup tooling drops device endpoints, push encryption keys and pending notifications along with sessions.
4. Deploy the matching Worker and assets. Verify that `/manifest.webmanifest` and `/service-worker.js` are accessible without signing in and protected APIs still require a session.
5. Sign in from an installed app and choose **Enable Notifications** from onboarding or **Settings → Privacy**. Send a server-side test notification. Close the app normally and repeat from another device or start a saved chat generation and switch away.

For local UI verification, run `npm run build` followed by `HI_FIXTURE_GEMMA=1 HI_FIXTURE_PUSH=1 node tests/local-workspace.mjs` and open `http://127.0.0.1:4197/__fixture?user=admin`. The fixture uses a temporary database and a delivery stand-in. Use a deployed HTTPS origin and a real VAPID pair for actual device delivery.

## Delivery and verification

Saved text, file and image generations can finish on the Pi after a normal browser disconnect. The workspace can reconnect to active saved jobs. In-progress inference is not replayed after a Pi process restart, which avoids duplicate charges. Temporary and Guest tasks do not create notification jobs. Device subscriptions end on sign-out or session revocation. Permission and device-management controls live under Privacy. Service operators can publish service and feature notices from **Settings → Admin**, and users can read the notices in **What’s new**.

Permission prompts follow device/browser rules and require a direct tap. On iOS and iPadOS, Web Push is available to Home Screen web apps on supported OS versions. The app only shows automatic onboarding once per installation, and only when permission is undecided. The OS decides when notifications appear, including on a lock screen or during Focus. Badging is enabled only where supported. A browser may clear site data or evict offline storage.

Test on a physical iPhone and iPad with the app in the foreground, background, closed, and the device locked. Check denied and changed permissions, sign-out, account switching, notification links, both orientations, the keyboard, and 2FA. Automated fixture tests cover authorization, encrypted payload construction, deduplication and foreground suppression. Browser automation cannot prove OS delivery, native permission UI or lock-screen behavior.

## Implementation files

| Area | Files |
|---|---|
| Install and offline resources | `index.html`, `public/manifest.webmanifest`, `public/service-worker.js`, and `public/pwa/` for registration, icons, the offline screen and the encrypted vault |
| Launch and authentication | `src/worker.ts`, `functions/_google-pages.ts`, `public/google-login.js`, and `public/two-factor.js` |
| Workspace and settings | `src/App.tsx`, `src/useWorkspace.ts`, `src/device-experience.ts`, `src/notification-contract.ts`, `src/workspace-contract.ts`, `src/styles.css`, `src/components/DevicePermissions.tsx`, `src/components/ServiceAnnouncements.tsx`, `src/components/SettingsView.tsx`, and `src/components/AdminDashboard.tsx` |
| Backend and data | `backend/notifications.mjs`, `backend/schema-v18.sql`, `backend/storage.mjs`, `backend/backup.mjs`, `backend/server.mjs`, `backend/google-auth.mjs`, `backend/generation.mjs`, and `backend/flux.mjs` |
| Setup and testing | `.env.example`, `.gitignore`, `package.json` and `package-lock.json` for `web-push@4.0.0`, `functions/_legal.ts`, `PROJECT_STATUS.md`, and `tests/notifications.test.mjs`, `tests/local-workspace.mjs`, `tests/generated-files.test.mjs`, and `tests/stage2.test.mjs` |

The production build, Cloudflare Worker dry run and all 64 automated tests passed locally. Chromium and mobile WebKit verified real service-worker registration, the encrypted offline vault, and account isolation. Chromium additionally verified offline launch and reconnection, completed a saved reply after closing the generating tab, and exercised the onboarding states, registration, and test endpoint with a simulated browser push subscription. The VAPID test exercised encryption and signing without sending traffic to a browser push gateway. The production Pi runs schema 18, its VAPID configuration was validated, and a post-migration backup completed. A Chromium check on the production domain confirmed the manifest, service worker activation, offline launch and reconnection. Physical device installation and delivery, Google popup and 2FA within the installed app remain to be verified.
