import { setTimeout as wait } from 'node:timers/promises';
import { distanceBetween } from '../../src/location-contract.ts';
import { readOpeningHours } from './hours.mjs';

const AGENT = 'HabibiIntelligence/1 (+https://intelligence.habibiland.org)';
const TIMEOUT = 8000;
const GAP = 1100;
const KEEP = 60 * 60 * 1000;
const TAGS = { restaurant: 'amenity=restaurant', cafe: 'amenity=cafe', pub: 'amenity=pub', fast_food: 'amenity=fast_food', bakery: 'shop=bakery', supermarket: 'shop=supermarket',
  convenience_store: 'shop=convenience', electronics: 'shop=electronics', clothes: 'shop=clothes', shopping_centre: 'shop=mall', pharmacy: 'amenity=pharmacy', hospital: 'amenity=hospital',
  doctor: 'amenity=doctors', dentist: 'amenity=dentist', cash_machine: 'amenity=atm', bank: 'amenity=bank', post_office: 'amenity=post_office', petrol_station: 'amenity=fuel',
  ev_charging: 'amenity=charging_station', car_park: 'amenity=parking', train_station: 'railway=station', bus_station: 'amenity=bus_station', library: 'amenity=library', museum: 'tourism=museum',
  attraction: 'tourism=attraction', park: 'leisure=park', cinema: 'amenity=cinema', gym: 'leisure=fitness_centre', sports_court: 'leisure=pitch', swimming_pool: 'leisure=swimming_pool',
  hotel: 'tourism=hotel', school: 'amenity=school', place_of_worship: 'amenity=place_of_worship' };
/** Words that say nothing beyond the category, so the search doesn't look for them in names. */
const PLAIN = /^(?:(?:good|best|nice|great|cheap|nearest|closest|local|open|places? to eat|somewhere to eat|the|an?|some)\s+)*(?:restaurants?|caf[eé]s?|coffee shops?|pubs?|bars?|fast food|takeaways?|baker(?:y|ies)|supermarkets?|convenience stores?|electronics(?: (?:shops?|stores?))?|cloth(?:es|ing)(?: (?:shops?|stores?))?|shopping (?:centres?|malls?)|pharmac(?:y|ies)|chemists?|hospitals?|doctors?|gps?|dentists?|cash ?(?:machines?|points?)|atms?|banks?|post offices?|(?:petrol|fuel|gas) stations?|(?:ev )?charg(?:ers?|ing(?: points?| stations?)?)|car parks?|parking|(?:train|railway|bus) stations?|librar(?:y|ies)|museums?|(?:tourist )?attractions?|places to visit|parks?|cinemas?|gyms?|(?:swimming )?pools?|hotels?|schools?|places? of worship)$/iu;

const text = (value, limit = 300) => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f\s]+/gu, ' ').trim().slice(0, limit) : '';
const website = (value) => { try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href.slice(0, 500) : undefined; } catch { return undefined; } };

function readPlace(entry) {
  const [latitude, longitude] = [Number(entry.lat), Number(entry.lon)];
  const tags = entry.extratags ?? {};
  const kind = text(entry.type, 60).replaceAll('_', ' ');
  const name = text(entry.name, 160) || kind[0]?.toUpperCase() + kind.slice(1);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !name || !/^(?:node|way|relation)$/u.test(entry.osm_type)) return [];
  const { house_number: number, road, town, city, village, postcode } = entry.address ?? {};
  const periods = readOpeningHours(tags.opening_hours);
  return [{
    id: `${entry.osm_type}/${entry.osm_id}`, provider: 'osm', name, category: text(tags.cuisine, 60).split(';')[0].replaceAll('_', ' ') || (tags.sport ? text(tags.sport, 60).replaceAll('_', ' ').split(';')[0] + ' ' + kind : kind),
    address: [[number, road].filter(Boolean).join(' '), town ?? city ?? village, postcode].filter(Boolean).join(', '), latitude, longitude,
    ...(periods && { periods }), ...(!periods && tags.opening_hours && { hours: [text(tags.opening_hours, 200)] }),
    ...(text(tags.phone ?? tags['contact:phone'], 40) && { phone: text(tags.phone ?? tags['contact:phone'], 40).split(';')[0] }),
    ...(website(tags.website ?? tags['contact:website']) && { website: website(tags.website ?? tags['contact:website']) }),
    ...(['yes', 'no'].includes(tags.wheelchair) && { accessible: tags.wheelchair === 'yes' }),
    link: `https://www.openstreetmap.org/${entry.osm_type}/${entry.osm_id}`,
  }];
}

/** OpenStreetMap through its public search. One request a second for the whole workspace, results kept for an hour, as its usage policy asks. */
export function openStreetMap({ endpoint = 'https://nominatim.openstreetmap.org', gap = GAP } = {}) {
  const kept = new Map();
  let queue = Promise.resolve();
  function ask(params, signal) {
    const url = endpoint + '/search?' + new URLSearchParams(params);
    const known = kept.get(url);
    if (known && known.until > Date.now()) return known.rows;
    const turn = queue.then(async () => {
      signal?.throwIfAborted();
      const response = await fetch(url, { headers: { 'User-Agent': AGENT }, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)].filter(Boolean)) });
      if (!response.ok) { await response.body?.cancel(); throw new Error('OpenStreetMap request failed'); }
      const rows = await response.json();
      if (kept.size > 200) kept.delete(kept.keys().next().value);
      kept.set(url, { rows, until: Date.now() + KEEP });
      return rows;
    });
    queue = turn.then(() => wait(gap), () => wait(gap));
    return turn;
  }
  return {
    async search({ search, centre, language }, signal) {
      if (!centre) return [];
      const { what, category, radius } = search;
      const tag = TAGS[category];
      const plain = tag && PLAIN.test(what.trim());
      const words = tag ? what.toLowerCase().split(/[^\p{L}]+/u).filter((word) => word.length > 3 && !PLAIN.test(word)) : [];
      const found = new Map();
      // The answer holds at most 40 places in no useful order, so start close and widen only when there is too little.
      for (const reach of [...new Set([Math.min(radius, 2500), radius])]) {
        const [height, width] = [reach / 111_320, reach / (111_320 * Math.max(.05, Math.cos(centre.latitude * Math.PI / 180)))];
        const rows = await ask({ format: 'jsonv2', q: tag ? `[${tag}]` : what, bounded: '1', limit: '40', extratags: '1', addressdetails: '1', 'accept-language': language,
          viewbox: [centre.longitude - width, centre.latitude + height, centre.longitude + width, centre.latitude - height].map((value) => value.toFixed(3)).join(',') }, signal);
        for (const row of Array.isArray(rows) ? rows : []) {
          const about = [row.name, row.extratags?.cuisine, row.extratags?.sport, row.extratags?.brand, row.extratags?.diet].join(' ').toLowerCase().replaceAll('_', ' ');
          if (tag && !plain && words.length && !words.some((word) => about.includes(word.replace(/s$/u, '')))) continue;
          for (const place of readPlace(row)) found.set(place.id, place);
        }
        if ([...found.values()].filter((place) => distanceBetween(centre, place) <= reach).length >= 8) break;
      }
      return [...found.values()];
    },
  };
}
