import { Globe, Link2, LockKeyhole, RotateCw, Share2, UserRound, X } from '../icons';
import { useEffect, useRef, useState } from 'react';
import { useIsMobileUI } from '../mobile-ui-v3/context';
import { Avatar } from './Avatar';
import { workspaceRequest } from '../useWorkspace';
import type { ShareMode, SharingState } from '../workspace-contract';
import { useCopy } from '../workspace-language';

function ShareAvatar({ name, picture }: { name?: string | null; picture?: string | null }) {
  const mobile = useIsMobileUI();
  if (mobile) return <Avatar name={name} picture={picture} className="share-avatar" />;
  return picture ? <img className="share-avatar" src={picture} alt="" referrerPolicy="no-referrer" />
    : <span className="share-avatar" aria-hidden="true"><UserRound size={16} /></span>;
}

export function ShareConversation({ id, onClose, onShared }: { id: string; onClose: () => void; onShared: () => void }) {
  const t = useCopy();
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const [settings, setSettings] = useState<SharingState>();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'viewer' | 'editor'>('viewer');
  const [inviteLimit, setInviteLimit] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const path = '/sharing/manage/' + id;

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    const controller = new AbortController();
    void workspaceRequest<SharingState>(path, 'GET', undefined, controller.signal).then((state) => {
      if (!controller.signal.aborted) setSettings(state);
    }).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [path]);

  async function change(method: string, data: object) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await workspaceRequest<SharingState>(path, method, { ...data, acknowledged });
      setSettings(result);
      if (result.shared) onShared();
      setNotice('Sharing settings saved.');
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Sharing settings could not be saved.');
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(new URL('/share#' + settings?.token, window.location.origin).href);
      setNotice('Link copied.');
    } catch { setError('Could not copy the link.'); }
  }

  const canShare = Boolean(settings?.shared || acknowledged);
  return <dialog className="context-dialog share-dialog" ref={dialog} aria-labelledby="share-heading" onClose={onClose}
    onClick={(event) => { if (event.target === event.currentTarget && !busy) dialog.current?.close(); }}>
    <div className="context-dialog-body">
      <header className="context-dialog-heading">
        <h2 id="share-heading"><Share2 size={19} aria-hidden="true" />{t('Share conversation')}</h2>
        <button className="icon-button" type="button" aria-label={t('Close sharing')} onClick={() => dialog.current?.close()}><X size={19} /></button>
      </header>
      <p>{t('People you share with can see every message and attachment already in this conversation.')}</p>
      {settings ? <>
        {!settings.shared && <label className="share-warning">
          <input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} />
          <span>{t('I want to share the existing conversation content.')}</span>
        </label>}
        <form className="share-invite" onSubmit={async (event) => {
          event.preventDefault();
          if (canShare && await change('PUT', { email, role, requestLimit: role === 'editor' && inviteLimit !== '' ? Number(inviteLimit) : null })) {
            setEmail(''); setInviteLimit('');
          }
        }}>
          <label>{t('Invite Google account')}<input type="email" autoComplete="off" required value={email} maxLength={254}
            onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" /></label>
          <label>{t('Permission')}<select value={role} aria-label={t('Permission')} onChange={(event) => setRole(event.target.value as typeof role)}>
            <option value="viewer">{t('Viewer')}</option><option value="editor">{t('Editor')}</option>
          </select></label>
          <button className="workspace-action" type="submit" disabled={!canShare || busy || !email.trim()}>{t('Invite')}</button>
          {role === 'editor' && <label className="share-invite-limit">{t('AI request limit')}<input type="number" min={0} max={10000}
            step={1} value={inviteLimit} placeholder={t('No limit')} onChange={(event) => setInviteLimit(event.target.value)} /></label>}
        </form>
        <p className="share-roles-help">{t('Viewers can read. Editors can send messages and use your AI allowance.')}</p>
        <section className="share-section">
          <h3>{t('People with access')}</h3>
          <div className="share-person"><ShareAvatar name={settings.owner.name} picture={settings.owner.picture} /><strong>{settings.owner.name}</strong><small>{t('Owner')}</small></div>
          {settings.collaborators.map((entry) => <CollaboratorRow key={entry.email} entry={entry} busy={busy}
            change={(value) => change('PUT', { email: entry.email, ...value })}
            remove={() => change('DELETE', { email: entry.email })} />)}
        </section>
        <section className="share-section">
          <h3>{t('General access')}</h3>
          <div className="share-link-row">
            {settings.mode === 'anyone' ? <Globe size={18} aria-hidden="true" /> : <LockKeyhole size={18} aria-hidden="true" />}
            <label>{t('Sharing link')}
              <select aria-label={t('Sharing link')} value={settings.mode === 'off' ? 'restricted' : settings.mode} disabled={busy || !canShare}
                onChange={(event) => void change('PATCH', { mode: event.target.value as ShareMode })}>
                <option value="restricted">{t('Restricted')}</option>
                <option value="anyone">{t('Anyone with the link')}</option>
              </select>
            </label>
          </div>
          <p>{t(settings.mode === 'anyone' ? 'Anyone with this link can view the conversation without signing in.'
            : 'Only invited people and the owner can open a restricted link.')}</p>
          <div className="context-actions">
            {settings.token ? <>
              <button className="workspace-action" type="button" onClick={() => void copyLink()}><Link2 size={15} />{t('Copy link')}</button>
              <button className="workspace-action" type="button" disabled={busy} onClick={() => void change('PATCH', { rotate: true })}>
                <RotateCw size={14} />{t('Regenerate link')}</button>
              <button className="workspace-action danger-action" type="button" disabled={busy}
                onClick={() => void change('PATCH', { mode: 'off' })}>{t('Disable link')}</button>
            </> : <button className="workspace-action" type="button" disabled={busy || !canShare}
              onClick={() => void change('PATCH', { mode: 'restricted' })}>{t('Create restricted link')}</button>}
          </div>
        </section>
        {settings.provider !== 'Gemma' && settings.shared && <label className="share-warning">
          <input type="checkbox" checked={settings.allowKey} disabled={busy} onChange={(event) => {
            void change('PATCH', { allowKey: event.target.checked });
          }} />
          <span>{t('Let editors generate using my personal API key. Their requests can incur charges on my provider account.')}</span>
        </label>}
      </> : !error && <p role="status">{t('Loading sharing settings…')}</p>}
      {notice && <p role="status">{t(notice)}</p>}
      {error && <p className="account-status" role="alert">{t(error)}</p>}
    </div>
  </dialog>;
}

function CollaboratorRow({ entry, busy, change, remove }: {
  entry: SharingState['collaborators'][number]; busy: boolean;
  change: (value: { role: typeof entry.role; requestLimit: number | null }) => Promise<boolean>;
  remove: () => Promise<boolean>;
}) {
  const t = useCopy();
  const [limit, setLimit] = useState(entry.requestLimit?.toString() ?? '');
  return <article className="share-collaborator">
    <div className="share-person">
      <ShareAvatar name={entry.name ?? entry.email} picture={entry.picture} />
      <span><strong>{entry.name || entry.email}</strong>{entry.name && <small>{entry.email}</small>}</span>
      <select aria-label={`${t('Permission')} · ${entry.email}`} value={entry.role} disabled={busy || entry.status !== 'approved'} onChange={(event) => {
          void change({ role: event.target.value as typeof entry.role, requestLimit: entry.requestLimit });
        }}>
          <option value="viewer">{t('Viewer')}</option><option value="editor">{t('Editor')}</option>
      </select>
    </div>
    <div className="context-actions">
      {entry.role === 'editor' && <form className="share-limit" onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void change({ role: entry.role, requestLimit: limit === '' ? null : Number(limit) });
      }}>
        <label>{t('AI request limit')}<input type="number" min={0} max={10000} step={1} value={limit}
          onChange={(event) => setLimit(event.target.value)} placeholder={t('No limit')} disabled={busy} /></label>
        <button className="workspace-action" type="submit" disabled={busy || (limit === '' ? null : Number(limit)) === entry.requestLimit}>{t('Save limit')}</button>
      </form>}
      <small>{entry.requests} {t('AI requests used')}</small>
      <button className="workspace-action danger-action" type="button" disabled={busy} onClick={() => void remove()}>{t('Remove access')}</button>
    </div>
  </article>;
}
