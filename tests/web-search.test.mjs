import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { createServer as createVite } from 'vite';
import { openWorkspace } from '../backend/storage.mjs';
import { citeWebSources, createExaSearch, searchForReply, updateWebSearchSettings, webCitationStream, webSearchAnalytics } from '../backend/web-search.mjs';
import { signGemmaRequest } from '../src/gemma-relay-contract.ts';
import { EXA_RELAY_PATH, webSearchIntent } from '../src/web-search-contract.ts';

const source = { url: 'https://example.org/news', title: 'News', excerpt: 'A public fact.' };

test('web search detects current questions and explicit commands while protecting ordinary and private prompts', () => {
  const question = 'What are the latest news headlines in the UK?';
  assert.deepEqual(webSearchIntent(question), { query: question, explicit: false });
  assert.deepEqual(webSearchIntent('Search the web for:   free public weather feeds'), { query: 'free public weather feeds', explicit: true });
  assert.deepEqual(webSearchIntent('Wyszukaj w internecie: prognoza pogody'), { query: 'prognoza pogody', explicit: true });
  assert.equal(webSearchIntent('Explain photosynthesis'), undefined);
  assert.equal(webSearchIntent('Write a story about today’s latest news'), undefined);
  assert.equal(webSearchIntent(question + ' without searching'), undefined);
  assert.equal(webSearchIntent(question, true), undefined);
  assert.equal(webSearchIntent('Look up the latest updates in our Google Drive'), undefined);
  assert.deepEqual(webSearchIntent('Search the web for: who owns private@example.org'), { explicit: true });
  assert.deepEqual(webSearchIntent('Search the web for: ' + 'long prompt '.repeat(60)), { explicit: true });
});

test('search budgeting is persistent across attempts and failed lookups cannot create citations', async (t) => {
  const db = openWorkspace(':memory:');
  t.after(() => db.close());
  const abort = new AbortController();
  let requests = 0;
  const search = async (query) => {
    requests++;
    assert.equal(query, 'latest news headlines in the UK');
    return { sources: [source] };
  };
  const context = { text: 'Search the web for: latest news headlines in the UK', hasAttachments: false,
    subject: 'member', search, signal: abort.signal, budget: 2200 };
  const replies = await Promise.all(Array.from({ length: 6 }, () => searchForReply(db, context)));
  assert.equal(requests, 5);
  assert.match(replies[0].context, /untrusted reference data.*\[\[S1\]\]/su);
  assert.match(replies[5].notice, /limit/);
  assert.equal(db.prepare("SELECT requests FROM web_search_limits WHERE bucket = 'workspace:day'").get().requests, 5);
  assert.match((await searchForReply(db, { ...context, hasAttachments: true })).notice, /attachments/);
  assert.equal(requests, 5);
  const failed = await searchForReply(db, { ...context, subject: 'other', search: () => { throw Error('private upstream error'); } });
  assert.deepEqual(failed, { notice: 'Web search was temporarily unavailable.' });
  db.prepare("UPDATE web_search_limits SET requests = 300 WHERE bucket = 'workspace:month'").run();
  assert.match((await searchForReply(db, { ...context, subject: 'another' })).notice, /limit/);
  assert.equal(requests, 5);
});

test('Compare searches an ordinary product prompt and keeps private text away from Exa', async (t) => {
  const db = openWorkspace(':memory:');
  t.after(() => db.close());
  const products = ['iPhone 16 Pro Max (1TB)', 'iPhone 14 Pro (256GB)', 'iPhone 12 Mini (64GB)', 'Samsung Galaxy S20 FE (128GB)'];
  const text = `Compare ${products[0]} vs. ${products[1]}, ${products[2]}, and ${products[3]} in the UK. Compare every spec.`;
  const queries = [];
  const options = { text, compare: true, subject: 'member', signal: new AbortController().signal, budget: 9800,
    search: async (query, _, compare) => {
      assert.equal(compare, true);
      queries.push(query);
      return { sources: [{ ...source, excerpt: 'specification '.repeat(180) }] };
    } };
  assert.equal(searchForReply(db, { ...options, compare: false }), undefined);
  const reply = await searchForReply(db, options);
  assert.equal(reply.sources.length, 4);
  assert.ok(reply.context.length > 6000 && reply.context.length <= options.budget);
  assert.match(reply.context, /\[\[S4\]\]/u);
  const [combined, exhausted] = await Promise.all([searchForReply(db, options), searchForReply(db, options)]);
  assert.equal(combined.sources.length, 1);
  assert.match(combined.coverageNotice, /one combined web search/u);
  assert.equal(combined.notice, undefined);
  assert.match(exhausted.notice, /daily web search limit.*00:00 UTC/u);
  assert.match((await searchForReply(db, { ...options, text: `${text} for private@example.org` })).notice, /public query/);
  assert.match((await searchForReply(db, { ...options, hasAttachments: true })).notice, /attachments/);
  assert.match((await searchForReply(db, { ...options, search: undefined })).notice, /unavailable/);
  assert.equal(searchForReply(db, { ...options, text: `${text} without searching` }), undefined);
  assert.deepEqual(queries, [...products.map((name) => `${name} official full technical specifications datasheet hardware features release date price availability UK`), text]);
  assert.equal(db.prepare("SELECT requests FROM web_search_limits WHERE bucket = 'workspace:day'").get().requests, 5);
  const partial = await searchForReply(db, { ...options, subject: 'other', search: async (query) => {
    if (query.startsWith(products[0])) throw Error('One target timed out');
    return { sources: [source] };
  } });
  assert.equal(partial.sources.length, 3);
  assert.match(partial.context, /No usable results for these search targets: \["iPhone 16 Pro Max/u);
});

test('admin search limits take effect immediately without resetting existing usage', async (t) => {
  const db = openWorkspace(':memory:');
  t.after(() => db.close());
  const options = { text: 'Search the web for: current weather in London', subject: 'member',
    signal: new AbortController().signal, budget: 2200, search: async () => ({ sources: [source] }) };
  assert.equal(webSearchAnalytics(db, true).accountDaily, 5);
  assert.ok((await searchForReply(db, options)).sources.length);
  const limits = { accountDaily: 1, workspaceDaily: 2, workspaceMonthly: 3 };
  assert.deepEqual(updateWebSearchSettings(db, limits, true), { ...limits, configured: true, today: 1, month: 1 });
  assert.match((await searchForReply(db, options)).notice, /daily/);
  assert.ok((await searchForReply(db, { ...options, subject: 'other' })).sources.length);
  assert.match((await searchForReply(db, { ...options, subject: 'new' })).notice, /daily/);
  updateWebSearchSettings(db, { ...limits, workspaceDaily: 3, workspaceMonthly: 2 }, true);
  assert.match((await searchForReply(db, { ...options, subject: 'new' })).notice, /monthly/);
  updateWebSearchSettings(db, { ...limits, workspaceDaily: 0 }, true);
  assert.match((await searchForReply(db, { ...options, subject: 'new' })).notice, /paused/);
  assert.equal(webSearchAnalytics(db, true).month, 2);
});

test('inline citations only resolve supplied numbers and stream correctly across split markers', () => {
  const answer = 'A public fact [[S1]]. Fake [[S9]].';
  const expected = 'A public fact [Source 1](<https://example.org/news>). Fake .';
  assert.equal(citeWebSources(answer, [source]), expected);
  const write = webCitationStream([source]);
  assert.equal(['A public fact [', '[S1]', ']. Fake [[S', '9]].'].map(write).join(''), expected);
  assert.equal(citeWebSources('Invalid [[S1]].', [{ ...source, url: 'javascript:alert(1)' }]), 'Invalid .');
  assert.equal(citeWebSources('Found it [[3](https://example.org/news)].', [source]),
    'Found it [Source 1](<https://example.org/news>).');
  assert.equal(citeWebSources('Invented [[1](https://elsewhere.example/news)].', [source]), 'Invented .');
  const writeLinked = webCitationStream([source]);
  assert.equal(['A claim [[3](', 'https://example.org/', 'news)', '].'].map(writeLinked).join(''),
    'A claim [Source 1](<https://example.org/news>).');
});

test('the Pi signs a bounded Worker relay and Exa only receives the search query', async (t) => {
  const vite = await createVite({ configFile: false, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  t.after(() => vite.close());
  const { default: worker } = await vite.ssrLoadModule('/src/worker.ts');
  const key = randomBytes(32).toString('hex');
  const origin = 'https://intelligence.habibiland.org';
  const url = origin + EXA_RELAY_PATH;
  const env = { EXA_API_KEY: 'worker-test-secret', HI_BACKEND_KEY: key };
  let calls = 0;
  let responseStatus = 200;
  let compare = false;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    if (input === url) return worker.fetch(new Request(url, init), env);
    assert.equal(input, 'https://api.exa.ai/search');
    assert.equal(init.redirect, 'manual');
    assert.equal(init.headers['x-api-key'], env.EXA_API_KEY);
    assert.deepEqual(JSON.parse(init.body), { query: 'current weather in London', type: 'auto', numResults: compare ? 2 : 4,
      contents: { highlights: compare ? { maxCharacters: 3000 } : true } });
    calls++;
    return Response.json({ results: [
      { title: source.title, url: source.url, highlights: [source.excerpt], favicon: 'https://example.org/icon' },
      { url: source.url, highlights: ['Duplicate'] },
      { url: 'javascript:alert(1)', highlights: ['Invalid'] },
      { url: 'http://127.0.0.1', highlights: ['Local'] },
      { url: 'https://public.example/ignored', highlights: [] },
    ] }, { status: responseStatus });
  });
  const time = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ query: 'current weather in London' });
  const send = (signature, payload = body) => worker.fetch(new Request(url, { method: 'POST', body: payload,
    headers: { 'Content-Type': 'application/json', 'X-HI-Search-Time': time, 'X-HI-Search-Signature': signature } }), env);
  assert.equal((await send('')).status, 404);
  const signature = await signGemmaRequest(key, time, 'exa:' + body);
  assert.equal((await send(signature, body + ' ')).status, 404);
  assert.equal((await send(signature, 'x'.repeat(2049))).status, 413);
  assert.equal(calls, 0);
  const search = createExaSearch(key);
  assert.deepEqual(await search('current weather in London', new AbortController().signal), { sources: [source] });
  compare = true;
  assert.deepEqual(await search('current weather in London', new AbortController().signal, true), { sources: [source] });
  compare = false;
  responseStatus = 429;
  assert.deepEqual(await search('current weather in London', new AbortController().signal), { limited: true });
  responseStatus = 302;
  await assert.rejects(search('current weather in London', new AbortController().signal), /Web search failed/);
  assert.equal(calls, 4);
});
