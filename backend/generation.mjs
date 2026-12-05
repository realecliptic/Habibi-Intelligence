import { randomUUID } from 'node:crypto';
import { GENERATION_CONTENT_TYPE, GENERATION_LEASE_AGE } from '../src/workspace-contract.ts';
import { GEMMA_CONTEXT_CHARS, GEMMA_MAX_OUTPUT } from '../src/gemma-relay-contract.ts';
import { transaction, count, WorkspaceError } from './storage.mjs';
import { finalizeUsage, providerAdapter, providerError, reserveUsage } from './usage.mjs';

const TIMEOUT = 55_000;
const REPLY_CHARS = 24_000;
const MAX_MESSAGES = 300;
const GEMMA_DAILY_LIMIT = 100;
const active = new Map();

export function stopAccountGenerations(owner) {
  for (const [key, { controller }] of active) {
    if (key.startsWith(owner + '/')) controller.abort();
  }
}

export async function stopConversation(owner, id, prompt, attemptId) {
  const job = active.get(`${owner}/${id}/${prompt}`);
  if (job && job.attemptId === attemptId) {
    job.controller.abort();
    let timeout;
    try {
      await Promise.race([job.finished, new Promise((resolve) => { timeout = setTimeout(resolve, 2000); })]);
    } finally {
      clearTimeout(timeout);
    }
  }
  return { stopped: true };
}

function claim(db, owner, conversation, prompt, replace) {
  return transaction(db, () => {
    const started = Date.now();
    db.prepare(`UPDATE generations SET replacement = NULL, completed = 1
      WHERE owner = ? AND conversation = ? AND replacement IS NOT NULL AND completed = 0 AND started < ?`)
      .run(owner, conversation, started - GENERATION_LEASE_AGE);
    db.prepare('DELETE FROM generations WHERE owner = ? AND conversation = ? AND completed = 0 AND started < ?')
      .run(owner, conversation, started - GENERATION_LEASE_AGE);
    const previous = db.prepare('SELECT reply, replaced, completed FROM generations WHERE owner = ? AND conversation = ? AND prompt = ?')
      .get(owner, conversation, prompt);
    if (previous?.completed && (!replace || previous.replaced === replace)) {
      const message = db.prepare('SELECT id, role, text, timestamp, finishReason FROM messages WHERE owner = ? AND conversation = ? AND id = ?')
        .get(owner, conversation, previous.reply);
      if (message) return { message };
    }
    if (db.prepare('SELECT 1 FROM generations WHERE owner = ? AND conversation = ? AND completed = 0').get(owner, conversation)) {
      throw new WorkspaceError(409, 'generation_in_progress');
    }

    const messages = db.prepare(`
      SELECT id, role, text FROM messages WHERE owner = ? AND conversation = ? ORDER BY sequence DESC LIMIT ?
    `).all(owner, conversation, replace ? 17 : 16);
    if (replace) {
      const lastReply = messages.shift();
      if (lastReply?.id !== replace || lastReply.role !== 'assistant' || (previous && previous.reply !== replace)) {
        throw new WorkspaceError(409, 'prompt_not_current');
      }
    }
    if (messages[0]?.id !== prompt || messages[0].role !== 'user') {
      throw new WorkspaceError(409, 'prompt_not_current');
    }
    if (!replace && count(db, 'SELECT count(*) total FROM messages WHERE owner = ? AND conversation = ?', owner, conversation) >= MAX_MESSAGES) {
      throw new WorkspaceError(409, 'message_limit');
    }
    const reply = randomUUID();
    if (replace) {
      db.prepare(`INSERT INTO generations(owner, conversation, prompt, reply, started, replacement)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(owner, conversation, prompt) DO UPDATE SET
        started = excluded.started, replacement = excluded.replacement, completed = 0`)
        .run(owner, conversation, prompt, replace, started, reply);
    } else {
      db.prepare('INSERT INTO generations(owner, conversation, prompt, reply, started) VALUES (?, ?, ?, ?, ?)')
        .run(owner, conversation, prompt, reply, started);
    }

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

function release(db, owner, id, reply, replace) {
  if (replace) {
    db.prepare(`UPDATE generations SET replacement = NULL, completed = 1
      WHERE owner = ? AND conversation = ? AND replacement = ? AND completed = 0`).run(owner, id, reply);
  } else {
    db.prepare(`DELETE FROM generations WHERE owner = ? AND conversation = ? AND reply = ?
      AND replacement IS NULL AND completed = 0`).run(owner, id, reply);
  }
}

function commitReply(db, owner, id, reply, replace, text, finishReason) {
  const result = replace
    ? db.prepare(`UPDATE generations SET completed = 1, replaced = reply, reply = replacement, replacement = NULL
        WHERE owner = ? AND conversation = ? AND replacement = ? AND completed = 0`).run(owner, id, reply)
    : db.prepare(`UPDATE generations SET completed = 1 WHERE owner = ? AND conversation = ? AND reply = ?
        AND replacement IS NULL AND completed = 0`).run(owner, id, reply);
  if (!result.changes) throw new WorkspaceError(409, 'prompt_not_current');
  const timestamp = new Date().toISOString();
  if (replace) {
    const updated = db.prepare(`UPDATE messages SET id = ?, text = ?, timestamp = ?, finishReason = ?
      WHERE owner = ? AND conversation = ? AND id = ? AND role = 'assistant'`).run(reply, text, timestamp, finishReason, owner, id, replace);
    if (!updated.changes) throw new WorkspaceError(409, 'prompt_not_current');
  } else {
    if (count(db, 'SELECT count(*) total FROM messages WHERE owner = ? AND conversation = ?', owner, id) >= MAX_MESSAGES) {
      throw new WorkspaceError(409, 'message_limit');
    }
    db.prepare("INSERT INTO messages(owner, conversation, id, role, text, timestamp, finishReason) VALUES (?, ?, ?, 'assistant', ?, ?, ?)")
      .run(owner, id, reply, text, timestamp, finishReason);
  }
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

export async function respondToConversation(db, response, { owner, subject, id, prompt, tone, replace, attemptId }) {
  const chat = db.prepare('SELECT provider FROM conversations WHERE owner = ? AND id = ?').get(owner, id);
  if (!chat) throw new WorkspaceError(404, 'conversation_not_found');
  const adapter = providerAdapter(db, subject, chat.provider);

  const job = claim(db, owner, id, prompt, replace);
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
    release(db, owner, id, job.reply, replace);
    throw error;
  }

  const controller = new AbortController();
  const finished = Promise.withResolvers();
  const activeKey = `${owner}/${id}/${prompt}`;
  active.set(activeKey, { controller, attemptId, finished: finished.promise });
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
    if (db.prepare('SELECT paused FROM provider_limits WHERE provider = ?').get(chat.provider).paused) {
      throw new WorkspaceError(409, 'provider_paused');
    }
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
      const recorded = commitReply(db, owner, id, job.reply, replace, result.text.trim(), result.finishReason ?? null);
      finalizeUsage(db, reservation, 'success', result.usage);
      return recorded;
    });
    event({ type: 'done', message });
  } catch (error) {
    transaction(db, () => {
      finalizeUsage(db, reservation, 'error', metered);
      release(db, owner, id, job.reply, replace);
    });
    const code = error instanceof WorkspaceError ? error.message : providerError(adapter, error).message;
    event({ type: 'error', code });
  } finally {
    if (active.get(activeKey)?.controller === controller) active.delete(activeKey);
    finished.resolve();
    clearInterval(heartbeat);
    response.off('close', disconnect);
    if (!response.destroyed) response.end();
  }
}
