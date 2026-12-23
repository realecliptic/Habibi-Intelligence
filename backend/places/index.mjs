import { randomUUID } from 'node:crypto';
import { LOCATION_ANSWER_PATH, LOCATION_WAIT, MAX_RADIUS, PLACE_CATEGORIES, PLACES_PATH } from '../../src/location-contract.ts';
import { enforceRequestLimit, WorkspaceError } from '../storage.mjs';
import { createAreas } from './areas.mjs';
import { googlePlaces } from './google.mjs';
import { openStreetMap } from './osm.mjs';
import { createPlaceSearch, takeAllowance } from './search.mjs';
import { createPlacesSession } from './tools.mjs';

const fail = (status, code) => { throw new WorkspaceError(status, code); };
const PROBLEMS = ['off', 'denied', 'unavailable', 'timeout'];

export function validZone(value) {
  try { return typeof value === 'string' && value.length <= 60 && new Intl.DateTimeFormat('en', { timeZone: value }) && value; } catch { return false; }
}

/** What a device says about itself with a message. A position is never part of it. Without it the page is too old to show places. */
export function locationHint(value) {
  if (!value || typeof value !== 'object') return;
  const { around, weather, web, unit, radius, timeZone } = value;
  return { around: around === true, weather: weather === true, web: web === true, unit: unit === 'kilometres' ? 'kilometres' : 'miles', timeZone: validZone(timeZone) || 'Europe/London',
    radius: Number.isFinite(radius) && radius >= 200 && radius <= MAX_RADIUS ? radius : 8047 };
}

function position(value) {
  const { latitude, longitude, approximate, label } = value ?? {};
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) fail(400, 'invalid_body');
  return { latitude, longitude, approximate: approximate === true, ...(typeof label === 'string' && label.trim() && { label: label.replace(/[\x00-\x1f\x7f]/gu, ' ').trim().slice(0, 100) }) };
}

/** Repeats a saved search for its cards. Nothing about the places was kept, so they are fetched again. */
function savedSearch({ what, category, near, radius, filters, sort, limit }) {
  const plain = (text, max) => typeof text === 'string' && text.length > 0 && text.length <= max;
  if (!plain(what, 100) || (near !== undefined && !plain(near, 80)) || !Number.isFinite(radius) || radius < 100 || radius > MAX_RADIUS || !filters || typeof filters !== 'object' ||
      !['best', 'nearest', 'rating'].includes(sort) || !Number.isSafeInteger(limit) || limit < 1 || limit > 10) fail(400, 'invalid_body');
  return { what, ...(PLACE_CATEGORIES.includes(category) && { category }), ...(near && { near }), radius, filters, sort, limit };
}

/** A temporary chat keeps nothing here, so its last search comes along with the question. */
export function temporaryHint(value) {
  const hint = locationHint(value);
  if (!hint) return;
  const { search, ids, provider } = value?.previous ?? {};
  if (!search || !Array.isArray(ids) || ids.length > 10 || !ids.every((id) => typeof id === 'string' && id.length <= 300)) return hint;
  try { return { ...hint, previous: { search: savedSearch(search), ids, provider: provider === 'google' ? 'google' : 'osm' } }; } catch { return hint; }
}

export function createPlaces(db, config, { google = config.key && googlePlaces(config), osm = openStreetMap(), areas = createAreas(), patience = LOCATION_WAIT } = {}) {
  const find = createPlaceSearch(db, { google, osm });
  const waiting = new Map();

  /** Asks the device that sent the message for its position. The answer is used for this reply and then forgotten. */
  function ask(owner, event, signal) {
    let answer;
    return () => answer ??= new Promise((resolve) => {
      const id = randomUUID();
      const finish = (value) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
        waiting.delete(id);
        resolve(value);
      };
      const stop = () => finish({ problem: 'unavailable' });
      const timer = setTimeout(() => finish({ problem: 'timeout' }), patience);
      signal.addEventListener('abort', stop, { once: true });
      waiting.set(id, { owner, finish });
      event({ type: 'location', id });
    });
  }

  return {
    support: { ratings: Boolean(google), ...(config.mapKey && { mapKey: config.mapKey }) },
    ask, areas,
    session: ({ owner, event, ...options }) => createPlacesSession({ ...options, find, areas, locate: ask(owner, event, options.signal) }),
    /** The name of the member's town for a web search about local events. */
    async town(owner, event, signal) {
      const answer = await ask(owner, event, signal)();
      return answer.problem ? undefined : answer.label ?? areas.nameOf(answer, signal);
    },
    async route({ owner, subject }, method, path, body) {
      if (method !== 'POST') fail(405, 'method_not_allowed');
      if (path === LOCATION_ANSWER_PATH) {
        const request = waiting.get(body.id);
        if (!request || request.owner !== owner) fail(404, 'location_request_missing');
        request.finish(PROBLEMS.includes(body.problem) ? { problem: body.problem } : position(body));
        return { received: true };
      }
      if (path === PLACES_PATH + '/areas') {
        enforceRequestLimit(db, 'areas:' + subject, 30);
        if (typeof body.query !== 'string' || body.query.length > 80) fail(400, 'invalid_body');
        try { return { areas: (await areas.find(body.query)).slice(0, 6).map(({ timeZone: _, ...area }) => area) }; } catch { fail(424, 'places_unavailable'); }
      }
      if (path === PLACES_PATH + '/repeat') {
        const search = savedSearch(body.search ?? {});
        const ids = Array.isArray(body.ids) && body.ids.length <= 10 && body.ids.every((id) => typeof id === 'string' && id.length <= 300) ? body.ids : fail(400, 'invalid_body');
        try {
          const area = search.near ? (await areas.find(search.near))[0] : undefined;
          const centre = search.near ? area : position(body.position);
          const { places, provider, limited } = await find(subject, { search, centre, zone: area?.timeZone ?? (validZone(body.timeZone) || 'Europe/London'), ids: body.exact === false ? undefined : ids });
          return { places, provider, ...(limited && { limited }) };
        } catch (error) {
          if (error instanceof WorkspaceError) throw error;
          fail(424, 'places_unavailable');
        }
      }
      if (path === PLACES_PATH + '/photo') {
        if (!google || !/^places\/[\w-]{1,300}\/photos\/[\w-]{1,1000}$/u.test(body.name ?? '')) fail(400, 'invalid_body');
        enforceRequestLimit(db, 'place-photo:' + subject, 20);
        if (!takeAllowance(db, 'photo', subject)) return { url: null };
        try { return { url: await google.photo(body.name) }; } catch { return { url: null }; }
      }
      return fail(404, 'route_not_found');
    },
  };
}
