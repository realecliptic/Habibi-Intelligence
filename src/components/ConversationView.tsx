import ReactMarkdown from 'react-markdown';
import { Copy, MoreHorizontal } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Message } from '../design';

type ConversationViewProps = {
  conversation: string | null;
  messages: Message[];
  composer: ReactNode;
  copied: boolean;
  copyMessage: (text: string) => void;
  onConversationOptions: () => void;
};

export function ConversationView({ conversation, messages, composer, copied, copyMessage, onConversationOptions }: ConversationViewProps) {
  return (
    <section className="conversation-view" aria-label="Conversation">
      <div className="conversation-scroll">
        {conversation && (
          <div className="conversation-title">
            <span className="preview-label">Preview</span>
            <h1>{conversation}</h1>
            <button className="icon-button subtle conversation-options" aria-label="Conversation options" title="Conversation options" onClick={onConversationOptions}><MoreHorizontal size={18} /></button>
          </div>
        )}
        <div className="messages">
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
                    <span className="sample-caption">Sample preview</span>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
      <div className="conversation-composer-wrap">
        {composer}
        <div className="disclaimer">Early preview. Messages are not sent to an AI provider.</div>
      </div>
    </section>
  );
}
