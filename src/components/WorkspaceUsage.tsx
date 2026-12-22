import { FLUX_NAME } from '../flux-contract';
import { Activity, Check, Images } from '../icons';
import { useEffect, useState } from 'react';
import { fetchUsage, workspaceRequest, type WorkspaceMode } from '../useWorkspace';
import type { ModelUsage, SaveProvider, UsageRow } from '../workspace-contract';
import { models as providerModels } from '../design';
import { useCopy } from '../workspace-language';
import { ProviderMark } from './ModelPicker';

interface Limit {
  provider: SaveProvider;
  perMinute: number;
  daily: number;
  monthly: number;
  globalMonthly: number;
}

const fields = [
  { key: 'perMinute', label: 'Per minute', hint: 'Each member', max: 60 },
  { key: 'daily', label: 'Per day', hint: 'Each member', max: 1000 },
  { key: 'monthly', label: 'Per month', hint: 'Each member', max: 10000 },
  { key: 'globalMonthly', label: 'Workspace per month', hint: 'Everyone combined', max: 100000 },
] as const;

const count = new Intl.NumberFormat('en-GB');

/** Friendly names for the model IDs the backend records. Unknown IDs fall back to the raw value. */
const modelNames: Record<string, string> = {
  '@cf/google/gemma-4-26b-a4b-it': 'Gemma 4',
  '@cf/black-forest-labs/flux-2-klein-4b': 'FLUX.2 Klein 4B',
  '@cf/black-forest-labs/flux-1-schnell': 'FLUX.1 Schnell',
};

export function modelLabel(row: Pick<ModelUsage, 'model' | 'provider'>) {
  if (!row.model) return row.provider;
  return modelNames[row.model] ?? row.model;
}

const providerInfo = (provider: SaveProvider) => providerModels.find(({ name }) => name === provider);

export function UsageMeter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  if (limit === null) return <div className="usage-meter">
    <div className="usage-meter-copy"><span>{label}</span><strong>{count.format(used)}</strong></div>
  </div>;
  const share = limit > 0 ? Math.min(1, used / limit) : 0;
  const level = share >= 0.9 ? ' is-high' : share >= 0.7 ? ' is-warm' : '';
  return <div className={`usage-meter${level}`}>
    <div className="usage-meter-copy"><span>{label}</span><strong>{count.format(used)}<small> / {count.format(limit)}</small></strong></div>
    <div className="usage-meter-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)}>
      <i style={{ width: `${share * 100}%` }} />
    </div>
  </div>;
}

export function ModelUsageTable({ rows }: { rows: ModelUsage[] }) {
  const t = useCopy();
  if (!rows.length) return null;
  return <div className="settings-table-wrap">
    <table className="settings-table">
      <thead><tr><th scope="col">{t('Model')}</th><th scope="col">{t('Requests')}</th><th scope="col">{t('Tokens')}</th><th scope="col">{t('Errors')}</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.provider + '/' + row.model}>
        <th scope="row"><span className="settings-table-name">{modelLabel(row)}</span>
          {row.model && modelNames[row.model] && <small>{row.model}</small>}</th>
        <td>{count.format(row.requests)}</td>
        <td>{row.tokens === null ? <span className="muted-dash" title={t('Not reported by this model')}>—</span> : count.format(row.tokens)}</td>
        <td className={row.errors ? 'has-errors' : undefined}>{count.format(row.errors)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export function WorkspaceUsage({ mode, admin }: { mode: WorkspaceMode; admin: boolean }) {
  const t = useCopy();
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
      <span><strong>{t('Usage unavailable')}</strong><small>{t('Sign in and connect to the workspace to view your usage.')}</small></span>
    </div>
  );
  if (failed) return <div className="settings-callout is-error" role="alert">
    <span>{t('Usage could not be loaded.')}</span>
    <button className="workspace-action" onClick={() => { setFailed(false); setRefresh((value) => value + 1); }}>{t('Retry')}</button>
  </div>;
  if (!rows.length) return <p className="settings-loading" role="status">{t('Loading usage…')}</p>;

  // Providers with activity or a key-backed allowance come first; untouched ones follow.
  const sorted = [...rows].sort((a, b) => b.monthly - a.monthly);
  return (
    <>
      <div className="settings-group">
        <div className="settings-group-heading"><h3>{t('Your allowance')}</h3><p>{t('Daily counts reset at midnight UTC. Monthly counts reset on the first of the month.')}</p></div>
        <div className="usage-cards">
          {sorted.map((row) => {
            const info = providerInfo(row.provider);
            return <article className="usage-card" key={row.provider}>
              <header>{info && <ProviderMark model={info} />}<strong>{info?.label ?? row.provider}</strong></header>
              <UsageMeter label={t('Today')} used={row.daily} limit={row.dailyLimit} />
              <UsageMeter label={t('This month')} used={row.monthly} limit={row.monthlyLimit} />
              <footer>
                {row.dailyLimit === null && <span>{t('Runs on your own API key, with no workspace limit.')}</span>}
                <span>{row.tokensThisMonth === null ? t('Tokens not reported') : `${count.format(row.tokensThisMonth)} ${t('tokens this month')}`}</span>
                {row.failuresThisMonth > 0 && <span className="has-errors">{row.failuresThisMonth} {t(row.failuresThisMonth === 1 ? 'failed request' : 'failed requests')}</span>}
              </footer>
            </article>;
          })}
          {images && <article className="usage-card">
            <header><span className="provider-mark gemma-mark" aria-hidden="true"><Images size={16} /></span><strong>{FLUX_NAME}</strong></header>
            <UsageMeter label={t('Images today')} used={images.requests} limit={images.limit} />
            <footer><span>{t('Image limits are set in Admin.')}</span></footer>
          </article>}
        </div>
      </div>
      {models.length > 0 && <div className="settings-group">
        <div className="settings-group-heading"><h3>{t('Model activity this month')}</h3><p>{t('Every request you made, grouped by the model that answered it.')}</p></div>
        <ModelUsageTable rows={models} />
      </div>}
      {admin && <ProviderLimits onSaved={() => setRefresh((value) => value + 1)} />}
    </>
  );
}

function ProviderLimits({ onSaved }: { onSaved: () => void }) {
  const [limits, setLimits] = useState<Limit[]>([]);
  const [saved, setSaved] = useState<Record<string, Limit>>({});
  const [status, setStatus] = useState<{ text: string; error?: boolean }>();
  const [busy, setBusy] = useState<SaveProvider>();

  useEffect(() => {
    const controller = new AbortController();
    void workspaceRequest<{ limits: Limit[] }>('/admin/limits', 'GET', undefined, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setLimits(result.limits);
        setSaved(Object.fromEntries(result.limits.map((limit) => [limit.provider, limit])));
      })
      .catch(() => { if (!controller.signal.aborted) setStatus({ text: 'Provider limits could not be loaded.', error: true }); });
    return () => controller.abort();
  }, []);

  async function save(limit: Limit) {
    setBusy(limit.provider);
    setStatus(undefined);
    try {
      await workspaceRequest('/admin/limits', 'PUT', limit);
      setSaved((current) => ({ ...current, [limit.provider]: limit }));
      setStatus({ text: limit.provider + ' limits saved.' });
      onSaved();
    } catch {
      setStatus({ text: 'Limits could not be saved. Each limit must be at least as large as the one before it: per minute, per day, per month, then workspace per month.', error: true });
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className="settings-group admin-limits">
      <div className="settings-group-heading">
        <h3>Provider limits <span className="settings-badge">Admin</span></h3>
        <p>How many requests each member can make, and the workspace’s combined monthly cap. Set a limit to 0 to block that provider. ChatGPT, Claude and Gemini run on each member’s own API key, so they have no limits here.</p>
      </div>
      <div className="settings-table-wrap">
        <table className="settings-table limits-table">
          <thead><tr>
            <th scope="col">Provider</th>
            {fields.map(({ key, label, hint }) => <th scope="col" key={key}>{label}<small>{hint}</small></th>)}
            <th scope="col"><span className="visually-hidden">Save</span></th>
          </tr></thead>
          <tbody>{limits.map((limit) => {
            const info = providerInfo(limit.provider);
            const original = saved[limit.provider];
            const changed = Boolean(original) && fields.some(({ key }) => original[key] !== limit[key]);
            const formId = 'limits-' + limit.provider;
            return <tr key={limit.provider}>
              <th scope="row"><span className="limits-provider">{info && <ProviderMark model={info} />}{info?.label ?? limit.provider}</span></th>
              {fields.map(({ key, label, max }) => <td key={key} data-label={label}>
                <input form={formId} aria-label={`${info?.label ?? limit.provider} ${label.toLowerCase()}`} required type="number" min={0} max={max}
                  inputMode="numeric" value={Number.isFinite(limit[key]) ? limit[key] : ''} disabled={busy === limit.provider}
                  onChange={(event) => {
                    const value = event.target.valueAsNumber;
                    setLimits((current) => current.map((item) => item.provider === limit.provider ? { ...item, [key]: value } : item));
                  }} />
              </td>)}
              <td className="limits-save">
                <form id={formId} onSubmit={(event) => { event.preventDefault(); void save(limit); }}>
                  <button className={`workspace-action${changed ? ' is-primary' : ''}`} type="submit" disabled={busy !== undefined || !changed}>
                    {!changed && original ? <><Check size={14} aria-hidden="true" />Saved</> : 'Save'}
                  </button>
                </form>
              </td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      {status && <p className={`settings-status${status.error ? ' is-error' : ''}`} role={status.error ? 'alert' : 'status'}>{status.text}</p>}
    </div>
  );
}
