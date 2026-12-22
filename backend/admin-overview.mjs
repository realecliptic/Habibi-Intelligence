import { FLUX_USAGE_PROVIDER } from '../src/flux-contract.ts';
import { adapters } from './provider-contract.ts';
import { ADMIN_ANALYTICS_DAYS, KEY_PROVIDERS } from '../src/workspace-contract.ts';
import { hasWorkspaceLimits, periods, providerDailyAllowance } from './usage.mjs';
import { providerModels } from './provider-models.mjs';

export async function adminOverview(db) {
  const { day, month, iso } = periods();
  const start = new Date(day);
  start.setUTCDate(start.getUTCDate() - ADMIN_ANALYTICS_DAYS + 1);
  // Select only aggregated usage fields. Conversation and identity tables are never joined here.
  const activity = db.prepare(`
    SELECT substr(u.timestamp, 1, 10) AS day, u.provider, u.model,
      count(CASE WHEN u.status = 'success' THEN 1 END) AS succeeded,
      count(CASE WHEN u.status = 'error' THEN 1 END) AS unsuccessful,
      count(CASE WHEN u.status = 'reserved' THEN 1 END) AS unfinalised,
      count(CASE WHEN u.status = 'disabled' THEN 1 END) AS unavailable,
      count(CASE WHEN u.tokens_known = 1 THEN 1 END) AS metered,
      sum(CASE WHEN u.tokens_known = 1 THEN u.tokens END) AS tokens
    FROM provider_limits p JOIN usage u ON u.provider = p.provider
      AND u.timestamp >= ? AND u.timestamp <= ? AND p.provider <> ?
    GROUP BY day, u.provider, u.model ORDER BY day, u.provider, u.model
  `).all(start.toISOString(), iso, FLUX_USAGE_PROVIDER);
  const accounts = db.prepare(`
    SELECT (SELECT count(*) FROM google_accounts) AS registered,
      count(CASE WHEN status = 'approved' THEN 1 END) AS approved,
      count(CASE WHEN status = 'suspended' THEN 1 END) AS suspended
    FROM google_allowlist
  `).get();
  const summaries = db.prepare(`
    SELECT p.provider, p.paused, p.globalMonthly AS sharedMonthlyLimit,
      count(CASE WHEN u.timestamp >= $day THEN 1 END) AS requestsToday,
      count(u.id) AS requestsThisMonth,
      count(CASE WHEN u.status = 'error' THEN 1 END) AS errorsThisMonth,
      sum(CASE WHEN u.tokens_known = 1 THEN u.tokens END) AS tokensThisMonth
    FROM provider_limits p
    LEFT JOIN usage u ON u.provider = p.provider AND u.timestamp >= $month AND u.status <> 'disabled'
    WHERE p.provider <> $flux GROUP BY p.provider ORDER BY p.provider
  `).all({ day, month, flux: FLUX_USAGE_PROVIDER });
  const lastResult = db.prepare(`
    SELECT timestamp, status FROM usage
    WHERE provider = ? AND status IN ('success', 'error') ORDER BY timestamp DESC, id DESC LIMIT 1
  `);
  const rows = summaries.map(({ paused, ...summary }) => {
    const adapter = adapters.get(summary.provider);
    const personal = !adapter && KEY_PROVIDERS.includes(summary.provider);
    return { ...summary, sharedMonthlyLimit: hasWorkspaceLimits(summary.provider) ? summary.sharedMonthlyLimit : null, sharedDailyLimit: providerDailyAllowance(summary.provider),
      configured: Boolean(adapter || personal), personal, state: !adapter && !personal ? 'planned' : paused ? 'paused' : 'available',
      lastResult: lastResult.get(summary.provider) ?? null };
  }).sort((a, b) => Number(b.configured) - Number(a.configured));
  const providers = await Promise.all(rows.map(async ({ configured: _configured, ...row }) => {
    try {
      const { models, selected } = await providerModels(db, row.provider);
      return { ...row, models, selectedModel: selected?.id ?? null };
    } catch {
      return { ...row, models: null, selectedModel: null };
    }
  }));
  return { checkedAt: iso, accounts, providers, activity };
}
