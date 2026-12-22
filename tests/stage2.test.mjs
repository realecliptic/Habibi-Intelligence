import { messageBodyLimit } from '../src/attachment-contract.ts';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createServer as createVite } from 'vite';
import { PROVIDER_CHECK_PATH } from '../src/workspace-contract.ts';
import { createWorkspaceServer } from '../backend/server.mjs';
import { adapters } from '../backend/provider-contract.ts';
import { getUsage, generate, reserveUsage } from '../backend/usage.mjs';
import { GEMMA_RELAY_PATH, GEMMA_RELAY_URL, signGemmaRequest, verifyGemmaRequest } from '../src/gemma-relay-contract.ts';
import { gemmaAdapter, GEMMA_MODEL } from '../backend/gemma.ts';
import { openWorkspace, WorkspaceError } from '../backend/storage.mjs';

import { approveAccount, issueChallenge, googleVerifier, signIn } from '../backend/google-auth.mjs';
import { clientId, fixtureToken, stubCertificates } from './google-fixture.mjs';

const origin = 'https://intelligence.habibiland.org';
const prefix = '/api/workspace';
const owner = '111111111111111111';
const key = () => randomBytes(32).toString('hex');

test('Worker and Pi backend keep conversations private and persistent', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'hi-stage2-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'workspace.sqlite');
  const db = openWorkspace(file);
  const backendKey = key();
  const usageKey = key();
  stubCertificates(t);
  const server = createWorkspaceServer({ db, key: backendKey, usageKey, clientId });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  const localBackend = `http://127.0.0.1:${server.address().port}`;
  const vite = await createVite({ configFile: false, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  t.after(() => vite.close());
  const { default: worker } = await vite.ssrLoadModule('/src/worker.ts');
  let probeRuns = 0;
  let emptyProbe = false;
  let expectedThinking = false;

  const env = {
    GOOGLE_CLIENT_ID: clientId, HI_LOGIN_RATE: { limit: async () => ({ success: true }) },
    HI_BACKEND_URL: 'https://workspace-origin.invalid', HI_BACKEND_KEY: backendKey,
    HI_ACCESS_CLIENT_ID: 'test-only-client', HI_ACCESS_CLIENT_SECRET: 'test-only-access-secret',
    AI: { run: async (model, input) => {
      assert.equal(model, GEMMA_MODEL);
      assert.equal(input.chat_template_kwargs.enable_thinking, expectedThinking);
      if (input.stream) {
        probeRuns++;
        assert.equal(input.max_completion_tokens, 128);
        assert.deepEqual(input.messages, [
          { role: 'system', content: 'This is a connectivity check. Return one short word.' },
          { role: 'user', content: 'Reply OK.' },
        ]);
        const event = { choices: [{ delta: { content: emptyProbe ? '' : 'OK' }, finish_reason: emptyProbe ? 'length' : 'stop' }],
          usage: { prompt_tokens: 11, completion_tokens: 1 } };
        return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`).body;
      }
      const content = input.messages.at(-1).content;
      if (Array.isArray(content)) assert.deepEqual(content, [
        { type: 'text', text: 'Worker authentication fixture' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,AQID' } },
      ]);
      else assert.equal(content, 'Worker authentication fixture');
      return { response: 'Fixture response' };
    } },
    ASSETS: { fetch: async () => new Response('Workspace app', { headers: { 'Content-Type': 'text/html' } }) },
  };

  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (input, init) => {
    const url = new URL(input);
    if (url.href === GEMMA_RELAY_URL) return worker.fetch(new Request(url, init), env);
    assert.equal(url.origin, env.HI_BACKEND_URL);
    assert.equal(init.headers.get('CF-Access-Client-Id'), env.HI_ACCESS_CLIENT_ID);
    assert.equal(init.headers.get('CF-Access-Client-Secret'), env.HI_ACCESS_CLIENT_SECRET);
    assert.equal(init.headers.get('Cookie'), null);
    assert.equal(init.headers.get('User-Agent'), 'Habibi-Intelligence-Worker/1.0');
    assert.equal(init.redirect, 'manual');
    return realFetch(localBackend + url.pathname, init);
  });

  async function createSession(email, isAdmin = false) {
    approveAccount(db, email, { admin: isAdmin });
    const { nonce } = issueChallenge(db);
    const { token } = await signIn(db, { clientId, verify: googleVerifier(clientId) }, {
      credential: fixtureToken(email, nonce),
    }, nonce);
    return {
      cookie: '__Host-hi-google=' + token,
      owner: db.prepare('SELECT owner FROM google_accounts WHERE email = ?').get(email).owner,
    };
  }

  const memberSession = await createSession('member@gmail.com');
  const otherSession = await createSession('other@gmail.com');
  const adminSession = await createSession('admin@gmail.com', true);
  const request = (path, method, session, body, requestOrigin = origin, overrides = {}) => worker.fetch(new Request(origin + path, {
    method,
    headers: {
      Origin: requestOrigin, Cookie: session?.cookie ?? '', 'Content-Type': 'application/json',
      'X-HI-Account': session?.owner ?? '', 'X-HI-CSRF': '1',
      'X-HI-Identity': '333333333333333333',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), { ...env, ...overrides });
  const api = (path, method, session, body, from, overrides) =>
    request(prefix + path, method, session, body, from, overrides);
  const id = randomUUID();
  const emptyId = randomUUID();
  const secondId = randomUUID();
  const first = { id: randomUUID(), text: 'Private workspace note' };
  const start = { id, provider: 'Gemini', title: 'Private note', firstMessage: first };
  const read = (session) => api('/conversations/' + id, 'GET', session);

  const relayBody = JSON.stringify({
    messages: [{ role: 'system', content: 'Fixture' }, { role: 'user', content: 'Worker authentication fixture' }],
    max_tokens: 64, stream: false,
  });
  const relayTime = String(Math.floor(Date.now() / 1000));
  const relaySig = await signGemmaRequest(backendKey, relayTime, relayBody);
  const relay = (body, signature) => worker.fetch(new Request(origin + GEMMA_RELAY_PATH, {
    method: 'POST',
    headers: { 'X-HI-Gemma-Time': relayTime, 'X-HI-Gemma-Signature': signature, 'Content-Type': 'application/json' },
    body,
  }), env);
  assert.equal((await relay(relayBody, '')).status, 404);
  assert.equal((await relay(relayBody + ' ', relaySig)).status, 404);
  assert.deepEqual(await (await relay(relayBody, relaySig)).json(), { response: 'Fixture response' });
  expectedThinking = true;
  const thinkingBody = JSON.stringify({ ...JSON.parse(relayBody), reasoning: true });
  assert.deepEqual(await (await relay(thinkingBody, await signGemmaRequest(backendKey, relayTime, thinkingBody))).json(), { response: 'Fixture response' });
  expectedThinking = false;
  const invalidThinking = thinkingBody.replace('true', '"true"');
  assert.equal((await relay(invalidThinking, await signGemmaRequest(backendKey, relayTime, invalidThinking))).status, 400);
  const visionBody = JSON.stringify({ ...JSON.parse(relayBody), image: { mimeType: 'image/png', data: 'AQID' } });
  assert.equal((await relay(visionBody, relaySig)).status, 404);
  assert.deepEqual(await (await relay(visionBody, await signGemmaRequest(backendKey, relayTime, visionBody))).json(), { response: 'Fixture response' });
  const badMedia = visionBody.replace('image/png', 'text/html');
  assert.equal((await relay(badMedia, await signGemmaRequest(backendKey, relayTime, badMedia))).status, 400);

  assert.equal((await api('', 'GET')).status, 401);
  assert.equal((await request('/workspace', 'GET')).headers.get('Location'), '/login');
  const loginPage = await request('/login', 'GET');
  const helpPage = await request('/help', 'GET');
  assert.equal(helpPage.status, 200);
  assert.match(await helpPage.text(), /Help centre[\s\S]*Regenerate reply/u);
  assert.match(await loginPage.text(), /Google Account/);
  const appPage = await request('/workspace', 'GET', memberSession);
  assert.equal(appPage.headers.get('Referrer-Policy'), 'same-origin');
  assert.match(appPage.headers.get('Cache-Control'), /no-store/);
  assert.match(appPage.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
  assert.equal((await api('', 'GET', memberSession, undefined, origin, { HI_BACKEND_KEY: '' })).status, 503);
  assert.equal((await realFetch(localBackend + '/', { headers: { 'X-HI-Identity': owner } })).status, 401);
  assert.equal((await api('/conversations', 'POST', memberSession, start, 'https://elsewhere.invalid')).status, 403);
  assert.equal((await api('/conversations', 'POST', memberSession, { ...start, provider: 'Unknown' })).status, 400);
  assert.equal((await api('/conversations', 'POST', memberSession, { ...start, title: 'X'.repeat(messageBodyLimit('/conversations', 'POST')) })).status, 413);
  assert.equal((await api('/preferences', 'PATCH', memberSession, { administrator: true })).status, 400);

  for (let retry = 0; retry < 2; retry += 1) {
    const response = await api('/conversations', 'POST', memberSession, start);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Cache-Control'), /no-store/);
    assert.deepEqual((await response.json()).messages.map(({ text }) => text), [first.text]);
  }
  const appended = { id: randomUUID(), text: 'Second message about ŁÓDŹ' };
  for (let retry = 0; retry < 2; retry += 1) {
    const response = await api(`/conversations/${id}/messages`, 'POST', memberSession, appended);
    assert.deepEqual((await response.json()).messages.map(({ text }) => text), [first.text, appended.text]);
  }
  assert.equal((await api('/conversations', 'POST', memberSession, { id: emptyId, title: 'Empty', provider: 'Gemini' })).status, 200);
  const otherProvider = await api('/conversations', 'POST', memberSession, { id: secondId, title: 'Different provider', provider: 'ChatGPT' });
  assert.equal((await otherProvider.json()).provider, 'ChatGPT');

  const search = (session, query) => api('/conversations/search', 'POST', session, { query });
  const titleSearch = await search(memberSession, 'private NOTE');
  assert.equal(titleSearch.status, 200);
  assert.match(titleSearch.headers.get('Cache-Control'), /no-store/);
  const byTitle = await titleSearch.json();
  assert.deepEqual(byTitle.hits.map(({ id, messageId, excerpt }) => ({ id, messageId, excerpt })), [
    { id, messageId: null, excerpt: null },
  ]);
  const byMessage = await (await search(memberSession, '  WORKSPACE note  ')).json();
  assert.deepEqual(byMessage.hits.map(({ id, messageId, excerpt }) => ({ id, messageId, excerpt })), [
    { id, messageId: first.id, excerpt: first.text },
  ]);
  for (const session of [otherSession, adminSession]) {
    assert.deepEqual(await (await search(session, 'workspace note')).json(), { hits: [], hasMore: false });
  }
  assert.deepEqual(await (await search(memberSession, '%_')).json(), { hits: [], hasMore: false });
  assert.equal((await (await search(memberSession, 'łódź')).json()).hits[0].messageId, appended.id);
  assert.equal((await search(memberSession, 'p')).status, 400);
  assert.equal((await search(memberSession, 'x'.repeat(161))).status, 400);
  assert.equal((await search(undefined, 'workspace note')).status, 401);

  assert.equal((await read(otherSession)).status, 404);
  assert.equal((await read(adminSession)).status, 404);
  assert.equal((await api('/conversations/' + id, 'PATCH', otherSession, { title: 'changed' })).status, 404);
  assert.equal((await api('/conversations/' + id, 'DELETE', adminSession)).status, 404);
  assert.deepEqual((await (await api('', 'GET', otherSession)).json()).conversations, []);
  assert.equal((await api('/admin/limits', 'GET', memberSession)).status, 403);
  const searchSettings = { accountDaily: 8, workspaceDaily: 30, workspaceMonthly: 500 };
  assert.equal((await api('/admin/web-search', 'PUT', memberSession, searchSettings)).status, 403);
  assert.equal((await api('/admin/web-search', 'PUT', adminSession, { ...searchSettings, accountDaily: 101 })).status, 400);
  const searchUpdate = await api('/admin/web-search', 'PUT', adminSession, searchSettings);
  assert.equal(searchUpdate.status, 200);
  assert.deepEqual(await searchUpdate.json(), { ...searchSettings, configured: false, today: 0, month: 0 });
  assert.deepEqual((await (await api('/admin/overview', 'GET', adminSession)).json()).webSearch,
    { ...searchSettings, configured: false, today: 0, month: 0 });
  const { limits: editable } = await (await api('/admin/limits', 'GET', adminSession)).json();
  assert.deepEqual(editable.map((row) => row.provider), ['Gemma']);
  const updateLimits = editable[0];
  assert.equal((await api('/admin/limits', 'PUT', adminSession, updateLimits)).status, 200);
  assert.equal((await api('/admin/limits', 'PUT', adminSession, { ...updateLimits, provider: 'Gemini' })).status, 400);
  assert.equal((await api('/admin/limits', 'PUT', adminSession, { ...updateLimits, daily: -1 })).status, 400);
  assert.equal((await api('/preferences', 'PATCH', memberSession, { provider: 'ChatGPT', theme: 'dark' })).status, 200);
  assert.deepEqual((await (await api('', 'GET', memberSession)).json()).preferences, { provider: 'ChatGPT', theme: 'dark' });
  assert.equal((await api('/preferences', 'PATCH', adminSession, { responseMode: 'reasoning' })).status, 200);
  assert.equal((await (await api('', 'GET', adminSession)).json()).preferences.responseMode, 'reasoning');
  const renamed = await api('/conversations/' + id, 'PATCH', memberSession, { title: 'Renamed' });
  assert.equal((await renamed.json()).title, 'Renamed');
  assert.equal((await (await search(memberSession, 'RENAMED')).json()).hits[0].id, id);
  assert.equal((await api(`/conversations/${id}/generate`, 'POST', memberSession, { promptId: appended.id })).status, 409);
  const usage = (await (await api('/usage', 'GET', memberSession)).json()).usage.find((row) => row.provider === 'Gemini');
  assert.deepEqual([usage.daily, usage.monthly, usage.failuresThisMonth, usage.dailyLimit, usage.monthlyLimit], [0, 0, 1, null, null]);

  const gemmaId = randomUUID();
  const gemmaPrompt = { id: randomUUID(), text: 'Test prompt for Gemma' };
  const gemmaPath = '/conversations/' + gemmaId;
  const gemmaStart = await api('/conversations', 'POST', memberSession, {
    id: gemmaId, provider: 'Gemma', title: 'Gemma conversation', firstMessage: gemmaPrompt,
  });
  assert.equal(gemmaStart.status, 200);
  let calls = 0;
  const alternateModel = { id: 'test-alternate-model', name: 'Alternate test model' };
  let proceed;
  const continuing = new Promise((resolve) => { proceed = resolve; });
  adapters.set('Gemma', {
    models: async () => [{ id: GEMMA_MODEL, name: 'Gemma 4' }, alternateModel],
    async *stream(input) {
      calls += 1;
      assert.equal(input.model, GEMMA_MODEL);
      assert.equal(input.messages.at(-1).text, gemmaPrompt.text);
      assert.equal(input.reasoning, undefined);
      yield { type: 'delta', text: 'A streamed ' };
      await continuing;
      yield { type: 'delta', text: 'reply.' };
      yield { type: 'done', result: { text: 'A streamed reply.', finishReason: 'length', usage: { inputTokens: 12, outputTokens: 4 } } };
    },
    classifyError: () => 'unavailable',
  });
  const generateBody = { promptId: gemmaPrompt.id };
  const consume = async (response) => (await response.text()).split('\n').filter(Boolean).map((line) => JSON.parse(line));
  try {
    const state = (await (await api('', 'GET', memberSession)).json());
    assert.deepEqual(state.availableProviders, ['Gemma']);
    assert.equal(state.regenerateReply, true);
    assert.equal(state.adminDashboard, undefined);
    assert.equal((await (await api('', 'GET', adminSession)).json()).adminDashboard, true);
    assert.equal((await api('/admin/overview', 'GET')).status, 401);
    assert.equal((await api('/admin/overview', 'GET', memberSession)).status, 403);
    assert.equal((await api('/admin/providers', 'PUT', memberSession, { provider: 'Gemma', paused: true })).status, 403);
    assert.equal((await api('/admin/providers', 'PUT', adminSession, { provider: 'Gemma', paused: 'true' })).status, 400);
    assert.equal((await api('/admin/providers', 'PUT', adminSession, { provider: 'Gemini', paused: false })).status, 200);
    assert.equal((await api('/admin/providers', 'PUT', adminSession, { provider: 'Gemma', paused: true }, 'https://wrong.invalid')).status, 403);
    const chooseModel = (session, model) => api('/admin/providers/model', 'PUT', session, { provider: 'Gemma', model });
    assert.equal((await chooseModel(memberSession, alternateModel.id)).status, 403);
    assert.equal((await chooseModel(adminSession, 'unsupported')).status, 400);
    assert.equal((await api(gemmaPath + '/generate', 'POST', otherSession, generateBody)).status, 404);
    const streaming = await api(gemmaPath + '/generate', 'POST', memberSession, generateBody);
    assert.match(streaming.headers.get('Content-Type'), /application\/x-ndjson/);
    const reader = streaming.body.getReader();
    const statusPath = gemmaPath + '/generation/' + gemmaPrompt.id;
    try {
      const decoder = new TextDecoder();
      let received = '';
      while (!received.includes('A streamed ')) {
        const part = await reader.read();
        assert.equal(part.done, false);
        received += decoder.decode(part.value, { stream: true });
      }
      assert.match(received, /"type":"progress"/u);
      assert.equal((await (await api(statusPath, 'GET', memberSession)).json()).state, 'running');
      assert.equal((await api(statusPath, 'GET', otherSession)).status, 404);
      assert.equal((await api(gemmaPath + '/generate', 'POST', memberSession, generateBody)).status, 409);
      assert.equal((await api(gemmaPath + '/messages', 'POST', memberSession, { id: randomUUID(), text: 'Concurrent write' })).status, 409);
    } finally {
      proceed();
      reader.releaseLock();
    }
    const later = [];
    const remaining = streaming.body.getReader();
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const item = await remaining.read();
        if (item.done) break;
        later.push(decoder.decode(item.value, { stream: true }));
      }
    } finally { remaining.releaseLock(); }
    assert.match(later.join(''), /"type":"done"/);
    const replay = await consume(await api(gemmaPath + '/generate', 'POST', memberSession, generateBody));
    assert.equal(replay[0].message.text, 'A streamed reply.');
    assert.equal(replay[0].message.finishReason, 'length');
    assert.equal(calls, 1);
    const saved = await (await api(gemmaPath, 'GET', memberSession)).json();
    assert.equal(saved.messages.at(-1).finishReason, 'length');
    assert.deepEqual(saved.messages.map(({ role, text }) => [role, text]),
      [['user', gemmaPrompt.text], ['assistant', 'A streamed reply.']]);
    const gemmaUsage = (await (await api('/usage', 'GET', memberSession)).json()).usage.find((row) => row.provider === 'Gemma');
    assert.deepEqual([gemmaUsage.daily, gemmaUsage.tokensThisMonth], [1, 16]);
    const originalReply = saved.messages.at(-1);
    const regenerate = { ...generateBody, replyId: originalReply.id, attemptId: randomUUID(), tone: 'reasoning' };
    const regeneratePath = gemmaPath + '/regenerate';
    assert.equal((await api(regeneratePath, 'POST', otherSession, regenerate)).status, 404);
    assert.equal((await api(regeneratePath, 'POST', memberSession, { ...regenerate, replyId: randomUUID() })).status, 409);
    db.prepare("UPDATE provider_limits SET perMinute = 10 WHERE provider = 'Gemma'").run();
    adapters.get('Gemma').stream = async function* ({ messages, signal }) {
      assert.deepEqual(messages.slice(1), [{ role: 'user', text: gemmaPrompt.text }]);
      yield { type: 'delta', text: 'Preparing an alternative answer' };
      await new Promise((_, reject) => {
        if (signal.aborted) reject(signal.reason);
        else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    };
    const interrupted = await api(regeneratePath, 'POST', memberSession, regenerate);
    assert.equal(interrupted.status, 200);
    assert.equal((await api(regeneratePath, 'POST', memberSession, regenerate)).status, 409);
    assert.deepEqual((await (await api(gemmaPath, 'GET', memberSession)).json()).messages, saved.messages);
    await api(gemmaPath + '/stop', 'POST', memberSession, { ...generateBody, attemptId: randomUUID() });
    assert.equal((await api(regeneratePath, 'POST', memberSession, regenerate)).status, 409);
    await api(gemmaPath + '/stop', 'POST', memberSession, { ...generateBody, attemptId: regenerate.attemptId });
    assert.equal((await consume(interrupted)).at(-1).type, 'error');
    assert.deepEqual((await (await api(gemmaPath, 'GET', memberSession)).json()).messages, saved.messages);

    assert.deepEqual(await (await chooseModel(adminSession, alternateModel.id)).json(), { model: alternateModel.id });
    let resumeAlternative;
    const alternative = new Promise((resolve) => { resumeAlternative = resolve; });
    adapters.get('Gemma').stream = async function* ({ messages, model, reasoning }) {
      calls += 1;
      assert.equal(model, alternateModel.id);
      assert.equal(reasoning, true);
      assert.deepEqual(messages.slice(1), [{ role: 'user', text: gemmaPrompt.text }]);
      yield { type: 'delta', text: 'An updated reply.' };
      await alternative;
      yield { type: 'done', result: { text: 'An updated reply.', usage: { inputTokens: 14, outputTokens: 5 } } };
    };
    // Recover an interrupted lease while keeping the previously saved answer.
    db.prepare('UPDATE generations SET completed = 0, replacement = ?, started = 0 WHERE owner = ? AND conversation = ?')
      .run(randomUUID(), memberSession.owner, gemmaId);
    const disconnected = await api(regeneratePath, 'POST', memberSession, regenerate);
    try {
      assert.equal((await (await api(statusPath, 'GET', memberSession)).json()).state, 'running');
      await disconnected.body.cancel();
    } finally { resumeAlternative(); }
    let recovered;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      recovered = await (await api(statusPath, 'GET', memberSession)).json();
      if (recovered.state === 'complete') break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(recovered.state, 'complete');
    assert.equal(recovered.replaced, originalReply.id);
    const updatedReply = recovered.message;
    assert.notEqual(updatedReply.id, originalReply.id);
    assert.equal(updatedReply.text, 'An updated reply.');
    assert.deepEqual((await (await api(gemmaPath, 'GET', memberSession)).json()).messages, [saved.messages[0], updatedReply]);
    assert.deepEqual(await consume(await api(regeneratePath, 'POST', memberSession, regenerate)), [{ type: 'done', message: updatedReply }]);
    assert.equal(calls, 2);
    const regeneratedUsage = (await (await api('/usage', 'GET', memberSession)).json()).usage.find((row) => row.provider === 'Gemma');
    assert.deepEqual([regeneratedUsage.daily, regeneratedUsage.tokensThisMonth], [3, 35]);
    const regenerateAgain = { ...regenerate, replyId: updatedReply.id, attemptId: randomUUID() };
    const dashboard = await (await api('/admin/overview', 'GET', adminSession)).json();
    assert.deepEqual(dashboard.accounts, { registered: 3, approved: 3, suspended: 0 });
    const gemmaSummary = dashboard.providers.find(({ provider }) => provider === 'Gemma');
    assert.equal(gemmaSummary.state, 'available');
    assert.deepEqual(gemmaSummary.models, [{ id: GEMMA_MODEL, name: 'Gemma 4' }, alternateModel]);
    assert.equal(gemmaSummary.selectedModel, alternateModel.id);
    assert.deepEqual([gemmaSummary.requestsToday, gemmaSummary.requestsThisMonth, gemmaSummary.errorsThisMonth,
      gemmaSummary.tokensThisMonth, gemmaSummary.lastResult.status], [3, 3, 1, 35, 'success']);
    assert.equal(gemmaSummary.sharedDailyLimit, 100);
    assert.ok(gemmaSummary.sharedMonthlyLimit >= gemmaSummary.sharedDailyLimit);
    const gemmaActivity = dashboard.activity.filter(({ provider }) => provider === 'Gemma');
    assert.equal(gemmaActivity.reduce((sum, row) => sum + row.succeeded, 0), 2);
    assert.equal(gemmaActivity.reduce((sum, row) => sum + row.unsuccessful, 0), 1);
    assert.equal(gemmaActivity.reduce((sum, row) => sum + (row.tokens ?? 0), 0), 35);
    assert.equal(gemmaActivity.reduce((sum, row) => sum + row.metered, 0), 2);
    assert.ok(gemmaActivity.every((row) => !Object.hasOwn(row, 'subject')));
    assert.doesNotMatch(JSON.stringify(dashboard), /Private workspace note|A streamed reply|member@gmail.com/u);
    const pause = (paused) => api('/admin/providers', 'PUT', adminSession, { provider: 'Gemma', paused });
    assert.deepEqual(await (await pause(true)).json(), { availableProviders: [], pausedProviders: ['Gemma'] });
    const pausedState = await (await api('/auth/session', 'GET', memberSession)).json();
    assert.deepEqual(pausedState.pausedProviders, ['Gemma']);
    for (const [path, body] of [[gemmaPath + '/generate', generateBody], [regeneratePath, regenerateAgain]]) {
      const blocked = await api(path, 'POST', memberSession, body);
      assert.equal(blocked.status, 409);
      assert.equal((await blocked.json()).error, 'provider_paused');
    }
    assert.equal(calls, 2);
    const pausedDashboard = await (await api('/admin/overview', 'GET', adminSession)).json();
    const pausedGemma = pausedDashboard.providers.find(({ provider }) => provider === 'Gemma');
    assert.equal(pausedGemma.state, 'paused');
    assert.equal(pausedGemma.requestsToday, 3);
    assert.ok(pausedDashboard.activity.some(({ provider, unavailable }) => provider === 'Gemma' && unavailable > 0));
    assert.deepEqual((await (await api(gemmaPath, 'GET', memberSession)).json()).messages, [saved.messages[0], updatedReply]);
    assert.deepEqual(await (await pause(false)).json(), { availableProviders: ['Gemma'], pausedProviders: [] });
    db.prepare("UPDATE provider_limits SET daily = 3 WHERE provider = 'Gemma'").run();
    const overQuota = await api(regeneratePath, 'POST', memberSession, regenerateAgain);
    assert.equal(overQuota.status, 429);
    assert.equal((await overQuota.json()).error, 'provider_quota_reached');
    db.prepare("UPDATE provider_limits SET daily = ? WHERE provider = 'Gemma'").run(gemmaUsage.dailyLimit);
    adapters.get('Gemma').stream = async function* () {
      yield { type: 'delta', text: 'An incomplete replacement' };
      throw new Error('Fixture provider error');
    };
    const failedReplacement = await consume(await api(regeneratePath, 'POST', memberSession, regenerateAgain));
    assert.deepEqual(failedReplacement.at(-1), { type: 'error', code: 'provider_unavailable' });
    assert.deepEqual((await (await api(gemmaPath, 'GET', memberSession)).json()).messages, [saved.messages[0], updatedReply]);
    const nextPrompt = { id: randomUUID(), text: 'Cancel this reply' };
    const appendedGemma = await api(gemmaPath + '/messages', 'POST', memberSession, nextPrompt);
    assert.equal(appendedGemma.status, 200);
    adapters.get('Gemma').stream = async function* ({ signal }) {
      yield { type: 'delta', text: 'Unfinished' };
      await new Promise((_, reject) => {
        if (signal.aborted) reject(signal.reason);
        else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    };
    const cancelled = await api(gemmaPath + '/generate', 'POST', memberSession, { promptId: nextPrompt.id });
    const stop = await api(gemmaPath + '/stop', 'POST', memberSession, { promptId: nextPrompt.id });
    assert.equal(stop.status, 200);
    const cancelledEvents = await consume(cancelled);
    assert.equal(cancelledEvents.at(-1).type, 'error');
    const afterStop = await (await api(gemmaPath, 'GET', memberSession)).json();
    assert.equal(afterStop.messages.at(-1).text, nextPrompt.text);
    assert.equal(afterStop.messages.at(-1).role, 'user');
    adapters.get('Gemma').stream = async function* ({ model }) {
      assert.equal(model, alternateModel.id);
      yield { type: 'done', result: { text: 'OK' } };
    };
    const selectedProbe = await api(PROVIDER_CHECK_PATH, 'POST', adminSession, { provider: 'Gemma' });
    assert.equal((await selectedProbe.json()).model, alternateModel.id);
    adapters.set('Gemma', gemmaAdapter({ key: backendKey }));
    const probe = (session, from, body = { provider: 'Gemma' }) => api(PROVIDER_CHECK_PATH, 'POST', session, body, from);
    assert.equal((await probe(undefined)).status, 401);
    assert.equal((await probe(memberSession)).status, 403);
    assert.equal((await probe(adminSession, 'https://wrong.invalid')).status, 403);
    assert.equal((await probe(adminSession, origin, { provider: 'Gemini' })).status, 409);
    assert.equal(probeRuns, 0);
    const beforeProbe = (await (await api('', 'GET', adminSession)).json()).conversations;
    const connected = await probe(adminSession, origin, { provider: 'Gemma', prompt: 'Never forward this text' });
    assert.equal(connected.status, 200);
    const check = await connected.json();
    assert.equal(check.provider, 'Gemma');
    assert.equal(check.model, GEMMA_MODEL);
    assert.equal(check.status, 'connected');
    assert.ok(Number.isFinite(check.elapsedMs) && Number.isFinite(Date.parse(check.checkedAt)));
    assert.deepEqual(Object.keys(check).sort(), ['checkedAt', 'elapsedMs', 'model', 'provider', 'status']);
    emptyProbe = true;
    const failedProbe = await probe(adminSession);
    assert.equal(failedProbe.status, 200);
    assert.equal((await failedProbe.json()).status, 'unreachable');
    assert.equal(probeRuns, 2);
    assert.deepEqual((await (await api('', 'GET', adminSession)).json()).conversations, beforeProbe);
    const probeUsage = (await (await api('/usage', 'GET', adminSession)).json()).usage.find(({ provider }) => provider === 'Gemma');
    assert.deepEqual([probeUsage.daily, probeUsage.tokensThisMonth, probeUsage.failuresThisMonth], [3, 24, 1]);
    db.prepare("INSERT INTO account_provider_limits VALUES (?, 'Gemma', 3, 3)").run(adminSession.owner);
    const quotaProbe = await probe(adminSession);
    assert.equal(quotaProbe.status, 429);
    assert.equal((await quotaProbe.json()).error, 'provider_quota_reached');
    assert.equal((await pause(true)).status, 200);
    assert.equal((await (await probe(adminSession)).json()).error, 'provider_paused');
    assert.equal(probeRuns, 2);
  } finally {
    proceed();
    adapters.delete('Gemma');
  }

  const snapshot = join(dir, 'backup.sqlite');
  const restored = join(dir, 'restored.sqlite');
  const backup = (command, source, target) => spawnSync(process.execPath, ['backend/backup.mjs', command, source, target], { encoding: 'utf8' });
  for (const result of [backup('backup', file, snapshot), backup('restore', snapshot, restored)]) {
    assert.equal(result.status, 0, result.stderr);
  }
  assert.equal(backup('restore', snapshot, restored).status, 1, 'restore must not replace a database');
  const copy = openWorkspace(restored);
  try {
    assert.equal(copy.prepare('SELECT title FROM conversations WHERE owner = ? AND id = ?').get(memberSession.owner, id).title, 'Renamed');
    assert.equal(copy.prepare('SELECT count(*) AS total FROM messages WHERE owner = ?').get(memberSession.owner).total, 5);
    assert.equal(copy.prepare("SELECT paused FROM provider_limits WHERE provider = 'Gemma'").get().paused, 1);
  } finally {
    copy.close();
  }

  assert.equal((await api('/conversations/' + emptyId, 'DELETE', memberSession)).status, 200);
  assert.equal((await api('/account', 'DELETE', memberSession)).status, 200);
  assert.equal((await read(memberSession)).status, 401);
  assert.equal(db.prepare('SELECT count(*) AS total FROM messages WHERE owner = ?').get(memberSession.owner).total, 0);

  const rateSubject = createHmac('sha256', usageKey).update(otherSession.owner).digest('hex');
  const now = Math.floor(Date.now() / 60_000);
  db.prepare('UPDATE request_limits SET requests = 90, minute = ? WHERE subject = ?').run(now, rateSubject);
  const limited = await api('', 'GET', otherSession);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '60');
  const logout = await api('/account/logout', 'POST', adminSession, {});
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('Set-Cookie'), /Max-Age=0/);
});

test('provider adapter reservations cap spending and record usage and failures', async () => {
  const db = openWorkspace(':memory:');
  const subject = key();
  const failedSubject = key();
  const input = { model: 'test model', messages: [], maxOutputTokens: 32, signal: AbortSignal.timeout(1000) };
  db.exec('UPDATE provider_limits SET perMinute=1, daily=1, monthly=2, globalMonthly=2');
  const adapter = {
    models: async () => [],
    generate: async () => ({ text: 'Fixture response', usage: { inputTokens: 2, outputTokens: 3 } }),
    classifyError: () => 'unavailable',
  };
  adapters.set('Gemini', adapter);
  adapters.set('Gemma', adapter);
  try {
    assert.equal((await generate(db, subject, 'Gemma', input)).text, 'Fixture response');
    await assert.rejects(generate(db, subject, 'Gemma', input), { message: 'provider_rate_limited' });
    // A member's own key is never capped by the workspace, whatever limits an older release stored.
    for (let request = 0; request < 5; request += 1) reserveUsage(db, subject, 'Gemini', undefined);
    adapter.generate = async () => { throw new Error('Fixture failure'); };
    await assert.rejects(generate(db, failedSubject, 'Gemma', input), { message: 'provider_unavailable' });
    assert.throws(() => reserveUsage(db, key(), 'Gemma'), { message: 'provider_quota_reached' });
    assert.throws(() => reserveUsage(db, key(), 'Gemma', 1), { message: 'provider_daily_allowance' });
    assert.equal(getUsage(db, subject).find((item) => item.provider === 'Gemma').tokensThisMonth, 5);
    assert.equal(getUsage(db, failedSubject).find((item) => item.provider === 'Gemma').failuresThisMonth, 1);
    await assert.rejects(generate(db, subject, 'ChatGPT', input), WorkspaceError);
  } finally {
    adapters.clear();
    db.close();
  }
});

test('v1 conversations and messages survive the Gemma schema upgrade', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hi-upgrade-'));
  try {
    const path = join(dir, 'original.sqlite');
    const previous = new DatabaseSync(path);
    previous.exec(await readFile('backend/schema.sql', 'utf8'));
    previous.exec('PRAGMA user_version = 1');
    const id = randomUUID();
    previous.prepare('INSERT INTO accounts (id) VALUES (?)').run(owner);
    previous.prepare('INSERT INTO conversations VALUES (?, ?, ?, ?, ?)').run(owner, id, 'Earlier Gemini conversation', 'Gemini', new Date().toISOString());
    previous.prepare('INSERT INTO messages (owner, conversation, id, role, text, timestamp) VALUES (?, ?, ?, ?, ?, ?)')
      .run(owner, id, randomUUID(), 'user', 'Keep this message', new Date().toISOString());
    previous.close();
    const updated = openWorkspace(path);
    try {
      assert.equal(updated.prepare('PRAGMA user_version').get().user_version, 20);
      assert.equal(updated.prepare("SELECT paused FROM provider_limits WHERE provider = 'Gemma'").get().paused, 0);
      assert.equal(updated.prepare('SELECT provider FROM conversations').get().provider, 'Gemini');
      assert.equal(updated.prepare('SELECT text FROM messages').get().text, 'Keep this message');
      assert.equal(updated.prepare('PRAGMA foreign_key_check').get(), undefined);
      updated.prepare('DELETE FROM accounts WHERE id = ?').run(owner);
      assert.equal(updated.prepare('SELECT count(*) total FROM messages').get().total, 0);
    } finally { updated.close(); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('Gemma adapter parses split Cloudflare binding events and usage', async (t) => {
  const fixtureKey = key();
  const adapter = gemmaAdapter({ key: fixtureKey });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, GEMMA_RELAY_URL);
    assert.equal(init.headers.Authorization, undefined);
    assert.equal(await verifyGemmaRequest(fixtureKey, init.headers['X-HI-Gemma-Time'],
      init.headers['X-HI-Gemma-Signature'], init.body), true);
    const request = JSON.parse(init.body);
    assert.equal(request.model, undefined);
    assert.equal(request.stream, true);
    const chunks = [
      'data: {"response":"Hello"}\r\n\r\n',
      'data: {"choices":[{"delta":{"con',
      'tent":" there"},"finish_reason":"length"}]}\n\n',
      'data: {"choices":[],"usage":{"prompt_tokens":3,"completion_tokens":5}}\n\n',
      'data: [DONE]\n\n',
    ];
    return new Response(new ReadableStream({
      start(controller) {
        for (const line of chunks) controller.enqueue(new TextEncoder().encode(line));
        controller.close();
      },
    }), { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const events = [];
  for await (const event of adapter.stream({
    model: GEMMA_MODEL, messages: [{ role: 'user', text: 'Fixture' }],
    maxOutputTokens: 80, signal: AbortSignal.timeout(1000),
  })) events.push(event);
  assert.deepEqual(events, [
    { type: 'delta', text: 'Hello' },
    { type: 'delta', text: ' there' },
    { type: 'done', result: { text: 'Hello there', finishReason: 'length', usage: { inputTokens: 3, outputTokens: 5 } } },
  ]);
});
