# Location Services

Members can turn on Location Services under **Settings → Privacy → Location Services** and ask about places around them. Answers are place cards and a map, filled in by the app from Google Maps or OpenStreetMap. The design and the reasons behind it are in [the design document](docs/superpowers/specs/2026-12-23-location-services-design.md).

**Status: in review since 23 December 2026. Not live.** It works without any key, from OpenStreetMap and without ratings. Ratings, reviews, prices, photos and the map need the Google Cloud setup below.

## Architecture

```
Browser ── Worker ── Tunnel ── Pi ── Google Places, or OpenStreetMap
 position    relay              AI tools, search, filters, allowance
 cards, map
```

| Part | Where |
|---|---|
| Settings, permission, finding the position | `src/location.ts`, `src/components/LocationSettings.tsx` |
| Shared rules: when a question is about places, distances, links | `src/location-contract.ts` |
| Cards and map frame | `src/components/PlaceCards.tsx`, `functions/_location.ts`, `public/places-map.js` |
| AI tools | `backend/places/tools.mjs` |
| Filters, ranking, duplicates, free allowance | `backend/places/search.mjs` |
| Google and OpenStreetMap clients | `backend/places/google.mjs`, `osm.mjs` |
| Towns, postcodes, weather | `backend/places/areas.mjs` |
| Opening hours | `backend/places/hours.mjs` |

## How a question works

1. The app decides whether a message can be about places. Other messages get no location tools, and nothing asks for a position.
2. The AI chooses a tool and what to look for: `search_places`, `refine_places`, `show_place`, `calculate_distance`, `get_weather` or `get_user_area`. A named town always comes before the member's position.
3. If a position is needed, the backend asks the open page for it. The page follows the member's settings and shows “Using your location…”. If they are off, or the browser refuses, the AI is told so and asks for a town.
4. The backend searches, applies every filter, removes duplicates and ranks. A place without the needed information never counts as a match, and no requirement is dropped silently.
5. The app shows the cards. The AI learns how many there are and which filters were applied. It never gets names, ratings or the position, because Google doesn't allow its place details to be used by other AI models.

## Free allowance

| Item | Google's free monthly amount | Limit in the app | Quota to set at Google |
|---|---|---|---|
| Text Search (Enterprise fields) | 1,000 | 30 a day, 930 in 31 days, 15 per member a day | 32 a day |
| Place photos | 1,000 | 30 a day, 930 in 31 days, 15 per member a day | 32 a day |
| Map loads | 10,000 | Opened by the member | 300 a day |

Prices from [Google's list](https://developers.google.com/maps/billing-and-pricing/pricing), checked on 23 December 2026. A quota is a hard stop. A budget only sends an email. When the day's searches are used up, cards come from OpenStreetMap without ratings, and say so.

## Google Cloud setup (owner)

The quotas come **before** the keys, so nothing can cost money at any point. Google may name a quota slightly differently from this list.

1. [Create a new project](https://console.cloud.google.com/projectcreate), for example `habibi-maps`. Keep it apart from the sign-in and calendar projects.
2. Under **Billing**, link a billing account. Google Maps Platform needs one even for the free amounts.
3. Under **APIs & Services → Library**, enable only **Places API (New)** and **Maps JavaScript API**.
4. Open **Google Maps Platform → Quotas** and set for **Places API (New)**: `SearchTextRequest per day` 32, `GetPhotoMediaRequest per day` 32, and `per day` of every other method (Nearby Search, Place Details, Autocomplete) 0. For **Maps JavaScript API**: `Map loads per day` 300, and everything else that has a daily limit 0.
5. Reload the page and check that the new values are shown.
6. Under **Credentials**, create two API keys:
   - **Server**: API restriction **Places API (New)** only. If the Pi has a fixed public address, restrict it to that address too.
   - **Browser**: website restriction `https://intelligence.habibiland.org/*`, API restriction **Maps JavaScript API** only. This key is visible to members by design, so the restriction matters.
7. Put them into the Pi's backend environment (`ssh -t pi 'sudoedit /etc/habibi-intelligence/backend.env'`) and restart the backend. Never send the server key in a chat.

```
GOOGLE_PLACES_KEY=…
GOOGLE_MAPS_BROWSER_KEY=…
```

8. Optional: a budget of £1 with an email alert, as a second warning.

To turn Google off, remove both lines and restart. The app goes back to OpenStreetMap.

## Privacy

- Off by default, set per account in each browser. The browser asks its own question before a precise position.
- A position goes with the one question that needs it. It isn't stored on the server, written to logs or given to an AI provider. The page forgets it after ten minutes or when it closes.
- Google and OpenStreetMap get the search and a box around the member, rounded to about 100 metres. Requests come from the Pi, without a name or account. When a member opens the map, their browser connects to Google.
- Approximate mode uses the town Cloudflare already knows from the connection, rounded to about 10 kilometres.
- Chats store the search, the named area and the source's place IDs. After a reload, details are fetched again when the member asks.
- Shared chats never show the cards or their search.
- The map runs in an isolated frame, so Google's script can't reach chats or sign-ins.

## Limits

- The AI can't describe or recommend a single place in its own words. Google's terms don't allow it, so the cards carry the facts.
- OpenStreetMap has no ratings, reviews, prices or photos, and its opening hours are often missing.
- Dietary needs and products (“USB-C cable”) are part of the search words. Neither source confirms them, so there is no strict filter.
- “Under £15” only works where Google gives a price range per person. Places without one are left out.
- Distances are straight lines. There are no travel times, because routing has its own charges.
- “What's on in my town” uses web search, with the name of the town, and only when a member has allowed it.
- Apple Maps can't open a business page by its Google ID, so it gets the point and the name.
- Finding the member needs an open page. Guests don't have Location Services.

## Release and rollback

The database moves from schema 21 to 22 (`place_replies`, `place_usage`). The Pi and the Worker can be released in either order. To go back, restore the previous Pi code, run `backend/rollback-v22.sql`, then roll back the Worker.

## Try it locally

`HI_FIXTURE_PLACES=1 HI_FIXTURE_GEMMA=1 node tests/local-workspace.mjs` starts the workspace with invented places and scripted replies. `HI_FIXTURE_PLACES=osm` shows it without Google. The prompts are in `tests/places-demo.mjs`.
