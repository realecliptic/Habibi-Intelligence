import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { GOOGLE_CLIENT_ID, SESSION_TOKEN } from '../src/google-contract.ts';
import { checkSignInAllowed, endedByGoogle, pruneSecurityEvents } from './risc.mjs';
import { GOOGLE_SECURITY_REASON } from '../src/risc-contract.ts';
import { count, transaction, WorkspaceError } from './storage.mjs';

const CHALLENGE_TTL = 300;
const SESSION_TTL = 7 * 24 * 60 * 60;
export const MAX_ACCOUNTS = 10;
const nowSeconds = () => Math.floor(Date.now() / 1000);
const secret = () => randomBytes(32).toString('hex');
const hash = (value) => createHash('sha256').update(value).digest('hex');

function trimSessions(db, owner, pending, keep = '') {
  db.prepare(`DELETE FROM google_sessions WHERE id IN (
    SELECT id FROM google_sessions WHERE owner = ? AND mfa_pending = ? AND id <> ?
    ORDER BY last_seen DESC, created_at DESC, id LIMIT -1 OFFSET 9
  )`).run(owner, Number(pending), keep);
}

export function normalizeEmail(value) {
  if (typeof value !== 'string') throw new WorkspaceError(400, 'invalid_email');
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^@\s\p{C}]+@[a-z0-9.-]+\.[a-z]{2,}$/u.test(email)) {
    throw new WorkspaceError(400, 'invalid_email');
  }
  return email;
}

function pictureUrl(picture) {
  if (typeof picture !== 'string' || picture.length > 2048) return null;
  try {
    const url = new URL(picture);
    return url.origin === 'https://lh3.googleusercontent.com' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function googleAuthentication(payload, now) {
  const { auth_time: time, iat: issued, amr } = payload;
  const authenticatedAt = Number.isSafeInteger(time) && time > 0 && time <= now &&
    Number.isSafeInteger(issued) && time <= issued ? time : null;
  const methods = Array.isArray(amr) && amr.every((value) => typeof value === 'string') ? amr : [];
  let strength = null;
  if (methods.includes('mfa')) strength = 'mfa';
  else if (methods.includes('hwk')) strength = 'hardware_key';
  else if (methods.includes('swk')) strength = 'software_key';
  else if (methods.includes('sms') || methods.includes('tel')) strength = 'phone';
  else if (methods.includes('pwd')) strength = 'password';
  return { authenticatedAt, strength };
}

export function validateGoogleClaims(payload, clientId, nonce) {
  const now = nowSeconds();
  if (!payload || !['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss) ||
      payload.aud !== clientId || (payload.azp !== undefined && payload.azp !== clientId) ||
      !Number.isSafeInteger(payload.exp) || payload.exp <= now || payload.nonce !== nonce ||
      typeof payload.sub !== 'string' || !/^[\x21-\x7e]{1,255}$/u.test(payload.sub) || payload.email_verified !== true) {
    throw new WorkspaceError(401, 'invalid_google_credential');
  }
  let email;
  try { email = normalizeEmail(payload.email); } catch { throw new WorkspaceError(401, 'invalid_google_credential'); }
  const domain = email.split('@')[1];
  return {
    subject: payload.sub, email, authoritative: domain === 'gmail.com' || payload.hd === domain,
    displayName: typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim().slice(0, 160) : email,
    picture: pictureUrl(payload.picture),
    googleAuthentication: googleAuthentication(payload, now), issued: payload.iat, hosted: typeof payload.hd === 'string' && payload.hd !== '',
  };
}

export function googleVerifier(clientId) {
  if (!GOOGLE_CLIENT_ID.test(clientId ?? '')) throw new Error('Set GOOGLE_CLIENT_ID to a Google web client ID');
  const google = new OAuth2Client({ clientId, transporterOptions: { timeout: 5000, retryConfig: { retry: 0 } } });
  return async (idToken) => (await google.verifyIdToken({ idToken, audience: clientId })).getPayload();
}

export function enforceAuthLimit(db, key) {
  const minute = Math.floor(Date.now() / 60_000);
  const row = db.prepare(`
    INSERT INTO request_limits(subject, minute, requests) VALUES (?, ?, 1)
    ON CONFLICT(subject) DO UPDATE SET
      requests = CASE WHEN request_limits.minute = excluded.minute THEN min(request_limits.requests + 1, 13) ELSE 1 END,
      minute = excluded.minute RETURNING requests
  `).get('auth:' + key, minute);
  if (row.requests > 12) throw new WorkspaceError(429, 'rate_limited', 60);
}

export function pruneGoogleAuth(db, now = nowSeconds()) {
  db.prepare('DELETE FROM google_challenges WHERE expires <= ?').run(now);
  db.prepare('DELETE FROM google_sessions WHERE expires <= ?').run(now);
  db.prepare('UPDATE google_allowlist SET code_hash = NULL, code_expires = NULL WHERE code_expires <= ?').run(now);
  db.prepare('DELETE FROM account_two_factor WHERE enabled = 0 AND setup_expires <= ?').run(now);
  pruneSecurityEvents(db, now);
}

export function issueChallenge(db) {
  return transaction(db, () => {
    const now = nowSeconds();
    db.prepare('DELETE FROM google_challenges WHERE expires <= ?').run(now);
    if (count(db, 'SELECT count(*) total FROM google_challenges') >= 1024) {
      throw new WorkspaceError(429, 'rate_limited', 60);
    }
    const nonce = secret();
    db.prepare('INSERT INTO google_challenges VALUES (?, ?)').run(hash(nonce), now + CHALLENGE_TTL);
    return { nonce, maxAge: CHALLENGE_TTL };
  });
}

export function approveAccount(db, input, { admin = false } = {}) {
  const email = normalizeEmail(input);
  return transaction(db, () => {
    const current = db.prepare('SELECT role, status FROM google_allowlist WHERE email = ?').get(email);
    if (current?.role === 'admin' && !admin) throw new WorkspaceError(403, 'admin_account_protected');
    if (admin && current?.role === 'member') throw new WorkspaceError(409, 'admin_bootstrap_conflict');
    if (!current && count(db, 'SELECT count(*) total FROM google_allowlist') >= MAX_ACCOUNTS) {
      throw new WorkspaceError(409, 'account_capacity');
    }
    db.prepare(`INSERT INTO google_allowlist (email, role, status) VALUES (?, ?, 'approved')
      ON CONFLICT(email) DO UPDATE SET status = 'approved'`).run(email, admin ? 'admin' : 'member');
    return { email };
  });
}

export function approveMembers(db, inputs) {
  const emails = [...new Set(inputs.map(normalizeEmail))];
  return transaction(db, () => {
    const existing = new Set(db.prepare('SELECT email FROM google_allowlist').all().map(({ email }) => email));
    const pending = emails.filter((email) => !existing.has(email));
    if (existing.size + pending.length > MAX_ACCOUNTS) throw new WorkspaceError(409, 'account_capacity');
    const insert = db.prepare("INSERT INTO google_allowlist (email, role, status) VALUES (?, 'member', 'approved')");
    for (const email of pending) insert.run(email);
    return pending.length;
  });
}

export async function signIn(db, { clientId, verify }, { credential }, nonce, oldToken) {
  if (typeof credential !== 'string' || credential.length > 16_384 ||
      !/^[\w-]+\.[\w-]+\.[\w-]+$/u.test(credential) || typeof nonce !== 'string' || !SESSION_TOKEN.test(nonce)) {
    throw new WorkspaceError(401, 'invalid_google_credential');
  }
  const consumed = db.prepare('DELETE FROM google_challenges WHERE nonce_hash = ? AND expires > ?').run(hash(nonce), nowSeconds());
  if (!consumed.changes) throw new WorkspaceError(401, 'challenge_expired');

  let payload;
  try {
    payload = await verify(credential);
  } catch (error) {
    if (error?.response || error?.cause || /retriev(?:e|ing) (verification|federated sign-on) certificates/iu.test(error?.message ?? '')) {
      throw new WorkspaceError(503, 'google_verification_unavailable');
    }
    throw new WorkspaceError(401, 'invalid_google_credential');
  }
  const identity = validateGoogleClaims(payload, clientId, nonce);

  return transaction(db, () => {
    const now = nowSeconds();
    const approval = db.prepare('SELECT status FROM google_allowlist WHERE email = ?').get(identity.email);
    if (approval?.status !== 'approved') throw new WorkspaceError(403, 'access_denied');
    const linked = db.prepare('SELECT owner, email FROM google_accounts WHERE subject = ?').get(identity.subject);
    if (linked && linked.email !== identity.email) throw new WorkspaceError(403, 'access_denied');
    let owner = linked?.owner;
    if (!owner) {
      if (db.prepare('SELECT 1 FROM google_accounts WHERE email = ?').get(identity.email)) {
        throw new WorkspaceError(403, 'access_denied');
      }
      if (!identity.authoritative) throw new WorkspaceError(403, 'access_denied');
      owner = randomUUID();
      db.prepare('INSERT INTO accounts(id) VALUES (?)').run(owner);
      db.prepare('INSERT INTO google_accounts VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(owner, identity.subject, identity.email, identity.displayName, identity.picture, now, now);
      db.prepare('UPDATE google_allowlist SET code_hash = NULL, code_expires = NULL WHERE email = ?').run(identity.email);
    } else {
      db.prepare('UPDATE google_accounts SET display_name = ?, picture = ?, last_sign_in = ? WHERE owner = ?')
        .run(identity.displayName, identity.picture, now, owner);
    }

    checkSignInAllowed(db, owner, identity);
    revokeToken(db, oldToken);
    db.prepare('DELETE FROM google_sessions WHERE expires <= ?').run(now);
    const twoFactorRequired = Boolean(db.prepare('SELECT enabled FROM account_two_factor WHERE owner = ?').get(owner)?.enabled);
    trimSessions(db, owner, twoFactorRequired);
    const token = secret();
    const maxAge = twoFactorRequired ? CHALLENGE_TTL : SESSION_TTL;
    db.prepare(`INSERT INTO google_sessions (
      id, token_hash, owner, created_at, last_seen, expires, mfa_pending, google_authenticated_at, google_authentication_strength
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      randomUUID(), hash(token), owner, now, now, now + maxAge, Number(twoFactorRequired),
      identity.googleAuthentication.authenticatedAt, identity.googleAuthentication.strength,
    );
    return { token, maxAge, twoFactorRequired, owner };
  });
}

export function revokeToken(db, token) {
  if (typeof token === 'string' && SESSION_TOKEN.test(token)) {
    db.prepare('DELETE FROM google_sessions WHERE token_hash = ?').run(hash(token));
  }
}

export function readSession(db, token, pending = false) {
  if (typeof token !== 'string' || !SESSION_TOKEN.test(token)) throw new WorkspaceError(401, 'sign_in_required');
  const now = nowSeconds();
  const identity = db.prepare(`
    SELECT s.id AS sessionId, s.created_at AS sessionCreatedAt, a.owner, a.email, a.display_name AS displayName, a.picture,
      a.created_at AS createdAt, a.last_sign_in AS lastSignIn, l.role,
      s.google_authenticated_at AS googleAuthenticatedAt, s.google_authentication_strength AS googleAuthenticationStrength
    FROM google_sessions s JOIN google_accounts a ON a.owner = s.owner
    JOIN google_allowlist l ON l.email = a.email
    WHERE s.token_hash = ? AND s.expires > ? AND s.mfa_pending = ? AND l.status = 'approved'
  `).get(hash(token), now, Number(pending));
  if (!identity) {
    throw new WorkspaceError(401, 'sign_in_required', undefined, endedByGoogle(db, hash(token)) ? GOOGLE_SECURITY_REASON : undefined);
  }
  db.prepare('UPDATE google_sessions SET last_seen = ? WHERE id = ? AND last_seen < ?').run(now, identity.sessionId, now - 60);
  return identity;
}

export function completePendingSession(db, sessionId) {
  const token = secret();
  const now = nowSeconds();
  const session = db.prepare(`UPDATE google_sessions SET token_hash = ?, created_at = ?, last_seen = ?, expires = ?, mfa_pending = 0
    WHERE id = ? AND expires > ? AND mfa_pending = 1 RETURNING owner`).get(hash(token), now, now, now + SESSION_TTL, sessionId, now);
  if (!session) throw new WorkspaceError(401, 'sign_in_required');
  trimSessions(db, session.owner, false, sessionId);
  return { token, maxAge: SESSION_TTL };
}

export function deleteGoogleAccount(db, email, owner) {
  if (owner) db.prepare('DELETE FROM accounts WHERE id = ?').run(owner);
  db.prepare('DELETE FROM google_allowlist WHERE email = ?').run(email);
}

export function manageMember(db, input, action, onChange) {
  const email = normalizeEmail(input);
  return transaction(db, () => {
    const account = db.prepare(`SELECT l.*, a.owner FROM google_allowlist l
      LEFT JOIN google_accounts a ON a.email = l.email WHERE l.email = ?`).get(email);
    if (!account) throw new WorkspaceError(404, 'account_not_found');
    if (account.role !== 'member') throw new WorkspaceError(403, 'admin_account_protected');
    if (action === 'suspend') {
      db.prepare("UPDATE google_allowlist SET status = 'suspended', code_hash = NULL, code_expires = NULL WHERE email = ?").run(email);
      if (account.owner) db.prepare('DELETE FROM google_sessions WHERE owner = ?').run(account.owner);
    } else if (action === 'remove') {
      deleteGoogleAccount(db, email, account.owner);
    } else {
      throw new WorkspaceError(400, 'invalid_action');
    }
    if (account.owner) onChange?.(account.owner);
    return account.owner;
  });
}
