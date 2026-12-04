import { useEffect, useState } from 'react';

interface Props {
  title: string;
  busy: boolean;
  rename: (title: string) => Promise<boolean>;
  remove: () => Promise<boolean>;
}

export function ConversationActions({ title, busy, rename, remove }: Props) {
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
        onClick={() => setMode(mode === 'closed' ? 'actions' : 'closed')}>Manage</button>
      {mode === 'actions' && (
        <div className="saved-chat-panel">
          <button className="workspace-action" onClick={() => { setNextTitle(title); setMode('rename'); }}>Rename</button>
          <button className="workspace-action danger-action" onClick={() => setMode('delete')}>Delete conversation</button>
        </div>
      )}
      {mode === 'rename' && (
        <form className="saved-chat-panel" onSubmit={async (event) => {
          event.preventDefault();
          if (nextTitle.trim() && await rename(nextTitle.trim())) setMode('closed');
        }}>
          <label>Conversation name<input autoFocus required maxLength={100} value={nextTitle}
            onChange={(event) => setNextTitle(event.target.value)} /></label>
          <button className="workspace-action" type="submit" disabled={busy || !nextTitle.trim()}>Save name</button>
          <button className="workspace-action" type="button" onClick={() => setMode('closed')}>Cancel</button>
        </form>
      )}
      {mode === 'delete' && (
        <div className="saved-chat-panel">
          <p>Delete this conversation and its messages?</p>
          <button className="workspace-action danger-action" disabled={busy}
            onClick={async () => { if (await remove()) setMode('closed'); }}>Delete</button>
          <button className="workspace-action" onClick={() => setMode('closed')}>Cancel</button>
        </div>
      )}
    </div>
  );
}
