import { useCopy } from '../workspace-language';
import {
  Archive, CircleHelp, Ellipsis, Folder, MessageSquare, PanelLeftClose, PanelLeftOpen, Pin, Plus, Search, Settings2, Timer,
  Share2, ShieldCheck, X,
} from 'lucide-react';
import { useRef, type RefObject } from 'react';
import { AccountMenu } from './AccountSettings';
import type { ChatFolder, ConversationSummary, GoogleProfile, IncomingShare, SharedTarget } from '../workspace-contract';
import { workspace, type View } from '../design';
import { FolderMark } from './ChatFolders';
import type { ConversationMenuTarget } from './ConversationActions';

type SidebarProps = {
  view: View;
  collapsed: boolean;
  activeId?: string;
  profile?: GoogleProfile;
  saved: ConversationSummary[];
  savedEnabled: boolean;
  busy: boolean;
  onOpenSaved: (id: string) => void;
  onNewConversation: () => void;
  onOpenSettings: () => void;
  onToggleCollapsed: () => void;
  onCloseMobile: () => void;
  mobileCloseRef: RefObject<HTMLButtonElement | null>;
  onSearch?: () => void;
  chatTools?: boolean;
  folders: ChatFolder[];
  historyScope: string;
  onHistoryScope: (scope: string) => void;
  onNewTemporary: () => void;
  onFolders: () => void;
  shared?: IncomingShare[];
  activeShare?: SharedTarget;
  onOpenShared: (chat: IncomingShare) => void;
  onChatMenu: (target: ConversationMenuTarget) => void;
  menuChat?: ConversationSummary | IncomingShare;
  mobileV2?: boolean;
  guest?: boolean;
};

export function Sidebar({
  view, collapsed, onNewConversation, activeId, profile, saved, savedEnabled, busy, onOpenSaved,
  onOpenSettings, onToggleCollapsed, onCloseMobile, mobileCloseRef, onSearch, chatTools, folders, historyScope,
  onHistoryScope, onNewTemporary, onFolders, shared, activeShare, onOpenShared, onChatMenu, menuChat, mobileV2, guest,
}: SidebarProps) {
  const t = useCopy();
  const drawerTouch = useRef<{ x: number; y: number } | undefined>(undefined);
  const archive = historyScope === 'archive';
  const selectedFolder = folders.find(({ id }) => id === historyScope);
  const history = saved.filter((chat) => archive ? chat.archived : !chat.archived && (!selectedFolder || chat.folderId === selectedFolder.id))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const pinned = archive ? [] : history.filter((chat) => chat.pinned);
  const recent = archive ? history : history.filter((chat) => !chat.pinned);
  const heading = archive ? t('Archived chats') : selectedFolder?.name ?? t('Saved conversations');

  function chatRow(chat: ConversationSummary | IncomingShare) {
    const incoming = 'role' in chat;
    const current = incoming ? activeShare?.id === chat.id && activeShare.owner === chat.owner : activeId === chat.id && !activeShare;
    const expanded = menuChat?.id === chat.id && (incoming ? 'role' in menuChat && menuChat.owner === chat.owner : !('role' in menuChat));
    const description = incoming ? t(chat.role === 'viewer' ? 'Viewer' : 'Editor') : chat.provider;
    return <div className={`history-row${current ? ' active' : ''}`} key={incoming ? chat.owner + '/' + chat.id : chat.id}
      onContextMenu={(event) => {
        event.preventDefault();
        if (busy) return;
        const trigger = event.currentTarget.querySelector<HTMLButtonElement>('.history-menu-trigger');
        if (trigger) onChatMenu({ chat, trigger, point: event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined });
      }}>
      <button type="button" className="history-item" aria-current={current ? 'page' : undefined} disabled={busy}
        onClick={() => incoming ? onOpenShared(chat) : onOpenSaved(chat.id)} title={`${chat.title} · ${description}`}
        onKeyDown={(event) => {
          if (busy || (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10'))) return;
          event.preventDefault();
          onChatMenu({ chat, trigger: event.currentTarget });
        }}>
        {incoming ? <Share2 size={15} aria-hidden="true" /> : chat.pinned ? <Pin size={15} aria-hidden="true" /> : <MessageSquare size={15} aria-hidden="true" />}
        <span>{chat.title}<small>{description}</small></span>
      </button>
      <button type="button" className="history-menu-trigger icon-button" aria-haspopup="menu" aria-expanded={expanded}
        aria-label={`${t('Chat actions')} · ${chat.title}`} disabled={busy}
        onClick={(event) => onChatMenu({ chat, trigger: event.currentTarget })}><Ellipsis size={16} aria-hidden="true" /></button>
    </div>;
  }
  return (
    <aside className="sidebar" aria-label={t('Main navigation')}>
      <div className="sidebar-top" onTouchStart={mobileV2 ? (event) => {
        const touch = event.touches[0];
        drawerTouch.current = event.touches.length === 1 && touch.clientX > 24 ? { x: touch.clientX, y: touch.clientY } : undefined;
      } : undefined} onTouchCancel={mobileV2 ? () => { drawerTouch.current = undefined; } : undefined}
        onTouchEnd={mobileV2 ? (event) => {
          const from = drawerTouch.current;
          drawerTouch.current = undefined;
          const touch = event.changedTouches[0];
          if (from && touch && from.x - touch.clientX > 65 && Math.abs(from.y - touch.clientY) < 30) onCloseMobile();
        } : undefined}>
        <button className="brand" onClick={onNewConversation} aria-label={t('Habibi Intelligence home')}>
          <img className="brand-logo" src="/habibi-intelligence-logo.png" alt="" />
          <span className="brand-name">habibi<span> intelligence</span></span>
        </button>
        <button className="icon-button collapse-button" aria-label={t(collapsed ? 'Expand sidebar' : 'Collapse sidebar')} title={t(collapsed ? 'Expand sidebar' : 'Collapse sidebar')} onClick={onToggleCollapsed}>
          {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
        <button ref={mobileCloseRef} className="icon-button mobile-close" aria-label={t('Close menu')} onClick={onCloseMobile}><X size={18} /></button>
      </div>

      <button className="new-chat" disabled={busy} onClick={onNewConversation} title={t('New conversation')}>
        <Plus size={17} /><span>{t('New conversation')}</span><kbd>⌘ K</kbd>
      </button>

      {onSearch && <button type="button" className="nav-item search-shortcut" aria-label={t('Search conversations')}
        title={t('Search conversations')} onClick={onSearch} disabled={busy}>
        <Search size={17} /><span>{t('Search conversations')}</span>
      </button>}
      {chatTools && <div className="sidebar-chat-tools">
        <button className="nav-item" type="button" disabled={busy} onClick={onNewTemporary} title={t('Temporary chat')} aria-label={t('Temporary chat')}>
          <Timer size={17} aria-hidden="true" /><span>{t('Temporary chat')}</span>
        </button>
        <button className="nav-item" type="button" disabled={busy} onClick={onFolders} title={t('Chat folders')} aria-label={t('Chat folders')}>
          <Folder size={17} aria-hidden="true" /><span>{t('Chat folders')}</span>
        </button>
        <button className="nav-item" type="button" onClick={() => onHistoryScope(archive ? 'all' : 'archive')} title={t('Archived chats')}
          aria-label={t('Archived chats')} aria-pressed={archive}>
          <Archive size={17} aria-hidden="true" /><span>{t('Archived chats')}</span>
        </button>
      </div>}

      <div className="sidebar-history">
        {savedEnabled && (
          <>
            {pinned.length > 0 && <>
              <div className="history-heading"><span>{t('Pinned chats')}</span></div>
              <nav className="history-list saved-history" aria-label={t('Pinned chats')}>{pinned.map(chatRow)}</nav>
            </>}
            <div className="history-heading chat-history-heading">
              {selectedFolder && <FolderMark folder={selectedFolder} />}
              <span>{heading}</span>
              {(archive || selectedFolder) && <button type="button" className="history-clear-filter" onClick={() => onHistoryScope('all')}>{t('Show all')}</button>}
            </div>
            <nav className="history-list saved-history" aria-label={heading}>
              {!history.length && <p className="saved-history-empty">{t(archive ? 'No archived chats' : selectedFolder ? 'No active chats in this folder' : 'No saved conversations yet')}</p>}
              {recent.map(chatRow)}
            </nav>
            {shared && <>
              <div className="history-heading"><span>{t('Shared with me')}</span></div>
              <nav className="history-list saved-history" aria-label={t('Shared with me')}>
                {!shared.length && <p className="saved-history-empty">{t('No shared conversations yet')}</p>}
                {shared.map(chatRow)}
              </nav>
            </>}
          </>
        )}
      </div>

      <div className="sidebar-footnote"><ShieldCheck size={15} /><span>{t('Your conversations stay yours.')}</span></div>
      {mobileV2 && <a className="nav-item hi-v2-drawer-help" href="/help"><CircleHelp size={17} aria-hidden="true" /><span>{t('Help')}</span></a>}
      {profile && <AccountMenu profile={profile} />}
      <button className="account-button" onClick={onOpenSettings} aria-current={view === 'settings' ? 'page' : undefined}
        aria-label={`${workspace.name} ${t('workspace settings')}`} title={t('Workspace settings')}>
        <img className="workspace-avatar" src={workspace.logo} alt="" width={36} height={36} />
        <span className="account-copy"><strong>{workspace.name}</strong><small>{t(guest ? 'Guest workspace' : 'Personal workspace')}</small></span>
        <Settings2 size={16} />
      </button>
    </aside>
  );
}
