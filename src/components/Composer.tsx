import { useCopy } from '../workspace-language';
import { ArrowUp, Plus, Square } from 'lucide-react';
import { useLayoutEffect, type FormEvent, type KeyboardEvent, type RefObject } from 'react';

type ComposerProps = {
  input: string;
  loading: boolean;
  onStop?: () => void;
  onAttach?: () => void;
  hasAttachment?: boolean;
  readOnly: boolean;
  maxLength: number;
  actionLabel: string;
  setInput: (value: string) => void;
  submit: (event?: FormEvent<HTMLFormElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
};

export function Composer({ input, loading, onStop, onAttach, hasAttachment, readOnly, setInput, submit, onKeyDown, inputRef, maxLength, actionLabel }: ComposerProps) {
  const t = useCopy();
  useLayoutEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 180)}px`;
  }, [input, inputRef]);

  return (
    <form className="composer" onSubmit={submit}>
      <textarea
        ref={inputRef}
        rows={1}
        readOnly={readOnly}
        maxLength={maxLength}
        value={input}
        onChange={(event) => setInput(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={t('Ask anything...')}
        aria-label={t('Message Habibi Intelligence')}
      />
      <div className="composer-bottom">
        <button type="button" className="attach-button" disabled={loading} onClick={onAttach ??
          (() => window.dispatchEvent(new CustomEvent('hi-notice', { detail: t('Attachments will be available in a later stage.') })))}>
          <Plus size={16} /><span>{t('Attach')}</span>
        </button>
        <div className="composer-hint">{t('Shift + Enter for a new line')}</div>
        <button
          className={`send-button${onStop ? ' is-stopping' : ''}`}
          type={onStop ? 'button' : 'submit'}
          onClick={onStop}
          disabled={!onStop && (loading || (!input.trim() && !hasAttachment))}
          aria-label={onStop ? t('Stop reply') : loading ? t('Please wait') : actionLabel}
          title={onStop ? t('Stop reply') : actionLabel}
        >
          {onStop ? <Square size={14} fill="currentColor" strokeWidth={0} /> : <ArrowUp size={17} />}
        </button>
      </div>
    </form>
  );
}
