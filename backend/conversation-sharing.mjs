import { createHash, createHmac, randomBytes } from 'node:crypto';
import { GENERATION_LEASE_AGE } from '../src/workspace-contract.ts';
import { attachGeneratedFiles, ensureConversationIdle, transaction, WorkspaceError } from './storage.mjs';
import { attachCalendarItems, calendarMarks, HIDDEN_REPLY } from './calendar/replies.mjs';
import { normalizeEmail } from './google-auth.mjs';
import { imagePrompt } from './flux.mjs';
import { validateAttachedText } from './attachments.mjs';

const fail = (status, code) => { throw new WorkspaceError(status, code); };
const hash = (token) => createHash('sha256').update(token).digest('hex');
const makeToken = (seed, key) => createHmac('sha256', key).update('conversation-share:' + seed).digest('hex');
const shared = (db, owner, id) => db.prepare('SELECT * FROM conversation_shares WHERE owner = ? AND conversation = ?').get(owner, id);

function ownerChat(db, owner, id) {
  const chat = db.prepare('SELECT id, title, provider FROM conversations WHERE owner = ? AND id = ?').get(owner, id);
  if (!chat) fail(404, 'conversation_not_found');
  return chat;
}

function checkOwnerAccess(db, owner) {
  if (!db.prepare(`SELECT 1 FROM google_accounts g JOIN google_allowlist l ON l.email = g.email
    WHERE g.owner = ? AND l.status = 'approved'`).get(owner)) fail(404, 'conversation_not_found');
}

function createShare(db, owner, id) {
  if (!shared(db, owner, id)) {
    ensureConversationIdle(db, owner, id);
    db.prepare('INSERT INTO conversation_shares (owner,conversation) VALUES (?,?)').run(owner, id);
  }
}

export function accessToShare(db, identity, owner, id, edit = false) {
  checkOwnerAccess(db, owner);
  const share = shared(db, owner, id);
  if (!share) fail(404, 'conversation_not_found');
  if (identity.owner === owner) return { role: 'owner', share };
  const member = db.prepare(`SELECT c.role, c.requestLimit FROM conversation_collaborators c
    JOIN google_allowlist a ON a.email = c.email AND a.status = 'approved'
    WHERE c.owner = ? AND c.conversation = ? AND c.email = ?`).get(owner, id, identity.email);
  if (!member) fail(404, 'conversation_not_found');
  if (edit && member.role !== 'editor') fail(403, 'share_view_only');
  return { ...member, share };
}

export function sharedWithMe(db, email) {
  return db.prepare(`SELECT c.owner, c.id, c.title, c.provider, c.updatedAt, s.role
    FROM conversation_collaborators s JOIN conversations c ON c.owner = s.owner AND c.id = s.conversation
    JOIN google_accounts g ON g.owner = c.owner JOIN google_allowlist l ON l.email = g.email AND l.status = 'approved'
    WHERE s.email = ? ORDER BY c.updatedAt DESC, c.id`).all(email);
}

export function sharingState(db, owner, id, key) {
  const chat = ownerChat(db, owner, id);
  const settings = shared(db, owner, id);
  const profile = db.prepare('SELECT display_name AS name, picture FROM google_accounts WHERE owner = ?').get(owner);
  const collaborators = db.prepare(`SELECT s.email, s.role, s.requestLimit, g.display_name AS name, g.picture,
    coalesce(u.requests, 0) AS requests, a.status
    FROM conversation_collaborators s JOIN google_allowlist a ON a.email = s.email
    LEFT JOIN google_accounts g ON g.email = s.email
    LEFT JOIN collaborator_usage u ON u.owner = s.owner AND u.conversation = s.conversation AND u.actor = g.owner
    WHERE s.owner = ? AND s.conversation = ? ORDER BY s.email`).all(owner, id);
  return {
    owner: profile ?? { name: 'Conversation owner', picture: null },
    provider: chat.provider,
    mode: settings?.mode ?? 'off',
    token: settings?.linkSeed ? makeToken(settings.linkSeed, key) : null,
    allowKey: settings?.allowKey === 1,
    collaborators,
    shared: Boolean(settings),
  };
}

export function changeShare(db, identity, id, key, method, body) {
  const owner = identity.owner;
  ownerChat(db, owner, id);
  return transaction(db, () => {
    if (method === 'PATCH') {
      const previous = shared(db, owner, id);
      const mode = body.mode ?? previous?.mode ?? 'off';
      if (!['off', 'restricted', 'anyone'].includes(mode) ||
          (body.rotate !== undefined && typeof body.rotate !== 'boolean') ||
          (body.allowKey !== undefined && typeof body.allowKey !== 'boolean')) fail(400, 'invalid_body');
      if (mode !== 'off' || previous) {
        if (!previous && body.acknowledged !== true) fail(400, 'share_confirmation_required');
        createShare(db, owner, id);
        const seed = mode === 'off' ? null : body.rotate || !previous?.linkSeed ? randomBytes(32).toString('hex') : previous.linkSeed;
        db.prepare(`UPDATE conversation_shares SET mode = ?, linkSeed = ?, linkHash = ?, allowKey = ?
          WHERE owner = ? AND conversation = ?`)
          .run(mode, seed, seed ? hash(makeToken(seed, key)) : null, Number(body.allowKey ?? previous?.allowKey ?? 0), owner, id);
      }
    } else if (method === 'PUT') {
      const email = normalizeEmail(body.email);
      const { role } = body;
      const limit = body.requestLimit ?? null;
      if (!['viewer', 'editor'].includes(role) || (limit !== null && (!Number.isSafeInteger(limit) || limit < 0 || limit > 10000))) {
        fail(400, 'invalid_body');
      }
      if (email === identity.email || !db.prepare("SELECT 1 FROM google_allowlist WHERE email = ? AND status = 'approved'").get(email)) {
        fail(400, 'share_account_unavailable');
      }
      if (!shared(db, owner, id) && body.acknowledged !== true) fail(400, 'share_confirmation_required');
      createShare(db, owner, id);
      db.prepare(`INSERT INTO conversation_collaborators(owner, conversation, email, role, requestLimit) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(owner, conversation, email) DO UPDATE SET role = excluded.role, requestLimit = excluded.requestLimit`)
        .run(owner, id, email, role, role === 'editor' ? limit : null);
    } else if (method === 'DELETE') {
      db.prepare('DELETE FROM conversation_collaborators WHERE owner = ? AND conversation = ? AND email = ?')
        .run(owner, id, normalizeEmail(body.email));
    } else fail(405, 'method_not_allowed');
    return sharingState(db, owner, id, key);
  });
}

export function removeCollaborator(db, owner, id, email) {
  db.prepare('DELETE FROM conversation_collaborators WHERE owner = ? AND conversation = ? AND email = ?').run(owner, id, email);
}

export function sharedConversation(db, owner, id, identity, role, previousRevision, imagesEnabled) {
  const { updatedAt, ...chat } = db.prepare('SELECT id, title, provider, updatedAt FROM conversations WHERE owner = ? AND id = ?').get(owner, id);
  const generating = Boolean(db.prepare(`SELECT 1 FROM generations WHERE owner = ? AND conversation = ? AND completed = 0 AND started >= ?`)
    .get(owner, id, Date.now() - GENERATION_LEASE_AGE));
  const keyAllowed = role !== 'viewer' && (role === 'owner' || chat.provider === 'Gemma' || shared(db, owner, id)?.allowKey === 1);
  const tail = db.prepare('SELECT count(*) AS count, max(sequence) AS last FROM messages WHERE owner = ? AND conversation = ?').get(owner, id);
  const revision = hash(JSON.stringify([chat.title, updatedAt, role, generating, keyAllowed, imagesEnabled, tail.count, tail.last]));
  if (revision === previousRevision) return { unchanged: true };
  const messages = db.prepare(`SELECT m.id, m.role, m.text, m.timestamp, m.finishReason, m.attachments, m.authorRole, m.imagePrompt, i.width, i.height, i.prompt AS promptId, i.model AS imageModel,
      CASE WHEN m.authorRole = 'owner' THEN ? ELSE m.author END AS sender,
      CASE WHEN g.display_name = g.email THEN NULL ELSE g.display_name END AS name, g.picture
    FROM messages m LEFT JOIN generated_images i ON i.owner = m.owner AND i.conversation = m.conversation AND i.message = m.id
    LEFT JOIN google_accounts g ON g.owner = CASE WHEN m.authorRole = 'owner' THEN ? ELSE m.author END
    WHERE m.owner = ? AND m.conversation = ? ORDER BY m.sequence`).all(owner, owner, owner, id)
    .map(({ sender, name, picture, authorRole, attachments, imagePrompt, width, height, promptId, imageModel, ...message }) => ({
      ...message,
      attachments: JSON.parse(attachments),
      ...(imagePrompt && { imagePrompt: true }), ...(width && { generatedImage: { width, height, ...(imageModel && { model: imageModel }), ...(promptId && { promptId }) } }),
      ...(message.role === 'user' && {
        author: { name: name ?? (authorRole === 'owner' ? 'Conversation owner' : 'Former collaborator'), picture, role: authorRole },
        mine: Boolean(identity && sender === identity.owner),
      }),
    }));
  attachGeneratedFiles(db, owner, id, messages);
  // Replies with calendar details are for the owner alone, in every kind of share.
  const mine = identity?.owner === owner;
  if (mine) attachCalendarItems(db, owner, id, messages);
  const marks = mine ? new Set() : calendarMarks(db, owner, id);
  const visible = messages.map((message) => marks.has(message.id)
    ? { id: message.id, role: message.role, text: HIDDEN_REPLY, timestamp: message.timestamp, attachments: [] } : message);
  return { ...chat, role, messages: visible, generating, keyAllowed, revision, uploadsSupported: true,
    fileGeneration: keyAllowed, ...(imagesEnabled !== undefined && { imageGeneration: imagesEnabled }) };
}

export function linkTarget(db, token, identity) {
  const settings = db.prepare('SELECT * FROM conversation_shares WHERE linkHash = ?').get(hash(token));
  if (!settings || settings.mode === 'off') fail(404, 'conversation_not_found');
  checkOwnerAccess(db, settings.owner);
  if (settings.mode === 'restricted') {
    if (!identity) fail(401, 'sign_in_required');
    accessToShare(db, identity, settings.owner, settings.conversation);
  }
  return settings;
}

export function changeSharedMessage(db, owner, id, actor, messageId, method, text) {
  return transaction(db, () => {
    ensureConversationIdle(db, owner, id);
    const entry = db.prepare("SELECT attachments, imagePrompt FROM messages WHERE owner = ? AND conversation = ? AND id = ? AND role = 'user' AND (author = ? OR ? = owner)")
      .get(owner, id, messageId, actor, actor);
    if (!entry) fail(404, 'message_not_found');
    db.prepare('DELETE FROM generations WHERE owner = ? AND conversation = ? AND prompt = ?').run(owner, id, messageId);
    if (method === 'DELETE') db.prepare('DELETE FROM messages WHERE owner = ? AND conversation = ? AND id = ?').run(owner, id, messageId);
    else db.prepare('UPDATE messages SET text = ? WHERE owner = ? AND conversation = ? AND id = ?')
      .run(entry.imagePrompt ? imagePrompt(text) : validateAttachedText(text, JSON.parse(entry.attachments)), owner, id, messageId);
    const { updatedAt } = db.prepare('SELECT updatedAt FROM conversations WHERE owner = ? AND id = ?').get(owner, id);
    db.prepare('UPDATE conversations SET updatedAt = ? WHERE owner = ? AND id = ?')
      .run(new Date(Math.max(Date.now(), Date.parse(updatedAt) + 1)).toISOString(), owner, id);
    return { updated: true };
  });
}
