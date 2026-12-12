import { FLUX_NAME } from '../flux-contract';
import { Activity } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchUsage, workspaceRequest, type WorkspaceMode } from '../useWorkspace';
import type { ModelUsage, SaveProvider, UsageRow } from '../workspace-contract';

import { ModelActivity } from './AccountManagement';

interface Limit {
  provider: SaveProvider;
  perMinute: number;
  daily: number;
  monthly: number;
  globalMonthly: number;
}

const fields = [
  { key: 'perMinute', label: 'Per user per minute', max: 60 },
  { key: 'daily', label: 'Per user per day', max: 1000 },
  { key: 'monthly', label: 'Per user per month', max: 10000 },
  { key: 'globalMonthly', label: 'Total per month', max: 100000 },
] as const;

export function WorkspaceUsage({ mode, admin }: { mode: WorkspaceMode; admin: boolean }) {
  const [rows, setRows] = useState<UsageRow[]>([]);
  const [models, setModels] = useState<ModelUsage[]>([]);
  const [images, setImages] = useState<{ requests: number; limit: number }>();
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (mode !== 'ready') return;
    const controller = new AbortController();
    void fetchUsage(controller.signal).then((result) => {
      if (!controller.signal.aborted) { setRows(result.usage); setModels(result.models); setImages(result.imageUsage); }
    }, () => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [mode, refresh]);

  if (mode !== 'ready') return (
    <div className="empty-setting">
      <Activity size={17} />
      <span><strong>Usage unavailable</strong><small>Sign in and connect to the workspace to view your usage.</small></span>
    </div>
  );
  return (
    <>
      {failed ? <p role="alert">Usage could not be loaded. <button className="workspace-action"
        onClick={() => { setFailed(false); setRefresh((value) => value + 1); }}>Retry</button></p>
        : rows.length === 0 ? <p role="status">Loading usage…</p> : rows.map((row) => (
          <div className="setting-row usage-row" key={row.provider}>
            <div className="setting-row-copy">
              <strong>{row.provider}</strong>
              <small>{row.daily} of {row.dailyLimit} today · {row.monthly} of {row.monthlyLimit} this month</small>
              <small>{row.tokensThisMonth === null ? 'Token count unavailable' : row.tokensThisMonth.toLocaleString() + ' reported tokens'} · {row.failuresThisMonth} failed or unavailable requests this month</small>
            </div>
          </div>
        ))}
      {images && <div className="setting-row usage-row"><div className="setting-row-copy">
        <strong>{FLUX_NAME}</strong><small>{images.requests} of {images.limit} image requests today</small>
      </div></div>}
      {models.length > 0 && <><h3 className="account-subtitle">Model usage this month</h3><ModelActivity rows={models} /></>}
      {admin && <ProviderLimits onSaved={() => setRefresh((value) => value + 1)} />}
    </>
  );
}

function ProviderLimits({ onSaved }: { onSaved: () => void }) {
  const [limits, setLimits] = useState<Limit[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void workspaceRequest<{ limits: Limit[] }>('/admin/limits', 'GET', undefined, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setLimits(result.limits); })
      .catch(() => { if (!controller.signal.aborted) setStatus('Provider limits could not be loaded.'); });
    return () => controller.abort();
  }, []);

  async function save(limit: Limit) {
    setBusy(true);
    try {
      await workspaceRequest('/admin/limits', 'PUT', limit);
      setStatus(limit.provider + ' limits saved.');
      onSaved();
    } catch {
      setStatus('Limits could not be saved. Check that the minute, daily, monthly and total limits are in increasing order.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-limits">
      <h3>Provider limits</h3>
      {limits.map((limit) => (
        <form key={limit.provider} onSubmit={(event) => { event.preventDefault(); void save(limit); }}>
          <fieldset disabled={busy}>
            <legend>{limit.provider}</legend>
            {fields.map(({ key, label, max }) => (
              <label key={key}>{label}
                <input required type="number" min={0} max={max} defaultValue={limit[key]} onChange={(event) => {
                  const value = event.target.valueAsNumber;
                  setLimits((current) => current.map((item) => item.provider === limit.provider ? { ...item, [key]: value } : item));
                }} />
              </label>
            ))}
            <button className="workspace-action" type="submit">Save {limit.provider} limits</button>
          </fieldset>
        </form>
      ))}
      {status && <p role="status">{status}</p>}
    </div>
  );
}
