import { openVault, vaultExists } from './vault.js';

const form = document.querySelector('form');
const passphrase = document.querySelector('#passphrase');
const status = document.querySelector('#status');
const copies = document.querySelector('#copies');
if (location.pathname === '/pwa/offline.html' && navigator.onLine) document.querySelector('h1').textContent = 'Offline conversations';
try { form.hidden = !vaultExists(); } catch { status.textContent = 'Offline storage is unavailable.'; }

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  status.textContent = '';
  copies.replaceChildren();
  try {
    const saved = await openVault(passphrase.value);
    if (document.visibilityState !== 'visible') return;
    for (const chat of saved) {
      const details = document.createElement('details');
      const title = document.createElement('summary');
      title.textContent = chat.title;
      details.append(title);
      for (const message of chat.messages) {
        const row = document.createElement('article');
        const label = document.createElement('strong');
        label.textContent = message.role === 'user' ? 'You' : 'Habibi Intelligence';
        const body = document.createElement('p');
        body.textContent = message.text;
        row.append(label, body);
        details.append(row);
      }
      copies.append(details);
    }
    status.textContent = saved.length ? 'These are read-only copies from the last time you saved them.' : 'No saved conversations.';
  } catch {
    status.textContent = 'Could not unlock the offline copies. Check your passphrase.';
  } finally {
    button.disabled = false;
    passphrase.value = '';
  }
});
function lock() { copies.replaceChildren(); passphrase.value = ''; status.textContent = ''; }
window.addEventListener('storage', lock);
window.addEventListener('pagehide', lock);
document.addEventListener('visibilitychange', () => { if (document.hidden) lock(); });
window.addEventListener('online', () => { status.textContent = 'Connection restored. Try reconnecting to open the workspace.'; });
