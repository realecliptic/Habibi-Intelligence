const title = document.getElementById('title');
const status = document.getElementById('status');
const signIn = document.getElementById('sign-in');
const messages = document.getElementById('messages');
let pending = false;
let revision;
const images = new Map();

function clearImages() {
  for (const url of images.values()) URL.revokeObjectURL(url);
  images.clear();
}

function hide(text, needsSignIn = false) {
  clearImages();
  title.textContent = 'Shared conversation';
  status.textContent = text;
  signIn.hidden = !needsSignIn;
  messages.replaceChildren();
  revision = undefined;
}

/** Marked passages stay closed until the reader opens them. */
function covered(text) {
  const details = document.createElement('details');
  const name = document.createElement('summary');
  name.textContent = 'Sensitive content: this content may contain disturbing material. Show content';
  const body = document.createElement('p');
  appendText(body, text.trim());
  details.append(name, body);
  return details;
}

function appendText(body, text) {
  let offset = 0;
  for (const match of text.matchAll(/\[Source ([1-4])\]\(<(https?:\/\/[^<>\s]+)>\)/gu)) {
    const url = URL.canParse(match[2]) ? new URL(match[2]) : null;
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || /[\\]/u.test(match[2])) continue;
    const link = document.createElement('a');
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Source ' + match[1];
    body.append(text.slice(offset, match.index), link);
    offset = match.index + match[0].length;
  }
  body.append(text.slice(offset));
}

function render(chat, token) {
  if (chat.unchanged) return;
  revision = chat.revision;
  const current = new Set(chat.messages.filter(message => message.generatedImage).map(message => message.id));
  for (const [id, url] of images) {
    if (current.has(id)) continue;
    URL.revokeObjectURL(url);
    images.delete(id);
  }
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
    entry.append(label);
    // Every second part sat between the markers.
    const parts = message.role === 'assistant' ? message.text.split(/<!--\/?sensitive-->/u) : [message.text];
    for (const [index, text] of parts.entries()) {
      if (index % 2) { entry.append(covered(text)); continue; }
      if (parts.length > 1 && !text.trim()) continue;
      const body = document.createElement('p');
      if (message.role === 'assistant') appendText(body, parts.length > 1 ? text.trim() : text);
      else body.textContent = text;
      entry.append(body);
    }
    if (message.generatedImage) entry.append(renderImage(message, token));
    for (const file of message.generatedFiles ?? []) entry.append(renderFile(message.id, file, token));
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

function renderFile(message, file, token) {
  const row = document.createElement('div');
  row.className = 'shared-download';
  const name = document.createElement('strong');
  name.textContent = file.name;
  const info = document.createElement('small');
  info.textContent = file.format.toUpperCase() + ' · ' + (file.size < 1024 ? file.size + ' B' : Math.ceil(file.size / 1024) + ' KB');
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Download';
  button.setAttribute('aria-label', 'Download ' + file.name);
  const error = document.createElement('small');
  error.setAttribute('role', 'status');
  button.addEventListener('click', async () => {
    button.disabled = true;
    error.textContent = '';
    try {
      const response = await fetch('/api/public-share/file/' + encodeURIComponent(message) + '/' + encodeURIComponent(file.id), {
        cache: 'no-store', headers: { 'X-HI-Share': token }, signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok || !response.headers.get('Content-Disposition')?.startsWith('attachment;')) throw new Error();
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength !== file.size || location.hash !== '#' + token || !row.isConnected) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      row.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      error.textContent = 'Could not download this file. Your access may have changed.';
    } finally { button.disabled = false; }
  });
  row.append(name, info, button, error);
  return row;
}

function renderImage(message, token) {
  const figure = document.createElement('figure');
  const caption = document.createElement('figcaption');
  caption.textContent = message.generatedImage.model === '@cf/black-forest-labs/flux-2-klein-4b'
    ? 'Generated with FLUX.2 Klein 4B' : 'Generated with FLUX.1 Schnell';
  const sources = [...message.text.matchAll(/^\[Source \d\]\(<(https?:\/\/[^<>\s]+)>\)$/gm)].slice(0, 3);
  if (sources.length) {
    const credit = document.createElement('div');
    credit.append('Based on photos from');
    for (const [, url] of sources) {
      const link = document.createElement('a');
      link.href = url;
      link.textContent = new URL(url).hostname.replace(/^www\./, '');
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      credit.append(' ', link);
    }
    caption.append(credit);
  }
  const picture = document.createElement('img');
  picture.alt = 'Generated image';
  picture.width = message.generatedImage.width;
  picture.height = message.generatedImage.height;
  const download = document.createElement('a');
  download.textContent = 'Download';
  download.download = 'habibi-flux-image.jpg';
  const expand = document.createElement('a');
  expand.textContent = 'Expand';
  expand.target = '_blank';
  expand.rel = 'noopener noreferrer';
  const error = document.createElement('button');
  error.type = 'button';
  error.textContent = 'Retry loading image';
  error.hidden = true;
  function show(url) {
    picture.src = download.href = expand.href = url;
    error.hidden = true;
  }
  async function load() {
    error.hidden = true;
    let url = images.get(message.id);
    try {
      if (!url) {
        const response = await fetch('/api/public-share/image/' + encodeURIComponent(message.id), {
          headers: { 'X-HI-Share': token }, cache: 'no-store', signal: AbortSignal.timeout(9000),
        });
        if (!response.ok || response.headers.get('Content-Type') !== 'image/jpeg') throw new Error();
        const blob = await response.blob();
        if (!figure.isConnected || location.hash !== '#' + token) return;
        url = URL.createObjectURL(blob);
        images.set(message.id, url);
      }
      show(url);
    } catch {
      if (figure.isConnected) error.hidden = false;
    }
  }
  error.addEventListener('click', load);
  download.hidden = expand.hidden = true;
  picture.addEventListener('load', () => { download.hidden = expand.hidden = false; });
  figure.append(picture, caption, download, document.createTextNode(' '), expand, error);
  queueMicrotask(load);
  return figure;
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
    if (location.hash.slice(1) !== token) return;
    if (response.status === 401) hide('This link is restricted. Sign in with the Google account that was invited, then return to this tab.', true);
    else if (response.status === 404) hide('This conversation is unavailable or the owner has changed your access.');
    else if (!response.ok) hide('The conversation could not be refreshed. Retrying…');
    else render(await response.json(), token);
  } catch {
    hide('Connection interrupted. Retrying…');
  } finally {
    pending = false;
    if (location.hash.slice(1) !== token) void refresh();
  }
}

void refresh();
setInterval(refresh, 4000);
document.addEventListener('visibilitychange', refresh);
window.addEventListener('focus', refresh);
window.addEventListener('hashchange', () => { hide('Loading conversation…'); void refresh(); });
window.addEventListener('pagehide', clearImages);
