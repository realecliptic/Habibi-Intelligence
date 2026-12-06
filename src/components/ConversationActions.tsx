import { useCopy } from '../workspace-language';
import { useEffect, useRef, useState } from 'react';
import { ChatSummary } from './ChatSummary';
import { Share2 } from 'lucide-react';
import type { ChatFolder, ConversationOrganization, ConversationSummary } from '../workspace-contract';

interface Props {
  title: string;
  busy: boolean;
  rename: (title: string) => Promise<boolean>;
  remove: () => Promise<boolean>;
  chat: ConversationSummary;
  folders: ChatFolder[];
  organize?: (changes: ConversationOrganization) => Promise<boolean>;
  summary?: { canGenerate: boolean };
  onShare?: () => void;
}

export function ConversationActions({ title, busy, rename, remove, chat, folders, organize, summary, onShare }: Props) {
  const t = useCopy();
  const [mode, setMode] = useState<'closed' | 'actions' | 'rename' | 'delete' | 'summary'>('closed');
  const trigger = useRef<HTMLButtonElement>(null);
  const [nextTitle, setNextTitle] = useState(title);

  useEffect(() => {
    if (mode === 'closed' || mode === 'summary') return;
    function close(event: KeyboardEvent) {
      if (event.key === 'Escape') setMode('closed');
    }
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [mode]);

  return (
    <div className="saved-chat-actions">
      {onShare && <button className="workspace-action share-header-button" type="button" disabled={busy}
        onClick={onShare}><Share2 size={15} aria-hidden="true" />{t('Share')}</button>}
      <button className="workspace-action" ref={trigger} type="button" disabled={busy} aria-expanded={mode !== 'closed'}
        onClick={() => setMode(mode === 'closed' ? 'actions' : 'closed')}>{t('Manage')}</button>
      {mode === 'actions' && (
        <div className="saved-chat-panel">
          {onShare && <button className="workspace-action" type="button" onClick={() => { setMode('closed'); onShare(); }}>{t('Share conversation')}</button>}
          {summary && <button className="workspace-action" type="button" onClick={() => setMode('summary')}>{t('Conversation summary')}</button>}
          {organize && <>
            {!chat.archived && <button className="workspace-action" disabled={busy} onClick={async () => {
              if (await organize({ pinned: !chat.pinned })) setMode('closed');
            }}>{t(chat.pinned ? 'Unpin chat' : 'Pin chat')}</button>}
            <button className="workspace-action" disabled={busy} onClick={async () => {
              if (await organize({ archived: !chat.archived })) setMode('closed');
            }}>{t(chat.archived ? 'Restore from archive' : 'Archive chat')}</button>
            <label>{t('Chat folder')}<select aria-label={t('Chat folder')} value={chat.folderId ?? ''} disabled={busy}
              onChange={(event) => { void organize({ folderId: event.currentTarget.value || null }); }}>
              <option value="">{t('No folder')}</option>
              {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
            </select></label>
          </>}
          <button className="workspace-action" onClick={() => { setNextTitle(title); setMode('rename'); }}>{t('Rename')}</button>
          <button className="workspace-action danger-action" onClick={() => setMode('delete')}>{t('Delete conversation')}</button>
        </div>
      )}
      {mode === 'summary' && summary && <ChatSummary id={chat.id} canGenerate={summary.canGenerate && !busy}
        onClose={() => { setMode('closed'); trigger.current?.focus(); }} />}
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
