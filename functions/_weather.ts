import { GRANTHAM, isWeatherLocation, WEATHER_REFRESH_MS, type WeatherReport } from '../src/weather-contract';

const forecastParams = {
  wind_speed_unit: 'mph', forecast_days: '4',
  current: 'temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,uv_index',
  daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max',
};

function numeric(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function nonNegative(value: unknown): number | null {
  const number = numeric(value);
  return number !== null && number >= 0 ? number : null;
}

function localTime(value: unknown): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(value) ? value : null;
}

function readForecast(input: unknown): Omit<WeatherReport, 'airQuality'> | null {
  if (!input || typeof input !== 'object') return null;
  const { current, daily } = input as { current?: Record<string, unknown>; daily?: Record<string, unknown> };
  const time = localTime(current?.time);
  const temperature = numeric(current?.temperature_2m);
  if (!current || !time || temperature === null) return null;

  const dayValue = (field: string, index: number): unknown => {
    const series = daily?.[field];
    return Array.isArray(series) ? series[index] : undefined;
  };
  const dates: unknown[] = Array.isArray(daily?.time) ? daily.time.slice(0, 4) : [];
  const days = dates.flatMap((date, index) => {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(date) || !Number.isFinite(Date.parse(date))) return [];
    return [{
      date, code: numeric(dayValue('weather_code', index)), high: numeric(dayValue('temperature_2m_max', index)),
      low: numeric(dayValue('temperature_2m_min', index)), precipitationChance: numeric(dayValue('precipitation_probability_max', index)),
      sunrise: localTime(dayValue('sunrise', index)), sunset: localTime(dayValue('sunset', index)),
      uvMax: nonNegative(dayValue('uv_index_max', index)),
    }];
  });

  return {
    current: {
      time, temperature, feelsLike: numeric(current.apparent_temperature), humidity: numeric(current.relative_humidity_2m),
      code: numeric(current.weather_code), isDay: current.is_day !== 0, windSpeed: numeric(current.wind_speed_10m),
      windDirection: numeric(current.wind_direction_10m), windGusts: numeric(current.wind_gusts_10m),
      precipitation: numeric(current.precipitation),
      uvIndex: nonNegative(current.uv_index),
    },
    days,
  };
}

function readAirQuality(input: unknown): WeatherReport['airQuality'] {
  if (!input || typeof input !== 'object') return null;
  const { current } = input as { current?: Record<string, unknown> };
  const time = localTime(current?.time);
  if (!time || !current) return null;
  const europeanAqi = nonNegative(current.european_aqi);
  const pm25 = nonNegative(current.pm2_5);
  const pm10 = nonNegative(current.pm10);
  if (europeanAqi === null && pm25 === null && pm10 === null) return null;
  return { time, europeanAqi, pm25, pm10 };
}

async function readOpenMeteo(url: URL): Promise<unknown> {
  const options = {
    signal: AbortSignal.timeout(4500),
    cf: { cacheEverything: true, cacheTtlByStatus: { '200': WEATHER_REFRESH_MS / 1000, '400-599': 0 } },
  };
  try {
    const upstream = await fetch(url, options);
    return upstream.ok ? await upstream.json() : null;
  } catch {
    // Weather is optional while the workspace continues to run normally.
    return null;
  }
}

export async function workspaceWeather(params: URLSearchParams): Promise<Response> {
  const lat = params.get('lat');
  const lon = params.get('lon');
  const coordinates = /^-?\d{1,3}(?:\.\d{1,6})?$/u;
  if ((lat !== null || lon !== null) && (!lat || !lon || !coordinates.test(lat) || !coordinates.test(lon) ||
      Math.abs(Number(lat)) > 90 || Math.abs(Number(lon)) > 180)) {
    return Response.json({ error: 'invalid_location' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }
  const location = {
    latitude: lat === null ? String(GRANTHAM.latitude) : Number(lat).toFixed(4),
    longitude: lon === null ? String(GRANTHAM.longitude) : Number(lon).toFixed(4),
    timezone: lat === null ? 'Europe/London' : 'auto',
  };
  const forecastUrl = new URL('https://api.open-meteo.com/v1/forecast');
  forecastUrl.search = new URLSearchParams({ ...location, ...forecastParams }).toString();
  const airQualityUrl = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
  airQualityUrl.search = new URLSearchParams({ ...location, forecast_days: '1', current: 'european_aqi,pm2_5,pm10' }).toString();
  const [weatherData, airData] = await Promise.all([readOpenMeteo(forecastUrl), readOpenMeteo(airQualityUrl)]);
  const forecast = readForecast(weatherData);
  if (forecast) {
    return Response.json({ ...forecast, airQuality: readAirQuality(airData) }, {
      headers: { 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff' },
    });
  }
  return Response.json({ error: 'weather_unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}

export async function findWeatherLocations(params: URLSearchParams): Promise<Response> {
  const name = (params.get('q') ?? '').trim().replace(/\s+/gu, ' ').replace(/,\s*(?:uk|u\.k\.)$/iu, ', GB');
  if (name.length < 2 || name.length > 80) {
    return Response.json({ error: 'invalid_location_query' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search = new URLSearchParams({ name, count: '6', language: 'en' }).toString();
  const data = await readOpenMeteo(url);
  if (!data || typeof data !== 'object') {
    return Response.json({ error: 'location_search_unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const { results } = data as { results?: unknown };
  const rows: unknown[] = Array.isArray(results) ? results.slice(0, 6) : [];
  const locations = rows.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const { name: city, latitude, longitude, admin1, admin2, country } = row as Record<string, unknown>;
    const detail = [...new Set([admin2, admin1, country].filter((part) => typeof part === 'string' && part && part !== city))].join(', ');
    const candidate = { name: city, detail, latitude, longitude };
    return isWeatherLocation(candidate) ? [candidate] : [];
  });
  return Response.json(locations, { headers: { 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff' } });
}
