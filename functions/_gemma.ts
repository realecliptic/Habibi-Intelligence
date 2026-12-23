import {
  GEMMA_EXTENDED_CHARS, GEMMA_REQUEST_CHARS, COMPARE_MAX_OUTPUT, GEMMA_MODEL, KNOWLEDGE_IMAGE_BYTES, KNOWLEDGE_IMAGE_TYPES,
  verifyGemmaRequest, type GemmaMessage, type GemmaTool, type KnowledgeImage,
} from '../src/gemma-relay-contract';
import { workspaceError } from './_workspace';

type VisionPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
type BindingMessage = Omit<GemmaMessage, 'content'> & { content: string | VisionPart[] };

export interface GemmaBinding {
  run(model: string, input: { messages: BindingMessage[]; max_completion_tokens: number; stream: boolean;
    chat_template_kwargs: { enable_thinking: boolean }; tools?: GemmaTool[]; tool_choice?: 'auto' | 'none' }): Promise<unknown>;
}

const MAX_IMAGE_BASE64 = 4 * Math.ceil(KNOWLEDGE_IMAGE_BYTES / 3);
const MAX_BYTES = 256 * 1024 + MAX_IMAGE_BASE64;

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

const TOOL_NAME = /^[a-z_]{1,64}$/u;
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function validTools(value: unknown): value is GemmaTool[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 16 && JSON.stringify(value).length <= 20_000 && value.every((tool) =>
    isRecord(tool) && tool.type === 'function' && isRecord(tool.function) && TOOL_NAME.test(String(tool.function.name)) &&
    typeof tool.function.description === 'string' && isRecord(tool.function.parameters));
}

function validMessage(message: unknown, first: boolean, tools: boolean): message is GemmaMessage {
  if (!isRecord(message) || typeof message.content !== 'string') return false;
  if (first) return message.role === 'system';
  if (message.role === 'tool') return tools && typeof message.tool_call_id === 'string' && message.tool_call_id.length <= 100 && typeof message.name === 'string';
  if (message.role !== 'user' && message.role !== 'assistant') return false;
  return message.tool_calls === undefined || (tools && message.role === 'assistant' && Array.isArray(message.tool_calls) && message.tool_calls.length <= 40 &&
    message.tool_calls.every((call) => isRecord(call) && typeof call.id === 'string' && isRecord(call.function) &&
      typeof call.function.name === 'string' && typeof call.function.arguments === 'string'));
}

type RelayInput = {
  messages: GemmaMessage[]; max_tokens: number; stream: boolean; image?: KnowledgeImage; reasoning?: boolean;
  /** Calendar tools: more messages and a longer request, either with native tools or with calls written as text. */
  extended?: boolean; tools?: GemmaTool[]; tool_choice?: 'auto' | 'none';
};

function validInput(data: unknown): data is RelayInput {
  if (!isRecord(data)) return false;
  const { messages, max_tokens, stream, image, reasoning, extended, tools, tool_choice } = data;
  if (extended !== undefined && extended !== true) return false;
  if (tools !== undefined && (!extended || !validTools(tools) || (tool_choice !== 'auto' && tool_choice !== 'none'))) return false;
  if (!Array.isArray(messages) || messages.length < 2 || messages.length > (extended ? 80 : 17) ||
      typeof max_tokens !== 'number' || !Number.isInteger(max_tokens) || max_tokens < 1 ||
      max_tokens > COMPARE_MAX_OUTPUT || typeof stream !== 'boolean' ||
      (reasoning !== undefined && typeof reasoning !== 'boolean') || (image !== undefined && !validImage(image))) return false;
  if (!messages.every((message, index) => validMessage(message, index === 0, tools !== undefined))) return false;
  const checked = messages as GemmaMessage[];
  let size = 0;
  for (const message of checked) size += message.content.length + ('tool_calls' in message ? JSON.stringify(message.tool_calls).length : 0);
  return ['user', 'tool'].includes(checked.at(-1)!.role) && size <= (extended ? GEMMA_EXTENDED_CHARS : GEMMA_REQUEST_CHARS);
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
    const { messages, max_tokens, stream, image, reasoning, tools, tool_choice } = input;
    const mapped: BindingMessage[] = messages.map((message) => message.role === 'tool'
      ? { role: 'tool', content: message.content, tool_call_id: message.tool_call_id, name: message.name }
      : { role: message.role, content: message.content, ...(message.tool_calls && { tool_calls: message.tool_calls }) });
    const last = [...mapped].reverse().find(({ role }) => role === 'user');
    if (image && last) last.content = [
      { type: 'text', text: last.content as string },
      { type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.data}` } },
    ];
    const answer = await ai.run(GEMMA_MODEL, {
      messages: mapped,
      max_completion_tokens: max_tokens, stream, chat_template_kwargs: { enable_thinking: reasoning === true },
      ...(tools && { tools, tool_choice }),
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
    // The model's service doesn't accept this request, for example its tools. The Pi can ask in another way.
    if (typeof info?.message === 'string' && /\b(?:3003|5004|5006|8001|8007)\b|invalid|schema/iu.test(info.message)) return workspaceError(422, 'invalid_body');
    console.warn(JSON.stringify({ event: 'gemma_binding_request_failed' }));
    return workspaceError(503, 'provider_unavailable');
  }
}
