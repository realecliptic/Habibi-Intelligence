# Cloudflare Worker access gate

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
- Deploy command: `npx wrangler deploy`

Deploy the latest `main` commit after adding the secrets. The custom domain and existing routes stay attached to the Worker named `habibi-intelligence`.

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

Open `https://intelligence.habibiland.org/` in a private browser window. It should show the passcode screen. A correct passcode opens the app. The Worker responds with **Workspace unavailable** if its secrets are missing; the ordinary app page means the Worker entry point or worker-first routing has not been deployed.

The gate protects requests routed through this Worker. Keep any additional Worker routes attached to the same app only if they should share this gate.
