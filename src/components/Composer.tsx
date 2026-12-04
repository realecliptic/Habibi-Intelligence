import { ArrowUp, Plus } from 'lucide-react';
import { useLayoutEffect, type FormEvent, type KeyboardEvent, type RefObject } from 'react';

type ComposerProps = {
  input: string;
  loading: boolean;
  setInput: (value: string) => void;
  submit: (event?: FormEvent<HTMLFormElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
};

export function Composer({ input, loading, setInput, submit, onKeyDown, inputRef }: ComposerProps) {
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
        value={input}
        onChange={(event) => setInput(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Ask anything..."
        aria-label="Message Habibi Intelligence"
      />
      <div className="composer-bottom">
        <button type="button" className="attach-button" onClick={() => window.dispatchEvent(new CustomEvent('hi-notice', { detail: 'Attachments will be available in a later stage.' }))}>
          <Plus size={16} /><span>Attach</span>
        </button>
        <div className="composer-hint">Shift + Enter for a new line</div>
        <button className="send-button" type="submit" disabled={loading || !input.trim()} aria-label={loading ? "Response in progress" : "Send message"} title="Send message">
          <ArrowUp size={17} />
        </button>
      </div>
    </form>
  );
}
