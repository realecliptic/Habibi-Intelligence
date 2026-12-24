import type { GenerateInput, GenerateResult, ProviderAdapter, StreamEvent, ToolCall } from './provider-contract.ts';

import { serverEvents } from './sse.ts';
import { GEMMA_MODEL, GEMMA_RELAY_URL, signGemmaRequest, type GemmaMessage, type GemmaToolCall } from '../src/gemma-relay-contract.ts';
export { GEMMA_MODEL };

class InferenceError extends Error {
  readonly status: number;

  constructor(status: number) {
    super('Workers AI request failed');
    this.status = status;
  }
}

function usage(value?: { prompt_tokens?: number; completion_tokens?: number }): GenerateResult['usage'] {
  const { prompt_tokens, completion_tokens } = value ?? {};
  if (typeof prompt_tokens === 'number' && typeof completion_tokens === 'number' &&
      Number.isSafeInteger(prompt_tokens) && Number.isSafeInteger(completion_tokens) &&
      prompt_tokens >= 0 && completion_tokens >= 0) {
    return { inputTokens: prompt_tokens, outputTokens: completion_tokens };
  }
}

type CallPiece = { index?: number; id?: string; name?: string; arguments?: unknown; function?: { name?: string; arguments?: unknown } };

/** Joins the pieces of tool calls. Workers AI sends them the OpenAI way, or whole with the arguments as an object. */
function callCollector() {
  const calls: { id?: string; name: string; json: string; value?: unknown }[] = [];
  return {
    add(pieces: CallPiece[] | undefined) {
      for (const piece of Array.isArray(pieces) ? pieces : []) {
        const at = piece.index ?? calls.length;
        const call = calls[at] ??= { name: '', json: '' };
        call.id ??= piece.id;
        call.name ||= piece.function?.name ?? piece.name ?? '';
        const given = piece.function?.arguments ?? piece.arguments;
        if (typeof given === 'string') call.json += given;
        else if (given) call.value = given;
      }
    },
    finish(): ToolCall[] {
      return calls.filter(Boolean).map((call, index) => {
        let value = call.value;
        try { value ??= JSON.parse(call.json || '{}'); } catch { value = null; }
        return { id: call.id ?? 'call_' + index, name: call.name, arguments: value };
      });
    },
  };
}

function relayMessages(input: GenerateInput): GemmaMessage[] {
  return [...input.messages.map(({ role, text }) => ({ role, content: text })), ...(input.turns ?? []).flatMap(({ text, calls, results }): GemmaMessage[] => [
    { role: 'assistant', content: text, tool_calls: calls.map(({ id, name, arguments: value }): GemmaToolCall =>
      ({ id, type: 'function', function: { name, arguments: JSON.stringify(value ?? {}) } })) },
    ...results.map(({ id, name, output }) => ({ role: 'tool' as const, tool_call_id: id, name, content: output })),
  ])];
}

type Chunk = {
  choices?: Array<{ delta?: { content?: string; tool_calls?: CallPiece[] }; finish_reason?: string | null }>;
  tool_calls?: CallPiece[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: unknown;
  response?: string;
  finish_reason?: string;
};

export function gemmaAdapter({ key }: { key: string }): ProviderAdapter {
  if (!/^[a-f0-9]{64}$/u.test(key)) throw new Error('Invalid Gemma relay configuration');

  async function request(input: GenerateInput, stream: boolean) {
    if (input.model !== GEMMA_MODEL) throw new InferenceError(400);
    const body = JSON.stringify({
      messages: relayMessages(input),
      max_tokens: input.maxOutputTokens,
      ...(input.reasoning === true && { reasoning: true }),
      ...(input.image && { image: input.image }),
      ...((input.tools || input.extended) && { extended: true }),
      ...(input.tools && { tools: input.tools.map((tool) => ({ type: 'function', function: tool })), tool_choice: input.toolChoice }),
      stream,
    });
    const timestamp = String(Math.floor(Date.now() / 1000));
    return fetch(GEMMA_RELAY_URL, {
      method: 'POST',
      redirect: 'error',
      signal: input.signal,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Habibi-Intelligence-Pi/1.0',
        'X-HI-Gemma-Time': timestamp,
        'X-HI-Gemma-Signature': await signGemmaRequest(key, timestamp, body),
      },
      body,
    });
  }

  return {
    tools: true,
    models: async () => [{ id: GEMMA_MODEL, name: 'Gemma 4' }],
    async generate(input) {
      const response = await request(input, false);
      if (!response.ok) throw new InferenceError(response.status);
      const data = await response.json() as {
        usage?: Chunk['usage'];
        response?: string;
        choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
        finish_reason?: string;
      };
      const text = data.choices?.[0]?.message?.content ?? data.response;
      const finish = data.choices?.[0]?.finish_reason ?? data.finish_reason;
      if ((typeof text !== 'string' || !text.trim()) && finish !== 'length') throw new InferenceError(502);
      return {
        text: text ?? '', usage: usage(data.usage),
        ...(finish === 'length' ? { finishReason: 'length' as const } : {}),
      };
    },
    async *stream(input): AsyncGenerator<StreamEvent> {
      const response = await request(input, true);
      if (!response.ok || !response.body || !response.headers.get('Content-Type')?.includes('text/event-stream')) {
        throw new InferenceError(response.status);
      }
      let text = '';
      const collector = callCollector();
      let metered: GenerateResult['usage'];
      let ended = false;
      let finishReason: GenerateResult['finishReason'];
      for await (const data of serverEvents(response.body)) {
        if (data === '[DONE]') {
          ended = true;
          break;
        }
        const chunk = JSON.parse(data) as Chunk;
        if (chunk.error) throw new InferenceError(502);
        metered = usage(chunk.usage) ?? metered;
        const choice = chunk.choices?.[0];
        const finish = choice?.finish_reason ?? chunk.finish_reason;
        if (finish === 'stop' || finish === 'length' || finish === 'tool_calls') ended = true;
        collector.add(choice?.delta?.tool_calls ?? chunk.tool_calls);
        if (finish === 'length') finishReason = 'length';
        const delta = choice?.delta?.content ?? chunk.response;
        if (typeof delta === 'string' && delta) {
          text += delta;
          if (text.length > 24_000) throw new InferenceError(502);
          yield { type: 'delta', text: delta };
        }
      }
      const toolCalls = finishReason ? [] : collector.finish();
      if (!ended || (!text.trim() && !finishReason && !toolCalls.length)) throw new InferenceError(502);
      yield { type: 'done', result: { text, usage: metered, ...(finishReason ? { finishReason } : {}), ...(toolCalls.length ? { toolCalls } : {}) } };
    },
    classifyError(error) {
      if (error instanceof InferenceError) {
        if (error.status === 402) return 'daily_allowance';
        if (error.status === 429) return 'rate_limited';
        if ([400, 413, 422].includes(error.status)) return 'invalid_request';
      }
      return 'unavailable';
    },
  };
}
