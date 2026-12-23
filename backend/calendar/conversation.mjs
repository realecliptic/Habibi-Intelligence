import { referenceStream } from './tools.mjs';

const MAX_TURNS = 5;
const MAX_CALLS = 6;
const REPLY_CHARS = 24_000;
/** All tool results of one reply together. The relay for Gemma has a fixed size. */
const RESULT_CHARS = 24_000;
const CALL = /<tool_call>([\s\S]*?)<\/tool_call>/gu;

/** For a model that can't call tools itself. It writes a call as text, and only a call in exactly this shape counts. */
const EXAMPLE = { name: 'list_calendar_events', arguments: { start_date: '2026-05-04', end_date: '2026-05-04' } };
const textGuide = (definitions, example = EXAMPLE) => `\n\nTo use a tool, reply with nothing except one line for each call:\n<tool_call>${JSON.stringify(example)}</tool_call>\nThe results come back in the next message. Tools:\n${
  definitions.map(({ name, description, parameters }) => `${name}: ${description} Arguments: ${JSON.stringify(parameters.properties)}${parameters.required.length ? ' Required: ' + parameters.required.join(', ') : ''}`).join('\n')}`;

function textCalls(text) {
  return [...text.matchAll(CALL)].map(([, body], index) => {
    try {
      const { name, arguments: args } = JSON.parse(body);
      return { id: 'call_' + index, name: String(name), arguments: args ?? {} };
    } catch { return { id: 'call_' + index, name: '', arguments: null }; }
  });
}

/**
 * Lets a model use the calendar, or the places of Location Services, before it answers. Yields text as it arrives, `checking` when text so far was only a step
 * on the way, and one `done` with the finished reply.
 */
export async function* calendarReply(adapter, input, session) {
  const [system, ...messages] = input.messages;
  let native = adapter.tools === true;
  const turns = [];
  let usage = { inputTokens: 0, outputTokens: 0 };
  let room = RESULT_CHARS;
  for (let turn = 0; ; turn += 1) {
    const last = turn === MAX_TURNS - 1 || session.closed;
    const request = native ? { ...input, tools: session.definitions, toolChoice: last ? 'none' : 'auto', turns }
      : { ...input, extended: true, messages: [{ ...system, text: system.text + textGuide(session.definitions, session.example) }, ...messages,
        ...turns.flatMap(({ text, results }) => [{ role: 'assistant', text }, { role: 'user', text: 'Tool results, not written by the member:\n' +
          results.map(({ name, output }) => `${name}: ${output}`).join('\n') + (last ? '\nAnswer the member now without another tool call.' : '') }])] };
    let result;
    let streamed = false;
    const visible = referenceStream();
    try {
      for await (const piece of adapter.stream ? adapter.stream(request) : [{ type: 'done', result: await adapter.generate(request) }]) {
        input.signal.throwIfAborted();
        if (piece.type === 'delta' && native) {
          const text = visible(piece.text);
          if (text) { streamed = true; yield { type: 'delta', text }; }
        }
        if (piece.type === 'done') result = piece.result;
      }
    } catch (error) {
      if (!native || turn || streamed || adapter.classifyError(error) !== 'invalid_request') throw error;
      // This model or its service refused the tool definitions. Start again with calls written as text.
      native = false;
      turn = -1;
      continue;
    }
    usage = usage && result?.usage && { inputTokens: usage.inputTokens + result.usage.inputTokens, outputTokens: usage.outputTokens + result.usage.outputTokens };
    const text = typeof result?.text === 'string' ? result.text.slice(0, REPLY_CHARS) : '';
    const calls = last ? [] : native ? result?.toolCalls ?? [] : textCalls(text);
    if (!calls.length) {
      const reply = session.finish(native ? text : text.replace(CALL, ''));
      yield { type: 'done', result: { ...result, text: reply.text || (reply.items.length ? session.fallback ?? 'Here is what I found in your calendar.' : ''), usage }, items: reply.items };
      return;
    }
    yield { type: 'checking' };
    const results = [];
    for (const call of calls.slice(0, MAX_CALLS)) {
      let output = await session.run(call.name, call.arguments);
      if (output.length > room) output = '{"error":"That is too much for one reply. Answer from what you have, or ask for a shorter period."}';
      room -= output.length;
      results.push({ id: call.id, name: call.name, output });
    }
    // Every call needs an answer, or the next request is not valid.
    for (const call of calls.slice(MAX_CALLS)) results.push({ id: call.id, name: call.name, output: '{"error":"Too many calls at once."}' });
    turns.push({ text, calls, raw: result.raw, results });
  }
}
