import { useCopy } from '../workspace-language';
import { ArrowUpRight, Clock3, MessageSquare, Search, X } from '../icons';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  SEARCH_MIN_LENGTH, SEARCH_QUERY_LIMIT, type ConversationSearchHit,
  type ConversationSearchResults, type ConversationSummary,
} from '../workspace-contract';
import { workspaceRequest, WorkspaceRequestError } from '../useWorkspace';

type SearchState = { query: string } & ({ response: ConversationSearchResults } | { error: string });

type ConversationSearchProps = {
  recent: readonly ConversationSummary[];
  onClose: () => void;
  onOpen: (hit: ConversationSearchHit) => Promise<boolean>;
};

export function ConversationSearch({ recent, onClose, onOpen }: ConversationSearchProps) {
  const t = useCopy();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState('');
  const [state, setState] = useState<SearchState>();
  const [retry, setRetry] = useState(0);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState('');
  const query = value.trim();
  const searching = query.length >= SEARCH_MIN_LENGTH;
  const current = state?.query === query ? state : undefined;
  const result = current && 'response' in current ? current.response : undefined;
  const error = current && 'error' in current ? current.error : undefined;
  const hits: ConversationSearchHit[] = searching
    ? result?.hits ?? []
    : query ? [] : recent.slice(0, 8).map((chat) => ({ ...chat, messageId: null, excerpt: null }));

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const opener = document.activeElement;
    element.showModal();
    input.current?.focus();
    return () => {
      element.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await workspaceRequest<ConversationSearchResults>(
          '/conversations/search', 'POST', { query }, controller.signal,
        );
        if (!controller.signal.aborted) setState({ query, response });
      } catch (cause) {
        if (controller.signal.aborted) return;
        const error = cause instanceof WorkspaceRequestError && cause.code === 'rate_limited'
          ? cause.message : 'Search is temporarily unavailable.';
        setState({ query, error });
      }
    }, 220);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, searching, retry]);

  async function choose(hit: ConversationSearchHit) {
    if (opening) return;
    setOpening(true);
    setOpenError('');
    if (await onOpen(hit)) {
      onClose();
      return;
    }
    setOpenError('This conversation could not be opened. Try again.');
    setOpening(false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (hits[0]) void choose(hits[0]);
  }

  return (
    <dialog ref={dialog} className="conversation-search" aria-labelledby="search-title"
      onCancel={(event) => { event.preventDefault(); if (!opening) onClose(); }}
      onClose={onClose}
      onKeyDownCapture={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        if (!opening) onClose();
      }}
      onClick={(event) => { if (!opening && event.target === event.currentTarget) onClose(); }}>
      <div className="search-panel">
        <header className="search-header">
          <h2 id="search-title">{t('Search conversations')}</h2>
          <button type="button" className="icon-button subtle" aria-label={t('Close search')} onClick={onClose} disabled={opening}><X size={19} /></button>
        </header>
        <form className="search-form" onSubmit={submit}>
          <Search size={19} aria-hidden="true" />
          <input type="search" ref={input} aria-label={t('Search titles and messages')} placeholder={t('Search titles and messages')}
            autoComplete="off" maxLength={SEARCH_QUERY_LIMIT} value={value} readOnly={opening}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowDown' || !hits.length || opening) return;
              event.preventDefault();
              dialog.current?.querySelector<HTMLButtonElement>('.search-result')?.focus();
            }}
            onChange={(event) => { setValue(event.target.value); setOpenError(''); }} />
        </form>

        <div className="search-results">
          {openError && <p className="search-feedback" role="alert">{openError}</p>}
          {error && <div className="search-feedback" role="status">{error}{' '}
            <button type="button" className="workspace-action" onClick={() => { setState(undefined); setRetry((n) => n + 1); }}>{t('Retry')}</button>
          </div>}
          {searching && !current && <p className="search-feedback" role="status">{t('Searching your saved conversations…')}</p>}
          {query && !searching && <p className="search-feedback" role="status">Enter at least {SEARCH_MIN_LENGTH} characters.</p>}
          {result?.hits.length === 0 && <p className="search-feedback" role="status">{t('No saved conversations match your search.')}</p>}
          {!query && <p className="search-feedback">{t(recent.length ? 'Recent conversations' : 'No saved conversations yet.')}</p>}
          {hits.length > 0 && (
            <ul className="search-list">
              {hits.map((hit) => (
                <li key={hit.id}>
                  <button type="button" className="search-result" disabled={opening} onClick={() => { void choose(hit); }}>
                    {query ? <MessageSquare size={17} /> : <Clock3 size={17} />}
                    <span className="search-result-copy">
                      <strong>{hit.title}</strong>
                      {hit.excerpt && <span>{hit.excerpt}</span>}
                      <small>{hit.provider === 'Gemma' ? 'Gemma 4' : hit.provider}{hit.archived ? ` · ${t('Archived')}` : ''}</small>
                    </span>
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {result?.hasMore && <p className="search-feedback">Showing the first {result.hits.length} matches. Refine your search to narrow the results.</p>}
          {opening && <p className="search-feedback" role="status">{t('Opening conversation…')}</p>}
        </div>
      </div>
    </dialog>
  );
}
