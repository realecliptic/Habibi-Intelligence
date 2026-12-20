import { Bell, Camera, HardDrive, Mic, RefreshCw, Smartphone } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { deviceEnvironment, type DeviceExperience } from '../device-experience';
import { NOTIFICATIONS_PATH, type NotificationPreferences, type NotificationSettings } from '../notification-contract';
import { workspaceRequest } from '../useWorkspace';
import type { SavedConversation } from '../workspace-contract';

type PermissionLabel = 'Allowed' | 'Denied' | 'Not requested' | 'Restricted' | 'Not supported' | 'Unable to determine';
const states: Record<PermissionState, PermissionLabel> = { granted: 'Allowed', denied: 'Denied', prompt: 'Not requested' };
const preferences: [keyof NotificationPreferences, string][] = [
  ['response', 'AI responses'], ['image', 'Images'], ['file', 'Files'], ['failure', 'Generation failures'],
  ['shared', 'Sharing and permission changes'], ['collaboration', 'Shared chat activity'], ['security', 'Sign-ins and security'],
  ['service', 'Important service announcements'], ['updates', 'Feature and application updates'],
  ['usage', 'Usage limits'], ['preview', 'Include personal conversation titles in previews'], ['badge', 'Show an app icon badge'],
];
const vaultUrl = new URL('/pwa/vault.js', window.location.origin).href;
const vault = () => import(/* @vite-ignore */ vaultUrl) as Promise<{
  clearVault: () => void; vaultExists: () => boolean;
  saveCopy: (owner: string, password: string, chat: SavedConversation) => Promise<void>;
}>;

export function NotificationOnboarding({ device }: { device: DeviceExperience }) {
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  useEffect(() => {
    if (device.onboarding && dialog && !dialog.open) dialog.showModal();
  }, [dialog, device.onboarding]);
  if (!device.onboarding) return null;
  return <dialog className="context-dialog device-onboarding" ref={setDialog}
    onCancel={device.dismiss} aria-labelledby="device-onboarding-title">
    <Bell size={25} aria-hidden="true" />
    <h2 id="device-onboarding-title">Stay connected with Habibi Intelligence</h2>
    <p>Receive notifications when your AI responses, generated images and files are ready, even when you’re not using the app.</p>
    <div className="device-actions">
      <button className="workspace-action" type="button" onClick={device.dismiss}>Not Now</button>
      <button className="workspace-action" type="button" onClick={() => { void device.enable(); }}>Enable Notifications</button>
    </div>
  </dialog>;
}

export function DevicePermissions({ device, owner, chats }: { device: DeviceExperience; owner?: string; chats: { id: string; title: string }[] }) {
  const [media, setMedia] = useState<Partial<Record<'camera' | 'microphone' | 'storage', PermissionLabel>>>({});
  const [worker, setWorker] = useState('Checking');
  const [checked, setChecked] = useState<Date>();
  const [data, setData] = useState<NotificationSettings>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [copies, setCopies] = useState(false);
  const [selectedChat, setSelectedChat] = useState('');
  const system = deviceEnvironment();
  const current = data?.devices.find(({ id }) => id === device.deviceId);
  const notification: PermissionLabel = !device.permissionSupported ? 'Not supported'
    : device.permission === 'granted' ? 'Allowed' : device.permission === 'denied' ? 'Denied' : 'Not requested';

  const check = useCallback(async () => {
    const entries = await Promise.all((['camera', 'microphone'] as const).map(async (name) => {
      if (!navigator.mediaDevices?.getUserMedia) return [name, 'Not supported'] as const;
      const policy = (document as Document & { permissionsPolicy?: { allowsFeature: (feature: string) => boolean } }).permissionsPolicy;
      if (policy?.allowsFeature(name) === false) return [name, 'Restricted'] as const;
      try { return [name, states[(await navigator.permissions.query({ name: name as PermissionName })).state]] as const; }
      catch { return [name, 'Unable to determine'] as const; }
    }));
    let persistent: PermissionLabel = 'Not supported';
    try { if (navigator.storage?.persisted) persistent = await navigator.storage.persisted() ? 'Allowed' : 'Not requested'; }
    catch { persistent = 'Unable to determine'; }
    setMedia({ ...Object.fromEntries(entries), storage: persistent });
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration().catch(() => undefined);
      setWorker(registration?.active ? 'Active' : registration?.installing ? 'Installing' : 'Inactive');
    } else setWorker('Not supported');
    if (owner && device.online) {
      try { setData(await workspaceRequest<NotificationSettings>(NOTIFICATIONS_PATH)); } catch { /* keep the last successful check */ }
    }
    if (owner) { try { setCopies((await vault()).vaultExists()); } catch { /* Storage may be unavailable */ } }
    setChecked(new Date());
  }, [owner, device.online]);

  useEffect(() => {
    const refresh = () => { if (!document.hidden) void check(); };
    const subscriptions: PermissionStatus[] = [];
    let closed = false;
    refresh();
    for (const name of ['camera', 'microphone', 'notifications']) {
      void navigator.permissions?.query({ name: name as PermissionName }).then((permission) => {
        if (!closed) { subscriptions.push(permission); permission.addEventListener('change', refresh); }
      }).catch(() => undefined);
    }
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    navigator.serviceWorker?.addEventListener('controllerchange', refresh);
    return () => {
      closed = true;
      for (const status of subscriptions) status.removeEventListener('change', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      navigator.serviceWorker?.removeEventListener('controllerchange', refresh);
    };
  }, [check, device.permission, device.pushReady]);

  async function requestMedia(name: 'camera' | 'microphone') {
    try {
      const streams = await navigator.mediaDevices.getUserMedia(name === 'camera' ? { video: true } : { audio: true });
      for (const track of streams.getTracks()) track.stop();
      setMedia((old) => ({ ...old, [name]: 'Allowed' }));
    } catch (error) {
      if (error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
        setMedia((old) => ({ ...old, [name]: 'Denied' }));
      }
      setResult('Could not access the ' + name + '. Check the device and site permissions.');
    }
  }

  async function action(run: () => Promise<void>) {
    setBusy(true);
    setResult('');
    try { await run(); }
    catch { setResult('Could not complete the device request. Check your connection and try again.'); }
    finally { setBusy(false); }
  }

  function enableNotifications() {
    void action(async () => {
      if (await device.enable()) {
        setData(await workspaceRequest<NotificationSettings>(NOTIFICATIONS_PATH));
        setResult('Notifications enabled for this device.');
      }
    });
  }

  async function saveOffline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!owner || !selectedChat) return;
    const form = event.currentTarget;
    const password = String(new FormData(form).get('offline-passphrase') ?? '');
    form.reset();
    try {
      const chat = await workspaceRequest<SavedConversation>('/conversations/' + selectedChat);
      if (chat.shared) throw new Error('Shared conversations cannot be saved offline.');
      await (await vault()).saveCopy(owner, password, chat);
      setCopies(true);
      setResult('Encrypted offline copy saved.');
    } catch (error) {
      setResult(error instanceof Error && error.name !== 'OperationError' ? error.message : 'Could not unlock the vault. Check the passphrase.');
    }
  }

  const manual = system.appleMobile ? 'Check this app’s permissions in iOS or iPadOS Settings.' : 'Check site permissions in your browser or operating system settings.';
  return <section className="device-settings" aria-labelledby="device-permissions">
    <h3 id="device-permissions"><Smartphone size={18} aria-hidden="true" /> Device permissions</h3>
    <p>{device.installed ? 'Installed app' : 'Browser tab'}{system.system ? ' · ' + system.system : ''}</p>
    <ul className="device-permissions-list">
      <li><Bell size={18} aria-hidden="true" /><div><strong>Notifications</strong><small>Alerts for completed work and important updates.</small></div><span className={`settings-badge is-${String(notification).toLowerCase().replace(/\W+/g, '-')}`}>{notification}</span></li>
      {(['camera', 'microphone'] as const).map((name) => {
        const Icon = name === 'camera' ? Camera : Mic;
        const state = media[name] ?? 'Unable to determine';
        return <li key={name}><Icon size={18} aria-hidden="true" /><div><strong>{name === 'camera' ? 'Camera' : 'Microphone'}</strong>
          <small>{name === 'camera' ? 'Capture photos to attach to a chat.' : 'Dictate messages where supported.'}</small></div><span className={`settings-badge is-${String(state).toLowerCase().replace(/\W+/g, '-')}`}>{state}</span>
          {['Not requested', 'Unable to determine'].includes(state) && <button type="button" className="workspace-action" onClick={() => { void requestMedia(name); }}>Test {name}</button>}
        </li>;
      })}
      <li><HardDrive size={18} aria-hidden="true" /><div><strong>Persistent storage</strong><small>Helps the browser retain offline copies.</small></div><span className={`settings-badge is-${String(media.storage ?? 'Unable to determine').toLowerCase().replace(/\W+/g, '-')}`}>{media.storage ?? 'Unable to determine'}</span>
        {media.storage === 'Not requested' && navigator.storage?.persist && <button type="button" className="workspace-action" onClick={() => void action(async () => {
          const retained = await navigator.storage.persist();
          setMedia((old) => ({ ...old, storage: retained ? 'Allowed' : 'Denied' }));
        })}>Request storage</button>}
      </li>
    </ul>
    {(notification === 'Denied' || Object.values(media).some((state) => state === 'Denied' || state === 'Restricted')) && <p>{manual}</p>}
    {system.appleMobile && !device.installed && <p>To receive push notifications, open Safari’s Share menu and add Habibi Intelligence to your Home Screen.</p>}
    <div className="device-refresh">
      <button type="button" className="workspace-action" onClick={() => { void check(); }}><RefreshCw size={14} aria-hidden="true" /> Refresh permissions</button>
      {checked && <small>Last checked {checked.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</small>}
    </div>
    <p className="settings-footnote">Web Push {device.permissionSupported ? 'supported' : 'unavailable'} · Service worker {worker.toLowerCase()} · Subscription {current ? 'registered' : 'not registered'}</p>
    {owner && <div className="device-subsection">
      <h3>Notifications</h3>
      <p>Choose what this account is notified about on every device you enable.</p>
      {!data?.publicKey && <p>Web Push needs server configuration before devices can be registered.</p>}
      <div className="device-actions">
        {current ? <button type="button" className="workspace-action" disabled={busy} onClick={() => void action(async () => { setData(await device.remove(current.id)); })}>Turn off this device</button>
          : <button type="button" className="workspace-action" disabled={busy || !data?.publicKey || !device.permissionSupported || notification === 'Denied'} onClick={enableNotifications}>Enable notifications on this device</button>}
        {current && <button type="button" className="workspace-action" disabled={busy} onClick={() => void action(async () => {
          await workspaceRequest(NOTIFICATIONS_PATH + '/test', 'POST', { id: current.id }); setResult('Test notification sent.');
        })}>Send test notification</button>}
      </div>
      {data && <div className="device-preferences">{preferences.filter(([key]) => key !== 'badge' || 'setAppBadge' in navigator).map(([key, label]) =>
        <label key={key}><input type="checkbox" checked={data.preferences[key]} disabled={busy} onChange={(event) => {
          const value = event.currentTarget.checked;
          void action(async () => { setData(await workspaceRequest<NotificationSettings>(NOTIFICATIONS_PATH, 'PATCH', { [key]: value })); });
        }} /> {label}</label>)}</div>}
      {Boolean(data?.devices.length) && <ul className="device-permissions-list">{data?.devices.map((entry) =>
        <li key={entry.id}><Smartphone size={16} aria-hidden="true" /><div><strong>{entry.label}</strong><small>{entry.id === device.deviceId ? 'This installation' : new Date(entry.updated).toLocaleDateString()}</small></div>
          <button type="button" className="workspace-action" disabled={busy} onClick={() => void action(async () => { setData(await device.remove(entry.id)); })}>Remove device</button>
        </li>)}</ul>}
      <h3>Offline conversations</h3>
      <p>Save up to 15 encrypted, read-only chat copies on this device with a separate passphrase. Copies expire after seven days. Attachments and shared chats stay online.</p>
      <form className="device-vault-form" onSubmit={(event) => { void saveOffline(event); }}>
        <label>Conversation <select aria-label="Conversation" value={selectedChat} onChange={(event) => setSelectedChat(event.target.value)} required>
          <option value="" disabled>Choose a saved conversation</option>
          {chats.map((chat) => <option key={chat.id} value={chat.id}>{chat.title}</option>)}
        </select></label>
        <label>Offline passphrase <input type="password" name="offline-passphrase" minLength={12} maxLength={160} required autoComplete="new-password" /></label>
        <button type="submit" className="workspace-action is-primary">Save offline copy</button>
      </form>
      {copies && <div className="device-actions"><a className="workspace-action" href="/pwa/offline">Open offline copies</a>
        <button type="button" className="workspace-action" onClick={() => void action(async () => { (await vault()).clearVault(); setCopies(false); setResult('Offline copies removed.'); })}>Remove offline copies</button></div>}
    </div>}
    {(result || device.error) && <p role="status">{result || device.error}</p>}
  </section>;
}
