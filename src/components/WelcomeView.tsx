import { ArrowRight } from 'lucide-react';
import type { RefObject, ReactNode } from 'react';
import { suggestions } from '../design';

type WelcomeViewProps = {
  composer: ReactNode;
  setInput: (value: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
};

export function WelcomeView({ composer, setInput, inputRef }: WelcomeViewProps) {
  return (
    <section className="welcome-view" aria-label="Welcome">
      <div className="welcome-content">
        <div className="welcome-hero">
          <div className="welcome-intro">
            <h1>What would you like<br className="welcome-break" /> to work through?</h1>
            <p className="welcome-subtitle">Ask a question or start with one of the prompts below.</p>
            <p className="preview-status"><span className="status-dot" />Preview · AI providers aren’t connected yet</p>
          </div>
          <div className="welcome-artwork" aria-hidden="true">
            <div className="welcome-orbit"><span /></div>
            <img src="/habibi-intelligence-mark.png" width="168" height="157" alt="" />
          </div>
        </div>

        <div className="starter-list">
          <h2>A few ways to begin</h2>
          <div className="suggestion-list">
            {suggestions.map((item) => {
              const Icon = item.icon;
              return (
                <button className="suggestion" key={item.title} onClick={() => { setInput(item.prompt); window.setTimeout(() => inputRef.current?.focus(), 0); }}>
                  <span className="suggestion-icon"><Icon size={17} strokeWidth={1.8} /></span>
                  <span className="suggestion-title">{item.title}</span>
                  <ArrowRight size={15} className="suggestion-arrow" />
                </button>
              );
            })}
          </div>
        </div>
        <div className="welcome-compose">
          {composer}
          <div className="disclaimer">Habibi Intelligence can make mistakes. Verify important information.</div>
        </div>
      </div>
    </section>
  );
}
