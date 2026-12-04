import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createServer as createVite } from 'vite';
import { BODY_LIMIT } from '../src/workspace-contract.ts';
import { createWorkspaceServer } from '../backend/server.mjs';
import { adapters } from '../backend/provider-contract.ts';
import { getUsage, generate, reserveUsage } from '../backend/usage.mjs';
import { openWorkspace, WorkspaceError } from '../backend/storage.mjs';

const origin = 'https://intelligence.habibiland.org';
const prefix = '/api/workspace';
const owner = '111111111111111111';
const other = '222222222222222222';
const admin = '333333333333333333';
const key = () => randomBytes(32).toString('hex');

test('Worker and Pi backend keep conversations private and persistent', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'hi-stage2-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'workspace.sqlite');
  const db = openWorkspace(file);
  const backendKey = key();
  const usageKey = key();
  const server = createWorkspaceServer({ db, key: backendKey, usageKey, admins: [admin] });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  const localBackend = `http://127.0.0.1:${server.address().port}`;
  const vite = await createVite({ configFile: false, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  t.after(() => vite.close());
  const { default: worker } = await vite.ssrLoadModule('/src/worker.ts');
  const { seal, epochSeconds } = await vite.ssrLoadModule('/functions/_session.ts');
  const { discordConfig } = await vite.ssrLoadModule('/functions/_discord.ts');

  const env = {
    PASSCODE: 'test-only-passcode', SESSION_SECRET: key(), DISCORD_BOT_TOKEN: 'test-only-bot',
    DISCORD_CLIENT_ID: owner, DISCORD_GUILD_ID: other, DISCORD_ACCESS_ROLE_ID: admin,
    HI_BACKEND_URL: 'https://workspace-origin.invalid', HI_BACKEND_KEY: backendKey,
    HI_ACCESS_CLIENT_ID: 'test-only-client', HI_ACCESS_CLIENT_SECRET: 'test-only-access-secret',
    ASSETS: { fetch: async () => new Response('Workspace app', { headers: { 'Content-Type': 'text/html' } }) },
  };

  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (input, init) => {
    const url = new URL(input);
    assert.equal(url.origin, env.HI_BACKEND_URL);
    assert.equal(init.headers.get('CF-Access-Client-Id'), env.HI_ACCESS_CLIENT_ID);
    assert.equal(init.headers.get('CF-Access-Client-Secret'), env.HI_ACCESS_CLIENT_SECRET);
    assert.equal(init.headers.get('Cookie'), null);
    assert.equal(init.headers.get('User-Agent'), 'Habibi-Intelligence-Worker/1.0');
    assert.equal(init.redirect, 'manual');
    return realFetch(localBackend + url.pathname, init);
  });

  async function cookie(id, life = 600) {
    const token = await seal(env.SESSION_SECRET, discordConfig(env).sessionPurpose, `${epochSeconds() + life}.${id}`);
    return '__Host-hi-discord-session=' + token;
  }

  const memberSession = await cookie(owner);
  const otherSession = await cookie(other);
  const adminSession = await cookie(admin);
  const request = (path, method, session, body, requestOrigin = origin, overrides = {}) => worker.fetch(new Request(origin + path, {
    method,
    headers: {
      Origin: requestOrigin, Cookie: session ?? '', 'Content-Type': 'application/json',
      'X-HI-Identity': admin,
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

  assert.equal((await api('', 'GET')).status, 401);
  const loginPage = await request('/workspace', 'GET');
  assert.equal(loginPage.headers.get('Referrer-Policy'), 'same-origin');
  assert.match(await loginPage.text(), /Log in with Discord/);
  const appPage = await request('/workspace', 'GET', memberSession);
  assert.equal(appPage.headers.get('Referrer-Policy'), 'same-origin');
  assert.match(appPage.headers.get('Cache-Control'), /no-store/);
  assert.match(appPage.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
  assert.equal((await api('', 'GET', await cookie(owner, -10))).status, 401);
  const pinForm = new URLSearchParams({ passcode: env.PASSCODE, returnTo: '/workspace' });
  const pinRequest = () => new Request(origin + '/__habibi/login', { method: 'POST', headers: { Origin: origin }, body: pinForm });
  const throttled = await worker.fetch(pinRequest(), { ...env, HI_LOGIN_RATE: { limit: async () => ({ success: false }) } });
  assert.equal(throttled.status, 429);
  const pin = await worker.fetch(pinRequest(), env);
  assert.equal(pin.status, 303);
  assert.equal((await api('', 'GET', pin.headers.get('Set-Cookie').split(';')[0])).status, 403);
  assert.equal((await api('', 'GET', memberSession, undefined, origin, { HI_BACKEND_KEY: '' })).status, 503);
  assert.equal((await realFetch(localBackend + '/', { headers: { 'X-HI-Identity': owner } })).status, 401);
  assert.equal((await api('/conversations', 'POST', memberSession, start, 'https://elsewhere.invalid')).status, 403);
  assert.equal((await api('/conversations', 'POST', memberSession, { ...start, provider: 'Claude' })).status, 400);
  assert.equal((await api('/conversations', 'POST', memberSession, { ...start, title: 'X'.repeat(BODY_LIMIT) })).status, 413);
  assert.equal((await api('/preferences', 'PATCH', memberSession, { administrator: true })).status, 400);

  for (let retry = 0; retry < 2; retry += 1) {
    const response = await api('/conversations', 'POST', memberSession, start);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Cache-Control'), /no-store/);
    assert.deepEqual((await response.json()).messages.map(({ text }) => text), [first.text]);
  }
  const appended = { id: randomUUID(), text: 'Second message' };
  for (let retry = 0; retry < 2; retry += 1) {
    const response = await api(`/conversations/${id}/messages`, 'POST', memberSession, appended);
    assert.deepEqual((await response.json()).messages.map(({ text }) => text), [first.text, appended.text]);
  }
  assert.equal((await api('/conversations', 'POST', memberSession, { id: emptyId, title: 'Empty', provider: 'Gemini' })).status, 200);
  const otherProvider = await api('/conversations', 'POST', memberSession, { id: secondId, title: 'Different provider', provider: 'ChatGPT' });
  assert.equal((await otherProvider.json()).provider, 'ChatGPT');

  assert.equal((await read(otherSession)).status, 404);
  assert.equal((await read(adminSession)).status, 404);
  assert.equal((await api('/conversations/' + id, 'PATCH', otherSession, { title: 'changed' })).status, 404);
  assert.equal((await api('/conversations/' + id, 'DELETE', adminSession)).status, 404);
  assert.deepEqual((await (await api('', 'GET', otherSession)).json()).conversations, []);
  assert.equal((await api('/admin/limits', 'GET', memberSession)).status, 403);
  const updateLimits = { provider: 'Gemini', perMinute: 1, daily: 1, monthly: 2, globalMonthly: 2 };
  assert.equal((await api('/admin/limits', 'PUT', adminSession, updateLimits)).status, 200);
  assert.equal((await api('/admin/limits', 'PUT', adminSession, { ...updateLimits, daily: -1 })).status, 400);
  assert.equal((await api('/preferences', 'PATCH', memberSession, { provider: 'ChatGPT', theme: 'dark' })).status, 200);
  assert.deepEqual((await (await api('', 'GET', await cookie(owner))).json()).preferences, { provider: 'ChatGPT', theme: 'dark' });
  const renamed = await api('/conversations/' + id, 'PATCH', memberSession, { title: 'Renamed' });
  assert.equal((await renamed.json()).title, 'Renamed');
  assert.equal((await api(`/conversations/${id}/generate`, 'POST', memberSession, {})).status, 409);
  const usage = (await (await api('/usage', 'GET', memberSession)).json()).usage.find((row) => row.provider === 'Gemini');
  assert.deepEqual([usage.daily, usage.monthly, usage.failuresThisMonth, usage.dailyLimit, usage.monthlyLimit], [0, 0, 1, 1, 2]);

  const snapshot = join(dir, 'backup.sqlite');
  const restored = join(dir, 'restored.sqlite');
  const backup = (command, source, target) => spawnSync(process.execPath, ['backend/backup.mjs', command, source, target], { encoding: 'utf8' });
  for (const result of [backup('backup', file, snapshot), backup('restore', snapshot, restored)]) {
    assert.equal(result.status, 0, result.stderr);
  }
  assert.equal(backup('restore', snapshot, restored).status, 1, 'restore must not replace a database');
  const copy = openWorkspace(restored);
  try {
    assert.equal(copy.prepare('SELECT title FROM conversations WHERE owner = ? AND id = ?').get(owner, id).title, 'Renamed');
    assert.equal(copy.prepare('SELECT count(*) AS total FROM messages WHERE owner = ?').get(owner).total, 2);
  } finally {
    copy.close();
  }

  assert.equal((await api('/conversations/' + emptyId, 'DELETE', memberSession)).status, 200);
  assert.equal((await api('/account', 'DELETE', memberSession)).status, 200);
  assert.equal((await read(memberSession)).status, 404);
  const freshAccount = await (await api('', 'GET', memberSession)).json();
  assert.deepEqual(freshAccount, { role: 'member', preferences: {}, conversations: [] });
  assert.equal(db.prepare('SELECT count(*) AS total FROM messages WHERE owner = ?').get(owner).total, 0);

  const rateSubject = createHmac('sha256', usageKey).update(other).digest('hex');
  const now = Math.floor(Date.now() / 60_000);
  db.prepare('UPDATE request_limits SET requests = 90, minute = ? WHERE subject = ?').run(now, rateSubject);
  const limited = await api('', 'GET', otherSession);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '60');
  const logout = await request('/__habibi/logout', 'POST', memberSession);
  assert.equal(logout.status, 303);
  assert.ok(logout.headers.getSetCookie().every((value) => value.includes('Max-Age=0')));
});

test('provider adapter reservations cap spending and record usage and failures', async () => {
  const db = openWorkspace(':memory:');
  const subject = key();
  const failedSubject = key();
  const input = { model: 'test model', messages: [], maxOutputTokens: 32, signal: AbortSignal.timeout(1000) };
  db.exec("UPDATE provider_limits SET perMinute=1, daily=1, monthly=2, globalMonthly=2 WHERE provider='Gemini'");
  const adapter = {
    models: async () => [],
    generate: async () => ({ text: 'Fixture response', usage: { inputTokens: 2, outputTokens: 3 } }),
    classifyError: () => 'unavailable',
  };
  adapters.set('Gemini', adapter);
  try {
    assert.equal((await generate(db, subject, 'Gemini', input)).text, 'Fixture response');
    await assert.rejects(generate(db, subject, 'Gemini', input), { message: 'provider_rate_limited' });
    adapter.generate = async () => { throw new Error('Fixture failure'); };
    await assert.rejects(generate(db, failedSubject, 'Gemini', input), { message: 'provider_unavailable' });
    assert.throws(() => reserveUsage(db, key(), 'Gemini'), { message: 'provider_quota_reached' });
    assert.equal(getUsage(db, subject).find((item) => item.provider === 'Gemini').tokensThisMonth, 5);
    assert.equal(getUsage(db, failedSubject).find((item) => item.provider === 'Gemini').failuresThisMonth, 1);
    await assert.rejects(generate(db, subject, 'ChatGPT', input), WorkspaceError);
  } finally {
    adapters.clear();
    db.close();
  }
});
