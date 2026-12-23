import { createServer } from 'node:http';

export const placesKey = 'AIza' + 'S'.repeat(35);
export const mapKey = 'AIza' + 'M'.repeat(35);
/** Invented places around a simulated member in Grantham. */
export const member = { latitude: 52.9112, longitude: -0.6421 };
const every = (open, close) => Array.from({ length: 7 }, (_, day) => ({ open: { day, hour: open, minute: 0 }, close: { day: close > 23 ? (day + 1) % 7 : day, hour: close % 24, minute: 0 } }));
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const clock = (hour) => `${hour % 12 || 12} ${hour % 24 < 12 ? 'AM' : 'PM'}`;

function business(id, name, north, east, { rating, reviews, price, range, hours = [0, 24], type = 'Restaurant', phone, website, accessible, photo, status = 'OPERATIONAL', address } = {}) {
  const always = hours?.[0] === 0 && hours[1] === 24;
  return {
    id, displayName: { text: name, languageCode: 'en' }, primaryTypeDisplayName: { text: type }, shortFormattedAddress: address ?? `${id.length + 3} Example Street, Grantham`, businessStatus: status,
    location: { latitude: member.latitude + north / 111_320, longitude: member.longitude + east / (111_320 * Math.cos(member.latitude * Math.PI / 180)) },
    googleMapsUri: 'https://maps.google.com/?cid=1', utcOffsetMinutes: 0,
    ...(rating && { rating, userRatingCount: reviews }), ...(price && { priceLevel: ['', 'PRICE_LEVEL_INEXPENSIVE', 'PRICE_LEVEL_MODERATE', 'PRICE_LEVEL_EXPENSIVE'][price] }),
    ...(range && { priceRange: { startPrice: { currencyCode: 'GBP', units: String(range[0]) }, endPrice: { currencyCode: 'GBP', units: String(range[1]) } } }),
    ...(hours && { currentOpeningHours: { periods: always ? [{ open: { day: 0, hour: 0, minute: 0 } }] : every(...hours),
      weekdayDescriptions: DAYS.map((day) => `${day}: ${always ? 'Open 24 hours' : `${clock(hours[0])} – ${clock(hours[1])}`}`) } }),
    ...(phone && { nationalPhoneNumber: phone }), ...(website && { websiteUri: website }), ...(accessible !== undefined && { accessibilityOptions: { wheelchairAccessibleEntrance: accessible } }),
    ...(photo && { photos: [{ name: `places/${id}/photos/${photo}`, authorAttributions: [{ displayName: 'Example Photographer', uri: '//maps.google.com/maps/contrib/1' }] }] }),
  };
}

export const businesses = [
  business('aurora', 'Trattoria Aurora', 420, 310, { rating: 4.7, reviews: 812, price: 2, range: [15, 30], hours: [8, 26], type: 'Italian restaurant', phone: '01632 960001', website: 'https://aurora.example/', accessible: true, photo: 'p1', address: '12 Example Street, Grantham' }),
  business('lucky', 'Lucky Three Pizza', 200, -150, { rating: 4.9, reviews: 3, price: 1, range: [5, 12], hours: [0, 24], type: 'Pizza restaurant', photo: 'p2', address: '3 Sample Lane, Grantham' }),
  business('olive', 'The Olive Yard', -900, 700, { rating: 4.6, reviews: 1249, price: 3, range: [35, 60], hours: [8, 26], type: 'Italian restaurant', phone: '01632 960002', website: 'https://olive.example/', accessible: false, photo: 'p3', address: '40 Market Example, Grantham' }),
  business('corner', 'Corner Pasta Bar', 1500, -1100, { rating: 4.5, reviews: 96, price: 1, range: [8, 14], hours: [8, 26], type: 'Italian restaurant', phone: '01632 960003', website: 'https://corner.example/', photo: 'p4', address: '7 Station Example, Grantham' }),
  business('grill', 'Smoky Example Grill', 300, 200, { rating: 4.1, reviews: 540, price: 2, hours: [8, 26], type: 'Grill', accessible: true }),
  business('quiet', 'Quiet Table', 100, 90, { price: 2, hours: null }),
  business('gone', 'Closed Forever Bistro', 50, 50, { rating: 5, reviews: 900, status: 'CLOSED_PERMANENTLY' }),
  business('auroratwo', 'Trattoria Aurora', 425, 312, { rating: 4.7, reviews: 812 }),
  business('distant', 'Far Away Ristorante', 30_000, 0, { rating: 5, reviews: 2000, hours: [0, 24] }),
];

const pitch = (id, name, lat, lon, tags, type = 'pitch') => ({ osm_type: 'way', osm_id: id, lat: String(lat), lon: String(lon), type, name, address: { road: 'Example Road', town: 'Grantham', postcode: 'NG31 6AA' }, extratags: tags });
export const mapped = [
  pitch(11, 'Example Basketball Court', 52.9139, -0.6402, { sport: 'basketball', opening_hours: '24/7' }),
  pitch(12, '', 52.915, -0.65, { sport: 'tennis' }),
  { ...pitch(13, 'Sample Pharmacy', 52.9122, -0.641, { opening_hours: 'Mo-Su 00:00-24:00', phone: '01632 960004', website: 'https://pharmacy.example/', wheelchair: 'yes' }, 'pharmacy'), osm_type: 'node' },
];

/** Stands in for Google Places, OpenStreetMap, the town search, postcodes and the weather. Nothing here contacts them. */
export async function startPlaces() {
  const log = [];
  const state = { google: 200, osm: 200, areas: 200 };
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined;
    const [, service, ...rest] = url.pathname.split('/');
    log.push({ service, path: '/' + rest.join('/'), query: Object.fromEntries(url.searchParams), body, headers: request.headers });
    const send = (status, content) => { response.writeHead(status, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(content)); };
    if (service === 'google') {
      if (request.headers['x-goog-api-key'] !== placesKey) return send(403, {});
      if (state.google !== 200) return send(state.google, {});
      if (rest.at(-1) === 'media') return send(200, { photoUri: 'https://lh3.googleusercontent.com/places/' + rest.at(-2) });
      // Everything comes back, whatever was asked, so the tests show that the app checks each requirement itself.
      return send(200, { places: /nothing/iu.test(body.textQuery) ? [] : businesses });
    }
    if (service === 'osm') return state.osm === 200 ? send(200, /nothing/iu.test(url.searchParams.get('q')) ? [] : mapped) : send(state.osm, {});
    if (state.areas !== 200) return send(state.areas, {});
    if (service === 'towns') {
      const name = url.searchParams.get('name').toLowerCase();
      return send(200, { results: [
        { name: 'London', admin1: 'Ontario', country: 'Canada', country_code: 'CA', latitude: 42.98, longitude: -81.24, timezone: 'America/Toronto' },
        { name: 'London', admin1: 'England', country: 'United Kingdom', country_code: 'GB', latitude: 51.5085, longitude: -0.1257, timezone: 'Europe/London' },
        { name: 'Grantham', admin2: 'Lincolnshire', admin1: 'England', country: 'United Kingdom', country_code: 'GB', latitude: member.latitude, longitude: member.longitude, timezone: 'Europe/London' },
        { name: 'Remote Fell', admin1: 'Scotland', country: 'United Kingdom', country_code: 'GB', latitude: 58.2, longitude: -5.1, timezone: 'Europe/London' },
      ].filter((area) => area.name.toLowerCase() === name) });
    }
    if (service === 'postcodes' && rest[1]) return rest[1] === 'NG316AA' ? send(200, { result: { postcode: 'NG31 6AA', admin_district: 'South Kesteven', latitude: member.latitude, longitude: member.longitude } }) : send(404, {});
    if (service === 'postcodes') return send(200, { result: state.nearby ?? [{ postcode: 'NG32 9ZZ', bua: null, admin_district: 'South Kesteven', distance: 900 }, { postcode: 'NG31 6AA', bua: 'Grantham', admin_district: 'South Kesteven', distance: 16 }] });
    if (service === 'forecast') return send(200, { current: { temperature_2m: 7.4, weather_code: 3 }, daily: { temperature_2m_max: [9, 8, 7, 9] } });
    return send(404, {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  return { log, state, base, google: base + '/google', osm: base + '/osm', areas: { towns: base + '/towns', postcodes: base + '/postcodes', forecast: base + '/forecast' },
    close: () => { server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); } };
}
