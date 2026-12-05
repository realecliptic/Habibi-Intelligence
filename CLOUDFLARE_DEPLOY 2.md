# Cloudflare Pages access gate

> These instructions describe the earlier access gate. For the Google account release, use the [Google account setup and rollout instructions](GOOGLE_ACCOUNTS.md).

The site now has a Cloudflare Pages Function that checks a server-side passcode before returning the app or its assets. The login page is served at the edge. A successful entry receives a signed, HTTP-only cookie that expires after 12 hours. The passcode and session signing key are Cloudflare secrets; neither belongs in Vite code or a committed file.

## 1. Create or confirm the Pages project

If you do not already have a Pages project, open **Workers & Pages → Create application → Continue to Pages → Import an existing Git repository**. Connect the Habibi Intelligence GitHub repository and set:

- Production branch: `main`
- Build command: `npm run build`
- Build output directory: `dist`
- Root directory: leave blank

The root `functions/_middleware.ts` protects requests, and `public/_routes.json` is copied into `dist` so every path invokes the Function. These changes are in the local checkout; a Git connected project will not see them until the code is pushed to the branch it builds.

## 2. Add the secrets

Before deploying the version containing the access gate, add two encrypted secrets to the Pages project:

1. Open **Workers & Pages → your Pages project → Settings → Variables and Secrets**.
2. In **Production**, select **Add**, set the variable name to `PASSCODE`, enter the passcode supplied by the site owner, and choose **Encrypt** / **Secret** before saving.
3. In a terminal, run `openssl rand -base64 32`. Copy the generated value.
4. Add another encrypted secret named `SESSION_SECRET` and paste that generated value.
5. If branch previews should also run behind the gate, add both secrets in **Preview** as well. Otherwise the middleware returns an unavailable page there.
6. Save the secrets. Do not put either value in GitHub, `wrangler.jsonc`, or a committed file.

You can also add a Pages secret using Wrangler: `npx wrangler pages secret put PASSCODE --project-name <pages-project-name>` and repeat for `SESSION_SECRET`. Wrangler prompts for each secret value. Do not put secret values in `wrangler.jsonc`, `.env`, or the GitHub repository. Cloudflare documents the dashboard path and secret behavior in [Pages bindings and secrets](https://developers.cloudflare.com/pages/functions/bindings/) and the [Wrangler Pages secret command](https://developers.cloudflare.com/workers/wrangler/commands/pages/#pages-secret-put).

## 3. Keep the gate closed on Function errors

In **Workers & Pages → your Pages project → Settings → Runtime**, set Functions to **Fail closed**. This prevents static assets from being served without the authentication Function if the Function request limit is reached.

## 4. Add rate limiting on the custom domain

The WAF rate limit applies when requests pass through your Cloudflare DNS zone. If the site only uses its `*.pages.dev` URL, first attach a custom domain under **Workers & Pages → your Pages project → Custom domains → Set up a domain**. Use a domain whose DNS zone is managed by Cloudflare; its Pages CNAME must be proxied for the zone WAF rules to run.

If visitors can still use the `*.pages.dev` URL, add an account **Bulk Redirect** from `<project>.pages.dev` to the custom domain so they cannot bypass the zone rule. Preserve the query string and path suffix, enable subpath matching, and use status **308** so form POSTs keep their method. Enable **Include subdomains** if you also want preview URLs to redirect to production.

Then select the custom domain's zone and open **Security → Security rules → Create rule → Rate limiting rules**. Set:

- Rule name: `Habibi login attempts`
- When incoming requests match: **Path** equals `/__habibi/login`
- With the same characteristics: **IP**
- When rate exceeds: **5 requests in 10 seconds**
- Then take action: **Block**
- Duration: **10 seconds**
- Select **Deploy**

On Cloudflare Free, the available rate limit window and block duration are both 10 seconds, and only one rate limiting rule is available. Use **Path** (not a method condition) and **IP**; this login path only accepts form submissions. The rule counts every request to that path, including successful logins. If your one Free rate limit rule is already used, edit that rule or use a plan that allows another. See [rate limiting rules](https://developers.cloudflare.com/waf/rate-limiting-rules/) for current plan availability and [create a rule in the dashboard](https://developers.cloudflare.com/waf/rate-limiting-rules/create-zone-dashboard/) for the UI sequence.

## 5. Deploy and check

For Git integration, push the updated code to the production branch and wait for its Pages deployment to finish. For Direct Upload, run `npm run build` and deploy `dist` with Wrangler. Then open the custom domain in a private browser window: it should show the passcode screen, and a correct entry should open the app. Cloudflare counts successful and unsuccessful form submissions alike; more than five requests from the same IP within 10 seconds will block that IP for 10 seconds.

If the passcode is shared, rotate `PASSCODE` in Pages secrets and redeploy; active browser sessions remain valid until their 12-hour cookie expires.

Until the production secrets are set and this version is redeployed, the public site is not yet protected by this code.
