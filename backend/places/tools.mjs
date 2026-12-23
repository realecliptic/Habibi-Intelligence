import { distanceBetween, MAX_RADIUS, metresIn, PLACE_CATEGORIES, TRAVEL_MODES } from '../../src/location-contract.ts';
import { WorkspaceError } from '../storage.mjs';

const MAX_SEARCHES = 3;
const MAX_SHOWN = 10;
const string = (description) => ({ type: 'string', description });
const number = (description) => ({ type: 'number', description });
const tool = (name, description, properties = {}, required = []) => ({ name, description, parameters: { type: 'object', properties, required } });
const near = string('Named town, city, postcode or landmark. Leave out to search around the member.');
const filters = (unit) => ({
  min_rating: number('Lowest star rating, 1 to 5'), min_reviews: number('Fewest reviews'), max_price: number('1 cheap to 4 very expensive'),
  max_price_per_person: number('In pounds, only when the member gives an amount'), open_now: { type: 'boolean' }, open_at: string('Open at this local time, YYYY-MM-DDTHH:MM'),
  open_until: string('Still open until HH:MM'), wheelchair_accessible: { type: 'boolean' }, [`radius_${unit}`]: number('Largest distance'),
  sort: { type: 'string', enum: ['best', 'nearest', 'rating'] }, limit: { type: 'integer', description: `How many cards, 1 to ${MAX_SHOWN}, default 5. Use 1 for “the nearest” or “the best”.` },
});

const problems = {
  off: 'The member has not turned on Location Services. Ask which town or area to search, and mention that Location Services can be turned on in Settings, Location Services.',
  denied: 'The member’s browser does not allow location for this site. Ask which town or area to search.',
  unavailable: 'The member’s device could not find its location. Ask which town or area to search.', timeout: 'The member’s device did not answer in time. Ask which town or area to search.',
};
class Problem extends Error {}
const invalid = (message) => { throw new Problem(message); };

/**
 * The tools for one reply. A model chooses what to look for and never sees where the member is, or anything a source says
 * about a place: Google doesn't allow its place details to be used by other AI models. It learns only how many cards appear.
 */
export function createPlacesSession({ find, areas, locate, hint, previous = [], subject, language, signal, now = Date.now }) {
  const items = [];
  let used = false;
  let searches = 0;
  const unit = hint.unit === 'kilometres' ? 'kilometres' : 'miles';
  const definitions = [
    tool('search_places', 'Finds real businesses and places and shows them to the member as numbered cards.', { what: string('What to look for, such as italian restaurant, McDonald’s or USB-C cable shop'),
      category: { type: 'string', enum: PLACE_CATEGORIES, description: 'Only when it fits exactly' }, near, ...filters(unit) }, ['what']),
    tool('refine_places', 'Filters or sorts the places from the last cards, or repeats that search with different requirements.', { ...filters(unit),
      only_shown: { type: 'boolean', description: 'true, the default, keeps to the places already shown. false looks for others too.' } }),
    tool('show_place', 'Shows one place from the last cards again, with its opening hours and directions.', { place: { type: 'integer', description: 'Number of the card, from 1' },
      travel: { type: 'string', enum: TRAVEL_MODES, description: 'When the member asks for directions' } }, ['place']),
    tool('calculate_distance', 'Straight-line distance between two named areas, or from the member to one.', { from: string('Leave out for the member’s location'), to: string('Named town, city or postcode') }, ['to']),
    tool('get_weather', 'Current weather and a four-day forecast.', { near }),
    tool('get_user_area', 'The name of the member’s town or district. Use it only when they ask where they are.'),
  ];

  /** The list a follow-up is about. One card picked out of a longer list, or shown for directions, doesn't replace that list. */
  function last(number = 1) {
    const lists = [...previous, ...items].filter((item) => item.ids.length >= number);
    return lists.findLast((item) => !item.directions && item.search.limit > 1) ?? lists.at(-1) ?? items.at(-1) ?? previous.at(-1);
  }
  async function here(allowed = hint.around) {
    if (!allowed) throw new Problem(problems.off);
    const answer = await locate();
    if (answer.problem) throw new Problem(problems[answer.problem] ?? problems.unavailable);
    return answer;
  }
  async function named(name) {
    const value = String(name).trim().slice(0, 80);
    const [area] = await areas.find(value, signal);
    return area;
  }

  function wanted(args, base = {}) {
    const between = (value, low, high, label) => {
      if (value === undefined || value === null) return undefined;
      if (!Number.isFinite(value) || value < low || value > high) invalid(`${label} must be between ${low} and ${high}.`);
      return value;
    };
    const time = args.open_at;
    if (time !== undefined && !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/u.test(time)) invalid('open_at must look like 2026-05-04T18:30.');
    if (args.open_until !== undefined && !/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(args.open_until)) invalid('open_until must look like 22:00.');
    const chosen = { minRating: between(args.min_rating, 1, 5, 'min_rating'), minReviews: between(args.min_reviews, 1, 100_000, 'min_reviews'), maxPrice: between(args.max_price, 1, 4, 'max_price'),
      maxPerPerson: between(args.max_price_per_person, 1, 1000, 'max_price_per_person'), openNow: args.open_now === true || undefined, openAt: time, openUntil: args.open_until,
      accessible: args.wheelchair_accessible === true || undefined };
    if (chosen.maxPrice) chosen.maxPrice = Math.floor(chosen.maxPrice);
    const radius = args[`radius_${unit}`];
    return {
      filters: { ...base.filters, ...Object.fromEntries(Object.entries(chosen).filter(([, value]) => value !== undefined)) },
      radius: radius === undefined ? base.radius ?? hint.radius : Math.min(MAX_RADIUS, Math.max(200, between(radius, 0.05, 100, 'The radius') * metresIn(unit))),
      sort: ['best', 'nearest', 'rating'].includes(args.sort) ? args.sort : base.sort ?? 'best',
      limit: Math.round(between(args.limit, 1, MAX_SHOWN, 'limit') ?? base.limit ?? 5),
    };
  }

  async function show(search, { ids, directions } = {}) {
    if (searches >= MAX_SEARCHES) invalid('That is enough searches for one reply. Answer from the cards already shown.');
    searches += 1;
    let centre;
    let area;
    if (search.near) {
      area = await named(search.near);
      centre = area;
    } else centre = await here();
    const result = await find(subject, { search, centre, zone: area?.timeZone ?? hint.timeZone, language, ids }, signal);
    const item = { search, provider: result.provider, ids: result.places.map(({ id }) => id), ...(search.near && { area: area ? [area.name, area.detail].filter(Boolean).join(', ') : search.near }),
      ...(!search.near && centre.approximate && { approximate: true }), ...(result.limited && { limited: result.limited }), ...(directions && { directions }), places: result.places };
    if (item.places.length) items.push(item);
    const { filters: asked } = search;
    const ratings = result.provider === 'google';
    return {
      cards_shown: item.places.length, ...(item.places.length && { numbered: `1 to ${item.places.length}` }), places_checked: result.checked, ...(result.matched > item.places.length && { more_matches: result.matched - item.places.length }),
      searched: search.near ? `around ${item.area}` : 'around the member', radius: centre ? `${Math.round(search.radius / metresIn(unit) * 10) / 10} ${unit}` : 'not limited', sorted_by: search.sort,
      ...(Object.keys(asked).length && { every_card_meets: asked }), source: ratings ? 'Google Maps' : 'OpenStreetMap',
      ...(!ratings && { limitation: `Star ratings, reviews and prices are not available right now${result.limited === 'allowance' ? ', because today’s free searches are used up' : ''}. Say so if the member asked for them.` }),
      ...(item.approximate && { note: 'The member’s position is only approximate, so distances are rough.' }),
      ...(!item.places.length && { result: 'Nothing found that meets every requirement. Say so. Do not name places yourself, and offer to loosen one requirement.' }),
    };
  }

  const actions = {
    search_places(args) {
      const what = typeof args.what === 'string' ? args.what.replace(/\s+/gu, ' ').trim().slice(0, 100) : '';
      if (!what) invalid('Say what to look for.');
      return show({ what, ...(PLACE_CATEGORIES.includes(args.category) && { category: args.category }), ...(typeof args.near === 'string' && args.near.trim() && { near: args.near.trim().slice(0, 80) }), ...wanted(args) });
    },
    refine_places(args) {
      const base = last();
      if (!base) invalid('There are no earlier results. Use search_places.');
      return show({ ...base.search, ...wanted(args, base.search) }, args.only_shown === false ? {} : { ids: base.ids });
    },
    async show_place(args) {
      const base = last(args.place);
      if (!base) invalid('There are no earlier results. Use search_places.');
      const id = base.ids[args.place - 1];
      if (!id) invalid(`There are only ${base.ids.length} cards.`);
      const travel = TRAVEL_MODES.includes(args.travel) ? args.travel : undefined;
      const directions = { index: 0, ...(travel && { mode: travel }) };
      const current = base.places?.[args.place - 1];
      if (current) {
        items.push({ ...base, ids: [id], places: [current], directions, search: { ...base.search, limit: 1 } });
        return { cards_shown: 1, card: `number ${args.place}`, directions_button: true };
      }
      const result = await show({ ...base.search, limit: 1 }, { ids: [id], directions });
      return { ...result, directions_button: result.cards_shown === 1 };
    },
    async calculate_distance(args) {
      const to = await named(args.to ?? '');
      if (!to) invalid('That area was not found. Ask for a town, city or postcode.');
      const from = args.from ? await named(args.from) : await here();
      if (!from) invalid('The first area was not found. Ask for a town, city or postcode.');
      const distance = distanceBetween(from, to) / metresIn(unit);
      return { from: args.from ? `${from.name}, ${from.detail}` : 'the member', to: `${to.name}, ${to.detail}`, straight_line: `${distance < 10 ? distance.toFixed(1) : Math.round(distance)} ${unit}`,
        note: 'A straight line, not a walking or driving distance. Say so, and give no travel time.' };
    },
    async get_weather(args) {
      const area = args.near ? await named(args.near) : await here(hint.weather);
      if (!area) invalid('That area was not found. Ask for a town, city or postcode.');
      const { current, daily } = await areas.weather(area, signal) ?? {};
      if (!current) invalid('The weather service did not answer. Say so.');
      return { place: args.near ? `${area.name}, ${area.detail}` : 'where the member is', source: 'Open-Meteo', units: 'Celsius, mph, mm; weather_code uses the WMO table', current, daily };
    },
    async get_user_area() {
      const answer = await here();
      const name = answer.label ?? await areas.nameOf(answer, signal);
      return name ? { area: name, ...(answer.approximate && { approximate: true }) } : { error: 'The name of the area is not known.' };
    },
  };

  return {
    definitions, closed: false,
    example: { name: 'search_places', arguments: { what: 'italian restaurant', category: 'restaurant', min_rating: 4.5, sort: 'best' } },
    fallback: 'Here is what I found.', activity: 'places',
    get used() { return used; },
    guide() {
      const local = new Date(now()).toLocaleString('sv-SE', { timeZone: hint.timeZone }).slice(0, 16).replace(' ', 'T');
      const day = new Date(now()).toLocaleDateString('en-GB', { timeZone: hint.timeZone, weekday: 'long' });
      return `\n\nPLACES. You can look up real places. It is now ${day}, ${local}. ${hint.around ? 'The member allows searches around their location. You never learn where that is.' : 'Location Services are off, so ask for a town or area unless the member names one.'}
- For anything about places, businesses, distances or local weather, use the tools first. A place the member names always comes before their own location.
- The app shows the results as numbered cards with name, rating, distance, hours and links. You see only how many there are. Write one or two short sentences that introduce the cards or say what is missing.
- Never name a business or give an address, rating, price, opening time, distance or travel time yourself, not even from memory. The cards do that.
- Pass on every requirement the member gave, exactly. Never loosen one without saying so. If a requirement has no matching argument, such as a diet, put it into “what” and say that the cards can’t confirm it.
- For follow-ups such as “which is the highest rated” or “the second one”, use refine_places or show_place. For something cheaper or different, use refine_places with only_shown false.
- If nothing here needs a place, answer normally without the tools.`;
    },
    note(shown) {
      const { search, ids, area } = shown.at(-1);
      return `\n[Cards shown with this reply: ${ids.length} results for ${JSON.stringify(search.what)}${area ? ' around ' + area : ' around the member'}${Object.keys(search.filters).length ? ', filters ' + JSON.stringify(search.filters) : ''}]`;
    },
    async run(name, args) {
      used = true;
      try {
        if (!Object.hasOwn(actions, name)) invalid('This tool does not exist.');
        if (!args || typeof args !== 'object' || Array.isArray(args)) invalid('Give the arguments as an object.');
        signal.throwIfAborted();
        return JSON.stringify(await actions[name](args));
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof Problem) return JSON.stringify({ error: error.message });
        if (error instanceof WorkspaceError) return JSON.stringify({ error: 'Too many place searches at once. Ask the member to try again in a minute.' });
        console.error(JSON.stringify({ event: 'place_tool_failed', tool: name }));
        return JSON.stringify({ error: 'The place service could not be reached. Say so, and suggest trying again. Do not name places from memory.' });
      }
    },
    finish: (text) => ({ text: text.trim(), items: items.slice(0, MAX_SEARCHES) }),
  };
}
