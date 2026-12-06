import type { ImageAttachment } from './attachment-contract';
import { API_PATH, GENERATION_CONTENT_TYPE, TEMPORARY_GENERATION_PATH, type GenerationEvent, type SavedMessage, type SaveProvider } from './workspace-contract';

export class GenerationError extends Error {
  constructor(readonly code: string) { super(code); }
}

export async function streamReply(
  id: string, promptId: string, tone: string, signal: AbortSignal, headers: Record<string, string>, onDelta: (text: string) => void,
  replacement?: { replyId: string; attemptId: string },
): Promise<SavedMessage> {
  const action = replacement ? 'regenerate' : 'generate';
  return streamGeneration(`/conversations/${id}/${action}`, { promptId, tone, ...replacement }, signal, headers, onDelta);
}

export function streamTemporaryReply(
  provider: SaveProvider, context: { messages: Pick<SavedMessage, 'role' | 'text'>[]; image?: ImageAttachment; hasAttachments: boolean }, tone: string,
  signal: AbortSignal, headers: Record<string, string>, onDelta: (text: string) => void,
) {
  return streamGeneration(TEMPORARY_GENERATION_PATH, { provider, ...context, tone, attemptId: crypto.randomUUID() }, signal, headers, onDelta);
}

export async function streamGeneration(path: string, body: object, signal: AbortSignal, headers: Record<string, string>, onDelta: (text: string) => void) {
  const response = await fetch(API_PATH + path, {
    method: 'POST', signal, cache: 'no-store',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new GenerationError((await response.json()).error);
  if (!response.body || response.headers.get('Content-Type')?.split(';')[0] !== GENERATION_CONTENT_TYPE) {
    throw new GenerationError('provider_unavailable');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new GenerationError('provider_unavailable');
      pending += decoder.decode(value, { stream: true });
      let end: number;
      while ((end = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, end).trim();
        pending = pending.slice(end + 1);
        if (!line) continue;
        const event = JSON.parse(line) as GenerationEvent;
        if (event.type === 'delta') onDelta(event.text);
        if (event.type === 'error') throw new GenerationError(event.code);
        if (event.type === 'done') return event.message;
      }
      if (pending.length > 64_000) throw new GenerationError('provider_unavailable');
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
