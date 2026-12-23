import {
  GEMMA_REQUEST_CHARS, COMPARE_MAX_OUTPUT, GEMMA_MODEL, KNOWLEDGE_IMAGE_BYTES, KNOWLEDGE_IMAGE_TYPES,
  verifyGemmaRequest, type GemmaMessage, type KnowledgeImage,
} from '../src/gemma-relay-contract';
import { workspaceError } from './_workspace';

type VisionPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
type BindingMessage = { role: GemmaMessage['role']; content: string | VisionPart[] };

export interface GemmaBinding {
  run(model: string, input: { messages: BindingMessage[]; max_completion_tokens: number; stream: boolean;
    chat_template_kwargs: { enable_thinking: boolean } }): Promise<unknown>;
}

const MAX_IMAGE_BASE64 = 4 * Math.ceil(KNOWLEDGE_IMAGE_BYTES / 3);
const MAX_BYTES = 64 * 1024 + MAX_IMAGE_BASE64;

async function readBody(request: Request) {
  if (!request.body || Number(request.headers.get('Content-Length')) > MAX_BYTES) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) return body + decoder.decode();
      size += item.value.length;
      if (size > MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(item.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function validImage(value: unknown): value is KnowledgeImage {
  if (!value || typeof value !== 'object') return false;
  const { mimeType, data } = value as KnowledgeImage;
  return KNOWLEDGE_IMAGE_TYPES.includes(mimeType) && typeof data === 'string' && data.length > 0 &&
    data.length <= MAX_IMAGE_BASE64 && data.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/u.test(data) &&
    data.length / 4 * 3 - (data.endsWith('==') ? 2 : Number(data.endsWith('='))) <= KNOWLEDGE_IMAGE_BYTES;
}

function validInput(data: unknown): data is {
  messages: GemmaMessage[]; max_tokens: number; stream: boolean; image?: KnowledgeImage; reasoning?: boolean;
} {
  if (!data || typeof data !== 'object') return false;
  const { messages, max_tokens, stream, image, reasoning } = data as {
    messages?: unknown;
    max_tokens?: number;
    stream?: boolean;
    image?: unknown;
    reasoning?: unknown;
  };
  if (!Array.isArray(messages) || messages.length < 2 || messages.length > 17 ||
      typeof max_tokens !== 'number' || !Number.isInteger(max_tokens) || max_tokens < 1 ||
      max_tokens > COMPARE_MAX_OUTPUT || typeof stream !== 'boolean' ||
      (reasoning !== undefined && typeof reasoning !== 'boolean') || (image !== undefined && !validImage(image))) return false;
  let size = 0;
  for (const [index, message] of messages.entries()) {
    if (!message || typeof message.content !== 'string' ||
        (index === 0 ? message.role !== 'system' : !['user', 'assistant'].includes(message.role))) return false;
    size += message.content.length;
  }
  return messages.at(-1)?.role === 'user' && size <= GEMMA_REQUEST_CHARS;
}

export async function relayGemma(request: Request, key: string | undefined, ai: GemmaBinding | undefined) {
  const signature = request.headers.get('X-HI-Gemma-Signature') ?? '';
  const timestamp = request.headers.get('X-HI-Gemma-Time') ?? '';
  if (request.method !== 'POST' || !key || !/^[a-f0-9]{64}$/u.test(key) ||
      !/^[a-f0-9]{64}$/u.test(signature) || !/^\d{10,12}$/u.test(timestamp)) return workspaceError(404, 'route_not_found');
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return workspaceError(415, 'json_required');

  try {
    const body = await readBody(request);
    if (body === null) return workspaceError(413, 'body_too_large');
    if (!await verifyGemmaRequest(key, timestamp, signature, body)) return workspaceError(404, 'route_not_found');
    let input: unknown;
    try { input = JSON.parse(body); } catch { return workspaceError(400, 'invalid_body'); }
    if (!validInput(input)) return workspaceError(400, 'invalid_body');
    if (!ai) return workspaceError(503, 'provider_unavailable');
    const { messages, max_tokens, stream, image, reasoning } = input;
    const mapped: BindingMessage[] = messages.map(({ role, content }) => ({ role, content }));
    const last = mapped.at(-1)!;
    if (image) last.content = [
      { type: 'text', text: messages.at(-1)!.content },
      { type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.data}` } },
    ];
    const answer = await ai.run(GEMMA_MODEL, {
      messages: mapped,
      max_completion_tokens: max_tokens, stream, chat_template_kwargs: { enable_thinking: reasoning === true },
    });
    if (stream && !(answer instanceof ReadableStream)) return workspaceError(503, 'provider_unavailable');
    const headers = { 'Cache-Control': 'no-store, no-transform', 'X-Content-Type-Options': 'nosniff' };
    if (answer instanceof ReadableStream) {
      return new Response(answer, { headers: { ...headers, 'Content-Type': 'text/event-stream' } });
    }
    return Response.json(answer, { headers });
  } catch (error) {
    const info = error as { status?: unknown; message?: unknown };
    // The free allowance of the day is used up. Waiting a minute doesn't help, so the Pi has to tell this apart.
    if (typeof info?.message === 'string' && /\b(?:3036|4006)\b|daily free allocation/iu.test(info.message)) return workspaceError(402, 'provider_daily_allowance');
    if (info?.status === 429 || (typeof info?.message === 'string' && /quota|rate.limit|neurons|allocation/iu.test(info.message))) {
      return workspaceError(429, 'provider_rate_limited');
    }
    console.warn(JSON.stringify({ event: 'gemma_binding_request_failed' }));
    return workspaceError(503, 'provider_unavailable');
  }
}
