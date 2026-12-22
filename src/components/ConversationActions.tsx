import { Archive, ArchiveRestore, FileText, Folder, LogOut, Pencil, Pin, PinOff, Share2, Trash2, X } from '../icons';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { ChatFolder, ConversationOrganization, ConversationSummary, IncomingShare } from '../workspace-contract';
import { useBackButton } from '../mobile-ui-v3/useBackButton';
import { useCopy } from '../workspace-language';
import { useIsMobileUI } from '../mobile-ui-v3/context';
import { ChatSummary } from './ChatSummary';

export type ConversationMenuTarget = {
  chat: ConversationSummary | IncomingShare;
  trigger: HTMLButtonElement;
  point?: { x: number; y: number };
};

interface Props {
  target: ConversationMenuTarget;
  busy: boolean;
  folders: ChatFolder[];
  onClose: (restoreFocus?: boolean) => void;
  rename: (title: string) => Promise<boolean>;
  remove: () => Promise<boolean>;
  organize?: (changes: ConversationOrganization) => Promise<boolean>;
  summary?: { canGenerate: boolean };
  onShare?: () => void;
  onLeave?: () => Promise<boolean>;
}

export function ConversationActions({ target, busy, folders, onClose, rename, remove, organize, summary, onShare, onLeave }: Props) {
  const t = useCopy();
  const mobile = useIsMobileUI();
  const { chat, point, trigger } = target;
  const owned = 'role' in chat ? undefined : chat;
  const [view, setView] = useState<'menu' | 'folder' | 'rename' | 'delete' | 'summary' | 'leave'>('menu');
  const [title, setTitle] = useState(chat.title);
  const [folder, setFolder] = useState(owned?.folderId ?? '');
  const [pending, setPending] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const element = menu.current;
    if (view !== 'menu' || !element) return;
    const bounds = trigger.getBoundingClientRect();
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    const edge = 8;
    const x = point?.x ?? (document.documentElement.dir === 'rtl' ? bounds.left : bounds.right - width);
    const y = point?.y ?? bounds.bottom + 5;
    element.style.left = Math.max(edge, Math.min(x, document.documentElement.clientWidth - width - edge)) + 'px';
    element.style.top = Math.max(edge, Math.min(y, window.innerHeight - height - edge)) + 'px';
    element.querySelector('button')?.focus({ preventScroll: true });
  }, [view, point, trigger]);

  useEffect(() => {
    if (view !== 'menu') {
      if (dialog.current && !dialog.current.open) dialog.current.showModal();
      return;
    }
    function dismiss(event: PointerEvent) {
      const node = event.target as Node;
      if (!menu.current?.contains(node) && !(trigger.matches('.history-menu-trigger') && trigger.contains(node))) onClose(false);
    }
    function positionChanged(event: Event) {
      if (event.target === window || (event.target instanceof Node && !menu.current?.contains(event.target))) onClose();
    }
    window.addEventListener('pointerdown', dismiss);
    window.addEventListener('resize', positionChanged);
    window.addEventListener('scroll', positionChanged, true);
    return () => {
      window.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('resize', positionChanged);
      window.removeEventListener('scroll', positionChanged, true);
    };
  }, [view, onClose, trigger]);

  useBackButton(view === 'menu' ? 'menu' : undefined, () => onClose());

  function menuKeys(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      onClose();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
      const previous = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : (previous + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      event.preventDefault();
      items[next]?.focus();
    }
  }

  async function complete(action: () => Promise<boolean>) {
    if (pending) return;
    setPending(true);
    if (await action()) onClose();
    else setPending(false);
  }

  if (view === 'summary' && summary) return <ChatSummary id={chat.id} canGenerate={summary.canGenerate && !busy} onClose={() => onClose()} />;
  if (view === 'menu') return createPortal(
    <div className="chat-context-menu" ref={menu} role="menu" aria-label={t('Chat actions')} onKeyDown={menuKeys}>
      {onLeave && <button role="menuitem" tabIndex={-1} type="button" onClick={() => setView('leave')}><LogOut size={16} />{t('Leave shared chat')}</button>}
      {onShare && <button role="menuitem" tabIndex={-1} type="button" onClick={onShare}><Share2 size={16} />{t('Share')}</button>}
      {summary && <button role="menuitem" tabIndex={-1} type="button" onClick={() => setView('summary')}><FileText size={16} />{t(mobile ? 'Summarise' : 'Summarize')}</button>}
      {owned && organize && <>
        {!owned.archived && <button role="menuitem" tabIndex={-1} type="button" disabled={busy} onClick={() => void complete(() => organize({ pinned: !owned.pinned }))}>
          {owned.pinned ? <PinOff size={16} /> : <Pin size={16} />}{t(owned.pinned ? 'Unpin' : 'Pin')}</button>}
        <button role="menuitem" tabIndex={-1} type="button" onClick={() => setView('folder')}><Folder size={16} />{t('Add to Folder')}</button>
        <button role="menuitem" tabIndex={-1} type="button" disabled={busy} onClick={() => void complete(() => organize({ archived: !owned.archived }))}>
          {owned.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}{t(owned.archived ? 'Unarchive' : 'Archive')}</button>
      </>}
      {owned && <>
        <button role="menuitem" tabIndex={-1} type="button" onClick={() => setView('rename')}><Pencil size={16} />{t('Rename')}</button>
        <div className="chat-context-divider" role="separator" />
        <button role="menuitem" tabIndex={-1} type="button" className="danger-action" onClick={() => setView('delete')}><Trash2 size={16} />{t('Delete')}</button>
      </>}
    </div>, document.body);

  const heading = t(view === 'rename' ? 'Rename' : view === 'folder' ? 'Add to Folder' : view === 'leave' ? 'Leave shared chat' : 'Delete conversation');
  return <dialog className="context-dialog chat-action-dialog" ref={dialog} aria-labelledby="chat-action-heading"
    onClose={() => onClose()} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
    <form className="context-dialog-body" onSubmit={(event) => {
      event.preventDefault();
      if (view === 'rename' && title.trim()) void complete(() => rename(title.trim()));
      if (view === 'folder' && organize) void complete(() => organize({ folderId: folder || null }));
      if (view === 'delete') void complete(remove);
      if (view === 'leave' && onLeave) void complete(onLeave);
    }}>
      <header className="context-dialog-heading">
        <h2 id="chat-action-heading">{heading}</h2>
        <button className="icon-button" type="button" aria-label={t('Close')} onClick={() => dialog.current?.close()}><X size={18} /></button>
      </header>
      {view === 'rename' ? <label>{t('Conversation name')}<input autoFocus required maxLength={100} value={title}
        onChange={(event) => setTitle(event.currentTarget.value)} /></label>
        : view === 'folder' ? <label>{t('Chat folder')}<select autoFocus value={folder} onChange={(event) => setFolder(event.currentTarget.value)}>
          <option value="">{t('No folder')}</option>
          {folders.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        : <p>{t(view === 'leave' ? 'Leave this shared conversation?' : 'Delete this conversation and its messages?')}</p>}
      <div className="context-actions">
        <button type="button" className="workspace-action" autoFocus={view === 'delete' || view === 'leave'} onClick={() => dialog.current?.close()}>{t('Cancel')}</button>
        <button type="submit" className={`workspace-action${view === 'delete' || view === 'leave' ? ' danger-action' : ''}`}
          disabled={busy || pending || (view === 'rename' && (!title.trim() || title.trim() === chat.title)) || (view === 'folder' && folder === (owned?.folderId ?? ''))}>
          {t(view === 'folder' ? 'Move conversation' : view === 'rename' ? 'Save name' : view === 'leave' ? 'Leave' : 'Delete')}
        </button>
      </div>
    </form>
  </dialog>;
}
