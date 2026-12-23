import { Check, MapPin, Search } from '../icons';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocationPreferences } from '../location';
import { useCopy } from '../workspace-language';
import { GRANTHAM, isWeatherLocation, WEATHER_LOCATIONS_PATH, type WeatherLocation, type WeatherPreferences } from '../weather-contract';

type WeatherSettingsProps = { preferences: WeatherPreferences; onChange: (value: WeatherPreferences) => void; onLocation?: () => void };
export function WeatherSettings({ preferences, onChange, onLocation }: WeatherSettingsProps) {
  const t = useCopy();
  const { enabled, weather } = useLocationPreferences();
  const request = useRef<AbortController | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<WeatherLocation[]>();
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => () => request.current?.abort(), []);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = query.trim();
    if (term.length < 2) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setStatus('Searching for locations…');
    setResults(undefined);
    try {
      const response = await fetch(`${WEATHER_LOCATIONS_PATH}?${new URLSearchParams({ q: term })}`, { signal: controller.signal });
      if (!response.ok) throw new Error('Location search unavailable');
      const data: unknown = await response.json();
      if (controller.signal.aborted) return;
      const locations = Array.isArray(data) ? data.filter(isWeatherLocation) : [];
      setResults(locations);
      setStatus(locations.length ? `${locations.length} locations found.` : 'No matching locations. Try a different town or city.');
    } catch {
      if (!controller.signal.aborted) setStatus('Location search is temporarily unavailable. Try again shortly.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function select(location: WeatherLocation) {
    onChange({ ...preferences, location });
    setStatus(`Weather location set to ${location.name}.`);
  }

  return <div className="weather-settings">
    <fieldset className="weather-unit-picker">
      <legend>Temperature unit</legend>
      {(['celsius', 'fahrenheit'] as const).map((unit) => <label key={unit}>
        <input type="radio" name="weather-unit" checked={preferences.unit === unit}
          onChange={() => onChange({ ...preferences, unit })} />
        {unit === 'celsius' ? 'Celsius (°C)' : 'Fahrenheit (°F)'}
      </label>)}
    </fieldset>
    {onLocation && <p className="weather-follow">{t(enabled && weather ? 'The weather follows Location Services. The place below is used when your location can’t be found.' : 'Location Services can show the weather where you are.')}{' '}
      <button type="button" className="calendar-back" onClick={onLocation}>{t('Location Services')}</button></p>}
    <div className="setting-row">
      <MapPin size={17} aria-hidden="true" />
      <div className="setting-row-copy"><strong>{preferences.location.name}</strong><small>{preferences.location.detail}</small></div>
      {(preferences.location.latitude !== GRANTHAM.latitude || preferences.location.longitude !== GRANTHAM.longitude) &&
        <button type="button" className="workspace-action" onClick={() => select(GRANTHAM)}>Reset to Grantham</button>}
    </div>
    <form className="weather-location-form" onSubmit={search}>
      <label>Find a town or city<input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
        minLength={2} maxLength={80} placeholder="e.g. London, UK" required /></label>
      <button type="submit" className="workspace-action" disabled={loading || query.trim().length < 2}>
        <Search size={15} aria-hidden="true" /> Search
      </button>
    </form>
    {status && <p className="weather-status" role="status">{status}</p>}
    {results && results.length > 0 && <ul className="weather-location-results" aria-label="Matching locations">
      {results.map((location) => {
        const selected = location.latitude === preferences.location.latitude && location.longitude === preferences.location.longitude;
        return <li key={`${location.name}/${location.latitude}/${location.longitude}`}><button type="button" aria-pressed={selected}
          onClick={() => select(location)}>
          <span><strong>{location.name}</strong><small>{location.detail}</small></span>{selected && <Check size={17} aria-hidden="true" />}
        </button></li>;
      })}
    </ul>}
    <small className="weather-location-credit">Location search by <a href="https://open-meteo.com/en/docs/geocoding-api" target="_blank" rel="noreferrer">Open-Meteo</a> and <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a>.</small>
  </div>;
}
