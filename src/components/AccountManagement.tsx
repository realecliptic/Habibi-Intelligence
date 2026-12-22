import { useEffect, useState } from 'react';
import { workspaceRequest } from '../useWorkspace';
import type { ManagedAccount, ModelUsage } from '../workspace-contract';
import { ModelUsageTable, UsageMeter } from './WorkspaceUsage';


export function AccountManagement() {
  const [data, setData] = useState<{ accounts: ManagedAccount[]; models: ModelUsage[]; places: number }>();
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

  async function manage(email: string, action: 'approve' | 'suspend' | 'remove' | 'clear-google-alert') {
    setBusy(true);
    setMessage('');
    try {
      await workspaceRequest('/admin/accounts', 'POST', { email, action });
      setConfirmRemove(undefined);
      if (action === 'approve') setEmail('');
      setMessage(action === 'approve' ? 'Access approved.' : action === 'suspend' ? 'Access suspended. Active sessions have ended.'
        : action === 'remove' ? 'Account removed.' : 'Google alert cleared.');
      setRefresh((value) => value + 1);
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  const members = data?.accounts.length ?? 0;
  return <>
    <div className="settings-group">
      <div className="settings-group-heading"><h3>Invite a member</h3>
        <p>Approve a Gmail or Google Workspace address. They can sign in with Google straight away.{data ? ` The workspace has ${data.places} places.` : ''}</p></div>
      <form className="settings-inline-form" onSubmit={(event) => {
        event.preventDefault();
        void manage(email, 'approve');
      }}>
        <label className="visually-hidden" htmlFor="approve-email">Google Account email</label>
        <input id="approve-email" type="email" value={email} autoComplete="off" required maxLength={254} placeholder="name@gmail.com"
          onChange={(event) => setEmail(event.target.value)} />
        <button className="workspace-action is-primary" disabled={busy} type="submit">Approve member</button>
      </form>
      {message && <p role="status" className="settings-status">{message}</p>}
    </div>
    <div className="settings-group">
      <div className="settings-group-heading"><h3>Members{data ? ` · ${members} of ${data.places}` : ''}</h3>
        <p>Open a member to see their usage, change their limits, or suspend their access.</p></div>
    {!data && (message
      ? <button className="workspace-action" onClick={() => { setMessage(''); setRefresh((value) => value + 1); }}>Retry loading accounts</button>
      : <p role="status">Loading accounts…</p>)}
    {data?.accounts.map((account) => (
      <details key={account.email} className="managed-account">
        <summary><strong>{account.displayName ?? account.email}</strong>
          <span className="settings-badge">{account.role === 'admin' ? 'Admin' : 'Member'}</span>
          <span className={`settings-badge is-${account.status}`}>{account.status === 'approved' ? 'Active' : account.status[0].toUpperCase() + account.status.slice(1)}</span>
          {account.googleAlert && <span className="settings-badge is-suspended">{account.googleAlert === 'restricted' ? 'Google sign-in paused' : 'Check activity'}</span>}</summary>
        <p className="managed-account-email">{account.displayName ? account.email + ' · ' : ''}{account.linked ? 'Google Account linked' : 'Awaiting first sign-in'}</p>
        {account.lastSignIn && <p>Last sign-in {new Date(account.lastSignIn * 1000).toLocaleDateString()}</p>}
        {account.googleAlert && <>
          <p>{account.googleAlert === 'restricted'
            ? 'Google reported this Google Account as disabled, so it can’t sign in here. This ends by itself when Google says the account is back. Clear it only if you’ve confirmed the member has recovered the account.'
            : 'Google disabled this Google Account for suspected bulk or automated use. Look over the member’s usage, then clear this note.'}</p>
          <button className="workspace-action" disabled={busy} onClick={() => { void manage(account.email, 'clear-google-alert'); }}>
            {account.googleAlert === 'restricted' ? 'Allow Google sign-in again' : 'Clear note'}</button>
        </>}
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
        {account.usage.some((row) => row.monthly > 0) && <div className="member-usage">{account.usage.filter((row) => row.monthly > 0).map((row) => (
          <div key={row.provider} className="member-usage-row"><strong>{row.provider}</strong>
            <UsageMeter label="Today" used={row.daily} limit={row.dailyLimit} />
            <UsageMeter label="This month" used={row.monthly} limit={row.monthlyLimit} />
          </div>
        ))}</div>}
        {account.linked && <MemberQuota account={account} onSave={() => setRefresh((value) => value + 1)} />}
      </details>
    ))}
    </div>
    {data?.models.length ? <div className="settings-group">
      <div className="settings-group-heading"><h3>Workspace model activity this month</h3><p>Everyone’s requests combined.</p></div>
      <ModelUsageTable rows={data.models} />
    </div> : null}
  </>;
}

function MemberQuota({ account, onSave }: { account: ManagedAccount; onSave: () => void }) {
  // The other providers run on the member's own API key, so only Gemma has a limit to set.
  const provider = 'Gemma';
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

  return <form className="member-quota" onSubmit={(event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void save({ daily: Number(values.get('daily')), monthly: Number(values.get('monthly')) });
  }}>
    <div className="account-actions" key={`${override?.daily}/${override?.monthly}`}>
      <label>Gemma daily limit<input name="daily" type="number" min="0" max="1000" required defaultValue={override?.daily ?? usage?.dailyLimit ?? undefined} /></label>
      <label>Gemma monthly limit<input name="monthly" type="number" min="0" max="10000" required defaultValue={override?.monthly ?? usage?.monthlyLimit ?? undefined} /></label>
    </div>
    <div className="account-actions">
      <button className="workspace-action is-primary" disabled={busy} type="submit">Save account limits</button>
      {override && <button className="workspace-action" disabled={busy} type="button" onClick={() => { void save({ reset: true }); }}>Restore defaults</button>}
    </div>
    {message && <p role="status">{message}</p>}
  </form>;
}
