import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createServer as createVite } from 'vite';
import { createAreas } from '../backend/places/areas.mjs';
import { configuredPlaces, googlePlaces } from '../backend/places/google.mjs';
import { isOpen, openingState, readOpeningHours, weekMinute } from '../backend/places/hours.mjs';
import { createPlaces } from '../backend/places/index.mjs';
import { openStreetMap } from '../backend/places/osm.mjs';
import { applyFilters, PLACE_LIMITS, rank, takeAllowance, withoutDuplicates } from '../backend/places/search.mjs';
import { approveAccount, googleVerifier, issueChallenge, signIn } from '../backend/google-auth.mjs';
import { adapters } from '../backend/provider-contract.ts';
import { sharedConversation } from '../backend/conversation-sharing.mjs';
import { createWorkspaceServer } from '../backend/server.mjs';
import { openWorkspace } from '../backend/storage.mjs';
import { distanceBetween, localWebIntent, navigationLink, placeIntent } from '../src/location-contract.ts';
import { clientId, fixtureToken, stubCertificates } from './google-fixture.mjs';
import { mapKey, member as home, placesKey, startPlaces } from './places-fixture.mjs';

const origin = 'https://intelligence.habibiland.org';
const key = () => randomBytes(32).toString('hex');

test('a question about places is told apart from everything else', () => {
  for (const text of ['Find a good Italian restaurant near me', 'What restaurants are open right now?', 'Best cafés in London', 'Where can I buy a USB-C cable?', 'Show me basketball courts nearby',
    'Take me to the nearest pharmacy', 'Restaurants under £20 per person', 'nearest train station', 'Znajdź restaurację w pobliżu', 'Is it raining outside here?', 'places to visit in my city']) assert.ok(placeIntent(text), text);
  for (const text of ['What is 12 × 8?', 'Write a poem about the sea', 'Explain how photosynthesis works', 'Fix this function', 'Who won the World Cup in 2010?', 'Summarise this chat']) assert.ok(!placeIntent(text), text);
  assert.ok(placeIntent('Which one is the highest rated?', true));
  assert.ok(!placeIntent('Which one is the highest rated?'));
  assert.ok(localWebIntent('What’s happening near me this weekend?'));
  assert.ok(!placeIntent('What’s happening near me this weekend?'), 'events come from the web');
});

test('opening hours, distances and links are worked out, never guessed', () => {
  const week = readOpeningHours('Mo-Fr 09:00-17:30; Sa 10:00-14:00; Su off; PH off');
  assert.equal(isOpen(week, weekMinute('2026-12-23T10:00')), true);
  assert.equal(isOpen(week, weekMinute('2026-12-27T10:00')), false);
  assert.deepEqual(openingState(week, weekMinute('2026-12-23T10:00')), { now: true, until: '17:30' });
  assert.deepEqual(openingState(week, weekMinute('2026-12-23T08:00')), { now: false, opens: '09:00' });
  assert.deepEqual(openingState(readOpeningHours('24/7'), 5), { now: true, always: true });
  assert.deepEqual(openingState(readOpeningHours('Mo-Su 18:00-02:00'), weekMinute('2026-12-24T01:00')), { now: true, until: '02:00' }, 'past midnight');
  for (const odd of ['sunrise-sunset', 'Mo-Fr 09:00+', 'by appointment', '"ask inside"', 'Mo 25:99-30:00']) assert.equal(readOpeningHours(odd), undefined, odd);
  const [grantham, london] = [home, { latitude: 51.5085, longitude: -0.1257 }];
  assert.ok(Math.abs(distanceBetween(grantham, london) - 160_000) < 3000);
  const place = { id: 'abc', provider: 'google', name: 'Trattoria Aurora', latitude: 52.915, longitude: -0.6375 };
  assert.equal(new URL(navigationLink(place, 'google', 'cycling')).searchParams.get('travelmode'), 'bicycling');
  assert.equal(new URL(navigationLink(place, 'google')).searchParams.get('destination_place_id'), 'abc');
  assert.equal(new URL(navigationLink(place, 'apple', 'transit')).searchParams.get('dirflg'), 'r');
  assert.equal(new URL(navigationLink(place, 'waze')).searchParams.get('navigate'), 'yes');
});

test('requirements are strict, ranking weighs reviews and duplicates go', () => {
  const base = { provider: 'google', latitude: 52.9, longitude: -0.6 };
  const good = { ...base, id: 'a', name: 'A', rating: 4.6, reviews: 1249, distance: 900 };
  const lucky = { ...base, id: 'b', name: 'B', rating: 4.9, reviews: 3, distance: 200, price: 1 };
  const unknown = { ...base, id: 'c', name: 'C', distance: 50 };
  const all = [good, lucky, unknown];
  assert.deepEqual(applyFilters(all, { minRating: 4.5 }, 'Europe/London').map(({ id }) => id), ['a', 'b'], 'a missing rating is not a match');
  assert.deepEqual(applyFilters(all, { minRating: 4.7 }, 'Europe/London').map(({ id }) => id), ['b']);
  assert.deepEqual(applyFilters(all, { openNow: true }, 'Europe/London'), []);
  assert.deepEqual(applyFilters(all, { maxPrice: 2 }, 'Europe/London').map(({ id }) => id), ['b']);
  assert.deepEqual(rank(all, 'best').map(({ id }) => id)[0], 'a', 'three reviews don’t beat a thousand');
  assert.deepEqual(rank(all, 'nearest').map(({ id }) => id), ['c', 'b', 'a']);
  assert.deepEqual(rank(all, 'rating').map(({ id }) => id), ['b', 'a', 'c']);
  assert.equal(withoutDuplicates([good, { ...good, id: 'z' }, { ...good, id: 'y', latitude: 53 }]).length, 2);
  const late = { ...base, id: 'd', name: 'D', offset: 0, periods: [{ open: { day: 3, minutes: 600 }, close: { day: 3, minutes: 1380 } }] };
  const evening = Date.parse('2026-12-23T18:00Z');
  assert.equal(applyFilters([late], { openUntil: '22:00' }, 'Europe/London', evening).length, 1);
  assert.equal(applyFilters([late], { openUntil: '23:30' }, 'Europe/London', evening).length, 0);
  assert.equal(applyFilters([late], { openAt: '2026-12-24T18:00' }, 'Europe/London', evening).length, 0);
});

test('keys are checked, and a map key alone does nothing', (t) => {
  t.mock.method(console, 'warn', () => {});
  assert.deepEqual(configuredPlaces({}), { key: undefined, mapKey: undefined });
  assert.deepEqual(configuredPlaces({ GOOGLE_PLACES_KEY: placesKey, GOOGLE_MAPS_BROWSER_KEY: mapKey }), { key: placesKey, mapKey });
  assert.equal(configuredPlaces({ GOOGLE_MAPS_BROWSER_KEY: mapKey }).mapKey, undefined);
  assert.deepEqual(configuredPlaces({ GOOGLE_PLACES_KEY: placesKey, GOOGLE_MAPS_BROWSER_KEY: placesKey }), {}, 'the server key must never reach a browser');
  assert.deepEqual(configuredPlaces({ GOOGLE_PLACES_KEY: 'nonsense' }), {});
});

test('the free allowance has a daily, monthly and personal end', () => {
  const db = openWorkspace(':memory:');
  const day = new Date('2026-12-23T12:00Z');
  for (let index = 0; index < PLACE_LIMITS.personDaily; index += 1) assert.ok(takeAllowance(db, 'search', 'a', day));
  assert.ok(!takeAllowance(db, 'search', 'a', day), 'one person can’t use it all');
  for (let index = PLACE_LIMITS.personDaily; index < PLACE_LIMITS.daily; index += 1) assert.ok(takeAllowance(db, 'search', 'b', day));
  assert.ok(!takeAllowance(db, 'search', 'c', day));
  assert.ok(takeAllowance(db, 'photo', 'a', day), 'photos count on their own');
  assert.ok(takeAllowance(db, 'search', 'a', new Date('2026-12-24T12:00Z')));
  db.prepare("INSERT INTO place_usage VALUES ('2026-12-10', 'search', 'x', ?)").run(PLACE_LIMITS.monthly);
  assert.ok(!takeAllowance(db, 'search', 'd', new Date('2026-12-25T12:00Z')));
  assert.ok(PLACE_LIMITS.daily * 31 <= 1000 && PLACE_LIMITS.monthly <= 1000, 'below what Google gives for free');
  db.close();
});

test('the database moves to schema 22 and back', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hi-places-'));
  const file = join(directory, 'workspace.sqlite');
  let db = openWorkspace(file);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 22);
  db.exec(readFileSync(new URL('../backend/rollback-v22.sql', import.meta.url), 'utf8'));
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 21);
  assert.equal(db.prepare("SELECT count(*) AS count FROM sqlite_schema WHERE name LIKE 'place_%'").get().count, 0);
  db.close();
  db = openWorkspace(file);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 22);
  assert.equal(db.prepare("SELECT count(*) AS count FROM sqlite_schema WHERE type = 'table' AND name LIKE 'place_%'").get().count, 2);
  db.close();
  await rm(directory, { recursive: true, force: true });
});

test('Location Services from question to cards', { timeout: 120_000 }, async (t) => {
  stubCertificates(t);
  const db = openWorkspace(':memory:');
  const services = await startPlaces();
  const transportKey = key();
  const logs = [];
  for (const level of ['log', 'warn', 'error']) t.mock.method(console, level, (...values) => { logs.push(values.join(' ')); });
  const access = { areas: createAreas(services.areas), osm: openStreetMap({ endpoint: services.osm, gap: 1 }), patience: 1500 };
  const withGoogle = createPlaces(db, { key: placesKey, mapKey }, { ...access, google: googlePlaces({ key: placesKey, endpoint: services.google }) });
  const start = async (places) => {
    const server = createWorkspaceServer({ db, key: transportKey, usageKey: transportKey.split('').reverse().join(''), clientId, places, knowledge: async () => ({ text: '' }),
      webSearch: async (query) => { searches.push(query); return { sources: [{ title: 'Events', url: 'https://example.org/events', excerpt: 'A fair.' }] }; } });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return server;
  };
  const searches = [];
  let server = await start(withGoogle);
  const vite = await createVite({ configFile: false, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  const stop = () => { server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); };
  t.after(async () => { adapters.delete('Gemma'); await vite.close(); await stop(); await services.close(); db.close(); });
  const { default: worker } = await vite.ssrLoadModule('/src/worker.ts');
  const env = {
    GOOGLE_CLIENT_ID: clientId, HI_BACKEND_KEY: transportKey, HI_BACKEND_URL: 'https://origin.invalid', HI_ACCESS_CLIENT_ID: 'fixture-client', HI_ACCESS_CLIENT_SECRET: 'fixture-secret',
    PASSCODE: '246810', SESSION_SECRET: key(), HI_LOGIN_RATE: { limit: async () => ({ success: true }) },
    ASSETS: { fetch: async () => new Response('<title>Private workspace</title>', { headers: { 'Content-Type': 'text/html' } }) },
  };
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (input, init) => {
    const url = new URL(input);
    if (url.origin !== env.HI_BACKEND_URL) { assert.equal(url.hostname, '127.0.0.1', 'nothing leaves this computer'); return realFetch(input, init); }
    return realFetch('http://127.0.0.1:' + server.address().port + url.pathname + url.search, init);
  });

  async function login(email) {
    approveAccount(db, email);
    const { nonce } = issueChallenge(db);
    const { token } = await signIn(db, { clientId, verify: googleVerifier(clientId) }, { credential: fixtureToken(email, nonce) }, nonce);
    const session = { cookie: '__Host-hi-google=' + token, email };
    session.account = (await ok('', session)).profile.id;
    return session;
  }
  const call = (path, session, method = 'GET', body) => worker.fetch(new Request(origin + '/api/workspace' + path, { method, body: body && JSON.stringify(body), headers: {
    Origin: origin, 'X-HI-CSRF': '1', 'CF-Connecting-IP': '2001:db8::1', Cookie: session.cookie, ...(session.account && { 'X-HI-Account': session.account }), ...(body && { 'Content-Type': 'application/json' }) } }), env);
  async function api(...args) { const response = await call(...args); return { status: response.status, content: await response.json() }; }
  async function ok(...args) { const { status, content } = await api(...args); assert.equal(status, 200, JSON.stringify(content)); return content; }
  const forgetLimits = () => db.exec('DELETE FROM request_limits; DELETE FROM usage; DELETE FROM place_usage');

  const on = { around: true, weather: true, web: true, unit: 'miles', radius: 8047, timeZone: 'Europe/London' };
  const here = { ...home, approximate: false };
  /** A chat with a scripted model, on a device that answers for its position with `position`. */
  async function chat(session, text, steps, { id = randomUUID(), location = on, position = here, native = true, temporary, answerAs = session } = {}) {
    const requests = [];
    const asked = [];
    forgetLimits();
    adapters.set('Gemma', {
      tools: native, models: async () => [{ id: 'fixture-gemma', name: 'Gemma' }], classifyError: () => 'unavailable',
      async *stream(input) {
        requests.push(input);
        const step = steps[requests.length - 1];
        assert.notEqual(step, undefined, 'the model was asked too often');
        const usage = { inputTokens: 1, outputTokens: 1 };
        if (typeof step === 'string') { yield { type: 'delta', text: step }; yield { type: 'done', result: { text: step, usage } }; return; }
        yield { type: 'done', result: { text: '', toolCalls: step.map(([name, args], index) => ({ id: 'c' + index, name, arguments: args })), usage } };
      },
    });
    let response;
    if (temporary) response = await call('/temporary/generate', session, 'POST', { provider: 'Gemma', messages: [...temporary, { role: 'user', text }], hasAttachments: false, tone: 'standard', attemptId: randomUUID(), location });
    else {
      if ((await api('/conversations/' + id, session)).status !== 200) await ok('/conversations', session, 'POST', { id, title: 'Test', provider: 'Gemma' });
      const prompt = { id: randomUUID(), role: 'user', text };
      await ok(`/conversations/${id}/messages`, session, 'POST', prompt);
      response = await call(`/conversations/${id}/generate`, session, 'POST', { promptId: prompt.id, location });
    }
    assert.equal(response.status, 200);
    const events = [];
    let rest = '';
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      rest += chunk;
      const lines = rest.split('\n');
      rest = lines.pop();
      for (const event of lines.filter(Boolean).map((line) => JSON.parse(line))) {
        events.push(event);
        if (event.type === 'location') asked.push(await api('/location/answer', answerAs, 'POST', { id: event.id, ...position }));
      }
    }
    const last = events.at(-1);
    assert.equal(last.type, 'done', JSON.stringify(last));
    const outputs = requests.at(-1).turns?.flatMap((turn) => turn.results.map(({ output }) => JSON.parse(output))) ?? [];
    return { id, events, requests, asked, message: last.message, items: last.message.places ?? [], outputs, seen: JSON.stringify(requests) };
  }
  const names = (item) => item.places.map(({ name }) => name);
  const member = await login('member@gmail.com');
  const other = await login('other@gmail.com');

  await t.test('the workspace learns what is available, and the pages allow only what they need', async () => {
    assert.deepEqual((await ok('', member)).places, { ratings: true, mapKey });
    const page = await worker.fetch(new Request(origin + '/workspace', { headers: { Cookie: member.cookie } }), env);
    assert.match(page.headers.get('Permissions-Policy'), /geolocation=\(self\)/u);
    assert.match(page.headers.get('Content-Security-Policy'), /frame-src 'self'/u);
    assert.doesNotMatch(page.headers.get('Content-Security-Policy'), /googleapis/u);
    const home = await worker.fetch(new Request(origin + '/'), env);
    assert.match(home.headers.get('Permissions-Policy'), /geolocation=\(\)/u);
    const map = await worker.fetch(new Request(origin + '/places-map'), env);
    const policy = map.headers.get('Content-Security-Policy');
    assert.match(policy, /sandbox allow-scripts/u);
    assert.doesNotMatch(policy, /allow-same-origin/u);
    assert.match(policy, /frame-ancestors 'self'/u);
    assert.doesNotMatch(await map.text(), /AIza/u);
  });

  await t.test('the approximate position is coarse and only for members', async () => {
    const request = (cookie) => Object.defineProperty(new Request(origin + '/api/location/approximate', { headers: { Cookie: cookie } }), 'cf', { value: { latitude: '52.91234', longitude: '-0.64567', city: 'Grantham', region: 'England' } });
    assert.equal((await worker.fetch(request(''), env)).status, 401);
    const answer = await worker.fetch(request(member.cookie), env);
    assert.deepEqual(await answer.json(), { latitude: 52.9, longitude: -0.6, name: 'Grantham', detail: 'England' });
    assert.equal(answer.headers.get('Cache-Control'), 'no-store');
    const none = await worker.fetch(new Request(origin + '/api/location/approximate', { headers: { Cookie: member.cookie } }), env);
    assert.equal(none.status, 404);
  });

  let first;
  await t.test('a search near the member shows cards that meet every requirement', async () => {
    first = await chat(member, 'Find an Italian restaurant with at least 4.5 stars near me', [
      [['search_places', { what: 'italian restaurant', category: 'restaurant', min_rating: 4.5 }]], 'Here are the best matches.']);
    const [item] = first.items;
    assert.deepEqual(names(item), ['The Olive Yard', 'Trattoria Aurora', 'Corner Pasta Bar', 'Lucky Three Pizza'].sort((a, b) => names(item).indexOf(a) - names(item).indexOf(b)));
    assert.equal(names(item).at(-1), 'Lucky Three Pizza', 'three reviews come last');
    assert.ok(item.places.every(({ rating, distance }) => rating >= 4.5 && distance <= 8047));
    assert.ok(!names(item).includes('Closed Forever Bistro') && !names(item).includes('Far Away Ristorante'));
    assert.equal(first.asked.length, 1);
    assert.equal(first.asked[0].status, 200);
    assert.ok(first.events.some(({ type }) => type === 'places'));
    const aurora = item.places.find(({ id }) => id === 'aurora');
    assert.equal(aurora.phone, '01632 960001');
    assert.equal(aurora.photo.author, 'Example Photographer');
    assert.equal(first.outputs[0].cards_shown, 4);
  });

  await t.test('the AI model never sees a place, a rating or the position', () => {
    for (const secret of ['Aurora', 'Olive', 'Example Street', '01632', 'aurora.example', '1249', String(home.latitude), '52.9', '-0.64']) assert.ok(!first.seen.includes(secret), secret);
    assert.match(first.requests[0].messages[0].text, /Never name a business/u);
  });

  await t.test('Google gets a rounded area and the fields of one price level', () => {
    const { body, headers } = services.log.find(({ service }) => service === 'google');
    const { low, high } = body.locationRestriction.rectangle;
    for (const value of [low.latitude, low.longitude, high.latitude, high.longitude]) assert.ok(String(value).split('.')[1].length <= 3);
    assert.equal(body.minRating, 4.5);
    assert.doesNotMatch(headers['x-goog-fieldmask'], /reviews|Summary|\*/u);
    assert.ok(!JSON.stringify({ body, headers }).includes('member@gmail.com'));
  });

  await t.test('only the search and identifiers are saved', async () => {
    const row = db.prepare('SELECT items FROM place_replies').get().items;
    for (const secret of ['Aurora', 'Example Street', '01632', '4.7', String(home.latitude)]) assert.ok(!row.includes(secret), secret);
    const [item] = (await ok('/conversations/' + first.id, member)).messages.at(-1).places;
    assert.equal(item.places, undefined);
    assert.equal(item.ids.length, 4);
    assert.ok(!db.prepare('SELECT group_concat(text) AS text FROM messages').get().text.includes('Aurora'));
    const again = await ok('/places/repeat', member, 'POST', { search: item.search, ids: item.ids, position: home, timeZone: 'Europe/London' });
    assert.deepEqual(again.places.map(({ id }) => id), item.ids);
    assert.equal((await api('/conversations/' + first.id, other)).status, 404);
  });

  await t.test('follow-up questions work on the cards shown before', async () => {
    const best = await chat(member, 'Which one is the highest rated?', [[['refine_places', { sort: 'rating', limit: 1 }]], 'This one.'], { id: first.id });
    assert.deepEqual(names(best.items[0]), ['Lucky Three Pizza']);
    assert.match(best.seen, /Cards shown with this reply: 4 results/u);
    const second = await chat(member, 'Give me directions to the second one', [[['show_place', { place: 2, travel: 'walking' }]], 'Here it is.'], { id: first.id });
    assert.equal(second.outputs[0].cards_shown, 1);
    assert.equal(second.items[0].ids[0], first.items[0].ids[1], 'the second of the list, not of the single card in between');
    const cheaper = await chat(member, 'Find somewhere cheaper', [[['refine_places', { max_price: 1, only_shown: false }]], 'These cost less.'], { id: first.id });
    assert.ok(cheaper.items[0].places.length > 0 && cheaper.items[0].places.every(({ price }) => price === 1));
    assert.ok(cheaper.items[0].places.every(({ rating }) => rating >= 4.5), 'the earlier requirement still counts');
  });

  await t.test('a directions request points at the numbered card', async () => {
    const two = await chat(member, 'Nearest restaurants and directions to the second', [[['search_places', { what: 'restaurant', sort: 'nearest', limit: 3 }]], [['show_place', { place: 2, travel: 'walking' }]], 'Here.']);
    assert.equal(two.items[1].places[0].id, two.items[0].places[1].id);
    assert.deepEqual(two.items[1].directions, { index: 0, mode: 'walking' });
    assert.equal(two.asked.length, 1, 'the position is asked for once');
  });

  await t.test('a named place wins, and the device is not asked', async () => {
    const before = services.log.length;
    const named = await chat(member, 'Best cafés in Grantham', [[['search_places', { what: 'cafe', near: 'Grantham' }]], 'Here.']);
    assert.equal(named.asked.length, 0);
    assert.match(named.items[0].area, /^Grantham, Lincolnshire/u);
    const postcode = await chat(member, 'Restaurants near NG31 6AA', [[['search_places', { what: 'restaurant', near: 'NG31 6AA' }]], 'Here.'], { location: { ...on, around: false } });
    assert.equal(postcode.asked.length, 0);
    assert.equal(postcode.items[0].area, 'NG31 6AA, South Kesteven, United Kingdom');
    const canada = await chat(member, 'Cafes in London, Canada', [[['search_places', { what: 'cafe', near: 'London, Canada' }]], 'Nothing there.']);
    assert.match(canada.outputs[0].searched, /Ontario/u);
    assert.equal(canada.items.length, 0, 'places on another continent are not nearby');
    assert.ok(services.log.length > before);
  });

  await t.test('without permission nothing is searched and nothing is invented', async () => {
    for (const problem of ['off', 'denied', 'unavailable', 'timeout']) {
      const before = services.log.length;
      const refused = await chat(member, 'Find a pharmacy near me', [[['search_places', { what: 'pharmacy', category: 'pharmacy' }]], 'Which town should I search?'],
        problem === 'off' ? { location: { ...on, around: false } } : { position: { problem } });
      assert.match(refused.outputs[0].error, /Ask which town/u);
      assert.equal(refused.items.length, 0);
      assert.equal(refused.asked.length, problem === 'off' ? 0 : 1);
      assert.equal(services.log.length, before);
    }
  });

  await t.test('other questions never touch the location', async () => {
    const plain = await chat(member, 'Write a poem about the sea', ['Waves.']);
    assert.equal(plain.asked.length, 0);
    assert.equal(plain.requests[0].tools, undefined);
    assert.doesNotMatch(plain.seen, /PLACES\./u);
    const old = await chat(member, 'Find a pharmacy near me', ['Which town?'], { location: null });
    assert.equal(old.requests[0].tools, undefined, 'a page that can’t show cards gets no search');
  });

  await t.test('nobody can answer for someone else', async () => {
    const pending = await chat(member, 'What cafes are near me?', [[['search_places', { what: 'cafe' }]], 'I could not find you.'], { answerAs: other, position: here }).catch((error) => error);
    assert.ok(pending.asked.every(({ status, content }) => status === 404 && content.error === 'location_request_missing'));
    assert.equal(pending.items.length, 0);
  });

  await t.test('no result, rural areas and failing services are reported honestly', async () => {
    const none = await chat(member, 'Any nothing shops near me?', [[['search_places', { what: 'nothing shop' }]], 'I found nothing.']);
    assert.match(none.outputs[0].result, /Do not name places yourself/u);
    const rural = await chat(member, 'Restaurants near Remote Fell', [[['search_places', { what: 'restaurant', near: 'Remote Fell' }]], 'Nothing nearby.']);
    assert.equal(rural.outputs[0].cards_shown, 0);
    services.state.google = 500;
    const failed = await chat(member, 'Restaurants near me', [[['search_places', { what: 'restaurant' }]], 'The service is down.']);
    assert.match(failed.outputs[0].error, /could not be reached/u);
    services.state.google = 429;
    const full = await chat(member, 'Pharmacy near me', [[['search_places', { what: 'pharmacy', category: 'pharmacy' }]], 'Here.']);
    services.state.google = 200;
    assert.equal(full.items[0].provider, 'osm');
    assert.equal(full.items[0].limited, 'allowance');
    assert.ok(full.items[0].places.every(({ rating }) => rating === undefined), 'OpenStreetMap has no ratings');
    assert.match(full.outputs[0].limitation, /not available/u);
  });

  await t.test('ratings can’t be promised without a source for them', async () => {
    services.state.google = 429;
    const rated = await chat(member, 'Pharmacy with 4.5 stars near me', [[['search_places', { what: 'pharmacy', category: 'pharmacy', min_rating: 4.5 }]], 'Ratings are not available.']);
    services.state.google = 200;
    assert.equal(rated.items.length, 0);
    assert.match(rated.outputs[0].limitation, /Star ratings/u);
  });

  await t.test('distance, weather and the member’s area', async () => {
    const facts = await chat(member, 'How far is London from me, what’s the weather here and where am I?', [[['calculate_distance', { to: 'London' }], ['get_weather', {}], ['get_user_area', {}]], 'About 99 miles.']);
    assert.match(facts.outputs[0].straight_line, /^\d+ miles$/u);
    assert.equal(facts.outputs[1].current.temperature_2m, 7.4);
    assert.equal(facts.outputs[2].area, 'Grantham');
    const forecast = services.log.findLast(({ service }) => service === 'forecast').query;
    assert.equal(forecast.latitude, home.latitude.toFixed(2));
    const off = await chat(member, 'What’s the weather here?', [[['get_weather', {}]], 'Which town?'], { location: { ...on, weather: false } });
    assert.equal(off.asked.length, 0);
  });

  await t.test('local events add only the name of the town to a web search', async () => {
    searches.length = 0;
    await chat(member, 'What’s happening near me this weekend?', ['A fair. [[S1]]'], { position: { ...here, label: 'Grantham' } });
    assert.match(searches[0], /Grantham/u);
    assert.doesNotMatch(searches[0], /52\.|-0\.6/u);
    const off = await chat(member, 'What’s happening near me this weekend?', ['Which town?'], { location: { ...on, web: false } });
    assert.equal(off.asked.length, 0);
    assert.equal(searches.length, 1);
  });

  await t.test('text tool calls work for models without their own', async () => {
    const written = await chat(member, 'Find a cafe near me', ['<tool_call>{"name":"search_places","arguments":{"what":"cafe"}}</tool_call>', 'Here you go.'], { native: false });
    assert.ok(written.items[0].places.length > 0);
    assert.equal(written.message.text, 'Here you go.');
    assert.match(written.requests[0].messages[0].text, /search_places/u);
  });

  await t.test('temporary chats keep working, and leave nothing behind', async () => {
    const rows = () => db.prepare('SELECT count(*) AS count FROM place_replies').get().count;
    const before = rows();
    const one = await chat(member, 'Restaurants near me', [[['search_places', { what: 'restaurant' }]], 'Here.'], { temporary: [] });
    const { search, ids, provider } = one.items[0];
    const next = await chat(member, 'Which is the closest one?', [[['refine_places', { sort: 'nearest', limit: 1 }]], 'This.'],
      { temporary: [{ role: 'user', text: 'Restaurants near me' }, { role: 'assistant', text: 'Here.' }], location: { ...on, previous: { search, ids, provider } } });
    assert.equal(next.items[0].places.length, 1);
    assert.equal(rows(), before);
  });

  await t.test('shared chats, exports and branches don’t show where the member was', async () => {
    const reply = await chat(member, 'Restaurants near me', [[['search_places', { what: 'restaurant' }]], 'Here are some places.']);
    await ok(`/conversations/${reply.id}/sharing`, member, 'PATCH', { email: other.email, role: 'viewer', confirmed: true }).catch(() => undefined);
    const shared = sharedConversation(db, member.account, reply.id, { owner: other.account }, 'viewer');
    assert.ok(!JSON.stringify(shared).includes('"places"'));
    const branch = randomUUID();
    await ok(`/conversations/${reply.id}/branch`, member, 'POST', { id: branch, messageId: reply.message.id });
    assert.equal((await ok('/conversations/' + branch, member)).messages.at(-1).places[0].ids.length, reply.items[0].ids.length);
    const exported = JSON.stringify(await ok('/account/export', member));
    assert.ok(!exported.includes('Aurora') && !exported.includes(String(home.latitude)));
    await ok('/conversations/' + branch, member, 'DELETE');
    assert.equal(db.prepare('SELECT count(*) AS count FROM place_replies WHERE conversation = ?').get(branch).count, 0);
  });

  await t.test('photos and place names go through the server, within limits', async () => {
    forgetLimits();
    assert.deepEqual(await ok('/places/photo', member, 'POST', { name: 'places/aurora/photos/p1' }), { url: 'https://lh3.googleusercontent.com/places/p1' });
    assert.equal((await api('/places/photo', member, 'POST', { name: '../../secret' })).status, 400);
    assert.equal((await ok('/places/areas', member, 'POST', { query: 'London' })).areas[0].detail, 'England, United Kingdom');
    assert.deepEqual((await ok('/places/areas', member, 'POST', { query: 'Nowhereville' })).areas, []);
    services.state.areas = 500;
    assert.equal((await api('/places/areas', member, 'POST', { query: 'Leeds' })).content.error, 'places_unavailable');
    services.state.areas = 200;
    assert.equal((await api('/places/repeat', member, 'POST', { search: { what: 'x' }, ids: [] })).status, 400);
    forgetLimits();
    const search = { what: 'cafe', radius: 5000, filters: {}, sort: 'best', limit: 5 };
    const codes = [];
    for (let index = 0; index < 10; index += 1) codes.push((await api('/places/repeat', member, 'POST', { search, ids: [], exact: false, position: home })).status);
    assert.ok(codes.includes(200) && codes.at(-1) === 429, codes.join());
  });

  await t.test('without a Google key OpenStreetMap answers, without ratings', async () => {
    await stop();
    server = await start(createPlaces(db, {}, access));
    assert.deepEqual((await ok('', member)).places, { ratings: false });
    const before = services.log.filter(({ service }) => service === 'google').length;
    const courts = await chat(member, 'Show me basketball courts nearby', [[['search_places', { what: 'basketball court', category: 'sports_court' }]], 'Here.']);
    assert.deepEqual(names(courts.items[0]), ['Example Basketball Court']);
    assert.equal(courts.items[0].limited, 'unconfigured');
    assert.deepEqual(courts.items[0].places[0].open, { now: true, always: true });
    assert.equal(services.log.filter(({ service }) => service === 'google').length, before);
    const { headers, query } = services.log.findLast(({ service }) => service === 'osm');
    assert.match(headers['user-agent'], /HabibiIntelligence/u);
    assert.ok(query.viewbox.split(',').every((value) => value.split('.')[1].length <= 3));
  });

  await t.test('names the town around a position, or the district in the countryside', async () => {
    const near = async (nearby) => { services.state.nearby = nearby; try { return await createAreas(services.areas).nameOf(home); } finally { delete services.state.nearby; } };
    assert.equal(await near([{ bua: 'Leeds (Leeds)', admin_district: 'Leeds', distance: 18 }]), 'Leeds');
    assert.equal(await near([{ bua: 'City of Westminster', admin_district: 'Westminster', distance: 13 }, { bua: 'Islington', admin_district: 'Islington', distance: 1400 }]), 'City of Westminster');
    assert.equal(await near([{ bua: null, admin_district: 'Highland', distance: 6000 }]), 'Highland');
    assert.equal(await near([]), undefined);
  });

  await t.test('logs hold no position, place or question', () => {
    const text = logs.join('\n');
    for (const secret of ['52.9', '-0.64', 'Aurora', 'restaurant', 'Grantham', placesKey]) assert.ok(!text.includes(secret), secret);
  });
});
