import { useCopy } from '../workspace-language';
import { ArrowDown, Copy, MoreHorizontal, RotateCcw } from 'lucide-react';
import { lazy, Suspense, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Message } from '../design';
import type { ConversationSearchHit } from '../workspace-contract';

const ReplyMarkdown = lazy(() => import('./ReplyMarkdown'));

type ConversationViewProps = {
  conversation: string | null;
  searchHit?: ConversationSearchHit;
  messages: Message[];
  composer: ReactNode;
  saved: boolean;
  actions?: ReactNode;
  workspaceStatus?: ReactNode;
  partialReply: string | null;
  onRegenerate?: () => void;
  onRetry?: () => void;
  onContinue?: () => void;
  responsePreview?: 'loading' | 'error';
  copied: boolean;
  copyMessage: (text: string) => void;
  onConversationOptions: () => void;
};

export function ConversationView({ conversation, searchHit, messages, composer, responsePreview, copied, copyMessage, onConversationOptions, saved, actions, workspaceStatus, partialReply, onRegenerate, onRetry, onContinue }: ConversationViewProps) {
  const t = useCopy();
  const scrollRef = useRef<HTMLDivElement>(null);
  const matchRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [showLatest, setShowLatest] = useState(false);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const content = contentRef.current;
    if (!scroll || !content) return;
    const follow = () => {
      if (followLatest.current) scroll.scrollTop = scroll.scrollHeight;
    };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(content);
    observer.observe(scroll);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const match = searchHit?.messageId ? matchRef.current : titleRef.current;
    if (!searchHit || !scroll || !match) return;
    followLatest.current = false;
    scroll.scrollTop += match.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 28;
    const focus = requestAnimationFrame(() => match.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(focus);
  }, [searchHit]);

  function updateScroll() {
    const scroll = scrollRef.current;
    if (!scroll) return;
    followLatest.current = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 48;
    setShowLatest(!followLatest.current);
  }

  function jumpToLatest() {
    followLatest.current = true;
    setShowLatest(false);
    const scroll = scrollRef.current;
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
  }

  return (
    <section className="conversation-view" aria-label={t('Conversation')}>
      <div className="conversation-scroll" ref={scrollRef} tabIndex={0} onScroll={updateScroll}>
        <div className="conversation-content" ref={contentRef}>
          {conversation && (
            <div className="conversation-title" ref={titleRef}
                tabIndex={searchHit && !searchHit.messageId ? -1 : undefined}>
              {!saved && <span className="preview-label">{t('Preview')}</span>}
              <h1>{conversation}</h1>
              {actions ?? <button className="icon-button subtle conversation-options" aria-label={t('Conversation options')} title={t('Conversation options')} onClick={onConversationOptions}><MoreHorizontal size={18} /></button>}
            </div>
          )}
          <div className="messages">
            {saved && messages.length === 0 && <p className="empty-conversation">{t('Save your first message to this conversation.')}</p>}
            {messages.map((message, index) => (
              <article className={`message message-${message.role}`} key={message.id ?? index}
                ref={searchHit?.messageId && searchHit.messageId === message.id ? matchRef : undefined}
                data-search-match={searchHit?.messageId && searchHit.messageId === message.id ? true : undefined}
                tabIndex={searchHit?.messageId && searchHit.messageId === message.id ? -1 : undefined}>
                {message.role === 'assistant' && <div className="assistant-avatar" aria-hidden="true"><img src="/habibi-intelligence-logo.png" alt="" /></div>}
                <div className="message-body">
                  <div className="message-label">
                    {message.role === 'user' ? t('You') : 'Habibi Intelligence'}
                    {message.timestamp && <span className="message-time">{message.timestamp}</span>}
                  </div>
                  {message.role === 'assistant' ? (
                    <Suspense fallback={<p>{message.text}</p>}>
                      <ReplyMarkdown text={message.code ? message.text + '\n\n~~~javascript\n' + message.code + '\n~~~' : message.text} />
                    </Suspense>
                  ) : <p>{message.text}</p>}
                  {message.finishReason === 'length' && <div className="reply-limit">
                    <span>{t('Gemma reached the reply limit.')}</span>
                    {onContinue && index === messages.length - 1 &&
                      <button type="button" className="workspace-action" onClick={onContinue}>{t('Continue reply')}</button>}
                  </div>}
                  {message.role === 'assistant' && (
                    <div className="message-tools">
                      <button onClick={() => copyMessage(message.code ?? message.text)}><Copy size={14} />{t(copied ? 'Copied' : 'Copy')}</button>
                      {onRegenerate && index === messages.length - 1 &&
                        <button type="button" onClick={onRegenerate}><RotateCcw size={14} />{t('Regenerate reply')}</button>}
                      {!saved && <span className="sample-caption">{t('Sample preview')}</span>}
                    </div>
                  )}
                </div>
              </article>
            ))}
            {partialReply !== null && (
              <article className="message message-assistant">
                <div className="assistant-avatar" aria-hidden="true"><img src="/habibi-intelligence-logo.png" alt="" /></div>
                <div className="message-body">
                  <div className="message-label">Habibi Intelligence</div>
                  {partialReply ? <Suspense fallback={<p>{partialReply}</p>}><ReplyMarkdown text={partialReply} streaming /></Suspense>
                    : <PreparingResponse />}
                </div>
              </article>
            )}
            {onRetry && <button type="button" className="workspace-action" onClick={onRetry}>{t('Try reply again')}</button>}
            {responsePreview === 'loading' && <PreparingResponse preview />}
            {responsePreview === 'error' && (
              <p className="response-status response-error" role="alert">
                {t('A response could not be generated. This is an example of an error.')}
              </p>
            )}
          </div>
        </div>
      </div>
      <div className="conversation-composer-wrap">
        {showLatest && <button type="button" className="jump-to-latest" onClick={jumpToLatest}><ArrowDown size={15} /> {t('Jump to latest')}</button>}
        {composer}
        <div className="disclaimer">{workspaceStatus ?? t('Sample preview. Messages stay here until you refresh.')}</div>
      </div>
    </section>
  );
}

function PreparingResponse({ preview = false }: { preview?: boolean }) {
  const t = useCopy();
  return (
    <div className="response-status" role="status">
      <span className="response-dots" aria-hidden="true"><i /><i /><i /></span>
      <span>{t('Preparing a response…')}{preview ? t(' (preview)') : ''}</span>
    </div>
  );
}
