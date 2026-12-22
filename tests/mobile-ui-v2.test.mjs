import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const registerScript = readFileSync(new URL('../public/pwa/register.js', import.meta.url), 'utf8');
const iphone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', maxTouchPoints: 5 };
const ipad = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)', platform: 'MacIntel', maxTouchPoints: 5, standalone: false };
const android = { userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8)', maxTouchPoints: 5 };
const mac = { userAgent: ipad.userAgent, platform: 'MacIntel', maxTouchPoints: 0 };
const windows = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 10 };

function page(navigator, standalone, { kind, secure = true, light = false } = {}) {
  const attributes = new Set();
  const links = [];
  const themeColor = { content: '#15101d' };
  const viewport = { content: 'width=device-width, initial-scale=1' };
  const events = new EventTarget();
  const displayMode = Object.assign(new EventTarget(), { matches: standalone });
  vm.runInNewContext(registerScript, {
    navigator,
    window: Object.assign(events, { isSecureContext: secure, matchMedia: (query) => query.includes('color-scheme') ? { matches: light } : displayMode }),
    document: {
      documentElement: { toggleAttribute: (name, value) => value ? attributes.add(name) : attributes.delete(name) },
      body: kind ? { dataset: { mobileV2Page: kind } } : null,
      head: { append: (link) => links.push(link) },
      querySelector: () => viewport,
      querySelectorAll: () => [themeColor],
      createElement: () => ({}),
      getElementById: (id) => links.find((link) => link.id === id),
    },
    location: { pathname: '/workspace' },
    Event,
  });
  return { active: () => attributes.has('data-mobile-ui-v2'), displayMode, links, viewport, themeColor };
}

test('Mobile UI V2 requires both mobile hardware and standalone mode', () => {
  const cases = [
    ['iPhone Home Screen app', { ...iphone, standalone: true }, false, true],
    ['iPhone Home Screen shortcut', { ...iphone, standalone: false }, false, false],
    ['iPhone Safari or Chrome tab', iphone, false, false],
    ['iPhone standalone display mode', iphone, true, true],
    ['iPad with desktop-style user agent', ipad, true, true],
    ['Android installed PWA', android, true, true],
    ['Android Chrome tab', android, false, false],
    ['macOS Safari tab', mac, false, false],
    ['macOS installed web app', mac, true, false],
    ['Windows browser with touch', windows, false, false],
    ['Windows installed PWA with touch', windows, true, false],
    ['Android user agent with uncertain hardware', { ...android, maxTouchPoints: 0 }, true, false],
    ['Unknown device', { maxTouchPoints: 10, standalone: true }, true, false],
  ];
  for (const [label, navigator, standalone, expected] of cases) {
    assert.equal(page(navigator, standalone).active(), expected, label);
  }
  assert.equal(page(iphone, true, { secure: false }).active(), false);
});

test('standalone pages request their stylesheet once and only after activation', () => {
  const { active, links, displayMode, viewport } = page(android, false, { kind: 'help' });
  assert.equal(active(), false);
  assert.equal(links.length, 0);
  assert.doesNotMatch(viewport.content, /viewport-fit/u);
  displayMode.matches = true;
  displayMode.dispatchEvent(new Event('change'));
  displayMode.dispatchEvent(new Event('change'));
  assert.equal(active(), true);
  assert.equal(links.length, 1);
  assert.equal(links[0].href, '/pwa/mobile-ui-v2.css');
  assert.match(viewport.content, /viewport-fit=cover/u);
  displayMode.matches = false;
  displayMode.dispatchEvent(new Event('change'));
  assert.equal(active(), false);
  assert.equal(page(iphone, true).links.length, 0);
});

test('the installed app colours the system bar to match its own background', () => {
  assert.equal(page(android, true).themeColor.content, '#000000');
  assert.equal(page(android, true, { kind: 'auth', light: true }).themeColor.content, '#ffffff');
  assert.equal(page(android, true, { kind: 'auth' }).themeColor.content, '#000000');
  assert.equal(page(android, false, { kind: 'auth' }).themeColor.content, '#15101d');
  assert.equal(page(windows, true).themeColor.content, '#15101d');
});

test('Android gets every icon it asks for, and they are all public', () => {
  const read = (path) => readFileSync(new URL('../' + path, import.meta.url));
  const manifest = JSON.parse(read('public/manifest.webmanifest'));
  const badge = /badge: '([^']+)'/u.exec(read('public/service-worker.js'))[1];
  const worker = read('src/worker.ts').toString();
  assert.ok(manifest.icons.some(({ purpose }) => purpose === 'maskable'));
  for (const src of [...manifest.icons.map((icon) => icon.src), badge]) {
    assert.equal(read('public' + src).toString('latin1', 1, 4), 'PNG', src);
    assert.ok(worker.includes(`'${src}'`), src);
  }
});
