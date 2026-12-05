import { useCopy } from '../workspace-language';
import {
  MessageSquare, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings2,
  ShieldCheck, X,
} from 'lucide-react';
import { type RefObject } from 'react';
import { AccountMenu } from './AccountSettings';
import type { ConversationSummary, GoogleProfile } from '../workspace-contract';
import { seedHistory, workspace, type View } from '../design';

type SidebarProps = {
  view: View;
  conversation: string | null;
  collapsed: boolean;
  activeId?: string;
  profile?: GoogleProfile;
  saved: ConversationSummary[];
  savedEnabled: boolean;
  busy: boolean;
  onOpenSaved: (id: string) => void;
  onNewConversation: () => void;
  onOpenPreview: (title: string) => void;
  onOpenSettings: () => void;
  onToggleCollapsed: () => void;
  onCloseMobile: () => void;
  mobileCloseRef: RefObject<HTMLButtonElement | null>;
  onSearch?: () => void;
};

export function Sidebar({
  view, conversation, collapsed, onNewConversation, onOpenPreview, activeId, profile, saved, savedEnabled, busy, onOpenSaved,
  onOpenSettings, onToggleCollapsed, onCloseMobile, mobileCloseRef, onSearch,
}: SidebarProps) {
  const t = useCopy();
  return (
    <aside className="sidebar" aria-label={t('Main navigation')}>
      <div className="sidebar-top">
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

      <div className="sidebar-history">
        {savedEnabled && (
          <>
            <div className="history-heading"><span>{t('Saved conversations')}</span></div>
            <nav className="history-list saved-history" aria-label={t('Saved conversations')}>
              {saved.length === 0 && <p className="saved-history-empty">{t('No saved conversations yet')}</p>}
              {saved.map((chat) => (
                <button className={`history-item ${activeId === chat.id ? 'active' : ''}`} key={chat.id}
                  aria-current={activeId === chat.id ? 'page' : undefined} disabled={busy}
                  onClick={() => onOpenSaved(chat.id)} title={`${chat.title} · ${chat.provider}`}>
                  <MessageSquare size={15} /><span>{chat.title}<small>{chat.provider}</small></span>
                </button>
              ))}
            </nav>
          </>
        )}
        <div className="history-heading">
          <span>{t('Try a preview')}</span>
        </div>
        <nav className="history-list" aria-label={t('Sample conversations')}>
          {seedHistory.map((item) => (
            <button className={`history-item ${conversation === item ? 'active' : ''}`} key={item} onClick={() => onOpenPreview(item)} title={item}>
              <MessageSquare size={15} /><span>{item}</span>
            </button>
          ))}
        </nav>
      </div>

      <div className="sidebar-footnote"><ShieldCheck size={15} /><span>{t('Your conversations stay yours.')}</span></div>
      {profile && <AccountMenu profile={profile} />}
      <button className="account-button" onClick={onOpenSettings} aria-current={view === 'settings' ? 'page' : undefined}
        aria-label={`${workspace.name} ${t('workspace settings')}`} title={t('Workspace settings')}>
        <img className="workspace-avatar" src={workspace.logo} alt="" width={36} height={36} />
        <span className="account-copy"><strong>{workspace.name}</strong><small>{t('Personal workspace')}</small></span>
        <Settings2 size={16} />
      </button>
    </aside>
  );
}
