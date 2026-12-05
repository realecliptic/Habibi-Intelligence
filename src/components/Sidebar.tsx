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
  onHome: () => void;
  onNewConversation: () => void;
  onOpenPreview: (title: string) => void;
  onOpenSettings: (section?: 'account') => void;
  onToggleCollapsed: () => void;
  onCloseMobile: () => void;
  mobileCloseRef: RefObject<HTMLButtonElement | null>;
  onSearch: () => void;
};

export function Sidebar({
  view, conversation, collapsed, onNewConversation, onOpenPreview, activeId, profile, saved, savedEnabled, busy, onOpenSaved, onHome,
  onOpenSettings, onToggleCollapsed, onCloseMobile, mobileCloseRef, onSearch,
}: SidebarProps) {
  return (
    <aside className="sidebar" aria-label="Main navigation">
      <div className="sidebar-top">
        <button className="brand" onClick={onHome} aria-label="Habibi Intelligence home">
          <img className="brand-logo" src="/habibi-intelligence-logo.png" alt="" />
          <span className="brand-name">habibi<span> intelligence</span></span>
        </button>
        <button className="icon-button collapse-button" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={onToggleCollapsed}>
          {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
        <button ref={mobileCloseRef} className="icon-button mobile-close" aria-label="Close menu" onClick={onCloseMobile}><X size={18} /></button>
      </div>

      <button className="new-chat" disabled={busy} onClick={onNewConversation} title="New conversation">
        <Plus size={17} /><span>New conversation</span><kbd>⌘ K</kbd>
      </button>

      <div className="sidebar-section-label"><span>Workspace</span></div>
      <nav className="side-nav" aria-label="Workspace">
        <button className={`nav-item ${view === 'chat' && !conversation ? 'selected' : ''}`} onClick={onHome} title="Conversations">
          <MessageSquare size={17} /><span>Conversations</span>
        </button>
        <button className={`nav-item ${view === 'settings' ? 'selected' : ''}`} onClick={() => onOpenSettings()} title="Settings">
          <Settings2 size={17} /><span>Settings</span>
        </button>
      </nav>

      <div className="sidebar-history">
        {savedEnabled && (
          <>
            <div className="history-heading"><span>Saved conversations</span></div>
            <nav className="history-list saved-history" aria-label="Saved conversations">
              {saved.length === 0 && <p className="saved-history-empty">No saved conversations yet</p>}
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
          <span>Try a preview</span>
          <button className="icon-button subtle" aria-label="Search conversations" title="Search conversations" onClick={onSearch}><Search size={15} /></button>
        </div>
        <nav className="history-list" aria-label="Sample conversations">
          {seedHistory.map((item) => (
            <button className={`history-item ${conversation === item ? 'active' : ''}`} key={item} onClick={() => onOpenPreview(item)} title={item}>
              <MessageSquare size={15} /><span>{item}</span>
            </button>
          ))}
        </nav>
      </div>

      <div className="sidebar-footnote"><ShieldCheck size={15} /><span>Your conversations stay yours.</span></div>
      {profile && <AccountMenu profile={profile} openSettings={() => onOpenSettings('account')} />}
      <button className="account-button" onClick={() => onOpenSettings()} aria-label={`${workspace.name} workspace settings`} title="Workspace settings">
        <img className="workspace-avatar" src={workspace.logo} alt="" width={36} height={36} />
        <span className="account-copy"><strong>{workspace.name}</strong><small>Personal workspace</small></span>
        <Settings2 size={16} />
      </button>
    </aside>
  );
}
