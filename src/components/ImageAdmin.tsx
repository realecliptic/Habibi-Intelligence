import { Images } from 'lucide-react';
import { useState } from 'react';
import { WORKERS_NEURON_BUDGET, type ImageSettings, type ImageAnalytics } from '../flux-contract';
import { workspaceRequest } from '../useWorkspace';

const limits = [['daily', 'Daily images per Personal account'], ['guestDaily', 'Daily images across the Guest workspace'],
  ['sharedDaily', 'Daily images across both workspaces']] as const;

export function ImageAdmin({ images, onSaved }: { images: ImageAnalytics; onSaved: (state: ImageSettings) => void }) {
  const [settings, setSettings] = useState(images);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <section className="admin-analytics" aria-labelledby="image-analytics-title">
    <h3 id="image-analytics-title"><Images size={18} aria-hidden="true" /> Image generation</h3>
    <p>{images.today} requests today, including {images.guestToday} from guests. {images.month} requests and {images.failed} failures this month.</p>
    <p>Images used about {images.neurons} of today’s AI credits (neurons). All AI use has spent {images.sharedNeurons} of the {WORKERS_NEURON_BUDGET} daily budget, which resets at midnight UTC.</p>
    {!images.configured && <p role="status">The backend needs free-plan verification and an enabled FLUX relay before it can generate images.</p>}
    <form className="image-admin-form" onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      setError('');
      try {
        const { personal, guest, daily, guestDaily, sharedDaily } = settings;
        onSaved(await workspaceRequest<ImageSettings>('/admin/images', 'PUT', { personal, guest, daily, guestDaily, sharedDaily }));
      } catch { setError('Image settings could not be saved.'); }
      finally { setBusy(false); }
    }}>
      <label><input type="checkbox" checked={settings.personal} disabled={busy}
        onChange={(event) => setSettings({ ...settings, personal: event.target.checked })} /> Enable for Personal workspaces</label>
      <label><input type="checkbox" checked={settings.guest} disabled={busy}
        onChange={(event) => setSettings({ ...settings, guest: event.target.checked })} /> Enable for Guest workspace</label>
      {limits.map(([key, label]) => <label key={key}>{label}<input type="number" min={0} max={100} step={1} required
        disabled={busy} value={settings[key]} onChange={(event) => setSettings({ ...settings, [key]: Number(event.target.value) })} /></label>)}
      <button className="workspace-action is-primary" disabled={busy}>Save image settings</button>
      {error && <p role="alert">{error}</p>}
    </form>
  </section>;
}
