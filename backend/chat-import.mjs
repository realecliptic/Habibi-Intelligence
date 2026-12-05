import { createHash, randomUUID } from 'node:crypto';
import { MESSAGE_LIMIT, SAVE_PROVIDERS } from '../src/workspace-contract.ts';
import { count, transaction, WorkspaceError } from './storage.mjs';

function invalid() {
  throw new WorkspaceError(400, 'invalid_import');
}

function string(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) invalid();
  return value;
}

function timestamp(value) {
  string(value, 30);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) invalid();
  return date.toISOString();
}

export function importConversation(db, owner, source) {
  if (!source || typeof source !== 'object' || !SAVE_PROVIDERS.includes(source.provider) ||
      !Array.isArray(source.messages) || source.messages.length > 300) invalid();
  const sourceId = string(source.id, 128);
  const digest = createHash('sha256').update('habibi-import-v1:').update(sourceId).digest('hex');
  // Deterministic UUID with the UUIDv4 layout expected by the existing chat API.
  const id = [digest.slice(0, 8), digest.slice(8, 12), '4' + digest.slice(13, 16),
    '8' + digest.slice(17, 20), digest.slice(20, 32)].join('-');
  const title = string(source.title, 100);
  const updatedAt = timestamp(source.updatedAt);
  const messages = source.messages.map((message) => {
    if (!message || !['user', 'assistant'].includes(message.role)) invalid();
    const text = string(message.text, message.role === 'assistant' ? 24_000 : MESSAGE_LIMIT);
    return [owner, id, randomUUID(), message.role, text, timestamp(message.timestamp),
      message.role === 'assistant' && message.finishReason === 'length' ? 'length' : null];
  });

  return transaction(db, () => {
    if (db.prepare('SELECT 1 FROM conversations WHERE owner = ? AND id = ?').get(owner, id)) {
      return { imported: false };
    }
    if (count(db, 'SELECT count(*) total FROM conversations WHERE owner = ?', owner) >= 250) {
      throw new WorkspaceError(409, 'conversation_limit');
    }
    db.prepare('INSERT INTO conversations(owner, id, title, provider, updatedAt) VALUES (?, ?, ?, ?, ?)')
      .run(owner, id, title, source.provider, updatedAt);
    const insert = db.prepare(`
      INSERT INTO messages(owner, conversation, id, role, text, timestamp, finishReason) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const entry of messages) insert.run(...entry);
    return { imported: true };
  });
}
