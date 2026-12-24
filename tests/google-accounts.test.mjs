import { FLUX_MODEL, FLUX_USAGE_PROVIDER, FLUX_RELAY_PATH, LEGACY_FLUX_MODEL, LEGACY_FLUX_RELAY_PATH, WORKERS_NEURON_BUDGET } from '../src/flux-contract.ts';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { createServer as createVite } from 'vite';
import { createWorkspaceServer } from '../backend/server.mjs';
import { createConversation, getConversation, openWorkspace, WorkspaceError } from '../backend/storage.mjs';
import { approveAccount, approveMembers } from '../backend/google-auth.mjs';
import { totpAtStep } from '../backend/two-factor.mjs';
import { adapters } from '../backend/provider-contract.ts';
import { CUSTOM_INSTRUCTIONS_LIMIT, MESSAGE_LIMIT } from '../src/workspace-contract.ts';
import { GEMMA_CONTEXT_CHARS, GEMMA_MODEL, GEMMA_REQUEST_CHARS, signGemmaRequest } from '../src/gemma-relay-contract.ts';
import { personalModels } from '../backend/personal-providers.mjs';
import { createHabibiKnowledge } from '../backend/habibi-knowledge.mjs';
import { createLessonSchedule } from '../backend/lesson-schedule.mjs';
import { clientId, fixtureToken, stubCertificates } from './google-fixture.mjs';

const origin = 'https://intelligence.habibiland.org';
const apiPath = '/api/workspace';
const source = () => '2001:db8:' + randomBytes(2).toString('hex') + '::1';
const key = () => randomBytes(32).toString('hex');
const digest = (value) => createHash('sha256').update(value).digest('hex');

test('schema 18 keeps legacy FLUX images and their usage when model attribution is added', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'hi-flux-migration-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filename = join(directory, 'workspace.sqlite');
  const old = openWorkspace(filename);
  const owner = randomUUID(), id = randomUUID(), message = randomUUID();
  const original = readFileSync(new URL('./fixtures/upload.jpg', import.meta.url));
  const timestamp = new Date().toISOString();
  old.prepare('INSERT INTO accounts (id) VALUES (?)').run(owner);
  createConversation(old, owner, { id, title: 'Legacy image', provider: 'Gemma' });
  old.prepare('INSERT INTO messages (owner, conversation, id, role, text, timestamp) VALUES (?, ?, ?, ?, ?, ?)')
    .run(owner, id, message, 'assistant', 'Generated image', timestamp);
  old.prepare('INSERT INTO generated_images (owner, conversation, message, width, height, bytes) VALUES (?, ?, ?, ?, ?, ?)')
    .run(owner, id, message, 24, 16, original);
  old.prepare('INSERT INTO usage (id, subject, provider, timestamp, status, model, estimatedNeurons) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), 'test-subject', FLUX_USAGE_PROVIDER, timestamp, 'success', LEGACY_FLUX_MODEL, 83);
  old.exec('DROP TABLE place_replies; DROP TABLE place_usage; DROP TABLE calendar_replies; DROP TABLE calendar_proposals; DROP TABLE calendar_oauth; DROP TABLE calendar_connections; DROP TABLE ended_sessions; DROP TABLE risc_health; DROP TABLE risc_events; DROP TABLE google_protection; ALTER TABLE generated_images DROP COLUMN model; PRAGMA user_version = 18');
  old.close();
  const updated = openWorkspace(filename);
  try {
    assert.deepEqual(getConversation(updated, owner, id).messages[0].generatedImage, { width: 24, height: 16 });
    assert.deepEqual(Buffer.from(updated.prepare('SELECT bytes FROM generated_images').get().bytes), original);
    assert.equal(updated.prepare('SELECT sum(estimatedNeurons) AS total FROM usage WHERE provider = ?').get(FLUX_USAGE_PROVIDER).total, 83);
  } finally { updated.close(); }
});

test('Google accounts across the Worker and Pi, with Google certificate verification against fixture keys', async (t) => {
  stubCertificates(t);
  const directory = await mkdtemp(join(tmpdir(), 'hi-google-'));
  const file = join(directory, 'workspace.sqlite');
  const db = openWorkspace(file);
  const transportKey = key();
  const usageKey = key();
  const regularKnowledge = createHabibiKnowledge();
  const visionFixture = { mimeType: 'image/png', data: 'AQID' };
  const fluxTestImage = readFileSync(new URL('./fixtures/flux-1024.jpg', import.meta.url));
  let imageAdapterCalls = 0;
  let finishImage;
  let lessonSchedule = () => null;
  const server = createWorkspaceServer({ db, key: transportKey, usageKey, clientId, flux: async (prompt) => {
    imageAdapterCalls += 1;
    if (finishImage) await finishImage;
    if (prompt === 'Fixture failed request') throw new WorkspaceError(429, 'image_provider_limit');
    return fluxTestImage;
  }, lessonSchedule: (...args) => lessonSchedule(...args), knowledge: (messages, budget, signal) =>
    messages.at(-1)?.text === 'A test prompt' ? { text: '', image: visionFixture } : regularKnowledge(messages, budget, signal) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const vite = await createVite({ configFile: false, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  t.after(async () => {
    await vite.close();
    await new Promise((resolve) => server.close(resolve));
    db.close();
    await rm(directory, { recursive: true, force: true });
  });
  const { default: worker } = await vite.ssrLoadModule('/src/worker.ts');
  const env = {
    GOOGLE_CLIENT_ID: clientId, HI_BACKEND_KEY: transportKey, HI_BACKEND_URL: 'https://origin.invalid',
    HI_ACCESS_CLIENT_ID: 'fixture-client', HI_ACCESS_CLIENT_SECRET: 'fixture-secret',
    HI_LOGIN_RATE: { limit: async () => ({ success: true }) },
    ASSETS: { fetch: async () => new Response('<title>Private workspace</title>', { headers: { 'Content-Type': 'text/html' } }) },
  };
  const realFetch = globalThis.fetch;
  const piOrigin = 'http://127.0.0.1:' + server.address().port;
  let personalFetch;
  t.mock.method(globalThis, 'fetch', (input, init) => {
    const url = new URL(input);
    if (personalFetch && url.origin !== env.HI_BACKEND_URL) return personalFetch(url, init);
    assert.equal(url.origin, env.HI_BACKEND_URL);
    assert.equal(init.headers.get('Cookie'), null);
    assert.equal(init.headers.get('X-HI-Identity'), null);
    return realFetch(piOrigin + url.pathname, init);
  });

  function call(path, { method = 'GET', session, body, headers = {}, overrides = {} } = {}) {
    return worker.fetch(new Request(origin + path, {
      method,
      headers: {
        Origin: origin, 'X-HI-CSRF': '1', 'CF-Connecting-IP': source(),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(session ? { Cookie: session.cookie, 'X-HI-Account': session.account } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), { ...env, ...overrides });
  }
  const api = (path, options) => call(apiPath + path, options);
  const post = (path, body, options) => api(path, { method: 'POST', body, ...options });
  const expect = async (response, status, error) => {
    const result = await response;
    const payload = await result.json();
    assert.equal(result.status, status, JSON.stringify(payload));
    if (error) assert.equal(payload.error, error);
    return payload;
  };
  async function challenge() {
    const response = await post('/auth/challenge');
    assert.equal(response.status, 200);
    const cookie = response.headers.getSetCookie()[0];
    assert.match(cookie, /__Host-hi-google-nonce=[a-f0-9]+; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=300/u);
    return { nonce: (await response.json()).nonce, cookie: cookie.split(';')[0] };
  }
  function exchange(challenge, credential, oldSession) {
    return post('/auth/google', { credential }, { headers: {
      Cookie: challenge.cookie + (oldSession ? '; ' + oldSession.cookie : ''),
    } });
  }
  async function open(email, oldSession, claims) {
    const attempt = await challenge();
    return exchange(attempt, fixtureToken(email, attempt.nonce, claims), oldSession);
  }
  async function login(email, oldSession, claims) {
    const response = await open(email, oldSession, claims);
    await expect(response.clone(), 200);
    const cookies = response.headers.getSetCookie();
    assert.equal(cookies.length, 3);
    assert.match(cookies[0], /__Host-hi-google=[a-f0-9]+; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=604800/u);
    assert.match(cookies[1], /__Host-hi-google-nonce=;.+Max-Age=0/u);
    assert.match(cookies[2], /__Host-hi-google-mfa=;.+Max-Age=0/u);
    const cookie = cookies[0].split(';')[0];
    const profile = (await expect(api('', { headers: { Cookie: cookie } }), 200)).profile;
    assert.equal(profile.googleAuthenticatedAt, undefined);
    assert.equal(profile.googleAuthenticationStrength, undefined);
    const token = cookie.split('=')[1];
    assert.notEqual(db.prepare('SELECT token_hash FROM google_sessions WHERE token_hash = ?').get(digest(token)), undefined);
    assert.equal(db.prepare('SELECT token_hash FROM google_sessions WHERE token_hash = ?').get(token), undefined);
    return { cookie, account: profile.id };
  }

  await t.test('public landing, legal pages, secure popup headers and unauthorized quota checks', async () => {
    for (const path of ['/', '/privacy', '/terms', '/legal/privacy', '/legal/terms', '/legal/cookies', '/login', '/help']) {
      const page = await call(path);
      assert.equal(page.status, 200);
      assert.match(page.headers.get('Strict-Transport-Security'), /31536000/u);
      assert.match(page.headers.get('Permissions-Policy'), /microphone=\(\)/u);
      assert.match(await page.text(), /Habibi Intelligence/u);
    }
    const loginPage = await call('/login');
    assert.equal(loginPage.headers.get('Cross-Origin-Opener-Policy'), 'same-origin-allow-popups');
    assert.match(loginPage.headers.get('Content-Security-Policy'), /https:\/\/accounts\.google\.com\/gsi\/client/u);
    assert.match(await loginPage.text(), /google-login\.js/u);
    const home = await (await call('/')).text();
    assert.match(home, /href="\/login">Sign in/u);
    assert.match(await (await call('/', { headers: { Cookie: '__Host-hi-google=' + key() } })).text(), /href="\/workspace">Open workspace/u);
    for (const [, id] of home.matchAll(/(?:href="#|aria-controls="|aria-labelledby=")([\w-]+)"/gu)) assert.match(home, new RegExp(`id="${id}"`, 'u'), id);
    assert.doesNotMatch(home, /<script(?![^>]+src=)|\bon[a-z]+="|raspberry|sqlite/iu);
    const help = await call('/help');
    assert.match(await help.text(), /Help centre[\s\S]+id="troubleshooting"[\s\S]+id="support"/u);
    assert.equal((await call('/access-denied')).status, 403);
    assert.equal((await call('/workspace')).headers.get('Location'), '/login');
    assert.equal((await call('/workspace', { headers: { Cookie: 'hi_session=old; __Host-hi-discord-session=legacy' } })).headers.get('Location'), '/login');
    assert.equal((await call('/workspace', { headers: { Cookie: '__Host-hi-google=' + key() } })).headers.get('Location'), '/login');
    assert.equal((await call('/assets/unknown.js')).status, 401);
    await expect(post('/conversations/' + randomUUID() + '/generate', { promptId: randomUUID() }), 401);
    assert.equal(db.prepare('SELECT count(*) n FROM usage').get().n, 0);
    assert.equal((await realFetch(piOrigin + '/', { headers: { 'X-HI-Account': randomUUID() } })).status, 401);
  });

  await t.test('guest PIN grants only a guest session and does not forward account or AI requests', async () => {
    const pinEnv = { PASSCODE: '492810', SESSION_SECRET: key() };
    const guest = (path, options = {}) => call(path, { ...options, overrides: { ...pinEnv, ...options.overrides } });
    const attempt = (passcode, headers, overrides) => worker.fetch(new Request(origin + '/guest/login', {
      method: 'POST', headers: { Origin: origin, ...headers },
      body: new URLSearchParams({ passcode }),
    }), { ...env, ...pinEnv, ...overrides });
    const page = await guest('/login');
    const loginHtml = await page.text();
    assert.match(loginHtml, /Welcome back[\s\S]+Choose a Google Account approved for the Tech Kidz Workspace\.[\s\S]+Guest PIN[\s\S]+>OR</u);
    assert.doesNotMatch(loginHtml, /ownership code/i);
    assert.equal((await guest('/guest')).headers.get('Location'), '/login');
    assert.equal((await attempt('wrong')).headers.get('Location'), '/login?guest=invalid');
    assert.equal((await attempt(pinEnv.PASSCODE, { Origin: 'https://other.invalid' })).status, 403);
    assert.equal((await attempt(pinEnv.PASSCODE, {}, { HI_LOGIN_RATE: { limit: async () => ({ success: false }) } })).headers.get('Location'), '/login?guest=limited');
    assert.equal((await attempt(pinEnv.PASSCODE, {}, { SESSION_SECRET: '' })).status, 503);
    const login = await attempt(pinEnv.PASSCODE);
    assert.equal(login.headers.get('Location'), '/guest');
    const cookieHeader = login.headers.get('Set-Cookie');
    assert.match(cookieHeader, /^__Host-hi-guest=\d+\.[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=43200$/u);
    const Cookie = cookieHeader.split(';')[0];
    assert.equal((await guest('/guest', { headers: { Cookie } })).status, 200);
    assert.equal((await guest('/guest/session', { headers: { Cookie } })).status, 200);
    assert.equal((await guest('/guest/session', { headers: { Cookie: Cookie + '0' } })).status, 401);
    assert.equal((await guest('/guest/session', { headers: { Cookie }, overrides: { PASSCODE: '492811' } })).status, 401);
    assert.equal((await guest('/workspace', { headers: { Cookie } })).headers.get('Location'), '/login');
    assert.equal((await guest(apiPath, { headers: { Cookie } })).status, 401);
    assert.equal((await guest(apiPath + '/conversations/search', { method: 'POST', headers: { Cookie }, body: { query: 'Private' } })).status, 401);
    assert.equal((await guest(apiPath + '/admin/accounts', { headers: { Cookie } })).status, 401);
    assert.equal((await guest(apiPath + '/conversations/' + randomUUID() + '/generate',
      { method: 'POST', headers: { Cookie }, body: { promptId: randomUUID() } })).status, 401);
    const logout = await guest('/guest/logout', { method: 'POST', headers: { Cookie } });
    assert.equal(logout.headers.get('Location'), '/login');
    assert.match(logout.headers.get('Set-Cookie'), /Max-Age=0/u);
  });

  await t.test('CSRF, rate limits, allowlist, signature, expiry, issuer, audience, nonce and replay', async () => {
    await expect(post('/auth/challenge', undefined, { headers: { Origin: 'https://elsewhere.invalid' } }), 403, 'invalid_origin');
    await expect(post('/auth/challenge', undefined, { headers: { 'X-HI-CSRF': '' } }), 403, 'invalid_origin');
    await expect(post('/auth/challenge', undefined, { overrides: { HI_LOGIN_RATE: { limit: async () => ({ success: false }) } } }), 429);
    const ip = source();
    for (let index = 0; index < 12; index += 1) {
      await expect(post('/auth/challenge', undefined, { headers: { 'CF-Connecting-IP': ip } }), 200);
    }
    await expect(post('/auth/challenge', undefined, { headers: { 'CF-Connecting-IP': ip } }), 429);
    await expect(open('unapproved@gmail.com'), 403, 'access_denied');
    approveAccount(db, 'member@gmail.com');
    for (const claims of [
      { exp: Math.floor(Date.now() / 1000) - 1, iat: Math.floor(Date.now() / 1000) - 180 },
      { email_verified: false }, { nonce: 'wrong' }, { aud: 'other' }, { iss: 'https://example.org' }, { azp: 'other' },
    ]) {
      await expect(open('member@gmail.com', undefined, claims), 401, 'invalid_google_credential');
    }
    const attempt = await challenge();
    const credential = fixtureToken('member@gmail.com', attempt.nonce);
    await expect(exchange(attempt, credential.replace(/\.[^.]+$/u, '.forged'), undefined), 401, 'invalid_google_credential');
    await expect(exchange(attempt, credential, undefined), 401, 'challenge_expired');

    const concurrent = await challenge();
    const signed = fixtureToken('member@gmail.com', concurrent.nonce);
    const results = await Promise.all([exchange(concurrent, signed), exchange(concurrent, signed)]);
    assert.deepEqual(results.map((response) => response.status).sort(), [200, 401]);
    await Promise.all(results.map((response) => response.body.cancel()));
  });

  let admin;
  let member;
  let other;
  await t.test('code-free bootstrap, Google email authority, ten-person capacity and permanent Google account linking', async () => {
    const boot = approveAccount(db, 'admin@gmail.com', { admin: true });
    assert.equal('code' in boot, false);
    admin = await login(boot.email);
    const profile = await expect(api('', { session: admin }), 200);
    assert.equal(profile.role, 'admin');
    assert.equal(profile.profile.picture, 'https://lh3.googleusercontent.com/fixture-photo');

    const invite = await expect(post('/admin/accounts', {
      email: 'Member2@Gmail.com', action: 'approve', role: 'admin',
    }, { session: admin }), 200);
    assert.deepEqual(invite, { email: 'member2@gmail.com' });
    other = await login(invite.email);
    assert.equal((await expect(api('', { session: other }), 200)).role, 'member');
    assert.equal(db.prepare('SELECT code_hash FROM google_allowlist WHERE email = ?').get(invite.email).code_hash, null);
    await expect(open(invite.email, undefined, { sub: 'different-google-subject' }), 403, 'access_denied');
    await expect(post('/admin/accounts', { email: 'hosted@project.example', action: 'approve' }, { session: admin }), 200);
    assert.equal(approveMembers(db, ['fifth@gmail.com', 'fifth@gmail.com']), 1);
    assert.equal(approveMembers(db, ['fifth@gmail.com', boot.email]), 0);
    assert.equal(db.prepare('SELECT role FROM google_allowlist WHERE email = ?').get(boot.email).role, 'admin');
    const extras = Array.from({ length: 10 - db.prepare('SELECT count(*) total FROM google_allowlist').get().total }, (_, index) => `extra${index}@gmail.com`);
    assert.equal(approveMembers(db, extras), extras.length);
    assert.equal((await expect(api('/admin/accounts', { session: admin }), 200)).places, 10);
    assert.throws(() => approveMembers(db, ['eleventh@gmail.com']), { message: 'account_capacity' });
    await expect(post('/admin/accounts', { email: 'eleventh@gmail.com', action: 'approve' }, { session: admin }), 409, 'account_capacity');
    await expect(open('hosted@project.example'), 403, 'access_denied');
    await expect(open('hosted@project.example', undefined, { hd: 'different.example' }), 403, 'access_denied');
    await expect(open('hosted@project.example', undefined, { hd: 'project.example' }), 200);
    member = await login('member@gmail.com');
    await expect(post('/admin/accounts', { email: boot.email, action: 'suspend' }, { session: member }), 403, 'admin_required');
    await expect(post('/admin/accounts', { email: boot.email, action: 'suspend' }, { session: admin }), 403, 'admin_account_protected');
  });

  await t.test('chat and settings isolation, import, export and quota enforcement', async () => {
    const id = randomUUID();
    const firstMessage = { id: randomUUID(), text: 'Private sample' };
    await expect(post('/conversations', { id, title: 'Own conversation', provider: 'Gemma', firstMessage }, { session: member }), 200);
    await expect(api('/conversations/' + id, { session: admin }), 404, 'conversation_not_found');
    await expect(api('/conversations/' + id, { session: other }), 404, 'conversation_not_found');
    await expect(api('/conversations/' + id, { session: other, headers: { 'X-HI-Account': member.account } }), 401);
    await expect(api('/preferences', { method: 'PATCH', body: { theme: 'light' }, session: member }), 200);
    const personalization = { accentColor: 'teal', language: 'pl', chatTextSize: 'large', reduceMotion: true, highContrast: true };
    await expect(api('/preferences', { method: 'PATCH', body: personalization, session: member }), 200);
    for (const invalid of [{ accentColor: '#123456' }, { language: 'invalid' }, { chatTextSize: 42 }, { reduceMotion: 'false' }, { highContrast: null }]) {
      await expect(api('/preferences', { method: 'PATCH', body: { theme: 'dark', ...invalid }, session: member }), 400, 'invalid_preference');
    }
    assert.deepEqual((await expect(api('', { session: member }), 200)).preferences, { theme: 'light', ...personalization });
    assert.deepEqual((await expect(api('', { session: other }), 200)).preferences, {});
    const exported = await expect(api('/account/export', { session: member }), 200);
    assert.equal(exported.account.email, 'member@gmail.com');
    assert.equal(exported.conversations[0].messages[0].text, 'Private sample');
    const imported = { conversation: exported.conversations[0], owner: member.account };
    assert.equal((await expect(post('/conversations/import', imported, { session: other }), 200)).imported, true);
    assert.equal((await expect(post('/conversations/import', imported, { session: other }), 200)).imported, false);
    await expect(post('/conversations/import', { conversation: { provider: 'Claude' } }, { session: other }), 400, 'invalid_import');

    await expect(api('/admin/accounts/limits', {
      method: 'PUT', session: admin, body: { email: 'member@gmail.com', provider: 'Gemma', daily: 0, monthly: 0 },
    }), 200);
    let called = false;
    adapters.set('Gemma', { models: async () => { called = true; return []; } });
    try {
      await expect(post('/conversations/' + id + '/generate', { promptId: firstMessage.id }, { session: member }), 429, 'provider_quota_reached');
      assert.equal(called, false);
    } finally { adapters.delete('Gemma'); }
    const summary = await expect(api('/admin/accounts', { session: admin }), 200);
    assert.ok(summary.accounts.find((account) => account.email === 'member@gmail.com').usage.length);
    assert.ok(!JSON.stringify(summary).includes('Private sample'));
  });

  await t.test('lesson schedules are private to the signed-in account', async () => {
    const lesson = { date: '2026-12-07', subject: 'Mathematics', room: 'M12', teacher: 'Fixture Teacher', start: '09:00', end: '09:50' };
    const getSchedule = createLessonSchedule({ accounts: { 'member@gmail.com': [lesson] } });
    lessonSchedule = (owner, _now, email) => getSchedule(owner, new Date('2026-12-07T08:00:00Z'), email);
    try {
      await expect(api('/lessons'), 401, 'sign_in_required');
      assert.deepEqual((await expect(api('/lessons', { session: other }), 200)).timetable, null);
      assert.deepEqual((await expect(api('/lessons', { session: admin }), 200)).timetable, null);
      const response = await api('/lessons', { session: member });
      assert.match(response.headers.get('Cache-Control'), /\bno-store\b/u);
      const { timetable } = await expect(response, 200);
      assert.deepEqual(timetable.today, { date: lesson.date, hasLessons: true, lessons: [{
        subject: lesson.subject, room: lesson.room, teacher: lesson.teacher, start: lesson.start, end: lesson.end,
      }] });
      await expect(api('/lessons', { session: other, headers: { 'X-HI-Account': member.account } }), 401, 'sign_in_required');
    } finally {
      lessonSchedule = () => null;
    }
  });

  await t.test('custom instructions validate input and stay scoped to the account', async () => {
    const save = (customInstructions) => api('/preferences', { method: 'PATCH', body: { customInstructions }, session: member });
    await expect(api('/preferences'), 401);
    const sample = 'Use short bullet points.\nSpell in British English.';
    assert.equal((await expect(save('  ' + sample + '  '), 200)).preferences.customInstructions, sample);
    assert.equal((await expect(api('/preferences', { session: member }), 200)).preferences.customInstructions, sample);
    assert.equal((await expect(api('/preferences', { session: other }), 200)).preferences.customInstructions, undefined);
    await expect(api('/preferences', { session: other, headers: { 'X-HI-Account': member.account } }), 401);
    for (const value of [42, 'x'.repeat(CUSTOM_INSTRUCTIONS_LIMIT + 1), 'hi\x00there', '\ud800']) {
      await expect(save(value), 400, 'invalid_preference');
    }
    assert.equal((await expect(api('/account/export', { session: member }), 200)).preferences.customInstructions, sample);
    assert.equal((await expect(save('  '), 200)).preferences.customInstructions, undefined);
    assert.equal((await expect(api('/preferences', { session: member }), 200)).preferences.theme, 'light');
  });

  await t.test('conversation tools preserve ownership and temporary replies leave no chat records', async () => {
    const id = randomUUID();
    const folder = { id: randomUUID(), name: 'Learning', color: 'teal', icon: 'book' };
    const first = { id: randomUUID(), text: 'What is Habibi Land?' };
    const second = { id: randomUUID(), text: 'A later prompt' };
    const path = '/conversations/' + id;
    const asOther = { session: other };
    const asMember = { session: member };
    const change = (route, body, session = other) => api(route, { method: 'PATCH', body, session });
    await expect(post('/folders', folder, asOther), 200);
    await expect(post('/folders', { ...folder, id: randomUUID(), name: 'LEARNING' }, asOther), 409, 'folder_name_taken');
    await expect(change('/folders/' + folder.id, folder, member), 404, 'folder_not_found');
    await expect(post('/conversations', { id, title: 'Organized chat', provider: 'Gemma', firstMessage: first }, asOther), 200);
    await expect(change(path + '/organize', { folderId: folder.id }, member), 404, 'conversation_not_found');
    const pinned = await expect(change(path + '/organize', { pinned: true, folderId: folder.id }), 200);
    assert.deepEqual([pinned.pinned, pinned.archived, pinned.folderId], [1, 0, folder.id]);
    const archived = await expect(change(path + '/organize', { archived: true }), 200);
    assert.deepEqual([archived.pinned, archived.archived, archived.folderId], [0, 1, folder.id]);
    await expect(change(path + '/organize', { pinned: true }), 409, 'conversation_archived');
    assert.equal((await expect(post('/conversations/search', { query: 'Organized chat' }, asOther), 200)).hits[0].archived, 1);
    await expect(change(path + '/organize', { archived: false, pinned: true }), 200);
    await expect(change('/folders/' + folder.id, { ...folder, name: 'Revised folder' }), 200);

    const requests = [];
    const previousPerMinute = db.prepare("SELECT perMinute FROM provider_limits WHERE provider = 'Gemma'").get().perMinute;
    db.prepare("UPDATE provider_limits SET perMinute = 6 WHERE provider = 'Gemma'").run();
    adapters.set('Gemma', {
      models: async () => [{ id: 'fixture-gemma', name: 'Gemma 4' }],
      async *stream({ messages }) {
        requests.push(messages);
        yield { type: 'delta', text: 'Test ' };
        yield { type: 'done', result: { text: 'Test reply', usage: { inputTokens: 3, outputTokens: 2 } } };
      },
      classifyError: () => 'unavailable',
    });
    async function stream(response) {
      const result = await response;
      assert.equal(result.status, 200, await result.clone().text());
      assert.match(result.headers.get('Content-Type'), /application\/x-ndjson/u);
      const events = (await result.text()).trim().split('\n').map(JSON.parse);
      assert.equal(events.at(-1).type, 'done');
      return events.at(-1).message;
    }
    try {
      const instructions = 'Use bullet points.\n'.padEnd(CUSTOM_INSTRUCTIONS_LIMIT, '"');
      await expect(change('/preferences', { customInstructions: instructions }), 200);
      const reply = await stream(post(path + '/generate', { promptId: first.id }, asOther));
      const rate = (message, feedback, session = other) => api(path + '/messages/' + message + '/feedback', {
        method: 'PUT', body: { feedback }, session,
      });
      await expect(rate(reply.id, 'up', member), 404, 'message_not_found');
      await expect(rate(first.id, 'up'), 404, 'message_not_found');
      assert.equal((await expect(rate(reply.id, 'up'), 200)).messages[1].feedback, 'up');
      const before = await expect(post(path + '/messages', second, asOther), 200);
      const branchId = randomUUID();
      await expect(post(path + '/branch', { messageId: reply.id, id: branchId }, asMember), 404, 'conversation_not_found');
      const branch = await expect(post(path + '/branch', { messageId: reply.id, id: branchId }, asOther), 200);
      assert.deepEqual(branch.messages.map(({ text }) => text), [first.text, reply.text]);
      assert.equal(branch.messages.at(-1).feedback, null);
      assert.deepEqual([branch.pinned, branch.archived, branch.folderId], [0, 0, folder.id]);
      assert.equal((await expect(api(path, asOther), 200)).messages.length, 3);

      const exported = await expect(api('/account/export', asOther), 200);
      const copy = exported.conversations.find((chat) => chat.id === id);
      assert.equal(copy.folder.name, 'Revised folder');
      assert.equal(copy.messages[1].feedback, 'up');
      await expect(post('/conversations/import', { conversation: copy }, asMember), 200);
      const imported = await expect(api('', asMember), 200);
      assert.equal(imported.folders[0].name, 'Revised folder');
      assert.notEqual(imported.folders[0].id, folder.id);
      assert.equal(imported.conversations.find((chat) => chat.title === copy.title).folderId, imported.folders[0].id);

      const edit = { text: 'Revised original prompt', updatedAt: before.updatedAt, tailId: second.id };
      await expect(change(path + '/messages/' + first.id, { ...edit, tailId: reply.id }), 409, 'conversation_changed');
      await expect(change(path + '/messages/' + first.id, edit, member), 404, 'conversation_not_found');
      const edited = await expect(change(path + '/messages/' + first.id, edit), 200);
      assert.deepEqual(edited.messages.map(({ text }) => text), [edit.text]);
      const editedReply = await stream(post(path + '/generate', { promptId: first.id }, asOther));
      const revisedInstructions = 'Use a concise summary in British English.';
      await expect(change('/preferences', { customInstructions: revisedInstructions }), 200);
      await stream(post(path + '/regenerate', { promptId: first.id, replyId: editedReply.id, attemptId: randomUUID(), tone: 'playful' }, asOther));
      await expect(api('/folders/' + folder.id, { method: 'DELETE', session: other }), 200);
      assert.equal((await expect(api(path, asOther), 200)).folderId, null);
      assert.equal((await expect(api('/conversations/' + branchId, asOther), 200)).messages.length, 2);

      const lastPrompt = 'Temporary text only'.padEnd(MESSAGE_LIMIT, 'x');
      const temporary = { provider: 'Gemma', attemptId: randomUUID(), messages: [
        { role: 'user', text: 'Older temporary text'.padEnd(GEMMA_CONTEXT_CHARS - MESSAGE_LIMIT, 'x') },
        { role: 'user', text: lastPrompt },
      ] };
      await expect(post('/temporary/generate', temporary), 401, 'sign_in_required');
      await expect(post('/temporary/generate', temporary, asMember), 429, 'provider_quota_reached');
      await expect(post('/temporary/generate', { ...temporary, messages: [{ role: 'system', text: 'Invalid' }] }, asOther), 400, 'invalid_chat_context');
      const listBefore = (await expect(api('', asOther), 200)).conversations;
      await expect(change('/preferences', { customInstructions: instructions }), 200);
      const tempReply = await stream(post('/temporary/generate', { ...temporary, tone: 'playful' }, asOther));
      assert.equal(tempReply.text, 'Test reply');
      await expect(change('/preferences', { customInstructions: null }), 200);
      await stream(post('/temporary/generate', { ...temporary, attemptId: randomUUID() }, asOther));
      const after = await expect(api('/account/export', asOther), 200);
      assert.deepEqual((await expect(api('', asOther), 200)).conversations, listBefore);
      assert.doesNotMatch(JSON.stringify(after), /Temporary text only/);
      assert.ok(after.conversations.every((chat) => chat.messages.every(({ id }) => id !== tempReply.id)));
      assert.equal(after.usage.find(({ provider }) => provider === 'Gemma').daily, 5);
      assert.deepEqual(requests.map((messages) => messages.at(-1).text), [first.text, edit.text, edit.text, lastPrompt, lastPrompt]);
      for (const index of [0, 1, 3]) assert.ok(requests[index][0].text.includes(JSON.stringify(instructions)));
      assert.match(requests[0][0].text, /Habibi Land is a fictional nation for country roleplay/u);
      assert.doesNotMatch(requests[1][0].text, /Habibi Land reference data/u);
      assert.ok(requests[2][0].text.includes(revisedInstructions));
      for (const index of [2, 3]) assert.match(requests[index][0].text, /Playful tone is on.*make multiple mango callbacks.*What is a mango\?/u);
      for (const index of [0, 1, 4]) assert.doesNotMatch(requests[index][0].text, /Playful tone is on/u);
      assert.doesNotMatch(requests[4][0].text, /Account preferences/u);
      assert.equal(requests[3].length, 2);
      assert.equal(requests[4].length, 3);
      assert.ok(requests.every((messages) => messages.reduce((total, message) => total + message.text.length, 0) <= GEMMA_REQUEST_CHARS));

      const joke = 'oh ye he scammed me last week with my ebay iphone dihsplay package';
      const question = { id: randomUUID(), text: 'Who is Johns?' };
      await expect(post(path + '/messages', question, asOther), 200);
      assert.equal((await stream(post(path + '/generate', { promptId: question.id, tone: 'playful' }, asOther))).text, joke);
      assert.equal((await expect(api(path, asOther), 200)).messages.at(-1).text, joke);
      const jokeChat = { ...temporary, tone: 'playful', attemptId: randomUUID(), messages: [{ role: 'user', text: 'Who’s Johns?!' }] };
      assert.equal((await stream(post('/temporary/generate', jokeChat, asOther))).text, joke);
      assert.equal(requests.length, 5);
      assert.equal((await stream(post('/temporary/generate', { ...jokeChat, tone: 'standard', attemptId: randomUUID() }, asOther))).text, 'Test reply');
      assert.equal(requests.length, 6);

      for (const chatId of [id, branchId]) await expect(api('/conversations/' + chatId, { method: 'DELETE', session: other }), 200);
      await expect(api('/conversations/' + imported.conversations.find((chat) => chat.title === copy.title).id,
        { method: 'DELETE', session: member }), 200);
      await expect(api('/folders/' + imported.folders[0].id, { method: 'DELETE', session: member }), 200);
    } finally {
      adapters.delete('Gemma');
      db.prepare("UPDATE provider_limits SET perMinute = ? WHERE provider = 'Gemma'").run(previousPerMinute);
    }
  });

  await t.test('personal API key connections authenticate, stream and remain private', async () => {
    const memberOpts = { session: member };
    const otherOpts = { session: other };
    const fixtures = {
      'generativelanguage.googleapis.com': { provider: 'Gemini', header: 'x-goog-api-key', value: 'fixture-gemini-key' },
      'api.openai.com': { provider: 'ChatGPT', header: 'Authorization', value: 'fixture-openai-key' },
      'api.anthropic.com': { provider: 'Claude', header: 'x-api-key', value: 'fixture-claude-key' },
    };
    const used = [];
    const streams = {
      Gemini: [{ candidates: [{ content: { parts: [{ text: 'Gemini reply' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 5 } }],
      ChatGPT: [{ type: 'response.output_text.delta', delta: 'OpenAI reply' },
        { type: 'response.completed', response: { usage: { input_tokens: 4, output_tokens: 5 } } }],
      Claude: [{ type: 'message_start', message: { usage: { input_tokens: 4 } } },
        { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Claude reply' } },
        { type: 'message_delta', usage: { output_tokens: 5 }, delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' }],
    };
    personalFetch = async (url, init) => {
      const spec = fixtures[url.hostname];
      assert.ok(spec, url.hostname);
      const { provider, header, value } = spec;
      const supplied = init.headers[header];
      const expected = provider === 'ChatGPT' ? 'Bearer ' + value : value;
      assert.equal(url.protocol, 'https:');
      assert.equal(init.redirect, 'error');
      assert.ok(!url.href.includes('fixture'));
      assert.ok(!init.headers.Cookie && !init.headers['CF-Access-Client-Secret']);
      if (supplied !== expected) return Response.json({ error: 'sensitive fixture rejection' }, { status: 401 });
      if (provider === 'Claude') assert.equal(init.headers['anthropic-version'], '2023-06-01');
      if (!init.method) {
        assert.match(url.pathname, /\/models\//u);
        const model = personalModels[provider].id;
        return Response.json(provider === 'Gemini' ? { name: 'models/' + model } : { id: model });
      }
      const request = JSON.parse(init.body);
      assert.equal(init.method, 'POST');
      if (provider === 'Gemini') {
        assert.match(url.pathname, /:streamGenerateContent$/u);
        assert.equal(url.searchParams.get('alt'), 'sse');
        assert.deepEqual(request.contents.at(-1).parts, [{ text: 'A test prompt' }, { inlineData: visionFixture }]);
      } else {
        assert.equal(url.pathname, provider === 'Claude' ? '/v1/messages' : '/v1/responses');
        assert.equal(request.model, personalModels[provider].id);
        assert.equal(request.stream, true);
        const content = (request.input ?? request.messages).at(-1).content;
        if (provider === 'ChatGPT') {
          assert.equal(request.store, false);
          assert.deepEqual(content, [
            { type: 'input_text', text: 'A test prompt' },
            { type: 'input_image', image_url: 'data:image/png;base64,AQID', detail: 'auto' },
          ]);
        } else assert.deepEqual(content, [
          { type: 'text', text: 'A test prompt' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AQID' } },
        ]);
      }
      used.push(provider);
      return new Response(streams[provider].map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join(''),
        { headers: { 'Content-Type': 'text/event-stream' } });
    };
    const connect = (provider, key, options = memberOpts) => api('/integrations/' + provider, { ...options, method: 'PUT', body: { key } });
    const temp = (provider, options) => post('/temporary/generate', {
      attemptId: randomUUID(), provider, messages: [{ role: 'user', text: 'A test prompt' }],
    }, options);
    try {
      await expect(api('/integrations'), 401);
      await expect(connect('Gemini', 'fixture-gemini-key', { session: member, headers: { Origin: 'https://wrong.invalid' } }), 403, 'invalid_origin');
      await expect(connect('Gemini', 'fixture-invalid-key'), 400, 'invalid_provider_key');
      for (const { provider, value } of Object.values(fixtures)) {
        const connected = await expect(connect(provider, value), 200);
        assert.ok(connected.availableProviders.includes(provider));
        assert.doesNotMatch(JSON.stringify(connected), /fixture-.*-key/u);
        const row = db.prepare('SELECT encrypted_key FROM provider_credentials WHERE owner = ? AND provider = ?').get(member.account, provider);
        assert.ok(row?.encrypted_key && !row.encrypted_key.includes(value));
        await expect(temp(provider, otherOpts), 409, 'provider_unavailable');
        const id = randomUUID();
        const firstMessage = { id: randomUUID(), text: 'A test prompt' };
        await expect(post('/conversations', { id, provider, title: 'Private connector chat', firstMessage }, memberOpts), 200);
        const response = await post('/conversations/' + id + '/generate', { promptId: firstMessage.id }, memberOpts);
        assert.equal(response.status, 200);
        const events = (await response.text()).trim().split('\n').map(JSON.parse);
        assert.equal(events[0].type, 'progress');
        assert.equal(events.find(({ type }) => type !== 'progress').type, 'delta');
        assert.equal(events.at(-1).type, 'done');
        assert.equal(events.at(-1).message.text, streams[provider][0].delta ?? (provider === 'Claude' ? 'Claude reply' : 'Gemini reply'));
        await expect(api('/conversations/' + id, { method: 'DELETE', ...memberOpts }), 200);
      }
      assert.deepEqual(used, ['Gemini', 'ChatGPT', 'Claude']);
      const exportData = await expect(api('/account/export', memberOpts), 200);
      assert.doesNotMatch(JSON.stringify(exportData), /fixture-.*-key|encrypted_key/u);
      assert.equal(exportData.usage.filter((row) => used.includes(row.provider)).reduce((sum, row) => sum + row.tokensThisMonth, 0), 27);
      const snapshot = join(directory, 'key-free.sqlite');
      const backup = spawnSync(process.execPath, ['backend/backup.mjs', 'backup', file, snapshot], { encoding: 'utf8' });
      assert.equal(backup.status, 0, backup.stderr);
      const copied = openWorkspace(snapshot);
      try { assert.equal(copied.prepare('SELECT count(*) AS total FROM provider_credentials').get().total, 0); }
      finally { copied.close(); }
      await expect(connect('Claude', 'fixture-invalid-key'), 400, 'invalid_provider_key');
      assert.equal((await expect(api('/integrations', memberOpts), 200)).connections.find(({ provider }) => provider === 'Claude').connected, true);
      await expect(api('/admin/providers', { method: 'PUT', body: { provider: 'Claude', paused: true }, session: admin }), 200);
      await expect(temp('Claude', memberOpts), 409, 'provider_paused');
      await expect(api('/admin/providers', { method: 'PUT', body: { provider: 'Claude', paused: false }, session: admin }), 200);
      for (const provider of used) {
        const result = await expect(api('/integrations/' + provider, { ...memberOpts, method: 'DELETE' }), 200);
        assert.ok(!result.availableProviders.includes(provider));
        await expect(temp(provider, memberOpts), 409, 'provider_unavailable');
      }
    } finally { personalFetch = undefined; }
  });

  await t.test('read-aloud translation uses the selected language and normal authenticated usage', async () => {
    const path = '/speech/translate';
    const own = { session: other };
    const perMinute = db.prepare("SELECT perMinute FROM provider_limits WHERE provider = 'Gemma'").get().perMinute;
    db.prepare("UPDATE provider_limits SET perMinute = 30 WHERE provider = 'Gemma'").run();
    adapters.set('Gemma', {
      async *stream({ messages, reasoning }) {
        assert.equal(reasoning, false);
        assert.equal(messages.length, 2);
        const polish = messages[0].text.includes('into Polish');
        assert.equal(messages[1].text, polish ? 'The mug is blue.' : 'Kubek jest niebieski.');
        yield { type: 'done', result: { text: polish ? 'Kubek jest niebieski.' : 'The mug is blue.' } };
      },
      classifyError: () => 'unavailable',
    });
    try {
      await expect(post(path, { language: 'pl', text: 'The mug is blue.' }), 401, 'sign_in_required');
      await expect(post(path, { language: 'xx', text: 'Test' }, own), 400, 'invalid_speech_translation');
      await expect(post(path, { language: 'pl', text: 'x'.repeat(9001) }, own), 400, 'invalid_speech_translation');
      const existing = db.prepare("SELECT count(*) AS total FROM usage WHERE provider = 'Gemma'").get().total;
      assert.deepEqual(await expect(post(path, { language: 'pl', text: 'The mug is blue.' }, own), 200), { text: 'Kubek jest niebieski.' });
      assert.deepEqual(await expect(post(path, { language: 'en', text: 'Kubek jest niebieski.' }, own), 200), { text: 'The mug is blue.' });
      assert.equal(db.prepare("SELECT count(*) AS total FROM usage WHERE provider = 'Gemma'").get().total, existing + 2);
    } finally {
      db.prepare("UPDATE provider_limits SET perMinute = ? WHERE provider = 'Gemma'").run(perMinute);
      adapters.delete('Gemma');
    }
  });

  await t.test('saved summaries and opt-in memory remain private to the account', async () => {
    const own = { session: other };
    const wrong = { session: member };
    const memory = (method, path = '', body, account = own) => api('/memory' + path, { ...account, method, body });
    const chat = randomUUID();
    const path = '/conversations/' + chat;
    const first = { id: randomUUID(), text: 'A private planning conversation' };
    const noteText = 'I play the guitar.';
    const summaryText = 'A short planning recap.';
    const requests = [];
    const perMinute = db.prepare("SELECT perMinute FROM provider_limits WHERE provider = 'Gemma'").get().perMinute;
    db.prepare("UPDATE provider_limits SET perMinute = 30 WHERE provider = 'Gemma'").run();
    adapters.set('Gemma', {
      models: async () => [{ id: 'fixture-gemma', name: 'Gemma' }],
      async *stream({ messages }) {
        requests.push(messages);
        yield { type: 'done', result: { text: summaryText, usage: { inputTokens: 4, outputTokens: 5 } } };
      },
      classifyError: () => 'unavailable',
    });
    try {
      await expect(api('/memory'), 401);
      assert.deepEqual(await expect(memory('GET'), 200), { enabled: false, notes: [] });
      const { notes: [note] } = await expect(memory('POST', '', { text: noteText }), 200);
      await expect(memory('PATCH', '/' + note.id, { text: 'wrong owner' }, wrong), 404, 'memory_not_found');
      assert.deepEqual((await expect(memory('GET', '', undefined, wrong), 200)).notes, []);
      await expect(post('/conversations', { id: chat, title: 'Summary test', provider: 'Gemma', firstMessage: first }, own), 200);
      await expect(post(path + '/summary', {}, wrong), 404, 'conversation_not_found');
      const generate = (item) => post(path + '/generate', { promptId: item.id }, own);
      const response = await generate(first);
      assert.match(await response.text(), /planning recap/u);
      assert.doesNotMatch(requests.at(-1)[0].text, /guitar/u);
      await expect(memory('PATCH', '', { enabled: true }), 200);
      const added = { id: randomUUID(), text: 'The second planning question' };
      await expect(post(path + '/messages', added, own), 200);
      assert.match(await (await generate(added)).text(), /planning recap/u);
      assert.match(requests.at(-1)[0].text, /I play the guitar/u);
      const temporary = { provider: 'Gemma', attemptId: randomUUID(), messages: [{ role: 'user', text: 'Private temporary prompt' }] };
      assert.match(await (await post('/temporary/generate', temporary, own)).text(), /planning recap/u);
      assert.doesNotMatch(requests.at(-1)[0].text, /guitar/u);
      const summary = await expect(post(path + '/summary', {}, own), 200);
      assert.equal(summary.summary.text, summaryText);
      assert.match(requests.at(-1)[1].text, /private planning conversation[\s\S]+second planning question/u);
      assert.doesNotMatch(requests.at(-1)[0].text, /guitar/u);
      const used = requests.length;
      assert.deepEqual(await expect(post(path + '/summary', {}, own), 200), summary);
      assert.equal(requests.length, used);
      const exported = await expect(api('/account/export', own), 200);
      assert.equal(exported.memoryNotes[0].text, noteText);
      assert.equal(exported.conversations.find(({ id }) => id === chat).summary.text, summaryText);
      const last = { id: randomUUID(), text: 'An unsummarised update' };
      await expect(post(path + '/messages', last, own), 200);
      assert.deepEqual(await expect(api(path + '/summary', own), 200), { summary: null, stale: true });
      assert.deepEqual(await expect(api(path + '/summary', { ...own, method: 'DELETE' }), 200), { summary: null, stale: false });
      await expect(memory('PATCH', '/' + note.id, { text: 'I play the piano.' }), 200);
      await expect(memory('PATCH', '', { enabled: false }), 200);
      assert.match(await (await generate(last)).text(), /planning recap/u);
      assert.doesNotMatch(requests.at(-1)[0].text, /piano/u);
      assert.deepEqual(await expect(memory('DELETE'), 200), { enabled: false, notes: [] });
    } finally {
      db.prepare('DELETE FROM conversations WHERE owner = ? AND id = ?').run(other.account, chat);
      db.prepare('DELETE FROM memory_notes WHERE owner = ?').run(other.account);
      db.prepare("UPDATE accounts SET preferences = json_remove(preferences, '$.memoryEnabled') WHERE id = ?").run(other.account);
      db.prepare("UPDATE provider_limits SET perMinute = ? WHERE provider = 'Gemma'").run(perMinute);
      adapters.delete('Gemma');
    }
  });

  await t.test('shared permissions, revocable links, private context and owner billing', async () => {
    const own = { session: other };
    const invited = { session: member };
    const unauthorized = { session: admin };
    const id = randomUUID();
    const first = { id: randomUUID(), text: 'Owner planning message' };
    const entry = { id: randomUUID(), text: 'Prepare a plan for Habibi Land', attachments: [{ name: 'scope.md', text: 'Shared event notes.' }] };
    const chat = '/conversations/' + id;
    const manage = '/sharing/manage/' + id;
    const share = '/sharing/' + other.account + '/' + id;
    const state = (method, body, account = own) => api(manage, { ...account, method, body });
    const link = (token, account) => call('/api/public-share', { ...account, headers: { 'X-HI-Share': token } });
    const make = (item, account = invited) => post(share + '/messages', item, account);
    const generate = (item, account = invited) => post(share + '/generate', { promptId: item.id }, account);
    const role = (next, requestLimit = 1) => state('PUT', { email: 'member@gmail.com', role: next, requestLimit, acknowledged: true });
    const resetFixtureLimits = () => {
      for (const session of [other, member, admin]) {
        const subject = createHmac('sha256', usageKey).update(session.account).digest('hex');
        db.prepare('DELETE FROM request_limits WHERE subject = ?').run(subject);
      }
    };
    resetFixtureLimits();
    const perMinute = db.prepare("SELECT perMinute FROM provider_limits WHERE provider = 'Gemma'").get().perMinute;
    db.prepare("UPDATE provider_limits SET perMinute = 40 WHERE provider = 'Gemma'").run();
    const requests = [];
    let unblock;
    let hold;
    adapters.set('Gemma', {
      models: async () => [{ id: 'fixture-gemma', name: 'Gemma' }],
      async *stream({ messages }) {
        requests.push(messages);
        if (hold) await hold;
        yield { type: 'done', result: { text: 'Shared fixture reply', usage: { inputTokens: 4, outputTokens: 5 } } };
      },
      classifyError: () => 'unavailable',
    });
    try {
      await expect(post('/conversations', { id, title: 'Collaborative plan', provider: 'Gemma', firstMessage: first }, own), 200);
      assert.equal((await expect(state('GET'), 200)).mode, 'off');
      await expect(state('PATCH', { mode: 'anyone' }), 400, 'share_confirmation_required');
      await expect(role('viewer'), 200);
      await expect(api(chat, invited), 404, 'conversation_not_found');
      await expect(api(share, unauthorized), 404, 'conversation_not_found');
      await expect(state('PATCH', { mode: 'anyone', acknowledged: true }, invited), 404, 'conversation_not_found');
      await expect(make(entry), 403, 'share_view_only');
      await expect(generate(first), 403, 'share_view_only');
      const viewer = await expect(api(share, invited), 200);
      assert.equal(viewer.role, 'viewer');
      assert.equal(viewer.messages[0].author.role, 'owner');
      assert.equal((await expect(api('/sharing/incoming', invited), 200)).conversations[0].id, id);

      const restricted = await expect(state('PATCH', { mode: 'restricted' }), 200);
      await expect(link(restricted.token), 401, 'sign_in_required');
      await expect(link(restricted.token, unauthorized), 404, 'conversation_not_found');
      assert.equal((await expect(link(restricted.token, invited), 200)).role, 'viewer');
      const anyone = await expect(state('PATCH', { mode: 'anyone', rotate: true }), 200);
      await expect(link(restricted.token, invited), 404, 'conversation_not_found');
      assert.equal((await expect(link(anyone.token), 200)).role, 'viewer');
      await expect(call('/api/public-share', { method: 'POST', headers: { 'X-HI-Share': anyone.token } }), 405);
      assert.equal((await call('/share')).headers.get('Referrer-Policy'), 'no-referrer');

      await expect(role('editor'), 200);
      await expect(make({ ...entry, attachments: [{ name: 'image.svg', text: '<svg/>' }] }), 400, 'invalid_attachment');
      await expect(api(share + '/messages/' + first.id, { ...invited, method: 'PATCH', body: { text: 'overwrite owner' } }), 404);
      await expect(api('/preferences', { ...own, method: 'PATCH', body: { customInstructions: 'Owner-only instruction' } }), 200);
      await expect(post('/memory', { text: 'Owner-only memory note' }, own), 200);
      await expect(api('/memory', { ...own, method: 'PATCH', body: { enabled: true } }), 200);
      const editorBefore = (await expect(api('/usage', invited), 200)).usage.find(row => row.provider === 'Gemma').daily;
      const ownerBefore = (await expect(api('/usage', own), 200)).usage.find(row => row.provider === 'Gemma').daily;
      const posted = await expect(make(entry), 200);
      assert.equal(posted.messages.at(-1).author.role, 'editor');
      assert.equal((await expect(link(anyone.token), 200)).messages.at(-1).attachments[0].text, entry.attachments[0].text);
      assert.equal((await expect(make(entry), 200)).messages.length, 2);
      assert.deepEqual(await expect(api(share, { ...invited, headers: { 'X-HI-Revision': posted.revision } }), 200), { unchanged: true });
      hold = new Promise(resolve => { unblock = resolve; });
      const ongoing = await generate(entry);
      assert.equal(ongoing.status, 200);
      assert.equal((await expect(api(share, own), 200)).generating, true);
      await expect(generate(entry), 409, 'generation_in_progress');
      unblock();
      assert.match(await ongoing.text(), /Shared fixture reply/u);
      hold = undefined;
      assert.equal(requests.length, 1);
      assert.doesNotMatch(requests[0][0].text, /Owner-only|Habibi Land reference data/u);
      assert.match(requests[0][1].text + requests[0].at(-1).text, /Shared event notes/u);
      const ownerUsage = (await expect(api('/usage', own), 200)).usage.find(row => row.provider === 'Gemma');
      assert.equal(ownerUsage.daily, ownerBefore + 1);
      assert.equal((await expect(api('/usage', invited), 200)).usage.find(row => row.provider === 'Gemma').daily, editorBefore);
      assert.equal((await expect(state('GET'), 200)).collaborators[0].requests, 1);
      const later = { id: randomUUID(), text: 'Another editor message' };
      await expect(make(later), 200);
      await expect(generate(later), 429, 'collaborator_limit');
      await expect(api(share + '/messages/' + later.id, { ...invited, method: 'PATCH', body: { text: 'Revised editor message' } }), 200);
      await expect(role('editor', 2), 200);
      hold = new Promise(resolve => { unblock = resolve; });
      const revokedStream = await generate(later);
      assert.equal(revokedStream.status, 200);
      await expect(role('viewer'), 200);
      unblock();
      assert.doesNotMatch(await revokedStream.text(), /Shared fixture reply/u);
      hold = undefined;
      await expect(api(share + '/messages/' + later.id, { ...invited, method: 'DELETE' }), 403);
      await expect(role('editor'), 200);
      await expect(api(share + '/messages/' + later.id, { ...invited, method: 'DELETE' }), 200);
      await expect(role('viewer'), 200);
      await expect(make(later), 403, 'share_view_only');
      await expect(api(share + '/leave', { ...invited, method: 'DELETE' }), 200);
      await expect(api(share, invited), 404, 'conversation_not_found');
      await expect(role('editor'), 200);
      await expect(state('PUT', { email: 'admin@gmail.com', role: 'editor' }), 200);
      const simultaneous = ['First editor', 'Second editor'].map(text => ({ id: randomUUID(), text }));
      const posts = await Promise.all([make(simultaneous[0]), make(simultaneous[1], unauthorized)]);
      await Promise.all(posts.map(posted => expect(posted, 200)));
      const orderedMessages = (await expect(api(share, own), 200)).messages;
      assert.deepEqual(new Set(orderedMessages.slice(-2).map(message => message.id)), new Set(simultaneous.map(message => message.id)));
      await expect(state('PATCH', { mode: 'off' }), 200);
      await expect(link(anyone.token), 404, 'conversation_not_found');
      const deletedLink = await expect(state('PATCH', { mode: 'anyone' }), 200);
      await expect(api(chat, { ...own, method: 'DELETE' }), 200);
      await expect(link(deletedLink.token), 404, 'conversation_not_found');
    } finally {
      unblock?.();
      db.prepare('DELETE FROM conversations WHERE owner = ? AND id = ?').run(other.account, id);
      db.prepare('DELETE FROM memory_notes WHERE owner = ?').run(other.account);
      db.prepare("UPDATE accounts SET preferences = json_remove(preferences, '$.memoryEnabled', '$.customInstructions') WHERE id = ?").run(other.account);
      db.prepare("UPDATE provider_limits SET perMinute = ? WHERE provider = 'Gemma'").run(perMinute);
      adapters.delete('Gemma');
      resetFixtureLimits();
    }
  });

  await t.test('uploads persist privately, reach the model, and stay out of temporary history', async () => {
    const id = randomUUID();
    const own = { session: other };
    const image = { kind: 'image', name: 'Photo.jpg', data: readFileSync(new URL('./fixtures/upload.jpg', import.meta.url)).toString('base64') };
    const document = { name: 'Notes.pdf', text: 'The signed note contains fixture text.', truncated: true };
    const message = { id: randomUUID(), text: '', attachments: [image, document] };
    const chatPath = '/conversations/' + id;
    const supplied = [];
    const { perMinute } = db.prepare("SELECT perMinute FROM provider_limits WHERE provider = 'Gemma'").get();
    db.prepare("UPDATE provider_limits SET perMinute = 40 WHERE provider = 'Gemma'").run();
    adapters.set('Gemma', {
      models: async () => [{ id: 'fixture-gemma', name: 'Gemma' }],
      async *stream(input) {
        supplied.push(input);
        yield { type: 'done', result: { text: 'Received attachment context.' } };
      },
      classifyError: () => 'unavailable',
    });
    try {
      const start = { id, title: 'Upload check', provider: 'Gemma', firstMessage: message };
      await expect(post('/conversations', { ...start, firstMessage: { ...message, attachments: [{ ...image, data: 'VEVTVA==' }] } }, own), 400, 'invalid_attachment');
      await expect(post('/conversations', start), 401);
      const result = await expect(post('/conversations', start, own), 200);
      assert.deepEqual(result.messages[0].attachments, [image, document]);
      assert.deepEqual((await expect(api(chatPath, own), 200)).messages[0].attachments, [image, document]);
      await expect(api(chatPath, { session: admin }), 404, 'conversation_not_found');
      assert.match(await (await post(chatPath + '/generate', { promptId: message.id }, own)).text(), /Received attachment context\./u);
      assert.equal(supplied[0].image.data, image.data);
      assert.equal(supplied[0].image.mimeType, 'image/jpeg');
      assert.match(supplied[0].messages.at(-1).text, /fixture text/u);
      assert.doesNotMatch(supplied[0].messages.at(-1).text, /undefined/u);
      const temporary = await post('/temporary/generate', {
        provider: 'Gemma', attemptId: randomUUID(), messages: [{ role: 'user', text: 'Read this image' }], image,
      }, own);
      assert.match(await temporary.text(), /Received attachment context\./u);
      assert.equal(supplied[1].image.data, image.data);
      const stored = db.prepare('SELECT count(*) AS n FROM messages WHERE owner = ? AND instr(attachments, ?) > 0').get(other.account, image.data);
      assert.equal(stored.n, 1);
      const share = await expect(api('/sharing/manage/' + id, { ...own, method: 'PATCH', body: { mode: 'anyone', acknowledged: true } }), 200);
      const viewed = await expect(call('/api/public-share', { headers: { 'X-HI-Share': share.token } }), 200);
      assert.deepEqual(viewed.messages[0].attachments, [image, document]);
      const imported = await expect(post('/conversations/import', { conversation: result }, { session: admin }), 200);
      assert.equal(imported.imported, true);
      const exportResponse = await api('/account/export', { session: admin });
      assert.ok((await exportResponse.json()).conversations.some(chat => chat.title === start.title && chat.messages[0].attachments?.[0].data === image.data));
    } finally {
      db.prepare('DELETE FROM conversations WHERE title = ? AND owner IN (?, ?)').run('Upload check', other.account, admin.account);
      db.prepare("UPDATE provider_limits SET perMinute = ? WHERE provider = 'Gemma'").run(perMinute);
      adapters.delete('Gemma');
    }
  });

  await t.test('FLUX relay validates its schema, moderates twice and stays gated to the verified plan', async () => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const capture = [];
    const callRelay = async (body, overrides = {}, legacy = false) => {
      const raw = JSON.stringify(body);
      return call(legacy ? LEGACY_FLUX_RELAY_PATH : FLUX_RELAY_PATH, {
        method: 'POST', body, headers: { 'X-HI-Flux-Time': timestamp,
          'X-HI-Flux-Signature': await signGemmaRequest(transportKey, timestamp, (legacy ? 'flux:' : 'flux2:') + raw) },
        overrides: { HI_WORKERS_FREE_VERIFIED: 'true', AI: { async run(model, input) {
          capture.push({ model, input });
          if (model === FLUX_MODEL || model === LEGACY_FLUX_MODEL) return { image: fluxTestImage.toString('base64') };
          const rejected = body.prompt === 'Fixture rejected prompt' ||
            (body.prompt === 'Fixture rejected image' && Array.isArray(input.messages.at(-1).content));
          if (body.prompt === 'Fixture ambiguous screening') return { response: 'Cannot decide.' };
          if (body.prompt === 'Fixture incomplete screening' && capture.length === 1) return {};
          return { response: rejected ? 'DENY' : 'ALLOW.' };
        } }, ...overrides },
      });
    };
    await expect(callRelay({ prompt: 'short', steps: 9 }), 400, 'image_prompt_invalid');
    await expect(callRelay({ prompt: 'x'.repeat(2049) }), 400, 'image_prompt_invalid');
    await expect(callRelay({ prompt: 'a blue house' }, { HI_WORKERS_FREE_VERIFIED: undefined }), 503, 'image_unavailable');
    await expect(callRelay({ prompt: 'Fixture rejected prompt' }), 422, 'image_prompt_blocked');
    assert.deepEqual(capture.map(({ model }) => model), [GEMMA_MODEL]);
    capture.length = 0;
    const image = await callRelay({ prompt: 'A blue house in snow' });
    assert.equal(image.headers.get('Content-Type'), 'image/jpeg');
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), fluxTestImage);
    assert.deepEqual(capture.map(({ model }) => model), [GEMMA_MODEL, FLUX_MODEL, GEMMA_MODEL]);
    const { body, contentType } = capture[1].input.multipart;
    const form = await new Response(body, { headers: { 'Content-Type': contentType } }).formData();
    assert.deepEqual(Object.fromEntries(form), { prompt: 'A blue house in snow', width: '1024', height: '1024' });
    assert.equal(capture[2].input.messages.at(-1).content.at(-1).type, 'image_url');
    await expect(callRelay({ prompt: 'Fixture rejected image' }), 422, 'image_safety_blocked');
    capture.length = 0;
    await expect(callRelay({ prompt: 'Fixture ambiguous screening' }), 503, 'image_safety_unavailable');
    assert.deepEqual(capture.map(({ model }) => model), [GEMMA_MODEL, GEMMA_MODEL]);
    capture.length = 0;
    assert.equal((await callRelay({ prompt: 'Fixture incomplete screening' })).status, 200);
    assert.deepEqual(capture.map(({ model }) => model), [GEMMA_MODEL, GEMMA_MODEL, FLUX_MODEL, GEMMA_MODEL]);
    capture.length = 0;
    assert.equal((await callRelay({ prompt: 'A blue house in snow' }, {}, true)).status, 200);
    assert.deepEqual(capture.map(({ model }) => model), [GEMMA_MODEL, LEGACY_FLUX_MODEL, GEMMA_MODEL]);
    assert.deepEqual(capture[1].input, { prompt: 'A blue house in snow', steps: 4 });

    // Cloudflare's own failures keep their meaning. Only the number leaves the relay, never the text, which can repeat the prompt.
    const failing = (error, model = FLUX_MODEL) => ({ AI: { async run(used) {
      if (used === model) throw Object.assign(new Error(error), { name: 'AiError' });
      return { response: 'ALLOW' };
    } } });
    for (const [text, status, code, provider] of [
      ['3030: Your output has been flagged. Private words', 422, 'image_model_refused', '3030'],
      ['AiError: AiError: 3036: You have used up your daily free allocation', 429, 'workers_ai_allowance', '3036'],
      ['4006: you have used up your daily free allocation of 10,000 neurons', 429, 'workers_ai_allowance', '4006'],
      ['3040: Capacity temporarily exceeded', 429, 'image_busy', '3040'],
      ['3007: Request timeout', 504, 'image_timed_out', '3007'],
      ['5028: This model was deprecated', 503, 'image_model_unavailable', '5028'],
      ['Something about 3030 people', 503, 'image_unavailable', null],
    ]) {
      const failed = await callRelay({ prompt: 'A blue house in snow' }, failing(text));
      assert.equal(failed.status, status);
      assert.equal(failed.headers.get('X-HI-Provider-Code'), provider);
      assert.deepEqual(await failed.json(), { error: code });
    }
    await expect(callRelay({ prompt: 'A blue house in snow' }, failing('3030: flagged', GEMMA_MODEL)), 503, 'image_safety_unavailable');
  });

  await t.test('image persistence, guest isolation, sharing, duplicates, retries and charged allowances', async () => {
    const own = { session: other };
    const editor = { session: member };
    const administrator = { session: admin };
    const root = randomUUID();
    const prompt = { id: randomUUID(), text: 'Paint a lighthouse in a storm', imagePrompt: true };
    const conversation = '/conversations/' + root;
    const shared = '/sharing/' + other.account + '/' + root;
    const settings = { personal: true, guest: false, daily: 10, guestDaily: 1, sharedDaily: 30 };
    const change = (values, identity = administrator) => api('/admin/images', { method: 'PUT', body: { ...settings, ...values }, ...identity });
    const request = { promptId: prompt.id, attemptId: randomUUID() };
    const subject = createHmac('sha256', usageKey).update(other.account).digest('hex');
    const pin = { PASSCODE: '531972', SESSION_SECRET: key() };
    const guestLogin = await worker.fetch(new Request(origin + '/guest/login', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ passcode: pin.PASSCODE }),
    }), { ...env, ...pin });
    const guestCookie = guestLogin.headers.get('Set-Cookie').split(';')[0];
    const guest = (body) => call('/api/guest-image', { method: 'POST', body, overrides: pin, headers: { Cookie: guestCookie, 'CF-Connecting-IP': '127.0.0.1' } });
    let unblock;
    let importedId;
    try {
      await expect(change({}, editor), 403, 'admin_required');
      await expect(change({}), 200);
      assert.equal((await expect(api('', own), 200)).imageGeneration, true);
      await expect(guest({ prompt: prompt.text, attemptId: randomUUID() }), 403, 'image_disabled');
      await expect(post('/conversations', { id: root, title: 'FLUX fixture', provider: 'Gemma', firstMessage: prompt }, own), 200);
      await expect(post(conversation + '/generate-image', request, editor), 409, 'prompt_not_current');
      await expect(post(conversation + '/generate', { promptId: prompt.id }, own), 409, 'provider_unavailable');
      const invite = (role) => api('/sharing/manage/' + root, { ...own, method: 'PUT', body: { email: 'member@gmail.com', role, acknowledged: true } });
      await expect(invite('viewer'), 200);
      await expect(post(shared + '/generate-image', request, editor), 403, 'share_view_only');
      await expect(invite('editor'), 200);
      const served = imageAdapterCalls;
      finishImage = new Promise(resolve => { unblock = resolve; });
      const generated = post(shared + '/generate-image', request, editor);
      for (let attempt = 0; imageAdapterCalls === served && attempt < 80; attempt += 1) await new Promise(resolve => setTimeout(resolve, 5));
      assert.equal(imageAdapterCalls, served + 1);
      await expect(post(shared + '/generate-image', request, editor), 409, 'generation_in_progress');
      unblock();
      finishImage = undefined;
      const reply = await expect(generated, 200);
      assert.equal(reply.generatedImage.width, 1024);
      assert.equal(reply.generatedImage.model, FLUX_MODEL);
      assert.equal(reply.generatedImage.data, undefined);
      const storedImage = (await expect(api(shared, editor), 200)).messages.at(-1);
      assert.deepEqual(storedImage.generatedImage, reply.generatedImage);
      const recovered = await expect(api(conversation + '/generation/' + prompt.id, own), 200);
      assert.equal(recovered.state, 'complete');
      assert.deepEqual(recovered.message.generatedImage, reply.generatedImage);
      const asset = '/generated-image/' + other.account + '/' + root + '/' + reply.id;
      assert.equal((await expect(post(shared + '/generate-image', request, editor), 200)).id, reply.id);
      const download = await api(asset, editor);
      assert.deepEqual(Buffer.from(await download.arrayBuffer()), fluxTestImage);
      assert.match(download.headers.get('Cache-Control'), /no-store/u);
      const exported = (await expect(api('/account/export', own), 200)).conversations.find(({ id }) => id === root);
      assert.equal(exported.messages.at(-1).generatedImage.data, fluxTestImage.toString('base64'));
      assert.equal((await expect(post('/conversations/import', { conversation: exported }, administrator), 200)).imported, true);
      importedId = db.prepare('SELECT id FROM conversations WHERE owner = ? AND title = ?').get(admin.account, exported.title).id;
      const imported = await expect(api('/conversations/' + importedId, administrator), 200);
      assert.equal(imported.messages[1].generatedImage.promptId, imported.messages[0].id);
      assert.equal(imported.messages[1].generatedImage.model, FLUX_MODEL);
      await expect(api(asset, administrator), 404, 'conversation_not_found');
      await expect(api(asset, { headers: { Cookie: guestCookie }, overrides: pin }), 401);
      const imageUsage = db.prepare('SELECT subject, provider, model, estimatedNeurons FROM usage WHERE id = ?').get(request.attemptId);
      assert.equal(imageUsage.subject, subject);
      assert.equal(imageUsage.provider, FLUX_USAGE_PROVIDER);
      assert.equal(imageUsage.model, FLUX_MODEL);
      assert.equal(imageUsage.estimatedNeurons, 130);
      const link = await expect(api('/sharing/manage/' + root, { ...own, method: 'PATCH', body: { mode: 'anyone' } }), 200);
      const linkedAsset = () => call('/api/public-share/image/' + reply.id, { headers: { 'X-HI-Share': link.token } });
      assert.equal((await linkedAsset()).status, 200);
      await expect(api('/sharing/manage/' + root, { ...own, method: 'PATCH', body: { mode: 'off' } }), 200);
      await expect(linkedAsset(), 404, 'conversation_not_found');
      await expect(api('/sharing/manage/' + root, { ...own, method: 'DELETE', body: { email: 'member@gmail.com' } }), 200);
      await expect(api(asset, editor), 404, 'conversation_not_found');
      const revised = { id: randomUUID(), text: 'Fixture failed request', imagePrompt: true };
      await expect(post(conversation + '/messages', revised, own), 200);
      const fresh = { promptId: revised.id, attemptId: randomUUID() };
      await expect(post(conversation + '/generate-image', fresh, own), 429, 'image_provider_limit');
      await expect(post(conversation + '/generate-image', fresh, own), 409, 'image_duplicate');
      await expect(change({ guest: true }), 200);
      const guestBody = { prompt: 'A snowy mountain at sunrise', attemptId: randomUUID() };
      assert.ok((await expect(guest(guestBody), 200)).generatedImage.data);
      await expect(guest(guestBody), 409, 'image_duplicate');
      await expect(guest({ ...guestBody, attemptId: randomUUID() }), 429, 'image_limit');
      assert.equal(db.prepare('SELECT count(*) AS n FROM generated_images WHERE conversation = ?').get(root).n, 1);
      assert.ok((await expect(api('/admin/overview', administrator), 200)).images.today >= 3);
      await expect(post('/temporary/image', { prompt: 'Another forest', attemptId: randomUUID() }, own), 429, 'provider_rate_limited');
      db.prepare('UPDATE usage SET estimatedNeurons = ? WHERE id = ?').run(WORKERS_NEURON_BUDGET, fresh.attemptId);
      await expect(post('/temporary/image', { prompt: 'A forest', attemptId: randomUUID() }, own), 429, 'workers_ai_allowance');
      await expect(api(conversation, { ...own, method: 'DELETE' }), 200);
      await expect(api(asset, own), 404, 'conversation_not_found');
    } finally {
      unblock?.();
      finishImage = undefined;
      db.prepare('DELETE FROM conversations WHERE owner = ? AND id = ?').run(other.account, root);
      if (importedId) db.prepare('DELETE FROM conversations WHERE owner = ? AND id = ?').run(admin.account, importedId);
      db.prepare('DELETE FROM usage WHERE provider = ?').run(FLUX_USAGE_PROVIDER);
      await change({ daily: 5 });
      for (const session of [other, member, admin]) {
        const hash = createHmac('sha256', usageKey).update(session.account).digest('hex');
        db.prepare('DELETE FROM request_limits WHERE subject = ?').run(hash);
      }
    }
  });

  await t.test('generated files survive a lost stream and follow the chat’s download permissions', async () => {
    const own = { session: other };
    const editor = { session: member };
    const outsider = { session: admin };
    const id = randomUUID();
    const prompt = { id: randomUUID(), text: 'Create a .txt file about apples' };
    const conversation = '/conversations/' + id;
    const shared = '/sharing/' + other.account + '/' + id;
    const ownerSubject = createHmac('sha256', usageKey).update(other.account).digest('hex');
    const quota = db.prepare("SELECT perMinute FROM provider_limits WHERE provider = 'Gemma'").get().perMinute;
    const makeRoom = db.prepare("UPDATE provider_limits SET perMinute = ? WHERE provider = 'Gemma'");
    const usageBefore = db.prepare("SELECT count(*) AS n FROM usage WHERE subject = ? AND provider = 'Gemma'").get(ownerSubject).n;
    const { promise, resolve } = Promise.withResolvers();
    let generated = 0;
    let importedId;
    let branchId;
    adapters.set('Gemma', {
      models: async () => [{ id: GEMMA_MODEL, name: 'Gemma 4' }],
      async *stream(input) {
        assert.match(input.messages[0].text, /Generate downloadable file content/u);
        generated++;
        await promise;
        const text = JSON.stringify({ files: [{ name: 'apples.txt', format: 'txt', text: 'Apples · Łódź' }] });
        yield { type: 'delta', text };
        yield { type: 'done', result: { text, usage: { inputTokens: 2, outputTokens: 2 } } };
      },
      classifyError: () => 'unavailable',
    });
    makeRoom.run(40);
    const events = async (response) => (await (await response).text()).trim().split('\n').map((line) => JSON.parse(line));
    try {
      await expect(post('/conversations', { id, title: 'Generated file fixture', provider: 'Gemma', firstMessage: prompt }), 401);
      await expect(post('/conversations', { id, title: 'Generated file fixture', provider: 'Gemma', firstMessage: prompt }, own), 200);
      const permissions = (role) => api('/sharing/manage/' + id, { ...own, method: 'PUT',
        body: { email: 'member@gmail.com', role, acknowledged: true } });
      await expect(permissions('viewer'), 200);
      await expect(post(shared + '/generate', { promptId: prompt.id }, editor), 403, 'share_view_only');
      await expect(permissions('editor'), 200);
      const inFlight = await post(shared + '/generate', { promptId: prompt.id }, editor);
      assert.equal(inFlight.status, 200);
      await expect(post(shared + '/generate', { promptId: prompt.id }, editor), 409, 'generation_in_progress');
      await inFlight.body.cancel();
      resolve();
      let recovered;
      for (let index = 0; index < 40; index++) {
        recovered = await expect(api(conversation + '/generation/' + prompt.id, own), 200);
        if (recovered.state === 'complete') break;
        await new Promise((ready) => setTimeout(ready, 10));
      }
      assert.equal(recovered.state, 'complete');
      const { message } = recovered;
      const [file] = message.generatedFiles;
      assert.equal(file.name, 'apples.txt');
      assert.equal(file.data, undefined);
      const getAsset = (identity, chat = id, messageId = message.id, fileId = file.id, account = other.account) =>
        api(`/generated-file/${account}/${chat}/${messageId}/${fileId}`, identity);
      assert.equal((await events(post(shared + '/generate', { promptId: prompt.id }, editor))).at(-1).message.id, message.id);
      assert.equal(generated, 1);
      assert.equal(db.prepare("SELECT count(*) AS n FROM usage WHERE subject = ? AND provider = 'Gemma'").get(ownerSubject).n, usageBefore + 1);
      await expect(getAsset(outsider), 404, 'conversation_not_found');
      const download = await getAsset(editor);
      assert.equal(download.status, 200);
      assert.equal(download.headers.get('Content-Disposition'), 'attachment; filename="apples.txt"');
      assert.equal(download.headers.get('Content-Type'), 'text/plain');
      assert.equal(await download.text(), 'Apples · Łódź');
      assert.match(download.headers.get('Cache-Control'), /no-store/u);
      await expect(permissions('viewer'), 200);
      assert.equal((await getAsset(editor)).status, 200);
      const share = (mode) => api('/sharing/manage/' + id, { ...own, method: 'PATCH', body: { mode } });
      const link = await expect(share('anyone'), 200);
      const publicFile = () => call(`/api/public-share/file/${message.id}/${file.id}`, { headers: { 'X-HI-Share': link.token } });
      assert.equal(await (await publicFile()).text(), 'Apples · Łódź');
      await expect(share('off'), 200);
      await expect(publicFile(), 404, 'conversation_not_found');
      await expect(api('/sharing/manage/' + id, { ...own, method: 'DELETE', body: { email: 'member@gmail.com' } }), 200);
      await expect(getAsset(editor), 404, 'conversation_not_found');

      const exported = (await expect(api('/account/export', own), 200)).conversations.find((row) => row.id === id);
      assert.equal(exported.messages.at(-1).generatedFiles[0].recipe.text, 'Apples · Łódź');
      await expect(post('/conversations/import', { conversation: exported }, outsider), 200);
      importedId = db.prepare('SELECT id FROM conversations WHERE owner = ? AND title = ?').get(admin.account, exported.title).id;
      const restored = (await expect(api('/conversations/' + importedId, outsider), 200)).messages.at(-1);
      assert.equal(await (await getAsset(outsider, importedId, restored.id, restored.generatedFiles[0].id, admin.account)).text(), 'Apples · Łódź');
      branchId = randomUUID();
      await expect(post(conversation + '/branch', { messageId: message.id, id: branchId }, own), 200);
      assert.equal(await (await getAsset(own, branchId)).text(), 'Apples · Łódź');

      const temporary = await events(post('/temporary/generate', { provider: 'Gemma', tone: 'standard', attemptId: randomUUID(),
        messages: [{ role: 'user', text: prompt.text }] }, own));
      assert.ok(temporary.every((event) => event.type !== 'delta'));
      assert.equal(Buffer.from(temporary.filter((event) => event.type === 'file_chunk').map((event) => event.data).join(''), 'base64')
        .toString(), 'Apples · Łódź');
      assert.equal(db.prepare('SELECT count(*) AS n FROM generated_files WHERE message = ?').get(temporary.at(-1).message.id).n, 0);
      await expect(api(conversation, { ...own, method: 'DELETE' }), 200);
      await expect(getAsset(own), 404, 'conversation_not_found');
    } finally {
      resolve();
      adapters.delete('Gemma');
      makeRoom.run(quota);
      db.prepare('DELETE FROM conversations WHERE id IN (?, ?, ?)').run(id, importedId ?? '', branchId ?? '');
    }
  });

  await t.test('editor requests use the owner’s personal key only with explicit consent', async () => {
    const own = { session: other };
    const invited = { session: member };
    const id = randomUUID();
    const prompt = { id: randomUUID(), text: 'Gemini shared prompt' };
    const share = '/sharing/' + other.account + '/' + id;
    const manage = '/sharing/manage/' + id;
    let generations = 0;
    personalFetch = async (url, init) => {
      assert.equal(url.hostname, 'generativelanguage.googleapis.com');
      if (!init.method) return Response.json({ name: 'models/' + personalModels.Gemini.id });
      assert.equal(init.headers['x-goog-api-key'], 'owner-fixture-key');
      generations += 1;
      return new Response('data: ' + JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'Shared Gemini reply' }] }, finishReason: 'STOP' }],
      }) + '\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
    };
    const send = (path, method, body, account = own) => api(path, { ...account, method, body });
    try {
      for (const session of [other, member]) {
        const subject = createHmac('sha256', usageKey).update(session.account).digest('hex');
        db.prepare('DELETE FROM request_limits WHERE subject = ?').run('integration:' + subject);
      }
      await expect(send('/integrations/Gemini', 'PUT', { key: 'owner-fixture-key' }), 200);
      await expect(send('/integrations/Gemini', 'PUT', { key: 'editor-fixture-key' }, invited), 200);
      await expect(post('/conversations', { id, title: 'Personal key consent test', provider: 'Gemini' }, own), 200);
      await expect(send(manage, 'PUT', { email: 'member@gmail.com', role: 'editor', acknowledged: true }), 200);
      await expect(post(share + '/messages', prompt, invited), 200);
      await expect(post(share + '/generate', { promptId: prompt.id }, invited), 403, 'share_key_consent');
      assert.equal(generations, 0);
      await expect(send(manage, 'PATCH', { allowKey: true }, invited), 404, 'conversation_not_found');
      await expect(send(manage, 'PATCH', { allowKey: true }), 200);
      const result = await post(share + '/generate', { promptId: prompt.id }, invited);
      assert.equal(result.status, 200);
      assert.match(await result.text(), /Shared Gemini reply/u);
      assert.equal(generations, 1);
      const visible = await expect(api(share, invited), 200);
      assert.doesNotMatch(JSON.stringify(visible), /owner-fixture-key|editor-fixture-key/u);
    } finally {
      db.prepare('DELETE FROM conversations WHERE owner = ? AND id = ?').run(other.account, id);
      await send('/integrations/Gemini', 'DELETE', undefined);
      await send('/integrations/Gemini', 'DELETE', undefined, invited);
      personalFetch = undefined;
    }
  });

  await t.test('session expiry, account switching, revocation, suspension and deletion', async () => {
    const device = await login('member@gmail.com');
    const { sessions } = await expect(api('/account/sessions', { session: member }), 200);
    const another = sessions.find(({ current }) => !current);
    await expect(api('/account/sessions/' + another.id, { method: 'DELETE', session: other }), 404, 'session_not_found');
    const memberOthers = sessions.filter(({ current }) => !current);
    await expect(api('/account/sessions/' + memberOthers[0].id, { method: 'DELETE', session: member }), 200);
    await expect(api('/account/sessions', { method: 'DELETE', session: member }), 200);
    await expect(api('', { session: device }), 401);
    const switched = await login('member2@gmail.com', member);
    await expect(api('', { session: member }), 401);
    await expect(api('', { session: switched, headers: { 'X-HI-Account': member.account } }), 401);
    const expired = await login('member@gmail.com');
    db.prepare('UPDATE google_sessions SET expires = 0 WHERE token_hash = ?').run(digest(expired.cookie.split('=')[1]));
    await expect(api('', { session: expired }), 401);
    await expect(post('/admin/accounts', { action: 'suspend', email: 'member2@gmail.com' }, { session: admin }), 200);
    await expect(api('', { session: other }), 401);
    await expect(api('', { session: switched }), 401);
    await expect(open('member2@gmail.com'), 403, 'access_denied');
    await expect(post('/admin/accounts', { action: 'approve', email: 'member2@gmail.com' }, { session: admin }), 200);
    other = await login('member2@gmail.com');
    assert.equal((await expect(api('', { session: other }), 200)).conversations.length, 1);
    const { id: chatId } = db.prepare('SELECT id FROM conversations WHERE owner = ?').get(other.account);
    const { token: shareToken } = await expect(api('/sharing/manage/' + chatId, {
      method: 'PATCH', session: other, body: { mode: 'anyone', acknowledged: true },
    }), 200);
    const publicLink = () => call('/api/public-share', { headers: { 'X-HI-Share': shareToken } });
    await expect(publicLink(), 200);
    await expect(api('/account', { method: 'DELETE', session: other }), 200);
    await expect(api('', { session: other }), 401);
    await expect(publicLink(), 404, 'conversation_not_found');
    assert.equal(db.prepare('SELECT count(*) AS n FROM accounts WHERE id = ?').get(other.account).n, 0);
    await expect(open('member2@gmail.com'), 403, 'access_denied');
    const hosted = await challenge();
    const response = await exchange(hosted, fixtureToken('hosted@project.example', hosted.nonce, { hd: 'project.example' }));
    const hostedCookie = response.headers.getSetCookie()[0].split(';')[0];
    await expect(post('/admin/accounts', { action: 'remove', email: 'hosted@project.example' }, { session: admin }), 200);
    await expect(api('', { headers: { Cookie: hostedCookie } }), 401);
    assert.equal(db.prepare('SELECT 1 FROM google_accounts WHERE email = ?').get('hosted@project.example'), undefined);
    await expect(post('/account/logout', {}, { session: admin }), 200);
    await expect(api('', { session: admin }), 401);
  });

  await t.test('signed Google claims govern authenticator enrollment when available', async (t) => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const signedAt = Math.floor(now / 1000);
    const googleSession = (auth_time, amr, iat = signedAt) => login('member@gmail.com', undefined, { auth_time, amr, iat });
    const password = await googleSession(signedAt - 360, ['pwd']);
    assert.deepEqual((await expect(api('/account/security', { session: password }), 200)).googleAuthentication,
      { authenticatedAt: signedAt - 360, strength: 'password' });
    await expect(post('/account/security/setup', {}, { session: password }), 409, 'google_authentication_stale');

    const strong = await googleSession(signedAt - 360, ['pwd', 'mfa', 'swk']);
    assert.deepEqual((await expect(api('/account/security', { session: strong }), 200)).googleAuthentication,
      { authenticatedAt: signedAt - 360, strength: 'mfa' });
    await expect(post('/account/security/setup', {}, { session: strong }), 200);
    now += 240_000;
    await expect(post('/account/security/enable', { code: '000000' }, { session: strong }), 409, 'google_authentication_stale');

    const current = Math.floor(now / 1000);
    const old = await googleSession(current - 601, ['hwk'], current);
    await expect(post('/account/security/setup', {}, { session: old }), 409, 'google_authentication_stale');
    const unknown = await googleSession(current + 1, ['unknown', 3], current);
    assert.equal((await expect(api('/account/security', { session: unknown }), 200)).googleAuthentication, undefined);
    const partial = await googleSession(current - 60, ['swk'], current - 120);
    assert.deepEqual((await expect(api('/account/security', { session: partial }), 200)).googleAuthentication,
      { authenticatedAt: null, strength: 'software_key' });
    await expect(post('/account/security/setup', {}, { session: partial }), 200);
  });

  await t.test('authenticator 2FA gates private APIs and supports one-time recovery', async (t) => {
    const realTime = Date.now();
    let now = realTime;
    t.mock.method(Date, 'now', () => now);
    const stale = await login('member@gmail.com');
    assert.deepEqual(await expect(api('/account/security', { session: stale }), 200), { enabled: false, recoveryCodesRemaining: 0,
      crossAccountProtection: { health: 'not_connected', account: 'eligible' } });
    db.prepare('UPDATE google_sessions SET created_at = ? WHERE token_hash = ?')
      .run(Math.floor(now / 1000) - 660, digest(stale.cookie.split('=')[1]));
    await expect(post('/account/security/setup', {}, { session: stale }), 409, 'recent_google_sign_in_required');
    const current = await login('member@gmail.com');
    const setup = await expect(post('/account/security/setup', {}, { session: current }), 200);
    assert.equal(new URL(setup.uri).searchParams.get('secret'), setup.secret);
    assert.match(setup.secret, /^[A-Z2-7]{32}$/u);
    assert.equal(new Set(setup.recoveryCodes).size, 8);
    assert.ok(setup.recoveryCodes.every((code) => /^[a-f0-9]{8}(?:-[a-f0-9]{8}){3}$/u.test(code)));
    const encrypted = db.prepare('SELECT encrypted_secret, recovery_hashes FROM account_two_factor WHERE owner = ?').get(current.account);
    assert.ok(!JSON.stringify(encrypted).includes(setup.secret));
    assert.ok(!encrypted.recovery_hashes.includes(setup.recoveryCodes[0].replaceAll('-', '')));

    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const bits = [...setup.secret].map((letter) => alphabet.indexOf(letter).toString(2).padStart(5, '0')).join('');
    const decoded = Buffer.from(bits.match(/.{8}/gu).map((byte) => Number.parseInt(byte, 2)));
    assert.equal(totpAtStep(Buffer.from('12345678901234567890'), 1), '287082');
    const code = () => totpAtStep(decoded, Math.floor(now / 30_000));
    await expect(post('/account/security/enable', { code: code() }, { session: stale }), 409, 'two_factor_setup_expired');
    assert.deepEqual(await expect(post('/account/security/enable', { code: code() }, { session: current }), 200),
      { enabled: true, recoveryCodesRemaining: 8,
      crossAccountProtection: { health: 'not_connected', account: 'eligible' } });
    await expect(api('', { session: stale }), 401);
    await expect(api('', { session: current }), 200);

    async function pendingSignIn() {
      const response = await open('member@gmail.com', undefined, { auth_time: Math.floor(now / 1000), amr: ['mfa', 'hwk'] });
      assert.deepEqual(await expect(response.clone(), 200), { twoFactorRequired: true });
      const [pending, nonce, cleared] = response.headers.getSetCookie();
      assert.match(pending, /__Host-hi-google-mfa=[a-f0-9]+; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=300/u);
      assert.match(nonce, /__Host-hi-google-nonce=;.+Max-Age=0/u);
      assert.match(cleared, /__Host-hi-google=;.+Max-Age=0/u);
      return pending.split(';')[0];
    }
    const googleAuthentication = { authenticatedAt: Math.floor(now / 1000), strength: 'mfa' };
    const attempt = await pendingSignIn();
    const headers = { Cookie: attempt };
    assert.equal((await call('/workspace', { headers })).headers.get('Location'), '/two-factor');
    const page = await call('/two-factor', { headers });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Authenticator code/u);
    await expect(api('', { headers }), 401, 'sign_in_required');
    await expect(post('/conversations/' + randomUUID() + '/generate', { promptId: randomUUID() }, { headers }), 401, 'sign_in_required');
    await expect(api('', { headers: { Cookie: attempt.replace('-mfa=', '=') } }), 401, 'sign_in_required');
    await expect(post('/auth/two-factor', { code: code() }, { headers: { ...headers, Origin: 'https://other.invalid' } }), 403, 'invalid_origin');
    await expect(post('/auth/two-factor', { code: code() }, { headers }), 400, 'invalid_authenticator_code');

    now += 60_000;
    const verified = await post('/auth/two-factor', { code: code() }, { headers });
    assert.deepEqual(await expect(verified.clone(), 200), { signedIn: true });
    const [cookie, cleared] = verified.headers.getSetCookie();
    assert.match(cookie, /__Host-hi-google=[a-f0-9]+; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=604800/u);
    assert.match(cleared, /__Host-hi-google-mfa=;.+Max-Age=0/u);
    assert.notEqual(cookie.split(';')[0].split('=')[1], attempt.split('=')[1]);
    const verifiedSession = { cookie: cookie.split(';')[0], account: current.account };
    await expect(api('', { session: verifiedSession }), 200);
    await expect(post('/auth/two-factor', { code: code() }, { headers }), 401, 'sign_in_required');

    const nextHeaders = { Cookie: await pendingSignIn() };
    await expect(post('/auth/two-factor', { code: code() }, { headers: nextHeaders }), 400, 'invalid_authenticator_code');
    await expect(post('/auth/two-factor', { code: setup.recoveryCodes[0] }, { headers: nextHeaders }), 200);
    assert.deepEqual(await expect(api('/account/security', { session: verifiedSession }), 200),
      { enabled: true, recoveryCodesRemaining: 7, googleAuthentication,
        crossAccountProtection: { health: 'not_connected', account: 'eligible' } });
    const throttled = { Cookie: await pendingSignIn() };
    await expect(post('/auth/two-factor', { code: setup.recoveryCodes[0] }, { headers: throttled }), 400, 'invalid_authenticator_code');
    await expect(post('/auth/two-factor', { code: 'invalid' }, { headers: throttled }), 400, 'invalid_authenticator_code');
    await expect(post('/auth/two-factor', { code: code() }, { headers: throttled }), 429, 'rate_limited');

    const backup = join(directory, 'two-factor.sqlite');
    const copied = spawnSync(process.execPath, ['backend/backup.mjs', 'backup', file, backup], { encoding: 'utf8' });
    assert.equal(copied.status, 0, copied.stderr);
    const snapshot = openWorkspace(backup);
    try {
      assert.equal(snapshot.prepare('SELECT enabled FROM account_two_factor WHERE owner = ?').get(current.account).enabled, 1);
      assert.equal(snapshot.prepare('SELECT count(*) AS n FROM google_sessions').get().n, 0);
    } finally { snapshot.close(); }

    now += 301_000;
    await expect(post('/auth/two-factor', { code: code() }, { headers: throttled }), 401, 'sign_in_required');
    assert.deepEqual(await expect(post('/account/security/disable', { code: code() }, { session: verifiedSession }), 200),
      { enabled: false, recoveryCodesRemaining: 0, googleAuthentication,
        crossAccountProtection: { health: 'not_connected', account: 'eligible' } });
    assert.equal(db.prepare('SELECT 1 FROM account_two_factor WHERE owner = ?').get(current.account), undefined);
    now = realTime;
    await login('member@gmail.com');
  });

  await t.test('backups preserve chats and approvals and discard transient Google authentication', async () => {
    await login('member@gmail.com');
    const pending = approveAccount(db, 'pending@gmail.com');
    db.prepare('UPDATE google_allowlist SET code_hash = ?, code_expires = ? WHERE email = ?')
      .run(digest(key()), Math.floor(Date.now() / 1000) + 3600, pending.email);
    const backup = join(directory, 'snapshot.sqlite');
    const result = spawnSync(process.execPath, ['backend/backup.mjs', 'backup', file, backup], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const saved = openWorkspace(backup);
    try {
      assert.equal(saved.prepare('SELECT count(*) AS n FROM google_sessions').get().n, 0);
      assert.equal(saved.prepare('SELECT count(*) AS n FROM google_challenges').get().n, 0);
      assert.equal(saved.prepare('SELECT count(*) AS n FROM google_allowlist WHERE code_hash IS NOT NULL').get().n, 0);
      assert.equal(saved.prepare('SELECT count(*) AS n FROM conversations').get().n, 1);
    } finally { saved.close(); }
  });
});
