/** Stands in for a reply with calendar details wherever someone other than its owner, or an AI model answering them, would read it. */
export const HIDDEN_REPLY = 'This reply used the owner’s private calendar, so it isn’t shared.';

export function proposalView(row) {
  const { data } = row;
  const waiting = ['choose', 'pending'].includes(row.status);
  return {
    id: row.id, kind: row.kind, status: waiting && row.expires < Date.now() ? 'expired' : row.status, revision: row.revision, expires: row.expires,
    scope: data.scope, recurring: data.recurring === true, before: data.before, after: data.after, calendarName: data.calendarName, hex: data.hex,
    conflicts: data.conflicts ?? [], notify: data.notify === true, guestCopy: data.guestCopy === true,
    ...(data.eventId && { target: data.eventId }), ...(row.status === 'choose' && { options: data.options }), ...(data.event && { event: data.event }), ...(data.error && { error: data.error }),
  };
}

function resolve(db, owner, items) {
  const find = db.prepare('SELECT * FROM calendar_proposals WHERE owner = ? AND id = ?');
  return items.flatMap((item) => {
    if (item.type === 'event') return [item];
    const row = find.get(owner, item.id);
    return row ? [{ type: 'proposal', proposal: proposalView({ ...row, data: JSON.parse(row.data) }) }] : [];
  });
}

/** Marks a reply as private to its owner and keeps the cards shown with it. */
export function saveCalendarReply(db, owner, conversation, message, items) {
  db.prepare('INSERT INTO calendar_replies VALUES (?, ?, ?, ?)').run(owner, conversation, message,
    JSON.stringify(items.map((item) => item.type === 'proposal' ? { type: 'proposal', id: item.proposal.id } : item)));
}

export function attachCalendarItems(db, owner, conversation, messages) {
  const rows = db.prepare('SELECT message, items FROM calendar_replies WHERE owner = ? AND conversation = ?').all(owner, conversation);
  const byMessage = new Map(rows.map(({ message, items }) => [message, items]));
  for (const entry of messages) {
    if (!byMessage.has(entry.id)) continue;
    const items = resolve(db, owner, JSON.parse(byMessage.get(entry.id)));
    if (items.length) entry.calendar = { items };
  }
  return messages;
}

export const calendarMarks = (db, owner, conversation) =>
  new Set(db.prepare('SELECT message FROM calendar_replies WHERE owner = ? AND conversation = ?').all(owner, conversation).map(({ message }) => message));

/** Adds a card to a saved reply, for a change the member started from one of its events. */
export function addCalendarItem(db, owner, conversation, message, item) {
  const { changes } = db.prepare(`UPDATE calendar_replies SET items = json_insert(items, '$[#]', json(?))
    WHERE owner = ? AND conversation = ? AND message = ? AND json_array_length(items) < 20`).run(JSON.stringify(item), owner, conversation, message);
  return changes > 0;
}
