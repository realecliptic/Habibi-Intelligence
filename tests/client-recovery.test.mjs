import assert from 'node:assert/strict';
import test from 'node:test';
import { streamReply } from '../src/generation-stream.ts';
import { openVault, saveCopy } from '../public/pwa/vault.js';

test('a dropped reply stream recovers after repeated failed status checks', async (t) => {
  const message = { id: 'reply', role: 'assistant', text: 'Saved on the server' };
  let generationPosts = 0;
  let statusChecks = 0;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (options.method === 'POST') {
      generationPosts++;
      throw new TypeError('Connection lost during the stream');
    }
    statusChecks++;
    if (statusChecks < 5) {
      if (statusChecks % 2 === 1) throw new TypeError('Connection unavailable');
      return new Response(null, { status: 503 });
    }
    return Response.json({ state: 'complete', message });
  });
  const reply = await streamReply('chat', 'prompt', 'standard', new AbortController().signal, {}, () => {});
  assert.deepEqual(reply, message);
  assert.equal(generationPosts, 1);
  assert.equal(statusChecks, 5);
});

test('a full offline vault preserves every copy and still lets users refresh an existing copy', async (t) => {
  const owner = 'test-account';
  const entries = new Map([['hi-offline-owner-v1', owner]]);
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => entries.get(key) ?? null,
    removeItem: (key) => entries.delete(key),
    setItem: (key, value) => entries.set(key, value),
  } });
  t.after(() => {
    if (storageDescriptor) Object.defineProperty(globalThis, 'localStorage', storageDescriptor);
    else delete globalThis.localStorage;
  });
  const password = 'test-passphrase-123';
  const chat = (id, title = 'Chat ' + id) => ({ id, title, messages: [] });
  for (let id = 1; id <= 15; id++) await saveCopy(owner, password, chat(id));
  const before = entries.get('hi-offline-vault-v1');
  await assert.rejects(saveCopy(owner, password, chat(16)), /up to 15 offline copies/u);
  assert.equal(entries.get('hi-offline-vault-v1'), before);
  await saveCopy(owner, password, chat(1, 'Updated chat'));
  const copies = await openVault(password);
  assert.equal(copies.length, 15);
  assert.equal(copies.find(({ id }) => id === 1)?.title, 'Updated chat');
  assert.equal(copies.some(({ id }) => id === 16), false);
});
