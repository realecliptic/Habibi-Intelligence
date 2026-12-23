import { GOOGLE_SECURITY_REASON } from './risc-contract';
import { messageWithAttachments, type ChatAttachment } from './attachment-contract';
import { useEffect, useRef, useState } from 'react';
import {
  API_PATH, CHAT_CONTEXT_MESSAGES, GENERATION_LEASE_AGE, type ChatFolder, type ConversationOrganization, type ModelUsage, type ReplyFeedback,
  type Preferences, type SaveProvider, type SavedConversation, type UsageRow, type WorkspaceAccount, type WorkspaceProviderState,
} from './workspace-contract';

import { GenerationError, recoverGeneration, streamReply, streamTemporaryReply, type ReplySteps } from './generation-stream';
import { locationAnswer, locationHint, locationPreferences, rememberPlaces } from './location';
import { LOCATION_ANSWER_PATH } from './location-contract';
import { fileRequest } from './generated-file-contract';
import { endImageRun, findImageRun, startImageRun, type ImageRun } from './image-generation/progress';
import { chatError, knownChatError } from './chat-errors';
import { IMAGE_ERRORS } from './image-generation/error-codes';
import type { ReplyProblem } from './components/ReplyIssue';
import { recentGemmaContext } from './gemma-relay-contract';

let accountId: string | undefined;
let endingSessionHere = false;
export function accountHeaders(): Record<string, string> {
  return accountId ? { 'X-HI-CSRF': '1', 'X-HI-Account': accountId } : { 'X-HI-CSRF': '1' };
}

const ACTIVE_KEY = 'hi-active-chat-v1';

export type WorkspaceMode = 'loading' | 'guest' | 'ready' | 'expired' | 'unavailable';

const messages: Record<string, string> = {
  ...Object.fromEntries(Object.entries(IMAGE_ERRORS).map(([code, { message }]) => [code, message])),
  access_denied: 'This account does not have access.',
  account_capacity: 'Every workspace place is taken. Suspended accounts count too.',
  account_not_found: 'This account is unavailable.',
  invalid_email: 'Enter a valid email address.',
  invalid_import: 'The file contains an unsupported conversation.',
  body_too_large: 'That conversation is too large to import.',
  invalid_limit: 'Enter daily and monthly limits in increasing order.',
  admin_account_protected: 'Only the server operator can manage administrator access.',
  session_not_found: 'That session has already ended.',
  folder_name_taken: 'You already have a folder with that name.',
  folder_limit: 'You can create up to 30 folders.',
  summary_in_progress: 'A summary is already being generated.',
  summary_empty: 'Write a message before generating a summary.',
  share_confirmation_required: 'Confirm who can see the existing content before sharing.',
  share_account_unavailable: 'Choose a different, approved Google account.',
  invalid_memory_note: 'Enter a short memory note on one line.',
  memory_limit: 'Your memory is full. Delete a note before adding another.',
  memory_not_found: 'This memory note is no longer available.',
  folder_not_found: 'This folder is no longer available.',
  places_unavailable: 'Places can’t be loaded right now. Try again in a moment.',
};

// Every answer the calendar can give, in the few explanations a person needs.
const locked = 'This can only be changed in Google Calendar.', outdated = 'Something changed since this preview. Prepare it again and check the details.';
const refused = 'Google Calendar can’t save these details. Check them and try again.', blocked = 'This calendar can’t be changed here. Check it in Settings → Integrations.';
Object.assign(messages, {
  calendar_unavailable: 'Google Calendar can’t be reached. Try again in a moment.', calendar_busy: 'Google Calendar can’t be reached. Try again in a moment.',
  calendar_not_connected: 'Google no longer accepts this connection. Connect again to continue.', calendar_reconnect: 'Google no longer accepts this connection. Connect again to continue.',
  calendar_read_only: blocked, calendar_not_allowed: blocked, calendar_forbidden: blocked, calendar_event_missing: 'This event no longer exists.',
  calendar_event_locked: locked, calendar_series_complex: locked, calendar_series_move: locked, calendar_series_scope: locked, calendar_series_day: locked, calendar_guests_hidden: locked,
  calendar_event_changed: outdated, calendar_proposal_expired: outdated, calendar_proposal_changed: outdated, calendar_proposal_missing: outdated,
  calendar_partly_changed: 'The event was moved, but the other changes were not saved. Check it in Google Calendar.',
  calendar_not_changed: 'Google Calendar didn’t make this change. You can prepare it again.',
  calendar_rejected: refused, calendar_invalid_title: refused, calendar_invalid_text: refused, calendar_invalid_time: refused, calendar_invalid_zone: refused,
  calendar_invalid_repeat: refused, calendar_repeat_day: refused, calendar_invalid_guests: refused, calendar_invalid_reminders: refused, calendar_nothing_to_change: refused,
});

export class WorkspaceRequestError extends Error {
  /** Undefined when the message only concerns a form or a setting. */
  readonly reference: string | undefined;

  constructor(readonly code: string) {
    super(knownChatError(code)?.message ?? messages[code] ?? chatError(code).message);
    this.reference = knownChatError(code)?.reference ?? IMAGE_ERRORS[code]?.reference ?? (messages[code] ? undefined : chatError(code).reference);
  }
}

let endedByGoogle = false;
/** Where to sign in again. After a Google security event, the sign-in page explains what happened. */
export const signInPath = () => endedByGoogle ? '/login?notice=' + GOOGLE_SECURITY_REASON : '/login';

export async function workspaceRequest<T>(path = '', method = 'GET', data?: object, signal?: AbortSignal, headers?: Record<string, string>): Promise<T> {
  try {
    const response = await fetch(API_PATH + path, {
      method, signal, cache: 'no-store',
      headers: { ...accountHeaders(), ...headers, ...(data ? { 'Content-Type': 'application/json' } : {}) },
      body: data ? JSON.stringify(data) : undefined,
    });
    const result = await response.json();
    if (!response.ok) {
      if (result.reason === GOOGLE_SECURITY_REASON) endedByGoogle = true;
      throw new WorkspaceRequestError(result.error);
    }
    return result as T;
  } catch (error) {
    if (error instanceof WorkspaceRequestError || signal?.aborted) throw error;
    throw new WorkspaceRequestError('storage_unavailable');
  }
}

export async function workspaceImageRequest(path: string, data: object, signal: AbortSignal, saved?: { id: string; promptId: string }) {
  try {
    return await workspaceRequest<SavedConversation['messages'][number]>(path, 'POST', data, signal);
  } catch (error) {
    if (signal.aborted || !(error instanceof WorkspaceRequestError)) throw error;
    if (error.code === 'provider_rate_limited') throw new WorkspaceRequestError('image_rate_limited');
    if (saved && ['storage_unavailable', 'generation_in_progress', 'image_duplicate'].includes(error.code)) {
      const message = await recoverGeneration(saved.id, saved.promptId, signal, accountHeaders(), 65_000);
      if (message?.generatedImage) return message;
    }
    if (error.code === 'storage_unavailable') throw new WorkspaceRequestError('image_connection_lost');
    throw error;
  }
}

function rememberConversation(id?: string) {
  try {
    if (!accountId) return;
    if (id) sessionStorage.setItem(ACTIVE_KEY + ':' + accountId, id);
    else sessionStorage.removeItem(ACTIVE_KEY + ':' + accountId);
  } catch {
    // History remains available through the sidebar.
  }
}

export function clearWorkspaceTab() {
  rememberConversation();
  try { if (accountId) sessionStorage.removeItem(DRAFT_STORAGE_KEY + ':' + accountId); } catch { /* optional browser storage */ }
}

const DRAFT_STORAGE_KEY = 'hi-composer-draft-v1';

function setOfflineAccount(owner?: string) {
  try {
    const key = 'hi-offline-owner-v1';
    if (localStorage.getItem(key) !== owner) localStorage.removeItem('hi-offline-vault-v1');
    if (owner) localStorage.setItem(key, owner);
    else localStorage.removeItem(key);
  } catch { /* browser storage is optional */ }
}

export function getDraft(owner: string) {
  try { return sessionStorage.getItem(DRAFT_STORAGE_KEY + ':' + owner) ?? ''; }
  catch { return ''; }
}

export function setDraft(owner: string, value: string) {
  try {
    if (value) sessionStorage.setItem(DRAFT_STORAGE_KEY + ':' + owner, value);
    else sessionStorage.removeItem(DRAFT_STORAGE_KEY + ':' + owner);
  } catch { /* browser storage is optional */ }
}

export function notifySessionChange() {
  endingSessionHere = true;
  setOfflineAccount();
  if (!('BroadcastChannel' in window)) return;
  const channel = new BroadcastChannel('habibi-account-session');
  channel.postMessage('changed');
  channel.close();
}

function temporaryContext(messages: SavedConversation['messages']) {
  const context = recentGemmaContext(messages.slice(-CHAT_CONTEXT_MESSAGES).map((message) => ({
    ...message, originalText: message.text, text: messageWithAttachments(message.text, message.attachments),
  })));
  const files = context.flatMap((message) => message.attachments ?? []);
  return { messages: context.map(({ role, text, originalText }, index) =>
    ({ role, text, ...(index === context.length - 1 && originalText && originalText !== text && { originalText }) })), hasAttachments: files.length > 0,
    image: files.reverse().find((file) => file.kind === 'image') };

}

/** The last search of a temporary chat, which the server keeps nothing of. */
function lastPlaces(messages: SavedConversation['messages']) {
  const item = messages.flatMap(({ places }) => places ?? []).filter(({ directions }) => !directions).at(-1);
  return item && { search: item.search, ids: item.ids, provider: item.provider };
}

export function useWorkspace(report: (message: string, reference?: string) => void, guest: boolean) {
  const [mode, setMode] = useState<WorkspaceMode>('loading');
  const [account, setAccount] = useState<WorkspaceAccount | null>(null);
  const [active, setActive] = useState<SavedConversation | null>(null);
  const [temporary, setTemporary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [replyDraft, setReplyDraft] = useState<{ text: string; replace?: string; image?: ImageRun; file?: boolean; recovering?: boolean; searching?: boolean; calendar?: boolean; places?: boolean; locating?: boolean; restored?: boolean; stoppable?: boolean } | null>(null);
  const [replyProblem, setReplyProblem] = useState<ReplyProblem>();
  const generation = useRef<{ controller: AbortController; chatId: string; prompt: string; temporary: boolean; attemptId?: string; stopping?: Promise<unknown> } | null>(null);
  const restoredGeneration = useRef<{ controller: AbortController; chatId: string; promptId: string; attemptId?: string } | null>(null);

  useEffect(() => () => generation.current?.controller.abort(), []);
  const lock = useRef(false);
  const version = useRef(0);
  const pendingSave = useRef<{ chatId: string; messageId: string; key: string } | null>(null);
  const preferenceQueue = useRef(Promise.resolve());

  function updateProviders(state: WorkspaceProviderState) {
    setAccount((current) => current && ({
      ...current,
      ...(state.availableProviders && { availableProviders: state.availableProviders, pausedProviders: state.pausedProviders }),
      ...(state.imageGeneration !== undefined && { imageGeneration: state.imageGeneration }),
    }));
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        if (guest) {
          const response = await fetch('/guest/session', { signal, cache: 'no-store' });
          if (signal.aborted) return;
          if (!response.ok) throw new WorkspaceRequestError(response.status === 401 ? 'sign_in_required' : 'storage_unavailable');
          setOfflineAccount();
          setMode('guest');
          return;
        }
        const latest = await workspaceRequest<WorkspaceAccount>('', 'GET', undefined, signal);
        let remembered: string | null = null;
        if (signal.aborted) return;
        accountId = latest.profile.id;
        setOfflineAccount(accountId);
        try { remembered = sessionStorage.getItem(ACTIVE_KEY + ':' + latest.profile.id); } catch { /* optional browser storage */ }
        let restored = null;
        const resume = remembered ?? latest.activeGeneration;
        if (resume && latest.conversations.some(({ id }) => id === resume)) {
          try {
            restored = await workspaceRequest<SavedConversation>('/conversations/' + resume, 'GET', undefined, signal);
          } catch (error) {
            if (!(error instanceof WorkspaceRequestError) || error.code !== 'conversation_not_found') throw error;
          }
        }
        if (signal.aborted) return;
        setAccount(latest);
        setActive(restored);
        if (!restored) rememberConversation();
        setMode('ready');
      } catch (error) {
        if (signal.aborted) return;
        setAccount(null);
        const code = error instanceof WorkspaceRequestError ? error.code : '';
        if (code === 'sign_in_required') setOfflineAccount();
        setMode(code === 'sign_in_required' ? 'expired' : 'unavailable');
      }
    }
    void load();
    return () => controller.abort();
  }, [reload, guest]);

  const activeId = active?.id;
  const tail = active?.messages.at(-1);
  const replacing = account?.activeGeneration === activeId && tail?.role === 'assistant' ? tail.id : undefined;
  const lastPrompt = active?.messages.at(replacing ? -2 : -1);
  useEffect(() => {
    if (mode !== 'ready' || temporary || !activeId || lastPrompt?.role !== 'user' || !lastPrompt.id || busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    const prompt = lastPrompt.id;
    const resume = async () => {
      const status = await workspaceRequest<{ state: string; stoppable?: boolean; attemptId?: string }>('/conversations/' + activeId + '/generation/' + prompt, 'GET', undefined, signal);
      if (!signal.aborted && status.state !== 'running') endImageRun(prompt);
      if (signal.aborted || status.state === 'idle') return;
      if (status.stoppable) restoredGeneration.current = { controller, chatId: activeId, promptId: prompt, attemptId: status.attemptId };
      setReplyDraft({ text: '', recovering: true, restored: true, stoppable: status.stoppable, ...(lastPrompt.imagePrompt && { image: findImageRun(prompt, lastPrompt.timestamp) }) });
      const message = await recoverGeneration(activeId, prompt, signal, accountHeaders(), GENERATION_LEASE_AGE, replacing);
      if (message) endImageRun(prompt);
      if (message && !signal.aborted) {
        const chat = await workspaceRequest<SavedConversation>('/conversations/' + activeId, 'GET', undefined, signal);
        if (!signal.aborted) updateConversation(chat);
      }
    };
    const check = () => {
      if (!document.hidden && navigator.onLine) void resume().catch(() => undefined).finally(() => {
        if (!signal.aborted && !generation.current) setReplyDraft(null);
      });
    };
    check();
    window.addEventListener('online', check);
    return () => {
      controller.abort();
      if (restoredGeneration.current?.controller === controller) restoredGeneration.current = null;
      setReplyDraft((draft) => draft?.restored ? null : draft);
      window.removeEventListener('online', check);
    };
    // The effect is keyed to the visible chat and its tail. API requests always
    // use the current account header and are abandoned when the chat changes.
  }, [mode, activeId, lastPrompt, replacing, temporary, busy]);

  useEffect(() => {
    const channel = 'BroadcastChannel' in window ? new BroadcastChannel('habibi-account-session') : null;
    const leave = () => { if (!endingSessionHere) { setOfflineAccount(); window.location.replace(signInPath()); } };
    const recheck = () => {
      if (document.visibilityState !== 'visible') return;
      if (guest) {
        void fetch('/guest/session', { cache: 'no-store' }).then((response) => {
          if (response.status === 401) leave();
        }).catch(() => undefined);
      } else if (accountId) {
        void workspaceRequest<WorkspaceProviderState>('/auth/session').then(updateProviders).catch((error: unknown) => {
          if (error instanceof WorkspaceRequestError && error.code === 'sign_in_required') leave();
        });
      }
    };
    const restore = (event: PageTransitionEvent) => { if (event.persisted) window.location.reload(); };
    channel?.addEventListener('message', leave);
    const timer = window.setInterval(recheck, 60_000);
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('pageshow', restore);
    return () => {
      channel?.close();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('pageshow', restore);
    };
  }, [guest]);

  function updateConversation(chat: SavedConversation, changeActive = true, changed = true) {
    const { messages: _messages, ...summary } = chat;
    if (changed) setAccount((current) => current && ({
      ...current, conversations: [summary, ...current.conversations.filter((item) => item.id !== summary.id)],
    }));
    if (changeActive) {
      setActive(chat);
      rememberConversation(summary.id);
    }
  }

  function resetActive(inTemporary = false) {
    version.current += 1;
    pendingSave.current = null;
    setActive(null);
    setTemporary(inTemporary);
    rememberConversation();
  }

  function handleError(error: unknown) {
    if (error instanceof WorkspaceRequestError) {
      if (error.code === 'sign_in_required') {
        setOfflineAccount();
        resetActive();
        setAccount(null);
        setMode('expired');
      }
      report(error.message, error.reference);
    } else {
      report(chatError('').message, chatError('').reference);
    }
  }

  async function run(operation: (versionAtStart: number) => Promise<boolean | void>) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    try {
      return (await operation(version.current)) !== false;
    } catch (error) {
      handleError(error);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function open(id: string) {
    return run(async (current) => {
      const chat = await workspaceRequest<SavedConversation>('/conversations/' + id);
      if (current !== version.current) return false;
      setTemporary(false);
      updateConversation(chat);
    });
  }

  async function reply(chat: SavedConversation, prompt: string, tone: Preferences['responseMode'], current: number, replace?: string, guess?: boolean) {
    const controller = new AbortController();
    const replacement = replace ? { replyId: replace, attemptId: crypto.randomUUID() } : undefined;
    generation.current = { controller, chatId: chat.id, prompt, temporary, attemptId: replacement?.attemptId };
    const lastPrompt = chat.messages.find((message) => message.id === prompt);
    const wantsImage = lastPrompt?.imagePrompt === true;
    const imageAttempt = wantsImage ? crypto.randomUUID() : undefined;
    if (imageAttempt) generation.current.attemptId = imageAttempt;
    const imageRun = wantsImage ? startImageRun(prompt) : undefined;
    let imageArrived = false;
    setReplyProblem(undefined);
    setReplyDraft({ text: '', replace, ...(imageRun && { image: imageRun.run }), file: Boolean(lastPrompt && !wantsImage && fileRequest(lastPrompt.text)) });
    try {
      const onDelta = (delta: string) => setReplyDraft((draft) => draft && ({ ...draft, text: draft.text + delta }));
      // A setting changed a moment ago applies to this request.
      await preferenceQueue.current;
      const onSearch = (searching: boolean) => setReplyDraft((draft) => draft && { ...draft, searching });
      const steps: ReplySteps = {
        ...(account?.places && { location: { ...locationHint(), ...(temporary && { previous: lastPlaces(chat.messages) }) } }), onSearch,
        onCalendar: () => setReplyDraft((draft) => draft && { ...draft, text: '', calendar: true }),
        onPlaces: () => setReplyDraft((draft) => draft && { ...draft, text: '', places: true }),
        onLocation: (id) => {
          setReplyDraft((draft) => draft && { ...draft, locating: locationPreferences().enabled });
          void locationAnswer(id).then((answer) => workspaceRequest(LOCATION_ANSWER_PATH, 'POST', answer, controller.signal))
            .catch(() => undefined).finally(() => setReplyDraft((draft) => draft && { ...draft, locating: false }));
        },
      };
      const message = wantsImage ? await workspaceImageRequest(temporary ? '/temporary/image' : `/conversations/${chat.id}/generate-image`,
        { promptId: prompt, prompt: temporary ? lastPrompt.text : undefined, attemptId: imageAttempt, ...(guess && { guess }) }, controller.signal,
        temporary ? undefined : { id: chat.id, promptId: prompt })
        : temporary
        ? await streamTemporaryReply(chat.provider, temporaryContext(replace ? chat.messages.slice(0, -1) : chat.messages),
          tone, controller.signal, accountHeaders(), onDelta, steps)
        : await streamReply(chat.id, prompt, tone, controller.signal, accountHeaders(), onDelta, replacement,
          () => setReplyDraft((draft) => draft && { ...draft, recovering: true }), steps);
      if (message.places) rememberPlaces(message.id, message.places);
      imageArrived = wantsImage;
      const messages = replace ? chat.messages.map((item) => item.id === replace ? message : item) : [...chat.messages, message];
      const refreshed = { ...chat, updatedAt: message.timestamp, messages };
      if (temporary) {
        if (current === version.current) setActive(refreshed);
      } else updateConversation(refreshed, current === version.current);
    } catch (error) {
      if (controller.signal.aborted) {
        const stopping = generation.current?.stopping;
        await stopping;
        if (temporary) {
          if (wantsImage) setReplyProblem({ promptId: prompt, code: 'stopped', message: 'Image creation stopped.' });
          else if (current === version.current) report('Temporary reply stopped.');
        } else if (stopping && current === version.current) {
          const saved = await workspaceRequest<SavedConversation>('/conversations/' + chat.id);
          if (current !== version.current) return;
          updateConversation(saved);
          const position = saved.messages.findIndex(({ id }) => id === prompt);
          const final = position >= 0 ? saved.messages[position + 1] : undefined;
          if (wantsImage && final?.role !== 'assistant') setReplyProblem({ promptId: prompt, code: 'stopped', message: 'Image creation stopped.' });
          else report(final?.role === 'assistant' && final.id !== replace ? 'The reply finished and was saved.'
            : replace ? 'Stopped. The previous reply is still saved.' : 'Stopped. Your message is saved.');
        } else if (current === version.current) {
          report('Stopped. Your message is saved.');
        }
        return;
      }
      if (error instanceof GenerationError && error.code === 'provider_paused') {
        void workspaceRequest<WorkspaceProviderState>('/auth/session').then(updateProviders).catch(() => undefined);
      }
      const failure = new WorkspaceRequestError(error instanceof GenerationError || error instanceof WorkspaceRequestError ? error.code : 'provider_unavailable');
      // A failed regeneration keeps the previous reply, so there is no gap in the chat for the card to fill.
      if (!replace && failure.code !== 'sign_in_required') {
        setReplyProblem({ promptId: prompt, code: failure.code, message: failure.message });
        return;
      }
      throw failure;
    } finally {
      imageRun?.end(imageArrived);
      generation.current = null;
      setReplyDraft(null);
    }
  }

  function retryReply(tone: Preferences['responseMode'], guess?: boolean) {
    if (!active) return;
    const last = active.messages.at(-1);
    if (last?.role === 'user') void run((current) => reply(active, last.id, tone, current, undefined, guess));
  }

  function regenerateReply(tone: Preferences['responseMode']) {
    if (!active) return;
    const last = active.messages.at(-1);
    const prompt = active.messages.at(-2);
    if (last?.role === 'assistant' && prompt?.role === 'user') {
      void run((current) => reply(active, prompt.id, tone, current, last.id));
    }
  }

  function stopReply() {
    const current = generation.current;
    const restored = restoredGeneration.current;
    if (!current && restored) {
      restoredGeneration.current = null;
      restored.controller.abort();
      setReplyDraft(null);
      void run(async () => {
        await workspaceRequest('/conversations/' + restored.chatId + '/stop', 'POST', {
          promptId: restored.promptId, attemptId: restored.attemptId,
        });
        const saved = await workspaceRequest<SavedConversation>('/conversations/' + restored.chatId);
        updateConversation(saved);
        const last = saved.messages.at(-1);
        if (last?.id === restored.promptId && last.imagePrompt) {
          endImageRun(last.id);
          setReplyProblem({ promptId: last.id, code: 'stopped', message: 'Image creation stopped.' });
        }
      });
      return;
    }
    if (!current || current.stopping) return;
    if (current.temporary) {
      current.controller.abort();
      return;
    }
    current.stopping = workspaceRequest(`/conversations/${current.chatId}/stop`, 'POST', {
      promptId: current.prompt, attemptId: current.attemptId,
    }).catch(() => undefined);
    current.controller.abort();
  }

  function save(text: string, provider: SaveProvider, tone: Preferences['responseMode'], onSaved: () => void, attachments: ChatAttachment[] = [], imagePrompt = false) {
    return run(async (current) => {
      const title = (text || attachments[0]?.name || 'New conversation').replace(/\s+/gu, ' ').slice(0, 60);
      if (temporary) {
        if ((active?.messages.length ?? 0) >= 299) throw new WorkspaceRequestError('message_limit');
        const id = crypto.randomUUID();
        const timestamp = new Date().toISOString();
        const chat: SavedConversation = {
          id: active?.id ?? crypto.randomUUID(), title: active?.title ?? title, provider, updatedAt: timestamp,
          messages: [...(active?.messages ?? []), { id, role: 'user', text, timestamp, attachments, imagePrompt }],
        };
        setActive(chat);
        onSaved();
        if (imagePrompt || account?.availableProviders?.includes(provider)) await reply(chat, id, tone, current);
        return;
      }
      const existingId = active?.id;
      const key = JSON.stringify([existingId, provider, text, attachments, imagePrompt]);
      if (pendingSave.current?.key !== key) {
        pendingSave.current = { key, chatId: existingId ?? crypto.randomUUID(), messageId: crypto.randomUUID() };
      }
      const { chatId, messageId } = pendingSave.current;
      const message = { id: messageId, text, imagePrompt, ...(attachments.length && { attachments }) };
      const chat = existingId
        ? await workspaceRequest<SavedConversation>(`/conversations/${chatId}/messages`, 'POST', message)
        : await workspaceRequest<SavedConversation>('/conversations', 'POST', {
          id: chatId, provider, title, firstMessage: message,
        });
      pendingSave.current = null;
      updateConversation(chat, current === version.current);
      if (current !== version.current) return false;
      onSaved();
      if (imagePrompt || account?.availableProviders?.includes(provider)) await reply(chat, messageId, tone, current);
      else report('Message saved.');
      return true;
    });
  }

  function rename(id: string, title: string) {
    return run(async (current) => {
      const chat = await workspaceRequest<SavedConversation>('/conversations/' + id, 'PATCH', { title });
      updateConversation(chat, current === version.current && !temporary && active?.id === id);
      return current === version.current;
    });
  }

  function organize(id: string, changes: ConversationOrganization) {
    return run(async (current) => {
      const chat = await workspaceRequest<SavedConversation>(`/conversations/${id}/organize`, 'PATCH', changes);
      updateConversation(chat, current === version.current && !temporary && active?.id === id);
      return current === version.current;
    });
  }

  function editMessage(id: string, text: string, tone: Preferences['responseMode']) {
    if (!active) return Promise.resolve(false);
    return run(async (current) => {
      const original = active.messages.findIndex((item) => item.id === id && item.role === 'user');
      if (original === -1 || active.messages[original].text === text) return false;
      if (temporary) {
        const timestamp = new Date().toISOString();
        const chat = { ...active, updatedAt: timestamp,
          messages: [...active.messages.slice(0, original), { ...active.messages[original], text, timestamp }] };
        setActive(chat);
        if (chat.messages.at(-1)?.imagePrompt || account?.availableProviders?.includes(chat.provider)) await reply(chat, id, tone, current).catch(handleError);
        return;
      }
      const chat = await workspaceRequest<SavedConversation>(`/conversations/${active.id}/messages/${id}`, 'PATCH',
        { text, updatedAt: active.updatedAt, tailId: active.messages.at(-1)?.id });
      updateConversation(chat, current === version.current);
      if (current !== version.current) return false;
      if (chat.messages.at(-1)?.imagePrompt || account?.availableProviders?.includes(chat.provider)) await reply(chat, id, tone, current).catch(handleError);
    });
  }

  function branch(messageId: string) {
    if (!active || temporary) return Promise.resolve(false);
    return run(async (current) => {
      const chat = await workspaceRequest<SavedConversation>(`/conversations/${active.id}/branch`, 'POST', { messageId, id: crypto.randomUUID() });
      updateConversation(chat, current === version.current);
      return current === version.current;
    });
  }

  function rateReply(id: string, feedback: ReplyFeedback | null) {
    if (!active) return Promise.resolve(false);
    if (temporary) {
      setActive({ ...active, messages: active.messages.map((item) => item.id === id ? { ...item, feedback } : item) });
      return Promise.resolve(true);
    }
    return run(async (current) => {
      const chat = await workspaceRequest<SavedConversation>(`/conversations/${active.id}/messages/${id}/feedback`, 'PUT', { feedback });
      updateConversation(chat, current === version.current, false);
    });
  }

  function changeFolder(method: 'POST' | 'PATCH' | 'DELETE', id: string, folder?: ChatFolder) {
    return run(async () => {
      const path = method === 'POST' ? '/folders' : `/folders/${id}`;
      const { folders } = await workspaceRequest<{ folders: ChatFolder[] }>(path, method, folder);
      setAccount((latest) => latest && ({ ...latest, folders, conversations: method === 'DELETE'
        ? latest.conversations.map((chat) => chat.folderId === id ? { ...chat, folderId: null } : chat) : latest.conversations }));
      if (method === 'DELETE') setActive((chat) => chat?.folderId === id ? { ...chat, folderId: null } : chat);
    });
  }

  function remove(id: string) {
    return run(async (current) => {
      await workspaceRequest('/conversations/' + id, 'DELETE');
      setAccount((latest) => latest && ({ ...latest, conversations: latest.conversations.filter((item) => item.id !== id) }));
      if (current === version.current && !temporary && active?.id === id) resetActive();
    });
  }

  /** Resolves to whether the account has the change. */
  function savePreference(changes: Partial<Preferences>): Promise<boolean> {
    const owner = account?.profile.id;
    if (mode !== 'ready' || !owner) return Promise.resolve(false);
    const saved = preferenceQueue.current.then(async () => {
      if (accountId !== owner) return false;
      try {
        await workspaceRequest('/preferences', 'PATCH', changes);
        return true;
      } catch (error) {
        if (accountId === owner) handleError(error);
        return false;
      }
    });
    preferenceQueue.current = saved.then(() => undefined);
    return saved;
  }

  return {
    mode, account, active, temporary, busy, replyDraft, replyProblem, retryReply, regenerateReply, stopReply, resetActive, open, save, rename, remove,
    organize, editMessage, branch, rateReply, changeFolder, savePreference, updateProviders,
    markShared(id: string) {
      setActive((chat) => chat?.id === id ? { ...chat, shared: 1 } : chat);
      setAccount((latest) => latest && ({
        ...latest, conversations: latest.conversations.map((chat) => chat.id === id ? { ...chat, shared: 1 } : chat),
      }));
    },
    retry: () => { setMode('loading'); setReload((current) => current + 1); },
  };
}

export function fetchUsage(signal: AbortSignal) {
  return workspaceRequest<{ usage: UsageRow[]; models: ModelUsage[]; imageUsage?: { requests: number; limit: number } }>('/usage', 'GET', undefined, signal);
}
