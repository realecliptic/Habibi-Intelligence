import { GOOGLE_SECURITY_REASON } from './risc-contract';
import { messageWithAttachments, type ChatAttachment } from './attachment-contract';
import { useEffect, useRef, useState } from 'react';
import {
  API_PATH, CHAT_CONTEXT_MESSAGES, GENERATION_LEASE_AGE, type ChatFolder, type ConversationOrganization, type ModelUsage, type ReplyFeedback,
  type Preferences, type SaveProvider, type SavedConversation, type UsageRow, type WorkspaceAccount, type WorkspaceProviderState,
} from './workspace-contract';

import { GenerationError, recoverGeneration, streamReply, streamTemporaryReply } from './generation-stream';
import { fileRequest } from './generated-file-contract';
import { endImageRun, findImageRun, startImageRun, type ImageRun } from './image-generation/progress';
import type { ImageProblem } from './image-generation/ImageIssue';
import { recentGemmaContext } from './gemma-relay-contract';

let accountId: string | undefined;
let endingSessionHere = false;
export function accountHeaders(): Record<string, string> {
  return accountId ? { 'X-HI-CSRF': '1', 'X-HI-Account': accountId } : { 'X-HI-CSRF': '1' };
}

const ACTIVE_KEY = 'hi-active-chat-v1';

export type WorkspaceMode = 'loading' | 'guest' | 'ready' | 'expired' | 'unavailable';

const messages: Record<string, string> = {
  workers_ai_allowance: 'Today’s Workers AI allowance has been used. Try again after midnight UTC.',
  image_duplicate: 'This image request was already submitted. Refresh the chat to check its result.',
  image_prompt_invalid: 'Describe the image in 1 to 2,048 characters.',
  image_prompt_blocked: 'That prompt did not pass image safety checks. Try a different subject.',
  image_safety_blocked: 'The image did not pass its safety check. Try describing a different image.',
  image_model_refused: 'Cloudflare’s safety filter refused this image. Logos and brand names can cause this. Try describing it without them.',
  image_busy: 'Cloudflare’s image service is busy right now. Try again in a few minutes.',
  image_model_unavailable: 'The image model isn’t available to this workspace. An administrator needs to check it.',
  image_safety_unavailable: 'The image safety check could not finish. Try again in a moment.',
  image_timed_out: 'Image generation timed out. Try again in a moment.',
  image_rate_limited: 'Too many image requests in a short time. Wait a minute before retrying.',
  image_connection_lost: 'The connection to image generation was interrupted. Check the chat before retrying.',
  image_edit_unsupported: 'Create image makes new images from text. Editing images is unavailable in this workspace.',
  file_prompt_invalid: 'Describe the files you want to create. A request can create up to five files.',
  file_invalid: 'The model did not produce a complete file. Try a shorter or more specific request.',
  file_too_large: 'This file request exceeded the generation limit. Split it into smaller requests and try again.',
  file_storage_limit: 'This workspace or conversation has reached its file storage limit.',
  image_unavailable: 'Image generation is temporarily unavailable.',
  image_disabled: 'Image generation is turned off for this workspace.',
  image_limit: 'The daily image limit has been reached. Try again after midnight UTC.',
  image_provider_limit: 'Cloudflare’s image generation allowance or rate limit has been reached.',
  image_invalid: 'The provider did not return a usable image.',
  image_storage_limit: 'There is not enough image storage in this chat. Start a new chat or delete an old one.',
  access_denied: 'This account does not have access.',
  account_capacity: 'Every workspace place is taken. Suspended accounts count too.',
  account_not_found: 'This account is unavailable.',
  invalid_email: 'Enter a valid email address.',
  invalid_import: 'The file contains an unsupported conversation.',
  body_too_large: 'That conversation is too large to import.',
  invalid_limit: 'Enter daily and monthly limits in increasing order.',
  admin_account_protected: 'Only the server operator can manage administrator access.',
  session_not_found: 'That session has already ended.',
  sign_in_required: 'Your session has expired. Sign in again to continue.',
  storage_unavailable: 'Saved conversations are temporarily unavailable. Your unsent draft is still here.',
  conversation_not_found: 'That conversation is no longer available.',
  rate_limited: 'Too many requests. Try again in a minute.',
  conversation_limit: 'You have reached the conversation limit. Delete a conversation to make room.',
  message_limit: 'This conversation is full. Start a new conversation to continue.',
  provider_unavailable: 'The model couldn’t reply. Try again in a moment.',
  provider_paused: 'This provider is paused. Your messages are saved.',
  provider_rate_limited: 'The provider reached a usage or billing limit.',
  provider_quota_reached: 'Your AI usage limit has been reached. Your message is saved.',
  provider_key_rejected: 'The provider rejected your API key. Replace it in Settings → Integrations.',
  provider_daily_allowance: 'The workspace’s daily AI allowance has been reached. Try again after midnight UTC.',
  generation_in_progress: 'A reply is already being prepared for this conversation.',
  generation_connection_lost: 'The connection to the reply was interrupted. You can try again.',
  generation_timed_out: 'Generation timed out. Try a shorter prompt or try again.',
  prompt_not_current: 'The conversation has changed. Reopen it and try again.',
  conversation_changed: 'The conversation changed on another device. Reopen it before editing.',
  folder_name_taken: 'You already have a folder with that name.',
  folder_limit: 'You can create up to 30 folders.',
  summary_in_progress: 'A summary is already being generated.',
  summary_empty: 'Write a message before generating a summary.',
  share_view_only: 'You have Viewer access to this conversation.',
  share_confirmation_required: 'Confirm who can see the existing content before sharing.',
  share_account_unavailable: 'Choose a different, approved Google account.',
  share_key_consent: 'The owner has not enabled use of their personal API key for editors.',
  collaborator_limit: 'You reached the owner’s AI request limit for this conversation.',
  invalid_attachment: 'Choose supported images or documents within the attachment limits.',
  attachment_capacity: 'This workspace or chat is out of attachment storage. Delete an old chat or start a new one.',
  invalid_text: 'Enter a message within the character limit.',
  invalid_memory_note: 'Enter a short memory note on one line.',
  memory_limit: 'Your memory is full. Delete a note before adding another.',
  memory_not_found: 'This memory note is no longer available.',
  folder_not_found: 'This folder is no longer available.',
  message_not_found: 'This message is no longer available. Reopen the conversation.',
  provider_output_limit: 'The model reached its output limit. Try again or send a shorter prompt.',
  provider_invalid_request: 'The provider couldn’t process this request.',
};

export class WorkspaceRequestError extends Error {
  constructor(readonly code: string) {
    super(messages[code] ?? 'The workspace could not complete your request. Try again.');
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

export function useWorkspace(report: (message: string) => void, guest: boolean) {
  const [mode, setMode] = useState<WorkspaceMode>('loading');
  const [account, setAccount] = useState<WorkspaceAccount | null>(null);
  const [active, setActive] = useState<SavedConversation | null>(null);
  const [temporary, setTemporary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [replyDraft, setReplyDraft] = useState<{ text: string; replace?: string; image?: ImageRun; file?: boolean; recovering?: boolean; searching?: boolean; restored?: boolean; stoppable?: boolean } | null>(null);
  const [imageProblem, setImageProblem] = useState<ImageProblem>();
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
      report(error.message);
    } else {
      report('The workspace could not complete your request. Try again.');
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

  async function reply(chat: SavedConversation, prompt: string, tone: Preferences['responseMode'], current: number, replace?: string) {
    const controller = new AbortController();
    const replacement = replace ? { replyId: replace, attemptId: crypto.randomUUID() } : undefined;
    generation.current = { controller, chatId: chat.id, prompt, temporary, attemptId: replacement?.attemptId };
    const lastPrompt = chat.messages.find((message) => message.id === prompt);
    const wantsImage = lastPrompt?.imagePrompt === true;
    const imageAttempt = wantsImage ? crypto.randomUUID() : undefined;
    if (imageAttempt) generation.current.attemptId = imageAttempt;
    const imageRun = wantsImage ? startImageRun(prompt) : undefined;
    let imageArrived = false;
    setImageProblem(undefined);
    setReplyDraft({ text: '', replace, ...(imageRun && { image: imageRun.run }), file: Boolean(lastPrompt && !wantsImage && fileRequest(lastPrompt.text)) });
    try {
      const onDelta = (delta: string) => setReplyDraft((draft) => draft && ({ ...draft, text: draft.text + delta }));
      const onSearch = (searching: boolean) => setReplyDraft((draft) => draft && { ...draft, searching });
      const message = wantsImage ? await workspaceImageRequest(temporary ? '/temporary/image' : `/conversations/${chat.id}/generate-image`,
        { promptId: prompt, prompt: temporary ? lastPrompt.text : undefined, attemptId: imageAttempt }, controller.signal,
        temporary ? undefined : { id: chat.id, promptId: prompt })
        : temporary
        ? await streamTemporaryReply(chat.provider, temporaryContext(replace ? chat.messages.slice(0, -1) : chat.messages),
          tone, controller.signal, accountHeaders(), onDelta, onSearch)
        : await streamReply(chat.id, prompt, tone, controller.signal, accountHeaders(), onDelta, replacement,
          () => setReplyDraft((draft) => draft && { ...draft, recovering: true }), onSearch);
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
          if (wantsImage) setImageProblem({ promptId: prompt, code: 'stopped', message: 'Image creation stopped.' });
          else if (current === version.current) report('Temporary reply stopped.');
        } else if (stopping && current === version.current) {
          const saved = await workspaceRequest<SavedConversation>('/conversations/' + chat.id);
          if (current !== version.current) return;
          updateConversation(saved);
          const position = saved.messages.findIndex(({ id }) => id === prompt);
          const final = position >= 0 ? saved.messages[position + 1] : undefined;
          if (wantsImage && final?.role !== 'assistant') setImageProblem({ promptId: prompt, code: 'stopped', message: 'Image creation stopped.' });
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
      if (wantsImage && failure.code !== 'sign_in_required') {
        setImageProblem({ promptId: prompt, code: failure.code, message: failure.message });
        return;
      }
      throw failure;
    } finally {
      imageRun?.end(imageArrived);
      generation.current = null;
      setReplyDraft(null);
    }
  }

  function retryReply(tone: Preferences['responseMode']) {
    if (!active) return;
    const last = active.messages.at(-1);
    if (last?.role === 'user') void run((current) => reply(active, last.id, tone, current));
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
          setImageProblem({ promptId: last.id, code: 'stopped', message: 'Image creation stopped.' });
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

  function savePreference(changes: Partial<Preferences>) {
    const owner = account?.profile.id;
    if (mode !== 'ready' || !owner) return;
    preferenceQueue.current = preferenceQueue.current.then(async () => {
      if (accountId !== owner) return;
      try {
        await workspaceRequest('/preferences', 'PATCH', changes);
      } catch (error) {
        if (accountId === owner) handleError(error);
      }
    });
  }

  return {
    mode, account, active, temporary, busy, replyDraft, imageProblem, retryReply, regenerateReply, stopReply, resetActive, open, save, rename, remove,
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
