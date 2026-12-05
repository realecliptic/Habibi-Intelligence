import { Activity, ArrowRight, CircleAlert, RefreshCw, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { models } from '../design';
import { workspaceRequest } from '../useWorkspace';
import type { AdminOverview, AdminProviderSummary, WorkspaceProviderState } from '../workspace-contract';
import { ProviderAvailability, ProviderMark } from './ModelPicker';

const formatCount = new Intl.NumberFormat();
const formatTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' });

export function AdminDashboard({ onProviderState, onSectionChange }: {
  onProviderState: (state: WorkspaceProviderState) => void;
  onSectionChange: (section: string) => void;
}) {
  const [data, setData] = useState<AdminOverview>();
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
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

  return <>
    <div className="admin-dashboard-toolbar">
      <p role="status">{loading ? 'Refreshing workspace status…' : data &&
        <>{error ? 'Last checked' : 'Backend reachable'} · <time dateTime={data.checkedAt}>{formatTime.format(new Date(data.checkedAt))}</time></>}</p>
      <button className="workspace-action" type="button" disabled={loading || busy} onClick={reload}>
        <RefreshCw size={14} aria-hidden="true" /> Refresh
      </button>
    </div>
    {error && <p className="account-status" role="alert">{error}</p>}
    {feedback && <p className="account-status" role="status">{feedback}</p>}
    {data && <>
      <dl className="admin-metrics">
        <div><dt><Activity size={15} aria-hidden="true" /> Requests today</dt>
          <dd>{formatCount.format(data.providers.reduce((sum, row) => sum + row.requestsToday, 0))}</dd></div>
        <div><dt><CircleAlert size={15} aria-hidden="true" /> Failed or stopped this month</dt>
          <dd>{formatCount.format(data.providers.reduce((sum, row) => sum + row.errorsThisMonth, 0))}</dd></div>
        <div><dt><Users size={15} aria-hidden="true" /> Registered accounts</dt>
          <dd>{data.accounts.registered}</dd><dd className="admin-metric-detail">{data.accounts.approved} approved · {data.accounts.suspended} suspended</dd></div>
      </dl>
      <div className="admin-dashboard-toolbar admin-provider-heading">
        <div><h3>Providers</h3><p>Daily and monthly totals use UTC.</p></div>
        <button type="button" className="workspace-action" onClick={() => onSectionChange('usage')}>
          Provider limits <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
      <ul className="admin-provider-list">
        {data.providers.map((row) => {
          const model = models.find(({ name }) => name === row.provider);
          if (!model) return null;
          const configured = row.state !== 'planned';
          const label = model.label ?? model.name;
          return <li key={row.provider}>
            <div className="admin-provider-identity">
              <ProviderMark model={model} />
              <span className="setting-row-copy"><strong>{label}</strong><small>{model.vendor}</small></span>
              <ProviderAvailability model={model} online={row.state === 'available'} paused={row.state === 'paused'} />
            </div>
            {(configured || row.requestsThisMonth > 0) && <dl className="admin-provider-metrics">
              <div><dt>Today</dt><dd>{formatCount.format(row.requestsToday)}</dd></div>
              <div><dt>This month</dt><dd>{formatCount.format(row.requestsThisMonth)}</dd></div>
              <div><dt>Failed or stopped</dt><dd>{formatCount.format(row.errorsThisMonth)}</dd></div>
              <div><dt>Reported tokens</dt><dd>{row.tokensThisMonth === null ? '—' : formatCount.format(row.tokensThisMonth)}</dd></div>
            </dl>}
            {configured && <>
              <p className="admin-provider-model">{row.models?.length ? row.models.map(({ id }) => id).join(', ') : 'Model information unavailable'}</p>
              <div className="admin-dashboard-toolbar">
                <p>{row.lastResult ? <>Latest request {row.lastResult.status === 'success' ? 'succeeded' : 'didn’t complete'} ·
                  {' '}<time dateTime={row.lastResult.timestamp}>{formatTime.format(new Date(row.lastResult.timestamp))}</time></> : 'No completed requests yet'}</p>
                <button className="workspace-action" type="button" disabled={busy || loading || Boolean(error)} onClick={() => void toggleProvider(row)}>
                  {row.state === 'available' ? `Pause ${label}` : `Resume ${label}`}
                </button>
              </div>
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
