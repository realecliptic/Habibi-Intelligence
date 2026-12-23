import assert from 'node:assert/strict';
import { createECDH, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { generateRequestDetails, generateVAPIDKeys } from 'web-push';
import { notificationRoute, queueNotification, startPushDelivery, configuredNotifications } from '../backend/notifications.mjs';
import { openWorkspace, createConversation } from '../backend/storage.mjs';
import { notificationTarget } from '../src/notification-contract.ts';

function account(db, role) {
  const owner = randomUUID();
  const sessionId = randomUUID();
  const email = owner + '@example.org';
  const now = Math.floor(Date.now() / 1000);
  db.prepare('INSERT INTO accounts(id) VALUES (?)').run(owner);
  db.prepare("INSERT INTO google_allowlist(email,role,status) VALUES (?,?,'approved')").run(email, role);
  db.prepare('INSERT INTO google_accounts VALUES (?,?,?,?,?,?,?)').run(owner, owner, email, role, null, now, now);
  db.prepare('INSERT INTO google_sessions(id,token_hash,owner,created_at,last_seen,expires) VALUES (?,?,?,?,?,?)')
    .run(sessionId, sessionId, owner, now, now, now + 600);
  return { owner, sessionId, role };
}

function subscription() {
  const curve = createECDH('prime256v1');
  curve.generateKeys();
  return { id: randomUUID(), endpoint: 'https://fcm.googleapis.com/fcm/send/' + randomUUID(),
    keys: { p256dh: curve.getPublicKey('base64url'), auth: Buffer.alloc(16, 2).toString('base64url') } };
}

test('schema 17 upgrades without changing existing accounts, sessions or search usage', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'hi-push-migration-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filename = join(directory, 'workspace.sqlite');
  const previous = openWorkspace(filename);
  const user = account(previous, 'member');
  previous.exec(`DROP TABLE place_replies; DROP TABLE place_usage; DROP TABLE calendar_replies; DROP TABLE calendar_proposals; DROP TABLE calendar_oauth; DROP TABLE calendar_connections; DROP TABLE ended_sessions; DROP TABLE risc_health; DROP TABLE risc_events; DROP TABLE google_protection; ALTER TABLE generated_images DROP COLUMN model; DROP TABLE push_deliveries; DROP TABLE push_devices; DROP TABLE notification_preferences; DROP TABLE service_announcements;
    INSERT INTO web_search_limits VALUES ('workspace:month', '2026-12', 3); PRAGMA user_version = 17;`);
  previous.close();
  const db = openWorkspace(filename);
  try {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 22);
    assert.equal(db.prepare('PRAGMA foreign_key_check').get(), undefined);
    assert.equal(db.prepare('SELECT owner FROM google_sessions WHERE id = ?').get(user.sessionId).owner, user.owner);
    assert.equal(db.prepare('SELECT requests FROM web_search_limits').get().requests, 3);
    assert.equal((await notificationRoute(db, undefined, user, 'GET', '/notifications')).preferences.preview, false);
  } finally { db.close(); }
});

test('push registration is account scoped, safe, revocable, and uses encrypted VAPID payloads', async (t) => {
  const db = openWorkspace(':memory:');
  t.after(() => db.close());
  const user = account(db, 'member');
  const other = account(db, 'member');
  const admin = account(db, 'admin');
  const sample = subscription();
  const keys = generateVAPIDKeys();
  const subject = 'mailto:privacy@example.org';
  assert.equal(configuredNotifications({ HI_VAPID_PUBLIC_KEY: keys.publicKey, HI_VAPID_PRIVATE_KEY: keys.privateKey,
    HI_VAPID_SUBJECT: subject }).publicKey, keys.publicKey);
  assert.throws(() => configuredNotifications({ HI_VAPID_PUBLIC_KEY: 'invalid', HI_VAPID_SUBJECT: subject }), /key pair/);
  const sent = [];
  let expired = false;
  const push = { publicKey: keys.publicKey, async send(recipient, message) {
    if (expired) throw { statusCode: 410 };
    const details = generateRequestDetails(recipient, JSON.stringify(message), { vapidDetails: { ...keys, subject } });
    assert.equal(details.headers['Content-Encoding'], 'aes128gcm');
    assert.match(details.headers.Authorization, /^vapid /iu);
    assert.ok(!details.body.includes(Buffer.from(message.body)));
    sent.push(message);
  } };
  const route = (identity, method, endpoint, body) => notificationRoute(db, push, identity, method, '/notifications' + endpoint, body);
  await assert.rejects(route(user, 'PUT', '/device', { ...sample, endpoint: 'https://fcm.googleapis.com@127.0.0.1/path' }), { message: 'invalid_push_subscription' });
  assert.equal((await route(user, 'PUT', '/device', sample)).devices[0].id, sample.id);
  assert.deepEqual((await route(other, 'GET', '')).devices, []);
  await assert.rejects(route(other, 'PUT', '/device', sample), { message: 'push_subscription_conflict' });
  await assert.rejects(route(other, 'POST', '/test', { id: sample.id }), { message: 'push_device_missing' });
  await assert.rejects(route(user, 'POST', '/announcements', { kind: 'service', message: 'Notice' }), { message: 'admin_required' });
  assert.equal((await route(admin, 'POST', '/announcements', { kind: 'service', message: 'Scheduled maintenance' }))[0].message, 'Scheduled maintenance');
  assert.deepEqual(await route(user, 'POST', '/test', { id: sample.id }), { sent: true });
  assert.equal(sent[0].title, 'Test notification');
  expired = true;
  await assert.rejects(route(user, 'POST', '/test', { id: sample.id }), { message: 'push_delivery_failed' });
  assert.deepEqual((await route(user, 'GET', '')).devices, []);
  await route(user, 'PUT', '/device', sample);
  db.prepare('DELETE FROM google_sessions WHERE id = ?').run(user.sessionId);
  assert.deepEqual((await route(user, 'GET', '')).devices, []);
  assert.equal(db.prepare('SELECT count(*) AS total FROM push_deliveries').get().total, 0);
});

test('worker delivery deduplicates saved events, respects preferences, and skips a visibly open chat', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const db = openWorkspace(':memory:');
  t.after(() => db.close());
  const user = account(db, 'member');
  const sample = subscription();
  const notifications = [];
  const push = { publicKey: 'fixture', async send(_, message) { notifications.push(message); } };
  const route = (method, endpoint, body) => notificationRoute(db, push, user, method, '/notifications' + endpoint, body);
  await route('PUT', '/device', sample);
  const id = randomUUID();
  createConversation(db, user.owner, { id, title: 'Private title', provider: 'Gemma' });
  const path = '/workspace?conversation=' + id;
  await route('POST', '/presence', { id: sample.id, path, visible: true });
  queueNotification(db, user.owner, 'response', 'viewing', path);
  await route('POST', '/presence', { id: sample.id, path, visible: false });
  queueNotification(db, user.owner, 'response', 'persisted', path);
  queueNotification(db, user.owner, 'response', 'persisted', path);
  queueNotification(db, user.owner, 'collaboration', 'default-off', path);
  assert.equal(db.prepare('SELECT count(*) AS total FROM push_deliveries').get().total, 1);
  const stop = startPushDelivery(db, push);
  t.after(stop);
  t.mock.timers.tick(2500);
  await Promise.resolve();
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].path, path);
  assert.doesNotMatch(notifications[0].body, /Private title/);
  t.mock.timers.tick(2500);
  await Promise.resolve();
  assert.equal(notifications.length, 1);
  assert.equal(notificationTarget('/workspace?settings=whats-new'), '/workspace?settings=whats-new');
  assert.equal(notificationTarget('//example.org/workspace'), undefined);
});
