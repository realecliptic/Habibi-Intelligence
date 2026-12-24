import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { createServer as createVite } from 'vite';
import { fluxAdapter, generateImage } from '../backend/flux.mjs';
import { createConversation, getConversation, openWorkspace } from '../backend/storage.mjs';
import { FLUX_USAGE_PROVIDER, imageReplySources, imageReplyText } from '../src/flux-contract.ts';

const key = randomBytes(32).toString('hex');
const page = (host, extra) => ({ url: `https://${host}/bose-s1-pro`, title: 'Bose S1 Pro+ on ' + host, ...extra });

/** A small JPEG that says how large it is, which is all that the size check reads. */
function jpeg(width, height) {
  return Buffer.from([255, 216, 255, 192, 0, 8, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 255, 218, 0, 2, 0, 0, 0, 0, 255, 217]);
}

async function relay(t, { apiKey = 'exa-key', images = true } = {}) {
  const vite = await createVite({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, ws: false }, appType: 'custom' });
  t.after(() => vite.close());
  const { relayFlux } = await vite.ssrLoadModule('/functions/_flux.ts');
  const logs = [];
  for (const level of ['warn', 'info']) t.mock.method(console, level, (line) => logs.push(line));
  const finished = await readFile(new URL('./fixtures/flux-1024.jpg', import.meta.url));
  const state = { logs, finished, subject: 'LOOKUP Bose S1 Pro+ speaker | bose s1 pro+ | Speaker', choice: '1, 0 | black box, three round knobs on the side, and a central logo.', verdict: 'ALLOW', photoSize: [504, 400], photoType: 'image/avif',
    searchStatus: 200, results: [
      page('www.bose.com', { image: 'https://assets.bose.example/front.avif', extras: { imageLinks: ['https://assets.bose.example/logo.svg', 'https://assets.bose.example/side.avif'] } }),
      page('shop.example.org', { image: 'https://cdn.example.org/speaker.jpg?' + 'v'.repeat(600) }),
      page('evil.example.org', { image: 'https://127.0.0.1/a.jpg', extras: { imageLinks: ['http://plain.example.org/a.jpg', 'https://habibiland.org/a.jpg', 'https://a.example.org/icons/a.png'] } }),
    ] };
  const reset = () => Object.assign(state, { gemma: [], flux: undefined, searches: [], downloads: [], resizes: [] });
  reset();
  const ai = { async run(name, input) {
    if (name.includes('flux')) {
      state.flux = await new Response(input.multipart.body, { headers: { 'Content-Type': input.multipart.contentType } }).formData();
      return { image: finished.toString('base64') };
    }
    state.gemma.push(input);
    const guide = input.messages[0].content;
    return { response: guide.startsWith('You prepare') ? state.subject : guide.startsWith('You describe') ? 'bar across the full width, with a logo below' : guide.startsWith('You choose') ? state.choices?.shift() ?? state.choice : state.verdict };
  } };
  const binding = { input: (stream) => ({ transform: (options) => ({ async output() {
    state.resizes.push(options);
    await new Response(stream).arrayBuffer();
    if (state.uncuttable && options.width > 512) throw new Error('too large');
    return { response: () => new Response(jpeg(...options.width > 512 ? [2000, 1000] : state.photoSize)) };
  } }) }) };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    url = String(url);
    if (url.includes('/ai/flux')) return relayFlux(new Request(url, { ...init, redirect: 'manual', signal: undefined }), key, ai, true, false, { apiKey, images: images ? binding : undefined });
    if (url === 'https://api.exa.ai/search') {
      state.searches.push(JSON.parse(init.body));
      return Response.json({ results: state.results }, { status: state.searchStatus });
    }
    state.downloads.push(url);
    return new Response(new Uint8Array(1000), { headers: { 'Content-Type': state.photoType } });
  });
  const draw = async (prompt, lookup = 'web', reduce = false) => {
    reset();
    let report;
    const image = await fluxAdapter(key)(prompt, undefined, reduce, lookup && { lookup, done(result) { report = result; } })
      .then((bytes) => ({ bytes }), (error) => ({ error: error.message, status: error.status }));
    return { ...image, report };
  };
  return { state, draw };
}

test('a named product is drawn from real photos, and the pages are credited', async (t) => {
  const { state, draw } = await relay(t);
  const drawn = await draw('Make an image of Bose S1 Pro+ floating in the air', 'web', true);
  assert.deepEqual(drawn.bytes, state.finished);
  assert.equal(state.searches.length, 1);
  assert.equal(state.searches[0].query, 'Bose S1 Pro+ speaker official photos');
  assert.equal(state.searches[0].moderation, true);
  // One photo from each page first. Logos, private addresses, plain HTTP and our own site are left out.
  assert.deepEqual(state.downloads.map((url) => url.slice(0, 36)), ['https://assets.bose.example/front.av', 'https://cdn.example.org/speaker.jpg?', 'https://assets.bose.example/side.avi']);
  assert.deepEqual([...state.flux.keys()], ['prompt', 'width', 'height', 'input_image_0', 'input_image_1']);
  const prompt = state.flux.get('prompt');
  assert.match(prompt, /^Use the speaker shown in images 0 and 1, which all show the same speaker\. Draw one\. It has these parts: black box, three round knobs on the side\. Keep/u);
  // The name is left out, because FLUX would draw what it remembers under that name.
  assert.match(prompt, /New scene: Make an image of speaker floating in the air\. No logos/u);
  assert.deepEqual(drawn.report, { unused: false, sources: [{ url: 'https://shop.example.org/bose-s1-pro' }, { url: 'https://www.bose.com/bose-s1-pro' }] });
  // Safety, name, choice and the finished image.
  assert.equal(state.gemma.length, 4);
  assert.equal(state.logs.some((line) => /bose/iu.test(line)), false);
});

test('the best pages offer a second photo before weaker pages offer any', async (t) => {
  const { state, draw } = await relay(t);
  state.results = Array.from({ length: 7 }, (_, index) => page(`page${index}.example.org`, { image: `https://cdn.example.org/${index}a.jpg`, extras: { imageLinks: [`https://cdn.example.org/${index}b.jpg`] } }));
  await draw('Bose S1 Pro+');
  assert.deepEqual(state.downloads.map((url) => url.slice(-6, -4)), ['0a', '1a', '2a', '3a', '0b', '1b']);
});

test('more photos from the same search get a chance when none of the first fits', async (t) => {
  const { state, draw } = await relay(t);
  state.results = Array.from({ length: 7 }, (_, index) => page(`page${index}.example.org`, { image: `https://cdn.example.org/${index}a.jpg`, extras: { imageLinks: [`https://cdn.example.org/${index}b.jpg`] } }));
  state.choices = ['NONE', '0 | black box'];
  const drawn = await draw('Bose S1 Pro+');
  assert.deepEqual(drawn.bytes, state.finished);
  assert.deepEqual([state.searches.length, state.downloads.length], [1, 12]);
  assert.deepEqual(drawn.report.sources, [{ url: 'https://page2.example.org/bose-s1-pro' }]);
  // A partly hidden thing is never drawn. The next photos may show it better.
  state.choices = ['PARTIAL 0 | box', '1 | whole box'];
  assert.deepEqual((await draw('Bose S1 Pro+')).report.sources, [{ url: 'https://page3.example.org/bose-s1-pro' }]);
  for (const second of ['NONE', 'PARTIAL 1 | box']) {
    state.choices = ['PARTIAL 0 | box', second];
    assert.equal((await draw('Bose S1 Pro+')).error, 'image_reference_missing');
    assert.equal(state.flux, undefined);
  }
  // One of several in a row is cut out of a larger version and described again.
  state.choices = ['1 | three boxes | 31-59'];
  assert.deepEqual((await draw('Bose S1 Pro+')).report.sources, [{ url: 'https://page1.example.org/bose-s1-pro' }]);
  // The file that was already loaded is used, so a slow website can't spoil the cut.
  assert.equal(state.downloads.length, 6);
  assert.deepEqual(state.resizes.at(-1).trim, { left: 600, top: 0, width: 600, height: 1000 });
  assert.deepEqual([...state.flux.keys()], ['prompt', 'width', 'height', 'input_image_0']);
  assert.match(state.flux.get('prompt'), /It has these parts: bar across the full width\. /u);
  // A group that can't be cut is not used either.
  state.uncuttable = true;
  state.choices = ['1 | three boxes | 31-59', '0 | whole box'];
  assert.deepEqual((await draw('Bose S1 Pro+')).report.sources, [{ url: 'https://page2.example.org/bose-s1-pro' }]);
  state.uncuttable = false;
  // A range that can't be right is ignored.
  state.choices = ['1 | box | 0-100'];
  await draw('Bose S1 Pro+');
  assert.ok(state.resizes.every(({ width }) => width < 512));
  state.choices = ['NONE', 'NONE', '0'];
  assert.equal((await draw('Bose S1 Pro+')).error, 'image_reference_missing');
  assert.equal(state.downloads.length, 12);
});

test('ordinary descriptions are drawn as before and give the search back', async (t) => {
  const { state, draw } = await relay(t);
  for (const answer of ['NONE', 'I am not sure', 'LOOKUP', 'LOOKUP my password list', 'LOOKUP someone@example.org']) {
    state.subject = answer;
    const drawn = await draw('A lake at dawn');
    assert.deepEqual(drawn.bytes, state.finished);
    assert.deepEqual(drawn.report, { unused: true, sources: [] });
    assert.equal(state.flux.get('prompt'), 'A lake at dawn');
    assert.deepEqual([state.searches, state.downloads], [[], []]);
  }
  // Without a lookup, for example after "Create anyway", there is no extra question at all.
  state.subject = 'LOOKUP Bose S1 Pro+';
  await draw('Bose S1 Pro+', false);
  assert.equal(state.gemma.length, 2);
  assert.equal(state.searches.length, 0);
});

test('nothing is drawn when a named thing has no reliable photo', async (t) => {
  const { state, draw } = await relay(t);
  const missing = { error: 'image_reference_missing', status: 409, report: { unused: false, sources: [] } };
  const unavailable = (unused) => ({ error: 'image_reference_unavailable', status: 503, report: { unused, sources: [] } });
  const results = state.results;
  state.choice = 'NONE';
  assert.deepEqual(await draw('Bose S1 Pro+'), missing);
  assert.equal(state.flux, undefined);
  state.choice = '9';
  assert.deepEqual(await draw('Bose S1 Pro+'), missing);
  state.choice = '0';
  for (const change of [{ results: [] }, { results, photoType: 'text/html' }, { photoType: 'image/png', photoSize: [120, 40] }]) {
    Object.assign(state, change);
    assert.deepEqual(await draw('Bose S1 Pro+'), missing);
    assert.equal(state.gemma.length, 2);
  }
  // Without an answer, it's unknown whether this would be a guess.
  const known = state.subject;
  state.subject = '';
  assert.deepEqual(await draw('Bose S1 Pro+'), unavailable(true));
  state.subject = known;
  state.searchStatus = 429;
  assert.deepEqual(await draw('Bose S1 Pro+'), unavailable(false));
  state.searchStatus = 200;
  assert.deepEqual(await draw('Bose S1 Pro+', 'unavailable'), unavailable(false));
  assert.equal(state.searches.length, 0);
  // A refused description never reaches the search.
  state.verdict = 'DENY';
  assert.deepEqual(await draw('Bose S1 Pro+'), { error: 'image_prompt_blocked', status: 422, report: { unused: true, sources: [] } });
  assert.equal(state.searches.length, 0);
});

test('a Worker without the photo tools says so instead of guessing', async (t) => {
  const { draw } = await relay(t, { images: false });
  assert.deepEqual(await draw('Bose S1 Pro+'), { error: 'image_reference_unavailable', status: 503, report: { unused: true, sources: [] } });
});

test('searches are counted once, given back when unused, and a missing photo costs no daily image', async (t) => {
  const db = openWorkspace(':memory:');
  t.after(() => db.close());
  const image = await readFile(new URL('./fixtures/flux-1024.jpg', import.meta.url));
  const owner = 'owner', id = randomUUID(), promptId = randomUUID();
  db.prepare('INSERT INTO accounts(id) VALUES (?)').run(owner);
  db.prepare('UPDATE provider_limits SET perMinute = 100 WHERE provider = ?').run(FLUX_USAGE_PROVIDER);
  db.prepare('UPDATE web_search_settings SET accountDaily = 2, workspaceDaily = 50, workspaceMonthly = 50 WHERE id = 1').run();
  createConversation(db, owner, { id, title: 'Image', provider: 'Gemma', firstMessage: { id: promptId, text: 'A Bose S1 Pro+', attachments: [], imagePrompt: true } });
  const asked = [];
  let outcome;
  const create = (extra) => generateImage(db, { owner, subject: 'subject', prompt: 'A lake', attemptId: randomUUID(), lookup: true, ...extra,
    async adapter(_prompt, _signal, _reduce, reference) {
      asked.push(reference?.lookup);
      reference?.done({ sources: [], unused: false, ...outcome });
      if (outcome.error) throw outcome.error;
      return image;
    } });
  const searches = () => db.prepare("SELECT requests FROM web_search_limits WHERE bucket = 'workspace:month'").get()?.requests ?? 0;
  const images = () => db.prepare("SELECT count(*) AS n FROM usage WHERE provider = ? AND status <> 'disabled'").get(FLUX_USAGE_PROVIDER).n;

  outcome = { unused: true };
  assert.equal((await create()).text, 'Generated image');
  assert.deepEqual([searches(), images()], [0, 1]);
  const { WorkspaceError } = await import('../backend/storage.mjs');
  outcome = { error: new WorkspaceError(409, 'image_reference_missing') };
  await assert.rejects(create({ conversation: id, promptId }), { status: 409, message: 'image_reference_missing' });
  assert.deepEqual([searches(), images()], [1, 1]);
  outcome = { sources: [{ url: 'https://www.bose.com/s1' }] };
  const saved = await create({ conversation: id, promptId });
  assert.deepEqual(imageReplySources(saved.text), ['https://www.bose.com/s1']);
  assert.equal(getConversation(db, owner, id).messages.at(-1).text, saved.text);
  assert.deepEqual([searches(), images()], [2, 2]);
  // The person's searches are used up: the relay is told, and "Create anyway" doesn't look anything up.
  outcome = {};
  await create();
  await create({ lookup: false });
  assert.deepEqual(asked, ['web', 'web', 'web', 'unavailable', undefined]);
  assert.equal(searches(), 2);
});

test('sources survive in the saved text, and other text never becomes a link', () => {
  const urls = ['https://www.bose.com/a', 'https://example.org/b?c=(d)'];
  assert.deepEqual(imageReplySources(imageReplyText(urls.map((url) => ({ url })))), urls);
  assert.equal(imageReplyText([]), 'Generated image');
  for (const text of ['Generated image', 'Hello\n[Source 1](<https://example.org>)', 'Generated image\n[Source 1](<javascript:alert(1)>)']) assert.deepEqual(imageReplySources(text), []);
});
