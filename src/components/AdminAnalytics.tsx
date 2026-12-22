import { Download } from '../icons';
import { useState } from 'react';
import { models } from '../design';
import {
  ADMIN_ANALYTICS_DAYS, type AdminActivityRow, type AdminActivityTotals, type AdminProviderSummary, type SaveProvider,
} from '../workspace-contract';

const count = new Intl.NumberFormat();
const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });
const empty = (): AdminActivityTotals => ({ succeeded: 0, unsuccessful: 0, unfinalised: 0, unavailable: 0, metered: 0, tokens: null });
const requests = ({ succeeded, unsuccessful, unfinalised }: AdminActivityTotals) => succeeded + unsuccessful + unfinalised;
const providerName = (provider: SaveProvider) => models.find(({ name }) => name === provider)?.label ?? provider;

function add(total: AdminActivityTotals, row: AdminActivityTotals) {
  total.succeeded += row.succeeded;
  total.unsuccessful += row.unsuccessful;
  total.unfinalised += row.unfinalised;
  total.unavailable += row.unavailable;
  total.metered += row.metered;
  if (row.tokens !== null) total.tokens = (total.tokens ?? 0) + row.tokens;
}

function quota(used: number, limit: number, label: string) {
  return <div>
    <dt>{label}</dt>
    <dd><span>{count.format(used)} / {count.format(limit)}</span>
      {limit > 0 && <meter aria-label={label} value={Math.min(used, limit)} max={limit} />}</dd>
  </div>;
}

export function AdminAnalytics({ rows, checkedAt, providers }: {
  rows: AdminActivityRow[];
  checkedAt: string;
  providers: AdminProviderSummary[];
}) {
  const [range, setRange] = useState(14);
  const [provider, setProvider] = useState<SaveProvider | ''>('');
  const last = new Date(checkedAt);
  const lastDay = last.toISOString().slice(0, 10);
  const days = Array.from({ length: range }, (_, index) => {
    const day = new Date(last);
    day.setUTCDate(day.getUTCDate() - range + 1 + index);
    return day.toISOString().slice(0, 10);
  });
  const totals = empty();
  const byDay = new Map(days.map((day) => [day, empty()]));
  const byModel = new Map<string, { provider: SaveProvider; label: string; totals: AdminActivityTotals }>();
  for (const row of rows) {
    const day = byDay.get(row.day);
    if (!day || (provider && provider !== row.provider)) continue;
    add(day, row);
    add(totals, row);
    if (!requests(row)) continue;
    const key = JSON.stringify([row.provider, row.model]);
    let model = byModel.get(key);
    if (!model) {
      const modelName = providers.find((item) => item.provider === row.provider)?.models?.find(({ id }) => id === row.model)?.name;
      model = { provider: row.provider, label: modelName ?? row.model ?? 'Model not recorded', totals: empty() };
      byModel.set(key, model);
    }
    add(model.totals, row);
  }
  const modelRows = [...byModel].sort(([, a], [, b]) => requests(b.totals) - requests(a.totals));
  const peak = Math.max(1, ...Array.from(byDay.values(), requests));
  const finalised = totals.succeeded + totals.unsuccessful;
  const quotas = providers.filter((row) => (!provider || row.provider === provider) && row.state !== 'planned' && (row.sharedDailyLimit != null || row.sharedMonthlyLimit != null));
  const options = providers.filter((row) => row.state !== 'planned' || rows.some((item) => item.provider === row.provider));
  const csv = [
    'Date (UTC),Requests,Succeeded,Failed or stopped,Unfinalised,Unavailable events,Requests with token counts,Reported tokens',
    ...Array.from(byDay, ([day, row]) => [day, requests(row), row.succeeded, row.unsuccessful,
      row.unfinalised, row.unavailable, row.metered, row.tokens ?? ''].join(',')),
  ].join('\r\n');

  return <section className="admin-analytics" aria-labelledby="admin-analytics-title">
    <div className="admin-dashboard-toolbar admin-provider-heading">
      <div><h3 id="admin-analytics-title">Usage analytics</h3><p>Daily activity in UTC. Today’s counts are still accumulating.</p></div>
      <a className="workspace-action" download={`habibi-usage-${provider.toLowerCase() || 'all'}-${range}d-${lastDay}.csv`}
        href={'data:text/csv;charset=utf-8,' + encodeURIComponent(csv)}><Download size={14} aria-hidden="true" /> Export daily CSV</a>
    </div>
    <div className="admin-analytics-filters">
      <div><label htmlFor="admin-range">Date range</label><select id="admin-range" value={range} onChange={(event) => setRange(Number(event.target.value))}>
        {[7, 14, ADMIN_ANALYTICS_DAYS].map((days) => <option key={days} value={days}>Last {days} days</option>)}
      </select></div>
      <div><label htmlFor="admin-provider">Provider</label><select id="admin-provider" value={provider} onChange={(event) => setProvider(event.target.value as SaveProvider | '')}>
        <option value="">All providers</option>
        {options.map((row) => <option key={row.provider} value={row.provider}>{providerName(row.provider)}</option>)}
      </select></div>
    </div>
    <dl className="admin-metrics">
      <div><dt>Recorded requests</dt><dd>{count.format(requests(totals))}</dd>
        <dd className="admin-metric-detail">{count.format(totals.unfinalised)} unfinalised · {count.format(totals.unavailable)} unavailable events</dd></div>
      <div><dt>Success rate</dt><dd>{finalised ? percent.format(totals.succeeded / finalised) : '—'}</dd>
        <dd className="admin-metric-detail">{count.format(finalised)} finalised · {count.format(totals.unsuccessful)} failed or stopped</dd></div>
      <div><dt>Reported tokens</dt><dd>{totals.tokens === null ? '—' : count.format(totals.tokens)}</dd>
        <dd className="admin-metric-detail">{count.format(totals.metered)} requests with token counts</dd></div>
    </dl>
    {requests(totals) > 0 ? <div className="admin-activity-chart" aria-hidden="true">
      <div className="admin-chart-legend">
        <span className="chart-succeeded">Succeeded</span><span className="chart-unsuccessful">Failed or stopped</span>
        <span className="chart-unfinalised">Unfinalised</span>
      </div>
      <div className="admin-chart-bars">
        {Array.from(byDay, ([day, row]) => <div key={day} className="admin-chart-day"
          title={`${date.format(new Date(day))}: ${count.format(requests(row))} requests`}>
          <span className="chart-succeeded" style={{ height: `${row.succeeded / peak * 100}%` }} />
          <span className="chart-unsuccessful" style={{ height: `${row.unsuccessful / peak * 100}%` }} />
          <span className="chart-unfinalised" style={{ height: `${row.unfinalised / peak * 100}%` }} />
        </div>)}
      </div>
      <div className="admin-chart-dates"><span>{date.format(new Date(days[0]))}</span><span>{date.format(last)}</span></div>
    </div> : <p className="admin-analytics-note">No recorded requests for this selection.</p>}
    <details className="admin-daily-details">
      <summary>Daily activity breakdown</summary>
      <div className="admin-table-scroll" role="region" aria-label="Daily activity table" tabIndex={0}>
        <table className="admin-data-table">
          <thead><tr><th scope="col">Date (UTC)</th><th scope="col">Requests</th><th scope="col">Succeeded</th><th scope="col">Failed or stopped</th>
            <th scope="col">Unfinalised</th><th scope="col">Unavailable</th><th scope="col">Reported tokens</th></tr></thead>
          <tbody>{Array.from(byDay).reverse().map(([day, row]) => <tr key={day}>
            <th scope="row"><time dateTime={day}>{date.format(new Date(day))}</time></th>
            {[requests(row), row.succeeded, row.unsuccessful, row.unfinalised, row.unavailable, row.tokens].map((value, index) =>
              <td key={index}>{value === null ? '—' : count.format(value)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </details>
    {modelRows.length > 0 && <div className="admin-model-breakdown">
      <h4>Model breakdown</h4>
      <div className="admin-table-scroll" role="region" aria-label="Model breakdown table" tabIndex={0}>
        <table className="admin-data-table">
          <thead><tr><th scope="col">Model</th><th scope="col">Requests</th><th scope="col">Failed or stopped</th><th scope="col">Reported tokens</th></tr></thead>
          <tbody>{modelRows.map(([key, { provider, label, totals: row }]) => <tr key={key}>
            <th scope="row">{label}{label !== providerName(provider) && <small>{providerName(provider)}</small>}</th>
            <td>{count.format(requests(row))}</td><td>{count.format(row.unsuccessful)}</td>
            <td>{row.tokens === null ? '—' : count.format(row.tokens)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </div>}
    {quotas.length > 0 && <div className="admin-quota">
      <h4>Shared workspace limits</h4>
      {quotas.map((row) => <div className="admin-quota-provider" key={row.provider}>
        <strong>{providerName(row.provider)}</strong>
        <dl>{row.sharedDailyLimit != null && quota(row.requestsToday, row.sharedDailyLimit, 'Today (UTC)')}
          {row.sharedMonthlyLimit != null && quota(row.requestsThisMonth, row.sharedMonthlyLimit, 'This month (UTC)')}</dl>
      </div>)}
    </div>}
    <p className="admin-analytics-note">Counts include connectivity checks. Failed and stopped replies share an outcome. Unavailable provider events are counted separately. Token totals cover requests with provider-reported counts. For per-account totals, open Manage workspace access.</p>
  </section>;
}
