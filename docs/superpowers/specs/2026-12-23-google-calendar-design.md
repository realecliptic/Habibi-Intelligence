# Google Calendar integration: design

Requested by the owner on 23 December 2026. The brief is the specification. This records the choices it left open.

## Approaches considered

1. **A separate Google Cloud project for Calendar, the Calendar REST API from the Pi, and preview cards that only the backend can execute (chosen).** Revoking a grant removes every permission a person gave to that Google project, so sharing the sign-in project would make “Disconnect” end Google Sign-In consent too, and could trigger the security events that sign a member out everywhere.
2. **Add Calendar scopes to the sign-in project.** One consent screen fewer, but a downgrade or disconnect could not be enforced without disturbing sign-in and Cross-Account Protection.
3. **Google's hosted Calendar tool server or an aggregator.** Less code, but calendar access tokens would pass through an AI provider or a paid third party. Both are ruled out by the brief.

## Shape

- **Worker**: adds the OAuth callback `GET /api/calendar/callback`, which needs the member's session, and forwards the one-time code to the Pi. It holds no Google secret.
- **Pi** (`backend/calendar/`): the OAuth client secret, encrypted refresh tokens, the API client, reading and availability, change proposals, and the AI tools.
- **Browser**: a settings page, event cards, and confirmation cards. It never receives a token.

## Decisions

- **Scopes.** Read only: `calendar.calendarlist.readonly` and `calendar.events.readonly`. Read and edit: `calendar.calendarlist.readonly` and `calendar.events`. Availability is computed from events, so no free/busy scope. A downgrade revokes the grant at Google first and then asks for the narrower one.
- **OAuth.** Authorisation code with PKCE. The state is random, stored as a hash, single use, valid for ten minutes, and bound to the account and to the session that started it.
- **Tokens.** Refresh tokens are sealed with AES-256-GCM under a key derived for this purpose only. Access tokens stay in the Pi's memory.
- **Reading on demand, not mirroring.** Range queries with a 30-second memory cache and conditional requests (ETags). Sync tokens and push channels are not used: they need a stored or in-memory copy of whole calendars, and channels need renewal and a public receiver, for data this app shows only when asked.
- **AI.** Read tools return real events with short references such as `e3`. Write tools can only create a proposal. Tools use each provider's native tool calls, with a validated text protocol if a model rejects them. Calendar access is allowed per AI provider and per calendar.
- **Untrusted content.** Tool results are JSON marked as data. Once an event description has been read, no further tool runs in that reply. Guests must be addresses the member typed or that the event already has. Links the model composed itself are removed.
- **Proposals.** Stored with owner, revision, expiry (one hour), the previous event and its ETag. Confirming switches `pending` to `executing` atomically, checks the calendar and event again, and sends `If-Match`. New events get an ID derived from the proposal, so a repeat cannot create a second event. A lost answer becomes `unknown` and can be checked again.
- **Recurring events.** This event, this and following, or all. “This and following” inserts the new series first and removes it again if the old one can't be shortened.
- **Sharing.** Replies that used calendar data, and later replies that had them as context, are marked. Shared chats and their AI context get a placeholder instead.
- **School timetable.** Read only, labelled as lessons, never written to Google. The AI reaches it through the same permission as the calendar.
- **Disconnecting** revokes the grant at Google and deletes the connection, proposals, stored cards and cache. Reply text stays in the chat, which the page says.

## Left out

Google Tasks, calendar administration, out-of-office, focus-time and birthday events (shown, not edited), and pushing changes from Google to an open page.
