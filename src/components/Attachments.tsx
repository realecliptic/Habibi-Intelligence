import { Camera, FilePlus, FileText, Globe, ImagePlus, Sparkles, Paperclip, Plus, X } from '../icons';
import { useLayoutEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ATTACHMENT_TEXT_BUDGET, DOCUMENT_ACCEPT, IMAGE_ACCEPT, MAX_ATTACHMENTS, attachmentTextCost, type ChatAttachment,
} from '../attachment-contract';
import { MESSAGE_LIMIT } from '../workspace-contract';
import { useCopy } from '../workspace-language';
import { usePresence } from '../mobile-ui-v3/motion';
import { useToolbarPopover } from './useToolbarPopover';
import { FILE_FORMATS, type FileFormat } from '../generated-file-contract';

export function useAttachmentDraft(input: string, scope: string) {
  const [files, setFiles] = useState<ChatAttachment[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const busy = useRef(false);
  const currentInput = useRef(input);
  useLayoutEffect(() => { currentInput.current = input; }, [input]);

  function clear() {
    request.current += 1;
    busy.current = false;
    setFiles([]);
    setLoading(false);
    setError('');
  }

  useLayoutEffect(() => {
    clear();
    return () => { request.current += 1; };
  }, [scope]);

  async function add(selected: File[], kind: 'image' | 'document') {
    if (!selected.length || busy.current) return;
    setError('');
    if (files.length + selected.length > MAX_ATTACHMENTS) {
      setError('You can attach up to two files per message.');
      return;
    }
    if (kind === 'image' && (selected.length > 1 || files.some((file) => file.kind === 'image'))) {
      setError('You can attach one image per message.');
      return;
    }
    const id = ++request.current;
    busy.current = true;
    setLoading(true);
    const next = [...files];
    try {
      const { prepareDocument, prepareImage } = await import('../upload-files');
      for (const file of selected) {
        if (id !== request.current) return;
        const budget = Math.min(ATTACHMENT_TEXT_BUDGET, MESSAGE_LIMIT - currentInput.current.trim().length) - attachmentTextCost(next);
        next.push(kind === 'image' ? await prepareImage(file) : await prepareDocument(file, budget));
      }
      if (id !== request.current) return;
      if (currentInput.current.trim().length + attachmentTextCost(next) > MESSAGE_LIMIT) {
        setError('Shorten your draft to make room for the attachment.');
      } else setFiles(next);
    } catch (failure) {
      if (id === request.current) {
        setError(failure instanceof Error && failure.name !== 'TypeError' ? failure.message : 'This file could not be read.');
      }
    } finally {
      if (id === request.current) {
        busy.current = false;
        setLoading(false);
      }
    }
  }

  return {
    files, error, loading, clear, add,
    remove: (index: number) => {
      setError('');
      setFiles((current) => current.filter((_, position) => position !== index));
    },
    remaining: Math.max(0, MESSAGE_LIMIT - attachmentTextCost(files)),
  };
}

export type AttachmentDraft = ReturnType<typeof useAttachmentDraft>;

export function AttachmentMenu({ kind = 'files', draft, disabled, onCreateImage, onWebSearch, onFileFormat }: {
  kind?: 'files' | 'tools' | 'all'; draft?: AttachmentDraft; disabled: boolean;
  onCreateImage?: () => void; onWebSearch?: () => void; onFileFormat?: (format: FileFormat) => void;
}) {
  const all = kind === 'all';
  const tools = kind !== 'files';
  const files = kind !== 'tools';
  const label = all ? 'Add files and tools' : tools ? 'Tools' : 'Attach';
  const t = useCopy();
  const { panelId, root, trigger, open, close, toggle, onBlur } = useToolbarPopover();
  const { mounted, closing } = usePresence(open && all);
  const blocked = disabled || draft?.loading;
  if (!(tools && (onCreateImage || onWebSearch || onFileFormat)) && !(files && draft)) return null;
  function change(event: ChangeEvent<HTMLInputElement>, kind: 'image' | 'document') {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (!blocked && files.length) {
      close();
      void draft?.add(files, kind);
    }
  }
  return <div className="attachment-control" ref={root} onBlur={onBlur}>
    <button ref={trigger} type="button" className={`attach-button${kind === 'tools' ? ' tools-button' : ''}`} disabled={blocked} aria-label={t(label)}
      aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={toggle}>
      {kind === 'tools' ? <Sparkles size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}<span>{t(label)}</span>
    </button>
    {open && all && <button type="button" className="popup-dismiss" tabIndex={-1} aria-label={t('Close')} onClick={close} />}
    {(all ? mounted : open) && <div id={panelId} className={`attachment-options${all ? ' glass-surface' : ''}`} data-closing={closing || undefined} inert={closing}>
      {tools && onCreateImage && <button type="button" className="attachment-option" disabled={blocked}
        onClick={() => { close(); onCreateImage(); }}><Sparkles size={16} aria-hidden="true" />{t('Create image')}</button>}
      {tools && onWebSearch && <button type="button" className="attachment-option" disabled={blocked}
        onClick={() => { close(); onWebSearch(); }}><Globe size={16} aria-hidden="true" />{t('Search the web')}</button>}
      {tools && onFileFormat && <details className="file-format-picker">
        <summary className="attachment-option"><FilePlus size={16} aria-hidden="true" />{t('Create file')}</summary>
        <div className="file-format-grid">
          {FILE_FORMATS.map((format) => <button key={format} type="button" disabled={blocked}
            onClick={() => { close(); onFileFormat(format); }}>.{format}</button>)}
        </div>
      </details>}
      {files && draft && <><label className="attachment-option"><Camera size={16} aria-hidden="true" />{t('Take photo')}
        <input type="file" accept="image/*" capture="environment" disabled={blocked} onChange={(event) => change(event, 'image')} />
      </label>
      <label className="attachment-option"><ImagePlus size={16} aria-hidden="true" />{t('Choose images')}
        <input type="file" accept={IMAGE_ACCEPT} disabled={blocked} onChange={(event) => change(event, 'image')} />
      </label>
      <label className="attachment-option"><FileText size={16} aria-hidden="true" />{t('Choose files')}
        <input type="file" multiple accept={DOCUMENT_ACCEPT} disabled={blocked} onChange={(event) => change(event, 'document')} />
      </label></>}
    </div>}
  </div>;
}

export function AttachmentDraftPreview({ draft, disabled }: { draft: AttachmentDraft; disabled: boolean }) {
  const t = useCopy();
  return <>
    {draft.files.length > 0 && <ul className="shared-file-list" aria-label={t('Draft attachments')}>
      {draft.files.map((file, index) => <li key={file.name + index}>
        {file.kind === 'image' ? <img src={imageDataUrl(file.data)} alt="" /> : <Paperclip size={14} aria-hidden="true" />}
        <span>{file.name}{file.kind !== 'image' && file.truncated && <small>{t('Excerpt')}</small>}</span>
        <button type="button" className="icon-button" disabled={disabled || draft.loading} aria-label={`${t('Remove attachment')} ${file.name}`}
          onClick={() => draft.remove(index)}><X size={14} aria-hidden="true" /></button>
      </li>)}
    </ul>}
    {draft.loading && <p className="speech-status" role="status">{t('Preparing attachment…')}</p>}
    {draft.error && <p className="speech-status" role="alert">{t(draft.error)}</p>}
  </>;
}

export const imageDataUrl = (data: string) => 'data:image/jpeg;base64,' + data;

export function MessageAttachment({ file }: { file: ChatAttachment }) {
  const t = useCopy();
  return <details className="shared-attachment">
    <summary>{file.name}{file.kind !== 'image' && file.truncated ? ` · ${t('Excerpt')}` : ''}</summary>
    {file.kind === 'image' ? <img src={imageDataUrl(file.data)} alt={file.name} loading="lazy" /> : <pre>{file.text}</pre>}
  </details>;
}
