import { useEffect, useRef, useState } from 'react';
import {
  API_PATH, type ModelUsage,
  type Preferences, type SaveProvider, type SavedConversation, type UsageRow, type WorkspaceAccount, type WorkspaceProviderState,
} from './workspace-contract';

import { GenerationError, streamReply } from './generation-stream';

let accountId: string | undefined;
let endingSessionHere = false;
export function accountHeaders(): Record<string, string> {
  return accountId ? { 'X-HI-CSRF': '1', 'X-HI-Account': accountId } : { 'X-HI-CSRF': '1' };
}

const ACTIVE_KEY = 'hi-active-chat-v1';

export type WorkspaceMode = 'loading' | 'guest' | 'ready' | 'expired' | 'unavailable';

const messages: Record<string, string> = {
  access_denied: 'This account does not have access.',
  account_capacity: 'The workspace already has five approved or suspended accounts.',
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
  provider_unavailable: 'Gemma couldn’t reply. Your message is saved. Try again in a moment.',
  provider_paused: 'This provider is paused. Your messages are saved.',
  provider_rate_limited: 'Gemma reached a usage limit. Your message is saved.',
  provider_quota_reached: 'Your AI usage limit has been reached. Your message is saved.',
  provider_daily_allowance: 'The workspace’s daily AI allowance has been reached. Try again after midnight UTC.',
  generation_in_progress: 'A reply is already being prepared for this conversation.',
  prompt_not_current: 'The conversation has changed. Reopen it and try again.',
  provider_output_limit: 'Gemma reached the reply limit before it could answer. Your message is saved. Try again or send a shorter prompt.',
  provider_invalid_request: 'Gemma couldn’t process this message. Try a shorter prompt.',
};

export class WorkspaceRequestError extends Error {
  constructor(readonly code: string) {
    super(messages[code] ?? 'The workspace could not complete your request. Try again.');
  }
}

export async function workspaceRequest<T>(path = '', method = 'GET', data?: object, signal?: AbortSignal): Promise<T> {
  try {
    const response = await fetch(API_PATH + path, {
      method, signal, cache: 'no-store',
      headers: { ...accountHeaders(), ...(data ? { 'Content-Type': 'application/json' } : {}) },
      body: data ? JSON.stringify(data) : undefined,
    });
    const result = await response.json();
    if (!response.ok) throw new WorkspaceRequestError(result.error);
    return result as T;
  } catch (error) {
    if (error instanceof WorkspaceRequestError || signal?.aborted) throw error;
    throw new WorkspaceRequestError('storage_unavailable');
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
  if (!('BroadcastChannel' in window)) return;
  const channel = new BroadcastChannel('habibi-account-session');
  channel.postMessage('changed');
  channel.close();
}

export function useWorkspace(report: (message: string) => void, guest: boolean) {
  const [mode, setMode] = useState<WorkspaceMode>('loading');
  const [account, setAccount] = useState<WorkspaceAccount | null>(null);
  const [active, setActive] = useState<SavedConversation | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [replyDraft, setReplyDraft] = useState<{ text: string; replace?: string } | null>(null);
  const generation = useRef<{ controller: AbortController; chatId: string; prompt: string; attemptId?: string; stopping?: Promise<unknown> } | null>(null);

  useEffect(() => () => generation.current?.controller.abort(), []);
  const lock = useRef(false);
  const version = useRef(0);
  const pendingSave = useRef<{ chatId: string; messageId: string; key: string } | null>(null);
  const preferenceQueue = useRef(Promise.resolve());

  function updateProviders({ availableProviders, pausedProviders }: WorkspaceProviderState) {
    if (availableProviders) setAccount((current) => current && ({ ...current, availableProviders, pausedProviders }));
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
          setMode('guest');
          return;
        }
        const latest = await workspaceRequest<WorkspaceAccount>('', 'GET', undefined, signal);
        let remembered: string | null = null;
        if (signal.aborted) return;
        accountId = latest.profile.id;
        try { remembered = sessionStorage.getItem(ACTIVE_KEY + ':' + latest.profile.id); } catch { /* optional browser storage */ }
        let restored = null;
        if (remembered && latest.conversations.some(({ id }) => id === remembered)) {
          try {
            restored = await workspaceRequest<SavedConversation>('/conversations/' + remembered, 'GET', undefined, signal);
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
        setMode(code === 'sign_in_required' ? 'expired' : 'unavailable');
      }
    }
    void load();
    return () => controller.abort();
  }, [reload, guest]);

  useEffect(() => {
    const channel = 'BroadcastChannel' in window ? new BroadcastChannel('habibi-account-session') : null;
    const leave = () => { if (!endingSessionHere) window.location.replace('/login'); };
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
    const { id, title, provider, updatedAt } = chat;
    if (changed) setAccount((current) => current && ({
      ...current, conversations: [{ id, title, provider, updatedAt }, ...current.conversations.filter((item) => item.id !== id)],
    }));
    if (changeActive) {
      setActive(chat);
      rememberConversation(id);
    }
  }

  function resetActive() {
    version.current += 1;
    pendingSave.current = null;
    setActive(null);
    rememberConversation();
  }

  function handleError(error: unknown) {
    if (error instanceof WorkspaceRequestError) {
      if (error.code === 'sign_in_required') {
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
      updateConversation(chat, true, false);
    });
  }

  async function reply(chat: SavedConversation, prompt: string, tone: Preferences['responseMode'], current: number, replace?: string) {
    const controller = new AbortController();
    const replacement = replace ? { replyId: replace, attemptId: crypto.randomUUID() } : undefined;
    generation.current = { controller, chatId: chat.id, prompt, attemptId: replacement?.attemptId };
    setReplyDraft({ text: '', replace });
    try {
      const message = await streamReply(chat.id, prompt, tone, controller.signal, accountHeaders(),
        (delta) => setReplyDraft((draft) => draft && ({ ...draft, text: draft.text + delta })), replacement);
      const messages = replace ? chat.messages.map((item) => item.id === replace ? message : item) : [...chat.messages, message];
      const refreshed = { ...chat, updatedAt: message.timestamp, messages };
      updateConversation(refreshed, current === version.current);
    } catch (error) {
      if (controller.signal.aborted) {
        await generation.current?.stopping;
        if (replace && current === version.current) {
          const saved = await workspaceRequest<SavedConversation>('/conversations/' + chat.id);
          updateConversation(saved, current === version.current);
          report(saved.messages.some(({ id }) => id === replace)
            ? 'Stopped. The previous reply is still saved.' : 'The conversation has been updated.');
        } else {
          report('Stopped. Your message is saved.');
        }
        return;
      }
      if (error instanceof GenerationError && error.code === 'provider_paused') {
        void workspaceRequest<WorkspaceProviderState>('/auth/session').then(updateProviders).catch(() => undefined);
      }
      throw new WorkspaceRequestError(error instanceof GenerationError ? error.code : 'provider_unavailable');
    } finally {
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
    if (!current || current.stopping) return;
    current.stopping = workspaceRequest(`/conversations/${current.chatId}/stop`, 'POST', {
      promptId: current.prompt, attemptId: current.attemptId,
    }).catch(() => undefined);
    current.controller.abort();
  }

  function save(text: string, provider: SaveProvider, tone: Preferences['responseMode'], onSaved: () => void) {
    return run(async (current) => {
      const existingId = active?.id;
      const key = JSON.stringify([existingId, provider, text]);
      if (pendingSave.current?.key !== key) {
        pendingSave.current = { key, chatId: existingId ?? crypto.randomUUID(), messageId: crypto.randomUUID() };
      }
      const { chatId, messageId } = pendingSave.current;
      const message = { id: messageId, text };
      const chat = existingId
        ? await workspaceRequest<SavedConversation>(`/conversations/${chatId}/messages`, 'POST', message)
        : await workspaceRequest<SavedConversation>('/conversations', 'POST', {
          id: chatId, provider, title: text.replace(/\s+/gu, ' ').slice(0, 60), firstMessage: message,
        });
      pendingSave.current = null;
      updateConversation(chat, current === version.current);
      if (current !== version.current) return false;
      onSaved();
      if (account?.availableProviders?.includes(provider)) await reply(chat, messageId, tone, current);
      else report('Message saved.');
      return true;
    });
  }

  function rename(title: string) {
    if (!active) return Promise.resolve(false);
    const id = active.id;
    return run(async (current) => {
      const chat = await workspaceRequest<SavedConversation>('/conversations/' + id, 'PATCH', { title });
      updateConversation(chat, current === version.current);
      return current === version.current;
    });
  }

  function remove() {
    if (!active) return Promise.resolve(false);
    const id = active.id;
    return run(async (current) => {
      await workspaceRequest('/conversations/' + id, 'DELETE');
      setAccount((latest) => latest && ({ ...latest, conversations: latest.conversations.filter((item) => item.id !== id) }));
      if (current === version.current) resetActive();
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
    mode, account, active, busy, replyDraft, retryReply, regenerateReply, stopReply, resetActive, open, save, rename, remove, savePreference, updateProviders,
    retry: () => { setMode('loading'); setReload((current) => current + 1); },
  };
}

export function fetchUsage(signal: AbortSignal) {
  return workspaceRequest<{ usage: UsageRow[]; models: ModelUsage[] }>('/usage', 'GET', undefined, signal);
}
