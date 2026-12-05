import { randomUUID } from 'node:crypto';
import { GENERATION_CONTENT_TYPE, GENERATION_LEASE_AGE } from '../src/workspace-contract.ts';
import { GEMMA_CONTEXT_CHARS, GEMMA_MAX_OUTPUT } from '../src/gemma-relay-contract.ts';
import { adapters } from './provider-contract.ts';
import { transaction, count, WorkspaceError } from './storage.mjs';
import { finalizeUsage, providerError, recordDisabled, reserveUsage } from './usage.mjs';

const TIMEOUT = 55_000;
const REPLY_CHARS = 24_000;
const MAX_MESSAGES = 300;
const GEMMA_DAILY_LIMIT = 100;
const active = new Map();

export function stopAccountGenerations(owner) {
  for (const [key, controller] of active) {
    if (key.startsWith(owner + '/')) controller.abort();
  }
}

export function stopConversation(owner, id, prompt) {
  active.get(`${owner}/${id}/${prompt}`)?.abort();
  return { stopped: true };
}

function claim(db, owner, conversation, prompt) {
  return transaction(db, () => {
    const started = Date.now();
    db.prepare('DELETE FROM generations WHERE owner = ? AND conversation = ? AND completed = 0 AND started < ?')
      .run(owner, conversation, started - GENERATION_LEASE_AGE);
    const previous = db.prepare('SELECT reply, completed FROM generations WHERE owner = ? AND conversation = ? AND prompt = ?')
      .get(owner, conversation, prompt);
    if (previous?.completed) {
      const message = db.prepare('SELECT id, role, text, timestamp, finishReason FROM messages WHERE owner = ? AND conversation = ? AND id = ?')
        .get(owner, conversation, previous.reply);
      if (message) return { message };
    }

    const messages = db.prepare(`
      SELECT id, role, text FROM messages WHERE owner = ? AND conversation = ? ORDER BY sequence DESC LIMIT 16
    `).all(owner, conversation);
    if (!messages.length || messages[0].id !== prompt || messages[0].role !== 'user') {
      throw new WorkspaceError(409, 'prompt_not_current');
    }
    if (count(db, 'SELECT count(*) total FROM messages WHERE owner = ? AND conversation = ?', owner, conversation) >= MAX_MESSAGES) {
      throw new WorkspaceError(409, 'message_limit');
    }
    if (db.prepare('SELECT 1 FROM generations WHERE owner = ? AND conversation = ? AND completed = 0').get(owner, conversation)) {
      throw new WorkspaceError(409, 'generation_in_progress');
    }
    const reply = randomUUID();
    db.prepare('INSERT INTO generations(owner, conversation, prompt, reply, started) VALUES (?, ?, ?, ?, ?)')
      .run(owner, conversation, prompt, reply, started);

    const recent = [];
    let budget = GEMMA_CONTEXT_CHARS;
    for (const item of messages) {
      if (item.text.length > budget) break;
      recent.unshift({ role: item.role, text: item.text });
      budget -= item.text.length;
    }
    while (recent[0]?.role === 'assistant') recent.shift();
    return { reply, messages: recent };
  });
}

function release(db, owner, id, reply) {
  db.prepare('DELETE FROM generations WHERE owner = ? AND conversation = ? AND reply = ? AND completed = 0')
    .run(owner, id, reply);
}

function commitReply(db, owner, id, reply, text, finishReason) {
  const result = db.prepare('UPDATE generations SET completed = 1 WHERE owner = ? AND conversation = ? AND reply = ? AND completed = 0')
    .run(owner, id, reply);
  if (!result.changes) throw new WorkspaceError(409, 'prompt_not_current');
  if (count(db, 'SELECT count(*) total FROM messages WHERE owner = ? AND conversation = ?', owner, id) >= MAX_MESSAGES) {
    throw new WorkspaceError(409, 'message_limit');
  }
  const timestamp = new Date().toISOString();
  db.prepare("INSERT INTO messages(owner, conversation, id, role, text, timestamp, finishReason) VALUES (?, ?, ?, 'assistant', ?, ?, ?)")
    .run(owner, id, reply, text, timestamp, finishReason);
  db.prepare('UPDATE conversations SET updatedAt = ? WHERE owner = ? AND id = ?').run(timestamp, owner, id);
  return { id: reply, role: 'assistant', text, timestamp, finishReason };
}

function openStream(response) {
  response.writeHead(200, {
    'Content-Type': GENERATION_CONTENT_TYPE + '; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    'X-Content-Type-Options': 'nosniff',
  });
  response.flushHeaders();
}

export async function respondToConversation(db, response, { owner, subject, id, prompt, tone }) {
  const chat = db.prepare('SELECT provider FROM conversations WHERE owner = ? AND id = ?').get(owner, id);
  if (!chat) throw new WorkspaceError(404, 'conversation_not_found');
  const adapter = adapters.get(chat.provider);
  if (!adapter) {
    recordDisabled(db, subject, chat.provider);
    throw new WorkspaceError(409, 'provider_unavailable');
  }

  const job = claim(db, owner, id, prompt);
  const event = (value) => {
    if (!response.destroyed) response.write(JSON.stringify(value) + '\n');
  };
  if (job.message) {
    openStream(response);
    event({ type: 'done', message: job.message });
    response.end();
    return;
  }

  let reservation;
  try {
    reservation = reserveUsage(db, subject, chat.provider, chat.provider === 'Gemma' ? GEMMA_DAILY_LIMIT : Infinity, owner);
  } catch (error) {
    release(db, owner, id, job.reply);
    throw error;
  }

  const controller = new AbortController();
  const activeKey = `${owner}/${id}/${prompt}`;
  active.set(activeKey, controller);
  const disconnect = () => controller.abort();
  response.once('close', disconnect);
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(TIMEOUT)]);
  openStream(response);
  const heartbeat = setInterval(() => {
    if (!response.destroyed) response.write('\n');
  }, 10_000);
  let metered;
  try {
    const [model] = await adapter.models();
    if (!model) throw new WorkspaceError(409, 'provider_unavailable');
    db.prepare('UPDATE usage SET model = ? WHERE id = ?').run(model.id, reservation);
    const system = tone === 'playful'
      ? 'You are Habibi Intelligence, powered by Gemma 4. Answer accurately, concisely, and with a playful tone. Use $ for inline math and put display equations between $$ on separate lines.'
      : 'You are Habibi Intelligence, powered by Gemma 4. Answer clearly, accurately, and concisely. Use $ for inline math and put display equations between $$ on separate lines.';
    const input = {
      model: model.id, signal, maxOutputTokens: GEMMA_MAX_OUTPUT,
      messages: [{ role: 'system', text: system }, ...job.messages],
    };
    let result;
    if (adapter.stream) {
      for await (const piece of adapter.stream(input)) {
        signal.throwIfAborted();
        if (piece.type === 'delta') event(piece);
        if (piece.type === 'done') result = piece.result;
      }
    } else {
      result = await adapter.generate(input);
    }
    signal.throwIfAborted();
    metered = result?.usage;
    if (result?.finishReason === 'length' && !result.text.trim()) {
      throw new WorkspaceError(422, 'provider_output_limit');
    }
    if (typeof result?.text !== 'string' || !result.text.trim() || result.text.length > REPLY_CHARS) {
      throw new WorkspaceError(503, 'provider_unavailable');
    }
    const message = transaction(db, () => {
      const recorded = commitReply(db, owner, id, job.reply, result.text.trim(), result.finishReason ?? null);
      finalizeUsage(db, reservation, 'success', result.usage);
      return recorded;
    });
    event({ type: 'done', message });
  } catch (error) {
    transaction(db, () => {
      finalizeUsage(db, reservation, 'error', metered);
      release(db, owner, id, job.reply);
    });
    const code = error instanceof WorkspaceError ? error.message : providerError(adapter, error).message;
    event({ type: 'error', code });
  } finally {
    if (active.get(activeKey) === controller) active.delete(activeKey);
    clearInterval(heartbeat);
    response.off('close', disconnect);
    if (!response.destroyed) response.end();
  }
}
