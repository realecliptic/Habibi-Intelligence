import { personalImageUsage } from './flux.mjs';
import { pipeline } from 'node:stream/promises';
import { SAVE_PROVIDERS } from '../src/workspace-contract.ts';
import { MAX_ACCOUNTS, approveAccount, deleteGoogleAccount, manageMember, normalizeEmail, readSession, revokeToken } from './google-auth.mjs';
import { stopAccountGenerations } from './generation.mjs';
import { accountSecurityEvents, clearGoogleAlert } from './risc.mjs';
import { importConversation } from './chat-import.mjs';
import { listFolders } from './conversation-tools.mjs';
import { getConversation, listConversations, transaction, WorkspaceError } from './storage.mjs';
import { getUsage, hasWorkspaceLimits, modelUsage } from './usage.mjs';
import { memoryNotes } from './account-memory.mjs';
import { getChatSummary } from './chat-summaries.mjs';

function fail(status, code) {
  throw new WorkspaceError(status, code);
}

function detachUsage(db, subject) {
  db.prepare('DELETE FROM request_limits WHERE subject IN (?, ?)').run(subject, 'import:' + subject);
  db.prepare('DELETE FROM web_search_limits WHERE bucket = ?').run('account:' + subject);
  db.prepare("DELETE FROM usage WHERE subject = ? AND status = 'disabled'").run(subject);
  db.prepare("UPDATE usage SET subject = 'deleted', tokens = 0, tokens_known = 0 WHERE subject = ?").run(subject);
}

function activeSessions(db, { sessionId, owner }) {
  return db.prepare(`
    SELECT id, created_at AS createdAt, last_seen AS lastSeen, expires AS expiresAt, id = ? AS current
    FROM google_sessions WHERE owner = ? AND expires > ? AND mfa_pending = 0 ORDER BY current DESC, last_seen DESC
  `).all(sessionId, owner, Math.floor(Date.now() / 1000));
}

export function accountRoute(db, { method, path, body, identity, token, subjectFor }) {
  const { owner, email, sessionId, role } = identity;
  const subject = subjectFor(owner);
  if (path === '/account/sessions' && method === 'GET') {
    return { sessions: activeSessions(db, identity) };
  }
  if (path === '/account/sessions' && method === 'DELETE') {
    db.prepare('DELETE FROM google_sessions WHERE owner = ? AND id <> ?').run(owner, sessionId);
    return { revoked: true };
  }
  if (path.startsWith('/account/sessions/') && method === 'DELETE') {
    const id = path.slice('/account/sessions/'.length);
    if (id === sessionId) fail(400, 'use_sign_out');
    if (!db.prepare('DELETE FROM google_sessions WHERE owner = ? AND id = ?').run(owner, id).changes) {
      fail(404, 'session_not_found');
    }
    return { revoked: true };
  }
  if (path === '/account/logout' && method === 'POST') {
    revokeToken(db, token);
    return { signedOut: true };
  }
  if (path === '/account' && method === 'DELETE') {
    transaction(db, () => {
      deleteGoogleAccount(db, email, owner);
      detachUsage(db, subject);
    });
    stopAccountGenerations(owner);
    return { deleted: true };
  }
  if (path === '/conversations/import' && method === 'POST') return importConversation(db, owner, body.conversation, () => readSession(db, token));
  if (path === '/usage' && method === 'GET') return { usage: getUsage(db, subject, owner), models: modelUsage(db, subject), imageUsage: personalImageUsage(db, subject) };
  if (!path.startsWith('/admin/')) return;
  if (role !== 'admin') fail(403, 'admin_required');

  if (path === '/admin/accounts' && method === 'GET') {
    const accounts = db.prepare(`
      SELECT l.email, l.role, l.status, a.owner, a.display_name AS displayName, a.last_sign_in AS lastSignIn,
        CASE WHEN p.restriction IS NOT NULL THEN 'restricted' WHEN p.review_at IS NOT NULL THEN 'review' END AS googleAlert
      FROM google_allowlist l LEFT JOIN google_accounts a ON a.email = l.email
      LEFT JOIN google_protection p ON p.owner = a.owner ORDER BY l.role, l.email
    `).all();
    const limitsFor = db.prepare('SELECT provider, daily, monthly FROM account_provider_limits WHERE owner = ? ORDER BY provider');
    return {
      accounts: accounts.map(({ owner: accountId, ...account }) => ({
        ...account, linked: Boolean(accountId),
        limits: accountId ? limitsFor.all(accountId) : [],
        usage: accountId ? getUsage(db, subjectFor(accountId), accountId) : [],
      })),
      models: modelUsage(db),
      places: MAX_ACCOUNTS,
    };
  }
  if (path === '/admin/accounts' && method === 'POST') {
    if (body.action === 'approve') return approveAccount(db, body.email);
    if (body.action === 'clear-google-alert') return clearGoogleAlert(db, normalizeEmail(body.email));
    const target = manageMember(db, body.email, body.action,
      (owner) => { if (body.action === 'remove') detachUsage(db, subjectFor(owner)); });
    if (target) stopAccountGenerations(target);
    return { updated: true };
  }
  if (path === '/admin/accounts/limits' && method === 'PUT') {
    const target = db.prepare(`
      SELECT owner FROM google_accounts WHERE email = ?
    `).get(normalizeEmail(body.email));
    if (!target) fail(404, 'account_not_found');
    if (!SAVE_PROVIDERS.includes(body.provider) || !hasWorkspaceLimits(body.provider)) fail(400, 'invalid_provider');
    if (body.reset === true) {
      db.prepare('DELETE FROM account_provider_limits WHERE owner = ? AND provider = ?').run(target.owner, body.provider);
    } else {
      const { daily, monthly } = body;
      if (!Number.isSafeInteger(daily) || !Number.isSafeInteger(monthly) ||
          daily < 0 || daily > 1000 || monthly < daily || monthly > 10000) fail(400, 'invalid_limit');
      db.prepare(`
        INSERT INTO account_provider_limits VALUES (?, ?, ?, ?)
        ON CONFLICT(owner, provider) DO UPDATE SET daily = excluded.daily, monthly = excluded.monthly
      `).run(target.owner, body.provider, daily, monthly);
    }
    return { updated: true };
  }
}


export async function exportAccount(db, response, { identity, subject, token, calendar }) {
  const { owner, email, role } = identity;
  const { subject: googleSubject } = db.prepare('SELECT subject FROM google_accounts WHERE owner = ?').get(owner);
  const { preferences } = db.prepare('SELECT preferences FROM accounts WHERE id = ?').get(owner);
  const folders = listFolders(db, owner);
  const foldersById = new Map(folders.map((folder) => [folder.id, folder]));
  const metadata = {
    version: 1,
    account: { id: owner, email, googleSubject, displayName: identity.displayName, picture: identity.picture,
      createdAt: identity.createdAt, lastSignIn: identity.lastSignIn, role, status: 'approved' },
    preferences: JSON.parse(preferences),
    memoryNotes: memoryNotes(db, owner),
    folders,
    usage: getUsage(db, subject, owner),
    models: modelUsage(db, subject),
    sessions: activeSessions(db, identity),
    googleCalendar: calendar?.summary(owner) ?? null,
    googleSecurityEvents: accountSecurityEvents(db, owner),
    usageLog: db.prepare(`
      SELECT provider, model, timestamp, status, CASE WHEN tokens_known = 1 THEN tokens END AS tokens
      FROM usage WHERE subject = ? ORDER BY timestamp
    `).all(subject),
  };
  const chats = listConversations(db, owner);
  async function* contents() {
    yield JSON.stringify(metadata).slice(0, -1) + ',"conversations":[';
    let separator = '';
    for (const { id } of chats) {
      readSession(db, token);
      let chat;
      try {
        chat = getConversation(db, owner, id);
      } catch (error) {
        if (error instanceof WorkspaceError && error.message === 'conversation_not_found') continue;
        throw error;
      }
      const bytes = db.prepare('SELECT bytes FROM generated_images WHERE owner = ? AND conversation = ? AND message = ?');
      const recipes = db.prepare('SELECT recipe FROM generated_files WHERE owner = ? AND conversation = ? AND message = ? ORDER BY rowid');
      for (const message of chat.messages) {
        if (message.generatedImage) message.generatedImage.data = Buffer.from(bytes.get(owner, id, message.id).bytes).toString('base64');
        if (message.generatedFiles) {
          const rows = recipes.all(owner, id, message.id);
          message.generatedFiles = message.generatedFiles.map((file, index) => ({ ...file, recipe: JSON.parse(rows[index].recipe) }));
        }
      }
      const { summary } = getChatSummary(db, { ...chat, owner });
      yield separator + JSON.stringify({ ...chat, folder: foldersById.get(chat.folderId), ...(summary && { summary }) });
      separator = ',';
    }
    yield ']}';
  }
  response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  await pipeline(contents(), response);
}
