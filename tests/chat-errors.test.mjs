import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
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
