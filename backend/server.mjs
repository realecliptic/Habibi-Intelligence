import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BODY_LIMIT, MESSAGE_LIMIT, SAVE_PROVIDERS } from '../src/workspace-contract.ts';
import {
  appendMessage, createConversation, enforceRequestLimit, getConversation, listConversations,
  openWorkspace, transaction, WorkspaceError,
} from './storage.mjs';
import { getUsage, pruneUsage } from './usage.mjs';
import { respondToConversation, stopConversation } from './generation.mjs';
import { adapters } from './provider-contract.ts';
import { gemmaAdapter } from './gemma.ts';

const userId = /^[1-9]\d{16,19}$/u;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;

function fail(status, code) {
  throw new WorkspaceError(status, code);
}

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'invalid_body');
  return value;
}

function text(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(400, 'invalid_text');
  return value.trim();
}

function identifier(value) {
  if (typeof value !== 'string' || !uuid.test(value)) fail(400, 'invalid_id');
  return value;
}

function provider(value) {
  if (!SAVE_PROVIDERS.includes(value)) fail(400, 'invalid_provider');
  return value;
}

async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') fail(415, 'json_required');
  if (Number(request.headers['content-length']) > BODY_LIMIT) fail(413, 'body_too_large');
  const chunks = [];
  let bytes = 0;
  // Node can send the rejection before closing a request with an oversized body.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > BODY_LIMIT) fail(413, 'body_too_large');
    chunks.push(chunk);
  }
  try {
    return object(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  } catch {
    return fail(400, 'invalid_body');
  }
}

function message(value) {
  const body = object(value);
  return { id: identifier(body.id), text: text(body.text, MESSAGE_LIMIT) };
}

function preferences(value) {
  const result = {};
  for (const [key, setting] of Object.entries(value)) {
    if (key === 'theme' && ['light', 'dark', 'system'].includes(setting)) result.theme = setting;
    else if (key === 'responseMode' && ['standard', 'playful'].includes(setting)) result.responseMode = setting;
    else if (key === 'provider') result.provider = provider(setting);
    else fail(400, 'invalid_preference');
  }
  return result;
}

function acceptableLimit(value, maximum) {
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) fail(400, 'invalid_limit');
  return value;
}

function send(response, status, body, headers = {}) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  response.end(JSON.stringify(body));
}

function route(db, method, path, owner, subject, admin, body) {
  if (path === '/' && method === 'GET') {
    const account = db.prepare('SELECT preferences FROM accounts WHERE id = ?').get(owner);
    const availableProviders = [...adapters.keys()];
    return {
      role: admin ? 'admin' : 'member',
      preferences: JSON.parse(account.preferences),
      conversations: listConversations(db, owner),
      ...(availableProviders.length ? { availableProviders } : {}),
    };
  }
  if (path === '/preferences' && method === 'PATCH') {
    const changes = JSON.stringify(preferences(body));
    const updated = db.prepare('UPDATE accounts SET preferences = json_patch(preferences, ?) WHERE id = ? RETURNING preferences')
      .get(changes, owner);
    return { preferences: JSON.parse(updated.preferences) };
  }
  if (path === '/account' && method === 'DELETE') {
    transaction(db, () => {
      db.prepare("DELETE FROM usage WHERE subject = ? AND status = 'disabled'").run(subject);
      db.prepare("UPDATE usage SET tokens = 0 WHERE subject = ?").run(subject);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(owner);
    });
    return { deleted: true };
  }
  if (path === '/usage' && method === 'GET') return { usage: getUsage(db, subject) };
  if (path === '/conversations' && method === 'POST') {
    return createConversation(db, owner, {
      id: identifier(body.id), title: text(body.title, 100), provider: provider(body.provider),
      firstMessage: body.firstMessage === undefined ? undefined : message(body.firstMessage),
    });
  }
  const conversation = /^\/conversations\/([^/]+)(?:\/(messages))?$/u.exec(path);
  if (conversation) {
    const [, rawId, action] = conversation;
    const id = identifier(rawId);
    if (action === 'messages' && method === 'POST') return appendMessage(db, owner, id, message(body));
    if (!action && method === 'GET') return getConversation(db, owner, id);
    if (!action && method === 'PATCH') {
      const title = text(body.title, 100);
      return transaction(db, () => {
        db.prepare('UPDATE conversations SET title = ?, updatedAt = ? WHERE owner = ? AND id = ?')
          .run(title, new Date().toISOString(), owner, id);
        return getConversation(db, owner, id);
      });
    }
    if (!action && method === 'DELETE') {
      const { changes } = db.prepare('DELETE FROM conversations WHERE owner = ? AND id = ?').run(owner, id);
      if (!changes) fail(404, 'conversation_not_found');
      return { deleted: true };
    }
    return fail(405, 'method_not_allowed');
  }
  if (path.startsWith('/admin/')) {
    if (!admin) fail(403, 'admin_required');
    if (path === '/admin/limits' && method === 'GET') {
      return { limits: db.prepare('SELECT * FROM provider_limits ORDER BY provider').all() };
    }
    if (path === '/admin/limits' && method === 'PUT') {
      const selected = provider(body.provider);
      const perMinute = acceptableLimit(body.perMinute, 60);
      const daily = acceptableLimit(body.daily, 1000);
      const monthly = acceptableLimit(body.monthly, 10000);
      const globalMonthly = acceptableLimit(body.globalMonthly, 100000);
      if (perMinute > daily || daily > monthly || monthly > globalMonthly) fail(400, 'invalid_limit');
      db.prepare('UPDATE provider_limits SET perMinute = ?, daily = ?, monthly = ?, globalMonthly = ? WHERE provider = ?')
        .run(perMinute, daily, monthly, globalMonthly, selected);
      return { updated: true };
    }
  }
  return fail(404, 'route_not_found');
}

export function createWorkspaceServer({ db, key, usageKey, admins = [] }) {
  const validKey = (value) => /^[a-f0-9]{64}$/u.test(value ?? '');
  if (!validKey(key) || !validKey(usageKey) || key === usageKey || admins.some((id) => !userId.test(id))) {
    throw new Error('Invalid workspace server configuration');
  }
  const expected = Buffer.from('Bearer ' + key);
  const adminIds = new Set(admins);
  const server = createServer({ requestTimeout: 12_000, headersTimeout: 8000 }, async (request, response) => {
    try {
      const actual = Buffer.from(request.headers.authorization ?? '');
      const owner = request.headers['x-hi-identity'];
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected) || typeof owner !== 'string' || !userId.test(owner)) {
        fail(401, 'unauthorized');
      }
      const method = request.method;
      if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) fail(405, 'method_not_allowed');
      const path = new URL(request.url, 'http://127.0.0.1').pathname;
      const body = ['POST', 'PATCH', 'PUT'].includes(method) ? await readJson(request) : undefined;
      const subject = createHmac('sha256', usageKey).update(owner).digest('hex');
      enforceRequestLimit(db, subject);
      // Provision on the first request for a verified identity, with no Discord profile data.
      db.prepare("INSERT INTO accounts(id) VALUES (?) ON CONFLICT DO NOTHING").run(owner);
      const generatePath = method === 'POST' && /^\/conversations\/([^/]+)\/(generate|stop)$/u.exec(path);
      if (generatePath) {
        const id = identifier(generatePath[1]);
        const prompt = identifier(body.promptId);
        if (generatePath[2] === 'stop') {
          send(response, 200, stopConversation(owner, id, prompt));
          return;
        }
        const tone = body.tone === 'playful' ? 'playful' : 'standard';
        await respondToConversation(db, response, { owner, subject, id, prompt, tone });
        return;
      }
      send(response, 200, route(db, method, path, owner, subject, adminIds.has(owner), body));
    } catch (error) {
      if (response.headersSent) {
        response.destroy();
        console.error(JSON.stringify({ event: 'workspace_stream_failed' }));
        return;
      }
      if (error instanceof WorkspaceError) {
        const headers = error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : {};
        if (error.status === 413) headers.Connection = 'close';
        send(response, error.status, { error: error.message }, headers);
      } else {
        console.error(JSON.stringify({ event: 'workspace_request_failed' }));
        send(response, 500, { error: 'internal_error' });
      }
    }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.umask(0o077);
  if (process.env.HI_GEMMA_ENABLED === 'true' && process.env.HI_WORKERS_FREE_VERIFIED === 'true') {
    adapters.set('Gemma', gemmaAdapter({
      key: process.env.HI_BACKEND_KEY ?? '',
    }));
  }
  const file = resolve(process.env.HI_DB_PATH ?? 'backend/data/workspace.sqlite');
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = openWorkspace(file);
  pruneUsage(db);
  const retention = setInterval(() => pruneUsage(db), 60 * 60 * 1000);
  retention.unref();
  const admins = (process.env.HI_ADMIN_IDS ?? '').split(',').map((id) => id.trim()).filter(Boolean);
  const server = createWorkspaceServer({
    db, key: process.env.HI_BACKEND_KEY, usageKey: process.env.HI_USAGE_KEY, admins,
  });
  server.listen(Number(process.env.HI_BACKEND_PORT ?? 8788), '127.0.0.1', () => {
    console.log(JSON.stringify({ event: 'workspace_backend_ready', port: server.address().port }));
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(() => db.close()));
  }
}
