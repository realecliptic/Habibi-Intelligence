import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';
import { WEATHER_LOCATIONS_PATH, WEATHER_PATH } from '../src/weather-contract.ts';

test('the weather endpoint requests and validates the Grantham forecast independently of the workspace backend', async (t) => {
  const vite = await createServer({ configFile: false, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  t.after(() => vite.close());
  const { default: worker } = await vite.ssrLoadModule('/src/worker.ts');
  const origin = 'https://intelligence.habibiland.org';
  const open = (headers, method = 'GET', path = WEATHER_PATH) => worker.fetch(new Request(origin + path, { method, headers }), {});
  const session = { Cookie: '__Host-hi-google=' + 'a'.repeat(64) };
  let hits = 0;
  let outage = false;
  let airOutage = false;
  let missingTemperature = false;
  let customLocation = false;
  t.mock.method(globalThis, 'fetch', (input, options) => {
    hits += 1;
    const url = new URL(input);
    assert.equal(options.headers, undefined);
    if (url.pathname === '/v1/search') {
      assert.equal(url.origin, 'https://geocoding-api.open-meteo.com');
      assert.equal(url.searchParams.get('name'), 'London, GB');
      return Promise.resolve(Response.json({ results: [
        { name: 'London', admin1: 'England', admin2: 'Greater London', country: 'United Kingdom', latitude: 51.50853, longitude: -0.12574 },
        { name: 'Broken location', latitude: 101, longitude: 3 },
      ] }));
    }
    assert.equal(url.searchParams.get('timezone'), customLocation ? 'auto' : 'Europe/London');
    assert.equal(url.searchParams.get('latitude'), customLocation ? '51.5085' : '52.91149');
    if (url.pathname === '/v1/air-quality') {
      assert.equal(url.origin, 'https://air-quality-api.open-meteo.com');
      assert.equal(url.searchParams.get('current'), 'european_aqi,pm2_5,pm10');
      if (airOutage) return Promise.reject(new Error('Air quality unavailable'));
      return Promise.resolve(Response.json({ current: { time: '2026-12-05T15:00', european_aqi: 32, pm2_5: 0, pm10: -1 } }));
    }
    assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
    assert.equal(url.searchParams.get('wind_speed_unit'), 'mph');
    assert.ok(url.searchParams.get('current')?.includes('uv_index'));
    assert.ok(url.searchParams.get('daily')?.includes('uv_index_max'));
    if (outage) return Promise.resolve(new Response(null, { status: 429 }));
    return Promise.resolve(Response.json({
      current: { time: '2026-12-05T15:00', temperature_2m: missingTemperature ? null : 0, weather_code: 0, is_day: 0, uv_index: 0 },
      daily: { time: ['2026-12-05', 'bad date'], temperature_2m_max: [6], precipitation_probability_max: [0], uv_index_max: [1.5] },
    }));
  });

  assert.equal((await open()).status, 401);
  assert.equal((await open(session, 'POST')).status, 405);
  assert.equal(hits, 0);
  const valid = await open(session);
  assert.equal(valid.status, 200);
  const result = await valid.json();
  assert.equal(result.current.temperature, 0);
  assert.equal(result.current.isDay, false);
  assert.equal(result.current.humidity, null);
  assert.equal(result.current.uvIndex, 0);
  assert.equal(result.days.length, 1);
  assert.equal(result.days[0].precipitationChance, 0);
  assert.equal(result.days[0].uvMax, 1.5);
  assert.deepEqual(result.airQuality, { time: '2026-12-05T15:00', europeanAqi: 32, pm25: 0, pm10: null });
  assert.equal(hits, 2);
  airOutage = true;
  const partial = await open(session);
  assert.equal(partial.status, 200);
  const partialReport = await partial.json();
  assert.equal(partialReport.current.uvIndex, 0);
  assert.equal(partialReport.airQuality, null);
  outage = true;
  const unavailable = await open(session);
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get('Cache-Control'), 'no-store');
  outage = false;
  missingTemperature = true;
  assert.equal((await open(session)).status, 503);
  missingTemperature = false;
  airOutage = false;
  const hitsBeforeInvalid = hits;
  assert.equal((await open(session, 'GET', WEATHER_PATH + '?lat=91&lon=-0.12574')).status, 400);
  assert.equal((await open(session, 'GET', WEATHER_LOCATIONS_PATH + '?q=L')).status, 400);
  assert.equal(hits, hitsBeforeInvalid);
  const matches = await open(session, 'GET', WEATHER_LOCATIONS_PATH + '?q=London%2C%20UK');
  assert.equal(matches.status, 200);
  assert.deepEqual(await matches.json(), [{ name: 'London', detail: 'Greater London, England, United Kingdom', latitude: 51.50853, longitude: -0.12574 }]);
  customLocation = true;
  assert.equal((await open(session, 'GET', WEATHER_PATH + '?lat=51.50853&lon=-0.12574')).status, 200);
});
