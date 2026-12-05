import { adapters } from './provider-contract.ts';
import { periods } from './usage.mjs';
import { providerModels } from './provider-models.mjs';

export async function adminOverview(db) {
  const { day, month, iso } = periods();
  const accounts = db.prepare(`
    SELECT (SELECT count(*) FROM google_accounts) AS registered,
      count(CASE WHEN status = 'approved' THEN 1 END) AS approved,
      count(CASE WHEN status = 'suspended' THEN 1 END) AS suspended
    FROM google_allowlist
  `).get();
  const summaries = db.prepare(`
    SELECT p.provider, p.paused,
      count(CASE WHEN u.timestamp >= $day THEN 1 END) AS requestsToday,
      count(u.id) AS requestsThisMonth,
      count(CASE WHEN u.status = 'error' THEN 1 END) AS errorsThisMonth,
      sum(CASE WHEN u.tokens_known = 1 THEN u.tokens END) AS tokensThisMonth
    FROM provider_limits p
    LEFT JOIN usage u ON u.provider = p.provider AND u.timestamp >= $month AND u.status <> 'disabled'
    GROUP BY p.provider ORDER BY p.provider
  `).all({ day, month });
  const lastResult = db.prepare(`
    SELECT timestamp, status FROM usage
    WHERE provider = ? AND status IN ('success', 'error') ORDER BY timestamp DESC, id DESC LIMIT 1
  `);
  const rows = summaries.map(({ paused, ...summary }) => {
    const adapter = adapters.get(summary.provider);
    return { ...summary, configured: Boolean(adapter), state: !adapter ? 'planned' : paused ? 'paused' : 'available',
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
  return { checkedAt: iso, accounts, providers };
}
