import { FLUX_PROMPT_LIMIT, imageIntent, validFluxPrompt } from '../flux-contract';
import { fileInstruction, fileRequest } from '../generated-file-contract';
import { LogOut, Share2 } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { accountHeaders, WorkspaceRequestError, workspaceRequest } from '../useWorkspace';
import { GenerationError, streamGeneration } from '../generation-stream';
import { type SharedConversationState, type SharedTarget } from '../workspace-contract';
import { ConversationView } from './ConversationView';
import type { ChatAttachment } from '../attachment-contract';
import { useAttachmentDraft } from './Attachments';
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
  const [imageMode, setImageMode] = useState<'auto' | 'image' | 'text'>('auto');
  const imageEnabled = chat?.imageGeneration === true;
  const requestedFile = fileRequest(input);
  const imageSelected = imageEnabled && (imageMode === 'image' || (imageMode === 'auto' && !requestedFile && imageIntent(input) === 'generate'));
  const [imagePending, setImagePending] = useState(false);
  const draftFiles = useAttachmentDraft(input, chat?.role === 'viewer' || denied ? 'locked' : path);
  const { files, remaining, clear } = draftFiles;
  const [working, setWorking] = useState(false);
  const [partial, setPartial] = useState<string | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const operation = useRef<AbortController | null>(null);
  const attempt = useRef<{ promptId: string; attemptId: string }>(null);
  const revision = useRef('');
  const retryDraft = useRef<{ id: string; text: string; attachments: ChatAttachment[]; imagePrompt: boolean } | undefined>(undefined);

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
        clear();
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

  async function generate(promptId: string, controller: AbortController, image = false) {
    if (image) {
      setImagePending(true);
      try { await workspaceRequest(path + '/generate-image', 'POST', { promptId, attemptId: crypto.randomUUID() }, controller.signal); }
      finally { setImagePending(false); }
      return;
    }
    setPartial('');
    const request = { promptId, attemptId: crypto.randomUUID() };
    attempt.current = request;
    try {
      await streamGeneration(path + '/generate', request, controller.signal, accountHeaders(), (delta) => {
        if (!controller.signal.aborted) setPartial((current) => (current ?? '') + delta);
      });
    } finally {
      attempt.current = null;
      setPartial(null);
    }
  }

  async function stop() {
    const controller = operation.current;
    const request = attempt.current;
    if (!controller || !request) return;
    try {
      await workspaceRequest(path + '/stop', 'POST', request, AbortSignal.timeout(5000));
      controller.abort();
    } catch (failure) { report(failure); }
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

  async function submit(event?: FormEvent<HTMLFormElement>, regenerate?: string) {
    event?.preventDefault();
    const text = (regenerate ?? input).trim();
    const attachments = regenerate === undefined ? files : [];
    if (!chat || working || offline || draftFiles.loading || chat.generating || chat.role === 'viewer' || (!text && !attachments.length) || text.length > remaining) return;
    const file = regenerate === undefined ? requestedFile : undefined;
    const image = regenerate !== undefined || imageSelected || (imageMode === 'auto' && !file && imageIntent(text) === 'generate');
    const issue = (!file && imageIntent(text) === 'edit') || (image && attachments.length) ? 'image_edit_unsupported'
      : !image && file && !file.prompt ? 'file_prompt_invalid'
      : image && !imageEnabled ? 'image_disabled' : image && !validFluxPrompt(text) ? 'image_prompt_invalid' : undefined;
    if (issue) {
      setError(new WorkspaceRequestError(issue).message);
      return;
    }
    let draft = retryDraft.current;
    if (!draft || draft.text !== text || draft.attachments !== attachments || draft.imagePrompt !== image) {
      draft = { id: crypto.randomUUID(), text, attachments, imagePrompt: image };
      retryDraft.current = draft;
    }
    await run(async (controller) => {
      const next = await workspaceRequest<SharedConversationState>(path + '/messages', 'POST', draft, controller.signal);
      if (controller.signal.aborted) return;
      retryDraft.current = undefined;
      revision.current = next.revision;
      setChat(next);
      if (regenerate === undefined) {
        setInput('');
        setImageMode('auto');
        clear();
      }
      if (image || next.keyAllowed) await generate(draft.id, controller, image);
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
    <Composer input={input} setInput={setInput} loading={locked} readOnly={locked} maxLength={imageSelected ? FLUX_PROMPT_LIMIT : Math.max(0, remaining)}
      imageTool={imageEnabled ? { active: imageSelected, toggle: (active) => setImageMode(active ? 'image' : 'text') } : undefined}
      onFileFormat={chat.fileGeneration && chat.keyAllowed ? (format) => {
        setImageMode('text');
        setInput(fileInstruction(format, input));
        textarea.current?.focus();
      } : undefined}
      actionLabel={t(imageSelected ? 'Create image' : !chat.keyAllowed ? 'Save message' : requestedFile ? 'Create file' : 'Send message')} inputRef={textarea}
      attachments={chat.uploadsSupported ? draftFiles : undefined} submit={(event) => { void submit(event); }}
      onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
        event.preventDefault();
        void submit();
      } }} onStop={partial !== null ? () => void stop() : undefined} />
  </div>;

  return <ConversationView conversation={chat.title} saved messages={chat.messages.map((message) => ({
    ...message, timestamp: new Date(message.timestamp).toLocaleString(),
  }))} busy={locked} composer={composer}
    partialReply={partial ?? (chat.generating ? '' : null)} copied={false}
    imagePending={imagePending || (chat.generating && Boolean(tail?.imagePrompt))}
    filePending={tail?.role === 'user' && !tail.imagePrompt && Boolean(fileRequest(tail.text))}
    imageScope={target}
    onImageRegenerate={!readOnly && imageEnabled ? (prompt) => { void submit(undefined, prompt); } : undefined}
    onImageRevise={!readOnly && imageEnabled ? (prompt) => { setInput(prompt); setImageMode('image'); textarea.current?.focus(); } : undefined}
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
    onRetry={!readOnly && !locked && tail?.role === 'user' && tail.id && (tail.imagePrompt ? imageEnabled : chat.keyAllowed)
      ? () => void run((controller) => generate(tail.id!, controller, tail.imagePrompt)) : undefined}
  />;
}
