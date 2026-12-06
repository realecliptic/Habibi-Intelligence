import { LogOut, Paperclip, Share2, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { accountHeaders, WorkspaceRequestError, workspaceRequest } from '../useWorkspace';
import { GenerationError, streamGeneration } from '../generation-stream';
import { MESSAGE_LIMIT, type SharedAttachment, type SharedConversationState, type SharedTarget } from '../workspace-contract';
import { ConversationView } from './ConversationView';
import { Composer } from './Composer';
import { useCopy } from '../workspace-language';

export function SharedChat({ target, actions, onLeave }: { target: SharedTarget; actions?: ReactNode; onLeave: () => void }) {
  const t = useCopy();
  const path = `/sharing/${target.owner}/${target.id}`;
  const [chat, setChat] = useState<SharedConversationState>();
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [input, setInput] = useState('');
  const [files, setFiles] = useState<SharedAttachment[]>([]);
  const [working, setWorking] = useState(false);
  const [partial, setPartial] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const operation = useRef<AbortController | null>(null);
  const revision = useRef('');
  const retryDraft = useRef<{ id: string; text: string; attachments: SharedAttachment[] } | undefined>(undefined);
  const remaining = MESSAGE_LIMIT - files.reduce((sum, file) => sum + file.text.length + file.name.length + 32, 0);

  function report(failure: unknown) {
    const code = failure instanceof WorkspaceRequestError || failure instanceof GenerationError ? failure.code : '';
    if (code === 'conversation_not_found' || code === 'sign_in_required') {
      setDenied(true);
      setChat(undefined);
      setPartial(null);
      operation.current?.abort();
    } else if (code === 'share_view_only') {
      setPartial(null);
      setChat((current) => current && { ...current, role: 'viewer' });
    }
    setError(code ? new WorkspaceRequestError(code).message : 'The shared conversation could not be updated.');
  }

  async function load(signal: AbortSignal) {
    try {
      const requestedRevision = revision.current;
      const next = await workspaceRequest<SharedConversationState | { unchanged: true }>(path, 'GET', undefined,
        AbortSignal.any([signal, AbortSignal.timeout(9000)]),
        requestedRevision ? { 'X-HI-Revision': requestedRevision } : undefined);
      if (signal.aborted) return;
      setOffline(false);
      if ('unchanged' in next || revision.current !== requestedRevision) return;
      revision.current = next.revision;
      setChat(next);
      if (next.role === 'viewer') {
        operation.current?.abort();
        setPartial(null);
        setFiles([]);
        setInput('');
      }
      setDenied(false);
    } catch (failure) {
      if (signal.aborted) return;
      if (failure instanceof WorkspaceRequestError && ['conversation_not_found', 'sign_in_required'].includes(failure.code)) {
        revision.current = '';
        report(failure);
      } else setOffline(true);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    const poll = async () => {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      try { await load(controller.signal); } finally { pending = false; }
    };
    void poll();
    const timer = window.setInterval(poll, 2500);
    document.addEventListener('visibilitychange', poll);
    return () => {
      controller.abort();
      operation.current?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
    // The component is keyed by conversation and account.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  async function generate(promptId: string, controller: AbortController) {
    setPartial('');
    try {
      await streamGeneration(path + '/generate', { promptId }, controller.signal, accountHeaders(), (delta) => {
        if (!controller.signal.aborted) setPartial((current) => (current ?? '') + delta);
      });
    } finally {
      setPartial(null);
    }
  }

  async function run(action: (controller: AbortController) => Promise<void>) {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setWorking(true);
    setError('');
    try {
      await action(controller);
    } catch (failure) {
      if (!controller.signal.aborted) report(failure);
    } finally {
      if (!controller.signal.aborted) await load(controller.signal);
      operation.current = null;
      setWorking(false);
    }
  }

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const text = input.trim();
    if (!chat || working || chat.generating || chat.role === 'viewer' || (!text && !files.length) || text.length > remaining) return;
    let draft = retryDraft.current;
    if (!draft || draft.text !== text || draft.attachments !== files) {
      draft = { id: crypto.randomUUID(), text, attachments: files };
      retryDraft.current = draft;
    }
    await run(async (controller) => {
      const next = await workspaceRequest<SharedConversationState>(path + '/messages', 'POST', draft, controller.signal);
      if (controller.signal.aborted) return;
      retryDraft.current = undefined;
      revision.current = next.revision;
      setChat(next);
      setInput('');
      setFiles([]);
      if (next.keyAllowed) await generate(draft.id, controller);
    });
  }

  if (!chat) return <div className="shared-status" role="status">
    <p>{t(denied ? 'You no longer have access to this shared conversation.' : offline ? 'Connection interrupted. Retrying…' : 'Loading shared conversation…')}</p>
    {denied && <button className="workspace-action" type="button" onClick={onLeave}>{t('Back to workspace')}</button>}
  </div>;

  const readOnly = chat.role === 'viewer';
  const tail = chat.messages.at(-1);
  const locked = working || chat.generating || offline;
  const composer = readOnly ? null : <div className="shared-composer">
    <input type="file" hidden ref={picker} multiple accept=".txt,.md,.csv,.json" onChange={async (event) => {
      const selected = Array.from(event.target.files ?? []);
      event.target.value = '';
      if (!selected.length) return;
      if (selected.length + files.length > 2 || selected.some((file) => file.size > MESSAGE_LIMIT || !/\.(txt|md|csv|json)$/iu.test(file.name))) {
        setError('Choose up to two supported text files within the message limit.');
        return;
      }
      try {
        const attachments = [...files, ...await Promise.all(selected.map(async (file) => ({ name: file.name, text: await file.text() })))];
        if (input.trim().length + attachments.reduce((sum, file) => sum + file.text.length + file.name.length + 32, 0) > MESSAGE_LIMIT) {
          setError('Choose up to two supported text files within the message limit.');
        } else { setFiles(attachments); setError(''); }
      } catch { setError('The attachment could not be read.'); }
    }} />
    {files.length > 0 && <ul className="shared-file-list">{files.map((file, index) => <li key={file.name + index}>
      <Paperclip size={14} aria-hidden="true" />{file.name}
      <button type="button" className="icon-button" disabled={locked} aria-label={`${t('Remove attachment')} ${file.name}`}
        onClick={() => setFiles((current) => current.filter((_, position) => position !== index))}><X size={14} /></button>
    </li>)}</ul>}
    <Composer input={input} setInput={setInput} loading={locked} readOnly={locked} maxLength={Math.max(0, remaining)}
      actionLabel={t(chat.keyAllowed ? 'Send message' : 'Save message')} inputRef={textarea} hasAttachment={files.length > 0}
      onAttach={() => picker.current?.click()} submit={(event) => { void submit(event); }}
      onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
        event.preventDefault();
        void submit();
      } }} onStop={partial !== null ? () => operation.current?.abort() : undefined} />
  </div>;

  return <ConversationView conversation={chat.title} saved messages={chat.messages.map((message) => ({
    ...message, timestamp: new Date(message.timestamp).toLocaleString(),
  }))} busy={locked} composer={composer}
    partialReply={partial ?? (chat.generating ? '' : null)} copied={false}
    copyMessage={(text) => void navigator.clipboard.writeText(text).catch(() => setError('Could not copy the message.'))}
    actions={<><span className="shared-role"><Share2 size={13} />{t(chat.role === 'owner' ? 'Owner' : readOnly ? 'Viewer' : 'Editor')}</span>
      {actions}{chat.role !== 'owner' && <button className="workspace-action" type="button" disabled={working} onClick={() => {
        if (window.confirm(t('Leave this shared conversation?'))) void run(async (controller) => {
          await workspaceRequest(path + '/leave', 'DELETE', undefined, controller.signal); onLeave();
        });
      }}><LogOut size={14} />{t('Leave')}</button>}</>}
    workspaceStatus={<>{offline ? t('Connection interrupted. Retrying…')
      : readOnly ? t('Viewer access') : !chat.keyAllowed ? t('The owner has not enabled use of their personal API key for editors.')
      : t('AI requests use the conversation owner’s allowance.')}
      {error && <p role="alert">{t(error)}</p>}</>}
    canEditMessage={(message) => !readOnly && Boolean(message.mine || chat.role === 'owner')}
    preserveFollowingMessages
    onEdit={readOnly ? undefined : async (id, text) => {
      try {
        await workspaceRequest(path + '/messages/' + id, 'PATCH', { text });
        await load(new AbortController().signal);
        return true;
      } catch (failure) { report(failure); return false; }
    }}
    onDeleteMessage={readOnly ? undefined : (id) => {
      if (window.confirm(t('Delete this shared message?'))) void run(async (controller) => {
        await workspaceRequest(path + '/messages/' + id, 'DELETE', undefined, controller.signal);
      });
    }}
    onRetry={!readOnly && chat.keyAllowed && !locked && tail?.role === 'user' && tail.id
      ? () => void run((controller) => generate(tail.id!, controller)) : undefined}
  />;
}
