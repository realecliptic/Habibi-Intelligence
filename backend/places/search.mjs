import { distanceBetween } from '../../src/location-contract.ts';
import { enforceRequestLimit } from '../storage.mjs';
import { isOpen, openingState, weekMinute } from './hours.mjs';

/** Google's free allowance is 1,000 of each kind a month. A day here ends at midnight UTC and Google's at midnight Pacific time, so some room stays free. */
export const PLACE_LIMITS = { daily: 30, monthly: 930, personDaily: 15 };

export function takeAllowance(db, kind, subject, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const used = db.prepare(`SELECT coalesce(sum(count), 0) AS month, coalesce(sum(CASE WHEN day = $day THEN count END), 0) AS today,
    coalesce(sum(CASE WHEN day = $day AND subject = $subject THEN count END), 0) AS person FROM place_usage WHERE kind = $kind AND day >= $since`)
    .get({ day, subject, kind, since: new Date(now.getTime() - 31 * 86_400_000).toISOString().slice(0, 10) });
  if (used.month >= PLACE_LIMITS.monthly || used.today >= PLACE_LIMITS.daily || used.person >= PLACE_LIMITS.personDaily) return false;
  // Counted before the request, and kept when it fails: Google may still have charged it.
  db.prepare('INSERT INTO place_usage VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET count = count + 1').run(day, kind, subject);
  return true;
}

export const prunePlaces = (db) => db.prepare('DELETE FROM place_usage WHERE day < ?').run(new Date(Date.now() - 62 * 86_400_000).toISOString().slice(0, 10));

const localNow = (place, zone, now) => place.offset !== undefined ? new Date(now + place.offset * 60_000).toISOString().slice(0, 16)
  : new Date(now).toLocaleString('sv-SE', { timeZone: zone }).slice(0, 16).replace(' ', 'T');

/** Keeps only places whose data shows that they qualify. A missing value never counts as a match. */
export function applyFilters(places, filters, zone, now = Date.now()) {
  return places.filter((place) => {
    const time = localNow(place, zone, now);
    if (filters.minRating && !(place.rating >= filters.minRating)) return false;
    if (filters.minReviews && !(place.reviews >= filters.minReviews)) return false;
    if (filters.maxPrice && !(place.price <= filters.maxPrice)) return false;
    if (filters.maxPerPerson && !(place.priceRange?.to <= filters.maxPerPerson)) return false;
    if (filters.accessible && !place.accessible) return false;
    if (filters.openNow && !(place.periods && isOpen(place.periods, weekMinute(time)))) return false;
    if (filters.openAt && !(place.periods && isOpen(place.periods, weekMinute(filters.openAt)))) return false;
    if (filters.openUntil) {
      const day = (filters.openAt ?? time).slice(0, 10);
      const [last, start] = [weekMinute(`${day}T${filters.openUntil}`) - 1, weekMinute(filters.openAt ?? time)];
      const until = last < start ? last + 1440 : last;
      if (!place.periods) return false;
      for (let minute = start; minute < until; minute += 15) if (!isOpen(place.periods, minute % 10_080)) return false;
      if (!isOpen(place.periods, until % 10_080)) return false;
    }
    return true;
  });
}

/** A 4.9 from three people says less than a 4.6 from eight hundred, so few reviews pull a rating towards the usual 4.0. */
const confidence = ({ rating, reviews }) => rating === undefined ? 0 : (rating * reviews + 4 * 30) / (reviews + 30);

export function rank(places, sort) {
  const far = (place) => place.distance ?? 0;
  if (sort === 'nearest') return places.toSorted((a, b) => far(a) - far(b));
  if (sort === 'rating') return places.toSorted((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.reviews ?? 0) - (a.reviews ?? 0));
  // Within half a kilometre the distance hardly matters, and after that a little.
  return places.toSorted((a, b) => (confidence(b) - Math.log2(1 + far(b) / 500) * .06) - (confidence(a) - Math.log2(1 + far(a) / 500) * .06));
}

export function withoutDuplicates(places) {
  const plain = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return places.filter((place, index) => !places.slice(0, index).some((other) => other.id === place.id ||
    (plain(other.name) === plain(place.name) && distanceBetween(other, place) < 60)));
}

const view = ({ periods, offset, ...place }, zone, now) => ({ ...place,
  ...(periods && { open: openingState(periods, weekMinute(localNow({ offset }, zone, now))) }) });

/** Finds places, checks every requirement against the source's own data, and reports how much was looked at. */
export function createPlaceSearch(db, { google, osm }) {
  const limits = Boolean(google);
  return async function findPlaces(subject, { search, centre, zone, language = 'en-GB', ids }, signal) {
    enforceRequestLimit(db, 'places:' + subject, 8);
    let provider = 'osm';
    let limited = limits ? undefined : 'unconfigured';
    let found;
    if (google) {
      if (takeAllowance(db, 'search', subject)) {
        try {
          found = await google.search({ search, centre, language }, signal);
          provider = 'google';
        } catch (error) {
          signal?.throwIfAborted();
          if (!error.limited) throw error;
        }
      }
      if (!found) limited = 'allowance';
    }
    found ??= await osm.search({ search, centre, language: language.slice(0, 2) }, signal);
    const near = withoutDuplicates(found).map((place) => centre ? { ...place, distance: Math.round(distanceBetween(centre, place)) } : place)
      .filter((place) => !centre || place.distance <= search.radius);
    const now = Date.now();
    const matching = rank(applyFilters(near, search.filters, zone, now), search.sort);
    const kept = ids && provider === (/^(?:node|way|relation)\//u.test(ids[0] ?? '') ? 'osm' : 'google') ? matching.filter(({ id }) => ids.includes(id)) : matching;
    return { provider, limited, checked: near.length, matched: kept.length, places: kept.slice(0, search.limit).map((place) => view(place, zone, now)) };
  };
}
