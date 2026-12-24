# Enable FLUX.2 Klein 4B

The Worker calls FLUX.2 Klein 4B with a 1024 × 1024 output. Cloudflare fixes the generation at four steps. Gemma checks the prompt and the image before it is returned. The app sends only the image prompt and two switches (reduce sensitive content, look up photos) to the generation relay. It does not send chat history, files, Memory or account preferences.

1. Confirm the Cloudflare account is on **Workers Free**. Do not enable this integration on a plan with paid usage. Keep the existing Workers AI and backend transport bindings.
2. Set the non-secret Worker runtime variable `HI_WORKERS_FREE_VERIFIED=true` in the existing Worker settings. Set `HI_WORKERS_FREE_VERIFIED=true` and `HI_FLUX_ENABLED=true` in the existing Pi backend environment.
3. Back up the Pi database and rehearse the schema 18 → 19 migration on a copy. Deploy the Worker first, then update the Pi backend. The Worker still serves the old relay during the cutover. The Pi starts using the FLUX.2 relay after its update. No additional provider credentials are required.
4. Open **Settings → Administration → Image generation** to set Personal, Guest and combined daily image limits. Personal starts enabled and Guest starts disabled. Guest counts are shared across PIN users and also rate limited by a pseudonymous IP identifier.
5. In a Personal chat use **Attach → Create image**, send a benign text prompt and verify the preview, download, regeneration and history after a reload. Test with a second account before enabling Guest generation.

The app reserves estimated neurons for Gemma text and FLUX before sending requests and reconciles when a successful result reports usable information. It retains conservative reservations on uncertain and failed calls. The app budget is 9,500 estimated neurons per UTC day. The Cloudflare account must remain on the Free plan for its enforced account-wide cap, which also covers unrelated Workers AI usage. A 1024 × 1024 FLUX.2 render uses about 104 neurons before the Gemma checks. The app estimates 130 neurons for a successful image including moderation. Existing usage counts toward the same daily limits. Daily limits reset at midnight UTC.

Saved images are JPEG BLOBs in the existing SQLite database and follow the permissions, deletion, backup and export rules of their chat. Guest and temporary images remain in the open tab. Explicit regeneration uses another request and keeps the earlier image available. The workspace currently accepts text prompts for image generation. Old images retain their FLUX.1 Schnell caption, and new images carry their FLUX.2 model attribution through sharing and exports.

[Model schema](https://developers.cloudflare.com/workers-ai/models/flux-2-klein-4b/) · [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)

## Real photos for named things

FLUX draws products from memory and guesses the ones it doesn't know. When a description names a specific product, vehicle, building or place, the Worker (`functions/_image-reference.ts`) looks it up first:

1. Gemma reads the description and answers with the name, or NONE. This runs next to the safety check. A refused description is never searched for.
2. Exa searches for that name only. Internal and private wording is never sent.
3. The Worker downloads up to six photos, and six more if none of them fits or the important side is partly covered in all of them. The Images binding (`IMAGES`) shrinks them below 512 × 512, the model's limit.
4. Gemma picks up to three that show exactly that thing, without people, and lists its most distinctive parts.
5. FLUX draws from the photos, without logos. The name is replaced by a plain word such as "phone", because FLUX otherwise draws the older model it remembers. The finished image goes through the usual safety check.
6. The pages are linked under the image. They are stored in the text of the reply (`imageReplyText`), so there is no database change.

If the best photo shows several of the thing, such as a row of colours, the fully visible one is cut out of the photo that was already downloaded, and described on its own. A photo that hides part of the important side is never used, because FLUX would invent the rest.

The Worker logs `image_reference_photos` with counts and times only: how many photos were found, loaded and chosen.

If no photo fits, or no lookup is possible, nothing is drawn. The card shows IMG-107 or IMG-308 with **Create anyway**, which sends `guess: true`. These two don't use up a daily image.

- **Cost:** one Exa search from the web search allowance, given back when the description names nothing specific. About 40 neurons for the extra Gemma answers and FLUX inputs. At most sixteen image transformations from Cloudflare's 5,000 free ones a month. On the free plan more are refused, not charged.
- **Limits:** one named thing per image. FLUX can still get small details wrong. People and fictional characters are never looked up. Some sites refuse downloads. On 24 December 2026 Apple's newsroom refused (403) the photos of the iPhone 18 Pro Max for a test Worker, so the answer there is IMG-107 when no other page shows a whole back.
- **Release order:** Worker first, then the Pi, because the old Worker rejects the new `lookup` field. Roll back the Pi first.

On 23 December 2026 three real photos gave a recognisable Bose S1 Pro+ and iPhone 18 Pro Max. Without photos the Bose was refused (3030) or invented.

## Progress while an image is created

Cloudflare documents a single response for FLUX.2 Klein 4B: the finished image as Base64. It has no streaming, step reports, previews, queue position or timing. The percentage is therefore an estimate, and the interface always shows it with ≈.

- `src/image-generation/progress.ts` holds the estimate. `IMAGE_PROGRESS.fallbackMs` is used until a device has its own history, and the other values there set the history length, the cap and when a wait counts as long.
- The browser stores only durations, under `hi-image-timing-v1`, and the start time of images in progress, under `hi-image-runs-v1`.
- A model or output size change starts a new history.
- Stopping an image cancels the request on the Pi and discards the result. The attempt still counts, because Cloudflare may already have done the work.

To try it without a model, start the fixture with `HI_FIXTURE_FLUX=1 node tests/local-workspace.mjs` and open `/__fixture/image?ms=20000` to choose how long the next images take. Add `&error=image_timed_out&status=504` to make them fail. The simulation lives only in `tests/` and is never part of a build.

## When an image fails

The card explains what happened and what to do, in the person's language, and shows a reference. The texts are in `src/image-generation/error-codes.ts`. Cloudflare's own [error number](https://developers.cloudflare.com/workers-ai/platform/errors/) is written to the Worker and Pi logs as `provider`, without the prompt or Cloudflare's text. On the Pi, look for `image_failed`.

| Reference | Code | Meaning |
| --- | --- | --- |
| IMG-101 | `image_prompt_invalid` | The description is empty or longer than 2,048 characters |
| IMG-102 | `image_prompt_blocked` | Our check refused the description |
| IMG-103 | `image_safety_blocked` | Our check refused the finished image |
| IMG-104 | `image_model_refused` | Cloudflare refused it (3030) |
| IMG-105 | `image_edit_unsupported` | Editing an image was asked for |
| IMG-106 | `image_sensitive` | The rules allow it, but it could disturb and "Reduce sensitive content" is on. See SENSITIVE_CONTENT.md |
| IMG-107 | `image_reference_missing` | No reliable photo of the named thing was found. See above |
| IMG-201 | `image_limit` | The workspace's daily image limit is reached |
| IMG-202 | `workers_ai_allowance` | The free daily Workers AI allowance is used (3036, 4006, or our own budget) |
| IMG-203 | `image_provider_limit` | Another Cloudflare limit |
| IMG-204 | `image_rate_limited` | Too many requests in a minute |
| IMG-205, IMG-206 | `image_storage_limit`, `message_limit` | The chat is full |
| IMG-207 | `collaborator_limit` | An editor used all the requests the chat's owner allows |
| IMG-300 | anything else | Not specific to images |
| IMG-301 | `image_unavailable` | An unknown failure. Read the logs |
| IMG-302 | `image_busy` | Cloudflare is out of capacity (3040) |
| IMG-303 | `image_timed_out` | It took too long (3007, 3008, or our own limit) |
| IMG-304 | `image_safety_unavailable` | Our check could not finish |
| IMG-305 | `image_model_unavailable` | The model or account needs attention (3023, 3041, 3042, 5007, 5016, 5018, 5028, 5035) |
| IMG-306 | `image_invalid` | The answer was not a usable image |
| IMG-307 | `image_disabled` | Image generation is off in Administration |
| IMG-308 | `image_reference_unavailable` | The photo lookup failed, or no web search is left |
| IMG-401 | `image_connection_lost` | The connection dropped |
| IMG-402 | `image_duplicate`, `generation_in_progress` | The request was already sent |
| IMG-403 | `prompt_not_current`, `conversation_changed` | The chat changed in the meantime |
| IMG-404 | `sign_in_required` | The session ended |

Error 3030 reads "Your output has been flagged". Cloudflare does not document what causes it. On 22 December 2026 the same scene was refused twice with an Apple logo and accepted without it.
