import { useEffect, useState, type FormEvent } from 'react';
import { workspaceRequest } from '../useWorkspace';
import { MEMORY_CAPACITY, MEMORY_NOTE_LIMIT, MEMORY_PATH, type MemoryState } from '../workspace-contract';
import { useCopy } from '../workspace-language';

export function MemorySettings() {
  const t = useCopy();
  const [state, setState] = useState<MemoryState>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<string>();
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void workspaceRequest<MemoryState>(MEMORY_PATH, 'GET', undefined, controller.signal).then((value) => {
      if (!controller.signal.aborted) setState(value);
    }).catch(() => {
      if (!controller.signal.aborted) setError('Memory could not be loaded.');
    });
    return () => controller.abort();
  }, [retry]);

  async function change(method: string, suffix = '', data?: object) {
    setBusy(true);
    setError('');
    try {
      const next = await workspaceRequest<MemoryState>(MEMORY_PATH + suffix, method, data);
      setState(next);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Memory could not be updated.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  function resetDraft() {
    setEditing(undefined);
    setDraft('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || busy) return;
    if (await change(editing ? 'PATCH' : 'POST', editing ? '/' + editing : '', { text: draft.trim() })) resetDraft();
  }

  if (!state) return <div className="account-status" role="status">
    {t(error || 'Loading memory…')}
    {error && <button className="workspace-action" type="button" onClick={() => {
      setError('');
      setRetry((value) => value + 1);
    }}>{t('Retry')}</button>}
  </div>;

  return <div className="memory-settings">
    <label className="memory-toggle">
      <input type="checkbox" className="settings-switch" checked={state.enabled} disabled={busy} onChange={async (event) => {
        const enabled = event.currentTarget.checked;
        setState({ ...state, enabled });
        if (!await change('PATCH', '', { enabled })) setState(state);
      }} />
      <span><strong>{t('Use saved memory')}</strong><small>{t('Saved notes can be sent to the selected provider in regular chats. Temporary chats skip memory.')}</small></span>
    </label>
    <form className="custom-instructions-form" onSubmit={submit}>
      <label htmlFor="memory-note">{t(editing ? 'Edit memory note' : 'Add a memory note')}</label>
      <input id="memory-note" type="text" value={draft} onChange={(event) => setDraft(event.currentTarget.value)} maxLength={MEMORY_NOTE_LIMIT}
        placeholder={t('I’m learning to play the guitar.')} disabled={busy} />
      <div className="context-actions">
        <button className="workspace-action is-primary" type="submit" disabled={busy || !draft.trim() || (!editing && state.notes.length >= MEMORY_CAPACITY)}>
          {t(editing ? 'Save changes' : 'Add note')}
        </button>
        {editing && <button className="workspace-action" type="button" onClick={resetDraft}>{t('Cancel')}</button>}
      </div>
      <small>{state.notes.length} / {MEMORY_CAPACITY} {t('notes')}</small>
    </form>
    {state.notes.length > 0 ? <ul className="memory-notes">
      {state.notes.map((note) => <li key={note.id}>
        <span>{note.text}</span>
        <div className="context-actions">
          <button className="workspace-action" type="button" disabled={busy} onClick={() => {
            setEditing(note.id); setDraft(note.text);
            document.getElementById('memory-note')?.focus();
          }}>{t('Edit')}</button>
          <button className="workspace-action danger-action" type="button" disabled={busy} onClick={async () => {
            if (await change('DELETE', '/' + note.id) && editing === note.id) resetDraft();
          }}>{t('Delete')}</button>
        </div>
      </li>)}
    </ul> : <p className="account-status">{t('No memory notes saved.')}</p>}
    {state.notes.length > 0 && <div className="context-actions">
      {confirmClear ? <>
        <span>{t('Delete all memory notes?')}</span>
        <button className="workspace-action danger-action" type="button" disabled={busy} onClick={async () => {
          if (await change('DELETE')) { setConfirmClear(false); resetDraft(); }
        }}>{t('Delete all')}</button>
        <button className="workspace-action" type="button" onClick={() => setConfirmClear(false)}>{t('Cancel')}</button>
      </> : <button className="workspace-action" type="button" onClick={() => setConfirmClear(true)}>{t('Clear memory')}</button>}
    </div>}
    {error && <p className="account-status" role="alert">{t(error)}</p>}
  </div>;
}
