import ReactMarkdown from 'react-markdown';
import { Copy, MoreHorizontal } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import type { Message } from '../design';

type ConversationViewProps = {
  conversation: string | null;
  messages: Message[];
  composer: ReactNode;
  saved: boolean;
  actions?: ReactNode;
  workspaceStatus?: ReactNode;
  responsePreview?: 'loading' | 'error';
  copied: boolean;
  copyMessage: (text: string) => void;
  onConversationOptions: () => void;
};

export function ConversationView({ conversation, messages, composer, responsePreview, copied, copyMessage, onConversationOptions, saved, actions, workspaceStatus }: ConversationViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scrollArea = scrollRef.current;
    if (scrollArea) scrollArea.scrollTop = scrollArea.scrollHeight;
  }, [messages]);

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
                  <div className="markdown-content"><ReactMarkdown>{message.text}</ReactMarkdown></div>
                ) : <p>{message.text}</p>}
                {message.code && <pre className="code-block"><span className="code-language">JavaScript</span><code>{message.code}</code></pre>}
                {message.role === 'assistant' && (
                  <div className="message-tools">
                    <button onClick={() => copyMessage(message.code ?? message.text)}><Copy size={14} />{copied ? 'Copied' : 'Copy'}</button>
                    {!saved && <span className="sample-caption">Sample preview</span>}
                  </div>
                )}
              </div>
            </article>
          ))}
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
        {composer}
        <div className="disclaimer">{workspaceStatus ?? 'Sample preview. Messages stay here until you refresh.'}</div>
      </div>
    </section>
  );
}
