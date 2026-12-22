import { Activity, ArrowRight, CircleAlert, RefreshCw, Users } from '../icons';
import { useEffect, useState } from 'react';
import { models } from '../design';
import { WorkspaceRequestError, workspaceRequest } from '../useWorkspace';
import { PROVIDER_CHECK_PATH, type AdminOverview, type AdminProviderSummary, type ProviderCheck,
  type SaveProvider, type WorkspaceProviderState } from '../workspace-contract';
import { ProviderAvailability, ProviderMark } from './ModelPicker';
import { ImageAdmin } from './ImageAdmin';
import { AdminAnalytics } from './AdminAnalytics';
import { WebSearchAdmin } from './WebSearchAdmin';
import { ProtectionAdmin } from './ProtectionAdmin';
import { ServiceAnnouncements } from './ServiceAnnouncements';

const formatCount = new Intl.NumberFormat();
const formatTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' });
const checkErrors: Record<string, string> = {
  provider_paused: 'Resume the provider before running a connectivity check.',
  provider_rate_limited: 'The provider reached a request limit. Try again later.',
  provider_quota_reached: 'Your AI quota is exhausted. The check could not run.',
  provider_daily_allowance: 'The workspace’s daily AI allowance is exhausted. Try again after midnight UTC.',
  sign_in_required: 'Your session has ended. Sign in again to run the check.',
};

export function AdminDashboard({ onProviderState, onSectionChange, canCheckProviders, canManageModels }: {
  onProviderState: (state: WorkspaceProviderState) => void;
  onSectionChange: (section: string) => void;
  canCheckProviders: boolean;
  canManageModels: boolean;
}) {
  const [data, setData] = useState<AdminOverview>();
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState<SaveProvider>();
  const [checks, setChecks] = useState<Partial<Record<SaveProvider, ProviderCheck>>>({});
  const [checkError, setCheckError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void workspaceRequest<AdminOverview>('/admin/overview', 'GET', undefined, controller.signal)
      .then((overview) => { if (!controller.signal.aborted) setData(overview); })
      .catch(() => { if (!controller.signal.aborted) setError('The overview could not be refreshed.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh]);

  function reload() {
    setLoading(true);
    setError('');
    setRefresh((value) => value + 1);
  }

  async function toggleProvider({ provider, state }: AdminProviderSummary) {
    const paused = state === 'available';
    setBusy(true);
    setFeedback('');
    setError('');
    try {
      onProviderState(await workspaceRequest<WorkspaceProviderState>('/admin/providers', 'PUT', { provider, paused }));
      setFeedback(paused ? `${provider} is paused. Requests already sent may finish.` : `${provider} is accepting requests.`);
      reload();
    } catch {
      setError(`Could not ${paused ? 'pause' : 'resume'} ${provider}. Refresh before trying again.`);
    } finally {
      setBusy(false);
    }
  }

  async function checkConnection(provider: SaveProvider) {
    setChecking(provider);
    setCheckError('');
    try {
      const result = await workspaceRequest<ProviderCheck>(PROVIDER_CHECK_PATH, 'POST', { provider });
      setChecks((previous) => ({ ...previous, [provider]: result }));
      reload();
    } catch (error) {
      const code = error instanceof WorkspaceRequestError ? error.code : '';
      setCheckError(checkErrors[code] ?? 'The connectivity check could not be completed. Try again.');
    } finally {
      setChecking(undefined);
    }
  }

  async function changeModel(provider: SaveProvider, model: string) {
    setBusy(true);
    setFeedback('');
    setError('');
    try {
      await workspaceRequest('/admin/providers/model', 'PUT', { provider, model });
      setChecks((previous) => ({ ...previous, [provider]: undefined }));
      setFeedback('Model saved. New replies and connectivity checks will use it.');
      reload();
    } catch {
      setError('The model could not be saved. Refresh and check which models are available.');
    } finally {
      setBusy(false);
    }
  }

  const controlsBusy = loading || busy || Boolean(checking);

  return <>
    <div className="admin-dashboard-toolbar">
      <p role="status">{loading ? 'Refreshing workspace status…' : data &&
        <>{error ? 'Last checked' : 'Backend reachable'} · <time dateTime={data.checkedAt}>{formatTime.format(new Date(data.checkedAt))}</time></>}</p>
      <button className="workspace-action" type="button" disabled={controlsBusy} onClick={reload}>
        <RefreshCw size={14} aria-hidden="true" /> Refresh
      </button>
    </div>
    {error && <p className="account-status" role="alert">{error}</p>}
    {feedback && <p className="account-status" role="status">{feedback}</p>}
    {data && <>
      <dl className="admin-metrics">
        <div><dt><Activity size={15} aria-hidden="true" /> Requests today</dt>
          <dd>{formatCount.format(data.providers.reduce((sum, row) => sum + row.requestsToday, data.images?.today ?? 0))}</dd></div>
        <div><dt><CircleAlert size={15} aria-hidden="true" /> Failed or stopped this month</dt>
          <dd>{formatCount.format(data.providers.reduce((sum, row) => sum + row.errorsThisMonth, data.images?.failed ?? 0))}</dd></div>
        <div><dt><Users size={15} aria-hidden="true" /> Registered accounts</dt>
          <dd>{data.accounts.registered}</dd><dd className="admin-metric-detail">{data.accounts.approved} approved · {data.accounts.suspended} suspended</dd></div>
      </dl>
      {data.images && <ImageAdmin key={data.checkedAt} images={data.images} onSaved={(settings) => {
        onProviderState({ imageGeneration: settings.configured && settings.personal });
        reload();
      }} />}
      {data.webSearch && <WebSearchAdmin key={data.checkedAt} analytics={data.webSearch} />}
      {data.protection && <ProtectionAdmin overview={data.protection} />}
      <ServiceAnnouncements admin />
      {data.activity && <AdminAnalytics rows={data.activity} checkedAt={data.checkedAt} providers={data.providers} />}
      <div className="admin-dashboard-toolbar admin-provider-heading">
        <div><h3>Providers</h3><p>Daily and monthly totals use UTC. {canCheckProviders && 'A connectivity check uses one AI request.'}</p></div>
        <button type="button" className="workspace-action" onClick={() => onSectionChange('usage')}>
          Provider limits <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
      {checkError && <p className="account-status" role="alert">{checkError}</p>}
      <ul className="admin-provider-list">
        {data.providers.map((row) => {
          const model = models.find(({ name }) => name === row.provider);
          if (!model) return null;
          const configured = row.state !== 'planned';
          const label = model.label ?? model.name;
          const check = checks[row.provider];
          const choices = row.models ?? [];
          const selected = choices.find(({ id }) => id === (row.selectedModel ?? choices[0]?.id));
          return <li key={row.provider}>
            <div className="admin-provider-identity">
              <ProviderMark model={model} />
              <span className="setting-row-copy"><strong>{label}</strong><small>{model.vendor}</small></span>
              {row.personal ? <span className="availability provider-status">{row.state === 'paused' ? 'Paused' : 'Personal API keys'}</span>
                : <ProviderAvailability model={model} online={row.state === 'available'} paused={row.state === 'paused'} />}
            </div>
            {(configured || row.requestsThisMonth > 0) && <dl className="admin-provider-metrics">
              <div><dt>Today</dt><dd>{formatCount.format(row.requestsToday)}</dd></div>
              <div><dt>This month</dt><dd>{formatCount.format(row.requestsThisMonth)}</dd></div>
              <div><dt>Failed or stopped</dt><dd>{formatCount.format(row.errorsThisMonth)}</dd></div>
              <div><dt>Reported tokens</dt><dd>{row.tokensThisMonth === null ? '—' : formatCount.format(row.tokensThisMonth)}</dd></div>
            </dl>}
            {configured && <>
              {!row.personal && <p className="admin-provider-model">{selected?.id ?? 'Model information unavailable'}</p>}
              {canManageModels && choices.length > 1 && <form className="admin-provider-actions admin-model-form" key={selected?.id}
                onSubmit={(event) => {
                  event.preventDefault();
                  const modelId = new FormData(event.currentTarget).get('model');
                  if (typeof modelId === 'string' && modelId !== selected?.id) void changeModel(row.provider, modelId);
                }}>
                <label>Default model for {label}
                  <select name="model" defaultValue={selected?.id} disabled={controlsBusy || Boolean(error)}>
                    {choices.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </select>
                </label>
                <button className="workspace-action" type="submit" disabled={controlsBusy || Boolean(error)}>Save model</button>
              </form>}
              <div className="admin-dashboard-toolbar">
                <p>{row.lastResult ? <>Latest request {row.lastResult.status === 'success' ? 'succeeded' : 'didn’t complete'} ·
                  {' '}<time dateTime={row.lastResult.timestamp}>{formatTime.format(new Date(row.lastResult.timestamp))}</time></> : 'No completed requests yet'}</p>
                <div className="admin-provider-actions">
                  {canCheckProviders && !row.personal && <button className="workspace-action" type="button" aria-label={`Check ${label} connection`}
                    disabled={controlsBusy || row.state !== 'available' || Boolean(error)} onClick={() => void checkConnection(row.provider)}>
                    {checking === row.provider ? 'Checking…' : 'Check connection'}
                  </button>}
                  <button className="workspace-action" type="button" disabled={controlsBusy || Boolean(error)} onClick={() => void toggleProvider(row)}>
                    {row.state === 'available' ? `Pause ${label}` : `Resume ${label}`}
                  </button>
                </div>
              </div>
              {check && <p className="account-status" role="status">
                {check.status === 'connected' ? `Connected in ${formatCount.format(check.elapsedMs)} ms` : 'The provider did not return a usable reply'}
                {' · '}<time dateTime={check.checkedAt}>{formatTime.format(new Date(check.checkedAt))}</time>
              </p>}
            </>}
          </li>;
        })}
      </ul>
      <button className="workspace-action" type="button" onClick={() => onSectionChange('management')}>
        Manage workspace access <ArrowRight size={14} aria-hidden="true" />
      </button>
    </>}
  </>;
}
