import { useEffect, useState } from 'react';
import { NOTIFICATIONS_PATH, type NotificationSettings } from './notification-contract';
import { workspaceRequest } from './useWorkspace';

const DEVICE_KEY = 'hi-push-installation-v1';
const ONBOARD_KEY = 'hi-push-onboarding-v1';
const standaloneQuery = '(display-mode: standalone)';
const storage = {
  get(key: string) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* feature unavailable */ } },
  remove(key: string) { try { localStorage.removeItem(key); } catch { /* feature unavailable */ } },
};

export function isInstalled() {
  return window.matchMedia(standaloneQuery).matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function deviceEnvironment() {
  const ipad = /iPad/u.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const ios = /iPhone|iPod/u.test(navigator.userAgent);
  const system = ipad ? 'iPadOS' : ios ? 'iOS' : /Android/u.test(navigator.userAgent) ? 'Android'
    : /Windows/u.test(navigator.userAgent) ? 'Windows' : /Macintosh/u.test(navigator.userAgent) ? 'macOS' : undefined;
  return { system, appleMobile: ipad || ios };
}

function pushSupported() {
  return Boolean(window.isSecureContext && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window
    && (!deviceEnvironment().appleMobile || isInstalled()));
}

function installation() { return storage.get(DEVICE_KEY); }
function intentKey(owner: string) { return 'hi-push-intent-v1:' + owner; }

function publicKeyBytes(key: string) {
  return Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (character) => character.charCodeAt(0));
}

let reconcileInFlight: Promise<void> | undefined;

async function registerDevice(owner: string, settings: NotificationSettings, explicit: boolean) {
  if (!settings.publicKey || !pushSupported() || Notification.permission !== 'granted') return;
  let registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.active && explicit) {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      registration = await Promise.race([navigator.serviceWorker.ready,
        new Promise<undefined>((resolve) => { timeout = setTimeout(resolve, 8000); })]);
    } finally { clearTimeout(timeout); }
  }
  if (!registration?.active) throw new Error('The service worker is not ready');
  let id = installation();
  if (!id) { id = crypto.randomUUID(); storage.set(DEVICE_KEY, id); }
  let subscription = await registration.pushManager.getSubscription();
  const currentIntent = storage.get(intentKey(owner));
  if (!explicit && currentIntent === 'registered' && !settings.devices.some((device) => device.id === id)) {
    storage.set(intentKey(owner), 'off');
    return;
  }
  if (!subscription) subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKeyBytes(settings.publicKey) });
  const { endpoint, keys } = subscription.toJSON();
  await workspaceRequest(NOTIFICATIONS_PATH + '/device', 'PUT', { id, endpoint, keys, label: deviceEnvironment().system ?? 'Browser' },
    undefined, { 'X-HI-Account': owner });
  storage.set(intentKey(owner), 'registered');
}

export function useDeviceExperience(owner: string | undefined, path: string) {
  const [installed, setInstalled] = useState(isInstalled);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [onboarding, setOnboarding] = useState(false);
  const [pushReady, setPushReady] = useState(false);
  const [error, setError] = useState('');
  const [permission, setPermission] = useState<NotificationPermission | undefined>(() => 'Notification' in window ? Notification.permission : undefined);

  useEffect(() => {
    const mode = window.matchMedia(standaloneQuery);
    const update = () => {
      setInstalled(isInstalled());
      setOnline(navigator.onLine);
      if ('Notification' in window) setPermission(Notification.permission);
    };
    mode.addEventListener('change', update);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      mode.removeEventListener('change', update);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  useEffect(() => {
    if (!installed) return;
    const viewport = window.visualViewport;
    const root = document.documentElement;
    root.dataset.installed = 'true';
    const update = () => {
      if (viewport && viewport.scale === 1) root.style.setProperty('--pwa-viewport-height', viewport.height + 'px');
    };
    update();
    viewport?.addEventListener('resize', update);
    return () => {
      viewport?.removeEventListener('resize', update);
      delete root.dataset.installed;
      root.style.removeProperty('--pwa-viewport-height');
    };
  }, [installed]);

  useEffect(() => {
    if (!owner || !online || !pushSupported()) return;
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden || controller.signal.aborted) return;
      const current = Notification.permission;
      setPermission(current);
      if (current !== 'default') setOnboarding(false);
      const state = await workspaceRequest<NotificationSettings>(NOTIFICATIONS_PATH, 'GET', undefined, controller.signal);
      if (controller.signal.aborted) return;
      setPushReady(Boolean(state.publicKey));
      if (!state.publicKey) { setOnboarding(false); return; }
      const id = installation();
      if (current === 'denied' && id && state.devices.some((device) => device.id === id)) {
        await workspaceRequest(NOTIFICATIONS_PATH + '/device/' + id, 'DELETE', undefined, controller.signal, { 'X-HI-Account': owner! });
        if (storage.get(intentKey(owner!)) === 'registered') storage.set(intentKey(owner!), 'requested');
      }
      if (installed && current === 'default' && !storage.get(ONBOARD_KEY)) {
        storage.set(ONBOARD_KEY, 'shown');
        if (storage.get(ONBOARD_KEY)) setOnboarding(true);
      }
      if (current === 'granted' && !reconcileInFlight && ['requested', 'registered'].includes(storage.get(intentKey(owner!)) ?? '')) {
        reconcileInFlight = registerDevice(owner!, state, false).finally(() => { reconcileInFlight = undefined; });
        await reconcileInFlight;
      }
    }
    const check = () => { void refresh().catch(() => undefined); };
    check();
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    navigator.serviceWorker.addEventListener('controllerchange', check);
    // Safari may not expose a PermissionStatus. Focus refresh is the fallback.
    let changes: PermissionStatus | undefined;
    void navigator.permissions?.query({ name: 'notifications' }).then((status) => {
      if (!controller.signal.aborted) { changes = status; status.addEventListener('change', check); }
    }).catch(() => undefined);
    return () => {
      controller.abort();
      changes?.removeEventListener('change', check);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      navigator.serviceWorker.removeEventListener('controllerchange', check);
    };
  }, [installed, owner, online]);

  useEffect(() => {
    if (!owner || !online || !pushReady || permission !== 'granted') return;
    const mark = (visible = !document.hidden) => {
      const id = installation();
      // Acknowledge a visible conversation server-side to avoid sending a
      // redundant push. No background timers are used for notifications.
      if (id && storage.get(intentKey(owner)) === 'registered') {
        void fetch('/api/workspace' + NOTIFICATIONS_PATH + '/presence', { method: 'POST', keepalive: !visible, cache: 'no-store',
          headers: { 'X-HI-Account': owner, 'X-HI-CSRF': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, path, visible }) }).catch(() => {});
      }
    };
    mark();
    const visible = () => mark();
    const hidden = () => mark(false);
    const timer = window.setInterval(() => { if (!document.hidden) mark(true); }, 8000);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('pagehide', hidden);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pagehide', hidden);
    };
  }, [owner, online, pushReady, permission, path]);

  async function enable() {
    if (!owner || !pushSupported() || !pushReady || Notification.permission === 'denied') return false;
    setOnboarding(false);
    setError('');
    storage.set(intentKey(owner), 'requested');
    try {
      // Keep this invocation before the first await for iOS user activation.
      const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      setPermission(permission);
      if (permission !== 'granted') return false;
      const state = await workspaceRequest<NotificationSettings>(NOTIFICATIONS_PATH);
      await registerDevice(owner, state, true);
      return true;
    } catch {
      setError('Could not enable Web Push on this device. Try again when connected.');
      return false;
    }
  }

  async function remove(id: string) {
    const state = await workspaceRequest<NotificationSettings>(NOTIFICATIONS_PATH + '/device/' + id, 'DELETE');
    if (owner && id === installation()) {
      storage.set(intentKey(owner), 'off');
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      await subscription?.unsubscribe().catch(() => false);
    }
    return state;
  }

  return { online, installed, onboarding, dismiss: () => setOnboarding(false), enable, remove, error,
    permission, pushReady, permissionSupported: pushSupported(), deviceId: installation() };
}

export type DeviceExperience = ReturnType<typeof useDeviceExperience>;
