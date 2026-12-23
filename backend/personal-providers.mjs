import { serverEvents } from './sse.ts';

const google = 'https://generativelanguage.googleapis.com/v1beta';
const openai = 'https://api.openai.com/v1';
const anthropic = 'https://api.anthropic.com/v1';

export const personalModels = {
  Gemini: { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite' },
  ChatGPT: { id: 'gpt-5-mini', name: 'GPT-5 mini' },
  Claude: { id: 'claude-haiku-4-5-20251001', name: 'Claude Haiku 4.5' },
};

class ProviderHttpError extends Error {
  constructor(status) {
    super('Provider request failed');
    this.status = status;
  }
}

function refused() {
  return Object.assign(new ProviderHttpError(400), { refused: true });
}

// Gemini leaves these filters off by default. The high threshold stops clear cases and leaves educational and medical answers alone.
const geminiSafety = ['HARASSMENT', 'HATE_SPEECH', 'SEXUALLY_EXPLICIT', 'DANGEROUS_CONTENT']
  .map((category) => ({ category: 'HARM_CATEGORY_' + category, threshold: 'BLOCK_ONLY_HIGH' }));

const classify = (error) => {
  if (error?.refused) return 'safety_blocked';
  if (error?.status === 401 || error?.status === 403) return 'key_rejected';
  if (error?.status === 429 || error?.status === 402) return 'rate_limited';
  return error?.status === 400 ? 'invalid_request' : 'unavailable';
};

const headersFor = {
  Gemini: (key) => ({ 'x-goog-api-key': key }),
  ChatGPT: (key) => ({ Authorization: 'Bearer ' + key }),
  Claude: (key) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
};
const origins = { Gemini: google, ChatGPT: openai, Claude: anthropic };

export async function validatePersonalKey(provider, key, signal) {
  const model = personalModels[provider].id;
  const response = await fetch(origins[provider] + '/models/' + model, {
    headers: headersFor[provider](key), signal, redirect: 'error', cache: 'no-store',
  });
  if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) {
    await response.body?.cancel().catch(() => undefined);
    throw new ProviderHttpError(response.ok ? 502 : response.status);
  }
  const metadata = await response.json();
  const matches = provider === 'Gemini' ? metadata?.name === 'models/' + model
    : metadata?.id === model || (provider === 'ChatGPT' && typeof metadata?.id === 'string' && metadata.id.startsWith(model + '-'));
  if (!matches) {
    throw new ProviderHttpError(404);
  }
}

/** Gemini refuses an object without properties. */
const declaration = ({ parameters, ...tool }) => Object.keys(parameters.properties).length ? { ...tool, parameters } : tool;

function requestFor(provider, { model, messages, maxOutputTokens, image, reduceSensitive, tools, toolChoice, turns = [] }) {
  const [system, ...conversation] = messages;
  const chat = conversation.map(({ role, text }) => ({ role, content: text }));
  const last = chat.at(-1);
  if (provider === 'Gemini') return {
    url: google + '/models/' + model + ':streamGenerateContent?alt=sse',
    body: {
      systemInstruction: { parts: [{ text: system.text }] },
      contents: chat.map((message) => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }, ...(image && message === last
          ? [{ inlineData: { mimeType: image.mimeType, data: image.data } }] : [])],
      })).concat(turns.flatMap(({ raw, results }) => [{ role: 'model', parts: raw }, { role: 'user', parts: results.map(({ id, name, output }) =>
        ({ functionResponse: { ...(!id.startsWith('call_') && { id }), name, response: { result: output } } })) }])),
      generationConfig: { maxOutputTokens },
      ...(tools && { tools: [{ functionDeclarations: tools.map(declaration) }], toolConfig: { functionCallingConfig: { mode: toolChoice === 'none' ? 'NONE' : 'AUTO' } } }),
      ...(reduceSensitive && { safetySettings: geminiSafety }),
    },
  };
  if (provider === 'ChatGPT') {
    if (image) last.content = [
      { type: 'input_text', text: last.content },
      { type: 'input_image', image_url: `data:${image.mimeType};base64,${image.data}`, detail: 'auto' },
    ];
    return {
      url: openai + '/responses',
      body: { model, instructions: system.text, max_output_tokens: maxOutputTokens, stream: true, store: false,
        input: [...chat, ...turns.flatMap(({ raw, results }) => [...raw, ...results.map(({ id, output }) => ({ type: 'function_call_output', call_id: id, output }))])],
        ...(tools && { tools: tools.map((tool) => ({ type: 'function', ...tool, strict: false })), tool_choice: toolChoice, include: ['reasoning.encrypted_content'] }) },
    };
  }
  if (image) last.content = [
    { type: 'text', text: last.content },
    { type: 'image', source: { type: 'base64', media_type: image.mimeType, data: image.data } },
  ];
  return {
    url: anthropic + '/messages',
    body: { model, system: system.text, max_tokens: maxOutputTokens, stream: true,
      messages: [...chat, ...turns.flatMap(({ raw, results }) => [{ role: 'assistant', content: raw },
        { role: 'user', content: results.map(({ id, output }) => ({ type: 'tool_result', tool_use_id: id, content: output })) }])],
      ...(tools && { tools: tools.map(({ name, description, parameters }) => ({ name, description, input_schema: parameters })), tool_choice: { type: toolChoice } }) },
  };
}

/** Arguments a model wrote. Anything that isn't JSON is refused by the tool, which tells the model. */
function parsed(json) {
  try { return JSON.parse(json); } catch { return null; }
}

function geminiEvent(event, state) {
  if (event.error) throw new ProviderHttpError(event.error.code ?? 502);
  if (event.promptFeedback?.blockReason) throw refused();
  const candidate = event.candidates?.[0];
  const metadata = event.usageMetadata;
  if (metadata) {
    state.input = metadata.promptTokenCount;
    // Include reasoning when the provider reports it separately.
    state.output = Number.isSafeInteger(metadata.candidatesTokenCount)
      ? metadata.candidatesTokenCount + (metadata.thoughtsTokenCount ?? 0) : undefined;
  }
  if (candidate?.finishReason && candidate.finishReason !== 'FINISH_REASON_UNSPECIFIED') {
    if (['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST'].includes(candidate.finishReason)) throw refused();
    if (!['STOP', 'MAX_TOKENS'].includes(candidate.finishReason)) throw new ProviderHttpError(400);
    state.done = true;
    state.limited = candidate.finishReason === 'MAX_TOKENS';
  }
  for (const part of candidate?.content?.parts ?? []) {
    state.raw.push(part);
    if (part.functionCall) state.calls.push({ id: part.functionCall.id ?? 'call_' + state.calls.length, name: part.functionCall.name, arguments: part.functionCall.args ?? {} });
  }
  return (candidate?.content?.parts ?? []).filter((part) => !part.thought && typeof part.text === 'string').map((part) => part.text).join('');
}

function openAiEvent(event, state) {
  if (['response.output_text.delta', 'response.refusal.delta'].includes(event.type)) return event.delta;
  if (event.type === 'response.output_item.done' && event.item) {
    state.raw.push(event.item);
    if (event.item.type === 'function_call') state.calls.push({ id: event.item.call_id, name: event.item.name, arguments: parsed(event.item.arguments) });
  }
  if (event.type === 'response.failed' || event.type === 'error') {
    const code = event.response?.error?.code ?? event.code;
    throw new ProviderHttpError(['rate_limit_exceeded', 'insufficient_quota'].includes(code) ? 429 : 502);
  }
  if (event.type === 'response.completed' || event.type === 'response.incomplete') {
    state.limited = event.response?.incomplete_details?.reason === 'max_output_tokens';
    if (event.response?.incomplete_details?.reason === 'content_filter') throw refused();
    if (event.type === 'response.incomplete' && !state.limited) throw new ProviderHttpError(400);
    state.done = true;
    state.input = event.response?.usage?.input_tokens;
    state.output = event.response?.usage?.output_tokens;
  }
}

function claudeEvent(event, state) {
  if (event.type === 'content_block_start') state.raw[event.index] = { ...event.content_block, ...(event.content_block.type === 'tool_use' && { input: '' }) };
  if (event.type === 'content_block_delta') {
    const block = state.raw[event.index];
    if (block && event.delta?.type === 'text_delta') block.text += event.delta.text;
    if (block && event.delta?.type === 'input_json_delta') block.input += event.delta.partial_json;
  }
  if (event.type === 'content_block_stop' && state.raw[event.index]?.type === 'tool_use') {
    const block = state.raw[event.index];
    block.input = parsed(block.input || '{}') ?? {};
    state.calls.push({ id: block.id, name: block.name, arguments: block.input });
  }
  if (event.type === 'message_start') state.input = event.message?.usage?.input_tokens;
  if (event.type === 'content_block_start' && event.content_block?.type === 'text') return event.content_block.text;
  if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') return event.delta.text;
  if (event.type === 'message_delta') {
    state.output = event.usage?.output_tokens ?? state.output;
    if (event.delta?.stop_reason === 'refusal') throw refused();
    state.limited ||= event.delta?.stop_reason === 'max_tokens';
  }
  if (event.type === 'message_stop') state.done = true;
  if (event.type === 'error') throw new ProviderHttpError(event.error?.type === 'rate_limit_error' ? 429 : 502);
}

const consume = { Gemini: geminiEvent, ChatGPT: openAiEvent, Claude: claudeEvent };

export function personalProviderAdapter(provider, key) {
  const model = personalModels[provider];
  return {
    tools: true,
    models: async () => [model],
    classifyError: classify,
    async *stream(input) {
      if (input.model !== model.id) throw new ProviderHttpError(400);
      const { url, body } = requestFor(provider, input);
      const response = await fetch(url, {
        method: 'POST', redirect: 'error', signal: input.signal, cache: 'no-store',
        headers: { ...headersFor[provider](key), 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify(body),
      });
      if (!response.ok || !response.body || !response.headers.get('Content-Type')?.includes('text/event-stream')) {
        await response.body?.cancel().catch(() => undefined);
        throw new ProviderHttpError(response.ok ? 502 : response.status);
      }
      const state = { raw: [], calls: [] };
      let text = '';
      for await (const payload of serverEvents(response.body)) {
        if (payload === '[DONE]') break;
        input.signal.throwIfAborted();
        const event = JSON.parse(payload);
        const delta = consume[provider](event, state);
        if (typeof delta !== 'string' || !delta) continue;
        if (text.length + delta.length > 24_000) throw new ProviderHttpError(502);
        text += delta;
        yield { type: 'delta', text: delta };
      }
      if (!state.done) throw new ProviderHttpError(502);
      const usage = [state.input, state.output].every((n) => Number.isSafeInteger(n) && n >= 0)
        ? { inputTokens: state.input, outputTokens: state.output } : undefined;
      yield { type: 'done', result: { text, usage, finishReason: state.limited ? 'length' : undefined,
        ...(state.calls.length && !state.limited && { toolCalls: state.calls, raw: state.raw.filter((block) => block.type !== 'text' || block.text) }) } };
    },
  };
}
