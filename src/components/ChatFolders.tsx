import { BookOpen, Briefcase, Code, Folder, Heart, Pencil, Plus, Star, Trash2, X } from '../icons';
import { useEffect, useRef, useState } from 'react';
import { FOLDER_COLORS, FOLDER_ICONS, type ChatFolder, type ConversationSummary } from '../workspace-contract';
import { useCopy } from '../workspace-language';

const icons = { folder: Folder, book: BookOpen, code: Code, briefcase: Briefcase, star: Star, heart: Heart };
const iconNames = { folder: 'Folder', book: 'Book', code: 'Code', briefcase: 'Briefcase', star: 'Star', heart: 'Heart' };
const colorNames = { purple: 'Purple', blue: 'Blue', teal: 'Teal', rose: 'Rose', amber: 'Amber' };

export function FolderMark({ folder }: { folder: ChatFolder }) {
  const Icon = icons[folder.icon];
  return <span className="chat-folder-mark" data-folder-color={folder.color} aria-hidden="true"><Icon size={17} /></span>;
}

export function ChatFolders({ folders, saved, busy, onClose, onOpen, onSave, onRemove }: {
  folders: ChatFolder[];
  saved: ConversationSummary[];
  busy: boolean;
  onClose: () => void;
  onOpen: (id: string) => void;
  onSave: (folder: ChatFolder, create: boolean) => Promise<boolean>;
  onRemove: (id: string) => Promise<boolean>;
}) {
  const t = useCopy();
  const dialog = useRef<HTMLDialogElement>(null);
  const [editor, setEditor] = useState<{ draft: ChatFolder; create: boolean }>();
  const [removing, setRemoving] = useState<ChatFolder>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const root = dialog.current;
    root?.showModal();
    return () => root?.close();
  }, []);

  function start(folder?: ChatFolder) {
    setFailed(false);
    setRemoving(undefined);
    setEditor({ draft: folder ?? { id: crypto.randomUUID(), name: '', color: 'purple', icon: 'folder' }, create: !folder });
  }

  function update(changes: Partial<ChatFolder>) {
    setEditor((current) => current && ({ ...current, draft: { ...current.draft, ...changes } }));
  }

  return <dialog className="chat-folder-dialog" ref={dialog} aria-labelledby="folder-dialog-title"
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }} onClose={onClose}>
    <div className="chat-folder-heading">
      <h2 id="folder-dialog-title">{t('Chat folders')}</h2>
      <button type="button" className="icon-button" aria-label={t('Close folders')} onClick={onClose} disabled={busy}><X size={18} /></button>
    </div>
    {editor ? <form className="chat-folder-editor" onSubmit={async (event) => {
      event.preventDefault();
      setFailed(false);
      if (await onSave({ ...editor.draft, name: editor.draft.name.trim() }, editor.create)) setEditor(undefined);
      else setFailed(true);
    }}>
      <label>{t('Folder name')}<input autoFocus maxLength={48} required value={editor.draft.name} onChange={(event) => update({ name: event.currentTarget.value })} /></label>
      <label>{t('Folder colour')}<select value={editor.draft.color} onChange={(event) => update({ color: event.currentTarget.value as ChatFolder['color'] })}>
        {FOLDER_COLORS.map((color) => <option value={color} key={color}>{t(colorNames[color])}</option>)}
      </select></label>
      <fieldset><legend>{t('Folder icon')}</legend><div className="chat-folder-icons">
        {FOLDER_ICONS.map((icon) => {
          const Icon = icons[icon];
          return <button type="button" className="icon-button" key={icon} aria-label={t(iconNames[icon])} title={t(iconNames[icon])}
            aria-pressed={editor.draft.icon === icon} onClick={() => update({ icon })}><Icon size={18} /></button>;
        })}
      </div></fieldset>
      {failed && <p role="alert">{t('The folder could not be saved. Check its name and try again.')}</p>}
      <div className="chat-folder-actions">
        <button className="workspace-action" type="submit" disabled={busy || !editor.draft.name.trim()}>{t('Save folder')}</button>
        <button className="workspace-action" type="button" disabled={busy} onClick={() => setEditor(undefined)}>{t('Cancel')}</button>
      </div>
    </form> : removing ? <div className="chat-folder-editor">
      <p>{t('Remove this folder? Its chats will stay in your history.')}</p>
      {failed && <p role="alert">{t('The folder could not be removed. Try again.')}</p>}
      <div className="chat-folder-actions">
        <button className="workspace-action danger-action" type="button" disabled={busy}
          onClick={async () => { if (await onRemove(removing.id)) setRemoving(undefined); else setFailed(true); }}>{t('Remove folder')}</button>
        <button className="workspace-action" type="button" disabled={busy} onClick={() => setRemoving(undefined)}>{t('Cancel')}</button>
      </div>
    </div> : <>
      {folders.length === 0 && <p className="chat-folder-empty">{t('Create a folder, then use Manage in any saved chat to move it there.')}</p>}
      <ul className="chat-folder-list">
        {folders.map((folder) => <li key={folder.id}>
          <button className="chat-folder-open" type="button" disabled={busy} onClick={() => onOpen(folder.id)}>
            <FolderMark folder={folder} /><span>{folder.name}</span>
            <small aria-label={t('Saved conversations')}>{saved.filter((chat) => chat.folderId === folder.id && !chat.archived).length}</small>
          </button>
          <button type="button" className="icon-button" aria-label={`${t('Edit folder')} · ${folder.name}`} title={t('Edit folder')}
            disabled={busy} onClick={() => start(folder)}><Pencil size={15} /></button>
          <button type="button" className="icon-button" aria-label={`${t('Remove folder')} · ${folder.name}`} title={t('Remove folder')}
            disabled={busy} onClick={() => { setFailed(false); setRemoving(folder); }}><Trash2 size={15} /></button>
        </li>)}
      </ul>
      <div className="chat-folder-actions">
        <button type="button" className="workspace-action chat-folder-create" disabled={busy} onClick={() => start()}><Plus size={16} />{t('New folder')}</button>
        <button type="button" className="workspace-action" onClick={() => onOpen('all')}>{t('Show all chats')}</button>
      </div>
    </>}
  </dialog>;
}
