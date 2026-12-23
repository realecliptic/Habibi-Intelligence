import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto';
import { GOOGLE_CLIENT_ID } from '../src/google-contract.ts';
import { RISC_BODY_LIMIT, RISC_EVENTS, SECURITY_EVENT_TOKEN } from '../src/risc-contract.ts';
import { transaction, WorkspaceError } from './storage.mjs';

// Google Cross-Account Protection. https://developers.google.com/identity/protocols/risc
const DISCOVERY = 'https://accounts.google.com/.well-known/risc-configuration';
const ISSUER = 'https://accounts.google.com';
const DAY = 24 * 60 * 60;
const CLOCK_SKEW = 5 * 60;
const KEY_COOLDOWN = 60;
const KEY_GRACE = DAY;
/** Event IDs are kept longer than an event can still act, so an old token can't be replayed once its ID is pruned. */
const EVENT_LIFETIME = 30 * DAY;
const EVENT_RETENTION = 90 * DAY;
const HEALTH_WINDOW = 90 * DAY;
const nowSeconds = () => Math.floor(Date.now() / 1000);
const digest = (value) => createHash('sha256').update(value).digest('hex');
const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isGoogle = (issuer) => issuer === ISSUER || issuer === ISSUER + '/';
/** Codes follow RFC 8935, so Google's delivery logs stay readable. */
const reject = (code) => { throw new WorkspaceError(400, code); };

async function fetchJson(url) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(4000) });
  if (!response.ok) throw new Error('Google configuration unavailable');
  const maxAge = Number(/(?:^|[,\s])max-age=(\d+)/iu.exec(response.headers.get('Cache-Control') ?? '')?.[1] ?? 3600);
  return { body: await response.json(), maxAge };
}

function parsePart(part) {
  try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(part, 'base64url')));
    if (isRecord(value)) return value;
  } catch { /* rejected below */ }
  return reject('invalid_request');
}

/** Google's signing keys, found through its discovery document and refreshed when they expire or rotate. */
function signingKeys(load) {
  let keys = new Map();
  let expires = 0;
  let attempted = -Infinity;
  let failed = false;
  let pending;

  async function refresh() {
    attempted = nowSeconds();
    try {
      const { body: discovery } = await load(DISCOVERY);
      const location = new URL(discovery?.jwks_uri);
      if (!isGoogle(discovery.issuer) || location.protocol !== 'https:' || location.port ||
          !/^(?:accounts\.google\.com|[a-z0-9-]+\.googleapis\.com)$/u.test(location.hostname)) throw new Error('Unexpected discovery document');
      const { body, maxAge } = await load(location.href);
      const next = new Map();
      for (const jwk of Array.isArray(body?.keys) ? body.keys : []) {
        if (jwk?.kty !== 'RSA' || typeof jwk.kid !== 'string' || (jwk.use && jwk.use !== 'sig') || (jwk.alg && jwk.alg !== 'RS256')) continue;
        const key = createPublicKey({ key: jwk, format: 'jwk' });
        if (key.asymmetricKeyDetails.modulusLength >= 2048) next.set(jwk.kid, key);
      }
      if (!next.size) throw new Error('No usable signing keys');
      keys = next;
      expires = attempted + Math.min(Math.max(maxAge, 300), DAY);
      failed = false;
    } catch {
      failed = true;
      console.warn(JSON.stringify({ event: 'google_signing_keys_unavailable' }));
    }
  }

  return async (id) => {
    const now = nowSeconds();
    if (now >= expires || !keys.has(id)) {
      // Unknown key IDs can be sent by anyone, so they can only trigger one refresh a minute.
      if (!pending && now - attempted >= KEY_COOLDOWN) pending = refresh().finally(() => { pending = undefined; });
      await pending;
    }
    const usable = now < expires || nowSeconds() < expires + KEY_GRACE;
    if (usable && keys.has(id)) return keys.get(id);
    // Google sends an event again after a 5xx. A 400 would discard it.
    if (failed || !usable) throw new WorkspaceError(503, 'signing_keys_unavailable', KEY_COOLDOWN);
    return reject('invalid_key');
  };
}

/** Returns the claims of an authentic security event token. Nothing in the token is used before its signature is checked. */
export function securityEventVerifier(clientId, load = fetchJson) {
  if (!GOOGLE_CLIENT_ID.test(clientId ?? '')) throw new Error('Set GOOGLE_CLIENT_ID to a Google web client ID');
  const keyFor = signingKeys(load);
  return async (token) => {
    if (typeof token !== 'string' || token.length > RISC_BODY_LIMIT || !SECURITY_EVENT_TOKEN.test(token)) reject('invalid_request');
    const [header, payload, signature] = token.split('.');
    const { alg, kid, crit } = parsePart(header);
    if (alg !== 'RS256' || typeof kid !== 'string' || !kid || crit !== undefined) reject('invalid_key');
    const key = await keyFor(kid);
    if (!verifySignature('RSA-SHA256', Buffer.from(header + '.' + payload), key, Buffer.from(signature, 'base64url'))) reject('authentication_failed');

    const claims = parsePart(payload);
    if (!isGoogle(claims.iss)) reject('invalid_issuer');
    if (![claims.aud].flat().includes(clientId)) reject('invalid_audience');
    // These tokens record something that happened, so Google asks receivers not to check for expiry.
    if (!Number.isSafeInteger(claims.iat) || claims.iat <= 0 || claims.iat > nowSeconds() + CLOCK_SKEW ||
        typeof claims.jti !== 'string' || !claims.jti || claims.jti.length > 512 ||
        !isRecord(claims.events) || !Object.keys(claims.events).length || Object.keys(claims.events).length > 8 ||
        !Object.values(claims.events).every(isRecord)) reject('invalid_request');
    return { id: claims.jti, issued: claims.iat, events: claims.events };
  };
}

/** Accounts are matched only by Google's permanent subject ID, never by email. */
function accountFor(db, subject) {
  if (!isRecord(subject) || !['iss-sub', 'iss_sub', 'id_token_claims'].includes(subject.subject_type) ||
      !isGoogle(subject.iss) || typeof subject.sub !== 'string') return;
  return db.prepare('SELECT owner FROM google_accounts WHERE subject = ?').get(subject.sub)?.owner;
}

const protect = (db, owner) => {
  db.prepare('INSERT OR IGNORE INTO google_protection(owner) VALUES (?)').run(owner);
  return db.prepare('SELECT * FROM google_protection WHERE owner = ?').get(owner);
};

/** Ends sessions that began before the event, on every device. A later sign-in already satisfied Google. */
function endSessions(db, owner, issued) {
  db.prepare(`INSERT OR IGNORE INTO ended_sessions SELECT token_hash, expires FROM google_sessions
    WHERE owner = ? AND created_at <= ? AND mfa_pending = 0`).run(owner, issued);
  db.prepare('DELETE FROM google_sessions WHERE owner = ? AND created_at <= ?').run(owner, issued);
  db.prepare('UPDATE google_protection SET sign_in_after = max(sign_in_after, ?) WHERE owner = ?').run(issued, owner);
}

function respond(db, type, details, owner, issued, effects) {
  if (type === 'verification') {
    db.prepare('UPDATE risc_health SET last_test = max(coalesce(last_test, 0), ?) WHERE id = 1').run(issued);
    return 'test_received';
  }
  // This names a single refresh token. Sign-in never asks for one, and calendar tokens belong to another Google Cloud project.
  if (type === 'token-revoked') return 'no_stored_token';
  if (!owner) return 'unknown_account';
  if (issued <= nowSeconds() - EVENT_LIFETIME) return 'too_old';
  const state = protect(db, owner);

  if (type === 'sessions-revoked' || type === 'tokens-revoked') {
    endSessions(db, owner, issued);
    effects.push({ kind: 'sessions_ended', owner });
    return 'sessions_ended';
  }
  if (type === 'account-disabled') {
    const hijacked = details.reason === 'hijacking';
    if (hijacked) {
      endSessions(db, owner, issued);
      effects.push({ kind: 'sessions_ended', owner }, { kind: 'taken_over', owner });
    }
    if (details.reason === 'bulk-account') {
      db.prepare('UPDATE google_protection SET review_at = max(coalesce(review_at, 0), ?) WHERE owner = ?').run(issued, owner);
      return 'marked_for_review';
    }
    // Events can arrive out of order. A newer account-enabled event wins, and a tie stays restricted.
    if (issued < state.state_changed) return hijacked ? 'sessions_ended' : 'superseded';
    db.prepare('UPDATE google_protection SET restriction = ?, state_changed = ? WHERE owner = ?')
      .run(hijacked || (state.restriction === 'hijacking' && issued === state.state_changed) ? 'hijacking' : 'disabled', issued, owner);
    return hijacked ? 'sessions_ended_and_restricted' : 'sign_in_restricted';
  }
  if (type === 'account-enabled') {
    if (issued <= state.state_changed) return 'superseded';
    db.prepare('UPDATE google_protection SET restriction = NULL, state_changed = ? WHERE owner = ?').run(issued, owner);
    return 'sign_in_restored';
  }
  if (issued > (state.password_advice ?? 0)) {
    db.prepare('UPDATE google_protection SET password_advice = ? WHERE owner = ?').run(issued, owner);
    effects.push({ kind: 'notify', owner });
  }
  return 'user_advised';
}

/** Records and acts on an authentic event in one transaction, so a crash can't leave it half handled. */
export function applySecurityEvent(db, clientId, { id, issued, events }) {
  return transaction(db, () => {
    const now = nowSeconds();
    const tokenId = digest(id);
    if (db.prepare('SELECT 1 FROM risc_events WHERE token_id = ? LIMIT 1').get(tokenId)) return { duplicate: true, results: [], effects: [] };
    // A new client ID needs its own proof that Google can reach this server. A replayed token proves nothing.
    db.prepare(`UPDATE risc_health SET last_test = CASE WHEN client_id = $client THEN last_test END,
      last_event = max(CASE WHEN client_id = $client THEN coalesce(last_event, 0) ELSE 0 END, $issued), client_id = $client
      WHERE id = 1`).run({ client: clientId, issued });
    const effects = [];
    const results = Object.entries(events).map(([uri, details]) => {
      const type = Object.hasOwn(RISC_EVENTS, uri) ? RISC_EVENTS[uri] : 'unsupported';
      const owner = accountFor(db, details.subject);
      const outcome = type === 'unsupported' ? 'ignored' : respond(db, type, details, owner, issued, effects);
      db.prepare('INSERT OR IGNORE INTO risc_events VALUES (?, ?, ?, ?, ?, ?)').run(tokenId, type, issued, now, owner ?? null, outcome);
      return { type, outcome };
    });
    return { duplicate: false, results, effects };
  });
}

export function recordRejection(db, code) {
  db.prepare('UPDATE risc_health SET rejected = rejected + 1, last_rejected = ?, last_rejection = ? WHERE id = 1').run(nowSeconds(), code);
}

export function checkSignInAllowed(db, owner, { issued, hosted }) {
  const state = protect(db, owner);
  if (state.restriction) throw new WorkspaceError(403, 'google_account_restricted');
  if (!Number.isSafeInteger(issued) || issued < state.sign_in_after) throw new WorkspaceError(401, 'google_sign_in_outdated');
  db.prepare('UPDATE google_protection SET workspace_account = ? WHERE owner = ?').run(Number(hosted), owner);
}

/** For an administrator who has confirmed the member controls the account, in case Google's account-enabled event is lost. */
export function clearGoogleAlert(db, email) {
  const { changes } = db.prepare(`UPDATE google_protection SET restriction = NULL, review_at = NULL, state_changed = ?
    WHERE owner = (SELECT owner FROM google_accounts WHERE email = ?)`).run(nowSeconds(), email);
  if (!changes) throw new WorkspaceError(404, 'account_not_found');
  return { updated: true };
}

export const endedByGoogle = (db, tokenHash) => Boolean(db.prepare('SELECT 1 FROM ended_sessions WHERE token_hash = ? AND expires > ?')
  .get(tokenHash, nowSeconds()));

function health(db, clientId) {
  const row = db.prepare('SELECT * FROM risc_health WHERE id = 1').get();
  const tested = row.client_id === clientId && row.last_test;
  return { row, state: !tested ? 'not_connected' : row.last_event > nowSeconds() - HEALTH_WINDOW ? 'active' : 'unconfirmed' };
}

export function accountProtection(db, clientId, { owner, email }) {
  const state = db.prepare('SELECT workspace_account AS hosted, password_advice AS advice FROM google_protection WHERE owner = ?').get(owner);
  return {
    health: health(db, clientId).state,
    account: state?.hosted === 1 ? 'workspace' : state?.hosted === 0 || /@(?:gmail|googlemail)\.com$/u.test(email) ? 'eligible' : 'unknown',
    ...(state?.advice > nowSeconds() - EVENT_LIFETIME && { passwordAdviceAt: state.advice }),
  };
}

export function protectionOverview(db, clientId) {
  const { row, state } = health(db, clientId);
  return {
    health: state, lastTestAt: row.last_test, lastEventAt: row.last_event,
    events: db.prepare(`SELECT type, outcome, count(*) AS total FROM risc_events WHERE received > ?
      GROUP BY type, outcome ORDER BY type, outcome`).all(nowSeconds() - EVENT_LIFETIME),
    rejected: row.rejected, lastRejectedAt: row.last_rejected, lastRejection: row.last_rejection,
    restricted: db.prepare('SELECT count(*) AS total FROM google_protection WHERE restriction IS NOT NULL').get().total,
  };
}

/** The account's own security events, for its data export. */
export const accountSecurityEvents = (db, owner) => db.prepare(`SELECT type, issued, received, outcome FROM risc_events
  WHERE owner = ? ORDER BY received`).all(owner);

export function pruneSecurityEvents(db, now = nowSeconds()) {
  db.prepare('DELETE FROM ended_sessions WHERE expires <= ?').run(now);
  db.prepare('DELETE FROM risc_events WHERE received <= ?').run(now - EVENT_RETENTION);
}
