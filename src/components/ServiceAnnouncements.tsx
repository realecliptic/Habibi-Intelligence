import { Megaphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NOTIFICATIONS_PATH } from '../notification-contract';
import { workspaceRequest } from '../useWorkspace';

type Announcement = { kind: 'service' | 'updates'; message: string; published: number };

export function ServiceAnnouncements({ admin = false }: { admin?: boolean }) {
  const [rows, setRows] = useState<Announcement[]>([]);
  const [message, setMessage] = useState('');
  const [kind, setKind] = useState<Announcement['kind']>('service');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const path = NOTIFICATIONS_PATH + '/announcements';
  useEffect(() => {
    const controller = new AbortController();
    void workspaceRequest<Announcement[]>(path, 'GET', undefined, controller.signal).then(setRows).catch(() => undefined);
    return () => controller.abort();
  }, [path]);
  if (!admin && !rows.length) return null;
  return <section className="admin-analytics">
    <h3><Megaphone size={18} aria-hidden="true" /> Service announcements</h3>
    {admin && <form className="device-vault-form" onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      setStatus('');
      try {
        setRows(await workspaceRequest<Announcement[]>(path, 'POST', { kind, message }));
        setMessage('');
        setStatus('Announcement published. Eligible devices will be notified.');
      } catch { setStatus('Could not publish the announcement. Check your access or try again later.'); }
      finally { setBusy(false); }
    }}>
      <label>Category <select value={kind} onChange={(event) => setKind(event.target.value === 'updates' ? 'updates' : 'service')}>
        <option value="service">Important service notice</option><option value="updates">Feature or application update</option>
      </select></label>
      <label>Announcement <input value={message} required maxLength={280} onChange={(event) => setMessage(event.target.value)} /></label>
      <button className="workspace-action is-primary" disabled={busy || !message.trim()}>Publish and notify</button>
      {status && <p role="status">{status}</p>}
    </form>}
    {Boolean(rows.length) && <ul className="settings-updates">
      {rows.map((row, index) => <li key={row.published + ':' + index}><p>{row.message}</p>
        <small>{new Date(row.published).toLocaleDateString()}</small></li>)}
    </ul>}
  </section>;
}
