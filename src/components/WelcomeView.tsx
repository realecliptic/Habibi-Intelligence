import { useCopy } from '../workspace-language';
import { ArrowRight } from 'lucide-react';
import type { RefObject, ReactNode } from 'react';
import { suggestions } from '../design';

type WelcomeViewProps = {
  composer: ReactNode;
  workspaceStatus: ReactNode;
  setInput: (value: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
};

export function WelcomeView({ composer, setInput, inputRef, workspaceStatus }: WelcomeViewProps) {
  const t = useCopy();
  return (
    <section className="welcome-view" aria-label={t('Welcome')}>
      <div className="welcome-content">
        <div className="welcome-hero">
          <div className="welcome-intro">
            <h1>{t('What would you like')}<br className="welcome-break" /> {t('to work through?')}</h1>
            <p className="welcome-subtitle">{t('Ask a question or start with one of the prompts below.')}</p>
            <div className="preview-status" role="status">{workspaceStatus}</div>
          </div>
          <div className="welcome-artwork" aria-hidden="true">
            <div className="welcome-orbit"><span /></div>
            <img src="/habibi-intelligence-mark.svg" width="168" height="157" alt="" />
          </div>
        </div>

        <div className="starter-list">
          <h2>{t('A few ways to begin')}</h2>
          <div className="suggestion-list">
            {suggestions.map((item) => {
              const Icon = item.icon;
              return (
                <button className="suggestion" key={t(item.title)} onClick={() => { setInput(t(item.prompt)); window.setTimeout(() => inputRef.current?.focus(), 0); }}>
                  <span className="suggestion-icon"><Icon size={17} strokeWidth={1.8} /></span>
                  <span className="suggestion-title">{t(item.title)}</span>
                  <ArrowRight size={15} className="suggestion-arrow" />
                </button>
              );
            })}
          </div>
        </div>
        <div className="welcome-compose">
          {composer}
        </div>
      </div>
    </section>
  );
}
