import { Copy, FileText, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { workspaceRequest } from '../useWorkspace';
import type { ChatSummaryState } from '../workspace-contract';
import { useCopy } from '../workspace-language';

const ReplyMarkdown = lazy(() => import('./ReplyMarkdown'));

export function ChatSummary({ id, canGenerate, onClose }: { id: string; canGenerate: boolean; onClose: () => void }) {
  const t = useCopy();
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [state, setState] = useState<ChatSummaryState>();
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState<'POST' | 'DELETE'>();
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const path = `/conversations/${id}/summary`;

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    const controller = new AbortController();
    void workspaceRequest<ChatSummaryState>(path, 'GET', undefined, controller.signal).then((value) => {
      if (!controller.signal.aborted) setState(value);
    }).catch(() => {
      if (!controller.signal.aborted) setError('The summary could not be loaded.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => {
      controller.abort();
      pending.current?.abort();
    };
  }, [path]);

  async function change(method: 'POST' | 'DELETE') {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setWorking(method);
    setError('');
    setCopied(false);
    try {
      const value = await workspaceRequest<ChatSummaryState>(path, method, method === 'POST' ? {} : undefined, controller.signal);
      if (!controller.signal.aborted) setState(value);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'The summary is temporarily unavailable.');
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setWorking(undefined);
    }
  }

  return <dialog className="context-dialog" ref={dialog} aria-labelledby="chat-summary-heading" onClose={onClose}
    onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
    <div className="context-dialog-body">
      <header className="context-dialog-heading">
        <h2 id="chat-summary-heading"><FileText size={19} aria-hidden="true" />{t('Conversation summary')}</h2>
        <button type="button" className="icon-button" aria-label={t('Close summary')} onClick={() => dialog.current?.close()}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      {loading ? <p role="status">{t('Loading summary…')}</p> : state?.summary ? <>
        <div className="context-summary-text">
          <Suspense fallback={<p>{state.summary.text}</p>}><ReplyMarkdown text={state.summary.text} /></Suspense>
        </div>
        <div className="context-actions">
          <button className="workspace-action" type="button" onClick={async () => {
            try {
              await navigator.clipboard.writeText(state.summary!.text);
              setCopied(true);
            } catch { setError('Could not copy the summary.'); }
          }}><Copy size={14} aria-hidden="true" />{t(copied ? 'Copied' : 'Copy summary')}</button>
          <button className="workspace-action danger-action" type="button" disabled={Boolean(working)}
            onClick={() => { void change('DELETE'); }}>{t('Delete summary')}</button>
        </div>
      </> : <>
        <p>{t(state?.stale ? 'This conversation has new messages. Generate an updated summary.' : 'Generate a short recap of this saved chat. Long chats use excerpts, and generation counts toward your provider limit.')}</p>
        <div className="context-actions">
          <button className="workspace-action" type="button" disabled={!canGenerate || Boolean(working)}
            onClick={() => { void change('POST'); }}>{t(working === 'POST' ? 'Generating summary…' : state?.stale ? 'Update summary' : 'Generate summary')}</button>
          {state?.stale && <button className="workspace-action danger-action" type="button" disabled={Boolean(working)}
            onClick={() => { void change('DELETE'); }}>{t('Delete summary')}</button>}
        </div>
        {!canGenerate && <p>{t('This chat’s provider needs to be available to generate a summary.')}</p>}
      </>}
      {error && <p className="account-status" role="alert">{t(error)}</p>}
    </div>
  </dialog>;
}
