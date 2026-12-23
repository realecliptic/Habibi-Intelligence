import type { ImageAttachment } from './attachment-contract';
import { FILE_JOB_LIMIT } from './generated-file-contract.ts';
import type { LocationHint, PlaceReply } from './location-contract.ts';
import { API_PATH, GENERATION_CONTENT_TYPE, GENERATION_LEASE_AGE, TEMPORARY_GENERATION_PATH, type GenerationEvent, type SavedMessage, type SaveProvider } from './workspace-contract.ts';

/** What a reply does on the way, and the position it may ask this device for. */
export interface ReplySteps {
  location?: LocationHint & { previous?: Pick<PlaceReply, 'search' | 'ids' | 'provider'> };
  onSearch?: (active: boolean) => void;
  onCalendar?: () => void;
  onPlaces?: () => void;
  onLocation?: (id: string) => void;
}

const STREAM_IDLE_MS = 22_000;
const RECOVERY_MS = 65_000;

export class GenerationError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export async function streamReply(
  id: string, promptId: string, tone: string, signal: AbortSignal, headers: Record<string, string>, onDelta: (text: string) => void,
  replacement?: { replyId: string; attemptId: string }, onRecover?: () => void, steps?: ReplySteps,
): Promise<SavedMessage> {
  const action = replacement ? 'regenerate' : 'generate';
  try {
    return await streamGeneration(`/conversations/${id}/${action}`, { promptId, tone, ...replacement }, signal, headers, onDelta, steps);
  } catch (error) {
    if (signal.aborted || !(error instanceof GenerationError) || !['generation_connection_lost', 'generation_in_progress', 'storage_unavailable'].includes(error.code)) throw error;
    onRecover?.();
    const message = await recoverGeneration(id, promptId, signal, headers,
      tone === 'compare' ? GENERATION_LEASE_AGE : RECOVERY_MS, replacement?.replyId);
    if (!message) throw error;
    return message;
  }
}

export async function recoverGeneration(id: string, promptId: string, signal: AbortSignal, headers: Record<string, string>,
  timeout: number, replaced?: string): Promise<SavedMessage | undefined> {
  const checkSignal = AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
  let idleChecks = 0;
  while (!checkSignal.aborted) {
    try {
      const response = await fetch(`${API_PATH}/conversations/${id}/generation/${promptId}`, {
        headers, cache: 'no-store', signal: AbortSignal.any([checkSignal, AbortSignal.timeout(5000)]),
      });
      if (response.status === 401) throw new GenerationError('sign_in_required');
      if (response.status === 403 || response.status === 404) break;
      if (response.ok) {
        const result = await response.json() as { state: 'complete' | 'running' | 'idle'; message?: SavedMessage; replaced?: string | null };
        if (result.state === 'complete' && result.message && (result.replaced ?? undefined) === replaced) return result.message;
        idleChecks = result.state === 'running' ? 0 : idleChecks + 1;
      }
    } catch (failure) {
      if (failure instanceof GenerationError) throw failure;
      // A failed check cannot tell us whether the reply was saved.
    }
    if (idleChecks >= 3 || checkSignal.aborted) break;
    await new Promise<void>((resolve) => {
      const finish = () => { clearTimeout(timer); checkSignal.removeEventListener('abort', finish); resolve(); };
      const timer = setTimeout(finish, 1500);
      checkSignal.addEventListener('abort', finish, { once: true });
      if (checkSignal.aborted) finish();
    });
  }
}

export function streamTemporaryReply(
  provider: SaveProvider, context: { messages: (Pick<SavedMessage, 'role' | 'text'> & { originalText?: string })[]; image?: ImageAttachment; hasAttachments: boolean }, tone: string,
  signal: AbortSignal, headers: Record<string, string>, onDelta: (text: string) => void, steps?: ReplySteps,
) {
  return streamGeneration(TEMPORARY_GENERATION_PATH, { provider, ...context, tone, attemptId: crypto.randomUUID() }, signal, headers, onDelta, steps);
}

export async function streamGeneration(path: string, body: object, signal: AbortSignal, headers: Record<string, string>,
  onDelta: (text: string) => void, steps?: ReplySteps,
) {
  const idle = new AbortController();
  let timeout: ReturnType<typeof setTimeout>;
  const keepAlive = () => { clearTimeout(timeout); timeout = setTimeout(() => idle.abort(), STREAM_IDLE_MS); };
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const decoder = new TextDecoder();
  let pending = '';
  const chunks = new Map<string, string[]>();
  let encodedSize = 0;
  let delta = '';
  let lastPaint = -Infinity;
  let paintTimer: ReturnType<typeof setTimeout> | undefined;
  const paint = () => {
    clearTimeout(paintTimer);
    paintTimer = undefined;
    if (!delta || signal.aborted) return;
    const batch = delta;
    delta = '';
    lastPaint = performance.now();
    onDelta(batch);
  };
  keepAlive();
  try {
    const response = await fetch(API_PATH + path, {
      method: 'POST', signal: AbortSignal.any([signal, idle.signal]), cache: 'no-store',
      headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, ...(steps?.location && { location: steps.location }) }),
    });
    if (!response.ok) throw new GenerationError((await response.json()).error);
    if (!response.body || response.headers.get('Content-Type')?.split(';')[0] !== GENERATION_CONTENT_TYPE) {
      throw new GenerationError('generation_connection_lost');
    }
    reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new GenerationError('generation_connection_lost');
      keepAlive();
      pending += decoder.decode(value, { stream: true });
      let end: number;
      while ((end = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, end).trim();
        pending = pending.slice(end + 1);
        if (!line) continue;
        const event = JSON.parse(line) as GenerationEvent;
        if (event.type === 'search') steps?.onSearch?.(event.active);
        if (event.type === 'delta') delta += event.text;
        // What was written before looking something up isn't part of the answer.
        if (event.type === 'calendar') { delta = ''; steps?.onCalendar?.(); }
        if (event.type === 'places') { delta = ''; steps?.onPlaces?.(); }
        if (event.type === 'location') steps?.onLocation?.(event.id);
        if (event.type === 'error') throw new GenerationError(event.code);
        if (event.type === 'file_chunk') {
          encodedSize += event.data.length;
          if (encodedSize > 4 * (Math.ceil(FILE_JOB_LIMIT / 3) + 5)) throw new GenerationError('file_too_large');
          if (!chunks.has(event.id)) chunks.set(event.id, []);
          chunks.get(event.id)!.push(event.data);
        }
        if (event.type === 'done') {
          paint();
          if (chunks.size) {
            for (const file of event.message.generatedFiles ?? []) {
              const data = chunks.get(file.id)?.join('');
              if (!data || data.length !== 4 * Math.ceil(file.size / 3)) throw new GenerationError('generation_connection_lost');
              file.data = data;
            }
          }
          return event.message;
        }
      }
      if (delta && paintTimer === undefined) {
        const wait = 40 - (performance.now() - lastPaint);
        if (wait <= 0) paint();
        else paintTimer = setTimeout(paint, wait);
      }
      if (pending.length > 64_000) throw new GenerationError('provider_unavailable');
    }
  } catch (error) {
    if (signal.aborted || error instanceof GenerationError) throw error;
    throw new GenerationError('generation_connection_lost');
  } finally {
    clearTimeout(timeout!);
    clearTimeout(paintTimer);
    await reader?.cancel().catch(() => undefined);
    reader?.releaseLock();
  }
}
