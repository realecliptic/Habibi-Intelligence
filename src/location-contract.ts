/** Location Services. Coordinates stay on the device and travel only with the one request that needs them. */
export const LOCATION_ANSWER_PATH = '/location/answer';
export const PLACES_PATH = '/places';
export const APPROXIMATE_LOCATION_PATH = '/api/location/approximate';
/** The page inside the map's frame. It runs apart from the workspace, so Google's script can't reach chats or sign-ins. */
export const PLACES_MAP_PATH = '/places-map';
export const LOCATION_WAIT = 25_000;

export const PLACE_CATEGORIES = ['restaurant', 'cafe', 'pub', 'fast_food', 'bakery', 'supermarket', 'convenience_store', 'electronics', 'clothes', 'shopping_centre',
  'pharmacy', 'hospital', 'doctor', 'dentist', 'cash_machine', 'bank', 'post_office', 'petrol_station', 'ev_charging', 'car_park', 'train_station', 'bus_station',
  'library', 'museum', 'attraction', 'park', 'cinema', 'gym', 'sports_court', 'swimming_pool', 'hotel', 'school', 'place_of_worship'] as const;
export type PlaceCategory = typeof PLACE_CATEGORIES[number];
export type PlaceProvider = 'google' | 'osm';
export type PlaceSort = 'best' | 'nearest' | 'rating';
export type DistanceUnit = 'miles' | 'kilometres';
export const TRAVEL_MODES = ['driving', 'walking', 'cycling', 'transit'] as const;
export type TravelMode = typeof TRAVEL_MODES[number];
export const NAVIGATION_APPS = { apple: 'Apple Maps', google: 'Google Maps', waze: 'Waze' } as const;
export type NavigationApp = keyof typeof NAVIGATION_APPS;

/** `day` counts from Sunday as 0, `minutes` from midnight in the place's own time. */
export interface OpeningPeriod { open: { day: number; minutes: number }; close: { day: number; minutes: number } | null }

export interface Place {
  id: string;
  provider: PlaceProvider;
  name: string;
  category: string;
  address: string;
  latitude: number;
  longitude: number;
  /** Straight line in metres, from the point the search started at. */
  distance?: number;
  rating?: number;
  reviews?: number;
  price?: number;
  priceRange?: { from?: number; to?: number; currency: string };
  /** Missing when the source gives no opening hours that can be read reliably. */
  open?: { now: boolean; until?: string; opens?: string; always?: true };
  hours?: string[];
  phone?: string;
  website?: string;
  accessible?: boolean;
  link: string;
  photo?: { name: string; author?: string; authorLink?: string };
}

export interface PlaceFilters {
  minRating?: number;
  minReviews?: number;
  maxPrice?: number;
  maxPerPerson?: number;
  openNow?: true;
  /** Local date and time, YYYY-MM-DDTHH:MM. */
  openAt?: string;
  /** HH:MM, on the day of `openAt` or today. */
  openUntil?: string;
  accessible?: true;
}

export interface PlaceSearch {
  what: string;
  category?: PlaceCategory;
  /** A named area. Without it the search is around the member. */
  near?: string;
  /** Metres. */
  radius: number;
  filters: PlaceFilters;
  sort: PlaceSort;
  limit: number;
}

/** What a reply shows. Only this without `places` is saved: sources don't allow their details to be stored, and coordinates are private. */
export interface PlaceReply {
  search: PlaceSearch;
  provider: PlaceProvider;
  ids: string[];
  /** The named area, when there was one. */
  area?: string;
  /** Measured from an approximate position. */
  approximate?: true;
  /** Why fewer details than usual are shown. */
  limited?: 'allowance' | 'unconfigured';
  directions?: { index: number; mode?: TravelMode };
  places?: Place[];
}

export type LocationMode = 'approximate' | 'precise' | 'manual';
export interface KnownLocation { name: string; detail: string; latitude: number; longitude: number }
export interface LocationPreferences {
  enabled: boolean;
  mode: LocationMode;
  manual?: KnownLocation;
  recommendations: boolean;
  weather: boolean;
  webSearch: boolean;
  unit: DistanceUnit;
  /** Metres. */
  radius: number;
  navigation: NavigationApp;
}
export const RADIUS_CHOICES = { miles: [1, 2, 5, 10, 20], kilometres: [2, 3, 8, 15, 30] } as const;
export const MILE = 1609.344;
export const MAX_RADIUS = 50_000;
export const metresIn = (unit: DistanceUnit) => unit === 'miles' ? MILE : 1000;

/** Sent with a message, and never with a position. */
export interface LocationHint { around: boolean; weather: boolean; web: boolean; unit: DistanceUnit; radius: number; timeZone: string }
export type LocationProblem = 'off' | 'denied' | 'unavailable' | 'timeout';
export type LocationAnswer = { id: string } & ({ problem: LocationProblem } | { latitude: number; longitude: number; approximate: boolean; label?: string });
export interface PlacesSupport { ratings: boolean; mapKey?: string }

const LOCAL_WORDS = [
  /\b(?:near(?:est|by)?|closest|around here|round here|close by|local(?:ly)?|within (?:walking|\d+(?:[.,]\d+)?\s*(?:miles?|mi|km|kilomet))|walking distance|directions? to|how far)\b/iu,
  /\b(?:in|around) (?:my|this|our) (?:city|town|village|area|neighbou?rhood)\b/iu,
  /\b(?:restaurants?|caf[eé]s?|coffee shops?|pubs?|bars|takeaways?|shops?|stores?|supermarkets?|pharmac(?:y|ies)|chemists?|hotels?|cinemas?|museums?|gyms?|parks?|petrol stations?|train stations?|bus stations?|cash ?machines?|places? to (?:eat|visit|go|stay|drink)|(?:somewhere|anywhere) to (?:eat|drink|go|stay|visit))\b.{0,80}\b(?:in|at|near|around|within|open|rated|stars?|under|cheap(?:er)?|good|best)\b/iu,
  /\b(?:good|best|cheap(?:er)?|open|find|recommend|what|which|any|where)\b.{0,60}\b(?:restaurants?|caf[eé]s?|coffee shops?|pubs?|takeaways?|shops?|supermarkets?|pharmac(?:y|ies)|chemists?|hotels?|cinemas?|museums?|gyms?|parks?|petrol stations?|train stations?|bus stations?|cash ?machines?|places? to (?:eat|visit|go|stay|drink)|(?:somewhere|anywhere) to (?:eat|drink|go|stay|visit))\b/iu,
  /\bwhere (?:can|could|do|should) (?:i|we) (?:buy|get|find|eat|park|play|go|watch|stay)\b/iu,
  /\b(?:weather|temperature|raining|forecast)\b.{0,30}\b(?:here|outside|my (?:city|town|area))\b|\bwhere am i\b/iu,
  // Polish, German, French, Spanish, Italian and Portuguese.
  /najbliższ|w pobliżu|w okolicy|niedaleko|w moim mieście|gdzie (?:mogę|kupię|zjem)/iu,
  /in der nähe|nächste[rsn]? .{0,30}(?:bahnhof|apotheke|supermarkt|restaurant|tankstelle)|in meiner (?:stadt|umgebung|nähe)|wo (?:kann|gibt)/iu,
  /près d(?:e|['’])|à proximité|le plus proche|la plus proche|dans ma ville|où (?:puis-je|acheter|manger)/iu,
  /cerca de|más cercan[oa]|en mi (?:ciudad|zona)|dónde (?:puedo|comprar|comer)/iu,
  /vicino a|più vicin[oa]|nella mia (?:città|zona)|dove (?:posso|comprare|mangiare)/iu,
  /perto de|mais próxim[oa]|na minha (?:cidade|zona)|onde (?:posso|comprar|comer)/iu,
];
const EVENT_WORDS = /\b(?:what['’]?s (?:on|happening)|things? to do|events?|concerts?|gigs?|festivals?|news)\b/iu;
const FOLLOW_UP = /\b(?:first|second|third|fourth|fifth|last|which|one|ones|it|them|those|these|cheaper|closer|nearer|rated|open|directions?|somewhere|others?|more|further|another|number \d+)\b|\b\d\b/iu;

/** Whether a question may be about places. The model still decides if it needs a search. */
export function placeIntent(text: string, afterPlaces = false) {
  const prompt = text.trim().slice(0, 600);
  if (localWebIntent(prompt)) return false;
  return LOCAL_WORDS.some((words) => words.test(prompt)) || (afterPlaces && FOLLOW_UP.test(prompt));
}

/** Local news and events come from the web, with the name of the member's town and nothing more precise. */
export function localWebIntent(text: string) {
  return EVENT_WORDS.test(text) && /\b(?:near me|nearby|around here|round here|locally|(?:my|this|our) (?:city|town|village|area))\b/iu.test(text);
}

const radians = (degrees: number) => degrees * Math.PI / 180;
/** Metres in a straight line. */
export function distanceBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const h = Math.sin(radians(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(radians(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function navigationLink(place: Pick<Place, 'name' | 'latitude' | 'longitude' | 'id' | 'provider'>, app: NavigationApp, mode?: TravelMode) {
  const point = `${place.latitude.toFixed(6)},${place.longitude.toFixed(6)}`;
  if (app === 'waze') return 'https://waze.com/ul?' + new URLSearchParams({ ll: point, navigate: 'yes' });
  if (app === 'apple') {
    const flag = { driving: 'd', walking: 'w', cycling: 'c', transit: 'r' };
    return 'https://maps.apple.com/?' + new URLSearchParams({ daddr: point, q: place.name, ...(mode && { dirflg: flag[mode] }) });
  }
  return 'https://www.google.com/maps/dir/?' + new URLSearchParams({ api: '1', destination: place.provider === 'google' ? place.name : point,
    ...(place.provider === 'google' && { destination_place_id: place.id }), ...(mode && { travelmode: mode === 'cycling' ? 'bicycling' : mode }) });
}
