import { createECDH, randomUUID } from 'node:crypto';
import { sendNotification } from 'web-push';
import { NOTIFICATIONS_PATH, notificationDefaults, notificationTarget } from '../src/notification-contract.ts';
import { enforceRequestLimit, transaction, WorkspaceError } from './storage.mjs';

const kinds = {
  response: ['Response ready', 'Your Habibi Intelligence response is ready.'],
  image: ['Image ready', 'Your generated image is ready to view.'],
  file: ['File ready', 'Your generated file is ready to download.'],
  failure: ['Generation failed', 'Open Habibi Intelligence to check your conversation.'],
  shared: ['Conversation shared', 'You have an update to your shared conversation access.'],
  collaboration: ['Conversation activity', 'There is new activity in a shared conversation.'],
  security: ['Security alert', 'There was a sign-in or security change on your account.'],
  service: ['Service announcement', 'Open Habibi Intelligence for an important service update.'],
  updates: ['Habibi Intelligence update', 'An update is available to view in Habibi Intelligence.'],
  usage: ['Usage limit reached', 'Open Habibi Intelligence to check your workspace allowance.'],
  test: ['Test notification', 'Web Push is working for this device.'],
};

const deviceId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u;
const pushHost = /^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/u;
const fail = (status, code) => { throw new WorkspaceError(status, code); };

function settings(db, owner) {
  const row = db.prepare('SELECT settings FROM notification_preferences WHERE owner = ?').get(owner);
  return { ...notificationDefaults, ...(row && JSON.parse(row.settings)) };
}

export function configuredNotifications(env = process.env) {
  const { HI_VAPID_PUBLIC_KEY: publicKey, HI_VAPID_PRIVATE_KEY: privateKey, HI_VAPID_SUBJECT: subject } = env;
  if (!publicKey && !privateKey && !subject) return;
  if (!/^mailto:[^\s@]+@[^\s@]+$/u.test(subject ?? '') && !/^https:\/\/[a-z0-9.-]+(?:\/[^\s]*)?$/iu.test(subject ?? '')) throw new Error('Invalid Web Push contact');
  try {
    const curve = createECDH('prime256v1');
    curve.setPrivateKey(Buffer.from(privateKey, 'base64url'));
    if (curve.getPublicKey().toString('base64url') !== publicKey) throw new Error();
  } catch { throw new Error('Invalid Web Push key pair'); }
  return { publicKey, send: (subscription, message) => sendNotification(subscription, JSON.stringify(message), {
    TTL: 300, timeout: 7000, topic: message.id.slice(0, 32), vapidDetails: { subject, publicKey, privateKey },
  }) };
}

function validateSubscription(body) {
  if (!deviceId.test(body.id ?? '') || typeof body.endpoint !== 'string' || body.endpoint.length > 2048 ||
      !/^[A-Za-z0-9_-]{87}$/u.test(body.keys?.p256dh ?? '') || !/^[A-Za-z0-9_-]{22}$/u.test(body.keys?.auth ?? '') ||
      Buffer.from(body.keys.p256dh, 'base64url')[0] !== 4) fail(400, 'invalid_push_subscription');
  let url;
  try { url = new URL(body.endpoint); } catch { fail(400, 'invalid_push_subscription'); }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash || url.pathname === '/' || !pushHost.test(url.hostname)) {
    fail(400, 'invalid_push_subscription');
  }
  return url.href;
}

function overview(db, identity, push) {
  const devices = db.prepare(`SELECT d.id, d.label, d.updated, d.session = ? AS current FROM push_devices d
    JOIN google_sessions s ON s.id = d.session AND s.expires > ? WHERE d.owner = ? ORDER BY updated DESC`)
    .all(identity.sessionId, Math.floor(Date.now() / 1000), identity.owner)
    .map((device) => ({ ...device, current: Boolean(device.current) }));
  return { publicKey: push?.publicKey ?? null, preferences: settings(db, identity.owner), devices };
}

export function serviceAnnouncements(db) {
  return db.prepare('SELECT kind, message, published FROM service_announcements ORDER BY published DESC LIMIT 5').all();
}

function entitled(db, owner, path) {
  const parsed = new URL(path, 'https://intelligence.habibiland.org');
  const id = parsed.searchParams.get('conversation');
  if (!id) return true;
  const sharedOwner = parsed.searchParams.get('owner') ?? owner;
  return Boolean(db.prepare(`SELECT 1 FROM conversations c JOIN google_accounts a ON a.owner = c.owner
    JOIN google_allowlist l ON l.email = a.email AND l.status = 'approved'
    WHERE c.owner = ? AND c.id = ? AND (c.owner = ? OR EXISTS (
      SELECT 1 FROM conversation_collaborators s JOIN google_accounts viewer ON viewer.email = s.email
      WHERE viewer.owner = ? AND s.owner = c.owner AND s.conversation = c.id))`).get(sharedOwner, id, owner, owner));
}

async function deliver(db, push, device, { event, kind, path }) {
  const preferences = settings(db, device.owner);
  if ((kind !== 'test' && !preferences[kind]) || !entitled(db, device.owner, path)) return false;
  const [title, generic] = kinds[kind];
  const chat = preferences.preview && /^\/workspace\?conversation=/u.test(path) && !path.includes('&owner=')
    ? db.prepare('SELECT title FROM conversations WHERE owner = ? AND id = ?').get(device.owner, path.split('=')[1]) : undefined;
  const body = chat?.title ? generic + ' ' + chat.title.replace(/[\s\p{C}]+/gu, ' ').slice(0, 80) : generic;
  try {
    await push.send({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      { id: event, title, body, path, badge: preferences.badge && kind !== 'test' });
    return true;
  } catch (error) {
    if ([404, 410].includes(error?.statusCode)) db.prepare('DELETE FROM push_devices WHERE id = ?').run(device.id);
    throw new WorkspaceError(502, 'push_delivery_failed');
  }
}

export async function notificationRoute(db, push, identity, method, path, body) {
  const { owner, sessionId } = identity;
  if (path === NOTIFICATIONS_PATH && method === 'GET') return overview(db, identity, push);
  if (path === NOTIFICATIONS_PATH + '/announcements' && method === 'GET') return serviceAnnouncements(db);
  if (path === NOTIFICATIONS_PATH + '/announcements' && method === 'POST') {
    if (identity.role !== 'admin') fail(403, 'admin_required');
    const { kind } = body;
    const message = typeof body.message === 'string' ? body.message.replace(/\s+/gu, ' ').trim() : '';
    if (!['service', 'updates'].includes(kind) || !message || message.length > 280) fail(400, 'invalid_body');
    enforceRequestLimit(db, 'notification-announcement:' + owner, 2);
    const day = Date.now() - 86400000;
    if (db.prepare('SELECT count(*) AS n FROM service_announcements WHERE published >= ?').get(day).n >= 5) fail(429, 'rate_limited');
    const event = randomUUID();
    transaction(db, () => {
      db.prepare('INSERT INTO service_announcements VALUES (?, ?, ?, ?)').run(event, kind, message, Date.now());
      if (push) for (const row of db.prepare('SELECT DISTINCT owner FROM push_devices').all()) {
        queueNotification(db, row.owner, kind, event, '/workspace?settings=whats-new');
      }
    });
    return serviceAnnouncements(db);
  }
  if (path === NOTIFICATIONS_PATH && method === 'PATCH') {
    if (Object.entries(body).some(([key, value]) => !Object.hasOwn(notificationDefaults, key) || typeof value !== 'boolean')) fail(400, 'invalid_body');
    db.prepare(`INSERT INTO notification_preferences VALUES (?, ?) ON CONFLICT(owner)
      DO UPDATE SET settings = json_patch(settings, excluded.settings)`).run(owner, JSON.stringify(body));
    return overview(db, identity, push);
  }
  if (path === NOTIFICATIONS_PATH + '/device' && method === 'PUT') {
    if (!push) fail(503, 'push_unavailable');
    const endpoint = validateSubscription(body);
    const label = typeof body.label === 'string' ? body.label.replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, 60) : '';
    transaction(db, () => {
      const device = db.prepare('SELECT id, owner FROM push_devices WHERE id = ? OR endpoint = ?').all(body.id, endpoint);
      if (device.some((item) => item.owner !== owner || item.id !== body.id)) fail(409, 'push_subscription_conflict');
      if (!device.length && db.prepare('SELECT count(*) AS total FROM push_devices WHERE owner = ?').get(owner).total >= 10) fail(409, 'push_device_limit');
      db.prepare(`INSERT INTO push_devices(id, owner, session, endpoint, p256dh, auth, label, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET session = excluded.session, endpoint = excluded.endpoint, p256dh = excluded.p256dh,
          auth = excluded.auth, label = excluded.label, updated = excluded.updated`)
        .run(body.id, owner, sessionId, endpoint, body.keys.p256dh, body.keys.auth, label || 'Browser', Date.now());
    });
    return overview(db, identity, push);
  }
  const device = /^\/notifications\/device\/([a-f0-9-]+)$/u.exec(path);
  if (device && method === 'DELETE' && deviceId.test(device[1])) {
    db.prepare('DELETE FROM push_devices WHERE owner = ? AND id = ?').run(owner, device[1]);
    return overview(db, identity, push);
  }
  if (path === NOTIFICATIONS_PATH + '/presence' && method === 'POST') {
    if (deviceId.test(body.id ?? '') && typeof body.visible === 'boolean' && body.path && notificationTarget(body.path) === body.path) {
      db.prepare('UPDATE push_devices SET viewing = ?, visible_until = ? WHERE id = ? AND owner = ? AND session = ?')
        .run(body.path, body.visible ? Date.now() + 12_000 : 0, body.id, owner, sessionId);
    }
    return { updated: true };
  }
  if (path === NOTIFICATIONS_PATH + '/test' && method === 'POST') {
    if (!push) fail(503, 'push_unavailable');
    if (!deviceId.test(body.id ?? '')) fail(400, 'invalid_push_subscription');
    const device = db.prepare('SELECT * FROM push_devices WHERE id = ? AND owner = ? AND session = ?').get(body.id, owner, sessionId);
    if (!device) fail(404, 'push_device_missing');
    enforceRequestLimit(db, 'notification-test:' + owner, 2);
    await deliver(db, push, device, { event: randomUUID(), kind: 'test', path: '/workspace?settings=security' });
    return { sent: true };
  }
  fail(404, 'route_not_found');
}

export function queueNotification(db, owner, kind, event, path = '/workspace') {
  if (!Object.hasOwn(kinds, kind) || kind === 'test' || notificationTarget(path) !== path) return;
  try {
    if (!settings(db, owner)[kind]) return;
    const now = Date.now();
    db.prepare(`INSERT OR IGNORE INTO push_deliveries (device, event, kind, path, created)
      SELECT d.id, ?, ?, ?, ? FROM push_devices d JOIN google_sessions s ON s.id = d.session
      WHERE d.owner = ? AND s.expires > ? AND (d.visible_until <= ? OR d.viewing IS NOT ? OR ? = 'security')`)
      .run(event, kind, path, now, owner, Math.floor(now / 1000), now, path, kind);
  } catch { console.warn(JSON.stringify({ event: 'push_queue_failed' })); }
}

export function startPushDelivery(db, push) {
  if (!push) return;
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const now = Date.now();
      db.prepare('DELETE FROM push_deliveries WHERE created < ?').run(now - 86400000);
      for (const row of db.prepare(`SELECT d.*, n.event, n.kind, n.path FROM push_deliveries n JOIN push_devices d ON d.id = n.device
        JOIN google_sessions s ON s.id = d.session AND s.expires > ?
        WHERE n.sent = 0 AND n.created >= ? ORDER BY n.created LIMIT 8`).all(Math.floor(now / 1000), now - 300000)) {
        if (!db.prepare('UPDATE push_deliveries SET sent = 1 WHERE device = ? AND event = ? AND sent = 0').run(row.id, row.event).changes) continue;
        try { await deliver(db, push, row, row); } catch { console.warn(JSON.stringify({ event: 'push_delivery_failed' })); }
      }
    } catch { console.warn(JSON.stringify({ event: 'push_dispatch_failed' })); }
    finally { running = false; }
  }, 2500);
  timer.unref();
  return () => clearInterval(timer);
}
