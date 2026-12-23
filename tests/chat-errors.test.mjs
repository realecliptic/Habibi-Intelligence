import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createServer as createVite } from 'vite';
import { GEMMA_MODEL } from '../src/gemma-relay-contract.ts';
import { CHAT_ERRORS, chatError, knownChatError } from '../src/chat-errors.ts';
import { IMAGE_ERRORS } from '../src/image-generation/error-codes.ts';

test('every chat error has its own reference, listed in the docs', async () => {
  const references = Object.values(CHAT_ERRORS).map(({ reference }) => reference).concat(chatError('something_new').reference);
  assert.equal(new Set(references).size, references.length);
  const images = new Set(Object.values(IMAGE_ERRORS).map(({ reference }) => reference));
  const docs = await readFile(new URL('../CHAT_ERRORS.md', import.meta.url), 'utf8');
  for (const reference of references) {
    assert.ok(!images.has(reference), reference);
    assert.ok(docs.includes(reference), reference);
  }
});

test('related chat errors share one explanation, and unknown ones still get a reference', () => {
  assert.equal(chatError('prompt_not_current'), CHAT_ERRORS.conversation_changed);
  assert.equal(chatError('workers_ai_allowance'), CHAT_ERRORS.provider_daily_allowance);
  assert.equal(knownChatError('something_new'), undefined);
  assert.equal(chatError('something_new').reference, 'CHAT-300');
});

test('a used-up daily allowance is told apart from a short limit, from the Worker to the person', async (t) => {
  const vite = await createVite({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, ws: false }, appType: 'custom' });
  t.after(() => vite.close());
  const { relayGemma } = await vite.ssrLoadModule('/functions/_gemma.ts');
  const { gemmaAdapter } = await vite.ssrLoadModule('/backend/gemma.ts');
  const { providerError } = await import('../backend/usage.mjs');
  const key = 'a'.repeat(64);
  let failure;
  const ai = { async run() { throw new Error(failure); } };
  t.mock.method(globalThis, 'fetch', (url, init) => relayGemma(new Request(url, { ...init, redirect: 'manual', signal: undefined }), key, ai));
  const adapter = gemmaAdapter({ key });
  const ask = () => adapter.generate({ model: GEMMA_MODEL, messages: [{ role: 'system', text: 'Help' }, { role: 'user', text: 'Hello' }], maxOutputTokens: 256 }).then(assert.fail, (error) => providerError(adapter, error));
  failure = '4006: you have used up your daily free allocation of 10,000 neurons';
  const daily = await ask();
  assert.deepEqual([daily.status, daily.message], [429, 'provider_daily_allowance']);
  assert.equal(chatError(daily.message).reference, 'CHAT-202');
  failure = '3040: rate limit';
  assert.equal((await ask()).message, 'provider_rate_limited');
});
