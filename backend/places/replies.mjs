/** Keeps what a search looked for and which places it found. Never a position, and none of a source's details. */
export function savePlaces(db, owner, conversation, message, items) {
  db.prepare('INSERT INTO place_replies VALUES (?, ?, ?, ?)').run(owner, conversation, message, JSON.stringify(items.map(({ places: _, ...item }) => item)));
}

/** For the owner alone. Someone who reads a shared chat sees only the text. */
export function attachPlaces(db, owner, conversation, messages) {
  const rows = db.prepare('SELECT message, items FROM place_replies WHERE owner = ? AND conversation = ?').all(owner, conversation);
  const byMessage = new Map(rows.map(({ message, items }) => [message, items]));
  for (const entry of messages) if (byMessage.has(entry.id)) entry.places = JSON.parse(byMessage.get(entry.id));
  return messages;
}
