import { ChevronDown, Download, LogOut, RefreshCw, ShieldCheck, Upload, UserRound } from '../icons';
import { useEffect, useRef, useState } from 'react';
import { useIsMobileUI } from '../mobile-ui-v3/context';
import { Avatar } from './Avatar';
import { IMPORT_LIMIT } from '../google-contract';
import { accountHeaders, clearWorkspaceTab, notifySessionChange, workspaceRequest, WorkspaceRequestError } from '../useWorkspace';
import { API_PATH, type AccountSession, type GoogleProfile, type WorkspaceAccount } from '../workspace-contract';

export function ProfileAvatar({ profile }: { profile: GoogleProfile }) {
  const mobile = useIsMobileUI();
  return mobile ? <Avatar name={profile.displayName} picture={profile.picture} className="profile-avatar" /> : <BrowserAvatar profile={profile} />;
}

function BrowserAvatar({ profile }: { profile: GoogleProfile }) {
  const [failed, setFailed] = useState(false);
  return profile.picture && !failed
    ? <img className="profile-avatar" src={profile.picture} alt="" width={36} height={36} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    : <span className="profile-avatar profile-avatar-fallback" aria-hidden="true"><UserRound size={18} /></span>;
}

function leave(next: string) {
  clearWorkspaceTab();
  notifySessionChange();
  window.location.replace(next);
}

export async function signOut(next: string) {
  try {
    await workspaceRequest('/account/logout', 'POST', {});
  } catch (error) {
    if (!(error instanceof WorkspaceRequestError && error.code === 'sign_in_required')) throw error;
  }
  leave(next);
}

export function AccountMenu({ profile }: { profile: GoogleProfile }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function endSession(next: string) {
    setBusy(true);
    setMessage('');
    try { await signOut(next); }
    catch (error) { setMessage((error as Error).message); setBusy(false); }
  }
  return (
    <details className="account-menu" ref={ref} onKeyDown={(event) => {
      if (event.key === 'Escape' && ref.current?.open) {
        ref.current.open = false;
        ref.current.querySelector('summary')?.focus();
      }
    }}>
      <summary className="signed-in-profile" aria-label={`Account menu for ${profile.displayName}`}>
        <ProfileAvatar profile={profile} />
        <span className="profile-copy"><strong>{profile.displayName}</strong><small>{profile.email}</small></span>
        <ChevronDown className="account-chevron" size={15} />
      </summary>
      <div className="account-menu-panel">
        <button disabled={busy} onClick={() => { void endSession('/login'); }}><RefreshCw size={16} /> Switch Google Account</button>
        <button disabled={busy} onClick={() => { void endSession('/'); }}><LogOut size={16} /> Sign out</button>
        {message && <p role="alert">{message}</p>}
      </div>
    </details>
  );
}

const date = (seconds: number) => new Date(seconds * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

export function AccountSettings({ account }: { account: WorkspaceAccount }) {
  const { profile, role } = account;
  const [sessions, setSessions] = useState<AccountSession[]>();
  const [refresh, setRefresh] = useState(0);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void workspaceRequest<{ sessions: AccountSession[] }>('/account/sessions', 'GET', undefined, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setSessions(result.sessions); })
      .catch(() => { if (!controller.signal.aborted) setMessage('Sessions could not be loaded.'); });
    return () => controller.abort();
  }, [refresh]);

  async function run(action: () => Promise<unknown>, success?: string) {
    setMessage('');
    setBusy(true);
    try {
      await action();
      if (success) setMessage(success);
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  function revoke(id?: string) {
    void run(async () => {
      await workspaceRequest('/account/sessions' + (id ? '/' + id : ''), 'DELETE');
      setRefresh((value) => value + 1);
    }, id ? 'Session signed out.' : 'All other sessions signed out.');
  }
  return <>
    <div className="setting-row account-setting-profile">
      <ProfileAvatar profile={profile} />
      <div className="setting-row-copy"><strong>{profile.displayName}</strong><small>{profile.email}</small>
        <small>Signed in with Google · {role === 'admin' ? 'Administrator' : 'Member'}</small>
      </div>
    </div>
    <div className="account-actions">
      <button className="workspace-action" disabled={busy} onClick={() => { void run(() => signOut('/login')); }}>Switch Google Account</button>
      <button className="workspace-action" disabled={busy} onClick={() => { void run(() => signOut('/')); }}>Sign out</button>
    </div>
    <h3 className="account-subtitle">Active sessions</h3>
    {sessions?.map((session) => (
      <div className="setting-row" key={session.id}>
        <ShieldCheck size={17} />
        <div className="setting-row-copy">
          <strong>{session.current ? 'This session' : 'Other session'}</strong>
          <small>Last used {date(session.lastSeen)}</small>
          <small>Expires {date(session.expiresAt)}</small>
        </div>
        {!session.current && <button className="workspace-action" disabled={busy} onClick={() => revoke(session.id)}>Revoke</button>}
      </div>
    ))}
    {!sessions && (message ? <button className="workspace-action" onClick={() => {
      setMessage(''); setRefresh((value) => value + 1);
    }}>Retry loading sessions</button> : <p role="status">Loading sessions…</p>)}
    {sessions && sessions.length > 1 && <button className="workspace-action" disabled={busy} onClick={() => revoke()}>Sign out other sessions</button>}
    {message && <p role="status" className="account-status">{message}</p>}
  </>;
}

export function AccountPrivacy({ onImport }: { onImport: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try { await task(); }
    catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  async function exportData() {
    const result = await fetch(API_PATH + '/account/export', { headers: accountHeaders(), cache: 'no-store' });
    if (!result.ok) throw new WorkspaceRequestError((await result.json()).error);
    const url = URL.createObjectURL(await result.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = 'habibi-intelligence-account.json';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setMessage('Account export downloaded. It contains private information.');
  }

  async function importFile() {
    if (!file) return;
    if (file.size > 200 * 1024 * 1024) throw new Error('Choose an export under 200 MB.');
    let payload;
    try { payload = JSON.parse(await file.text()); }
    catch { throw new Error('Choose a valid Habibi Intelligence export file.'); }
    if (payload?.version !== 1 || !Array.isArray(payload.conversations) || payload.conversations.length > 250) {
      throw new Error('This file is not a supported Habibi Intelligence export.');
    }
    let imported = 0;
    let skipped = 0;
    try {
      for (const conversation of payload.conversations) {
        const data = { conversation };
        if (new Blob([JSON.stringify(data)]).size > IMPORT_LIMIT) throw new WorkspaceRequestError('body_too_large');
        const result = await workspaceRequest<{ imported: boolean }>('/conversations/import', 'POST', data);
        if (result.imported) imported += 1;
        else skipped += 1;
      }
      setFile(undefined);
      if (fileInput.current) fileInput.current.value = '';
      setMessage(`${imported} imported · ${skipped} already in this account.`);
    } catch (error) {
      throw new Error(`${imported} imported · ${skipped} already in this account. ${(error as Error).message}`);
    } finally {
      if (imported) onImport();
    }
  }

  return <>
    <div className="setting-row">
      <div className="setting-row-copy"><strong>Export account data</strong><small>Download your profile, preferences, usage and saved conversations.</small></div>
      <button className="workspace-action account-icon-action" disabled={busy} onClick={() => { void run(exportData); }}><Download size={15} /> Export</button>
    </div>
    <div className="setting-row">
      <div className="setting-row-copy"><strong>Import conversations</strong><small>Copy chats from a Habibi Intelligence JSON export into this account.</small></div>
      <button className="workspace-action account-icon-action" disabled={busy} onClick={() => fileInput.current?.click()}><Upload size={15} /> Choose file</button>
      <input hidden ref={fileInput} type="file" accept=".json,application/json" onChange={(event) => {
        setFile(event.target.files?.[0]); setMessage('');
      }} />
    </div>
    {file && <div className="account-actions">
      <span className="import-filename">{file.name}</span>
      <button className="workspace-action" disabled={busy} onClick={() => { void run(importFile); }}>Import conversations</button>
    </div>}
    <div className="setting-row">
      <div className="setting-row-copy">
        <strong>Delete account</strong>
        <small>Delete your profile, conversations and preferences and end all your sessions.</small>
        {confirm && <small>You’ll need a new invitation to return. Export anything you want to keep.</small>}
      </div>
      <button className="workspace-action danger-action" disabled={busy} onClick={() => {
        if (!confirm) { setConfirm(true); return; }
        void run(async () => { await workspaceRequest('/account', 'DELETE'); leave('/'); });
      }}>{confirm ? 'Permanently delete' : 'Delete account'}</button>
      {confirm && <button className="workspace-action" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>}
    </div>
    {message && <p className="account-status" role="status">{message}</p>}
  </>;
}
