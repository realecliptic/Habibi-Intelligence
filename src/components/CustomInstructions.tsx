import { useEffect, useState, type FormEvent } from 'react';
import { WorkspaceRequestError, workspaceRequest } from '../useWorkspace';
import { CUSTOM_INSTRUCTIONS_LIMIT, type Preferences } from '../workspace-contract';
import { useCopy } from '../workspace-language';

type PreferenceResponse = { preferences: Partial<Preferences> };

export function CustomInstructions() {
  const t = useCopy();
  const [saved, setSaved] = useState<string>();
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { preferences } = await workspaceRequest<PreferenceResponse>('/preferences', 'GET', undefined, controller.signal);
        if (controller.signal.aborted) return;
        const value = preferences.customInstructions ?? '';
        setSaved(value);
        setDraft(value);
      } catch {
        if (!controller.signal.aborted) setError('Custom instructions could not be loaded. Try again.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [refresh]);

  async function save(value: string) {
    setSaving(true);
    setFeedback('');
    setError('');
    try {
      const { preferences } = await workspaceRequest<PreferenceResponse>('/preferences', 'PATCH', { customInstructions: value || null });
      const updated = preferences.customInstructions ?? '';
      setSaved(updated);
      setDraft(updated);
      setFeedback(updated ? 'Custom instructions saved.' : 'Custom instructions cleared.');
    } catch (error) {
      setError(error instanceof WorkspaceRequestError && error.code === 'invalid_preference'
        ? 'Keep your instructions within the character limit and use plain text.'
        : 'Custom instructions could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saving && saved !== undefined && draft.trim() !== saved) void save(draft.trim());
  }

  if (loading) return <p className="account-status" role="status">{t('Loading custom instructions…')}</p>;
  if (saved === undefined) return <div className="account-status">
    <p role="alert">{t(error)}</p>
    <button className="workspace-action" type="button" onClick={() => {
      setLoading(true);
      setError('');
      setRefresh((value) => value + 1);
    }}>{t('Retry')}</button>
  </div>;

  return <form className="custom-instructions-form" onSubmit={submit}>
    <label htmlFor="custom-instructions-text">{t('Your instructions')}</label>
    <textarea id="custom-instructions-text" rows={7} maxLength={CUSTOM_INSTRUCTIONS_LIMIT} disabled={saving}
      value={draft} placeholder={t('Use British English, start with a short summary, and explain unfamiliar terms.')}
      aria-describedby="custom-instructions-note custom-instructions-count"
      onChange={(event) => { setDraft(event.currentTarget.value); setFeedback(''); setError(''); }} />
    <div className="custom-instructions-details">
      <p id="custom-instructions-note">{t('Your selected provider receives these instructions with your requests, including temporary chats. Leave out passwords and sensitive details.')}</p>
      <span id="custom-instructions-count">{draft.length} / {CUSTOM_INSTRUCTIONS_LIMIT} {t('characters')}</span>
    </div>
    <div className="custom-instructions-actions">
      <button type="submit" className="workspace-action is-primary" disabled={saving || draft.trim() === saved}>{t(saving ? 'Saving…' : 'Save instructions')}</button>
      <button type="button" className="workspace-action" disabled={saving || (!saved && !draft)} onClick={() => {
        if (saved) void save('');
        else { setDraft(''); setFeedback(''); setError(''); }
      }}>{t('Clear instructions')}</button>
    </div>
    {feedback && <p className="account-status" role="status">{t(feedback)}</p>}
    {error && <p className="account-status" role="alert">{t(error)}</p>}
  </form>;
}
