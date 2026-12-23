export const GEMMA_MODEL = '@cf/google/gemma-4-26b-a4b-it';
export const GEMMA_RELAY_PATH = '/__habibi/ai/gemma';
export const GEMMA_CONTEXT_CHARS = 12_000;
export const GEMMA_REQUEST_CHARS = GEMMA_CONTEXT_CHARS + 256 + 1100;
export const GEMMA_MAX_OUTPUT = 2048;
export const COMPARE_MAX_OUTPUT = 4096;
export const KNOWLEDGE_IMAGE_BYTES = 2 * 1024 * 1024;
export const KNOWLEDGE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type KnowledgeImage = { mimeType: typeof KNOWLEDGE_IMAGE_TYPES[number]; data: string };
export const GEMMA_RELAY_URL = 'https://intelligence.habibiland.org' + GEMMA_RELAY_PATH;

/** Room for tool results on top of an ordinary chat request. */
export const GEMMA_EXTENDED_CHARS = 48_000;
export type GemmaToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
export type GemmaMessage = { role: 'system' | 'user' | 'assistant'; content: string; tool_calls?: GemmaToolCall[] }
  | { role: 'tool'; content: string; tool_call_id: string; name: string };
export type GemmaTool = { type: 'function'; function: { name: string; description: string; parameters: object } };

export function recentGemmaContext<T extends { role: string; text: string }>(messages: T[], budget = GEMMA_CONTEXT_CHARS) {
  let first = messages.length;
  while (first > 0 && messages[first - 1].text.length <= budget) {
    first -= 1;
    budget -= messages[first].text.length;
  }
  while (messages[first]?.role === 'assistant') first += 1;
  return messages.slice(first);
}

const encoder = new TextEncoder();

async function signingKey(secret: string) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function signedData(timestamp: string, body: string) {
  return encoder.encode(`habibi-gemma-relay-v1:${timestamp}:${body}`);
}

export async function signGemmaRequest(secret: string, timestamp: string, body: string) {
  const signed = await crypto.subtle.sign('HMAC', await signingKey(secret), signedData(timestamp, body));
  return Array.from(new Uint8Array(signed), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function verifyGemmaRequest(secret: string, timestamp: string, signature: string, body: string) {
  if (!/^\d{10,12}$/u.test(timestamp) || !/^[a-f0-9]{64}$/u.test(signature)) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 45) return false;
  const bytes = Uint8Array.from(signature.match(/../gu) ?? [], (pair) => Number.parseInt(pair, 16));
  return crypto.subtle.verify('HMAC', await signingKey(secret), bytes, signedData(timestamp, body));
}
