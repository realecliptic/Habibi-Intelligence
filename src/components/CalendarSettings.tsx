import { useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, CircleAlert, ExternalLink, RefreshCw } from '../icons';
import { CALENDAR_PATH, CALENDAR_PROVIDERS, type CalendarConnection, type CalendarEntry, type CalendarLevel } from '../calendar-contract';
import { models } from '../design';
import { WorkspaceRequestError, workspaceRequest } from '../useWorkspace';
import type { SaveProvider } from '../workspace-contract';
import { GoogleCalendarMark } from './CalendarCards';
import { useCalendarText } from './calendar-text';
import './calendar.css';

const reason = (error: unknown) => new WorkspaceRequestError(error instanceof WorkspaceRequestError ? error.code : 'calendar_unavailable').message;
const levels: { id: CalendarLevel; name: string; detail: string }[] = [
  { id: 'read', name: 'Read only', detail: 'See your calendars and events, and find free time.' },
  { id: 'edit', name: 'Read and edit', detail: 'Also add, change and delete events. You approve every change first.' },
];
const outcomes: Record<string, string> = {
  connected: 'Google Calendar is connected.', cancelled: 'Cancelled. Nothing was connected.',
  missing: 'Google didn’t give all the permissions needed. Connect again and leave every box ticked.',
  failed: 'Google Calendar could not be connected. Try again.',
};
const statusOf = (connection?: CalendarConnection) => connection?.status === 'connected' ? 'Connected' : connection?.status === 'reconnect' ? 'Connect again' : 'Not connected';

function useConnection() {
  const [connection, setConnection] = useState<CalendarConnection>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void workspaceRequest<CalendarConnection>(CALENDAR_PATH, 'GET', undefined, controller.signal).then(setConnection)
      .catch((failure) => { if (!controller.signal.aborted) setError(reason(failure)); });
    return () => controller.abort();
  }, []);
  return { connection, setConnection, error, setError };
}

/** The entry in Integrations. */
export function CalendarIntegration({ onOpen }: { onOpen: () => void }) {
  const { t } = useCalendarText();
  const { connection } = useConnection();
  return <button type="button" className="integration-card calendar-entry" onClick={onOpen}>
    <GoogleCalendarMark size={32} />
    <span><strong>Google Calendar</strong><small>{t('See and plan your events in chat.')}</small></span>
    {connection && <span className={`integration-status ${connection.status === 'connected' ? 'connected' : ''}`}>{t(statusOf(connection))}</span>}
    <ChevronRight size={16} aria-hidden="true" />
  </button>;
}

export function CalendarSettings({ result, available, onBack }: { result?: string; available: readonly SaveProvider[]; onBack?: () => void }) {
  const text = useCalendarText();
  const { t } = text;
  const { connection, setConnection, error, setError } = useConnection();
  const [level, setLevel] = useState<CalendarLevel>('edit');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(result ? outcomes[result] ?? '' : '');
  const [asking, setAsking] = useState(false);
  const question = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (asking) question.current?.focus(); }, [asking]);
  const connected = connection?.status === 'connected';
  const linked = connection && connection.status !== 'disconnected';
  const current = linked ? connection.level! : undefined;

  async function act(name: string, run: () => Promise<void>) {
    if (busy) return;
    setBusy(name);
    setError('');
    setNotice('');
    try { await run(); } catch (failure) { setError(reason(failure)); } finally { setBusy(''); }
  }
  const connect = (wanted: CalendarLevel) => act('connect', async () => {
    const { url } = await workspaceRequest<{ url: string }>(CALENDAR_PATH + '/connect', 'POST', { level: wanted, acknowledged: true });
    window.location.assign(url);
    // The page is about to change, so the buttons stay off for a moment.
    await new Promise((resolve) => setTimeout(resolve, 4000));
  });
  const save = (changes: object) => act('save', async () => { setConnection(await workspaceRequest<CalendarConnection>(CALENDAR_PATH, 'PATCH', changes)); });
  const refresh = () => act('refresh', async () => { setConnection(await workspaceRequest<CalendarConnection>(CALENDAR_PATH + '/refresh', 'POST', {})); });
  const disconnect = () => act('disconnect', async () => {
    const { revoked } = await workspaceRequest<{ revoked: boolean }>(CALENDAR_PATH, 'DELETE');
    setConnection({ status: 'disconnected' });
    setAsking(false);
    setAgreed(false);
    setNotice(revoked ? 'Google Calendar is disconnected.' : 'Disconnected here, but Google didn’t confirm it. Remove Habibi Intelligence in your Google Account.');
  });

  const labels = (entry: CalendarEntry) => [entry.primary && 'Primary', entry.shared && 'Shared', entry.limited ? 'Only busy times' : current === 'edit' && !entry.writable && 'Read only'].filter((label) => typeof label === 'string');
  const writable = connection?.calendars?.filter((entry) => entry.enabled && entry.writable) ?? [];

  return <div className="calendar-settings">
    {onBack && <button type="button" className="calendar-back" onClick={onBack}><ChevronLeft size={15} aria-hidden="true" />{t('Integrations')}</button>}
    <header>
      <GoogleCalendarMark size={44} />
      <div><h2>Google Calendar</h2><p>{linked ? <bdi>{connection.email}</bdi> : t('See and plan your events in chat.')}</p></div>
      {connection && <span className={`integration-status ${connected ? 'connected' : ''}`}>{t(statusOf(connection))}</span>}
    </header>
    {notice && <p className="calendar-notice" role="status" data-good={result === 'connected' && notice === outcomes.connected || undefined}>{t(notice)}</p>}
    {(error || connection?.problem || connection?.status === 'reconnect') && <p className="calendar-alert" role="alert"><CircleAlert size={15} aria-hidden="true" />
      {t(error || new WorkspaceRequestError(connection?.problem ?? 'calendar_reconnect').message)}</p>}
    {!connection && !error && <p role="status">{t('Loading integrations…')}</p>}

    {connected && <div className="calendar-sync">
      {connection.lastSync && <span>{t('Last updated {time}').replace('{time}', text.moment(connection.lastSync))}</span>}
      <button type="button" className="workspace-action" disabled={Boolean(busy)} onClick={() => void refresh()}><RefreshCw size={14} aria-hidden="true" className={busy === 'refresh' ? 'is-spinning' : undefined} />{t('Refresh')}</button>
    </div>}

    {connected && connection.calendars && <section aria-labelledby="calendar-list">
      <h3 id="calendar-list">{t('Calendars')}</h3>
      <table className="calendar-table">
        <thead><tr><th scope="col"><span className="visually-hidden">{t('Calendar')}</span></th><th scope="col">{t('Show')}</th><th scope="col">{t('AI access')}</th></tr></thead>
        <tbody>{connection.calendars.map((entry) => <tr key={entry.id}>
          <th scope="row"><i style={{ background: entry.hex }} aria-hidden="true" /><span><strong>{entry.name}</strong>{labels(entry).length > 0 && <small>{labels(entry).map((label) => t(label)).join(' · ')}</small>}</span></th>
          <td><input type="checkbox" className="settings-switch" aria-label={`${t('Show')}: ${entry.name}`} checked={entry.enabled} disabled={Boolean(busy)}
            onChange={(event) => void save({ calendars: [{ id: entry.id, enabled: event.currentTarget.checked, ai: false }] })} /></td>
          <td><input type="checkbox" className="settings-switch" aria-label={`${t('AI access')}: ${entry.name}`} checked={entry.ai} disabled={Boolean(busy) || !entry.enabled}
            onChange={(event) => void save({ calendars: [{ id: entry.id, enabled: true, ai: event.currentTarget.checked }] })} /></td>
        </tr>)}</tbody>
      </table>
      {writable.length > 0 && <label className="calendar-default"><span>{t('Add new events to')}</span>
        <select value={connection.defaultCalendar} disabled={Boolean(busy)} onChange={(event) => void save({ defaultCalendar: event.currentTarget.value })}>
          {writable.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>}
    </section>}

    {connected && connection.providers && <section aria-labelledby="calendar-providers">
      <h3 id="calendar-providers">{t('AI providers that can use your calendar')}</h3>
      <p>{t('When a reply needs your calendar, the matching events are sent to the AI provider of that chat. Nothing is sent otherwise.')}</p>
      {CALENDAR_PROVIDERS.filter((name) => available.includes(name) || connection.providers!.includes(name)).map((name) => <label className="calendar-provider" key={name}>
        <span>{models.find((model) => model.name === name)?.label ?? name}<small>{models.find((model) => model.name === name)?.vendor}</small></span>
        <input type="checkbox" className="settings-switch" checked={connection.providers!.includes(name)} disabled={Boolean(busy)}
          onChange={(event) => void save({ providers: event.currentTarget.checked ? [...connection.providers!, name] : connection.providers!.filter((item) => item !== name) })} />
      </label>)}
    </section>}

    {connection && <section aria-labelledby="calendar-permission">
      <h3 id="calendar-permission">{t('Permission')}</h3>
      {connected ? <div className="calendar-levels">{levels.map(({ id, name, detail }) => <div key={id} data-current={id === current || undefined}>
        <span><strong>{t(name)}</strong><small>{t(detail)}</small></span>
        {id === current ? <Check size={17} aria-label={t('Connected')} /> : <button type="button" className="workspace-action" disabled={Boolean(busy)} onClick={() => void connect(id)}>{t('Change')}</button>}
      </div>)}
        {current === 'edit' && <p>{t('Changing to read only first ends the current permission at Google, then asks for the smaller one.')}</p>}
      </div> : <>
        <fieldset className="calendar-choice"><legend className="visually-hidden">{t('Permission')}</legend>
          {levels.map(({ id, name, detail }) => <label key={id}><input type="radio" name="calendar-level" checked={level === id} onChange={() => setLevel(id)} /><span><strong>{t(name)}</strong><small>{t(detail)}</small></span></label>)}</fieldset>
        <label className="calendar-consent"><input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.currentTarget.checked)} />
          <span>{t('I agree that events needed for a reply are sent to the AI provider of that chat. I choose the calendars and providers.')}</span></label>
        <div className="calendar-actions">
          <button type="button" className="workspace-action is-primary" disabled={!agreed || Boolean(busy)} onClick={() => void connect(level)}>{t('Continue with Google')}<ExternalLink size={14} aria-hidden="true" /></button>
          <a href="/privacy">{t('Privacy')}</a>
        </div>
      </>}
    </section>}

    {linked && <section>
      {asking ? <div className="calendar-disconnect" role="group" aria-label={t('Disconnect')}>
        <p ref={question} tabIndex={-1}>{t('This ends the permission at Google and removes event cards and waiting changes from your chats. Your events stay in Google Calendar.')}</p>
        <div className="calendar-actions">
          <button type="button" className="workspace-action" disabled={Boolean(busy)} onClick={() => setAsking(false)}>{t('Cancel')}</button>
          <button type="button" className="workspace-action danger-action" disabled={Boolean(busy)} onClick={() => void disconnect()}>{t('Disconnect')}</button>
        </div>
      </div> : <button type="button" className="workspace-action danger-action" disabled={Boolean(busy)} onClick={() => setAsking(true)}>{t('Disconnect')}</button>}
    </section>}
  </div>;
}
