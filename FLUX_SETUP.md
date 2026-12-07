# Enable FLUX.1 Schnell

The Worker calls FLUX.1 Schnell with four steps. Gemma checks the prompt and the image before it is returned. The app sends only the image prompt to the generation relay. It does not send chat history, files, Memory or account preferences.

1. Confirm the Cloudflare account is on **Workers Free**. Do not enable this integration on a plan with paid usage. Keep the existing Workers AI and backend transport bindings.
2. Set the non-secret Worker runtime variable `HI_WORKERS_FREE_VERIFIED=true` in the existing Worker settings. Set `HI_WORKERS_FREE_VERIFIED=true` and `HI_FLUX_ENABLED=true` in the existing Pi backend environment.
3. Back up the Pi database, rehearse the schema v14 migration on a copy, then update the backend and Worker together. No additional provider credentials are required.
4. Open **Settings → Administration → Image generation** to set Personal, Guest and combined daily image limits. Personal starts enabled and Guest starts disabled. Guest counts are shared across PIN users and also rate limited by a pseudonymous IP identifier.
5. In a Personal chat use **Attach → Create image**, send a benign text prompt and verify the preview, download, regeneration and history after a reload. Test with a second account before enabling Guest generation.

The app reserves estimated neurons for Gemma text and FLUX before sending requests and reconciles when a successful result reports usable information. It retains conservative reservations on uncertain and failed calls. The app budget is 9,500 estimated neurons per UTC day. The Cloudflare account must remain on the Free plan for its enforced account-wide cap, which also covers unrelated Workers AI usage. Estimated values are not billing figures. Daily limits reset at midnight UTC.

Saved images are JPEG BLOBs in the existing SQLite database and follow the permissions, deletion, backup and export rules of their chat. Guest and temporary images remain in the open tab. Explicit regeneration uses another request and keeps the earlier image available. FLUX does not edit existing images.

[Model schema](https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/) · [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)
