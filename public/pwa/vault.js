const storageKey = 'hi-offline-vault-v1';
const accountKey = 'hi-offline-owner-v1';
const maxCopies = 15;
const encode = (bytes) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
const decode = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
const text = new TextEncoder();
const aad = (owner) => text.encode('Habibi Intelligence offline vault v1:' + owner);

async function keyFor(password, salt) {
  const material = await crypto.subtle.importKey('raw', text.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, material,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export function clearVault() { localStorage.removeItem(storageKey); }
export function vaultExists() {
  const raw = localStorage.getItem(storageKey);
  if (!raw) return false;
  try {
    const { owner, expires } = JSON.parse(raw);
    if (owner && owner === localStorage.getItem(accountKey) && expires > Date.now()) return true;
  } catch { /* Invalid local record */ }
  clearVault();
  return false;
}

export async function openVault(password, owner = localStorage.getItem(accountKey)) {
  const raw = localStorage.getItem(storageKey);
  if (!raw) return [];
  const record = JSON.parse(raw);
  if (!owner || record.owner !== owner || record.expires <= Date.now()) {
    clearVault();
    throw new Error('No offline copies are available for this account.');
  }
  const key = await keyFor(password, decode(record.salt));
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(record.iv), additionalData: aad(owner) }, key, decode(record.data));
  if (localStorage.getItem(accountKey) !== owner || localStorage.getItem(storageKey) !== raw) throw new Error('The offline vault changed. Try again.');
  return JSON.parse(new TextDecoder().decode(decrypted));
}

export async function saveCopy(owner, password, chat) {
  if (!owner || localStorage.getItem(accountKey) !== owner || password.length < 12) throw new Error('Use an offline passphrase of at least 12 characters.');
  const previous = localStorage.getItem(storageKey);
  const copies = await openVault(password, owner);
  const entry = { id: chat.id, title: chat.title, saved: Date.now(),
    messages: chat.messages.slice(-100).map(({ role, text }) => ({ role, text })) };
  const updated = [entry, ...copies.filter(({ id }) => id !== chat.id)];
  if (updated.length > maxCopies) throw new Error('You can save up to 15 offline copies. Remove the offline copies to make room for another chat.');
  const data = text.encode(JSON.stringify(updated));
  if (data.length > 512 * 1024) throw new Error('This offline vault is full. Remove its copies and save fewer chats.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFor(password, salt);
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(owner) }, key, data);
  if (localStorage.getItem(accountKey) !== owner || localStorage.getItem(storageKey) !== previous) throw new Error('The offline vault changed. Try again.');
  localStorage.setItem(storageKey, JSON.stringify({ owner, expires: Date.now() + 7 * 86400000,
    salt: encode(salt), iv: encode(iv), data: encode(new Uint8Array(encrypted)) }));
}
