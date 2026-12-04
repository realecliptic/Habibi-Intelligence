import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { adapters } from '../backend/provider-contract.ts';
import { createServer as createVite } from 'vite';
import { createWorkspaceServer } from '../backend/server.mjs';
import { openWorkspace } from '../backend/storage.mjs';

const port = 4197;
if (process.env.HI_FIXTURE_GEMMA === '1') {
  adapters.set('Gemma', {
    models: async () => [{ id: 'test-gemma', name: 'Gemma 4' }],
    async *stream({ signal, messages }) {
      const prompt = messages.at(-1)?.text;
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
      const text = 'This is a streamed Gemma fixture reply.';
      yield { type: 'delta', text: 'This is a streamed ' };
      await new Promise((resolve) => setTimeout(resolve, 400));
      signal.throwIfAborted();
      yield { type: 'delta', text: 'Gemma fixture reply.' };
      yield { type: 'done', result: { text, usage: { inputTokens: 10, outputTokens: 8 } } };
    },
    classifyError: () => 'unavailable',
  });
}
const fixtureOrigin = 'https://intelligence.habibiland.org';
const ids = { member: '111111111111111111', other: '222222222222222222', admin: '333333333333333333' };
const key = () => randomBytes(32).toString('hex');
const db = openWorkspace(':memory:');
const backendKey = key();
const backend = createWorkspaceServer({ db, key: backendKey, usageKey: key(), admins: [ids.admin] });
await new Promise((resolve) => backend.listen(0, '127.0.0.1', resolve));

const vite = await createVite({ server: { middlewareMode: true }, appType: 'spa' });
const { default: worker } = await vite.ssrLoadModule('/src/worker.ts');
const { seal, epochSeconds } = await vite.ssrLoadModule('/functions/_session.ts');
const { discordConfig } = await vite.ssrLoadModule('/functions/_discord.ts');

const env = {
  PASSCODE: key(), SESSION_SECRET: key(), DISCORD_BOT_TOKEN: 'local-fixture-only',
  DISCORD_CLIENT_ID: ids.member, DISCORD_GUILD_ID: ids.other, DISCORD_ACCESS_ROLE_ID: ids.admin,
  HI_BACKEND_URL: 'https://workspace-origin.invalid', HI_BACKEND_KEY: backendKey,
  HI_ACCESS_CLIENT_ID: 'local-fixture-only', HI_ACCESS_CLIENT_SECRET: 'local-fixture-only',
};
const fetchLocal = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input);
  if (url.origin !== env.HI_BACKEND_URL) throw new Error('The workspace fixture only permits requests to its local backend');
  return fetchLocal(`http://127.0.0.1:${backend.address().port}${url.pathname}`, init);
};

const app = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1:' + port);
    const cookieName = 'hi-local-fixture';
    if (url.pathname === '/__fixture') {
      const requested = url.searchParams.get('user');
      const fixture = ['member', 'other', 'admin', 'preview'].includes(requested) ? requested : 'member';
      res.writeHead(303, { 'Set-Cookie': `${cookieName}=${fixture}; HttpOnly; SameSite=Strict; Path=/`, Location: '/workspace' });
      res.end();
      return;
    }
    if (url.pathname === '/__habibi/profile') {
      res.writeHead(204).end();
      return;
    }
    if (!url.pathname.startsWith('/api/workspace')) {
      vite.middlewares(req, res);
      return;
    }

    const fixture = req.headers.cookie?.match(/(?:^|; )hi-local-fixture=(member|other|admin|preview)(?:;|$)/u)?.[1] ?? 'member';
    const expiry = epochSeconds() + 600;
    const headers = new Headers();
    if (fixture === 'preview') {
      headers.set('Cookie', 'hi_session=' + await seal(env.SESSION_SECRET, 'habibi-session-v1', String(expiry)));
    } else {
      const purpose = discordConfig(env).sessionPurpose;
      headers.set('Cookie', '__Host-hi-discord-session=' + await seal(env.SESSION_SECRET, purpose, `${expiry}.${ids[fixture]}`));
    }
    if (req.headers.origin === url.origin) headers.set('Origin', fixtureOrigin);
    if (req.headers['content-type']) headers.set('Content-Type', req.headers['content-type']);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const result = await worker.fetch(new Request(fixtureOrigin + url.pathname + url.search, {
      method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
    }), env);
    res.writeHead(result.status, Object.fromEntries(result.headers));
    if (!result.body) { res.end(); return; }
    const source = Readable.fromWeb(result.body);
    source.on('error', () => res.destroy());
    res.once('close', () => source.destroy());
    source.pipe(res);
  } catch (error) {
    console.error(error.message);
    res.writeHead(500).end();
  }
});
app.listen(port, '127.0.0.1', () => console.log(`Workspace fixture: http://127.0.0.1:${port}/__fixture?user=member`));

async function close() {
  app.closeAllConnections();
  await Promise.all([vite.close(), new Promise((resolve) => app.close(resolve)), new Promise((resolve) => backend.close(resolve))]);
  db.close();
}

process.once('SIGINT', () => { void close(); });
process.once('SIGTERM', () => { void close(); });
