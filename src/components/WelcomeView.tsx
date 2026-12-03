import { ArrowRight, CircleHelp } from 'lucide-react';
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
        <div className="welcome-intro">
          <div className="eyebrow">Your conversation workspace</div>
          <h1>What would you like to work through?</h1>
          <p className="welcome-subtitle">A thoughtful home for the AI tools you use. Ask, explore, and make something of an idea.</p>
          <div className="preview-status"><span className="status-dot" /><span>Early preview</span><span className="status-divider" /><span>AI providers are not connected yet</span></div>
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
          <div className="starter-note"><CircleHelp size={14} /><span>Choose a starting point, then make it your own.</span></div>
        </div>
      </div>
      <div className="welcome-compose">
        {composer}
        <div className="disclaimer">Habibi Intelligence can make mistakes. Verify important information.</div>
      </div>
    </section>
  );
}
