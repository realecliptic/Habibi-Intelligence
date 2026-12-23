import { useEffect, useState, type FormEvent } from 'react';
import { Check, ChevronLeft, ChevronRight, CircleAlert, MapPin, Search } from '../icons';
import { deviceEnvironment } from '../device-experience';
import { clearLocation, locate, permissionState, updateLocation, useLocationPreferences, type Position } from '../location';
import { metresIn, NAVIGATION_APPS, PLACES_PATH, RADIUS_CHOICES, type KnownLocation, type LocationMode, type LocationPreferences, type NavigationApp } from '../location-contract';
import { WorkspaceRequestError, workspaceRequest } from '../useWorkspace';
import { useCopy } from '../workspace-language';
import { locationProblems, usePlaceText } from './PlaceCards';
import './calendar.css';
import './places.css';

const modes: { id: LocationMode; name: string; detail: string }[] = [
  { id: 'approximate', name: 'Approximate', detail: 'Your area, taken from your internet connection. It can be a town or more off.' },
  { id: 'precise', name: 'Precise', detail: 'From this device, for exact distances. Your browser asks you first.' },
  { id: 'manual', name: 'A place you choose', detail: 'A city, town or postcode. This device isn’t asked for its location.' },
];
const uses: { key: 'recommendations' | 'weather' | 'webSearch'; name: string; detail: string }[] = [
  { key: 'recommendations', name: 'Local recommendations', detail: 'Restaurants, shops and other places near you.' },
  { key: 'weather', name: 'Weather', detail: 'The weather where you are, here and in chats.' },
  { key: 'webSearch', name: 'Web searches', detail: 'Adds the name of your town to searches about local events. Nothing more precise.' },
];
const states = { granted: 'Allowed', denied: 'Denied', prompt: 'Not requested', unsupported: 'Not supported', unknown: 'Unable to determine' };

function howToChange() {
  const { appleMobile, system } = deviceEnvironment();
  return appleMobile ? 'To change it on iPhone or iPad, open Settings → Privacy & Security → Location Services → Safari Websites.'
    : system === 'Android' ? 'To change it on Android, open the site settings in your browser, or hold the app’s icon and open App info → Permissions.'
      : 'To change it, open the site settings next to your browser’s address bar and choose Location.';
}

/** The entry in Privacy. */
export function LocationEntry({ onOpen }: { onOpen: () => void }) {
  const t = useCopy();
  const { enabled } = useLocationPreferences();
  return <button type="button" className="integration-card calendar-entry location-entry" onClick={onOpen}>
    <MapPin size={22} aria-hidden="true" />
    <span><strong>{t('Location Services')}</strong><small>{t('Find places near you and choose how your location is used.')}</small></span>
    <span className={`integration-status ${enabled ? 'connected' : ''}`}>{t(enabled ? 'On' : 'Off')}</span>
    <ChevronRight size={16} aria-hidden="true" />
  </button>;
}

export function LocationSettings({ ratings, onBack }: { ratings: boolean; onBack?: () => void }) {
  const t = useCopy();
  const { distance } = usePlaceText();
  const preferences = useLocationPreferences();
  const { enabled, mode, manual, unit, radius, navigation } = preferences;
  const [cleared, setCleared] = useState(false);
  const choices = RADIUS_CHOICES[unit].map((value) => value * metresIn(unit));
  const nearest = choices.reduce((best, value) => Math.abs(value - radius) < Math.abs(best - radius) ? value : best);
  function save(change: Partial<LocationPreferences>) { setCleared(false); updateLocation(change); }

  return <div className="calendar-settings location-settings">
    {onBack && <button type="button" className="calendar-back" onClick={onBack}><ChevronLeft size={15} aria-hidden="true" />{t('Privacy')}</button>}
    <header><div><h2>{t('Location Services')}</h2><p>{t('Off until you turn them on. Naming a town or postcode in a chat always works, and always comes first.')}</p></div></header>

    <section>
      <label className="calendar-provider"><span>{t('Location Services')}<small>{t('Lets Habibi Intelligence find out where you are when a question needs it.')}</small></span>
        <input type="checkbox" className="settings-switch" checked={enabled} onChange={(event) => save({ enabled: event.currentTarget.checked })} /></label>
    </section>

    {enabled && <section aria-labelledby="location-mode">
      <h3 id="location-mode">{t('How your location is found')}</h3>
      <fieldset className="calendar-choice"><legend className="visually-hidden">{t('How your location is found')}</legend>
        {modes.map(({ id, name, detail }) => <label key={id}><input type="radio" name="location-mode" checked={mode === id} onChange={() => save({ mode: id })} /><span><strong>{t(name)}</strong><small>{t(detail)}</small></span></label>)}</fieldset>
      {mode === 'manual' ? <ChoosePlace key="manual" chosen={manual} onChoose={(place) => save({ manual: place })} /> : <CheckLocation key={mode} precise={mode === 'precise'} />}
    </section>}

    {enabled && <section aria-labelledby="location-uses">
      <h3 id="location-uses">{t('Use my location for')}</h3>
      {uses.map(({ key, name, detail }) => <label className="calendar-provider" key={key}><span>{t(name)}<small>{t(detail)}</small></span>
        <input type="checkbox" className="settings-switch" checked={preferences[key]} onChange={(event) => save({ [key]: event.currentTarget.checked })} /></label>)}
    </section>}

    <section aria-labelledby="location-distances">
      <h3 id="location-distances">{t('Distances and directions')}</h3>
      <label className="calendar-default"><span>{t('Distance unit')}</span>
        <select value={unit} onChange={(event) => {
          const next = event.currentTarget.value as LocationPreferences['unit'];
          save({ unit: next, radius: RADIUS_CHOICES[next][choices.indexOf(nearest)] * metresIn(next) });
        }}><option value="miles">{t('Miles')}</option><option value="kilometres">{t('Kilometres')}</option></select></label>
      <label className="calendar-default"><span>{t('Search within')}</span>
        <select value={nearest} onChange={(event) => save({ radius: Number(event.currentTarget.value) })}>{choices.map((value) => <option key={value} value={value}>{distance(value, unit)}</option>)}</select></label>
      <label className="calendar-default"><span>{t('Open directions in')}</span>
        <select value={navigation} onChange={(event) => save({ navigation: event.currentTarget.value as NavigationApp })}>
          {Object.entries(NAVIGATION_APPS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
    </section>

    <section aria-labelledby="location-privacy">
      <h3 id="location-privacy">{t('Your privacy')}</h3>
      <ul className="location-promises">
        <li>{t('Your location is used for one question at a time. It isn’t followed in the background and no history is kept.')}</li>
        <li>{t('AI providers never get your position. They only learn how many places were found.')}</li>
        <li>{t(ratings ? 'Google gets your search and the area around you, rounded to about 100 metres. It doesn’t get your name or account.' : 'OpenStreetMap gets your search and the area around you, rounded to about 100 metres. It doesn’t get your name or account.')}</li>
        <li>{t('Shared chats show the text of a reply, but not its place cards or your location.')}</li>
      </ul>
      <div className="calendar-actions">
        <button type="button" className="workspace-action" onClick={() => { clearLocation(); setCleared(true); }}>{t('Clear saved location')}</button>
        <a href="/privacy#location">{t('Privacy Policy')}</a>
      </div>
      {cleared && <p role="status">{t('The saved place and your last position are deleted from this device.')}</p>}
    </section>
  </div>;
}

function CheckLocation({ precise }: { precise: boolean }) {
  const t = useCopy();
  const [permission, setPermission] = useState<Awaited<ReturnType<typeof permissionState>>>();
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Position>();
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!precise) return;
    let closed = false;
    let status: PermissionStatus | undefined;
    const refresh = () => void permissionState().then((state) => { if (!closed) setPermission(state); });
    refresh();
    void navigator.permissions?.query({ name: 'geolocation' }).then((value) => { if (!closed) { status = value; value.addEventListener('change', refresh); } }).catch(() => undefined);
    window.addEventListener('focus', refresh);
    return () => { closed = true; status?.removeEventListener('change', refresh); window.removeEventListener('focus', refresh); };
  }, [precise]);
  async function check() {
    setBusy(true);
    setProblem('');
    setFound(undefined);
    const answer = await locate(true);
    if ('problem' in answer) setProblem(locationProblems[answer.problem]); else setFound(answer);
    if (precise) setPermission(await permissionState());
    setBusy(false);
  }
  return <div className="location-check">
    {precise && permission && <p><span>{t('Browser permission')}</span><strong data-state={permission}>{t(states[permission])}</strong></p>}
    <button type="button" className="workspace-action" disabled={busy} onClick={() => void check()}>{t(busy ? 'Using your location…' : 'Check my location')}</button>
    {found && <p role="status"><span><Check size={15} aria-hidden="true" />{found.label ? t('Your area: {place}').replace('{place}', found.label) : t(found.approximate ? 'Your area was found.' : 'Your precise location was found.')}</span></p>}
    {problem && <p className="calendar-alert" role="alert"><CircleAlert size={15} aria-hidden="true" />{t(problem)}</p>}
    {precise && <p><small>{t(howToChange())}</small></p>}
  </div>;
}

function ChoosePlace({ chosen, onChoose }: { chosen?: KnownLocation; onChoose: (place: KnownLocation) => void }) {
  const t = useCopy();
  const [query, setQuery] = useState('');
  const [areas, setAreas] = useState<KnownLocation[]>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function search(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    try { setAreas((await workspaceRequest<{ areas: KnownLocation[] }>(PLACES_PATH + '/areas', 'POST', { query: query.trim() })).areas); }
    catch (error) { setAreas(undefined); setProblem(new WorkspaceRequestError(error instanceof WorkspaceRequestError ? error.code : 'places_unavailable').message); }
    finally { setBusy(false); }
  }
  return <div className="location-check">
    {chosen && <p className="location-chosen"><MapPin size={17} aria-hidden="true" /><span><strong>{chosen.name}</strong><small>{chosen.detail}</small></span></p>}
    <form className="location-search" onSubmit={(event) => void search(event)}>
      <input type="search" aria-label={t('City, town or postcode')} placeholder={t('City, town or postcode')} value={query} minLength={2} maxLength={80} required autoComplete="off" onChange={(event) => setQuery(event.currentTarget.value)} />
      <button type="submit" className="workspace-action" disabled={busy || query.trim().length < 2}><Search size={15} aria-hidden="true" />{t('Search')}</button>
    </form>
    {problem && <p className="calendar-alert" role="alert"><CircleAlert size={15} aria-hidden="true" />{t(problem)}</p>}
    {areas && (areas.length ? <ul className="location-areas">{areas.map((area) => <li key={`${area.latitude}/${area.longitude}/${area.name}`}>
      <button type="button" onClick={() => { onChoose({ name: area.name, detail: area.detail, latitude: area.latitude, longitude: area.longitude }); setAreas(undefined); setQuery(''); }}><strong>{area.name}</strong><small>{area.detail}</small></button></li>)}</ul>
      : <p role="status">{t('No matching place. Check the spelling, or add the country after a comma.')}</p>)}
  </div>;
}
