import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { KEY_PROVIDERS } from '../src/workspace-contract.ts';
import { personalModels, personalProviderAdapter, validatePersonalKey } from './personal-providers.mjs';
import { WorkspaceError } from './storage.mjs';

export function integrationEncryptionKey(usageKey) {
  return Buffer.from(hkdfSync('sha256', Buffer.from(usageKey, 'hex'), Buffer.alloc(0), 'habibi-provider-keys-v1', 32));
}

export function seal(secret, bytes, owner, provider) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', bytes, nonce);
  cipher.setAAD(Buffer.from(owner + ':' + provider));
  const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString('base64url');
}

export function unseal(encrypted, bytes, owner, provider) {
  const data = Buffer.from(encrypted, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', bytes, data.subarray(0, 12));
  cipher.setAAD(Buffer.from(owner + ':' + provider));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8');
}

export function connectedProviders(db, owner) {
  return db.prepare('SELECT provider FROM provider_credentials WHERE owner = ? ORDER BY provider').all(owner).map(({ provider }) => provider);
}

export function listConnections(db, owner) {
  const connected = new Set(connectedProviders(db, owner));
  return KEY_PROVIDERS.map((provider) => ({ provider, connected: connected.has(provider), model: personalModels[provider].name }));
}

export async function verifyIntegrationKey(provider, value) {
  const key = typeof value === 'string' ? value.trim() : '';
  if (!/^[!-~]{16,512}$/u.test(key)) throw new WorkspaceError(400, 'invalid_provider_key');
  try {
    await validatePersonalKey(provider, key, AbortSignal.timeout(5000));
  } catch (error) {
    if ([400, 401, 403].includes(error?.status)) throw new WorkspaceError(400, 'invalid_provider_key');
    if (error?.status === 404) throw new WorkspaceError(400, 'provider_model_inaccessible');
    if (error?.status === 429 || error?.status === 402) throw new WorkspaceError(429, 'provider_rate_limited');
    throw new WorkspaceError(502, 'integration_unavailable');
  }
  return key;
}

export function providerCredentialVersion(db, owner, provider) {
  return db.prepare('SELECT encrypted_key FROM provider_credentials WHERE owner = ? AND provider = ?').get(owner, provider)?.encrypted_key;
}

export function storeProviderKey(db, owner, provider, key, bytes, expected) {
  if (providerCredentialVersion(db, owner, provider) !== expected) throw new WorkspaceError(409, 'integration_changed');
  db.prepare(`
    INSERT INTO provider_credentials VALUES (?, ?, ?)
    ON CONFLICT(owner, provider) DO UPDATE SET encrypted_key = excluded.encrypted_key
  `).run(owner, provider, seal(key, bytes, owner, provider));
}

export function removeProviderKey(db, owner, provider) {
  db.prepare('DELETE FROM provider_credentials WHERE owner = ? AND provider = ?').run(owner, provider);
}

export function personalAdapterFor(db, owner, provider, bytes) {
  if (!KEY_PROVIDERS.includes(provider)) return;
  const encrypted = providerCredentialVersion(db, owner, provider);
  if (!encrypted) return;
  let key;
  try { key = unseal(encrypted, bytes, owner, provider); }
  catch { throw new WorkspaceError(409, 'provider_key_rejected'); }
  return personalProviderAdapter(provider, key);
}
