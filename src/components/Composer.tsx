import { useCopy } from '../workspace-language';
import { ArrowUp, Mic, Sparkles, Square, X } from 'lucide-react';
import { useLayoutEffect, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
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

export function Composer({ input, loading, onStop, attachments, imageTool, onWebSearch, onFileFormat, readOnly, setInput, submit, onKeyDown, inputRef, maxLength, actionLabel }: ComposerProps) {
  const t = useCopy();
  const dictation = useDictation(input, setInput, maxLength, loading || readOnly);
  const recording = dictation.state !== 'idle';
  const uploadPending = attachments?.loading === true;
  const cannotSend = recording || uploadPending || input.trim().length > maxLength;
  const microphoneLabel = t(recording ? 'Stop dictation' : 'Dictate message');
  useLayoutEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 180)}px`;
  }, [input, inputRef]);

  return (
    <form className="composer" onSubmit={(event) => {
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
      <textarea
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
        placeholder={t('Ask anything...')}
        aria-label={t('Message Habibi Intelligence')}
      />
      {recording && <div className="speech-status" role="status">{t(dictation.state === 'starting' ? 'Waiting for microphone…'
        : dictation.state === 'finishing' ? 'Finishing dictation…' : 'Listening…')}</div>}
      {dictation.interim && <p className="speech-preview">{dictation.interim}</p>}
      {dictation.error && <p className="speech-status" role="alert">{t(dictation.error)}</p>}
      <div className="composer-bottom">
        <AttachmentMenu draft={attachments} disabled={loading || readOnly} />
        <AttachmentMenu kind="tools" disabled={loading || readOnly || attachments?.loading === true} onWebSearch={onWebSearch} onFileFormat={onFileFormat}
          onCreateImage={imageTool ? () => imageTool.toggle(true) : undefined} />
        <div className="composer-hint">{t('Shift + Enter for a new line')}</div>
        <button type="button" className="voice-button" aria-label={microphoneLabel} title={microphoneLabel}
          aria-pressed={recording} disabled={loading || readOnly || dictation.state === 'finishing'} onClick={dictation.toggle}>
          {recording ? <Square size={13} fill="currentColor" aria-hidden="true" /> : <Mic size={17} aria-hidden="true" />}
        </button>
        <button
          className={`send-button${onStop ? ' is-stopping' : ''}`}
          type={onStop ? 'button' : 'submit'}
          onClick={onStop}
          disabled={!onStop && (loading || cannotSend || (!input.trim() && !attachments?.files.length))}
          aria-label={onStop ? t('Stop reply') : loading ? t('Please wait') : actionLabel}
          title={onStop ? t('Stop reply') : actionLabel}
        >
          {onStop ? <Square size={14} fill="currentColor" strokeWidth={0} /> : <ArrowUp size={17} />}
        </button>
      </div>
    </form>
  );
}
