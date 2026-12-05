import { ExternalLink } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { models } from '../design';
import { WorkspaceRequestError, workspaceRequest } from '../useWorkspace';
import type { KeyProvider, ProviderConnection, WorkspaceProviderState } from '../workspace-contract';
import { useCopy } from '../workspace-language';
import { ProviderMark } from './ModelPicker';

type Integrations = WorkspaceProviderState & { connections: ProviderConnection[] };

const setup = {
  Gemini: { name: 'Gemini', url: 'https://aistudio.google.com/apikey' },
  ChatGPT: { name: 'ChatGPT (OpenAI API)', url: 'https://platform.openai.com/api-keys' },
  Claude: { name: 'Claude', url: 'https://console.anthropic.com/settings/keys' },
};
const errors: Record<string, string> = {
  invalid_provider_key: 'The provider rejected this key. Check that it is valid and can read model details.',
  provider_model_inaccessible: 'This key cannot access the workspace’s default model.',
  integration_changed: 'This key changed in another session. Reopen Integrations and try again.',
  provider_rate_limited: 'The provider reached a limit. Check your plan or try again later.',
  sign_in_required: 'Your session has ended. Sign in again to manage your keys.',
  rate_limited: 'Too many attempts. Wait a minute before trying again.',
};

export function ProviderIntegrations({ onProviderState }: { onProviderState: (state: WorkspaceProviderState) => void }) {
  const t = useCopy();
  const [connections, setConnections] = useState<ProviderConnection[]>();
  const [reload, setReload] = useState(0);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState<KeyProvider>();
  useEffect(() => {
    const controller = new AbortController();
    void workspaceRequest<Integrations>('/integrations', 'GET', undefined, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setConnections(data.connections); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [reload]);
  if (!connections) return error ? <div className="account-status">
    <p role="alert">{t('Integrations could not be loaded.')}</p>
    <button type="button" className="workspace-action" onClick={() => { setError(false); setReload((value) => value + 1); }}>{t('Retry')}</button>
  </div> : <p role="status" className="account-status">{t('Loading integrations…')}</p>;

  function update(result: Integrations) {
    setConnections(result.connections);
    onProviderState(result);
  }
  return <>
    <p className="personalization-note">{t('Requests use your provider account and may incur charges. A ChatGPT subscription is billed separately from OpenAI API usage.')}</p>
    <div className="integration-list">
      {connections.map((row) => <IntegrationCard key={row.provider} row={row} onUpdate={update}
        locked={saving !== undefined && saving !== row.provider} onBusy={(busy) => setSaving(busy ? row.provider : undefined)} />)}
    </div>
  </>;
}

function IntegrationCard({ row, onUpdate, locked, onBusy }: {
  row: ProviderConnection;
  onUpdate: (data: Integrations) => void;
  locked: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const t = useCopy();
  const [editing, setEditing] = useState(false);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const entry = setup[row.provider];
  const icon = models.find(({ name }) => name === row.provider);
  const keyLabel = `${entry.name} ${t('API key')}`;

  async function change(method: 'PUT' | 'DELETE') {
    if (locked || busy) return;
    setBusy(true);
    onBusy(true);
    setError('');
    setFeedback('');
    try {
      const result = await workspaceRequest<Integrations>(`/integrations/${row.provider}`, method,
        method === 'PUT' ? { key: key.trim() } : undefined);
      onUpdate(result);
      setKey('');
      setEditing(false);
      setFeedback(method === 'PUT' ? 'API key saved.' : 'API key removed.');
    } catch (error) {
      const code = error instanceof WorkspaceRequestError ? error.code : '';
      setError(errors[code] ?? 'The integration could not be updated. Try again.');
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && key.trim()) void change('PUT');
  }

  return <section className="integration-card" aria-label={entry.name}>
    <div className="integration-heading">
      {icon && <ProviderMark model={icon} />}
      <div><h3>{entry.name}</h3><p>{row.model}</p></div>
      <span className={`integration-status ${row.connected ? 'connected' : ''}`}>{t(row.connected ? 'Key saved' : 'No key saved')}</span>
    </div>
    <div className="integration-actions">
      <button type="button" className="workspace-action" disabled={locked || busy} onClick={() => { setEditing(true); setError(''); setFeedback(''); }}>
        {t(row.connected ? 'Replace key' : 'Add API key')}
      </button>
      {row.connected && <button type="button" className="workspace-action" disabled={locked || busy} onClick={() => void change('DELETE')}>{t('Remove key')}</button>}
      <a href={entry.url} target="_blank" rel="noopener noreferrer">{t('Get an API key')} <ExternalLink size={13} aria-hidden="true" /></a>
    </div>
    {editing && <form className="integration-form" onSubmit={submit} autoComplete="off">
      <label htmlFor={`api-key-${row.provider}`}>{keyLabel}</label>
      <input id={`api-key-${row.provider}`} type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={512}
        value={key} required disabled={busy} onChange={(event) => setKey(event.currentTarget.value)} />
      <div className="integration-actions">
        <button type="submit" className="workspace-action" disabled={!key.trim() || locked || busy}>{t(busy ? 'Checking key…' : 'Verify and save')}</button>
        <button type="button" className="workspace-action" disabled={busy} onClick={() => { setKey(''); setEditing(false); setError(''); }}>{t('Cancel')}</button>
      </div>
    </form>}
    {error && <p className="account-status" role="alert">{t(error)}</p>}
    {feedback && <p className="account-status" role="status">{t(feedback)}</p>}
  </section>;
}
