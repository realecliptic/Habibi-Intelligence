# Cloudflare Worker access gate

> These instructions describe the earlier access gate. For the Google account release, use the [Google account setup and rollout instructions](GOOGLE_ACCOUNTS.md).

The public app runs as a Cloudflare Worker with static assets. `src/worker.ts` checks the passcode before serving files from `dist`. The `run_worker_first` setting in `wrangler.jsonc` makes the Worker handle every request before a matching static file can be returned. Alternate Worker hostnames redirect to `intelligence.habibiland.org`, so they cannot bypass the zone rate limit. A successful passcode entry receives a signed, HTTP-only cookie that expires after 12 hours.

## 1. Add secrets to the Worker

In **Workers & Pages → habibi-intelligence → Settings → Variables and Secrets**, add these as **Secrets** for the Production environment:

- `PASSCODE`: the passcode supplied by the site owner.
- `SESSION_SECRET`: generate a signing key by running `openssl rand -base64 32` in a terminal, then paste its output.

Save both before deploying the Worker entry point. If either secret is absent, the Worker deliberately returns **Workspace unavailable** rather than serving the app without protection. Do not put either value in Git, `wrangler.jsonc`, or a committed `.env` file.

Secrets are managed in the Worker's Production settings and retained across Wrangler deployments unless explicitly deleted. The Worker checks both values at runtime and fails closed if either is unavailable.

You can also add a secret from a terminal with `npx wrangler secret put PASSCODE --name habibi-intelligence` and repeat for `SESSION_SECRET`. Wrangler prompts for the value. See [Cloudflare Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) and [Worker Static Assets](https://developers.cloudflare.com/workers/static-assets/).

## 2. Deploy the Worker entry point

The connected project must deploy `src/worker.ts` with the static asset bundle from `dist`. The repository's `wrangler.jsonc` defines the Worker, the `ASSETS` binding, and worker-first routing for all paths.

For the Git-connected Worker, use the repository root and set:

- Build command: `npm run build`
- Deploy command: `npx wrangler deploy --dry-run`
- Branch control: **Enable Preview Builds** off

This makes the GitHub check build the Worker without releasing it. Releases stay manual, because some also need the Pi updated. Changing the command to `npx wrangler deploy` would put every merge to `main` live.

After adding the secrets, deploy the latest `main` commit from a signed-in checkout with Wrangler. The custom domain and existing routes stay attached to the Worker named `habibi-intelligence`.

Cloudflare runs the Worker before serving static assets when `run_worker_first` is enabled. This is required for authentication on a static site; otherwise matching files can be returned without calling the Worker. See [Worker Static Assets routing](https://developers.cloudflare.com/workers/static-assets/binding/#run_worker_first).

## 3. Rate-limit login attempts

The WAF rate limit is separate from the password screen. It blocks rapid repeat submissions to `/__habibi/login`; it does not create the login page.

In the `habibiland.org` zone, open **Security → Security rules → Create rule → Rate limiting rules** and set:

- Rule name: `Habibi login attempts`
- Path equals `/__habibi/login`
- Characteristic: **IP**
- Rate: **5 requests in 10 seconds**
- Action: **Block**
- Duration: **10 seconds**

On Cloudflare Free, only one rate-limiting rule is available, and its counting and mitigation windows are 10 seconds. The rule counts successful and unsuccessful submissions. See [rate-limiting availability](https://developers.cloudflare.com/waf/rate-limiting-rules/) and [dashboard setup](https://developers.cloudflare.com/waf/rate-limiting-rules/create-zone-dashboard/).

## 4. Check the live site

Open `https://intelligence.habibiland.org/` in a private browser window. The root URL redirects to `/workspace` and shows the passcode screen. A correct passcode opens the app at that address. The Worker responds with **Workspace unavailable** if its secrets are missing; the ordinary app page means the Worker entry point or worker-first routing has not been deployed.

The gate protects requests routed through this Worker. Keep any additional Worker routes attached to the same app only if they should share this gate.


## 5. Enable optional Discord sign-in

The Discord login uses authorization code with S256 PKCE and the `identify` scope. A separate bot reads a single member record and the configured role from the Habibi Land Discord server. It needs no role management permissions or privileged gateway intents. It checks the role ID and its exact case-sensitive name, **Habibi Intelligence Access**. A different role or server cannot grant Discord access.

1. In the [Discord Developer Portal](https://discord.com/developers/applications), create an application for Habibi Intelligence. Under **OAuth2 → Redirects**, add exactly `https://intelligence.habibiland.org/__habibi/discord/callback`.
2. Add the application’s bot to the Habibi Land Discord server. Use a dedicated bot without administrator permissions. Copy the application ID and the server ID. In the server’s **Roles** settings, copy the ID of **Habibi Intelligence Access**.
3. Set `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID` and `DISCORD_ACCESS_ROLE_ID` under `vars` in `wrangler.jsonc`. Use the application ID, server ID and the ID of the **Habibi Intelligence Access** role.
4. In the Worker’s **Settings → Variables and secrets → Production**, set `DISCORD_BOT_TOKEN` as a runtime **Secret** using the dedicated Intelligence bot’s token. Keep both existing PIN bindings.

The Discord option is unavailable until all four runtime bindings are present. Worker invocation logs are disabled because OAuth callbacks contain transient codes in their URLs. Redacted application diagnostics can still be stored. Keep raw callback URLs and request headers out of any separate logging or export you configure.

After an authorised deployment, open the site in a private browser window. Verify that an account with the role can sign in, refresh and log out. Verify that a member without the role sees the requirement and can still use the PIN. Check the privacy and cookie pages from the login screen. Discord checks the role at sign-in. Removing the role blocks new sign-ins. Existing Discord sessions expire within one hour.

References: [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2), [Discord guild and role API](https://docs.discord.com/developers/resources/guild).

## Stage 2 backend

See [Stage 2 setup and acceptance checks](STAGE2_SETUP.md) for Raspberry Pi provisioning, the separate Access-protected Tunnel origin, and the Worker runtime bindings.
