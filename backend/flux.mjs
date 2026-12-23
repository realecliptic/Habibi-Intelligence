import { signGemmaRequest } from '../src/gemma-relay-contract.ts';
import {
  FLUX_IMAGE_LIMIT, FLUX_MODEL, FLUX_USAGE_PROVIDER, FLUX_RELAY_PATH, REFERENCE_LIMIT, REFERENCE_SEARCH_HEADER, REFERENCE_SOURCES_HEADER,
  fluxImageSize, fluxNeuronEstimate, imageReplyText, validFluxPrompt,
} from '../src/flux-contract.ts';
import { claim, commitReply, release, trackGeneration } from './generation.mjs';
import { finalizeUsage, periods, reserveUsage } from './usage.mjs';
import { safeSourceUrl } from '../src/web-search-contract.ts';
import { reserveImageSearch } from './web-search.mjs';
import { reducesSensitive } from './sensitive-content.mjs';
import { transaction, WorkspaceError } from './storage.mjs';

const fail = (status, code) => { throw new WorkspaceError(status, code); };

/** What the relay may answer with. The first code of each status is used when the answer names no other. */
const relayFailures = {
  409: ['image_reference_missing'],
  422: ['image_prompt_blocked', 'image_safety_blocked', 'image_model_refused', 'image_sensitive'],
  429: ['image_provider_limit', 'workers_ai_allowance', 'image_busy'],
  502: ['image_invalid'],
  503: ['image_unavailable', 'image_safety_unavailable', 'image_model_unavailable', 'image_reference_unavailable'],
  504: ['image_timed_out'],
};

function referenceSources(header) {
  try {
    const sources = JSON.parse(decodeURIComponent(header));
    return sources.flatMap(({ url }) => safeSourceUrl(url) ? [{ url: safeSourceUrl(url) }] : []).slice(0, REFERENCE_LIMIT);
  } catch { return []; }
}

/** `reference.lookup` asks the relay to find photos of a named thing first. `reference.done` hears whether it searched, and which pages it used. */
export function fluxAdapter(key) {
  return async (prompt, stopped, reduceSensitive, reference) => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({ prompt, ...(reduceSensitive && { reduceSensitive }), ...(reference && { lookup: reference.lookup }) });
    const response = await fetch('https://intelligence.habibiland.org' + FLUX_RELAY_PATH, {
      method: 'POST', body, signal: AbortSignal.any([AbortSignal.timeout(55_000), ...(stopped ? [stopped] : [])]), redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'X-HI-Flux-Time': timestamp,
        'X-HI-Flux-Signature': await signGemmaRequest(key, timestamp, 'flux2:' + body) },
    });
    reference?.done({ unused: response.headers.get(REFERENCE_SEARCH_HEADER) === 'unused',
      sources: referenceSources(response.headers.get(REFERENCE_SOURCES_HEADER)) });
    if (!response.ok) {
      const { error } = await response.json().catch(() => ({}));
      const code = relayFailures[response.status]?.find((known) => known === error) ?? relayFailures[response.status]?.[0] ?? 'image_unavailable';
      const provider = Number(response.headers.get('X-HI-Provider-Code')) || undefined;
      console.warn(JSON.stringify({ event: 'image_failed', code, provider, status: response.status }));
      fail(relayFailures[response.status] ? response.status : 503, code);
    }
    if (response.headers.get('Content-Type') !== 'image/jpeg' || !response.body) fail(503, 'image_unavailable');
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > FLUX_IMAGE_LIMIT) fail(502, 'image_invalid');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  };
}

export function imageSettings(db, configured) {
  const { personal, guest, daily, guestDaily, sharedDaily } = db.prepare('SELECT * FROM flux_settings WHERE id = 1').get();
  return { configured, personal: Boolean(personal), guest: Boolean(guest), daily, guestDaily, sharedDaily };
}

export function updateImageSettings(db, config, configured) {
  if (typeof config.personal !== 'boolean' || typeof config.guest !== 'boolean' ||
      ![config.daily, config.guestDaily, config.sharedDaily].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 100)) {
    fail(400, 'invalid_limit');
  }
  db.prepare('UPDATE flux_settings SET personal = ?, guest = ?, daily = ?, guestDaily = ?, sharedDaily = ? WHERE id = 1')
    .run(Number(config.personal), Number(config.guest), config.daily, config.guestDaily, config.sharedDaily);
  return imageSettings(db, configured);
}

export function personalImageUsage(db, subject) {
  const used = db.prepare(`SELECT count(*) AS requests FROM usage
    WHERE subject = ? AND provider = ? AND timestamp >= ? AND status <> 'disabled'`).get(subject, FLUX_USAGE_PROVIDER, periods().day);
  return { ...used, limit: imageSettings(db, true).daily };
}

export function imageAnalytics(db, configured) {
  const { day, month } = periods();
  const counts = db.prepare(`SELECT count(CASE WHEN timestamp >= ? THEN 1 END) AS today,
    count(*) AS month, count(CASE WHEN status = 'error' THEN 1 END) AS failed,
    count(CASE WHEN workspace = 'guest' AND timestamp >= ? THEN 1 END) AS guestToday,
    coalesce(sum(CASE WHEN timestamp >= ? THEN estimatedNeurons END),0) AS neurons
    FROM usage WHERE timestamp >= ? AND provider = ? AND status <> 'disabled'`).get(day, day, day, month, FLUX_USAGE_PROVIDER);
  const sharedNeurons = db.prepare('SELECT coalesce(sum(estimatedNeurons),0) AS n FROM usage WHERE timestamp >= ?').get(day).n;
  return { ...imageSettings(db, configured), ...counts, sharedNeurons };
}

export function imagePrompt(value) {
  if (!validFluxPrompt(value)) fail(400, 'image_prompt_invalid');
  return value.trim();
}

function checkStorage(db, owner, conversation, extra) {
  const size = db.prepare(`SELECT coalesce(sum(length(bytes)),0) AS ownerBytes,
    coalesce(sum(CASE WHEN conversation = ? THEN length(bytes) END),0) AS chatBytes
    FROM generated_images WHERE owner = ?`).get(conversation, owner);
  if (size.ownerBytes + extra > 100 * 1024 * 1024 || size.chatBytes + extra > 5 * 1024 * 1024) fail(409, 'image_storage_limit');
}

export function checkImageStorage(db, owner, conversation) {
  checkStorage(db, owner, conversation, 0);
}

export async function generateImage(db, { adapter, owner, conversation, promptId, prompt, subject, attemptId, guest, verify = () => {}, collaboration, notify, lookup = false }) {
  if (!adapter) fail(503, 'image_unavailable');
  if (!imageSettings(db, true)[guest ? 'guest' : 'personal']) fail(403, 'image_disabled');
  let job;
  if (conversation) {
    const userMessage = db.prepare(`SELECT text, imagePrompt FROM messages WHERE owner = ? AND conversation = ?
      AND id = ? AND role = 'user'`).get(owner, conversation, promptId);
    if (!userMessage?.imagePrompt) fail(409, 'prompt_not_current');
    prompt = userMessage.text;
  }
  const description = imagePrompt(prompt);
  // A small deny list handles obvious violations before model moderation and allowance reservation.
  if (/\b(?:nsfw|porn(?:ography)?|nudes?|nudity|child sexual|underage|jailbait|deepfake)\b/iu.test(description.normalize('NFKC'))) {
    fail(422, 'image_prompt_blocked');
  }
  if (conversation) {
    job = claim(db, owner, conversation, promptId, undefined, true);
    if (job.message) return job.message;
  }
  let reservation;
  const work = job && trackGeneration(owner, conversation, promptId, attemptId);
  try {
    if (job) checkStorage(db, owner, conversation, 1);
    reservation = reserveUsage(db, subject, FLUX_USAGE_PROVIDER, undefined, owner, collaboration, { id: attemptId, guest });
    verify();
    const search = lookup && reserveImageSearch(db, subject);
    let sources = [];
    const bytes = Buffer.from(await adapter(description, work?.signal, reducesSensitive(db, owner, conversation), lookup ? {
      lookup: search ? 'web' : 'unavailable',
      done(result) {
        if (result.unused) search?.giveBack();
        sources = result.sources;
      },
    } : undefined));
    if (work?.signal.aborted) fail(409, 'generation_stopped');
    const size = fluxImageSize(bytes);
    if (!size) fail(502, 'image_invalid');
    verify();
    const saved = transaction(db, () => {
      let message;
      if (job) {
        checkStorage(db, owner, conversation, bytes.length);
        message = commitReply(db, owner, conversation, job.reply, undefined, imageReplyText(sources), null);
        db.prepare('INSERT INTO generated_images(owner, conversation, message, prompt, width, height, bytes, model) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(owner, conversation, message.id, promptId, size.width, size.height, bytes, FLUX_MODEL);
      } else {
        message = { id: attemptId, role: 'assistant', text: imageReplyText(sources), timestamp: new Date().toISOString() };
      }
      finalizeUsage(db, reservation, 'success');
      db.prepare('UPDATE usage SET estimatedNeurons = ? WHERE id = ? AND model = ?')
        .run(fluxNeuronEstimate(size, sources.length > 0), reservation, FLUX_MODEL);
      return { ...message, generatedImage: { ...size, model: FLUX_MODEL, ...(job && { promptId }), ...(!job && { data: bytes.toString('base64') }) } };
    });
    notify?.('image', saved.id);
    return saved;
  } catch (error) {
    transaction(db, () => {
      if (job) release(db, owner, conversation, job.reply);
      if (reservation) finalizeUsage(db, reservation, 'error');
      // No image was asked of FLUX, so it doesn't count towards the daily images. The small checks still count as AI use.
      if (reservation && ['image_reference_missing', 'image_reference_unavailable'].includes(error.message)) {
        db.prepare("UPDATE usage SET status = 'disabled', estimatedNeurons = 40 WHERE id = ?").run(reservation);
      }
    });
    if (work?.signal.aborted) fail(409, 'generation_stopped');
    if (['workers_ai_allowance', 'image_limit'].includes(error.message)) notify?.('usage', 'usage-' + new Date().toISOString().slice(0, 10));
    else if (reservation && error.message !== 'image_reference_unavailable' && (!(error instanceof WorkspaceError) || error.status >= 500)) notify?.('failure', reservation);
    if (error instanceof WorkspaceError) throw error;
    if (error?.name === 'TimeoutError') fail(504, 'image_timed_out');
    fail(503, 'image_unavailable');
  } finally {
    work?.done();
  }
}

export function sendGeneratedImage(db, response, owner, conversation, message) {
  const image = db.prepare('SELECT bytes FROM generated_images WHERE owner = ? AND conversation = ? AND message = ?')
    .get(owner, conversation, message);
  if (!image) fail(404, 'conversation_not_found');
  response.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(image.bytes);
}
