import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { CHAT_ERRORS, chatError } from '../src/chat-errors.ts';
import { IMAGE_ERRORS } from '../src/image-generation/error-codes.ts';
import { LANGUAGE_DETAILS, RTL_LANGUAGES, WORKSPACE_LANGUAGES } from '../src/workspace-contract.ts';

const locales = new URL('../src/locales/', import.meta.url);
const translated = WORKSPACE_LANGUAGES.filter((code) => code !== 'en');
const packs = Object.fromEntries(await Promise.all(translated.map(async (code) =>
  [code, (await import(new URL(`${code}.ts`, locales))).default])));

test('every workspace language has a pack, a native name and a usable locale', async () => {
  const files = (await readdir(locales)).map((file) => file.replace(/\.ts$/u, '')).sort();
  assert.deepEqual(files, [...translated].sort());
  assert.deepEqual(Object.keys(LANGUAGE_DETAILS).sort(), [...WORKSPACE_LANGUAGES].sort());
  assert.equal(new Set(WORKSPACE_LANGUAGES).size, WORKSPACE_LANGUAGES.length);
  assert.equal(new Set(Object.values(LANGUAGE_DETAILS).map(({ name }) => name)).size, WORKSPACE_LANGUAGES.length);
  for (const [code, { name, english, locale }] of Object.entries(LANGUAGE_DETAILS)) {
    assert.ok(name && english, code);
    assert.deepEqual(Intl.DateTimeFormat.supportedLocalesOf(locale), [locale], code);
    const direction = new Intl.Locale(code).maximize().script;
    assert.equal(RTL_LANGUAGES.has(code), ['Arab', 'Hebr'].includes(direction), code);
  }
});

test('every pack translates the same text and keeps its placeholders', () => {
  // Polish is the oldest pack and the reference for which text is translated.
  const keys = Object.keys(packs.pl).sort();
  assert.ok(keys.length > 500);
  for (const [code, pack] of Object.entries(packs)) {
    assert.deepEqual(Object.keys(pack).sort(), keys, code);
    for (const [source, text] of Object.entries(pack)) {
      assert.ok(text.trim(), `${code}: ${source}`);
      const placeholders = (value) => (value.match(/\{\w+\}/gu) ?? []).sort();
      assert.deepEqual(placeholders(text), placeholders(source), `${code}: ${source}`);
    }
  }
});

test('interface text used with t() is covered by the packs', async () => {
  const files = ['components/PersonalizationSettings.tsx', 'components/ConversationView.tsx'];
  for (const file of files) {
    const source = await readFile(new URL(`../src/${file}`, import.meta.url), 'utf8');
    for (const [, text] of source.matchAll(/\bt\('([^'\\]+)'\)/gu)) assert.ok(text in packs.pl, `${file}: ${text}`);
  }
});

test('every image error explains itself in every language', () => {
  for (const [code, { message }] of Object.entries(IMAGE_ERRORS)) {
    // Refused before anything is sent, as a notice above the message box, so it never reaches the card.
    if (code !== 'image_edit_unsupported') assert.ok(message in packs.pl, code);
  }
});

test('every chat error explains itself in every language', () => {
  for (const { reference, message } of [...Object.values(CHAT_ERRORS), chatError('something_new')]) {
    for (const [language, pack] of Object.entries(packs)) assert.ok(message in pack, `${language}: ${reference}`);
  }
});
