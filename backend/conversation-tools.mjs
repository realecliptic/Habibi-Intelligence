import { checkImageStorage, imagePrompt } from './flux.mjs';
import { checkGeneratedStorage } from './generated-files.mjs';
import { validateAttachedText } from './attachments.mjs';
import {
  checkAttachmentStorage, ensureConversationCapacity, ensureConversationIdle, getConversation, transaction, WorkspaceError,
} from './storage.mjs';

const fail = (status, code) => { throw new WorkspaceError(status, code); };

export function listFolders(db, owner) {
  return db.prepare('SELECT id, name, color, icon FROM chat_folders WHERE owner = ? ORDER BY name COLLATE NOCASE, id').all(owner);
}

export function ensureFolderCapacity(db, owner) {
  if (db.prepare('SELECT count(*) AS total FROM chat_folders WHERE owner = ?').get(owner).total >= 30) fail(409, 'folder_limit');
}

export function saveFolder(db, owner, { id, name, color, icon }, create) {
  return transaction(db, () => {
    const existing = db.prepare('SELECT 1 FROM chat_folders WHERE owner = ? AND id = ?').get(owner, id);
    if (create && existing) fail(409, 'folder_conflict');
    if (!create && !existing) fail(404, 'folder_not_found');
    if (create) ensureFolderCapacity(db, owner);
    if (db.prepare('SELECT 1 FROM chat_folders WHERE owner = ? AND id <> ? AND search_fold(name) = ?')
      .get(owner, id, name.toLowerCase())) fail(409, 'folder_name_taken');
    db.prepare(`
      INSERT INTO chat_folders (owner, id, name, color, icon) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(owner, id) DO UPDATE SET name = excluded.name, color = excluded.color, icon = excluded.icon
    `).run(owner, id, name, color, icon);
    return listFolders(db, owner);
  });
}

export function removeFolder(db, owner, id) {
  return transaction(db, () => {
    if (!db.prepare('DELETE FROM chat_folders WHERE owner = ? AND id = ?').run(owner, id).changes) fail(404, 'folder_not_found');
    return listFolders(db, owner);
  });
}

export function organizeConversation(db, owner, id, changes) {
  return transaction(db, () => {
    const current = db.prepare('SELECT pinned, archived FROM conversations WHERE owner = ? AND id = ?').get(owner, id);
    if (!current) fail(404, 'conversation_not_found');
    const archived = changes.archived ?? Boolean(current.archived);
    if (archived && changes.pinned === true) fail(409, 'conversation_archived');
    const pinned = !archived && (changes.pinned ?? Boolean(current.pinned));
    db.prepare('UPDATE conversations SET pinned = ?, archived = ? WHERE owner = ? AND id = ?')
      .run(Number(pinned), Number(archived), owner, id);
    if (changes.folderId === null) {
      db.prepare('DELETE FROM chat_folder_membership WHERE owner = ? AND conversation = ?').run(owner, id);
    } else if (changes.folderId !== undefined) {
      if (!db.prepare('SELECT 1 FROM chat_folders WHERE owner = ? AND id = ?').get(owner, changes.folderId)) fail(404, 'folder_not_found');
      db.prepare(`
        INSERT INTO chat_folder_membership VALUES (?, ?, ?)
        ON CONFLICT(owner, conversation) DO UPDATE SET folder = excluded.folder
      `).run(owner, id, changes.folderId);
    }
    return getConversation(db, owner, id);
  });
}

export function editConversationMessage(db, owner, id, messageId, text, expectedUpdatedAt, expectedTail) {
  return transaction(db, () => {
    const chat = db.prepare('SELECT updatedAt FROM conversations WHERE owner = ? AND id = ?').get(owner, id);
    if (!chat) fail(404, 'conversation_not_found');
    const tail = db.prepare('SELECT id FROM messages WHERE owner = ? AND conversation = ? ORDER BY sequence DESC LIMIT 1').get(owner, id);
    if (chat.updatedAt !== expectedUpdatedAt || tail?.id !== expectedTail) fail(409, 'conversation_changed');
    ensureConversationIdle(db, owner, id);
    const original = db.prepare("SELECT sequence, text, attachments, imagePrompt FROM messages WHERE owner = ? AND conversation = ? AND id = ? AND role = 'user'")
      .get(owner, id, messageId);
    if (!original) fail(404, 'message_not_found');
    text = original.imagePrompt ? imagePrompt(text) : validateAttachedText(text, JSON.parse(original.attachments));
    if (original.text === text) return getConversation(db, owner, id);

    db.prepare('DELETE FROM generations WHERE owner = ? AND conversation = ? AND prompt = ?').run(owner, id, messageId);
    db.prepare('DELETE FROM messages WHERE owner = ? AND conversation = ? AND sequence > ?').run(owner, id, original.sequence);
    // A revision must advance even when two requests execute in the same millisecond.
    const timestamp = new Date(Math.max(Date.now(), Date.parse(chat.updatedAt) + 1)).toISOString();
    db.prepare('UPDATE messages SET text = ?, timestamp = ? WHERE sequence = ?').run(text, timestamp, original.sequence);
    db.prepare('UPDATE conversations SET updatedAt = ? WHERE owner = ? AND id = ?').run(timestamp, owner, id);
    return getConversation(db, owner, id);
  });
}

export function branchConversation(db, owner, sourceId, messageId, branchId) {
  return transaction(db, () => {
    const source = db.prepare('SELECT title, provider FROM conversations WHERE owner = ? AND id = ?').get(owner, sourceId);
    if (!source) fail(404, 'conversation_not_found');
    const through = db.prepare('SELECT sequence FROM messages WHERE owner = ? AND conversation = ? AND id = ?')
      .get(owner, sourceId, messageId);
    if (!through) fail(404, 'message_not_found');
    if (db.prepare('SELECT 1 FROM conversations WHERE owner = ? AND id = ?').get(owner, branchId)) fail(409, 'conversation_conflict');
    ensureConversationCapacity(db, owner);
    db.prepare('INSERT INTO conversations(owner, id, title, provider, updatedAt) VALUES (?, ?, ?, ?, ?)')
      .run(owner, branchId, source.title.slice(0, 91) + ' (branch)', source.provider, new Date().toISOString());
    db.prepare(`
      INSERT INTO messages(owner, conversation, id, role, text, timestamp, finishReason, attachments, author, authorRole, imagePrompt)
      SELECT owner, ?, id, role, text, timestamp, finishReason, attachments, author, authorRole, imagePrompt FROM messages
      WHERE owner = ? AND conversation = ? AND sequence <= ? ORDER BY sequence
    `).run(branchId, owner, sourceId, through.sequence);
    checkAttachmentStorage(db, owner, branchId);
    db.prepare(`INSERT INTO generated_images(owner, conversation, message, prompt, width, height, bytes, model)
      SELECT i.owner, ?, i.message, i.prompt, i.width, i.height, i.bytes, i.model FROM generated_images i
      JOIN messages m ON m.owner = i.owner AND m.conversation = i.conversation AND m.id = i.message
      WHERE i.owner = ? AND i.conversation = ? AND m.sequence <= ?`).run(branchId, owner, sourceId, through.sequence);
    checkImageStorage(db, owner, branchId);
    db.prepare(`INSERT INTO generated_files(owner, conversation, message, id, name, format, recipe, bytes)
      SELECT f.owner, ?, f.message, f.id, f.name, f.format, f.recipe, f.bytes FROM generated_files f
      JOIN messages m ON m.owner = f.owner AND m.conversation = f.conversation AND m.id = f.message
      WHERE f.owner = ? AND f.conversation = ? AND m.sequence <= ? ORDER BY f.rowid`).run(branchId, owner, sourceId, through.sequence);
    checkGeneratedStorage(db, owner, branchId);
    // Event cards come along. A change is approved where it was suggested, so its card stays there.
    db.prepare(`INSERT INTO calendar_replies(owner, conversation, message, items)
      SELECT r.owner, ?, r.message, (SELECT json_group_array(json(value)) FROM json_each(r.items) WHERE value ->> 'type' = 'event') FROM calendar_replies r
      JOIN messages m ON m.owner = r.owner AND m.conversation = r.conversation AND m.id = r.message
      WHERE r.owner = ? AND r.conversation = ? AND m.sequence <= ?`).run(branchId, owner, sourceId, through.sequence);
    db.prepare(`INSERT INTO place_replies(owner, conversation, message, items)
      SELECT r.owner, ?, r.message, r.items FROM place_replies r
      JOIN messages m ON m.owner = r.owner AND m.conversation = r.conversation AND m.id = r.message
      WHERE r.owner = ? AND r.conversation = ? AND m.sequence <= ?`).run(branchId, owner, sourceId, through.sequence);

    db.prepare(`
      INSERT INTO chat_folder_membership(owner, conversation, folder)
      SELECT owner, ?, folder FROM chat_folder_membership WHERE owner = ? AND conversation = ?
    `).run(branchId, owner, sourceId);
    return getConversation(db, owner, branchId);
  });
}

export function setReplyFeedback(db, owner, id, messageId, feedback) {
  return transaction(db, () => {
    const updated = db.prepare("UPDATE messages SET feedback = ? WHERE owner = ? AND conversation = ? AND id = ? AND role = 'assistant'")
      .run(feedback, owner, id, messageId);
    if (!updated.changes) fail(404, 'message_not_found');
    return getConversation(db, owner, id);
  });
}
