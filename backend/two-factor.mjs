import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { completePendingSession } from './google-auth.mjs';
import { enforceRequestLimit, transaction, WorkspaceError } from './storage.mjs';

const ISSUER = 'Habibi Intelligence';
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const SETUP_TTL = 5 * 60;
const RECENT_SIGN_IN = 10 * 60;
const RECENT_GOOGLE_PASSWORD = 5 * 60;
const CODE_STEP = 30;
const nowSeconds = () => Math.floor(Date.now() / 1000);

function base32(bytes) {
  let encoded = '';
  let pending = 0;
  let bits = 0;
  for (const byte of bytes) {
    pending = (pending << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      encoded += ALPHABET[(pending >>> bits) & 31];
    }
  }
  if (bits) encoded += ALPHABET[(pending << (5 - bits)) & 31];
  return encoded;
}

export function mfaEncryptionKey(usageKey) {
  return Buffer.from(hkdfSync('sha256', Buffer.from(usageKey, 'hex'), Buffer.alloc(0), 'habibi-intelligence-totp-v1', 32));
}

function seal(key, owner, secret) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(owner));
  const data = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString('base64url');
}

function reveal(key, owner, value) {
  const data = Buffer.from(value, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(owner));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
}

export function totpAtStep(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const digits = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(digits).padStart(6, '0');
}

function matchingStep(secret, code, lastStep) {
  if (!/^\d{6}$/u.test(code)) return null;
  const reference = Math.floor(nowSeconds() / CODE_STEP);
  const received = Buffer.from(code);
  for (const step of [reference, reference - 1, reference + 1]) {
    if (step > lastStep && step >= 0 && timingSafeEqual(received, Buffer.from(totpAtStep(secret, step)))) return step;
  }
  return null;
}

const hashRecoveryCode = (code) => createHash('sha256').update(code).digest('hex');
const factor = (db, owner) => db.prepare('SELECT * FROM account_two_factor WHERE owner = ?').get(owner);
const invalidCode = () => new WorkspaceError(400, 'invalid_authenticator_code');
const normalizeCode = (code) => typeof code === 'string' && code.length <= 48 ? code.replace(/[\s-]/gu, '').toLowerCase() : '';

export function securityStatus(db, identity) {
  const row = factor(db, identity.owner);
  const authenticatedAt = identity.googleAuthenticatedAt;
  const strength = identity.googleAuthenticationStrength;
  return {
    enabled: Boolean(row?.enabled),
    recoveryCodesRemaining: row?.enabled ? JSON.parse(row.recovery_hashes).length : 0,
    ...(authenticatedAt || strength ? { googleAuthentication: { authenticatedAt, strength } } : {}),
  };
}

function requireRecentSignIn(identity, now) {
  if (identity.sessionCreatedAt <= now - RECENT_SIGN_IN) throw new WorkspaceError(409, 'recent_google_sign_in_required');
  const maxAge = identity.googleAuthenticationStrength === 'password' ? RECENT_GOOGLE_PASSWORD : RECENT_SIGN_IN;
  if (identity.googleAuthenticatedAt && identity.googleAuthenticatedAt <= now - maxAge) {
    throw new WorkspaceError(409, 'google_authentication_stale');
  }
}

export function beginTwoFactor(db, key, identity) {
  const now = nowSeconds();
  requireRecentSignIn(identity, now);
  return transaction(db, () => {
    const { owner, sessionId, email } = identity;
    if (factor(db, owner)?.enabled) throw new WorkspaceError(409, 'two_factor_already_enabled');
    const secret = randomBytes(20);
    const encoded = base32(secret);
    const recovery = Array.from({ length: 8 }, () => randomBytes(16).toString('hex'));
    const recoveryCodes = recovery.map((code) => code.match(/.{8}/gu).join('-'));
    db.prepare(`INSERT INTO account_two_factor (owner, encrypted_secret, recovery_hashes, setup_session, setup_expires)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(owner) DO UPDATE SET encrypted_secret = excluded.encrypted_secret,
      recovery_hashes = excluded.recovery_hashes, setup_session = excluded.setup_session, setup_expires = excluded.setup_expires`)
      .run(owner, seal(key, owner, secret), JSON.stringify(recovery.map(hashRecoveryCode)), sessionId, now + SETUP_TTL);
    const params = new URLSearchParams({ secret: encoded, issuer: ISSUER, algorithm: 'SHA1', digits: '6', period: String(CODE_STEP) });
    return { secret: encoded, uri: `otpauth://totp/${encodeURIComponent(ISSUER)}:${encodeURIComponent(email)}?${params}`, recoveryCodes };
  });
}

export function enableTwoFactor(db, key, identity, subject, proof) {
  enforceRequestLimit(db, 'mfa:' + subject, 5);
  return transaction(db, () => {
    const { owner, sessionId } = identity;
    const row = factor(db, owner);
    const now = nowSeconds();
    if (!row || row.enabled || row.setup_session !== sessionId || row.setup_expires <= now) {
      throw new WorkspaceError(409, 'two_factor_setup_expired');
    }
    requireRecentSignIn(identity, now);
    const step = matchingStep(reveal(key, owner, row.encrypted_secret), normalizeCode(proof), row.last_step);
    if (step === null) throw invalidCode();
    db.prepare('UPDATE account_two_factor SET enabled = 1, setup_session = NULL, setup_expires = NULL, last_step = ? WHERE owner = ?')
      .run(step, owner);
    db.prepare('DELETE FROM google_sessions WHERE owner = ? AND id <> ?').run(owner, sessionId);
    return securityStatus(db, identity);
  });
}

function verifyProof(db, key, owner, proof) {
  const row = factor(db, owner);
  if (!row?.enabled) throw new WorkspaceError(409, 'two_factor_not_enabled');
  const code = normalizeCode(proof);
  if (/^[a-f0-9]{32}$/u.test(code)) {
    const known = JSON.parse(row.recovery_hashes);
    const received = Buffer.from(hashRecoveryCode(code), 'hex');
    const remaining = known.filter((hash) => !timingSafeEqual(received, Buffer.from(hash, 'hex')));
    if (remaining.length === known.length) throw invalidCode();
    db.prepare('UPDATE account_two_factor SET recovery_hashes = ? WHERE owner = ?').run(JSON.stringify(remaining), owner);
    return;
  }
  const step = matchingStep(reveal(key, owner, row.encrypted_secret), code, row.last_step);
  if (step === null) throw invalidCode();
  db.prepare('UPDATE account_two_factor SET last_step = ? WHERE owner = ?').run(step, owner);
}

export function verifyPendingTwoFactor(db, key, identity, subject, proof) {
  enforceRequestLimit(db, 'mfa:' + subject, 5);
  return transaction(db, () => {
    verifyProof(db, key, identity.owner, proof);
    return completePendingSession(db, identity.sessionId);
  });
}

export function disableTwoFactor(db, key, identity, subject, proof) {
  enforceRequestLimit(db, 'mfa:' + subject, 5);
  return transaction(db, () => {
    verifyProof(db, key, identity.owner, proof);
    db.prepare('DELETE FROM account_two_factor WHERE owner = ?').run(identity.owner);
    db.prepare('DELETE FROM google_sessions WHERE owner = ? AND id <> ?').run(identity.owner, identity.sessionId);
    return securityStatus(db, identity);
  });
}
