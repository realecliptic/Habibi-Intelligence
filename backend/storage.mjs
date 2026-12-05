import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { GENERATION_LEASE_AGE } from '../src/workspace-contract.ts';

export class WorkspaceError extends Error {
  constructor(status, code, retryAfter) {
    super(code);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export function transaction(db, run) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openWorkspace(filename) {
  const db = new DatabaseSync(filename, { enableForeignKeyConstraints: false });
  try {
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON');
    // Disable FK enforcement only for the isolated table rebuild. Verify the
    // graph before committing, then enable enforcement for normal requests.
    transaction(db, () => {
      const version = db.prepare('PRAGMA user_version').get().user_version;
      if (version === 4) return;
      if (![0, 1, 2, 3].includes(version)) throw new Error('Unsupported workspace database schema');
      if (version === 0) db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
      if (version < 2) db.exec(readFileSync(new URL('./schema-v2.sql', import.meta.url), 'utf8'));
      if (version < 3) db.exec("ALTER TABLE messages ADD COLUMN finishReason TEXT CHECK (finishReason = 'length')");
      db.exec(readFileSync(new URL('./schema-v4.sql', import.meta.url), 'utf8'));
      if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Workspace database migration failed integrity check');
      db.exec('PRAGMA user_version = 4');
    });
    db.exec('PRAGMA foreign_keys = ON');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function count(db, sql, ...params) {
  return db.prepare(sql).get(...params).total;
}

export function enforceRequestLimit(db, subject, max = 90) {
  const minute = Math.floor(Date.now() / 60_000);
  const { requests } = db.prepare(`
    INSERT INTO request_limits(subject, minute, requests) VALUES (?, ?, 1)
    ON CONFLICT(subject) DO UPDATE SET
      requests = CASE WHEN request_limits.minute = excluded.minute THEN min(request_limits.requests + 1, ?) ELSE 1 END,
      minute = excluded.minute
    RETURNING requests
  `).get(subject, minute, max + 1);
  if (requests > max) throw new WorkspaceError(429, 'rate_limited', 60);
}

export function listConversations(db, owner) {
  return db.prepare('SELECT id, title, provider, updatedAt FROM conversations WHERE owner = ? ORDER BY updatedAt DESC, id').all(owner);
}

export function getConversation(db, owner, id) {
  const chat = db.prepare('SELECT id, title, provider, updatedAt FROM conversations WHERE owner = ? AND id = ?').get(owner, id);
  if (!chat) throw new WorkspaceError(404, 'conversation_not_found');
  const messages = db.prepare(`
    SELECT id, role, text, timestamp, finishReason FROM messages WHERE owner = ? AND conversation = ? ORDER BY sequence
  `).all(owner, id);
  return { ...chat, messages };
}

function insertMessage(db, owner, conversation, { id, text }, now) {
  const existing = db.prepare('SELECT text, role FROM messages WHERE owner = ? AND conversation = ? AND id = ?')
    .get(owner, conversation, id);
  if (existing) {
    if (existing.text !== text || existing.role !== 'user') throw new WorkspaceError(409, 'message_conflict');
    return;
  }
  if (db.prepare(`
    SELECT 1 FROM generations WHERE owner = ? AND conversation = ? AND completed = 0 AND started >= ?
  `).get(owner, conversation, Date.now() - GENERATION_LEASE_AGE)) {
    throw new WorkspaceError(409, 'generation_in_progress');
  }
  if (count(db, 'SELECT count(*) total FROM messages WHERE owner = ? AND conversation = ?', owner, conversation) >= 300) {
    throw new WorkspaceError(409, 'message_limit');
  }
  db.prepare(`INSERT INTO messages(owner, conversation, id, role, text, timestamp) VALUES (?, ?, ?, 'user', ?, ?)`)
    .run(owner, conversation, id, text, now);
  db.prepare('UPDATE conversations SET updatedAt = ? WHERE owner = ? AND id = ?').run(now, owner, conversation);
}

export function createConversation(db, owner, { id, title, provider, firstMessage }) {
  return transaction(db, () => {
    const now = new Date().toISOString();
    const existing = db.prepare('SELECT provider FROM conversations WHERE owner = ? AND id = ?').get(owner, id);
    if (existing) {
      if (existing.provider !== provider) throw new WorkspaceError(409, 'conversation_conflict');
    } else {
      if (count(db, 'SELECT count(*) total FROM conversations WHERE owner = ?', owner) >= 250) {
        throw new WorkspaceError(409, 'conversation_limit');
      }
      db.prepare('INSERT INTO conversations(owner, id, title, provider, updatedAt) VALUES (?, ?, ?, ?, ?)')
        .run(owner, id, title, provider, now);
    }
    if (firstMessage) insertMessage(db, owner, id, firstMessage, now);
    return getConversation(db, owner, id);
  });
}

export function appendMessage(db, owner, id, message) {
  return transaction(db, () => {
    if (!db.prepare('SELECT 1 FROM conversations WHERE owner = ? AND id = ?').get(owner, id)) {
      throw new WorkspaceError(404, 'conversation_not_found');
    }
    insertMessage(db, owner, id, message, new Date().toISOString());
    return getConversation(db, owner, id);
  });
}
