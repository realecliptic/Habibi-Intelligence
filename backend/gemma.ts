import type { GenerateInput, GenerateResult, ProviderAdapter, StreamEvent } from './provider-contract.ts';

import { GEMMA_MODEL, GEMMA_RELAY_URL, signGemmaRequest } from '../src/gemma-relay-contract.ts';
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

type Chunk = {
  choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: unknown;
  response?: string;
  finish_reason?: string;
};

async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  let pending = '';
  let lines: string[] = [];
  const reader = body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      let end: number;
      while ((end = pending.indexOf('\n')) !== -1) {
        const line = pending.slice(0, end).replace(/\r$/u, '');
        pending = pending.slice(end + 1);
        if (line === '') {
          if (lines.length) yield lines.join('\n');
          lines = [];
        } else if (line.startsWith('data:')) {
          lines.push(line.slice(5).trimStart());
        }
      }
      if (pending.length + lines.reduce((size, line) => size + line.length, 0) > 64_000) throw new InferenceError(502);
    }
    pending += decoder.decode();
    if (pending.startsWith('data:')) lines.push(pending.slice(5).trimStart());
    if (lines.length) yield lines.join('\n');
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export function gemmaAdapter({ key }: { key: string }): ProviderAdapter {
  if (!/^[a-f0-9]{64}$/u.test(key)) throw new Error('Invalid Gemma relay configuration');

  async function request(input: GenerateInput, stream: boolean) {
    if (input.model !== GEMMA_MODEL) throw new InferenceError(400);
    const body = JSON.stringify({
      messages: input.messages.map(({ role, text }) => ({ role, content: text })),
      max_tokens: input.maxOutputTokens,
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
      let metered: GenerateResult['usage'];
      let ended = false;
      let finishReason: GenerateResult['finishReason'];
      for await (const data of events(response.body)) {
        if (data === '[DONE]') {
          ended = true;
          break;
        }
        const chunk = JSON.parse(data) as Chunk;
        if (chunk.error) throw new InferenceError(502);
        metered = usage(chunk.usage) ?? metered;
        const choice = chunk.choices?.[0];
        const finish = choice?.finish_reason ?? chunk.finish_reason;
        if (finish === 'stop' || finish === 'length') ended = true;
        if (finish === 'length') finishReason = 'length';
        const delta = choice?.delta?.content ?? chunk.response;
        if (typeof delta === 'string' && delta) {
          text += delta;
          if (text.length > 24_000) throw new InferenceError(502);
          yield { type: 'delta', text: delta };
        }
      }
      if (!ended || (!text.trim() && !finishReason)) throw new InferenceError(502);
      yield { type: 'done', result: { text, usage: metered, ...(finishReason ? { finishReason } : {}) } };
    },
    classifyError(error) {
      if (error instanceof InferenceError) {
        if (error.status === 429 || error.status === 402) return 'rate_limited';
        if ([400, 413, 422].includes(error.status)) return 'invalid_request';
      }
      return 'unavailable';
    },
  };
}
