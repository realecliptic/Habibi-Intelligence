import { FLUX_IMAGE_LIMIT, FLUX_MODEL, fluxImageSize } from '../src/flux-contract.ts';
import { checkImageStorage, imagePrompt } from './flux.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { FOLDER_COLORS, FOLDER_ICONS, SAVE_PROVIDERS } from '../src/workspace-contract.ts';
import { validateAttachedText, validatedAttachments } from './attachments.mjs';
import { checkAttachmentStorage, ensureConversationCapacity, transaction, WorkspaceError } from './storage.mjs';
import { ensureFolderCapacity } from './conversation-tools.mjs';
import { restoreGeneratedFiles, saveGeneratedFiles } from './generated-files.mjs';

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

function importFolder(db, owner, folder) {
  const name = string(folder.name, 48).trim();
  if (!FOLDER_COLORS.includes(folder.color) || !FOLDER_ICONS.includes(folder.icon)) invalid();
  const existing = db.prepare('SELECT id FROM chat_folders WHERE owner = ? AND search_fold(name) = ?').get(owner, name.toLowerCase());
  if (existing) return existing.id;
  ensureFolderCapacity(db, owner);
  const id = randomUUID();
  db.prepare('INSERT INTO chat_folders(owner, id, name, color, icon) VALUES (?, ?, ?, ?, ?)').run(owner, id, name, folder.color, folder.icon);
  return id;
}

export async function importConversation(db, owner, source, verify) {
  if (!source || typeof source !== 'object' || !SAVE_PROVIDERS.includes(source.provider) ||
      !Array.isArray(source.messages) || source.messages.length > 300) invalid();
  const sourceId = string(source.id, 128);
  const digest = createHash('sha256').update('habibi-import-v1:').update(sourceId).digest('hex');
  // Deterministic UUID with the UUIDv4 layout expected by the existing chat API.
  const id = [digest.slice(0, 8), digest.slice(8, 12), '4' + digest.slice(13, 16),
    '8' + digest.slice(17, 20), digest.slice(20, 32)].join('-');
  const title = string(source.title, 100);
  if (db.prepare('SELECT 1 FROM conversations WHERE owner = ? AND id = ?').get(owner, id)) return { imported: false };
  const updatedAt = timestamp(source.updatedAt);
  const images = [];
  const fileJobs = [];
  const promptIds = new Map();
  const messages = source.messages.map((message) => {
    if (!message || !['user', 'assistant'].includes(message.role)) invalid();
    const messageId = randomUUID();
    const isImagePrompt = message.role === 'user' && message.imagePrompt === true;
    if (isImagePrompt && typeof message.id === 'string') promptIds.set(message.id, messageId);
    let attachments = [];
    let text;
    try {
      if (message.role === 'user') {
        attachments = validatedAttachments(message.attachments);
        if (isImagePrompt && attachments.length) invalid();
        text = isImagePrompt ? imagePrompt(message.text) : validateAttachedText(message.text, attachments);
      } else text = string(message.text, 24_000);
    } catch (error) {
      if (error instanceof WorkspaceError) invalid();
      throw error;
    }
    if (message.generatedImage !== undefined) {
      const { data, model } = message.generatedImage ?? {};
      if (message.role !== 'assistant' || typeof data !== 'string' || data.length > 4 * Math.ceil(FLUX_IMAGE_LIMIT / 3)) invalid();
      const bytes = Buffer.from(data, 'base64');
      if (bytes.toString('base64') !== data) invalid();
      const size = fluxImageSize(bytes);
      if (!size) invalid();
      images.push([owner, id, messageId, promptIds.get(message.generatedImage.promptId) ?? null, size.width, size.height, bytes, model === FLUX_MODEL ? model : null]);
    }
    if (message.generatedFiles !== undefined) {
      if (message.role !== 'assistant' || message.generatedImage !== undefined) invalid();
      fileJobs.push({ messageId, input: message.generatedFiles });
    }
    return [owner, id, messageId, message.role, text, timestamp(message.timestamp),
      message.role === 'assistant' && message.finishReason === 'length' ? 'length' : null,
      message.role === 'assistant' && ['up', 'down'].includes(message.feedback) ? message.feedback : null, JSON.stringify(attachments), Number(isImagePrompt)];
  });

  let totalBytes = 0;
  for (const job of fileJobs) {
    try { job.files = await restoreGeneratedFiles(job.input); } catch { invalid(); }
    totalBytes += job.files.reduce((sum, file) => sum + file.size, 0);
    if (totalBytes > 10 * 1024 * 1024) invalid();
  }

  verify?.();
  return transaction(db, () => {
    if (db.prepare('SELECT 1 FROM conversations WHERE owner = ? AND id = ?').get(owner, id)) {
      return { imported: false };
    }
    ensureConversationCapacity(db, owner);
    const archived = source.archived === 1 || source.archived === true;
    const pinned = !archived && (source.pinned === 1 || source.pinned === true);
    db.prepare('INSERT INTO conversations(owner, id, title, provider, updatedAt, pinned, archived) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(owner, id, title, source.provider, updatedAt, Number(pinned), Number(archived));
    const insert = db.prepare(`
      INSERT INTO messages(owner, conversation, id, role, text, timestamp, finishReason, feedback, attachments, imagePrompt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const entry of messages) insert.run(...entry);
    checkAttachmentStorage(db, owner, id);
    if (images.length) {
      const save = db.prepare('INSERT INTO generated_images(owner, conversation, message, prompt, width, height, bytes, model) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
      for (const image of images) save.run(...image);
      checkImageStorage(db, owner, id);
    }
    for (const job of fileJobs) saveGeneratedFiles(db, owner, id, job.messageId, job.files);
    if (source.folder != null) {
      if (typeof source.folder !== 'object' || Array.isArray(source.folder)) invalid();
      const folder = importFolder(db, owner, source.folder);
      db.prepare('INSERT INTO chat_folder_membership(owner, conversation, folder) VALUES (?, ?, ?)').run(owner, id, folder);
    }
    return { imported: true };
  });
}
