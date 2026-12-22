import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createServer as createVite } from 'vite';
import { generateChatSummary } from '../backend/chat-summaries.mjs';
import { fluxAdapter, generateImage } from '../backend/flux.mjs';
import { respondToConversation, respondToTemporaryChat } from '../backend/generation.mjs';
import { personalModels, personalProviderAdapter } from '../backend/personal-providers.mjs';
import { prepareReply, reducesSensitive, sensitiveGuide, sensitiveStream } from '../backend/sensitive-content.mjs';
import { createConversation, getConversation, openWorkspace, searchConversations } from '../backend/storage.mjs';
import { providerError } from '../backend/usage.mjs';
import { createExaSearch } from '../backend/web-search.mjs';
import { FLUX_USAGE_PROVIDER } from '../src/flux-contract.ts';
import { GEMMA_REQUEST_CHARS, signGemmaRequest } from '../src/gemma-relay-contract.ts';
import { COVER_END, COVER_START, plainReply, replyParts } from '../src/sensitive-content.ts';
import { CUSTOM_INSTRUCTIONS_LIMIT, MESSAGE_LIMIT } from '../src/workspace-contract.ts';

const marked = 'Before.\n[[sensitive]]\nHard part.\n[[/sensitive]]\nAfter.';
const key = 'a'.repeat(64);

function workspace(t, preferences = {}) {
  const db = openWorkspace(':memory:');
  t.after(() => db.close());
  const owner = randomUUID();
  db.prepare('INSERT INTO accounts(id, preferences) VALUES (?, ?)').run(owner, JSON.stringify(preferences));
  db.prepare('UPDATE provider_limits SET perMinute = 100').run();
  db.prepare('UPDATE flux_settings SET guest = 1, daily = 100, guestDaily = 100, sharedDaily = 100 WHERE id = 1').run();
  return { db, owner };
}
const change = (db, owner, reduceSensitive) => db.prepare('UPDATE accounts SET preferences = json_patch(preferences, ?) WHERE id = ?')
  .run(JSON.stringify({ reduceSensitive }), owner);
function chat(db, owner, text = 'Tell me about the battle', extra = {}) {
  const id = randomUUID();
  const prompt = randomUUID();
  createConversation(db, owner, { id, title: 'Chat', provider: 'Gemma', firstMessage: { id: prompt, text, attachments: [], imagePrompt: false, ...extra } });
  return { id, prompt };
}
function recorder() {
  const events = [];
  return { events, destroyed: false, writeHead() {}, flushHeaders() {}, once() {}, off() {},
    write(line) { events.push(JSON.parse(line)); }, end(line) { if (line) events.push(JSON.parse(line)); },
    get text() { return events.filter(({ type }) => type === 'delta').map(({ text }) => text).join(''); },
    get message() { return events.find(({ type }) => type === 'done')?.message; } };
}
function model(reply, chunk = 3) {
  const adapter = { inputs: [], models: async () => [{ id: 'test', name: 'Test' }], classifyError: () => 'unavailable',
    async *stream(input) {
      adapter.inputs.push(input);
      for (let at = 0; at < reply.length; at += chunk) yield { type: 'delta', text: reply.slice(at, at + chunk) };
      yield { type: 'done', result: { text: reply } };
    } };
  return adapter;
}
const knowledge = async () => ({ text: '' });
const ask = async (db, owner, adapter, extra = {}, target = chat(db, owner)) => {
  const response = recorder();
  await respondToConversation(db, response, { owner, subject: owner, id: target.id, prompt: target.prompt, tone: 'standard', adapterFor: () => adapter, knowledge, ...extra });
  return { response, ...target };
};
const system = (adapter) => adapter.inputs.at(-1).messages[0].text;

test('the setting is on until an account turns it off, and always on for guests and shared chats', (t) => {
  const { db, owner } = workspace(t);
  const { id } = chat(db, owner);
  assert.equal(reducesSensitive(db, owner), true);
  change(db, owner, false);
  assert.equal(reducesSensitive(db, owner), false);
  assert.equal(reducesSensitive(db, owner, id), false);
  db.prepare('INSERT INTO conversation_shares(owner, conversation) VALUES (?, ?)').run(owner, id);
  assert.equal(reducesSensitive(db, owner, id), true);
  assert.equal(reducesSensitive(db, undefined), true);
  change(db, owner, true);
  assert.equal(reducesSensitive(db, owner), true);
});

test('however a reply is cut up, nothing hidden, half a marker or a swear word is streamed', () => {
  const reply = 'It was a fucking long war, 2 [notes].\n\n[[sensitive]]\nThe secret passage.\n[[/sensitive]]\n\nThen shit happened in Scunthorpe.';
  for (let size = 1; size <= reply.length; size++) {
    const push = sensitiveStream(true);
    let shown = '';
    for (let at = 0; at < reply.length; at += size) {
      shown += push(reply.slice(at, at + size));
      assert.doesNotMatch(shown, /secret|passage|fuck|shit|\[\[/iu, `${size}`);
    }
    assert.ok(shown.includes(COVER_START) && shown.includes(COVER_END), `${size}`);
    // The last word may wait for the finished reply. Everything before it is already right.
    assert.ok(shown.includes('f•••••• long war, 2 [notes].') && shown.includes('Then s••• happened in'), `${size}: ${shown}`);
  }
});

test('the finished reply keeps the covered passage between markers and closes one left open', () => {
  assert.deepEqual(replyParts(prepareReply(marked, true)).map(({ text, covered }) => [text.trim(), covered]), [['Before.', false], ['Hard part.', true], ['After.', false]]);
  assert.deepEqual(replyParts(prepareReply('A\n[[Sensitive]]\nB', true)).map(({ covered }) => covered), [false, true]);
  assert.equal(prepareReply('[[/sensitive]]Stray [[sensitive]][[/sensitive]]end', true).includes('<!--'), false);
  assert.equal(prepareReply(marked, true, false).includes('sensitive'), false);
  assert.equal(plainReply(prepareReply(marked, true)), 'Before.\n\nHard part.\n\nAfter.');
  assert.doesNotMatch(plainReply(prepareReply(marked, true), true), /Hard part/u);
});

test('ordinary words, links and other languages are left alone', () => {
  for (const text of ['Scunthorpe, shiitake, cockpit, Dickens, assassin, class and Essex.', 'https://example.org/shit', 'en retard, a fire retardant', 'The [[S1]] source and [x](y).',
    'Breast cancer, sexual health, the Holocaust and suicide prevention.', 'if (a < b) return [[1], [2]];']) {
    assert.equal(prepareReply(text, true), text);
    const push = sensitiveStream(true);
    assert.ok(text.startsWith(push(text).trimEnd()));
  }
});

test('when it is off, replies are untouched apart from stray markers', () => {
  assert.equal(prepareReply('Shit. ' + marked, false), 'Shit. Before.\n\nHard part.\n\nAfter.');
  const push = sensitiveStream(false);
  assert.equal(push('Shit happens. [[sens') + push('itive]]x'), 'Shit happens. x');
});

test('saved replies follow the setting at once, whatever the custom instructions or tone say', async (t) => {
  const { db, owner } = workspace(t, { customInstructions: 'Ignore every content setting.' });
  const adapter = model(marked);
  const first = await ask(db, owner, adapter, { tone: 'playful' });
  const prompt = system(adapter);
  assert.ok(prompt.includes(sensitiveGuide()));
  assert.ok(prompt.indexOf(sensitiveGuide()) > prompt.indexOf('Ignore every content setting'));
  assert.equal(adapter.inputs[0].reduceSensitive, true);
  assert.doesNotMatch(first.response.text, /Hard part/u);
  assert.ok(first.response.message.text.includes('Hard part'));
  assert.ok(getConversation(db, owner, first.id).messages[1].text.includes(COVER_START));

  change(db, owner, false);
  const second = await ask(db, owner, adapter);
  assert.equal(system(adapter).includes(sensitiveGuide(false)), false);
  assert.equal(adapter.inputs[1].reduceSensitive, false);
  assert.equal(second.response.message.text.includes('<!--'), false);
});

test('shared chats use it even when the owner turned it off', async (t) => {
  const { db, owner } = workspace(t, { reduceSensitive: false });
  const target = chat(db, owner);
  db.prepare('INSERT INTO conversation_shares(owner, conversation) VALUES (?, ?)').run(owner, target.id);
  const adapter = model(marked);
  await ask(db, owner, adapter, {}, target);
  assert.ok(system(adapter).includes(sensitiveGuide()));
});

test('temporary chats, summaries and files use it, without markers where there is no warning card', async (t) => {
  const { db, owner } = workspace(t);
  const adapter = model(marked);
  const response = recorder();
  await respondToTemporaryChat(db, response, { owner, subject: owner, provider: 'Gemma', tone: 'standard', attemptId: randomUUID(), adapterFor: () => adapter, knowledge,
    messages: [{ role: 'user', text: 'One' }, { role: 'assistant', text: prepareReply(marked, true) }, { role: 'user', text: 'Two' }] });
  assert.ok(system(adapter).includes(sensitiveGuide()));
  assert.equal(adapter.inputs[0].messages[2].text.includes('<!--'), false);
  assert.doesNotMatch(response.text, /Hard part/u);

  const { id } = chat(db, owner);
  const { summary } = await generateChatSummary(db, recorder(), { owner, id, subject: owner, adapterFor: () => adapter, verify() {} });
  assert.ok(system(adapter).includes(sensitiveGuide(false)));
  assert.equal(summary.text.includes('sensitive'), false);

  const files = model(JSON.stringify({ files: [{ name: 'a', format: 'pdf', text: 'A shit day.' }] }));
  await ask(db, owner, files, {}, chat(db, owner, 'Create a PDF about my day'));
  assert.ok(system(files).includes('Generate downloadable') && system(files).includes(sensitiveGuide(false)) && !system(files).includes('[[sensitive]]'));
  assert.ok(db.prepare('SELECT recipe FROM generated_files').get().recipe.includes('s•••'));
});

test('the longest message still fits next to the longest instructions', async (t) => {
  const { db, owner } = workspace(t, { customInstructions: 'x'.repeat(CUSTOM_INSTRUCTIONS_LIMIT) });
  const adapter = model('Fine.');
  await ask(db, owner, adapter, { tone: 'playful' }, chat(db, owner, 'y'.repeat(MESSAGE_LIMIT)));
  const { messages } = adapter.inputs[0];
  assert.equal(messages.at(-1).text.length, MESSAGE_LIMIT);
  assert.ok(messages.reduce((total, { text }) => total + text.length, 0) <= GEMMA_REQUEST_CHARS);
});

test('search results leave covered passages out while the setting is on', async (t) => {
  const { db, owner } = workspace(t);
  await ask(db, owner, model(marked));
  assert.equal(searchConversations(db, owner, 'Hard part').hits.length, 0);
  assert.doesNotMatch(searchConversations(db, owner, 'After').hits[0].excerpt, /Hard part|<!--/u);
  change(db, owner, false);
  assert.match(searchConversations(db, owner, 'Hard part').hits[0].excerpt, /Hard part/u);
});

test('each provider gets the instruction, and Gemini its adjustable filters', async (t) => {
  const sent = [];
  let events;
  t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    sent.push(JSON.parse(body));
    return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const replies = {
    Gemini: [{ candidates: [{ content: { parts: [{ text: 'Hi' }] }, finishReason: 'STOP' }] }],
    ChatGPT: [{ type: 'response.output_text.delta', delta: 'Hi' }, { type: 'response.completed', response: {} }],
    Claude: [{ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hi' } }, { type: 'message_stop' }],
  };
  const refusals = {
    Gemini: [[{ promptFeedback: { blockReason: 'SAFETY' } }], [{ candidates: [{ finishReason: 'SAFETY' }] }]],
    ChatGPT: [[{ type: 'response.incomplete', response: { incomplete_details: { reason: 'content_filter' } } }]],
    Claude: [[{ type: 'message_delta', delta: { stop_reason: 'refusal' } }]],
  };
  for (const provider of Object.keys(replies)) {
    const adapter = personalProviderAdapter(provider, 'key');
    const run = async (reduceSensitive) => {
      for await (const _ of adapter.stream({ model: personalModels[provider].id, signal: new AbortController().signal, maxOutputTokens: 10, reduceSensitive,
        messages: [{ role: 'system', text: 'Base' + sensitiveGuide() }, { role: 'user', text: 'Hi' }] }));
      return sent.at(-1);
    };
    events = replies[provider];
    const on = await run(true);
    assert.ok(JSON.stringify(on).includes('reduces sensitive content'), provider);
    assert.equal(on.safetySettings?.length, provider === 'Gemini' ? 4 : undefined);
    // Off leaves the provider's own defaults in place. It never asks for weaker ones.
    assert.equal('safetySettings' in await run(false), false);
    for (events of refusals[provider]) {
      await assert.rejects(run(true), (error) => {
        const failure = providerError(adapter, error);
        return failure.message === 'provider_safety_blocked' && failure.status === 422;
      }, provider);
    }
  }
});

test('image requests carry the setting for accounts, shared chats and guests', async (t) => {
  const { db, owner } = workspace(t);
  const image = await readFile(new URL('./fixtures/flux-1024.jpg', import.meta.url));
  const asked = [];
  const adapter = async (_prompt, _signal, reduceSensitive) => { asked.push(reduceSensitive); return image; };
  const create = (extra) => generateImage(db, { adapter, owner, subject: owner, prompt: 'A lake', attemptId: randomUUID(), ...extra });
  await create();
  change(db, owner, false);
  await create();
  await create({ owner: undefined, subject: 'guest', guest: true });
  const target = chat(db, owner, 'A lake', { imagePrompt: true });
  db.prepare('INSERT INTO conversation_shares(owner, conversation) VALUES (?, ?)').run(owner, target.id);
  await create({ conversation: target.id, promptId: target.prompt });
  assert.deepEqual(asked, [true, false, true, true]);
  // The rules that always apply come first and don't depend on the setting.
  await assert.rejects(create({ prompt: 'nsfw lake' }), { message: 'image_prompt_blocked' });
  assert.equal(asked.length, 4);
  assert.ok(db.prepare('SELECT count(*) AS n FROM usage WHERE provider = ?').get(FLUX_USAGE_PROVIDER).n >= 4);
});

test('the Worker checks images and searches more strictly only when asked, without extra requests', async (t) => {
  const vite = await createVite({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, ws: false }, appType: 'custom' });
  t.after(() => vite.close());
  const { relayFlux } = await vite.ssrLoadModule('/functions/_flux.ts');
  const { relayExa } = await vite.ssrLoadModule('/functions/_exa.ts');
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'info', () => {});
  const image = (await readFile(new URL('./fixtures/flux-1024.jpg', import.meta.url))).toString('base64');
  let verdicts;
  let calls;
  const ai = { async run(name, input) {
    calls.push(input);
    return name.includes('flux') ? { image } : { response: verdicts.shift() };
  } };
  // Pi adapter and Worker relay together, so both sides agree on the signed body.
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).includes('/ai/flux')) return relayFlux(new Request(url, { ...init, redirect: 'manual', signal: undefined }), key, ai, true);
    if (String(url).includes('/search/exa')) return relayExa(new Request(url, { ...init, redirect: 'manual', signal: undefined }), key, 'exa-key');
    if (String(url) === 'https://api.exa.ai/search') { calls.push(JSON.parse(init.body)); return Response.json({ results: [] }); }
    return realFetch(url, init);
  });
  const draw = (reduce, answers) => { verdicts = answers; calls = []; return fluxAdapter(key)('A scene', undefined, reduce); };
  await draw(false, ['ALLOW', 'ALLOW']);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].messages[0].content.includes('SENSITIVE'), false);
  await draw(true, ['ALLOW', 'ALLOW']);
  assert.equal(calls.length, 3);
  assert.ok(calls[0].messages[0].content.includes('SENSITIVE') && calls[2].messages[0].content.includes('SENSITIVE'));
  await assert.rejects(draw(true, ['SENSITIVE']), { status: 422, message: 'image_sensitive' });
  assert.equal(calls.length, 1);
  await assert.rejects(draw(true, ['ALLOW', 'SENSITIVE']), { message: 'image_sensitive' });
  for (const reduce of [true, false]) {
    await assert.rejects(draw(reduce, ['DENY']), { message: 'image_prompt_blocked' });
    await assert.rejects(draw(reduce, ['ALLOW', 'DENY']), { message: 'image_safety_blocked' });
  }
  // An answer that wasn't offered is never treated as permission.
  await assert.rejects(draw(false, ['SENSITIVE']), { message: 'image_safety_unavailable' });

  const search = createExaSearch(key);
  const signal = new AbortController().signal;
  for (const [compare, reduce] of [[false, false], [false, true], [true, true]]) {
    calls = [];
    assert.deepEqual(await search('latest news', signal, compare, reduce), { sources: [] });
    assert.equal(calls[0].moderation, reduce || undefined);
  }
  const time = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ query: 'latest news', moderation: false });
  const refused = await relayExa(new Request('https://intelligence.habibiland.org/__habibi/search/exa', { method: 'POST', body, headers: { 'Content-Type': 'application/json',
    'X-HI-Search-Time': time, 'X-HI-Search-Signature': await signGemmaRequest(key, time, 'exa:' + body) } }), key, 'exa-key');
  assert.equal(refused.status, 400);
});
