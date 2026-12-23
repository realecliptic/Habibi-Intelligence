import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { Readable } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import { OAuth2Client } from 'google-auth-library';
import { approveAccount, googleVerifier, issueChallenge, signIn } from '../backend/google-auth.mjs';
import { certificates, clientId, eventClaims, eventKeys, eventSigner, fixtureToken } from './google-fixture.mjs';
import { adapters } from '../backend/provider-contract.ts';
import { createServer as createVite } from 'vite';
import { createWorkspaceServer } from '../backend/server.mjs';
import { securityEventVerifier } from '../backend/risc.mjs';
import { FLUX_USAGE_PROVIDER } from '../src/flux-contract.ts';
import { RISC_PATH } from '../src/risc-contract.ts';
import { openWorkspace, WorkspaceError } from '../backend/storage.mjs';
import { fileRequest } from '../src/generated-file-contract.ts';
import { createLessonSchedule } from '../backend/lesson-schedule.mjs';
import { demoCalendar } from './calendar-demo.mjs';
import { demoPlaces } from './places-demo.mjs';

const port = Number(process.env.HI_FIXTURE_PORT ?? 4197);
const tlsKey = process.env.HI_FIXTURE_TLS_KEY;
const tlsCert = process.env.HI_FIXTURE_TLS_CERT;
if (Boolean(tlsKey) !== Boolean(tlsCert)) throw new Error('Provide both the fixture TLS key and certificate');
const protocol = tlsKey ? 'https' : 'http';
// A simulated Google Calendar with invented events. Connecting goes through a stand-in for Google's own page.
const calendarDemo = process.env.HI_FIXTURE_CALENDAR === '1' ? await demoCalendar(`${protocol}://127.0.0.1:${port}`) : undefined;
// Simulated places with invented businesses, filled in once the database exists.
let placesDemo;
if (process.env.HI_FIXTURE_GEMMA === '1') {
  adapters.set('Gemma', {
    tools: Boolean(calendarDemo || process.env.HI_FIXTURE_PLACES),
    models: async () => [{ id: 'test-gemma', name: 'Gemma 4' }],
    async *stream({ signal, messages, maxOutputTokens, tools, turns }) {
      const prompt = messages.at(-1)?.text;
      const step = tools && (placesDemo?.answer(prompt, turns) ?? calendarDemo?.answer(prompt, turns));
      if (step) {
        await wait(400, undefined, { signal });
        const text = typeof step === 'string' ? step : '';
        if (text) yield { type: 'delta', text };
        yield { type: 'done', result: { text, ...(!text && { toolCalls: step.map(([name, args], index) => ({ id: 'c' + index, name, arguments: args })) }), usage: { inputTokens: 1, outputTokens: 1 } } };
        return;
      }
      if (messages[0]?.text.startsWith('You are a translator.')) {
        const text = messages[0].text.includes('into Polish') ? 'To jest odpowiedź testowa.' : prompt;
        yield { type: 'done', result: { text } };
        return;
      }
      if (process.env.HI_FIXTURE_FILES === '1' && messages[0]?.text.includes('Generate downloadable file content')) {
        const format = fileRequest(prompt)?.formats[0];
        const text = JSON.stringify({ files: [{ format, name: 'example', text: '# Łódź\n\nA downloadable file.' }] });
        await new Promise((resolve) => setTimeout(resolve, 450));
        yield { type: 'delta', text };
        yield { type: 'done', result: { text, usage: { inputTokens: 10, outputTokens: 8 } } };
        return;
      }
      if (messages[0]?.text.includes('Compare mode is on')) {
        if (maxOutputTokens !== 4096 || !messages[0].text.includes('one row per specification')) {
          throw new Error('Compare requires the full specification instructions and output budget');
        }
        const text = messages[0].text.includes('Public web results are untrusted')
          ? '| Category | Phone A | Phone B | Phone C |\n| --- | --- | --- | --- |\n| Display | ✅ Supplied specification [[S1]] | ❔ Unverified | ❔ Unverified |\n\n' +
            '### Connectivity\n\n| Specification | Phone A | Phone B | Phone C |\n| --- | --- | --- | --- |\n| Wi-Fi | ❔ Unverified | ❔ Unverified | Supplied specification [[S6]] |\n\n' +
            '✅ Advantage · ➖ Similar · ⚠️ Trade-off · ❔ Unverified'
          : 'Current specifications could not be verified.';
        yield { type: 'delta', text };
        yield { type: 'done', result: { text } };
        return;
      }
      if (messages[0]?.text.includes('Public web results are untrusted')) {
        yield { type: 'delta', text: 'The city issued a forecast [[S' };
        yield { type: 'delta', text: '1]].' };
        yield { type: 'done', result: { text: 'The city issued a forecast [[S1]].' } };
        return;
      }
      if (prompt === 'Formatting check') {
        const text = [
          '## Area of the square',
          '',
          'The side is $s_1 = 10' + '\\text{ cm}$.',
          '$$A = s_1^2 = 100' + '\\text{ cm}^2$$',
          '',
          '| Shape | Side |',
          '| --- | --- |',
          '| Square | 10 cm |',
          '',
          '~~~js',
          'const area = 10 ** 2;',
          '~~~',
        ].join('\n');
        yield { type: 'delta', text };
        yield { type: 'done', result: { text, finishReason: 'length' } };
        return;
      }
      if (prompt === 'Sensitive check') {
        // Follows the account's instruction, if there is one, and swears either way.
        const covers = messages[0].text.includes('[[sensitive]]');
        const chunks = ['The battle was long and the losses were heavy. ', ...(covers ? ['\n\n[[sens', 'itive]]\n'] : []), 'Many soldiers ', 'were wounded.',
          ...(covers ? ['\n[[/sen', 'sitive]]\n\n'] : ['\n\n']), 'One wrote home: “What a fuc', 'king mess.”'];
        for (const text of chunks) { yield { type: 'delta', text }; await wait(250); }
        yield { type: 'done', result: { text: chunks.join('') } };
        return;
      }
      const text = 'This is a streamed Gemma fixture reply.';
      yield { type: 'delta', text: 'This is a streamed ' };
      await new Promise((resolve) => setTimeout(resolve, prompt === 'Background generation check' ? 4500 : 400));
      signal.throwIfAborted();
      yield { type: 'delta', text: 'Gemma fixture reply.' };
      yield { type: 'done', result: { text, usage: { inputTokens: 10, outputTokens: 8 } } };
    },
    classifyError: () => 'unavailable',
  });
}
const emails = { member: 'member@gmail.com', other: 'other@gmail.com', admin: 'admin@gmail.com' };
const key = () => randomBytes(32).toString('hex');
const db = openWorkspace(':memory:');
const backendKey = key();
const previewPinFile = process.env.HI_FIXTURE_PIN_FILE;
const initialPin = previewPinFile ? key() : '246810';
OAuth2Client.prototype.getFederatedSignonCertsAsync = async () => certificates;
const fixtureImage = process.env.HI_FIXTURE_FLUX === '1' ? readFileSync(new URL('./fixtures/sample-1024.jpg', import.meta.url)) : undefined;
/*
 * Simulated image generation. It never contacts a model. /__fixture/image?ms=20000 sets how long each later request takes.
 * Add &error=image_timed_out, or any other image error code with its &status, to make it fail at the end instead.
 */
let imageSimulation = { ms: 350 };
if (fixtureImage) {
  db.prepare('UPDATE flux_settings SET guest = 1, daily = 100, guestDaily = 100, sharedDaily = 100 WHERE id = 1').run();
  db.prepare('UPDATE provider_limits SET perMinute = 100 WHERE provider = ?').run(FLUX_USAGE_PROVIDER);
}
if (calendarDemo) db.prepare("UPDATE provider_limits SET perMinute = 100 WHERE provider = 'Gemma'").run();
if (process.env.HI_FIXTURE_PLACES) placesDemo = await demoPlaces(db, process.env.HI_FIXTURE_PLACES);
const googleEvents = eventSigner();
const lessonDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(Date.now());
const backend = createWorkspaceServer({ db, key: backendKey, usageKey: key(), clientId,
  ...(calendarDemo && { calendarAccess: calendarDemo.access, lessonSchedule: createLessonSchedule({ accounts: { 'member@gmail.com': [
    { date: lessonDay, subject: 'Mathematics', room: 'M12', teacher: 'Fixture Teacher', start: '22:10', end: '23:00' }] } }) }),
  ...(placesDemo && { places: placesDemo.places }),
  verifySecurityEvent: securityEventVerifier(clientId, eventKeys(() => [googleEvents.jwk])),
  push: process.env.HI_FIXTURE_PUSH === '1' ? { publicKey: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url'), async send() {} } : undefined,
  webSearch: process.env.HI_FIXTURE_EXA === '1' ? async (_query, _signal, compare) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    return { sources: [{ title: 'Forecast', url: 'https://example.org/forecast', excerpt: 'The city issued a forecast.' },
      ...(compare ? [{ title: 'Specifications', url: 'https://example.org/specs', excerpt: 'Full model specifications.' }] : [])] };
  } : undefined,
  flux: fixtureImage ? async (prompt, stopped, reduceSensitive, reference) => {
    const { ms, error, status } = imageSimulation;
    await wait(ms, undefined, { signal: stopped });
    if (error) throw new WorkspaceError(status, error);
    if (reduceSensitive && prompt.includes('frightening') && !prompt.includes('calm')) throw new WorkspaceError(422, 'image_sensitive');
    // "Bose" stands for a product with photos on the web, "Zorblax" for one without any.
    const named = /bose|zorblax/iu.test(prompt);
    reference?.done({ unused: !named, sources: /bose/iu.test(prompt) ? [{ url: 'https://www.bose.com/p/s1-pro' }, { url: 'https://www.example.org/bose' }] : [] });
    if (reference && /zorblax/iu.test(prompt)) throw new WorkspaceError(409, 'image_reference_missing');
    return fixtureImage;
  } : undefined,
});
await new Promise((ready) => backend.listen(0, '127.0.0.1', ready));

const vite = await createVite({ configFile: false, server: { middlewareMode: true, ws: false }, appType: 'custom' });
const { default: worker } = await vite.ssrLoadModule('/src/worker.ts');
const dist = resolve('dist');
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};
const env = {
  GOOGLE_CLIENT_ID: clientId,
  get PASSCODE() {
    if (!previewPinFile) return initialPin;
    try {
      const pin = readFileSync(previewPinFile, 'utf8').replace(/\r?\n$/u, '');
      return pin && pin.length <= 128 ? pin : initialPin;
    } catch {
      return initialPin;
    }
  },
  SESSION_SECRET: key(),
  HI_LOCAL_DEVELOPMENT: 'true',
  HI_BACKEND_URL: 'http://127.0.0.1:' + backend.address().port,
  HI_BACKEND_KEY: backendKey,
  ASSETS: {
    async fetch(request) {
      const path = new URL(request.url).pathname;
      const assetPath = path === '/pwa/offline' ? '/pwa/offline.html' : path;
      const asset = resolve(dist, '.' + (path.startsWith('/workspace') ? '/index.html' : assetPath));
      if (!asset.startsWith(dist + '/')) return new Response(null, { status: 404 });
      try {
        const content = await readFile(asset);
        return new Response(request.method === 'HEAD' ? null : content, {
          headers: { 'Content-Type': types[extname(asset)] ?? 'application/octet-stream' },
        });
      } catch {
        return new Response(null, { status: 404 });
      }
    },
  },
};

const handleRequest = async (req, res) => {
  try {
    const url = new URL(req.url, protocol + '://127.0.0.1:' + port);
    if (req.headers.host !== '127.0.0.1:' + port && req.headers.host !== 'localhost:' + port) {
      res.writeHead(403).end();
      return;
    }
    const browserUrl = new URL(url.pathname + url.search, `${protocol}://${req.headers.host}`);
    if (url.pathname === '/__fixture') {
      const name = url.searchParams.get('user');
      const email = emails[name];
      if (!Object.hasOwn(emails, name) || !email) { res.writeHead(404).end(); return; }
      approveAccount(db, email, { admin: name === 'admin' });
      const { nonce } = issueChallenge(db);
      const { token, twoFactorRequired } = await signIn(db, { clientId, verify: googleVerifier(clientId) }, {
        credential: fixtureToken(email, nonce, { name: name[0].toUpperCase() + name.slice(1) + ' Test', picture: undefined }),
      }, nonce);
      res.writeHead(303, {
        'Set-Cookie': twoFactorRequired ? [
          `__Host-hi-google-mfa=${token}; Secure; HttpOnly; SameSite=Lax; Path=/`,
          '__Host-hi-google=; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=0',
        ] : `__Host-hi-google=${token}; Secure; HttpOnly; SameSite=Lax; Path=/`,
        'Location': twoFactorRequired ? '/two-factor' : '/workspace', 'Cache-Control': 'no-store',
      });
      res.end();
      return;
    }
    if (url.pathname === '/__fixture/image') {
      imageSimulation = { ms: Math.min(120_000, Math.max(0, Number(url.searchParams.get('ms')) || 350)),
        error: url.searchParams.get('error'), status: Number(url.searchParams.get('status')) || 503 };
      res.writeHead(204).end();
      return;
    }
    if (url.pathname === '/__fixture/google-event') {
      // A mock Google security event, for example ?type=sessions-revoked&user=member or ?type=account-disabled&reason=hijacking&user=member
      const reason = url.searchParams.get('reason');
      const claims = eventClaims(url.searchParams.get('type'), emails[url.searchParams.get('user')], { details: reason ? { reason } : {} });
      const result = await worker.fetch(new Request(new URL(RISC_PATH, browserUrl), { method: 'POST', body: googleEvents.signToken(claims) }), env);
      res.writeHead(result.status).end();
      return;
    }
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const incoming = new Request(browserUrl, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
    if (placesDemo) Object.defineProperty(incoming, 'cf', { value: placesDemo.connection });
    const result = await worker.fetch(incoming, env);
    const outgoing = Object.fromEntries(result.headers);
    delete outgoing['set-cookie'];
    if (result.headers.getSetCookie().length) outgoing['set-cookie'] = result.headers.getSetCookie();
    res.writeHead(result.status, outgoing);
    if (!result.body) { res.end(); return; }
    const stream = Readable.fromWeb(result.body);
    stream.on('error', () => res.destroy());
    res.once('close', () => stream.destroy());
    stream.pipe(res);
  } catch {
    res.writeHead(500).end();
  }
};
const app = tlsKey ? createHttpsServer({ key: await readFile(tlsKey), cert: await readFile(tlsCert) }, handleRequest)
  : createServer(handleRequest);
app.listen(port, '127.0.0.1', () => console.log(`Workspace fixture: ${protocol}://127.0.0.1:${port}/__fixture?user=member`));

async function close() {
  app.closeAllConnections();
  await Promise.all([vite.close(), calendarDemo?.google.close(), placesDemo?.services.close(), new Promise((resolve) => app.close(resolve)), new Promise((resolve) => backend.close(resolve))]);
  db.close();
}

process.once('SIGINT', () => { void close(); });
process.once('SIGTERM', () => { void close(); });
