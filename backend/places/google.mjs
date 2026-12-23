import { MAX_RADIUS } from '../../src/location-contract.ts';

const TIMEOUT = 8000;
/** Every field costs. These belong to one price level (Enterprise) together with the rating, so nothing here raises it further. */
const FIELDS = ['id', 'displayName', 'primaryTypeDisplayName', 'shortFormattedAddress', 'formattedAddress', 'location', 'businessStatus', 'googleMapsUri', 'utcOffsetMinutes',
  'accessibilityOptions', 'photos', 'rating', 'userRatingCount', 'priceLevel', 'priceRange', 'currentOpeningHours', 'regularOpeningHours', 'nationalPhoneNumber', 'websiteUri'];
const PRICES = ['PRICE_LEVEL_FREE', 'PRICE_LEVEL_INEXPENSIVE', 'PRICE_LEVEL_MODERATE', 'PRICE_LEVEL_EXPENSIVE', 'PRICE_LEVEL_VERY_EXPENSIVE'];
const TYPES = { restaurant: 'restaurant', cafe: 'cafe', pub: 'pub', fast_food: 'fast_food_restaurant', bakery: 'bakery', supermarket: 'supermarket', convenience_store: 'convenience_store',
  electronics: 'electronics_store', clothes: 'clothing_store', shopping_centre: 'shopping_mall', pharmacy: 'pharmacy', hospital: 'hospital', doctor: 'doctor', dentist: 'dentist',
  cash_machine: 'atm', bank: 'bank', post_office: 'post_office', petrol_station: 'gas_station', ev_charging: 'electric_vehicle_charging_station', car_park: 'parking',
  train_station: 'train_station', bus_station: 'bus_station', library: 'library', museum: 'museum', attraction: 'tourist_attraction', park: 'park', cinema: 'movie_theater', gym: 'gym',
  swimming_pool: 'swimming_pool', hotel: 'lodging', school: 'school' };

/** Both keys are optional. The server key searches and stays on the Pi. The map key is public, so it may only draw maps on this site. */
export function configuredPlaces(env) {
  const key = /^AIza[\w-]{35}$/u;
  const { GOOGLE_PLACES_KEY: server, GOOGLE_MAPS_BROWSER_KEY: browser } = env;
  if ((server && !key.test(server)) || (browser && !key.test(browser)) || (server && server === browser)) {
    console.warn(JSON.stringify({ event: 'places_configuration_invalid' }));
    return {};
  }
  return { key: server, mapKey: server && browser };
}

const text = (value, limit = 300) => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f\s]+/gu, ' ').trim().slice(0, limit) : '';
const secure = (value, hosts) => {
  try {
    const url = new URL(value);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && (!hosts || hosts.test(url.hostname))) return url.href.slice(0, 1000);
  } catch { /* Not an address. */ }
};
const money = (value) => value?.units === undefined ? undefined : Number(value.units);

function readPlace(entry) {
  const { latitude, longitude } = entry.location ?? {};
  if (!text(entry.id) || !text(entry.displayName?.text) || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
  if (entry.businessStatus && entry.businessStatus !== 'OPERATIONAL') return [];
  const moment = (point) => point && { day: point.day, minutes: (point.hour ?? 0) * 60 + (point.minute ?? 0) };
  const periods = (entry.currentOpeningHours?.periods ?? entry.regularOpeningHours?.periods)?.map(({ open, close }) => ({ open: moment(open), close: moment(close) ?? null }));
  const photo = entry.photos?.find(({ name }) => /^places\/[\w-]+\/photos\/[\w-]+$/u.test(name ?? ''));
  const author = photo?.authorAttributions?.[0];
  const price = PRICES.indexOf(entry.priceLevel);
  const range = entry.priceRange && { from: money(entry.priceRange.startPrice), to: money(entry.priceRange.endPrice),
    currency: text(entry.priceRange.startPrice?.currencyCode ?? entry.priceRange.endPrice?.currencyCode, 3) };
  return [{
    id: entry.id, provider: 'google', name: text(entry.displayName.text, 160), category: text(entry.primaryTypeDisplayName?.text, 80),
    address: text(entry.shortFormattedAddress ?? entry.formattedAddress), latitude, longitude,
    ...(typeof entry.rating === 'number' && entry.userRatingCount > 0 && { rating: entry.rating, reviews: entry.userRatingCount }),
    ...(price >= 0 && { price }), ...(range?.currency && (range.from !== undefined || range.to !== undefined) && { priceRange: range }),
    ...(periods?.length && { periods, offset: entry.utcOffsetMinutes ?? 0 }),
    ...(entry.currentOpeningHours?.weekdayDescriptions?.length === 7 && { hours: entry.currentOpeningHours.weekdayDescriptions.map((line) => text(line, 120)) }),
    ...(text(entry.nationalPhoneNumber, 40) && { phone: text(entry.nationalPhoneNumber, 40) }), ...(secure(entry.websiteUri) && { website: secure(entry.websiteUri) }),
    ...(entry.accessibilityOptions?.wheelchairAccessibleEntrance !== undefined && { accessible: entry.accessibilityOptions.wheelchairAccessibleEntrance }),
    link: secure(entry.googleMapsUri, /(?:^|\.)google\.com$/u) ?? 'https://www.google.com/maps/place/?' + new URLSearchParams({ q: 'place_id:' + entry.id }),
    ...(photo && { photo: { name: photo.name, ...(text(author?.displayName, 80) && { author: text(author.displayName, 80) }),
      ...(author?.uri && secure(author.uri.replace(/^\/\//u, 'https://'), /(?:^|\.)google\.com$/u) && { authorLink: secure(author.uri.replace(/^\/\//u, 'https://')) }) } }),
  }];
}

export function googlePlaces({ key, endpoint = 'https://places.googleapis.com/v1' }) {
  async function request(url, options, signal) {
    const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)].filter(Boolean)) });
    if (!response.ok) {
      console.warn(JSON.stringify({ event: 'places_request_failed', status: response.status }));
      await response.body?.cancel();
      throw Object.assign(new Error('Places request failed'), { limited: response.status === 429 });
    }
    return response.json();
  }
  return {
    /** The position is rounded to about 100 metres. Exact distances are worked out here. */
    async search({ search, centre, language }, signal) {
      const { what, category, near, radius, filters, sort } = search;
      const type = TYPES[category];
      const round = (value) => Math.round(value * 1000) / 1000;
      const reach = Math.min(MAX_RADIUS, radius) * 1.05 + 100;
      const [height, width] = centre ? [reach / 111_320, reach / (111_320 * Math.max(.05, Math.cos(centre.latitude * Math.PI / 180)))] : [];
      const { places } = await request(endpoint + '/places:searchText', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELDS.map((field) => 'places.' + field).join(',') },
        body: JSON.stringify({
          textQuery: near && !centre ? `${what} near ${near}` : what, pageSize: 20, languageCode: language, regionCode: 'GB',
          ...(centre && { locationRestriction: { rectangle: { low: { latitude: round(centre.latitude - height), longitude: round(centre.longitude - width) },
            high: { latitude: round(centre.latitude + height), longitude: round(centre.longitude + width) } } } }),
          ...(type && { includedType: type }), ...(sort === 'nearest' && type && centre && { rankPreference: 'DISTANCE' }),
          // Google rounds up to the next half star, which would leave out places that qualify.
          ...(filters.minRating && { minRating: Math.floor(filters.minRating * 2) / 2 }), ...(filters.openNow && { openNow: true }),
          ...(filters.maxPrice && { priceLevels: PRICES.slice(1, filters.maxPrice + 1) }),
        }),
      }, signal);
      return (Array.isArray(places) ? places : []).flatMap(readPlace);
    },
    async photo(name, signal) {
      const { photoUri } = await request(`${endpoint}/${name}/media?maxWidthPx=640&skipHttpRedirect=true`, { headers: { 'X-Goog-Api-Key': key } }, signal);
      const url = secure(photoUri, /^lh\d\.googleusercontent\.com$/u);
      if (!url) throw new Error('Unexpected photo address');
      return url;
    },
  };
}
