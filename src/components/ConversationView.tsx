import { attachmentTextCost } from '../attachment-contract';
import { ImageReply } from './ImageReply';
import { ReplyIssue, type ReplyProblem } from './ReplyIssue';
import type { ImageRun } from '../image-generation/progress';
import { FileReply } from './FileReply';
import { CalendarItems } from './CalendarCards';
import { PlaceReplies } from './PlaceCards';
import { MessageAttachment } from './Attachments';
import { plainReply } from '../sensitive-content';
import { useCopy } from '../workspace-language';
import { ArrowDown, Check, Copy, GitBranch, Info, Pencil, RotateCcw, Square, ThumbsDown, ThumbsUp, Trash2, Volume2 } from '../icons';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Message } from '../design';
import { MESSAGE_LIMIT, type ConversationSearchHit, type ReplyFeedback } from '../workspace-contract';
import { useReadAloud } from './useReadAloud';
import { useIsMobileUI } from '../mobile-ui-v3/context';
import { Avatar } from './Avatar';
import { BrandMark } from './BrandMark';
import { MessageMenu, type MessageAction } from './MessageMenu';

const loadReplyMarkdown = () => import('./ReplyMarkdown');
const ReplyMarkdown = lazy(loadReplyMarkdown);
const replyProgress = ['Preparing a response…', 'Looking at it…', 'Pondering…', 'Connecting the dots…', 'Mulling it over…', 'Putting it together…'];

type ConversationViewProps = {
  conversation: string | null;
  searchHit?: ConversationSearchHit;
  messages: Message[];
  composer: ReactNode;
  saved: boolean;
  actions?: ReactNode;
  workspaceStatus: ReactNode;
  partialReply: string | null;
  imageRun?: ImageRun;
  replyProblem?: ReplyProblem;
  recovering?: boolean;
  filePending?: boolean;
  searching?: boolean;
  checkingCalendar?: boolean;
  findingPlaces?: boolean;
  /** The device is finding out where it is for this reply. */
  locating?: boolean;
  /** Lets place cards draw a Google map. */
  mapKey?: string;
  imageScope?: { owner: string; id: string };
  onImageRegenerate?: (prompt: string) => void;
  onImageRevise?: (prompt: string) => void;
  onRegenerate?: () => void;
  /** `guess` draws a named thing without photos of it. */
  onRetry?: (guess?: boolean) => void;
  onContinue?: () => void;
  copied: boolean;
  copyMessage: (text: string) => void;
  temporary?: boolean;
  archived?: boolean;
  busy?: boolean;
  onEdit?: (id: string, text: string) => Promise<boolean>;
  canEditMessage?: (message: Message) => boolean;
  preserveFollowingMessages?: boolean;
  onDeleteMessage?: (id: string) => void;
  onBranch?: (id: string) => Promise<boolean>;
  onFeedback?: (id: string, feedback: ReplyFeedback | null) => Promise<boolean>;
  pendingNote?: ReactNode;
};

export function ConversationView({ conversation, searchHit, messages, composer, copied, copyMessage,
  saved, actions, workspaceStatus, partialReply, onRegenerate, onRetry, onContinue, temporary, archived, busy, onEdit,
  canEditMessage, preserveFollowingMessages, onDeleteMessage, onBranch, onFeedback, imageRun, replyProblem, imageScope, onImageRegenerate, onImageRevise, recovering, searching, checkingCalendar, findingPlaces, locating, mapKey, filePending, pendingNote,
}: ConversationViewProps) {
  const t = useCopy();
  const speech = useReadAloud();
  const mobile = useIsMobileUI();
  const viewRef = useRef<HTMLElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const matchRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const lastScroll = useRef({ top: 0, height: 0 });
  const [copiedIndex, setCopiedIndex] = useState<number>();
  const [showLatest, setShowLatest] = useState(false);
  const [editor, setEditor] = useState<{ id: string; text: string }>();
  const tail = messages.at(-1);
  // Remembers the canvas that was showing for a prompt, so the image that answers it can take over from there.
  const [lastRun, setLastRun] = useState<{ run: ImageRun; promptId?: string }>();
  if (imageRun && lastRun?.run !== imageRun) setLastRun({ run: imageRun, promptId: tail?.id });
  const revealRun = lastRun && !imageRun && tail?.generatedImage && messages.at(-2)?.id === lastRun.promptId ? lastRun.run : undefined;
  const problem = !imageRun && tail?.role === 'user' && partialReply === null && replyProblem?.promptId === tail.id ? replyProblem : undefined;

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const content = contentRef.current;
    if (!scroll || !content) return;
    const follow = () => {
      if (followLatest.current) scroll.scrollTop = scroll.scrollHeight;
    };
    follow();
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(follow);
    });
    observer.observe(content);
    observer.observe(scroll);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, []);

  useLayoutEffect(() => {
    const view = viewRef.current;
    const dock = dockRef.current;
    if (!mobile || !view || !dock) return;
    // Messages scroll behind the floating composer, so the list needs to clear its current height.
    const measure = () => view.style.setProperty('--dock-height', `${dock.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(dock);
    return () => observer.disconnect();
  }, [mobile]);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const match = searchHit?.messageId ? matchRef.current : titleRef.current;
    if (!searchHit || !scroll || !match) return;
    followLatest.current = false;
    scroll.scrollTop += match.getBoundingClientRect().top - scroll.getBoundingClientRect().top - (mobile ? 130 : 28);
    const focus = requestAnimationFrame(() => match.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(focus);
  }, [searchHit]);

  function updateScroll() {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const atEnd = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 48;
    // New text or a closing keyboard can move the end away before this event arrives.
    // Only a real move up the page stops following the reply.
    const last = lastScroll.current;
    const movedUp = last.top - scroll.scrollTop > Math.max(0, scroll.clientHeight - last.height) + 1;
    lastScroll.current = { top: scroll.scrollTop, height: scroll.clientHeight };
    followLatest.current = atEnd || (followLatest.current && !movedUp);
    setShowLatest(!followLatest.current);
  }

  function originalImagePrompt(message: Message, index: number) {
    const promptId = message.generatedImage?.promptId;
    const source = promptId ? messages.find((candidate) => candidate.id === promptId) : messages[index - 1];
    return source?.imagePrompt ? source.text : undefined;
  }

  function actionsFor(message: Message, index: number): MessageAction[] {
    const { id, role, text } = message;
    const editable = canEditMessage?.(message) ?? true;
    const actions: MessageAction[] = [];
    if (role === 'user' && text) actions.push({ label: t('Copy'), icon: Copy, run: () => copyMessage(text) });
    if (role === 'user' && id && onEdit && editable) actions.push({ label: t('Edit message'), icon: Pencil, disabled: busy, run: () => {
      // The editor is taller than the message. Without this, following the latest reply would scroll it under the header.
      followLatest.current = false;
      setEditor({ id, text });
    } });
    if (role === 'assistant' && onRegenerate && index === messages.length - 1) {
      actions.push({ label: t('Regenerate reply'), icon: RotateCcw, run: () => { speech.stop(); onRegenerate(); } });
    }
    if (id && onBranch) actions.push({ label: t('Branch from here'), icon: GitBranch, disabled: busy, run: () => void onBranch(id) });
    if (role === 'user' && id && onEdit && onDeleteMessage && editable) {
      actions.push({ label: t('Delete message'), icon: Trash2, disabled: busy, danger: true, run: () => onDeleteMessage(id) });
    }
    return actions;
  }

  function jumpToLatest() {
    followLatest.current = true;
    setShowLatest(false);
    const scroll = scrollRef.current;
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
  }

  return (
    <section className="conversation-view" aria-label={t('Conversation')} ref={viewRef}>
      <div className="conversation-scroll" ref={scrollRef} tabIndex={0} onScroll={updateScroll}>
        <div className="conversation-content" ref={contentRef}>
          {conversation && (
            <div className="conversation-title" ref={titleRef}
                tabIndex={searchHit && !searchHit.messageId ? -1 : undefined}>
              {temporary ? <span className="preview-label">{t('Not saved')}</span>
                : archived && <span className="preview-label">{t('Archived')}</span>}
              <h1>{conversation}</h1>
              {actions}
            </div>
          )}
          <div className="messages">
            {saved && messages.length === 0 && <p className="empty-conversation">{t('Save your first message to this conversation.')}</p>}
            {messages.map((message, index) => {
              const imagePrompt = message.generatedImage ? originalImagePrompt(message, index) : undefined;
              return (
              <article className={`message message-${message.role}`} key={message.id ?? index}
                ref={searchHit?.messageId && searchHit.messageId === message.id ? matchRef : undefined}
                data-search-match={searchHit?.messageId && searchHit.messageId === message.id ? true : undefined}
                tabIndex={searchHit?.messageId && searchHit.messageId === message.id ? -1 : undefined}>
                {message.role === 'assistant' && !mobile && <div className="assistant-avatar" aria-hidden="true"><img src="/habibi-intelligence-logo.png" alt="" /></div>}
                <div className="message-body">
                  <div className="message-label">
                    {message.author && mobile ? <Avatar name={message.author.name} picture={message.author.picture} className="shared-message-avatar" />
                      : message.author?.picture && <img className="shared-message-avatar" src={message.author.picture} alt="" referrerPolicy="no-referrer" />}
                    {message.author ? <>{message.author.name}<span className="shared-message-role">{t(message.author.role === 'owner' ? 'Owner' : 'Editor')}</span></>
                      : message.role === 'user' ? t('You') : 'Habibi Intelligence'}
                    {message.timestamp && <span className="message-time">{message.timestamp}</span>}
                  </div>
                  {message.generatedImage ? <ImageReply key={message.id} image={message.generatedImage} text={message.text} busy={busy}
                    run={index === messages.length - 1 ? revealRun : undefined} onRevealed={() => setLastRun(undefined)}
                    file={imageScope && message.id ? `/generated-image/${imageScope.owner}/${imageScope.id}/${message.id}` : undefined}
                    regenerate={onImageRegenerate && imagePrompt ? () => onImageRegenerate(imagePrompt) : undefined}
                    revise={onImageRevise && imagePrompt ? () => onImageRevise(imagePrompt) : undefined} /> : message.role === 'assistant' ? (
                    <div className="reply-content"><Suspense fallback={<p>{plainReply(message.text, true)}</p>}>
                      <ReplyMarkdown text={message.text} />
                    </Suspense></div>
                  ) : editor && editor.id === message.id && onEdit ? <form className="message-editor" onSubmit={async (event) => {
                    event.preventDefault();
                    if (await onEdit(editor.id, editor.text.trim())) setEditor(undefined);
                  }}>
                    <textarea autoFocus aria-label={t('Edit message')} value={editor.text} maxLength={Math.max(0, MESSAGE_LIMIT - attachmentTextCost(message.attachments ?? []))} required={!message.attachments?.length} disabled={busy}
                      onChange={(event) => setEditor({ id: editor.id, text: event.currentTarget.value })} />
                    {!preserveFollowingMessages && index < messages.length - 1 && <small>{t('Editing replaces the messages after this point.')}</small>}
                    <div className="message-tools">
                      <button type="submit" disabled={busy || (!editor.text.trim() && !message.attachments?.length) || editor.text.trim() === message.text}>
                        {t(preserveFollowingMessages ? 'Save changes' : 'Save and resend')}</button>
                      <button type="button" disabled={busy} onClick={() => setEditor(undefined)}>{t('Cancel')}</button>
                    </div>
                  </form> : message.text && <p>{message.text}</p>}
                  {message.generatedFiles?.map((file) => <FileReply key={file.id} file={file}
                    path={imageScope && message.id ? `/generated-file/${imageScope.owner}/${imageScope.id}/${message.id}/${file.id}` : undefined} />)}
                  {message.calendar && <CalendarItems items={message.calendar.items} message={message.id} conversation={temporary ? undefined : imageScope?.id} />}
                  {message.places && <PlaceReplies items={message.places} message={message.id} mapKey={mapKey} />}
                  {message.attachments?.map((file, index) => <MessageAttachment key={file.name + index} file={file} />)}
                  {message.finishReason === 'length' && <div className="reply-limit">
                    {mobile && <Info size={17} aria-hidden="true" />}<span>{t('The model reached the reply limit.')}</span>
                    {onContinue && index === messages.length - 1 &&
                      <button type="button" className="workspace-action" onClick={onContinue}>{t('Continue reply')}</button>}
                  </div>}
                  {message.role === 'assistant' && !message.generatedImage ? (
                    <div className="message-tools">
                      <button onClick={() => { setCopiedIndex(index); copyMessage(plainReply(message.text)); }} title={t(copied ? 'Copied' : 'Copy')}>{mobile && copied && copiedIndex === index ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}<span className="tool-label">{t(copied ? 'Copied' : 'Copy')}</span></button>
                      {speech.supported && <button type="button" className="read-aloud-button" aria-pressed={speech.reading === (message.id ?? index)}
                        title={t(speech.reading === (message.id ?? index) ? 'Stop reading' : 'Read aloud')}
                        onClick={(event) => {
                          const content = event.currentTarget.closest('.message-body')?.querySelector<HTMLElement>('.reply-content');
                          if (content) void speech.toggle(message.id ?? index, content);
                        }}>
                        {speech.reading === (message.id ?? index) ? <Square size={12} fill="currentColor" aria-hidden="true" />
                          : <Volume2 size={15} aria-hidden="true" />}
                        <span className="tool-label">{t(speech.reading === (message.id ?? index) ? 'Stop reading' : 'Read aloud')}</span>
                      </button>}
                      {!mobile && onRegenerate && index === messages.length - 1 &&
                        <button type="button" title={t('Regenerate reply')} onClick={() => { speech.stop(); onRegenerate(); }}><RotateCcw size={14} aria-hidden="true" /><span className="tool-label">{t('Regenerate reply')}</span></button>}
                      {!mobile && onBranch && message.id && <button type="button" disabled={busy} title={t('Branch from here')} onClick={() => void onBranch(message.id!)}><GitBranch size={14} aria-hidden="true" /><span className="tool-label">{t('Branch from here')}</span></button>}
                      {onFeedback && message.id && <div className="reply-feedback" role="group" aria-label={t('Response feedback')}>
                        <button type="button" disabled={busy} aria-label={t('Helpful reply')} title={t('Helpful reply')} aria-pressed={message.feedback === 'up'}
                          onClick={() => void onFeedback(message.id!, message.feedback === 'up' ? null : 'up')}><ThumbsUp size={15} weight={message.feedback === 'up' ? 'fill' : undefined} /></button>
                        <button type="button" disabled={busy} aria-label={t('Unhelpful reply')} title={t('Unhelpful reply')} aria-pressed={message.feedback === 'down'}
                          onClick={() => void onFeedback(message.id!, message.feedback === 'down' ? null : 'down')}><ThumbsDown size={15} weight={message.feedback === 'down' ? 'fill' : undefined} /></button>
                      </div>}
                      {mobile && <MessageMenu timestamp={message.timestamp} actions={actionsFor(message, index)} />}
                    </div>
                  ) : mobile ? null : message.role === 'user' && message.id && (!editor || editor.id !== message.id) && ((onEdit && (canEditMessage?.(message) ?? true)) || onBranch) ? <div className="message-tools user-message-tools">
                    {onEdit && (canEditMessage?.(message) ?? true) && <button type="button" disabled={busy} onClick={() => setEditor({ id: message.id!, text: message.text })}><Pencil size={14} />{t('Edit message')}</button>}
                    {onDeleteMessage && (canEditMessage?.(message) ?? true) && <button type="button" disabled={busy}
                      onClick={() => onDeleteMessage(message.id!)}><Trash2 size={14} />{t('Delete message')}</button>}
                    {onBranch && <button type="button" disabled={busy} onClick={() => void onBranch(message.id!)}><GitBranch size={14} />{t('Branch from here')}</button>}
                  </div> : null}
                </div>
                {mobile && message.role === 'user' && editor?.id !== message.id && <MessageMenu timestamp={message.timestamp} actions={actionsFor(message, index)} />}
              </article>
              );
            })}
            {(partialReply !== null || imageRun) && (
              <article className="message message-assistant">
                {/* The mark gives way to the text, so a finished reply does not shift up when it disappears. */}
                {mobile ? !partialReply && !imageRun && <BrandMark size={28} className="is-thinking" />
                  : <div className="assistant-avatar" aria-hidden="true"><img src="/habibi-intelligence-logo.png" alt="" /></div>}
                <div className={partialReply ? 'message-body is-streaming' : 'message-body'}>
                  <div className="message-label">Habibi Intelligence</div>
                  {imageRun ? <ImageReply key={imageRun.startedAt} run={imageRun} busy regenerate={onImageRegenerate && (() => undefined)} revise={onImageRevise && (() => undefined)} />
                    : partialReply ? <Suspense fallback={<p>{plainReply(partialReply, true)}</p>}><ReplyMarkdown text={partialReply} streaming /></Suspense>
                    : !recovering && <PreparingResponse searching={searching} calendar={checkingCalendar} places={findingPlaces} locating={locating} filePending={filePending} />}
                  {recovering && !imageRun && <p className="response-status" role="status">{t('Reconnecting to your reply…')}</p>}
                </div>
              </article>
            )}
            {pendingNote && partialReply === null && !imageRun && !onRetry && messages.at(-1)?.role === 'user'
              && <p className="conversation-note" role="note">{pendingNote}</p>}
            {problem ? <article className="message message-assistant">
              {!mobile && <div className="assistant-avatar" aria-hidden="true"><img src="/habibi-intelligence-logo.png" alt="" /></div>}
              <div className="message-body"><ReplyIssue problem={problem} image={tail?.imagePrompt} onRetry={onRetry} onRevise={tail?.imagePrompt && onImageRevise ? (change = '') => onImageRevise(tail.text + change) : undefined} /></div>
            </article>
              : onRetry && <button type="button" className="workspace-action" onClick={() => onRetry()}>
              {t(tail?.imagePrompt ? 'Retry image' : 'Try reply again')}
            </button>}
          </div>
        </div>
      </div>
      <div className="conversation-composer-wrap" ref={dockRef}>
        {showLatest && <button type="button" className={mobile ? 'jump-to-latest glass glass-interactive' : 'jump-to-latest'} aria-label={mobile ? t('Jump to latest') : undefined}
          onClick={jumpToLatest}><ArrowDown size={mobile ? 19 : 15} />{!mobile && <> {t('Jump to latest')}</>}</button>}
        {composer}
      {speech.preparing && <p className="speech-status" role="status">{t('Preparing audio…')}</p>}
      {speech.failed && <p className="speech-status" role="alert">{t(speech.failed === 'translation'
        ? 'Could not prepare this reply in your selected language. Try again later.'
        : speech.failed === 'voice' ? 'Your device doesn’t have a voice for this language.'
        : 'Could not read this reply aloud. Check your sound and try again.')}</p>}
        <div className="disclaimer">{workspaceStatus}</div>
      </div>
    </section>
  );
}

function PreparingResponse({ searching, calendar, places, locating, filePending }: { searching?: boolean; calendar?: boolean; places?: boolean; locating?: boolean; filePending?: boolean }) {
  const t = useCopy();
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (filePending) return;
    void loadReplyMarkdown().catch(() => undefined);
    if (searching) return;
    const timer = window.setInterval(() => setStep((current) => (current + 1) % replyProgress.length), 3200);
    return () => window.clearInterval(timer);
  }, [filePending, searching]);
  const status = filePending ? 'Creating your file…' : locating ? 'Using your location…' : searching ? 'Searching the web…' : places ? 'Finding places…' : calendar ? 'Checking your calendar…' : 'Preparing a response…';
  return (
    <div className="response-status" role="status">
      <span className="response-dots" aria-hidden="true"><i /><i /><i /></span>
      {filePending || locating || searching || places || calendar ? <span>{t(status)}</span> : <>
        <span className="response-status-accessible">{t(status)}</span>
        <span aria-hidden="true">{t(replyProgress[step])}</span>
      </>}
    </div>
  );
}
