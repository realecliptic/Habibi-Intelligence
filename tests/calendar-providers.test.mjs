import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { createServer as createVite } from 'vite';
import { calendarReply } from '../backend/calendar/conversation.mjs';
import { gemmaAdapter } from '../backend/gemma.ts';
import { personalModels, personalProviderAdapter } from '../backend/personal-providers.mjs';
import { GEMMA_MODEL } from '../src/gemma-relay-contract.ts';

const sse = (events) => new Response(events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join(''), { headers: { 'Content-Type': 'text/event-stream' } });
const definitions = [{ name: 'list_calendars', description: 'Lists calendars.', parameters: { type: 'object', properties: {}, required: [] } },
  { name: 'get_calendar_event', description: 'Reads one.', parameters: { type: 'object', properties: { event: { type: 'string' } }, required: ['event'] } }];
function session() {
  const runs = [];
  return { runs, definitions, closed: false, used: true, finish: (text) => ({ text, items: [] }),
    async run(name, args) { runs.push([name, args]); return '{"ok":true}'; } };
}
const input = (model) => ({ model, maxOutputTokens: 100, signal: new AbortController().signal,
  messages: [{ role: 'system', text: 'Guide.' }, { role: 'user', text: 'What is on?' }] });
async function run(adapter, model, held = session()) {
  const events = await Array.fromAsync(calendarReply(adapter, input(model), held));
  return { events, held, last: events.at(-1).result };
}

test('each provider gets tools and results in its own format', async (t) => {
  const bodies = [];
  let answers;
  t.mock.method(globalThis, 'fetch', async (_url, init) => { bodies.push(JSON.parse(init.body)); return sse(answers[bodies.length - 1]); });
  const start = (list) => { bodies.length = 0; answers = list; };

  await t.test('Gemini', async () => {
    start([[{ candidates: [{ content: { parts: [{ functionCall: { name: 'get_calendar_event', args: { event: 'e1' } }, thoughtSignature: 'signed' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 } }],
      [{ candidates: [{ content: { parts: [{ text: 'One event.' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3 } }]]);
    const { held, last } = await run(personalProviderAdapter('Gemini', 'fixture'), personalModels.Gemini.id);
    assert.deepEqual(held.runs, [['get_calendar_event', { event: 'e1' }]]);
    assert.equal(last.text, 'One event.');
    assert.equal(bodies[0].tools[0].functionDeclarations[0].parameters, undefined);
    assert.equal(bodies[1].contents.at(-2).parts[0].thoughtSignature, 'signed', 'the signature goes back unchanged');
    assert.equal(bodies[1].contents.at(-1).parts[0].functionResponse.name, 'get_calendar_event');
  });

  await t.test('ChatGPT', async () => {
    const reasoning = { type: 'reasoning', id: 'r1', encrypted_content: 'x' };
    const call = { type: 'function_call', call_id: 'k1', name: 'get_calendar_event', arguments: '{"event":"e1"}' };
    const done = (tokens) => ({ type: 'response.completed', response: { status: 'completed', usage: { input_tokens: tokens, output_tokens: 1 } } });
    start([[{ type: 'response.output_item.done', item: reasoning }, { type: 'response.output_item.done', item: call }, done(3)], [{ type: 'response.output_text.delta', delta: 'One event.' }, done(4)]]);
    const { held, last } = await run(personalProviderAdapter('ChatGPT', 'fixture'), personalModels.ChatGPT.id);
    assert.deepEqual(held.runs, [['get_calendar_event', { event: 'e1' }]]);
    assert.equal(last.text, 'One event.');
    assert.equal(last.usage.inputTokens, 7);
    assert.deepEqual(bodies[1].input.slice(-3), [reasoning, call, { type: 'function_call_output', call_id: 'k1', output: '{"ok":true}' }]);
    assert.equal(bodies[0].store, false);
  });

  await t.test('Claude', async () => {
    const usage = [{ type: 'message_start', message: { usage: { input_tokens: 3 } } }];
    const end = (reason) => [{ type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: 1 } }, { type: 'message_stop' }];
    start([[...usage, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Looking.' } }, { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't1', name: 'get_calendar_event', input: {} } }, { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"event":' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '"e1"}' } }, { type: 'content_block_stop', index: 1 }, ...end('tool_use')],
    [...usage, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'One event.' } }, { type: 'content_block_stop', index: 0 }, ...end('end_turn')]]);
    const { held, last } = await run(personalProviderAdapter('Claude', 'fixture'), personalModels.Claude.id);
    assert.deepEqual(held.runs, [['get_calendar_event', { event: 'e1' }]]);
    assert.equal(last.text, 'One event.');
    assert.deepEqual(bodies[1].messages.at(-2).content, [{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: 't1', name: 'get_calendar_event', input: { event: 'e1' } }]);
    assert.equal(bodies[1].messages.at(-1).content[0].tool_use_id, 't1');
  });
});

test('Gemma uses tools through the signed relay, or writes calls as text when its service refuses them', async (t) => {
  const vite = await createVite({ configFile: false, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  t.after(() => vite.close());
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'error', () => {});
  const { relayGemma } = await vite.ssrLoadModule('/functions/_gemma.ts');
  const key = randomBytes(32).toString('hex');
  let requests = [];
  let answer;
  let status = 200;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const ai = { run: async (_model, body) => { requests.push(body); return answer(body).body; } };
    const response = await relayGemma(new Request(url, init), key, ai);
    status = response.status;
    return response;
  });
  const chunk = (delta, finish) => ({ choices: [{ delta, finish_reason: finish ?? null }] });
  const usage = { choices: [], usage: { prompt_tokens: 4, completion_tokens: 2 } };

  answer = ({ messages }) => messages.at(-1).role === 'tool' ? sse([chunk({ content: 'One event.' }, 'stop'), usage])
    : sse([chunk({ tool_calls: [{ index: 0, id: 'g1', function: { name: 'get_calendar_event', arguments: '{"event"' } }] }), chunk({ tool_calls: [{ index: 0, function: { arguments: ':"e1"}' } }] }, 'tool_calls'), usage]);
  const native = await run(gemmaAdapter({ key }), GEMMA_MODEL);
  assert.equal(status, 200);
  assert.deepEqual(native.held.runs, [['get_calendar_event', { event: 'e1' }]]);
  assert.equal(native.last.text, 'One event.');
  assert.equal(requests[0].tools.length, 2);
  assert.deepEqual(requests[1].messages.slice(-2).map(({ role }) => role), ['assistant', 'tool']);

  requests = [];
  answer = ({ tools, messages }) => {
    if (tools) throw Object.assign(new Error('5006: bad input'), { name: 'InferenceUpstreamError' });
    return sse([chunk({ content: messages.at(-1).content.startsWith('Tool results') ? 'One event.' : '<tool_call>{"name":"list_calendars","arguments":{}}</tool_call>' }, 'stop'), usage]);
  };
  const written = await run(gemmaAdapter({ key }), GEMMA_MODEL);
  assert.deepEqual(written.held.runs, [['list_calendars', {}]]);
  assert.equal(written.last.text, 'One event.');
  assert.ok(!written.events.some(({ type }) => type === 'delta'), 'a written call is never shown');
  assert.deepEqual(requests.map(({ tools }) => Boolean(tools)), [true, false, false]);
});
