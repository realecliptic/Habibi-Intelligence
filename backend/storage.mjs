import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { GENERATION_LEASE_AGE } from '../src/workspace-contract.ts';
import { plainReply } from '../src/sensitive-content.ts';
import { attachCalendarItems } from './calendar/replies.mjs';
import { attachPlaces } from './places/replies.mjs';
import { reducesSensitive } from './sensitive-content.mjs';

export class WorkspaceError extends Error {
  constructor(status, code, retryAfter, reason) {
    super(code);
    this.status = status;
    this.retryAfter = retryAfter;
    this.reason = reason;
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
      if (version === 22) return;
      if (![0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21].includes(version)) throw new Error('Unsupported workspace database schema');
      if (version === 0) db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
      if (version < 2) db.exec(readFileSync(new URL('./schema-v2.sql', import.meta.url), 'utf8'));
      if (version < 3) db.exec("ALTER TABLE messages ADD COLUMN finishReason TEXT CHECK (finishReason = 'length')");
      if (version < 4) db.exec(readFileSync(new URL('./schema-v4.sql', import.meta.url), 'utf8'));
      if (version < 5) db.exec('ALTER TABLE generations ADD COLUMN replacement TEXT; ALTER TABLE generations ADD COLUMN replaced TEXT');
      if (version < 6) db.exec('ALTER TABLE provider_limits ADD COLUMN paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1))');
      if (version < 7) db.exec('ALTER TABLE provider_limits ADD COLUMN model TEXT');
      if (version < 8) db.exec(readFileSync(new URL('./schema-v8.sql', import.meta.url), 'utf8'));
      if (version < 9) db.exec(readFileSync(new URL('./schema-v9.sql', import.meta.url), 'utf8'));
      if (version < 10) db.exec(readFileSync(new URL('./schema-v10.sql', import.meta.url), 'utf8'));
      if (version < 11) db.exec(readFileSync(new URL('./schema-v11.sql', import.meta.url), 'utf8'));
      if (version < 12) db.exec(readFileSync(new URL('./schema-v12.sql', import.meta.url), 'utf8'));
      if (version < 13) db.exec(readFileSync(new URL('./schema-v13.sql', import.meta.url), 'utf8'));
      if (version < 14) db.exec(readFileSync(new URL('./schema-v14.sql', import.meta.url), 'utf8'));
      if (version < 15) db.exec(readFileSync(new URL('./schema-v15.sql', import.meta.url), 'utf8'));
      if (version < 16) db.exec(readFileSync(new URL('./schema-v16.sql', import.meta.url), 'utf8'));
      if (version < 17) db.exec(readFileSync(new URL('./schema-v17.sql', import.meta.url), 'utf8'));
      if (version < 18) db.exec(readFileSync(new URL('./schema-v18.sql', import.meta.url), 'utf8'));
      if (version < 19) db.exec(readFileSync(new URL('./schema-v19.sql', import.meta.url), 'utf8'));
      if (version < 20) db.exec(readFileSync(new URL('./schema-v20.sql', import.meta.url), 'utf8'));
      if (version < 21) db.exec(readFileSync(new URL('./schema-v21.sql', import.meta.url), 'utf8'));
      db.exec(readFileSync(new URL('./schema-v22.sql', import.meta.url), 'utf8'));
      if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Workspace database migration failed integrity check');
      db.exec('PRAGMA user_version = 22');
    });
    db.exec('PRAGMA foreign_keys = ON');
    // Covered passages stay out of search results while the account reduces sensitive content.
    db.function('reply_text', { deterministic: true }, (value, hide) => plainReply(value, hide === 1));
    db.function('search_fold', { deterministic: true }, (value) => value.toLowerCase());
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
  return db.prepare(`${conversationSummary} WHERE c.owner = ? ORDER BY c.pinned DESC, c.updatedAt DESC, c.id`).all(owner);
}

const conversationSummary = `
  SELECT c.id, c.title, c.provider, c.updatedAt, c.pinned, c.archived, membership.folder AS folderId,
    EXISTS(SELECT 1 FROM conversation_shares s WHERE s.owner = c.owner AND s.conversation = c.id) AS shared
  FROM conversations c LEFT JOIN chat_folder_membership membership ON membership.owner = c.owner AND membership.conversation = c.id
`;

export function searchConversations(db, owner, query) {
  const limit = 25;
  const hits = db.prepare(`
    WITH matches AS MATERIALIZED (
      SELECT c.id, c.title, c.provider, c.updatedAt, c.archived,
        CASE WHEN instr(search_fold(c.title), $query) > 0 THEN 1 ELSE 0 END AS titleMatch,
        CASE WHEN instr(search_fold(c.title), $query) = 0 THEN (
          SELECT sequence FROM messages
          WHERE owner = c.owner AND conversation = c.id AND instr(search_fold(reply_text(text, $hide)), $query) > 0
          ORDER BY sequence DESC LIMIT 1
        ) END AS sequence
      FROM conversations c WHERE c.owner = $owner
    )
    SELECT c.id, c.title, c.provider, c.updatedAt, c.archived, m.id AS messageId,
      CASE WHEN m.sequence IS NOT NULL THEN
        CASE WHEN instr(search_fold(reply_text(m.text, $hide)), $query) > 33 THEN '…' ELSE '' END ||
        substr(reply_text(m.text, $hide), max(1, instr(search_fold(reply_text(m.text, $hide)), $query) - 32), max(112, length($query) + 48)) ||
        CASE WHEN length(reply_text(m.text, $hide)) >= max(1, instr(search_fold(reply_text(m.text, $hide)), $query) - 32) + max(112, length($query) + 48)
          THEN '…' ELSE '' END
      END AS excerpt
    FROM matches c LEFT JOIN messages m ON m.sequence = c.sequence AND m.owner = $owner
    WHERE c.titleMatch = 1 OR m.sequence IS NOT NULL
    ORDER BY c.titleMatch DESC, c.updatedAt DESC, c.id
    LIMIT $limit
  `).all({ query: query.toLowerCase(), owner, limit: limit + 1, hide: Number(reducesSensitive(db, owner)) });
  return { hits: hits.slice(0, limit), hasMore: hits.length > limit };
}

export function getConversation(db, owner, id) {
  const chat = db.prepare(`${conversationSummary} WHERE c.owner = ? AND c.id = ?`).get(owner, id);
  if (!chat) throw new WorkspaceError(404, 'conversation_not_found');
  const messages = db.prepare(`
    SELECT m.id, m.role, m.text, m.timestamp, m.finishReason, m.feedback, m.attachments, m.imagePrompt, i.width, i.height, i.prompt AS promptId, i.model AS imageModel
    FROM messages m LEFT JOIN generated_images i ON i.owner = m.owner AND i.conversation = m.conversation AND i.message = m.id
    WHERE m.owner = ? AND m.conversation = ? ORDER BY m.sequence
  `).all(owner, id).map(({ attachments, imagePrompt, width, height, promptId, imageModel, ...entry }) => ({
    ...entry, ...(attachments !== '[]' && { attachments: JSON.parse(attachments) }),
    ...(imagePrompt && { imagePrompt: true }), ...(width && { generatedImage: { width, height, ...(imageModel && { model: imageModel }), ...(promptId && { promptId }) } }),
  }));
  return { ...chat, messages: attachPlaces(db, owner, id, attachCalendarItems(db, owner, id, attachGeneratedFiles(db, owner, id, messages))) };
}

export function attachGeneratedFiles(db, owner, conversation, messages) {
  if (!messages.length) return messages;
  const rows = db.prepare(`SELECT message, id, name, format, length(bytes) AS size FROM generated_files
    WHERE owner = ? AND conversation = ? ORDER BY rowid`).all(owner, conversation);
  const byMessage = new Map();
  for (const { message, ...file } of rows) {
    if (!byMessage.has(message)) byMessage.set(message, []);
    byMessage.get(message).push(file);
  }
  for (const entry of messages) {
    const files = byMessage.get(entry.id);
    if (files) entry.generatedFiles = files;
  }
  return messages;
}

export function ensureConversationIdle(db, owner, conversation) {
  if (db.prepare(`
    SELECT 1 FROM generations WHERE owner = ? AND conversation = ? AND completed = 0 AND started >= ?
  `).get(owner, conversation, Date.now() - GENERATION_LEASE_AGE)) {
    throw new WorkspaceError(409, 'generation_in_progress');
  }
}

export function ensureConversationCapacity(db, owner) {
  if (count(db, 'SELECT count(*) total FROM conversations WHERE owner = ?', owner) >= 250) {
    throw new WorkspaceError(409, 'conversation_limit');
  }
}

export function checkAttachmentStorage(db, owner, conversation, extra = 0) {
  const bytes = (where, ...params) => db.prepare(`SELECT coalesce(sum(length(CAST(attachments AS BLOB)) - 2), 0) AS total
    FROM messages WHERE owner = ? AND attachments != '[]' ${where}`).get(owner, ...params).total;
  if (bytes('AND conversation = ?', conversation) + extra > 4 * 1024 * 1024 || bytes('') + extra > 32 * 1024 * 1024) {
    throw new WorkspaceError(409, 'attachment_capacity');
  }
}

function insertMessage(db, owner, conversation, { id, text, attachments = [], actor = null, imagePrompt = false }, now) {
  const files = JSON.stringify(attachments);
  const existing = db.prepare('SELECT text, role, author, attachments, imagePrompt FROM messages WHERE owner = ? AND conversation = ? AND id = ?')
    .get(owner, conversation, id);
  if (existing) {
    if (existing.text !== text || existing.role !== 'user' || existing.author !== actor || existing.attachments !== files || existing.imagePrompt !== Number(imagePrompt)) {
      throw new WorkspaceError(409, 'message_conflict');
    }
    return;
  }
  ensureConversationIdle(db, owner, conversation);
  if (count(db, 'SELECT count(*) total FROM messages WHERE owner = ? AND conversation = ?', owner, conversation) >= 300) {
    throw new WorkspaceError(409, 'message_limit');
  }
  if (attachments.length) checkAttachmentStorage(db, owner, conversation, Buffer.byteLength(files) - 2);
  db.prepare(`INSERT INTO messages(owner, conversation, id, role, text, timestamp, author, authorRole, attachments, imagePrompt)
    VALUES (?, ?, ?, 'user', ?, ?, ?, ?, ?, ?)`)
    .run(owner, conversation, id, text, now, actor, actor && actor !== owner ? 'editor' : 'owner', files, Number(imagePrompt));
  db.prepare('UPDATE conversations SET updatedAt = ? WHERE owner = ? AND id = ?').run(now, owner, conversation);
}

export function createConversation(db, owner, { id, title, provider, firstMessage }) {
  return transaction(db, () => {
    const now = new Date().toISOString();
    const existing = db.prepare('SELECT provider FROM conversations WHERE owner = ? AND id = ?').get(owner, id);
    if (existing) {
      if (existing.provider !== provider) throw new WorkspaceError(409, 'conversation_conflict');
    } else {
      ensureConversationCapacity(db, owner);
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
