import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createServer as createVite } from 'vite';
import { approveAccount, googleVerifier, issueChallenge, signIn } from '../backend/google-auth.mjs';
import { applySecurityEvent, pruneSecurityEvents, securityEventVerifier } from '../backend/risc.mjs';
import { createWorkspaceServer } from '../backend/server.mjs';
import { createConversation, getConversation, openWorkspace } from '../backend/storage.mjs';
import { explain, main } from '../scripts/google-risc.mjs';
import { RISC_BODY_LIMIT, RISC_EVENTS } from '../src/risc-contract.ts';
import { clientId, eventClaims, eventKeys, eventSigner, eventUri, fixtureToken, stubCertificates } from './google-fixture.mjs';

const origin = 'https://intelligence.habibiland.org';
const now = () => Math.floor(Date.now() / 1000);
const signer = eventSigner();
const key = () => randomBytes(32).toString('hex');

test('security event tokens are trusted only after every check passes', async (t) => {
  t.mock.method(console, 'warn', () => {});
  let keys = [signer.jwk];
  let requests = 0;
  let online = true;
  const load = eventKeys(() => keys);
  const verify = securityEventVerifier(clientId, async (url) => {
    requests += 1;
    if (!online) throw new Error('offline');
    return load(url);
  });
  const claims = (changes) => eventClaims('sessions-revoked', 'member@gmail.com', changes);
  const rejects = (token, code, status = 400, check = verify) => assert.rejects(check(token), (error) => {
    assert.equal(error.message, code);
    assert.equal(error.status, status);
    return true;
  });

  const valid = signer.signToken(claims({ jti: 'one' }));
  assert.equal((await verify(valid)).id, 'one');
  assert.equal(requests, 2, 'reads discovery, then the keys');
  await verify(signer.signToken(claims({ aud: ['another-client', clientId], iss: 'https://accounts.google.com' })));
  assert.equal(requests, 2, 'keys are cached');
  await verify(signer.signToken(claims({ iat: now() - 86_400, exp: now() - 80_000 })));

  const [header, payload, signature] = valid.split('.');
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  await rejects([header, encode(claims({ jti: 'forged' })), signature].join('.'), 'authentication_failed');
  await rejects(eventSigner().signToken(claims()), 'authentication_failed');
  await rejects(signer.signToken(claims(), { alg: 'none' }), 'invalid_key');
  await rejects(signer.signToken(claims(), { alg: 'HS256' }), 'invalid_key');
  await rejects(signer.signToken(claims(), { crit: ['exp'] }), 'invalid_key');
  await rejects([encode({ alg: 'none' }), payload, ''].join('.'), 'invalid_request');
  await rejects(signer.signToken(claims({ iss: 'https://accounts.google.com.example.org' })), 'invalid_issuer');
  await rejects(signer.signToken(claims({ aud: 'another-client' })), 'invalid_audience');
  await rejects(signer.signToken(claims({ aud: undefined })), 'invalid_audience');
  for (const changes of [{ jti: undefined }, { jti: '' }, { iat: '1' }, { iat: now() + 3600 }, { events: {} }, { events: [] }, { events: undefined },
    { events: { [eventUri('sessions-revoked')]: 'text' } }]) await rejects(signer.signToken(claims(changes)), 'invalid_request');
  for (const token of ['', 'a.b', 'a.b.c.d', '{}', undefined, 'x'.repeat(RISC_BODY_LIMIT + 1), 'e30.e30.e30!']) await rejects(token, 'invalid_request');

  await t.test('key rotation, unknown keys and key outages', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const rotated = eventSigner('rotated');
    keys = [signer.jwk, rotated.jwk];
    t.mock.timers.tick(61_000);
    await verify(rotated.signToken(claims()));
    const before = requests;
    for (let index = 0; index < 20; index += 1) await rejects(eventSigner('made-up').signToken(claims()), 'invalid_key');
    assert.equal(requests, before, 'made-up key IDs can’t cause a flood of requests to Google');

    keys = [rotated.jwk];
    t.mock.timers.tick(3_700_000);
    await rejects(signer.signToken(claims()), 'invalid_key');

    online = false;
    t.mock.timers.tick(3_700_000);
    await verify(rotated.signToken(claims()));
    await rejects(eventSigner('new').signToken(claims()), 'signing_keys_unavailable', 503);
    t.mock.timers.tick(48 * 3_600_000);
    await rejects(rotated.signToken(claims()), 'signing_keys_unavailable', 503);
    online = true;
    t.mock.timers.tick(61_000);
    await verify(rotated.signToken(claims()));
  });

  const elsewhere = securityEventVerifier(clientId, async (url) => url.includes('risc-configuration')
    ? { maxAge: 60, body: { issuer: 'https://accounts.google.com', jwks_uri: 'https://keys.example.org/certs' } } : load(url));
  await rejects(valid, 'signing_keys_unavailable', 503, elsewhere);
});

test('Cross-Account Protection across the Worker and Pi', async (t) => {
  stubCertificates(t);
  const directory = await mkdtemp(join(tmpdir(), 'hi-risc-'));
  const db = openWorkspace(join(directory, 'workspace.sqlite'));
  const transportKey = key();
  const logs = [];
  for (const level of ['log', 'warn', 'error']) t.mock.method(console, level, (...values) => { logs.push(values.join(' ')); });
  const server = createWorkspaceServer({ db, key: transportKey, usageKey: key(), clientId,
    verifySecurityEvent: securityEventVerifier(clientId, eventKeys(() => [signer.jwk])) });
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
    HI_ACCESS_CLIENT_ID: 'fixture-client', HI_ACCESS_CLIENT_SECRET: 'fixture-secret', PASSCODE: '246810', SESSION_SECRET: key(),
    HI_LOGIN_RATE: { limit: async () => ({ success: true }) }, HI_RISC_RATE: { limit: async () => ({ success: true }) },
    ASSETS: { fetch: async () => new Response('<title>Private workspace</title>', { headers: { 'Content-Type': 'text/html' } }) },
  };
  const realFetch = globalThis.fetch;
  let outage;
  let forwarded = 0;
  t.mock.method(globalThis, 'fetch', (input, init) => {
    const url = new URL(input);
    assert.equal(url.origin, env.HI_BACKEND_URL);
    assert.equal(init.headers.get('CF-Access-Client-Id'), 'fixture-client');
    assert.equal(init.headers.get('CF-Access-Client-Secret'), 'fixture-secret');
    forwarded += 1;
    return outage ? outage() : realFetch('http://127.0.0.1:' + server.address().port + url.pathname, init);
  });

  const deliver = (body, { method = 'POST', headers = {}, overrides } = {}) => worker.fetch(new Request(origin + '/api/security/risc', {
    method, headers: { 'Content-Type': 'application/secevent+jwt', 'CF-Connecting-IP': '2001:db8::' + randomBytes(2).toString('hex'), ...headers },
    ...(body !== undefined && { body }),
  }), { ...env, ...overrides });
  const send = async (claims) => {
    const response = await deliver(signer.signToken(claims));
    assert.equal(response.status, 202);
    assert.equal(response.headers.getSetCookie().length, 0);
    return claims;
  };
  const event = (name, email, options) => send(eventClaims(name, email, options));
  const outcomes = () => db.prepare('SELECT type, outcome FROM risc_events ORDER BY rowid').all().map((row) => ({ ...row }));

  /** Signs in as Google would, optionally in the past. */
  async function login(email, { ago = 0, claims } = {}) {
    const { nonce } = issueChallenge(db);
    const { token } = await signIn(db, { clientId, verify: googleVerifier(clientId) }, { credential: fixtureToken(email, nonce, claims) }, nonce);
    if (ago) {
      db.prepare('UPDATE google_sessions SET created_at = created_at - ? WHERE rowid = (SELECT max(rowid) FROM google_sessions)').run(ago);
    }
    return { cookie: '__Host-hi-google=' + token };
  }
  async function api(path, session, method = 'GET', body) {
    const headers = { Origin: origin, 'X-HI-CSRF': '1', 'CF-Connecting-IP': '2001:db8::1', Cookie: session.cookie,
      ...(session.account && { 'X-HI-Account': session.account }), ...(body && { 'Content-Type': 'application/json' }) };
    const response = await worker.fetch(new Request(origin + '/api/workspace' + path, { method, headers, body: body && JSON.stringify(body) }), env);
    const content = await response.json();
    return { status: response.status, content };
  }
  async function open(email, options) {
    const session = await login(email, options);
    const { status, content } = await api('', session);
    assert.equal(status, 200);
    return { ...session, account: content.profile.id };
  }
  const alive = async (session) => (await api('', session)).status === 200;
  const member = 'member@gmail.com', other = 'other@gmail.com', admin = 'admin@gmail.com';
  approveAccount(db, member);
  approveAccount(db, other);
  approveAccount(db, 'office@example.org');
  approveAccount(db, admin, { admin: true });

  await t.test('protection stays off until Google’s test event really arrives', async () => {
    const session = await open(member);
    const status = async (who) => (await api('/account/security', who)).content.crossAccountProtection;
    assert.deepEqual(await status(session), { health: 'not_connected', account: 'eligible' });
    await event('sessions-revoked', 'stranger@gmail.com');
    assert.equal((await status(session)).health, 'not_connected', 'only a test event proves the connection');
    const test = await event('verification');
    assert.deepEqual(await status(session), { health: 'active', account: 'eligible' });
    const workspace = await open('office@example.org', { claims: { hd: 'example.org' } });
    assert.equal((await status(workspace)).account, 'workspace');

    db.prepare('UPDATE risc_health SET last_test = last_test - 8640000, last_event = last_event - 8640000').run();
    await send(test);
    assert.equal((await status(session)).health, 'unconfirmed', 'replaying an old test event proves nothing');
    await event('verification');
    assert.equal((await status(session)).health, 'active');
    db.prepare("UPDATE risc_health SET client_id = 'another-client'").run();
    assert.equal((await status(session)).health, 'not_connected');
    await event('verification');
  });

  await t.test('the receiver needs no sign-in and turns away everything that isn’t a valid token', async () => {
    for (const method of ['GET', 'PUT', 'DELETE', 'OPTIONS']) assert.equal((await deliver(undefined, { method })).status, 405);
    const before = forwarded;
    for (const body of ['', 'not a token', '{"events":{}}', 'a.b.c'.repeat(8000)]) assert.equal((await deliver(body)).status, 400);
    assert.equal(forwarded, before, 'junk never reaches the Pi');
    for (const [claims, code] of [
      [eventClaims('sessions-revoked', member, { aud: 'someone-else' }), 'invalid_audience'],
      [eventClaims('sessions-revoked', member, { iss: 'https://example.org' }), 'invalid_issuer'],
    ]) {
      const response = await deliver(signer.signToken(claims));
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, code);
    }
    const forged = await deliver(eventSigner().signToken(eventClaims('sessions-revoked', member)));
    assert.equal(forged.status, 400);
    assert.equal(await alive(await open(member)), true);
    assert.equal((await deliver('a.b.c', { overrides: { HI_RISC_RATE: { limit: async () => ({ success: false }) } } })).status, 429);
    assert.equal((await deliver('a.b.c', { overrides: { HI_RISC_RATE: undefined } })).status, 503, 'never runs without abuse protection');
    const direct = await realFetch('http://127.0.0.1:' + server.address().port + '/security/risc', { method: 'POST', body: signer.signToken(eventClaims('verification')) });
    assert.notEqual(direct.status, 202, 'the Pi still needs the Worker’s credentials');
  });

  await t.test('sessions-revoked signs out every device, keeps all data and leaves everyone else alone', async () => {
    const phone = await open(member, { ago: 60 }), laptop = await open(member, { ago: 30 }), bystander = await open(other, { ago: 60 });
    const id = randomUUID();
    createConversation(db, phone.account, { id, title: 'Keep me', provider: 'Gemma' });
    const guestPage = await worker.fetch(new Request(origin + '/guest/login', { method: 'POST', headers: { Origin: origin, 'CF-Connecting-IP': '2001:db8::7' },
      body: new URLSearchParams({ passcode: '246810' }) }), env);
    const guest = guestPage.headers.getSetCookie()[0]?.split(';')[0];
    const guestStatus = async () => (await worker.fetch(new Request(origin + '/guest', { headers: { Cookie: guest ?? '' } }), env)).status;
    const guestBefore = await guestStatus();

    const claims = await event('sessions-revoked', member, { iat: now() - 5 });
    for (const session of [phone, laptop]) {
      const { status, content } = await api('', session);
      assert.equal(status, 401);
      assert.equal(content.reason, 'google_security');
    }
    assert.equal(await alive(bystander), true);
    assert.equal(guestBefore, 200, 'the guest is signed in');
    assert.equal(await guestStatus(), guestBefore, 'Guest Workspace is unaffected');
    assert.equal(getConversation(db, phone.account, id).title, 'Keep me');
    const page = await worker.fetch(new Request(origin + '/workspace', { headers: { Cookie: phone.cookie } }), env);
    assert.equal(page.status, 303);
    const location = new URL(page.headers.get('Location'), origin);
    assert.equal(location.pathname + '?notice=' + location.searchParams.get('notice'), '/login?notice=google_security');
    assert.match(await (await worker.fetch(new Request(location), env)).text(), /class="security-notice"/u);
    assert.doesNotMatch(await (await worker.fetch(new Request(origin + '/login'), env)).text(), /class="security-notice"/u);

    await assert.rejects(login(member, { claims: { iat: now() - 60 } }), { message: 'google_sign_in_outdated' });
    const again = await open(member);
    assert.equal(again.account, phone.account);
    await send(claims);
    await send({ ...claims, jti: randomUUID() });
    assert.equal(await alive(again), true, 'a duplicate or delayed event can’t end a later sign-in');
    assert.equal(db.prepare('SELECT count(*) AS total FROM risc_events WHERE issued = ? AND type = ?').get(claims.iat, 'sessions-revoked').total, 2);
  });

  await t.test('removing the app’s access ends sessions, including unfinished two-factor sign-ins', async () => {
    db.prepare('DELETE FROM google_sessions').run();
    const first = await open(member, { ago: 60 });
    await login(member, { ago: 60 });
    db.prepare('UPDATE google_sessions SET mfa_pending = 1 WHERE rowid = (SELECT max(rowid) FROM google_sessions)').run();
    await event('tokens-revoked', member, { iat: now() - 5 });
    assert.equal(await alive(first), false);
    assert.equal(db.prepare('SELECT count(*) AS total FROM google_sessions WHERE owner = ?').get(first.account).total, 0);
  });

  await t.test('a hijacked account is signed out and paused until Google or an administrator restores it', async () => {
    const administrator = await open(admin);
    const session = await open(member, { ago: 120 });
    await event('account-disabled', member, { iat: now() - 60, details: { reason: 'hijacking' } });
    assert.equal(await alive(session), false);
    await assert.rejects(login(member), { message: 'google_account_restricted' });
    const listed = (await api('/admin/accounts', administrator)).content;
    assert.equal(Object.values(listed).flat().find(({ email }) => email === member).googleAlert, 'restricted');

    await event('account-enabled', member, { iat: now() - 90 });
    await assert.rejects(login(member), { message: 'google_account_restricted' }, 'an older event that arrives late changes nothing');
    await event('account-enabled', member, { iat: now() - 30 });
    assert.equal(await alive(await open(member)), true);
    await event('account-disabled', member, { iat: now() - 45 });
    assert.equal(await alive(await open(member)), true);
    assert.equal(outcomes().at(-1).outcome, 'superseded');

    const active = await open(member);
    await event('account-disabled', member, { iat: now() - 10 });
    assert.equal(await alive(active), true, 'without a reason, Google suggests pausing sign-in only');
    await assert.rejects(login(member), { message: 'google_account_restricted' });
    assert.equal((await api('/admin/accounts', active, 'POST', { action: 'clear-google-alert', email: member })).status, 403);
    assert.equal((await api('/admin/accounts', administrator, 'POST', { action: 'clear-google-alert', email: member })).status, 200);
    assert.equal(await alive(await open(member)), true);
  });

  await t.test('softer events advise, flag or record without ending sessions', async () => {
    const administrator = await open(admin);
    const session = await open(other, { ago: 60 });
    await event('credential-change-required', other);
    assert.ok((await api('/account/security', session)).content.crossAccountProtection.passwordAdviceAt);
    await event('account-disabled', other, { details: { reason: 'bulk-account' } });
    const listed = Object.values((await api('/admin/accounts', administrator)).content).flat();
    assert.equal(listed.find(({ email }) => email === other).googleAlert, 'review');
    await send({ ...eventClaims('verification'), events: { [eventUri('token-revoked')]: { subject: { subject_type: 'oauth_token', token: 'secret-refresh-value' } } } });
    await send({ ...eventClaims('verification'), events: { 'https://schemas.example.org/new-event': {} } });
    assert.deepEqual(outcomes().slice(-2), [{ type: 'token-revoked', outcome: 'no_stored_token' }, { type: 'unsupported', outcome: 'ignored' }]);
    assert.equal(await alive(session), true);
    assert.equal(await alive(await open(other)), true);
  });

  await t.test('accounts are matched by Google’s ID, never by email', async () => {
    const session = await open(other, { ago: 60 });
    const subject = { subject_type: 'iss-sub', iss: 'https://accounts.google.com/', email: other, sub: 'unknown-person' };
    await event('sessions-revoked', other, { details: { subject } });
    await event('sessions-revoked', other, { details: { subject: { subject_type: 'email', email: other } } });
    await event('sessions-revoked', other, { details: { subject: { ...subject, sub: 'fixture:' + other, iss: 'https://example.org' } } });
    assert.deepEqual(outcomes().slice(-3).map(({ outcome }) => outcome), Array(3).fill('unknown_account'));
    assert.equal(await alive(session), true);
  });

  await t.test('an outage is reported as one, and the event works when Google sends it again', async () => {
    const session = await open(other, { ago: 60 });
    const token = signer.signToken(eventClaims('sessions-revoked', other, { iat: now() - 5 }));
    for (const failure of [
      () => Promise.reject(new TypeError('fetch failed')),
      async () => new Response('<h1>Cloudflare Tunnel error</h1>', { status: 530, headers: { 'Content-Type': 'text/html' } }),
      async () => new Response('<h1>Sign in</h1>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
      async () => new Response(null, { status: 302, headers: { Location: 'https://access.example.org' } }),
      async () => Response.json({ error: 'storage_unavailable' }, { status: 503 }),
    ]) {
      outage = failure;
      const response = await deliver(token);
      assert.equal(response.status, 503);
      assert.equal(response.headers.get('Retry-After'), '60');
    }
    outage = undefined;
    assert.equal(await alive(session), true);
    assert.equal((await deliver(token)).status, 202);
    assert.equal(await alive(session), false);
    assert.equal((await deliver(token)).status, 202, 'a repeat is accepted, so Google stops sending it');
  });

  await t.test('the administrator sees totals only, and nothing sensitive is logged or stored', async () => {
    const administrator = await open(admin);
    const { protection } = (await api('/admin/overview', administrator)).content;
    assert.equal(protection.health, 'active');
    assert.ok(protection.rejected >= 3);
    assert.ok(protection.events.some(({ type, outcome }) => type === 'sessions-revoked' && outcome === 'sessions_ended'));
    assert.doesNotMatch(JSON.stringify(protection), /@|fixture:/u);
    assert.equal((await api('/admin/overview', await open(other))).status, 403);
    const written = logs.join('\n') + JSON.stringify(db.prepare('SELECT * FROM risc_events').all());
    assert.match(written, /security_event_received/u);
    assert.doesNotMatch(written, /eyJ|secret-refresh-value|@gmail\.com|fixture:/u);
    const { status, content } = await api('/account/export', await open(other));
    assert.equal(status, 200);
    assert.ok(content.googleSecurityEvents.length);
  });

  await t.test('old events do nothing, and records are removed after 90 days', async () => {
    const session = await open(other, { ago: 40 * 86_400 });
    await event('sessions-revoked', other, { iat: now() - 31 * 86_400 });
    assert.equal(outcomes().at(-1).outcome, 'too_old');
    assert.equal(await alive(session), true);
    pruneSecurityEvents(db, now() + 91 * 86_400);
    assert.equal(outcomes().length, 0);
  });

  await t.test('an event is applied completely or not at all', () => {
    const { jti: id, iat: issued } = eventClaims('verification');
    const events = { [eventUri('sessions-revoked')]: { subject: { subject_type: 'iss-sub', iss: 'https://accounts.google.com', sub: 'fixture:' + member } } };
    db.exec("CREATE TEMP TRIGGER fail BEFORE INSERT ON main.risc_events BEGIN SELECT RAISE(ABORT, 'disk'); END");
    const count = () => db.prepare('SELECT count(*) AS total FROM google_sessions').get().total;
    const before = count();
    assert.throws(() => applySecurityEvent(db, clientId, { id, issued, events }));
    assert.equal(count(), before);
    db.exec('DROP TRIGGER fail');
    assert.equal(applySecurityEvent(db, clientId, { id, issued, events }).duplicate, false);
    assert.ok(count() < before);
  });
});

test('schemas 21 and 20 can be rolled back and applied again without touching accounts or chats', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'hi-risc-migration-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'workspace.sqlite');
  let db = openWorkspace(file);
  const owner = randomUUID(), id = randomUUID();
  db.prepare('INSERT INTO accounts (id) VALUES (?)').run(owner);
  createConversation(db, owner, { id, title: 'Before', provider: 'Gemma' });
  db.close();
  const raw = new DatabaseSync(file);
  raw.exec(readFileSync(new URL('../backend/rollback-v22.sql', import.meta.url), 'utf8'));
  raw.exec(readFileSync(new URL('../backend/rollback-v21.sql', import.meta.url), 'utf8'));
  assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 20);
  assert.equal(raw.prepare("SELECT count(*) AS total FROM sqlite_master WHERE name LIKE '%calendar%'").get().total, 0);
  raw.exec(readFileSync(new URL('../backend/rollback-v20.sql', import.meta.url), 'utf8'));
  assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 19);
  assert.equal(raw.prepare("SELECT count(*) AS total FROM sqlite_master WHERE name LIKE '%risc%' OR name LIKE 'ended_%' OR name = 'google_protection'").get().total, 0);
  raw.close();
  db = openWorkspace(file);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 22);
  assert.equal(getConversation(db, owner, id).title, 'Before');
  db.close();
});

test('the Google Cloud setup script checks first, asks, and changes only what it says', async () => {
  const project = 'habibi-fixture';
  let enabled = 'risc.googleapis.com', number = '12345', receiver = 400;
  let commands, calls, output;
  const stream = {};
  const options = (answer = true) => {
    commands = []; calls = []; output = [];
    return {
      log: (line) => output.push(line), confirm: async () => answer, wait: async () => {},
      gcloud(args) {
        commands.push(args.join(' '));
        if (args[0] === 'config') return 'owner@example.org';
        if (args[1] === 'describe') return number;
        if (args[0] === 'services') return enabled;
        if (args[1] === 'print-access-token') return 'fixture-access-token';
        return '';
      },
      async request(url, init = {}) {
        if (url === origin + '/login') return new Response(`<div data-client-id="${clientId}">`);
        if (url === origin + '/api/security/risc') return new Response('{}', { status: receiver });
        const body = init.body && JSON.parse(init.body);
        calls.push([url.replace('https://risc.googleapis.com/v1beta/', ''), body]);
        if (url.endsWith('stream:update')) Object.assign(stream, body);
        if (url.endsWith('status:update')) stream.status = body.status;
        return Response.json(url.endsWith('/stream') ? stream : url.endsWith('/status') ? { status: stream.status } : {});
      },
    };
  };
  const setup = ['setup', '--project', project];
  await main(setup, options());
  assert.deepEqual(calls.map(([path]) => path), ['stream:update', 'stream/status:update', 'stream', 'stream/status', 'stream:verify']);
  assert.deepEqual(calls[0][1].events_requested, Object.keys(RISC_EVENTS));
  assert.equal(calls[0][1].delivery.url, origin + '/api/security/risc');
  assert.doesNotMatch(commands.join('\n'), /keys create|services enable|billing/u);
  assert.doesNotMatch(output.join('\n'), /fixture-access-token/u);

  await main(setup, options(false));
  assert.equal(calls.length, 0);
  assert.doesNotMatch(commands.join('\n'), /create|add-iam/u);
  for (const [change, message] of [
    [() => { receiver = 303; }, /isn't live yet/u], [() => { enabled = ''; }, /enable the RISC API yourself/u], [() => { number = '999'; }, /isn't the project/u],
  ]) {
    change();
    await assert.rejects(main(setup, options()), message);
    assert.equal(calls.length, 0);
  }
  await main(['pause', '--project', project], options());
  assert.deepEqual(calls, [['stream/status:update', { status: 'disabled' }]]);
  await assert.rejects(main(['status', '--project', project], options()), /doesn’t match/u);
  await assert.rejects(main(['status'], options()), /Usage/u);
  await assert.rejects(main(['delete', '--project', project], options()), /Usage/u);
  assert.match(explain(403, { error: { message: 'Denied' } }), /authorised domain/u);
  assert.throws(() => execFileSync(process.execPath, ['scripts/google-risc.mjs'], { stdio: 'pipe' }), /Usage/u);
});
