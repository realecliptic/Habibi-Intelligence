import { Copy, MoreHorizontal } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, type ReactNode } from 'react';
import type { Message } from '../design';

const ReplyMarkdown = lazy(() => import('./ReplyMarkdown'));

type ConversationViewProps = {
  conversation: string | null;
  messages: Message[];
  composer: ReactNode;
  saved: boolean;
  actions?: ReactNode;
  workspaceStatus?: ReactNode;
  partialReply: string | null;
  onStop: () => void;
  onRetry?: () => void;
  onContinue?: () => void;
  responsePreview?: 'loading' | 'error';
  copied: boolean;
  copyMessage: (text: string) => void;
  onConversationOptions: () => void;
};

export function ConversationView({ conversation, messages, composer, responsePreview, copied, copyMessage, onConversationOptions, saved, actions, workspaceStatus, partialReply, onStop, onRetry, onContinue }: ConversationViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scrollArea = scrollRef.current;
    if (scrollArea) scrollArea.scrollTop = scrollArea.scrollHeight;
  }, [messages, partialReply]);

  return (
    <section className="conversation-view" aria-label="Conversation">
      <div className="conversation-scroll" ref={scrollRef}>
        {conversation && (
          <div className="conversation-title">
            {!saved && <span className="preview-label">Preview</span>}
            <h1>{conversation}</h1>
            {actions ?? <button className="icon-button subtle conversation-options" aria-label="Conversation options" title="Conversation options" onClick={onConversationOptions}><MoreHorizontal size={18} /></button>}
          </div>
        )}
        <div className="messages">
          {saved && messages.length === 0 && <p className="empty-conversation">Save your first message to this conversation.</p>}
          {messages.map((message, index) => (
            <article className={`message message-${message.role}`} key={`${index}-${message.text}`}>
              {message.role === 'assistant' && <div className="assistant-avatar" aria-hidden="true"><img src="/habibi-intelligence-logo.png" alt="" /></div>}
              <div className="message-body">
                <div className="message-label">
                  {message.role === 'user' ? 'You' : 'Habibi Intelligence'}
                  {message.timestamp && <span className="message-time">{message.timestamp}</span>}
                </div>
                {message.role === 'assistant' ? (
                  <Suspense fallback={<p>{message.text}</p>}><ReplyMarkdown text={message.text} /></Suspense>
                ) : <p>{message.text}</p>}
                {message.code && <pre className="code-block"><span className="code-language">JavaScript</span><code>{message.code}</code></pre>}
                {message.finishReason === 'length' && <div className="reply-limit">
                  <span>Gemma reached the reply limit.</span>
                  {onContinue && index === messages.length - 1 &&
                    <button type="button" className="workspace-action" onClick={onContinue}>Continue reply</button>}
                </div>}
                {message.role === 'assistant' && (
                  <div className="message-tools">
                    <button onClick={() => copyMessage(message.code ?? message.text)}><Copy size={14} />{copied ? 'Copied' : 'Copy'}</button>
                    {!saved && <span className="sample-caption">Sample preview</span>}
                  </div>
                )}
              </div>
            </article>
          ))}
          {partialReply !== null && (
            <article className="message message-assistant" aria-busy="true">
              <div className="assistant-avatar" aria-hidden="true"><img src="/habibi-intelligence-logo.png" alt="" /></div>
              <div className="message-body">
                <div className="message-label">Habibi Intelligence</div>
                {partialReply ? <Suspense fallback={<p>{partialReply}</p>}><ReplyMarkdown text={partialReply} /></Suspense>
                  : <p role="status">Preparing a reply…</p>}
              </div>
            </article>
          )}
          {onRetry && <button type="button" className="workspace-action" onClick={onRetry}>Try reply again</button>}
          {responsePreview === 'loading' && (
            <p className="response-status" role="status">
              <span className="response-dots" aria-hidden="true"><i /><i /><i /></span>
              Preparing a response… (preview)
            </p>
          )}
          {responsePreview === 'error' && (
            <p className="response-status response-error" role="alert">
              A response could not be generated. This is an example of an error.
            </p>
          )}
        </div>
      </div>
      <div className="conversation-composer-wrap">
        {partialReply !== null && <button type="button" className="workspace-action stop-reply" onClick={onStop}>Stop reply</button>}
        {composer}
        <div className="disclaimer">{workspaceStatus ?? 'Sample preview. Messages stay here until you refresh.'}</div>
      </div>
    </section>
  );
}
