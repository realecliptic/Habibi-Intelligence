import { useEffect, useState } from 'react';
import { workspaceRequest } from '../useWorkspace';
import { SAVE_PROVIDERS, type ManagedAccount, type ModelUsage, type SaveProvider } from '../workspace-contract';

export function ModelActivity({ rows }: { rows: ModelUsage[] }) {
  return rows.length ? <ul className="model-activity">
    {rows.map((row) => <li key={row.provider + '/' + row.model}>
      <strong>{row.model ?? row.provider + ' (model unavailable)'}</strong>
      <span>{row.requests} requests · {row.tokens === null ? 'Token count unavailable' : row.tokens.toLocaleString() + ' reported tokens'} · {row.errors} errors</span>
    </li>)}
  </ul> : null;
}

export function AccountManagement() {
  const [data, setData] = useState<{ accounts: ManagedAccount[]; models: ModelUsage[] }>();
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [confirmRemove, setConfirmRemove] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    void workspaceRequest<typeof data>('/admin/accounts', 'GET', undefined, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setMessage('Accounts could not be loaded.'); });
    return () => controller.abort();
  }, [refresh]);

  async function manage(email: string, action: 'approve' | 'suspend' | 'remove') {
    setBusy(true);
    setMessage('');
    try {
      await workspaceRequest('/admin/accounts', 'POST', { email, action });
      setConfirmRemove(undefined);
      if (action === 'approve') setEmail('');
      setMessage(action === 'approve' ? 'Access approved.' : action === 'suspend' ? 'Access suspended. Active sessions have ended.' : 'Account removed.');
      setRefresh((value) => value + 1);
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  return <>
    <form className="account-approval" onSubmit={(event) => {
      event.preventDefault();
      void manage(email, 'approve');
    }}>
      <label>Google Account email<input type="email" value={email} autoComplete="off" required maxLength={254}
        onChange={(event) => setEmail(event.target.value)} /></label>
      <button className="workspace-action" disabled={busy} type="submit">Approve member</button>
    </form>
    {message && <p role="status" className="account-status">{message}</p>}
    {!data && (message
      ? <button className="workspace-action" onClick={() => { setMessage(''); setRefresh((value) => value + 1); }}>Retry loading accounts</button>
      : <p role="status">Loading accounts…</p>)}
    {data?.accounts.map((account) => (
      <details key={account.email} className="managed-account">
        <summary><strong>{account.displayName ?? account.email}</strong> <span>{account.role} · {account.status}</span></summary>
        <p className="managed-account-email">{account.displayName ? account.email + ' · ' : ''}{account.linked ? 'Google Account linked' : 'Awaiting first sign-in'}</p>
        {account.lastSignIn && <p>Last sign-in {new Date(account.lastSignIn * 1000).toLocaleDateString()}</p>}
        {account.role === 'member' && <>
          <div className="account-actions">
            {account.status === 'suspended'
              ? <button className="workspace-action" disabled={busy} onClick={() => { void manage(account.email, 'approve'); }}>Restore access</button>
              : <button className="workspace-action" disabled={busy} onClick={() => { void manage(account.email, 'suspend'); }}>Suspend access</button>}
            <button className="workspace-action danger-action" disabled={busy} onClick={() => {
              if (confirmRemove === account.email) void manage(account.email, 'remove');
              else setConfirmRemove(account.email);
            }}>{confirmRemove === account.email ? 'Confirm removal' : 'Remove account'}</button>
            {confirmRemove === account.email && <button className="workspace-action" disabled={busy} onClick={() => setConfirmRemove(undefined)}>Cancel</button>}
          </div>
          {confirmRemove === account.email && <p>This deletes the member’s saved conversations and revokes every session.</p>}
        </>}
        {account.usage.length > 0 && <ul className="model-activity">{account.usage.map((row) => (
          <li key={row.provider}><strong>{row.provider}</strong>
            <span>{row.daily}/{row.dailyLimit} today · {row.monthly}/{row.monthlyLimit} this month</span>
          </li>
        ))}</ul>}
        {account.linked && <MemberQuota account={account} onSave={() => setRefresh((value) => value + 1)} />}
      </details>
    ))}
    {data?.models.length ? <><h3 className="account-subtitle">Shared model usage this month</h3><ModelActivity rows={data.models} /></> : null}
  </>;
}

function MemberQuota({ account, onSave }: { account: ManagedAccount; onSave: () => void }) {
  const [provider, setProvider] = useState<SaveProvider>('Gemma');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const override = account.limits.find((row) => row.provider === provider);
  const usage = account.usage.find((row) => row.provider === provider);

  async function save(changes: { daily: number; monthly: number } | { reset: true }) {
    setBusy(true);
    setMessage('');
    try {
      await workspaceRequest('/admin/accounts/limits', 'PUT', { email: account.email, provider, ...changes });
      setMessage('Limits updated.');
      onSave();
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  return <form className="account-approval member-quota" onSubmit={(event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void save({ daily: Number(values.get('daily')), monthly: Number(values.get('monthly')) });
  }}>
    <label>Provider<select value={provider} onChange={(event) => setProvider(event.target.value as SaveProvider)}>
      {SAVE_PROVIDERS.map((item) => <option key={item}>{item}</option>)}
    </select></label>
    <div className="account-actions" key={`${provider}/${override?.daily}/${override?.monthly}`}>
      <label>Daily limit<input name="daily" type="number" min="0" max="1000" required defaultValue={override?.daily ?? usage?.dailyLimit} /></label>
      <label>Monthly limit<input name="monthly" type="number" min="0" max="10000" required defaultValue={override?.monthly ?? usage?.monthlyLimit} /></label>
    </div>
    <div className="account-actions">
      <button className="workspace-action" disabled={busy} type="submit">Save account limits</button>
      {override && <button className="workspace-action" disabled={busy} type="button" onClick={() => { void save({ reset: true }); }}>Restore defaults</button>}
    </div>
    {message && <p role="status">{message}</p>}
  </form>;
}
