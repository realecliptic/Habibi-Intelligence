import { useCopy } from '../workspace-language';
import { useEffect, useState } from 'react';

interface Props {
  title: string;
  busy: boolean;
  rename: (title: string) => Promise<boolean>;
  remove: () => Promise<boolean>;
}

export function ConversationActions({ title, busy, rename, remove }: Props) {
  const t = useCopy();
  const [mode, setMode] = useState<'closed' | 'actions' | 'rename' | 'delete'>('closed');
  const [nextTitle, setNextTitle] = useState(title);

  useEffect(() => {
    if (mode === 'closed') return;
    function close(event: KeyboardEvent) {
      if (event.key === 'Escape') setMode('closed');
    }
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [mode]);

  return (
    <div className="saved-chat-actions">
      <button className="workspace-action" type="button" disabled={busy} aria-expanded={mode !== 'closed'}
        onClick={() => setMode(mode === 'closed' ? 'actions' : 'closed')}>{t('Manage')}</button>
      {mode === 'actions' && (
        <div className="saved-chat-panel">
          <button className="workspace-action" onClick={() => { setNextTitle(title); setMode('rename'); }}>{t('Rename')}</button>
          <button className="workspace-action danger-action" onClick={() => setMode('delete')}>{t('Delete conversation')}</button>
        </div>
      )}
      {mode === 'rename' && (
        <form className="saved-chat-panel" onSubmit={async (event) => {
          event.preventDefault();
          if (nextTitle.trim() && await rename(nextTitle.trim())) setMode('closed');
        }}>
          <label>{t('Conversation name')}<input autoFocus required maxLength={100} value={nextTitle}
            onChange={(event) => setNextTitle(event.target.value)} /></label>
          <button className="workspace-action" type="submit" disabled={busy || !nextTitle.trim()}>{t('Save name')}</button>
          <button className="workspace-action" type="button" onClick={() => setMode('closed')}>{t('Cancel')}</button>
        </form>
      )}
      {mode === 'delete' && (
        <div className="saved-chat-panel">
          <p>{t('Delete this conversation and its messages?')}</p>
          <button className="workspace-action danger-action" disabled={busy}
            onClick={async () => { if (await remove()) setMode('closed'); }}>{t('Delete')}</button>
          <button className="workspace-action" onClick={() => setMode('closed')}>{t('Cancel')}</button>
        </div>
      )}
    </div>
  );
}
