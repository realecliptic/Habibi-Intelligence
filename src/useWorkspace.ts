import { useEffect, useRef, useState } from 'react';
import {
  API_PATH,
  type Preferences, type SaveProvider, type SavedConversation, type UsageRow, type WorkspaceAccount,
} from './workspace-contract';

import { GenerationError, streamReply } from './generation-stream';

const ACTIVE_KEY = 'hi-active-chat-v1';

export type WorkspaceMode = 'loading' | 'ready' | 'preview' | 'expired' | 'unavailable';

const messages: Record<string, string> = {
  discord_required: 'Sign in with Discord to save conversations.',
  sign_in_required: 'Your session has expired. Sign in again to continue.',
  storage_unavailable: 'Saved conversations are temporarily unavailable. Your unsent draft is still here.',
  conversation_not_found: 'That conversation is no longer available.',
  rate_limited: 'Too many requests. Try again in a minute.',
  conversation_limit: 'You have reached the conversation limit. Delete a conversation to make room.',
  message_limit: 'This conversation is full. Start a new conversation to continue.',
  provider_unavailable: 'Gemma couldn’t reply. Your message is saved. Try again in a moment.',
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
      headers: data ? { 'Content-Type': 'application/json' } : undefined,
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
    if (id) sessionStorage.setItem(ACTIVE_KEY, id);
    else sessionStorage.removeItem(ACTIVE_KEY);
  } catch {
    // History remains available through the sidebar.
  }
}

export function clearWorkspaceTab() {
  rememberConversation();
  try { sessionStorage.removeItem(DRAFT_STORAGE_KEY); } catch { /* optional browser storage */ }
}

export const DRAFT_STORAGE_KEY = 'hi-composer-draft-v1';

export function useWorkspace(report: (message: string) => void) {
  const [mode, setMode] = useState<WorkspaceMode>('loading');
  const [account, setAccount] = useState<WorkspaceAccount | null>(null);
  const [active, setActive] = useState<SavedConversation | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [replyDraft, setReplyDraft] = useState<string | null>(null);
  const generation = useRef<{ controller: AbortController; chatId: string; prompt: string } | null>(null);

  useEffect(() => () => generation.current?.controller.abort(), []);
  const lock = useRef(false);
  const version = useRef(0);
  const pendingSave = useRef<{ chatId: string; messageId: string; key: string } | null>(null);
  const pendingEmpty = useRef<{ id: string; provider: SaveProvider } | null>(null);
  const preferenceQueue = useRef(Promise.resolve());

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const latest = await workspaceRequest<WorkspaceAccount>('', 'GET', undefined, signal);
        let remembered: string | null = null;
        try { remembered = sessionStorage.getItem(ACTIVE_KEY); } catch { /* optional browser storage */ }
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
        setMode(code === 'discord_required' ? 'preview' : code === 'sign_in_required' ? 'expired' : 'unavailable');
      }
    }
    void load();
    return () => controller.abort();
  }, [reload]);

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
    pendingEmpty.current = null;
    setActive(null);
    rememberConversation();
  }

  function handleError(error: unknown) {
    if (error instanceof WorkspaceRequestError) {
      if (error.code === 'sign_in_required' || error.code === 'discord_required') {
        resetActive();
        setAccount(null);
        setMode(error.code === 'sign_in_required' ? 'expired' : 'preview');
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

  function create(provider: SaveProvider) {
    return run(async (current) => {
      if (pendingEmpty.current?.provider !== provider) pendingEmpty.current = { id: crypto.randomUUID(), provider };
      const chat = await workspaceRequest<SavedConversation>('/conversations', 'POST', {
        id: pendingEmpty.current.id, provider, title: 'Untitled conversation',
      });
      pendingEmpty.current = null;
      updateConversation(chat, current === version.current);
      return current === version.current;
    });
  }

  async function reply(chat: SavedConversation, prompt: string, tone: Preferences['responseMode'], current: number) {
    const controller = new AbortController();
    generation.current = { controller, chatId: chat.id, prompt };
    setReplyDraft('');
    try {
      const message = await streamReply(chat.id, prompt, tone, controller.signal,
        (delta) => setReplyDraft((text) => (text ?? '') + delta));
      const refreshed = { ...chat, updatedAt: message.timestamp, messages: [...chat.messages, message] };
      updateConversation(refreshed, current === version.current);
    } catch (error) {
      if (controller.signal.aborted) {
        report('Stopped. Your message is saved.');
        return;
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

  function stopReply() {
    const current = generation.current;
    if (!current) return;
    current.controller.abort();
    void workspaceRequest(`/conversations/${current.chatId}/stop`, 'POST', { promptId: current.prompt }).catch(() => undefined);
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
    if (mode !== 'ready') return;
    preferenceQueue.current = preferenceQueue.current.then(async () => {
      try {
        await workspaceRequest('/preferences', 'PATCH', changes);
      } catch (error) {
        handleError(error);
      }
    });
  }

  function deleteAccountData() {
    return run(async () => {
      await preferenceQueue.current;
      await workspaceRequest('/account', 'DELETE');
      clearWorkspaceTab();
      resetActive();
      setAccount((latest) => latest && ({ ...latest, preferences: {}, conversations: [] }));
    });
  }

  return {
    mode, account, active, busy, replyDraft, retryReply, stopReply, resetActive, open, create, save, rename, remove, savePreference, deleteAccountData,
    retry: () => { setMode('loading'); setReload((current) => current + 1); },
  };
}

export function fetchUsage(signal: AbortSignal) {
  return workspaceRequest<{ usage: UsageRow[] }>('/usage', 'GET', undefined, signal);
}
