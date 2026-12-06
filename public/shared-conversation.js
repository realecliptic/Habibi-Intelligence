const title = document.getElementById('title');
const status = document.getElementById('status');
const signIn = document.getElementById('sign-in');
const messages = document.getElementById('messages');
let pending = false;
let revision;

function hide(text, needsSignIn = false) {
  title.textContent = 'Shared conversation';
  status.textContent = text;
  signIn.hidden = !needsSignIn;
  messages.replaceChildren();
  revision = undefined;
}

function render(chat) {
  if (chat.unchanged) return;
  revision = chat.revision;
  title.textContent = chat.title;
  status.textContent = chat.generating ? 'Viewer access · Preparing a reply…' : 'Viewer access';
  signIn.hidden = true;
  messages.replaceChildren(...chat.messages.map(message => {
    const entry = document.createElement('article');
    const label = document.createElement('header');
    if (message.author?.picture) {
      const picture = document.createElement('img');
      picture.alt = '';
      picture.src = message.author.picture;
      label.append(picture);
    }
    label.append(message.author ? message.author.name + ' · ' + message.author.role : 'Habibi Intelligence');
    const body = document.createElement('p');
    body.textContent = message.text;
    entry.append(label, body);
    for (const file of message.attachments ?? []) {
      const details = document.createElement('details');
      const name = document.createElement('summary');
      name.textContent = file.name;
      if (file.kind === 'image') {
        const picture = document.createElement('img');
        picture.src = 'data:image/jpeg;base64,' + file.data;
        picture.alt = file.name;
        picture.loading = 'lazy';
        details.append(name, picture);
      } else {
        const content = document.createElement('pre');
        content.textContent = file.text;
        if (file.truncated) name.textContent += ' · Excerpt';
        details.append(name, content);
      }
      entry.append(details);
    }
    return entry;
  }));
}

async function refresh() {
  if (pending || document.visibilityState === 'hidden') return;
  const token = location.hash.slice(1);
  if (!/^[a-f0-9]{64}$/.test(token)) {
    hide('This sharing link is unavailable.');
    return;
  }
  pending = true;
  try {
    const response = await fetch('/api/public-share', {
      cache: 'no-store', headers: { 'X-HI-Share': token, ...(revision && { 'X-HI-Revision': revision }) }, signal: AbortSignal.timeout(9000),
    });
    if (response.status === 401) hide('This link is restricted. Sign in with the Google account that was invited, then return to this tab.', true);
    else if (response.status === 404) hide('This conversation is unavailable or the owner has changed your access.');
    else if (!response.ok) hide('The conversation could not be refreshed. Retrying…');
    else render(await response.json());
  } catch {
    hide('Connection interrupted. Retrying…');
  } finally {
    pending = false;
  }
}

void refresh();
setInterval(refresh, 4000);
document.addEventListener('visibilitychange', refresh);
window.addEventListener('focus', refresh);
window.addEventListener('hashchange', refresh);
