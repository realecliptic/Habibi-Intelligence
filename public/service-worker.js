const CACHE = 'hi-offline-v5';
const shell = ['/pwa/offline', '/pwa/offline.js', '/pwa/offline.css', '/pwa/vault.js', '/pwa/icon-192.png',
  '/pwa/register.js', '/pwa/mobile-ui-v2.css'];
const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const targetPattern = new RegExp('^(?:/workspace(?:\\?conversation=' + uuid + '(?:&owner=' + uuid + ')?)?|/workspace\\?settings=(?:security|whats-new|usage))$');

self.addEventListener('install', (event) => event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(shell))));
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('hi-offline-') && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' && ['/', '/launch', '/login', '/two-factor', '/guest', '/guest/', '/workspace', '/workspace/'].includes(url.pathname)) {
    event.respondWith(fetch(request).catch(async () => (await caches.match('/pwa/offline')) ?? Response.error()));
  } else if (shell.includes(url.pathname) && !url.search) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request, { redirect: 'error' });
        if (response.ok) await cache.put(request, response.clone()).catch(() => {});
        return response;
      } catch {
        return (await cache.match(request)) ?? Response.error();
      }
    })());
  }
});

self.addEventListener('push', (event) => event.waitUntil((async () => {
  let message;
  try { message = event.data?.json(); } catch { return; }
  if (!message || typeof message.id !== 'string' || typeof message.title !== 'string' || typeof message.body !== 'string'
    || !targetPattern.test(message.path)) return;
  if (message.badge === true && typeof navigator.setAppBadge === 'function') await navigator.setAppBadge().catch(() => {});
  await self.registration.showNotification(message.title, {
    body: message.body, tag: 'hi-' + message.id, icon: '/pwa/icon-192.png', badge: '/pwa/badge-96.png', data: { path: message.path },
  });
})()));

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    if (typeof navigator.clearAppBadge === 'function') await navigator.clearAppBadge().catch(() => {});
    const path = event.notification.data?.path;
    if (typeof path !== 'string' || !targetPattern.test(path)) return;
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = clients.find((client) => new URL(client.url).pathname === '/workspace');
    if (existing) {
      await existing.focus();
      existing.postMessage({ type: 'hi-notification-open', path });
    } else {
      await self.clients.openWindow(path);
    }
  })());
});
