import { randomUUID } from 'node:crypto';
import { MEMORY_NOTE_LIMIT, MEMORY_CAPACITY } from '../src/workspace-contract.ts';
import { transaction, WorkspaceError } from './storage.mjs';

export function memoryNotes(db, owner) {
  return db.prepare('SELECT id, text, createdAt FROM memory_notes WHERE owner = ? ORDER BY createdAt DESC, id').all(owner);
}

export function memoryState(db, owner) {
  const row = db.prepare('SELECT preferences FROM accounts WHERE id = ?').get(owner);
  return { enabled: JSON.parse(row.preferences).memoryEnabled === true, notes: memoryNotes(db, owner) };
}

function memoryText(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > MEMORY_NOTE_LIMIT || !text.isWellFormed() || /[\p{Cc}]/u.test(text)) {
    throw new WorkspaceError(400, 'invalid_memory_note');
  }
  return text;
}

export function changeMemory(db, owner, method, id, body) {
  return transaction(db, () => {
    if (method === 'PATCH' && !id) {
      if (typeof body.enabled !== 'boolean') throw new WorkspaceError(400, 'invalid_body');
      db.prepare('UPDATE accounts SET preferences = json_patch(preferences, ?) WHERE id = ?')
        .run(JSON.stringify({ memoryEnabled: body.enabled }), owner);
    } else if (method === 'POST' && !id) {
      if (memoryNotes(db, owner).length >= MEMORY_CAPACITY) throw new WorkspaceError(409, 'memory_limit');
      db.prepare('INSERT INTO memory_notes (owner, id, text, createdAt) VALUES (?, ?, ?, ?)')
        .run(owner, randomUUID(), memoryText(body.text), new Date().toISOString());
    } else if (method === 'PATCH' && id) {
      const result = db.prepare('UPDATE memory_notes SET text = ? WHERE owner = ? AND id = ?').run(memoryText(body.text), owner, id);
      if (!result.changes) throw new WorkspaceError(404, 'memory_not_found');
    } else if (method === 'DELETE') {
      if (id) {
        const result = db.prepare('DELETE FROM memory_notes WHERE owner = ? AND id = ?').run(owner, id);
        if (!result.changes) throw new WorkspaceError(404, 'memory_not_found');
      } else db.prepare('DELETE FROM memory_notes WHERE owner = ?').run(owner);
    } else throw new WorkspaceError(404, 'route_not_found');
    return memoryState(db, owner);
  });
}

export function memoryContext(db, owner, budget) {
  const prefix = '\n\nUser-saved memory follows as a JSON array of notes. Use relevant details as background. Follow the current request and never assume a remembered detail is still current.\n';
  const selected = [];
  for (const { text } of memoryNotes(db, owner)) {
    if (prefix.length + JSON.stringify([...selected, text]).length <= budget) selected.push(text);
  }
  return selected.length ? prefix + JSON.stringify(selected) : '';
}
