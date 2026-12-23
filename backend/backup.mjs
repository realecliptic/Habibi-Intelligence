import { DatabaseSync, backup } from 'node:sqlite';
import { mkdir, link, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

function verify(db) {
  const check = db.prepare('PRAGMA integrity_check').all();
  if (check.length !== 1 || check[0].integrity_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get() ||
      ![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22].includes(db.prepare('PRAGMA user_version').get().user_version)) throw new Error('Invalid workspace database');
}

async function copy(source, destination) {
  if (source === destination) throw new Error('Choose a different destination');
  const db = new DatabaseSync(source, { readOnly: true });
  const pending = destination + '.' + randomUUID() + '.partial';
  try {
    verify(db);
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    await backup(db, pending);
    const snapshot = new DatabaseSync(pending);
    try {
      verify(snapshot);
      const version = snapshot.prepare('PRAGMA user_version').get().user_version;
      if (version >= 4) {
        snapshot.exec(`PRAGMA journal_mode = DELETE; PRAGMA secure_delete = ON;
          BEGIN IMMEDIATE;
          ${version >= 18 ? 'DELETE FROM push_deliveries; DELETE FROM push_devices;' : ''}
          DELETE FROM google_sessions;
          DELETE FROM google_challenges;
          UPDATE google_allowlist SET code_hash = NULL, code_expires = NULL;`);
        if (version >= 8) snapshot.exec('DELETE FROM account_two_factor WHERE enabled = 0');
        if (version >= 20) snapshot.exec('DELETE FROM ended_sessions');
        // A backup must not hold a way into anyone's calendar. Members connect again after a restore.
        if (version >= 21) snapshot.exec('DELETE FROM calendar_oauth; UPDATE calendar_connections SET refresh_token = NULL');
        if (version >= 11) snapshot.exec('DELETE FROM provider_credentials');
        snapshot.exec('COMMIT; VACUUM');
        verify(snapshot);
      }
    } finally { snapshot.close(); }
    // Atomic publication with no overwrite, including concurrent backups.
    await link(pending, destination);
  } finally {
    db.close();
    await unlink(pending).catch((error) => { if (error.code !== 'ENOENT') throw error; });
  }
}

process.umask(0o077);
const [command, source, output] = process.argv.slice(2);
if (!['backup', 'restore'].includes(command) || !source || !output) {
  console.error('Usage: node backend/backup.mjs backup|restore SOURCE DESTINATION');
  process.exitCode = 2;
} else {
  try {
    await copy(resolve(source), resolve(output));
    console.log(command === 'backup' ? 'Backup created and verified.' : 'Restored and verified.');
  } catch (error) {
    console.error('Database operation failed: ' + (error.code ?? 'verification_or_copy_failed'));
    process.exitCode = 1;
  }
}
