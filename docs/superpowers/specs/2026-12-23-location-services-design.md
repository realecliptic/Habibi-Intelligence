# Location Services: design

Requested by the owner on 23 December 2026. The brief is the specification. This records the choices it left open.

## Approaches considered

1. **Google Places with hard daily quotas, OpenStreetMap when they are used up (chosen by the owner).** The only free option with trustworthy ratings, reviews, prices and opening hours. It needs a billing account, so quotas at Google and a smaller allowance in the app both stop before the free amount ends.
2. **OpenStreetMap only.** No billing account at all, but no ratings, prices or photos, and patchy opening hours.
3. **Geoapify or Foursquare.** Geoapify is free without a card but has OpenStreetMap data without ratings. Foursquare's ratings are a paid tier.

Yelp and Apple Maps need paid plans or membership. Public Overpass servers discourage app backends.

## Decisions

- **The AI never sees place details.** Google's terms don't allow other models to work with them. Tools return counts, applied filters and limits, and the app draws the cards. This also keeps invented places and prompt injection from reviews or names out.
- **The position comes from the page, on request.** The backend asks through the reply stream (`{type: "location", id}`) and the page answers with a position or a reason. Nothing travels with a normal message.
- **Approximate is the default mode** once Location Services are on. It needs no permission. Weather and web search stay off until chosen.
- **Strict filters.** Missing data is not a match. Google's rating filter works in half stars, so the app checks the exact value again.
- **Ranking.** Few reviews pull a rating towards 4.0, and distance counts a little.
- **Nothing but place IDs is stored.** Google allows that without a time limit.
- **Map.** Google's own map, because its place data may not be shown on another one. It opens only on request, in a frame without access to the workspace. OpenStreetMap results have links instead of a map.
- **Limits.** 30 searches and 30 photos a day, counted before each request.
- **Weather** can follow Location Services or keep its own chosen place. A chosen place keeps working when Location Services are off.
