import { FLUX_MODEL, FLUX_USAGE_PROVIDER, FLUX_NEURON_RESERVATION, GEMMA_NEURON_RESERVATION, WORKERS_NEURON_BUDGET } from '../src/flux-contract.ts';
import { randomUUID } from 'node:crypto';
import { KEY_PROVIDERS } from '../src/workspace-contract.ts';
import { adapters } from './provider-contract.ts';
import { count, transaction, WorkspaceError } from './storage.mjs';

const GEMMA_DAILY_LIMIT = 100;

/** Members bring their own key for these providers and manage spending there, so the workspace counts requests without capping them. */
export function hasWorkspaceLimits(provider) {
  return !KEY_PROVIDERS.includes(provider);
}

export function providerDailyAllowance(provider) {
  return provider === 'Gemma' ? GEMMA_DAILY_LIMIT : null;
}

export function periods() {
  const now = new Date();
  const iso = now.toISOString();
  return {
    iso,
    minute: new Date(now.getTime() - 60_000).toISOString(),
    day: iso.slice(0, 10) + 'T00:00:00.000Z',
    month: iso.slice(0, 7) + '-01T00:00:00.000Z',
  };
}

export function getUsage(db, subject, owner = null) {
  const { day, month } = periods();
  return db.prepare(`
    SELECT p.provider, min(p.daily, coalesce(l.daily, p.daily)) AS dailyLimit,
      min(p.monthly, coalesce(l.monthly, p.monthly)) AS monthlyLimit,
      count(CASE WHEN u.status <> 'disabled' AND u.timestamp >= ? THEN 1 END) AS daily,
      count(CASE WHEN u.status <> 'disabled' THEN 1 END) AS monthly,
      count(CASE WHEN u.status IN ('error', 'disabled') THEN 1 END) AS failuresThisMonth,
      sum(CASE WHEN u.tokens_known = 1 THEN u.tokens END) AS tokensThisMonth
    FROM provider_limits p
    LEFT JOIN account_provider_limits l ON l.provider = p.provider AND l.owner = ?
    LEFT JOIN usage u ON u.provider = p.provider AND u.subject = ? AND u.timestamp >= ?
    WHERE p.provider <> ? GROUP BY p.provider ORDER BY p.provider
  `).all(day, owner, subject, month, FLUX_USAGE_PROVIDER)
    .map((row) => hasWorkspaceLimits(row.provider) ? row : { ...row, dailyLimit: null, monthlyLimit: null });
}

export function providerAdapter(db, subject, provider, personalAdapter) {
  const adapter = personalAdapter ?? adapters.get(provider);
  const settings = db.prepare('SELECT paused FROM provider_limits WHERE provider = ?').get(provider);
  if (adapter && settings?.paused === 0) return adapter;
  recordDisabled(db, subject, provider);
  throw new WorkspaceError(409, adapter && settings?.paused ? 'provider_paused' : 'provider_unavailable');
}

function recordDisabled(db, subject, provider) {
  // Keep at most one disabled attempt per provider/user/minute.
  const { iso, minute } = periods();
  db.prepare(`
    INSERT INTO usage(id, subject, provider, timestamp, status)
    SELECT ?, ?, ?, ?, 'disabled' WHERE NOT EXISTS (
      SELECT 1 FROM usage WHERE subject = ? AND provider = ? AND timestamp >= ? AND status = 'disabled'
    )
  `).run(randomUUID(), subject, provider, iso, subject, provider, minute);
}

function enforceLimits(db, subject, provider, globalDaily, owner, { minute, day, month }) {
  const limits = db.prepare('SELECT * FROM provider_limits WHERE provider = ?').get(provider);
  const override = owner && db.prepare('SELECT daily, monthly FROM account_provider_limits WHERE owner = ? AND provider = ?')
    .get(owner, provider);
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
  if (used(day) >= Math.min(limits.daily, override?.daily ?? Infinity) ||
      used(month) >= Math.min(limits.monthly, override?.monthly ?? Infinity) || total >= limits.globalMonthly) {
    throw new WorkspaceError(429, 'provider_quota_reached');
  }
}

export function reserveUsage(db, subject, provider, globalDaily = providerDailyAllowance(provider) ?? Infinity, owner = null, collaboration, options = {}) {
  const { iso, minute, day, month } = periods();
  return transaction(db, () => {
    const estimatedNeurons = provider === FLUX_USAGE_PROVIDER ? FLUX_NEURON_RESERVATION : provider === 'Gemma' ? GEMMA_NEURON_RESERVATION : 0;
    const workspace = options.guest ? 'guest' : 'personal';
    if (options.id && db.prepare('SELECT 1 FROM usage WHERE id = ?').get(options.id)) {
      throw new WorkspaceError(409, 'image_duplicate');
    }
    if (estimatedNeurons) {
      const used = db.prepare('SELECT coalesce(sum(estimatedNeurons),0) AS total FROM usage WHERE timestamp >= ? AND estimatedNeurons > 0').get(day).total;
      if (used + estimatedNeurons > WORKERS_NEURON_BUDGET) throw new WorkspaceError(429, 'workers_ai_allowance');
    }
    if (provider === FLUX_USAGE_PROVIDER) {
      const settings = db.prepare('SELECT * FROM flux_settings WHERE id = 1').get();
      if (!settings[workspace]) throw new WorkspaceError(403, 'image_disabled');
      const today = (clause, ...params) => count(db,
        `SELECT count(*) total FROM usage WHERE provider = ? AND timestamp >= ? AND status <> 'disabled' ${clause}`, provider, day, ...params);
      if (today('') >= settings.sharedDaily || (options.guest && today("AND workspace = 'guest'") >= settings.guestDaily) ||
          (!options.guest && today('AND subject = ?', subject) >= settings.daily)) throw new WorkspaceError(429, 'image_limit');
    }
    if (hasWorkspaceLimits(provider)) enforceLimits(db, subject, provider, globalDaily, owner, { minute, day, month });
    if (collaboration) {
      const { actor, conversation } = collaboration;
      const { requestLimit } = collaboration.verify();
      const counter = db.prepare('SELECT requests FROM collaborator_usage WHERE owner = ? AND conversation = ? AND actor = ?')
        .get(owner, conversation, actor);
      if (requestLimit !== null && (counter?.requests ?? 0) >= requestLimit) throw new WorkspaceError(429, 'collaborator_limit');
      db.prepare(`INSERT INTO collaborator_usage (owner, conversation, actor, requests) VALUES (?, ?, ?, 1)
        ON CONFLICT (owner, conversation, actor) DO UPDATE SET requests = requests + 1`)
        .run(owner, conversation, actor);
    }
    const reservation = options.id ?? randomUUID();
    db.prepare(`INSERT INTO usage(id, subject, provider, timestamp, status, estimatedNeurons, workspace, model)
      VALUES (?, ?, ?, ?, 'reserved', ?, ?, ?)`).run(reservation, subject, provider, iso, estimatedNeurons, workspace,
        provider === FLUX_USAGE_PROVIDER ? FLUX_MODEL : null);
    return reservation;
  });
}

export function finalizeUsage(db, reservation, status, usage) {
  const known = usage && [usage.inputTokens, usage.outputTokens].every((value) => Number.isSafeInteger(value) && value >= 0)
    && Number.isSafeInteger(usage.inputTokens + usage.outputTokens);
  const gemmaEstimate = known ? Math.ceil((usage.inputTokens * 9091 + usage.outputTokens * 27273) / 1_000_000) : null;
  db.prepare(`UPDATE usage SET status = ?, tokens = CASE WHEN subject = 'deleted' THEN 0 ELSE ? END,
    tokens_known = CASE WHEN subject = 'deleted' THEN 0 ELSE ? END,
    estimatedNeurons = CASE WHEN provider = 'Gemma' AND ? IS NOT NULL THEN ? ELSE estimatedNeurons END WHERE id = ?`)
    .run(status, known ? usage.inputTokens + usage.outputTokens : 0, known ? 1 : 0, gemmaEstimate, gemmaEstimate, reservation);
}

export function providerError(adapter, error) {
  const kind = adapter.classifyError(error);
  const status = ['rate_limited', 'daily_allowance'].includes(kind) ? 429 : ['invalid_request', 'safety_blocked'].includes(kind) ? 422 : kind === 'key_rejected' ? 409 : 503;
  return new WorkspaceError(status, 'provider_' + kind);
}

export async function generate(db, subject, provider, input, owner = null, personalAdapter) {
  const adapter = providerAdapter(db, subject, provider, personalAdapter);
  const reservation = reserveUsage(db, subject, provider, undefined, owner);
  let result;
  try {
    if (input.model) db.prepare('UPDATE usage SET model = ? WHERE id = ?').run(input.model, reservation);
    if (adapter.stream) {
      for await (const piece of adapter.stream(input)) {
        input.signal.throwIfAborted();
        if (piece.type === 'done') result = piece.result;
      }
    } else {
      result = await adapter.generate(input);
    }
    input.signal.throwIfAborted();
    if (typeof result?.text !== 'string' || !result.text.trim()) throw new WorkspaceError(503, 'provider_unavailable');
    finalizeUsage(db, reservation, 'success', result.usage);
    return result;
  } catch (error) {
    finalizeUsage(db, reservation, 'error', result?.usage);
    if (error instanceof WorkspaceError) throw error;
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
  const { day, month } = periods();
  db.prepare(`DELETE FROM web_search_limits WHERE period < CASE bucket
    WHEN 'workspace:month' THEN substr(?, 1, 7) ELSE substr(?, 1, 10) END`).run(month, day);
}

export function modelUsage(db, subject = null) {
  const { month } = periods();
  return db.prepare(`
    SELECT provider, model, count(*) AS requests,
      sum(CASE WHEN tokens_known = 1 THEN tokens END) AS tokens,
      count(CASE WHEN status = 'error' THEN 1 END) AS errors
    FROM usage WHERE status <> 'disabled' AND timestamp >= ?
      AND (? IS NULL OR subject = ?)
    GROUP BY provider, model ORDER BY provider, model
  `).all(month, subject, subject);
}
