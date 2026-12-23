import { createAreas } from '../backend/places/areas.mjs';
import { googlePlaces } from '../backend/places/google.mjs';
import { createPlaces } from '../backend/places/index.mjs';
import { openStreetMap } from '../backend/places/osm.mjs';
import { mapKey, member, placesKey, startPlaces } from './places-fixture.mjs';

const scripts = {
  'Find an Italian restaurant with at least 4.5 stars near me': [[['search_places', { what: 'italian restaurant', category: 'restaurant', min_rating: 4.5 }]], 'These match what you asked for, best first.'],
  'Which ones are cheap?': [[['refine_places', { max_price: 1 }]], 'These two cost the least.'],
  'Directions to the second one, on foot': [[['show_place', { place: 2, travel: 'walking' }]], 'Here it is. The Directions button starts from where you are.'],
  'Best restaurants in Grantham': [[['search_places', { what: 'restaurant', near: 'Grantham' }]], 'Here are the best rated places around Grantham.'],
  'Show me basketball courts nearby': [[['search_places', { what: 'basketball court', category: 'sports_court' }]], 'I found this court near you.'],
  'What’s the weather here?': [[['get_weather', {}]], 'It’s 7 °C and overcast where you are.'],
};

/** Invented places for the local workspace. HI_FIXTURE_PLACES=1 has ratings and a map key, HI_FIXTURE_PLACES=osm neither. */
export async function demoPlaces(db, kind) {
  const services = await startPlaces();
  const google = kind !== 'osm' && googlePlaces({ key: placesKey, endpoint: services.google });
  return {
    services,
    places: createPlaces(db, google ? { key: placesKey, mapKey } : {}, { google, osm: openStreetMap({ endpoint: services.osm, gap: 1 }), areas: createAreas(services.areas) }),
    /** What Cloudflare would know about the connection. */
    connection: { latitude: String(member.latitude), longitude: String(member.longitude), city: 'Grantham', region: 'England' },
    answer(prompt, turns = []) {
      const script = scripts[prompt];
      const last = turns.at(-1)?.results.map(({ output }) => JSON.parse(output)) ?? [];
      const problem = last.find(({ error }) => error);
      if (script && problem) return /not turned on|does not allow|could not find|in time/u.test(problem.error) ? 'I don’t know where you are. Which town or postcode should I search?' : 'The place search can’t be reached right now. Please try again in a moment.';
      return script ? script[turns.length] ?? 'Done.' : null;
    },
  };
}
