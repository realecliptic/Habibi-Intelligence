const TIMEOUT = 6000;
const KEEP = 24 * 60 * 60 * 1000;
const POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/iu;
const OUTCODE = /^[A-Z]{1,2}\d[A-Z\d]?$/iu;

export const areaEndpoints = { towns: 'https://geocoding-api.open-meteo.com/v1/search', postcodes: 'https://api.postcodes.io', forecast: 'https://api.open-meteo.com/v1/forecast' };

/** Turns names into places on the map and back. Uses the town search the weather already has, and postcodes.io for UK postcodes. */
export function createAreas(endpoints = areaEndpoints) {
  const kept = new Map();
  async function read(url, signal) {
    const known = kept.get(url);
    if (known && known.until > Date.now()) return known.data;
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)].filter(Boolean)) });
    if (response.status === 404) { await response.body?.cancel(); return null; }
    if (!response.ok) { await response.body?.cancel(); throw new Error('Area lookup failed'); }
    const data = await response.json();
    if (kept.size > 200) kept.delete(kept.keys().next().value);
    kept.set(url, { data, until: Date.now() + KEEP });
    return data;
  }

  async function postcode(value, signal) {
    const { result } = await read(`${endpoints.postcodes}/${POSTCODE.test(value) ? 'postcodes' : 'outcodes'}/${encodeURIComponent(value.replace(/\s/gu, ''))}`, signal) ?? {};
    if (!Number.isFinite(result?.latitude) || !Number.isFinite(result?.longitude)) return [];
    const district = [result.admin_district].flat()[0] ?? '';
    return [{ name: result.postcode ?? result.outcode, detail: [district, 'United Kingdom'].filter(Boolean).join(', '), latitude: result.latitude, longitude: result.longitude, timeZone: 'Europe/London' }];
  }

  async function find(query, signal) {
    const value = String(query ?? '').replace(/\s+/gu, ' ').trim().slice(0, 80);
    if (value.length < 2) return [];
    if (POSTCODE.test(value) || OUTCODE.test(value)) return postcode(value, signal);
    const [name, ...hints] = value.split(',').map((part) => part.trim()).filter(Boolean);
    const { results } = await read(endpoints.towns + '?' + new URLSearchParams({ name, count: '10', language: 'en' }), signal) ?? {};
    const rows = (Array.isArray(results) ? results : []).flatMap((row) => typeof row?.name === 'string' && Number.isFinite(row.latitude) && Number.isFinite(row.longitude) ? [{
      name: row.name.slice(0, 100), detail: [...new Set([row.admin2, row.admin1, row.country].filter((part) => typeof part === 'string' && part && part !== row.name))].join(', ').slice(0, 160),
      latitude: row.latitude, longitude: row.longitude, timeZone: row.timezone, country: row.country_code,
    }] : []);
    const wanted = hints.map((hint) => hint.toLowerCase().replace(/^(?:uk|u\.k\.|gb|great britain)$/u, 'united kingdom').replace(/^(?:usa?|u\.s\.a?\.?)$/u, 'united states'));
    const matching = wanted.length ? rows.filter((row) => wanted.every((hint) => row.detail.toLowerCase().includes(hint))) : rows;
    // The workspace is in the UK, so a British town comes before a larger one of the same name. The card names the area either way.
    return [...matching.filter((row) => row.country === 'GB'), ...matching.filter((row) => row.country !== 'GB')].map(({ country: _, ...row }) => row);
  }

  return {
    find,
    /** The town around a position in the UK, or its district in the countryside. The position is rounded to about a kilometre first. */
    async nameOf({ latitude, longitude }, signal) {
      try {
        const { result } = await read(`${endpoints.postcodes}/postcodes?` + new URLSearchParams({ lon: longitude.toFixed(2), lat: latitude.toFixed(2), widesearch: 'true' }), signal) ?? {};
        const nearest = (Array.isArray(result) ? result : []).toSorted((a, b) => a.distance - b.distance)[0];
        // Parts of a city come as “Leeds (Leeds)”.
        return nearest?.bua?.replace(/\s*\([^)]*\)$/u, '') || nearest?.admin_district || undefined;
      } catch { signal?.throwIfAborted(); return undefined; }
    },
    async weather({ latitude, longitude }, signal) {
      const data = await read(endpoints.forecast + '?' + new URLSearchParams({ latitude: latitude.toFixed(2), longitude: longitude.toFixed(2), timezone: 'auto', forecast_days: '4', wind_speed_unit: 'mph',
        current: 'temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' }), signal);
      kept.clear();
      return data;
    },
  };
}
