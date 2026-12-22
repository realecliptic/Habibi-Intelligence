import { statSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { approveAccount, approveMembers, normalizeEmail } from './google-auth.mjs';
import { clearGoogleAlert } from './risc.mjs';
import { getConversation, listConversations, openWorkspace } from './storage.mjs';

process.umask(0o077);
const [command, value, output, chatId] = process.argv.slice(2);
const file = process.env.HI_DB_PATH;
try {
  if (!file || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('Set HI_DB_PATH to an existing workspace database file');
  }
  if (command === 'bootstrap-admin' && value && !output) {
    const db = openWorkspace(file);
    try {
      approveAccount(db, value, { admin: true });
      console.log('Administrator approved for Google sign-in.');
    } finally { db.close(); }
  } else if (command === 'approve-members' && !value && process.env.HI_GOOGLE_MEMBER_EMAILS) {
    const db = openWorkspace(file);
    try {
      const added = approveMembers(db, process.env.HI_GOOGLE_MEMBER_EMAILS.split(','));
      console.log(`${added} member approval(s) added.`);
    } finally { db.close(); }
  } else if (command === 'allow-google-sign-in' && value && !output) {
    const db = openWorkspace(file);
    try {
      clearGoogleAlert(db, normalizeEmail(value));
      console.log('Google sign-in is allowed again for this account.');
    } finally { db.close(); }
  } else if (command === 'export-legacy' && /^[1-9]\d{16,19}$/u.test(value ?? '') && output) {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const chats = chatId ? [getConversation(db, value, chatId)]
        : listConversations(db, value).map(({ id }) => getConversation(db, value, id));
      if (chats.length === 0) throw new Error('No legacy conversations for that owner');
      writeFileSync(output, JSON.stringify({ version: 1, conversations: chats }), { flag: 'wx', mode: 0o600 });
      console.log('Legacy chat export created.');
    } finally { db.close(); }
  } else {
    console.error('Usage: account-cli.mjs bootstrap-admin EMAIL | allow-google-sign-in EMAIL | approve-members (uses HI_GOOGLE_MEMBER_EMAILS) | export-legacy DISCORD_USER_ID OUTPUT_FILE [CHAT_ID]');
    process.exitCode = 2;
  }
} catch (error) {
  console.error('Account command failed: ' + (error.code ?? error.message));
  process.exitCode = 1;
}
