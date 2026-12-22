import { useCopy } from '../workspace-language';
import { ArrowUp, Mic, Sparkles, Square, X } from '../icons';
import { motionReduced, useIsMobileUI } from '../mobile-ui-v3/context';
import { useEffect, useLayoutEffect, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import { AttachmentDraftPreview, AttachmentMenu, type AttachmentDraft } from './Attachments';
import { useDictation } from './useDictation';
import type { FileFormat } from '../generated-file-contract';

type ComposerProps = {
  input: string;
  loading: boolean;
  onStop?: () => void;
  attachments?: AttachmentDraft;
  imageTool?: { active: boolean; toggle: (active: boolean) => void };
  onWebSearch?: () => void;
  onFileFormat?: (format: FileFormat) => void;
  readOnly: boolean;
  maxLength: number;
  actionLabel: string;
  setInput: (value: string) => void;
  submit: (event?: FormEvent<HTMLFormElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
};

let ruler: CanvasRenderingContext2D | null | undefined;

/**
 * Whether the draft has outgrown the single row between the plus button and the microphone. The answer depends only on
 * the text and the size of the capsule, never on the current layout, so the composer cannot flicker between its two shapes.
 */
function needsFullWidth(element: HTMLTextAreaElement, text: string) {
  if (!text) return false;
  if (text.includes('\n')) return true;
  const row = element.closest<HTMLElement>('.composer-row');
  if (!row) return false;
  ruler ??= document.createElement('canvas').getContext('2d');
  if (!ruler) return false;
  const { fontWeight, fontSize, fontFamily, letterSpacing } = getComputedStyle(element);
  ruler.font = `${fontWeight} ${fontSize} ${fontFamily}`;
  // Three round buttons and the field's own padding share the row with the text.
  return ruler.measureText(text).width + (parseFloat(letterSpacing) || 0) * text.length > row.clientWidth - 3 * 44 - 18;
}

/** Fits the field to its text, letting the height glide when motion is allowed. */
function resizeField(element: HTMLTextAreaElement) {
  const before = element.offsetHeight;
  element.style.transition = 'none';
  element.style.height = 'auto';
  const wanted = Math.min(element.scrollHeight, 180);
  if (before && before !== wanted && !motionReduced()) {
    element.style.height = `${before}px`;
    void element.offsetHeight;
  }
  element.style.transition = '';
  element.style.height = `${wanted}px`;
}

export function Composer({ input, loading, onStop, attachments, imageTool, onWebSearch, onFileFormat, readOnly, setInput, submit, onKeyDown, inputRef, maxLength, actionLabel }: ComposerProps) {
  const t = useCopy();
  const mobile = useIsMobileUI();
  const dictation = useDictation(input, setInput, maxLength, loading || readOnly);
  const recording = dictation.state !== 'idle';
  const uploadPending = attachments?.loading === true;
  const cannotSend = recording || uploadPending || input.trim().length > maxLength;
  const microphoneLabel = t(recording ? 'Stop dictation' : 'Dictate message');
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    if (mobile && inputRef.current) setExpanded(needsFullWidth(inputRef.current, input));
  }, [mobile, input, inputRef]);

  useLayoutEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    if (mobile) { resizeField(element); return; }
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 180)}px`;
  }, [input, inputRef, mobile, expanded]);

  useLayoutEffect(() => {
    const element = inputRef.current;
    if (!mobile || !element) return;
    // The text column narrows as the send button appears, so measure again when its width changes.
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      setExpanded(needsFullWidth(element, element.value));
      resizeField(element);
      // Rewrapping can push the last line out of view while someone is typing at the end.
      if (element.selectionEnd === element.value.length) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [mobile, inputRef]);

  useEffect(() => {
    const element = inputRef.current;
    if (!mobile || !element) return;
    // iOS slides the whole page up to show a focused field. The composer already rises with the keyboard, so every
    // focus, including the tap that opens the keyboard, asks iOS to leave the page where it is.
    element.focus = (options) => HTMLElement.prototype.focus.call(element, { ...options, preventScroll: true });
    let start: Touch | null = null;
    const down = (event: TouchEvent) => { start = event.touches.length === 1 ? event.touches[0] : null; };
    const up = (event: TouchEvent) => {
      const end = event.changedTouches[0];
      const tapped = start && Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) < 10;
      start = null;
      if (!tapped || !event.cancelable || element.readOnly || document.activeElement === element) return;
      event.preventDefault();
      element.focus();
    };
    element.addEventListener('touchstart', down, { passive: true });
    element.addEventListener('touchend', up);
    return () => {
      element.removeEventListener('touchstart', down);
      element.removeEventListener('touchend', up);
      Reflect.deleteProperty(element, 'focus');
    };
  }, [mobile, inputRef]);

  const nothingToSend = !input.trim() && !attachments?.files.length;
  const field = <textarea
    ref={inputRef}
    rows={1}
    readOnly={readOnly}
    maxLength={maxLength}
    value={input}
    onChange={(event) => setInput(event.target.value)}
    onKeyDown={(event) => {
      if (cannotSend && event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) event.preventDefault();
      else onKeyDown(event);
    }}
    placeholder={t(mobile ? 'Ask anything…' : 'Ask anything...')}
    aria-label={t('Message Habibi Intelligence')}
  />;
  const voice = <button type="button" className="voice-button" aria-label={microphoneLabel} title={microphoneLabel}
    aria-pressed={recording} disabled={loading || readOnly || dictation.state === 'finishing'} onClick={dictation.toggle}>
    {recording ? <Square key="stop" size={mobile ? 18 : 13} fill="currentColor" aria-hidden="true" /> : <Mic key="mic" size={mobile ? 24 : 17} strokeWidth={mobile ? 1.8 : 2} aria-hidden="true" />}
  </button>;
  const send = <button
    className={`send-button${onStop ? ' is-stopping' : ''}`}
    type={onStop ? 'button' : 'submit'}
    onClick={onStop}
    disabled={!onStop && (loading || cannotSend || nothingToSend)}
    aria-label={onStop ? t('Stop reply') : loading ? t('Please wait') : actionLabel}
    title={onStop ? t('Stop reply') : actionLabel}
  >
    {onStop ? <Square key="stop" size={mobile ? 19 : 14} fill="currentColor" strokeWidth={0} /> : <ArrowUp key="send" size={mobile ? 20 : 17} />}
  </button>;

  return (
    <form className={mobile ? 'composer glass glass-tinted' : 'composer'} data-expanded={mobile && expanded || undefined} data-idle={mobile && nothingToSend && !loading && !onStop ? true : undefined}
      onSubmit={(event) => {
        if (cannotSend) event.preventDefault();
        else submit(event);
      }}>
      {imageTool?.active && <div className="image-tool-chip">
        <Sparkles size={15} aria-hidden="true" />{t('Create image')}
        <button type="button" className="icon-button" aria-label={t('Remove image tool')} disabled={loading}
          onClick={() => imageTool.toggle(false)}><X size={14} /></button>
        <small>{t('Creates a new image from text. Image editing is unavailable.')}</small>
      </div>}
      {attachments && <AttachmentDraftPreview draft={attachments} disabled={loading || readOnly} />}
      {!mobile && field}
      {recording && <div className="speech-status" role="status">{t(dictation.state === 'starting' ? 'Waiting for microphone…'
        : dictation.state === 'finishing' ? 'Finishing dictation…' : 'Listening…')}</div>}
      {dictation.interim && <p className="speech-preview">{dictation.interim}</p>}
      {dictation.error && <p className="speech-status" role="alert">{t(dictation.error)}</p>}
      {mobile ? <div className="composer-row">
        <AttachmentMenu kind="all" draft={attachments} disabled={loading || readOnly || uploadPending} onWebSearch={onWebSearch} onFileFormat={onFileFormat}
          onCreateImage={imageTool ? () => imageTool.toggle(true) : undefined} />
        {field}{voice}{send}
      </div> : <div className="composer-bottom">
        <AttachmentMenu draft={attachments} disabled={loading || readOnly} />
        <AttachmentMenu kind="tools" disabled={loading || readOnly || uploadPending} onWebSearch={onWebSearch} onFileFormat={onFileFormat}
          onCreateImage={imageTool ? () => imageTool.toggle(true) : undefined} />
        <div className="composer-hint">{t('Shift + Enter for a new line')}</div>
        {voice}{send}
      </div>}
    </form>
  );
}
