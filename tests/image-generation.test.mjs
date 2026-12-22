import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { fluxAdapter, generateImage } from '../backend/flux.mjs';
import { IMAGE_ERRORS, imageError } from '../src/image-generation/error-codes.ts';
import { generationStatus, stopConversation } from '../backend/generation.mjs';
import { createConversation, getConversation, openWorkspace } from '../backend/storage.mjs';
import { FLUX_USAGE_PROVIDER } from '../src/flux-contract.ts';
import {
  endImageRun, estimateDuration, estimatedProgress, findImageRun, IMAGE_PROGRESS, IMAGE_SETTINGS, imageDurations, isSlow,
  recordDuration, secondsLeft, stageLabel, startImageRun,
} from '../src/image-generation/progress.ts';

const { cap, fallbackMs, history, longestMs, shortestMs, trusted } = IMAGE_PROGRESS;

function browser(t) {
  const entries = new Map();
  const listeners = new Set();
  const page = { hidden: false, addEventListener: (_type, run) => listeners.add(run), removeEventListener: (_type, run) => listeners.delete(run),
    show(hidden) { page.hidden = hidden; for (const run of listeners) run(); } };
  const globals = { document: page, localStorage: {
    getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value),
  } };
  for (const [name, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]);
  }
  return { entries, page };
}

test('the estimate learns from recent durations and ignores slow outliers', () => {
  assert.equal(estimateDuration([]), fallbackMs);
  assert.equal(estimateDuration([], 20_000), 20_000);
  assert.ok(estimateDuration([3000]) > 3000 && estimateDuration([3000]) < fallbackMs);
  assert.equal(estimateDuration([6000, 6200, 5800, 6100]), 6050);
  assert.ok(estimateDuration([6000, 6200, 5800, 55_000, 6100, 48_000]) < 6500);
  // A lasting change takes over once it fills the recent history.
  assert.equal(estimateDuration([...Array(30).fill(5000), ...Array(history).fill(20_000)]), 20_000);
  assert.equal(estimateDuration([1, 1, 1]), shortestMs);
  assert.equal(estimateDuration(Array(5).fill(900_000)), longestMs);
  assert.equal(estimateDuration([NaN, -4, Infinity, '7']), fallbackMs);
});

test('progress always rises, never jumps and never completes on its own', () => {
  for (const estimate of [2000, 5000, 10_000, 20_000, 45_000]) {
    assert.equal(estimatedProgress(0, estimate), 0);
    assert.equal(estimatedProgress(-500, estimate), 0);
    let last = 0;
    for (let elapsed = 50; elapsed <= 300_000; elapsed += 50) {
      const value = estimatedProgress(elapsed, estimate);
      assert.ok(value > last && value < cap, `${elapsed} of ${estimate}: ${value}`);
      assert.ok(value - last < 7.5);
      last = value;
    }
    const expected = estimatedProgress(estimate, estimate);
    assert.ok(expected > 85 && expected < 90);
  }
});

test('stages follow the percentage, and a long wait says so', () => {
  assert.deepEqual([0, 9.9, 10, 30, 60, 85, 100].map((value) => stageLabel(value)), ['Preparing your image…', 'Preparing your image…',
    'Composing the scene…', 'Creating your image…', 'Adding details…', 'Finishing touches…', 'Finishing touches…']);
  assert.equal(stageLabel(94, true), 'Taking a little longer than usual…');
  assert.equal(isSlow(9000, 2000), false);
  assert.equal(isSlow(13_000, 9000), false);
  assert.equal(isSlow(15_000, 9000), true);
  const run = { startedAt: 0, estimateMs: 10_000, trusted: true };
  assert.equal(secondsLeft(run, 4000), 6);
  assert.equal(secondsLeft(run, 9000), undefined);
  assert.equal(secondsLeft({ ...run, trusted: false }, 4000), undefined);
});

test('only durations are stored, and only for the current settings', (t) => {
  const { entries } = browser(t);
  recordDuration(9000, 'another-model|512x512');
  for (let index = 0; index < history + 5; index++) recordDuration(6000 + index);
  recordDuration(20);
  recordDuration(NaN);
  assert.equal(imageDurations().length, history);
  assert.equal(imageDurations().at(-1), 6000 + history + 4);
  const saved = JSON.parse(entries.get('hi-image-timing-v1'));
  assert.deepEqual(Object.keys(saved), [IMAGE_SETTINGS]);
  assert.ok(saved[IMAGE_SETTINGS].every(Number.isInteger));
  entries.set('hi-image-timing-v1', '{broken');
  assert.deepEqual(imageDurations(), []);
});

test('a run continues from its real start, and hidden time is not learned', (t) => {
  const { entries, page } = browser(t);
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  let clock = 0;
  t.mock.method(performance, 'now', () => clock);
  const first = startImageRun('first');
  t.mock.timers.tick(4000);
  assert.equal(findImageRun('first'), first.run);
  // After a restart only the saved copy is left.
  const saved = JSON.parse(entries.get('hi-image-runs-v1'));
  assert.deepEqual(saved.first, first.run);
  clock = 6000;
  first.end(true);
  assert.deepEqual(imageDurations(), [6000]);
  assert.equal('first' in JSON.parse(entries.get('hi-image-runs-v1')), false);

  const hidden = startImageRun('hidden');
  page.show(true);
  page.show(false);
  clock = 90_000;
  hidden.end(true);
  startImageRun('failed').end(false);
  assert.deepEqual(imageDurations(), [6000]);

  const now = Date.now();
  assert.equal(findImageRun('elsewhere', new Date(now - 5000).toISOString()).startedAt, now - 5000);
  assert.equal(findImageRun('old', new Date(now - 3_600_000).toISOString()).startedAt, now);
  assert.equal(findImageRun('ahead', new Date(now + 5000).toISOString()).startedAt, now);
  endImageRun('elsewhere');
  assert.equal(findImageRun('elsewhere').startedAt, now);
  assert.equal(trusted > 1, true);
});

test('stopping an image frees the chat, saves nothing and still counts the attempt', async (t) => {
  const db = openWorkspace(':memory:');
  t.after(() => db.close());
  const image = await readFile(new URL('./fixtures/flux-1024.jpg', import.meta.url));
  const owner = 'owner', id = randomUUID(), promptId = randomUUID(), attemptId = randomUUID();
  db.prepare('INSERT INTO accounts(id) VALUES (?)').run(owner);
  createConversation(db, owner, { id, title: 'Image', provider: 'Gemma', firstMessage: { id: promptId, text: 'A lake', attachments: [], imagePrompt: true } });
  db.prepare('UPDATE provider_limits SET perMinute = 100 WHERE provider = ?').run(FLUX_USAGE_PROVIDER);
  const events = [];
  const request = { owner, conversation: id, promptId, subject: 'subject', attemptId, notify: (kind) => events.push(kind) };
  let calls = 0;
  const generated = generateImage(db, { ...request, adapter: (_prompt, stopped) => {
    calls++;
    return new Promise((_resolve, reject) => stopped.addEventListener('abort', () => reject(stopped.reason)));
  } });
  const outcome = assert.rejects(generated, { status: 409, message: 'generation_stopped' });
  assert.deepEqual(generationStatus(db, owner, id, promptId), { state: 'running', stoppable: true, attemptId });
  await stopConversation(owner, id, promptId, randomUUID());
  assert.equal(generationStatus(db, owner, id, promptId).state, 'running');
  await stopConversation(owner, id, promptId, attemptId);
  await outcome;
  assert.equal(generationStatus(db, owner, id, promptId).state, 'idle');
  assert.equal(getConversation(db, owner, id).messages.length, 1);
  assert.deepEqual(events, []);
  assert.equal(db.prepare('SELECT status FROM usage WHERE id = ?').get(attemptId).status, 'error');
  assert.equal(calls, 1);

  // An image that arrives at the same moment is dropped as well.
  const late = generateImage(db, { ...request, attemptId: 'late', adapter: async () => {
    void stopConversation(owner, id, promptId, 'late');
    return image;
  } });
  await assert.rejects(late, { message: 'generation_stopped' });

  const saved = await generateImage(db, { ...request, attemptId: randomUUID(), adapter: async () => image });
  assert.equal(saved.generatedImage.promptId, promptId);
  assert.equal(generationStatus(db, owner, id, promptId).state, 'complete');
  assert.deepEqual(events, ['image']);
});

test('every image failure has its own reference, and the Pi passes on what the relay says', async (t) => {
  assert.equal(new Set(Object.values(IMAGE_ERRORS).map(({ reference }) => reference)).size, Object.keys(IMAGE_ERRORS).length);
  assert.equal(imageError('something_new').reference, 'IMG-300');
  assert.equal(imageError('storage_unavailable').reference, 'IMG-401');
  assert.equal(imageError('provider_quota_reached'), IMAGE_ERRORS.image_limit);
  const logged = [];
  t.mock.method(console, 'warn', (line) => logged.push(line));
  for (const [status, error, expected, provider] of [
    [422, 'image_model_refused', 'image_model_refused', 3030], [422, 'image_prompt_blocked', 'image_prompt_blocked'],
    [429, 'image_busy', 'image_busy', 3040], [429, 'unknown_code', 'image_provider_limit'],
    [504, 'image_timed_out', 'image_timed_out', 3007], [500, 'route_failed', 'image_unavailable'],
  ]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ error }, { status, headers: provider ? { 'X-HI-Provider-Code': String(provider) } : {} }));
    await assert.rejects(fluxAdapter('a'.repeat(64))('Private words'), { message: expected, status: status === 500 ? 503 : status });
    assert.ok(IMAGE_ERRORS[expected]);
    assert.deepEqual(JSON.parse(logged.at(-1)), { event: 'image_failed', code: expected, ...(provider && { provider }), status });
  }
  assert.doesNotMatch(logged.join(), /Private words/u);
});
