# Enable FLUX.2 Klein 4B

The Worker calls FLUX.2 Klein 4B with a 1024 × 1024 output. Cloudflare fixes the generation at four steps. Gemma checks the prompt and the image before it is returned. The app sends only the image prompt to the generation relay. It does not send chat history, files, Memory or account preferences.

1. Confirm the Cloudflare account is on **Workers Free**. Do not enable this integration on a plan with paid usage. Keep the existing Workers AI and backend transport bindings.
2. Set the non-secret Worker runtime variable `HI_WORKERS_FREE_VERIFIED=true` in the existing Worker settings. Set `HI_WORKERS_FREE_VERIFIED=true` and `HI_FLUX_ENABLED=true` in the existing Pi backend environment.
3. Back up the Pi database and rehearse the schema 18 → 19 migration on a copy. Deploy the Worker first, then update the Pi backend. The Worker still serves the old relay during the cutover. The Pi starts using the FLUX.2 relay after its update. No additional provider credentials are required.
4. Open **Settings → Administration → Image generation** to set Personal, Guest and combined daily image limits. Personal starts enabled and Guest starts disabled. Guest counts are shared across PIN users and also rate limited by a pseudonymous IP identifier.
5. In a Personal chat use **Attach → Create image**, send a benign text prompt and verify the preview, download, regeneration and history after a reload. Test with a second account before enabling Guest generation.

The app reserves estimated neurons for Gemma text and FLUX before sending requests and reconciles when a successful result reports usable information. It retains conservative reservations on uncertain and failed calls. The app budget is 9,500 estimated neurons per UTC day. The Cloudflare account must remain on the Free plan for its enforced account-wide cap, which also covers unrelated Workers AI usage. A 1024 × 1024 FLUX.2 render uses about 104 neurons before the Gemma checks. The app estimates 130 neurons for a successful image including moderation. Existing usage counts toward the same daily limits. Daily limits reset at midnight UTC.

Saved images are JPEG BLOBs in the existing SQLite database and follow the permissions, deletion, backup and export rules of their chat. Guest and temporary images remain in the open tab. Explicit regeneration uses another request and keeps the earlier image available. The workspace currently accepts text prompts for image generation. Old images retain their FLUX.1 Schnell caption, and new images carry their FLUX.2 model attribution through sharing and exports.

[Model schema](https://developers.cloudflare.com/workers-ai/models/flux-2-klein-4b/) · [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)

## Progress while an image is created

Cloudflare documents a single response for FLUX.2 Klein 4B: the finished image as Base64. It has no streaming, step reports, previews, queue position or timing. The percentage is therefore an estimate, and the interface always shows it with ≈.

- `src/image-generation/progress.ts` holds the estimate. `IMAGE_PROGRESS.fallbackMs` is used until a device has its own history, and the other values there set the history length, the cap and when a wait counts as long.
- The browser stores only durations, under `hi-image-timing-v1`, and the start time of images in progress, under `hi-image-runs-v1`.
- A model or output size change starts a new history.
- Stopping an image cancels the request on the Pi and discards the result. The attempt still counts, because Cloudflare may already have done the work.

To try it without a model, start the fixture with `HI_FIXTURE_FLUX=1 node tests/local-workspace.mjs` and open `/__fixture/image?ms=20000` to choose how long the next images take. Add `&error=image_timed_out&status=504` to make them fail. The simulation lives only in `tests/` and is never part of a build.
