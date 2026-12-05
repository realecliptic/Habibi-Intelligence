import {
  Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun,
  Droplets, Moon, Sun, Sunrise, Sunset, Wind, X,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { GRANTHAM, WEATHER_PATH, WEATHER_REFRESH_MS, type WeatherPreferences, type WeatherReport } from '../weather-contract';

function conditions(code: number | null, isDay = true) {
  switch (code) {
    case 0: return isDay ? { label: 'Sunny', Icon: Sun } : { label: 'Clear', Icon: Moon };
    case 1: return isDay ? { label: 'Mostly sunny', Icon: CloudSun } : { label: 'Mostly clear', Icon: CloudMoon };
    case 2: return { label: 'Partly cloudy', Icon: isDay ? CloudSun : CloudMoon };
    case 3: return { label: 'Overcast', Icon: Cloud };
    case 45: case 48: return { label: 'Fog', Icon: CloudFog };
    case 51: case 53: case 55: return { label: 'Drizzle', Icon: CloudDrizzle };
    case 56: case 57: return { label: 'Freezing drizzle', Icon: CloudDrizzle };
    case 61: case 63: case 65: return { label: 'Rain', Icon: CloudRain };
    case 66: case 67: return { label: 'Freezing rain', Icon: CloudRain };
    case 71: case 73: case 75: case 77: return { label: 'Snow', Icon: CloudSnow };
    case 80: case 81: case 82: return { label: 'Rain showers', Icon: CloudRain };
    case 85: case 86: return { label: 'Snow showers', Icon: CloudSnow };
    case 95: case 96: case 99: return { label: 'Thunderstorms', Icon: CloudLightning };
    default: return { label: 'Conditions unavailable', Icon: Cloud };
  }
}

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
const decimal = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });
const uvBands = [
  { limit: 2, label: 'Low', tone: 'good' }, { limit: 5, label: 'Moderate', tone: 'caution' },
  { limit: 7, label: 'High', tone: 'poor' }, { limit: 10, label: 'Very high', tone: 'poor' },
  { limit: Infinity, label: 'Extreme', tone: 'poor' },
];
const airBands = [
  { limit: 20, label: 'Good', tone: 'good' }, { limit: 40, label: 'Fair', tone: 'good' },
  { limit: 60, label: 'Moderate', tone: 'caution' }, { limit: 80, label: 'Poor', tone: 'poor' },
  { limit: 100, label: 'Very poor', tone: 'poor' }, { limit: Infinity, label: 'Extremely poor', tone: 'poor' },
];

function measure(value: number | null, unit: string) {
  return value === null ? '—' : `${Math.round(value)}${unit}`;
}

function direction(value: number | null) {
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return value === null ? '' : ` ${points[Math.round((((value % 360) + 360) % 360) / 45) % 8]}`;
}

function AirAndUv({ uv, uvMax, air }: { uv: number | null; uvMax: number | null; air: WeatherReport['airQuality'] }) {
  const uvLevel = uv === null ? undefined : uvBands.find(({ limit }) => Math.round(uv) <= limit);
  const aqi = air?.europeanAqi ?? null;
  const airLevel = aqi === null ? undefined : airBands.find(({ limit }) => aqi <= limit);
  return <div className="weather-environment">
    <section className="weather-environment-card" aria-label="UV index">
      <h3><Sun size={14} aria-hidden="true" /> UV index</h3>
      <div className="weather-reading">
        <strong>{uv === null ? '—' : measure(uv, '')}</strong>
        <span data-tone={uvLevel?.tone}>{uvLevel?.label ?? 'Unavailable'}</span>
      </div>
      {uvMax !== null && <p>Today’s peak {decimal.format(uvMax)}</p>}
    </section>
    <section className="weather-environment-card" aria-label="Air quality">
      <h3><Wind size={14} aria-hidden="true" /> Air quality</h3>
      <div className="weather-reading">
        <strong>{measure(aqi, '')}</strong>
        <span data-tone={airLevel?.tone}>{airLevel?.label ?? 'Unavailable'}</span>
      </div>
      {air && <>
        <p>European AQI · <time dateTime={air.time}>{air.time.slice(11)}</time> local</p>
        <p className="weather-particles">
          {air.pm25 !== null && <span>PM₂.₅ {decimal.format(air.pm25)} µg/m³</span>}
          {air.pm10 !== null && <span>PM₁₀ {decimal.format(air.pm10)} µg/m³</span>}
        </p>
      </>}
    </section>
  </div>;
}

export function WeatherWidget({ preferences, onOpen }: { preferences: WeatherPreferences; onOpen: () => void }) {
  const { location, unit } = preferences;
  const { latitude, longitude } = location;
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<WeatherReport>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    let requestedAt = 0;
    async function refresh() {
      if (pending || document.visibilityState === 'hidden' || Date.now() - requestedAt < WEATHER_REFRESH_MS) return;
      pending = true;
      requestedAt = Date.now();
      try {
        const params = latitude === GRANTHAM.latitude && longitude === GRANTHAM.longitude
          ? '' : `?${new URLSearchParams({ lat: latitude.toFixed(5), lon: longitude.toFixed(5) })}`;
        const response = await fetch(WEATHER_PATH + params, { signal: controller.signal });
        if (!response.ok) throw new Error('Weather service unavailable');
        const next: WeatherReport = await response.json();
        if (!Number.isFinite(next.current?.temperature) || !Array.isArray(next.days)) throw new Error('Invalid weather report');
        if (!controller.signal.aborted) { setReport(next); setFailed(false); }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, WEATHER_REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [latitude, longitude, retry]);

  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  const current = report?.current;
  const today = report?.days.find(({ date }) => date === current?.time.slice(0, 10));
  const { label, Icon } = conditions(current?.code ?? null, current?.isDay);
  const symbol = unit === 'fahrenheit' ? '°F' : '°C';
  function temperatureInUnit(value: number | null, showUnit = true) {
    return measure(value !== null && unit === 'fahrenheit' ? value * 9 / 5 + 32 : value, showUnit ? symbol : '°');
  }
  const temperature = current ? temperatureInUnit(current.temperature) : `—${symbol}`;
  const details = current && [
    { label: 'Humidity', value: measure(current.humidity, '%'), Icon: Droplets },
    { label: 'Wind', value: measure(current.windSpeed, ' mph') + (current.windSpeed === null ? '' : direction(current.windDirection)), Icon: Wind },
    { label: 'Gusts', value: measure(current.windGusts, ' mph'), Icon: Wind },
    { label: 'Precipitation', value: current.precipitation === null ? '—' : `${current.precipitation} mm`, Icon: CloudRain },
    { label: 'Sunrise', value: today?.sunrise?.slice(11) ?? '—', Icon: Sunrise },
    { label: 'Sunset', value: today?.sunset?.slice(11) ?? '—', Icon: Sunset },
  ];

  return <div className="weather-wrap" ref={root}
    onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <button className="live-clock weather-trigger" type="button" ref={trigger} aria-expanded={open}
      aria-controls={open ? panelId : undefined} aria-label={current ? `${location.name} weather, ${temperature}, ${label}` : `${location.name} weather`}
      title={current ? `${location.name} · ${label} · ${temperature}` : `${location.name} weather`} onClick={() => {
        if (!open) onOpen();
        setOpen(!open);
      }}>
      <Icon size={14} aria-hidden="true" /><span>{temperature}</span>
    </button>
    {open && <section className="weather-panel" id={panelId} aria-labelledby={`${panelId}-heading`}>
      <header className="weather-heading">
        <div><h2 id={`${panelId}-heading`}>{location.name}</h2>{location.detail && <p>{location.detail}</p>}</div>
        <button type="button" className="weather-close" aria-label="Close weather" onClick={close}><X size={17} aria-hidden="true" /></button>
      </header>
      {current && details ? <>
        <div className="weather-current">
          <Icon className="weather-current-icon" size={38} strokeWidth={1.5} aria-hidden="true" />
          <span className="weather-temperature">{temperature}</span>
          <div><strong>{label}</strong><p>Feels like {temperatureInUnit(current.feelsLike)}</p></div>
        </div>
        <dl className="weather-details">
          {details.map(({ label: name, value, Icon: MetricIcon }) => <div key={name}>
            <dt><MetricIcon size={14} aria-hidden="true" />{name}</dt><dd>{value}</dd>
          </div>)}
        </dl>
        <AirAndUv uv={current.uvIndex ?? null} uvMax={today?.uvMax ?? null} air={report.airQuality ?? null} />
        {report.days.length > 0 && <div className="weather-forecast">
          <h3>Forecast</h3>
          <ul>{report.days.map((day) => {
            const { label: summary, Icon: DayIcon } = conditions(day.code);
            return <li key={day.date} title={summary}>
              <span>{day === today ? 'Today' : weekday.format(new Date(day.date))}</span>
              <DayIcon size={18} role="img" aria-label={summary} />
              <span className="weather-range" aria-label={`High ${temperatureInUnit(day.high)}, low ${temperatureInUnit(day.low)}`}>
                <strong>{temperatureInUnit(day.high, false)}</strong> {temperatureInUnit(day.low, false)}
              </span>
              <small aria-label={`${measure(day.precipitationChance, '%')} chance of precipitation`}><Droplets size={12} aria-hidden="true" />{measure(day.precipitationChance, '%')}</small>
            </li>;
          })}</ul>
        </div>}
      </> : <p className="weather-status" role="status">{failed ? 'Weather is temporarily unavailable.' : 'Loading weather…'}</p>}
      {failed && <div className="weather-status" role="status">
        {current && <span>Showing the last available report.</span>}
        <button type="button" className="workspace-action" onClick={() => { setFailed(false); setRetry((value) => value + 1); }}>Retry</button>
      </div>}
      <footer className="weather-footer">
        <span><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>
          {report?.airQuality && <> · <a href="https://atmosphere.copernicus.eu/air-quality" target="_blank" rel="noreferrer">Copernicus CAMS</a></>}
        </span>
        {current && <time dateTime={current.time}>As of {current.time.slice(11)} local time</time>}
      </footer>
    </section>}
  </div>;
}
