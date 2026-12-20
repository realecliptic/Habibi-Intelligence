import { Search } from 'lucide-react';
import { useState } from 'react';
import { WEB_SEARCH_LIMIT_MAX, type WebSearchAnalytics } from '../web-search-contract';
import { workspaceRequest } from '../useWorkspace';

const fields = [
  ['accountDaily', 'Daily searches per account'],
  ['workspaceDaily', 'Daily searches across the workspace'],
  ['workspaceMonthly', 'Monthly searches across the workspace'],
] as const;

export function WebSearchAdmin({ analytics }: { analytics: WebSearchAnalytics }) {
  const [saved, setSaved] = useState(analytics);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<'saved' | 'error'>();

  return <section className="admin-analytics" aria-labelledby="web-search-admin-title">
    <h3 id="web-search-admin-title"><Search size={18} aria-hidden="true" /> Web search</h3>
    <p>{saved.today} of {saved.workspaceDaily} searches used today · {saved.month} of {saved.workspaceMonthly} used this month</p>
    <p>Web Search and Compare share these limits. Each lookup counts as one search. Daily limits reset at midnight UTC. Monthly limits reset at midnight UTC on the first day of each month.</p>
    {!saved.configured && <p role="status">Web search is currently disabled on the backend.</p>}
    {(!saved.accountDaily || !saved.workspaceDaily || !saved.workspaceMonthly) && <p role="status">Web searches are paused.</p>}
    <form className="image-admin-form" onSubmit={async (event) => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      setBusy(true);
      setStatus(undefined);
      try {
        setSaved(await workspaceRequest<WebSearchAnalytics>('/admin/web-search', 'PUT', {
          accountDaily: Number(values.get('accountDaily')),
          workspaceDaily: Number(values.get('workspaceDaily')),
          workspaceMonthly: Number(values.get('workspaceMonthly')),
        }));
        setStatus('saved');
      } catch { setStatus('error'); }
      finally { setBusy(false); }
    }}>
      {fields.map(([key, label]) => <label key={key}>{label}
        <input name={key} type="number" min={0} max={WEB_SEARCH_LIMIT_MAX[key]} step={1} required
          disabled={busy} defaultValue={saved[key]} />
      </label>)}
      <p>Set any limit to zero to pause web searches.</p>
      <button className="workspace-action is-primary" disabled={busy}>{busy ? 'Saving…' : 'Save search limits'}</button>
      {status === 'saved' && <p role="status">Search limits saved.</p>}
      {status === 'error' && <p role="alert">Search limits could not be saved.</p>}
    </form>
  </section>;
}
