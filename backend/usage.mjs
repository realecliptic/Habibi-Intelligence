import { randomUUID } from 'node:crypto';
import { adapters } from './provider-contract.ts';
import { count, transaction, WorkspaceError } from './storage.mjs';

function periods() {
  const now = new Date();
  const iso = now.toISOString();
  return {
    iso,
    minute: new Date(now.getTime() - 60_000).toISOString(),
    day: iso.slice(0, 10) + 'T00:00:00.000Z',
    month: iso.slice(0, 7) + '-01T00:00:00.000Z',
  };
}

export function getUsage(db, subject) {
  const { day, month } = periods();
  return db.prepare(`
    SELECT p.provider, p.daily AS dailyLimit, p.monthly AS monthlyLimit,
      count(CASE WHEN u.status <> 'disabled' AND u.timestamp >= ? THEN 1 END) AS daily,
      count(CASE WHEN u.status <> 'disabled' THEN 1 END) AS monthly,
      count(CASE WHEN u.status IN ('error', 'disabled') THEN 1 END) AS failuresThisMonth,
      coalesce(sum(u.tokens), 0) AS tokensThisMonth
    FROM provider_limits p
    LEFT JOIN usage u ON u.provider = p.provider AND u.subject = ? AND u.timestamp >= ?
    GROUP BY p.provider ORDER BY p.provider
  `).all(day, subject, month);
}

export function recordDisabled(db, subject, provider) {
  // Keep at most one disabled attempt per provider/user/minute.
  const { iso, minute } = periods();
  db.prepare(`
    INSERT INTO usage(id, subject, provider, timestamp, status)
    SELECT ?, ?, ?, ?, 'disabled' WHERE NOT EXISTS (
      SELECT 1 FROM usage WHERE subject = ? AND provider = ? AND timestamp >= ? AND status = 'disabled'
    )
  `).run(randomUUID(), subject, provider, iso, subject, provider, minute);
}

export function reserveUsage(db, subject, provider, globalDaily = Infinity) {
  const { iso, minute, day, month } = periods();
  return transaction(db, () => {
    const limits = db.prepare('SELECT * FROM provider_limits WHERE provider = ?').get(provider);
    const used = (start) => count(db, `
      SELECT count(*) total FROM usage WHERE subject = ? AND provider = ? AND timestamp >= ? AND status <> 'disabled'
    `, subject, provider, start);
    const total = count(db, `
      SELECT count(*) total FROM usage WHERE provider = ? AND timestamp >= ? AND status <> 'disabled'
    `, provider, month);
    if (used(minute) >= limits.perMinute) throw new WorkspaceError(429, 'provider_rate_limited', 60);
    const dailyTotal = count(db, `
      SELECT count(*) total FROM usage WHERE provider = ? AND timestamp >= ? AND status <> 'disabled'
    `, provider, day);
    if (dailyTotal >= globalDaily) throw new WorkspaceError(429, 'provider_daily_allowance');
    if (used(day) >= limits.daily || used(month) >= limits.monthly || total >= limits.globalMonthly) {
      throw new WorkspaceError(429, 'provider_quota_reached');
    }
    const reservation = randomUUID();
    db.prepare("INSERT INTO usage(id, subject, provider, timestamp, status) VALUES (?, ?, ?, ?, 'reserved')")
      .run(reservation, subject, provider, iso);
    return reservation;
  });
}

export function finalizeUsage(db, reservation, status, usage) {
  const tokens = (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0);
  db.prepare("UPDATE usage SET status = ?, tokens = ? WHERE id = ?")
    .run(status, Number.isSafeInteger(tokens) && tokens >= 0 ? tokens : 0, reservation);
}

export function providerError(adapter, error) {
  const kind = adapter.classifyError(error);
  const status = kind === 'rate_limited' ? 429 : kind === 'invalid_request' ? 422 : 503;
  return new WorkspaceError(status, 'provider_' + kind);
}

export async function generate(db, subject, provider, input) {
  const adapter = adapters.get(provider);
  if (!adapter) {
    recordDisabled(db, subject, provider);
    throw new WorkspaceError(409, 'provider_unavailable');
  }
  const reservation = reserveUsage(db, subject, provider);
  try {
    const result = await adapter.generate(input);
    finalizeUsage(db, reservation, 'success', result.usage);
    return result;
  } catch (error) {
    finalizeUsage(db, reservation, 'error');
    throw providerError(adapter, error);
  }
}

export function pruneUsage(db) {
  // Keep current and previous month counters, including pseudonymous reservations.
  const earliest = new Date();
  earliest.setUTCDate(1);
  earliest.setUTCMonth(earliest.getUTCMonth() - 1);
  db.prepare('DELETE FROM usage WHERE timestamp < ?').run(earliest.toISOString().slice(0, 10));
  db.prepare('DELETE FROM request_limits WHERE minute < ?').run(Math.floor(Date.now() / 60_000) - 60);
}
