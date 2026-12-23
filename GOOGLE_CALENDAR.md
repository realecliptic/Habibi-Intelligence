# Google Calendar

Members can connect their Google Calendar under **Settings → Integrations → Google Calendar**, then see, add, change and delete events in chat. Every change needs their approval on a card first. The design and the reasons behind it are in [the design document](docs/superpowers/specs/2026-12-23-google-calendar-design.md).

**Status: released on 23 December 2026. It appears once the owner has finished the Google Cloud setup below.** Without the two settings below the integration stays hidden.

## Architecture

```
Browser ── Worker ── Tunnel ── Pi ── Google Calendar API
  cards      relay            tokens, permissions, previews, AI tools
```

| Part | Where |
|---|---|
| OAuth, encrypted tokens, permissions | `backend/calendar/connection.mjs` |
| Google API client | `backend/calendar/google.mjs` |
| Reading, search, availability | `backend/calendar/reading.mjs`, `events.mjs` |
| Previews, approval, execution | `backend/calendar/proposals.mjs`, `repeat.mjs` |
| AI tools and the reply loop | `backend/calendar/tools.mjs`, `conversation.mjs` |
| Return from Google | `functions/_calendar.ts` |
| Settings, cards, information sheet | `src/components/Calendar*.tsx` |

## What it can do

- **Read** any date range, past or future: title, time, place, description, guests, Meet link, reminders, repeats, all-day events. Search by words, check whether a time is free, find free slots. School lessons count as busy but are always listed as lessons.
- **Create** with title, description, time or all day, place, time zone, calendar, colour, guests, repeats, reminders, visibility, busy or free, and a Google Meet link.
- **Change** any of these, and move an event to another calendar. Repeating events: this one, this and following, or all.
- **Delete** with the same three choices.

The AI has nine calendar tools and one for lessons: `list_calendars`, `list_calendar_events`, `search_calendar_events`, `get_calendar_event`, `check_availability`, `find_free_slots`, `propose_create_event`, `propose_update_event`, `propose_delete_event`, `list_school_lessons`. None of them can change a calendar. A `propose_` tool only stores a preview. The button on the card calls a separate address that no model can reach.

## Permissions asked from Google

| Level | Scope | Needed for |
|---|---|---|
| Both | `https://www.googleapis.com/auth/calendar.calendarlist.readonly` | The list of calendars, their names, colours and access level |
| Read only | `https://www.googleapis.com/auth/calendar.events.readonly` | Events |
| Read and edit | `https://www.googleapis.com/auth/calendar.events` | Events, and the changes a member approves |

The broad `calendar` scope is not used. The app also doesn't ask for contacts or email. It is asked for only when a member connects Calendar, never at sign-in. Changing to read only revokes the old permission at Google and then asks for the smaller one.

## Google Cloud setup (owner)

These steps need the owner. None of them asks for billing. The Calendar API itself has no charge within its quota.

**Use a new Google Cloud project, not the one for Google Sign-In.** When someone revokes access, Google removes every permission they gave to that project. With a shared project, disconnecting Calendar would also end their Google Sign-In permission and could trigger a Cross-Account Protection sign-out. The Pi refuses to start the integration with a client from the sign-in project.

1. In [Google Cloud](https://console.cloud.google.com/projectcreate), create a project such as `habibi-calendar`. Don't link a billing account.
2. Open **APIs & Services → Library**, find **Google Calendar API** and press **Enable**.
3. Open **Google Auth Platform → Branding**. App name `Habibi Intelligence Calendar` (a different name from the sign-in app, so people can tell the two apart in their Google Account), your support email, home page `https://intelligence.habibiland.org/`, privacy policy `https://intelligence.habibiland.org/privacy`, terms `https://intelligence.habibiland.org/terms`, authorised domain `habibiland.org`.
4. Open **Audience**. Choose **External**. Leave the publishing status on **Testing** and add yourself under **Test users**.
5. Open **Data Access → Add or remove scopes** and add the three scopes from the table above. The page shows how Google classifies each one. We expect "sensitive".
6. Open **Clients → Create client**, type **Web application**. Under **Authorised redirect URIs** add exactly:
   `https://intelligence.habibiland.org/api/calendar/callback`
   JavaScript origins stay empty.
7. Keep the client ID and client secret private. They go into the Pi's existing backend environment (`ssh -t pi 'sudoedit /etc/habibi-intelligence/backend.env'`):

```
GOOGLE_CALENDAR_CLIENT_ID=….apps.googleusercontent.com
GOOGLE_CALENDAR_CLIENT_SECRET=…
```

Never put the secret in Git, a chat or the Worker.

### Testing, published, verified

| | Testing | Published, not verified | Published and verified |
|---|---|---|---|
| Who can connect | Only listed test users, up to 100 | Anyone allowed into the workspace, up to 100 people in total | No limit |
| What they see | A notice that the app is being tested | "Google hasn't verified this app", then **Advanced → continue** | The normal page |
| Connection lasts | **7 days**, then connect again | Until revoked, or 6 months unused | Same |

Suggested path: stay in **Testing** while you try it, then publish. Verification is optional below 100 people. It would remove the warning page. The verification of Google Sign-In does not cover this: it is a different project and these scopes are new.

If you want verification later, Google asks for: the domain confirmed in Search Console, the home page and privacy policy on that domain, a reason for each scope (the table above), and an unlisted video showing the permission page and how the data is used. It can take several days or longer. Nothing has been submitted.

## Settings page

Connection state, connected account, last update and refresh, calendars with separate **Show** and **AI access** switches, the calendar for new events, AI providers, permission level, disconnect. A member's own calendars start switched on. Shared ones start off. After consent only Gemma may use the calendar, and every other provider has to be switched on.

## Security and privacy

- Tokens never leave the Pi. The refresh token is encrypted (AES-256-GCM, its own derived key), access tokens stay in memory. Backups and account exports contain neither.
- Sign-in at Google uses PKCE and a random, single-use state bound to the member's session for ten minutes.
- Every request checks the owner, the permission level, the calendar's switch and Google's own access role on the server. The AI tools use the same checks plus **AI access**.
- Approval: a preview belongs to one member, has a revision number and expires after an hour. The Pi carries it out once, exactly as shown, after checking the event hasn't changed (ETag). Changes to several events need a second press. "Yes" in the chat does nothing.
- Event text is treated as data. After a description has been read, no other tool runs in that reply. Guests can only be addresses the member typed. Links the AI wrote itself lose their target.
- A lost answer from Google is shown as unknown with **Check again**, never as success.
- Calendar replies are hidden from everyone else in shared chats.
- Disconnecting revokes the permission at Google and deletes the token, previews, cards and cache. The text of earlier replies stays in the chat until it is deleted.
- Logs hold error types, never event content or addresses.

The privacy policy explains this under **Google Calendar**, including Google's Limited Use rules.

## Release

Worker first (the Gemma relay has to accept tools), then the Pi. The database moves from schema 20 to 21.

1. Release the Worker as usual. With the old Pi nothing changes for members.
2. Use the two Pi scripts from [Cross-Account Protection](CROSS_ACCOUNT_PROTECTION.md#release), with schema 20 as the old version, 21 as the new one and `rollback-v21.sql` as the way back. The rehearsal runs on a copy.
3. Add the two settings to the Pi environment and restart. The integration appears.
4. Connect a test account with a **separate test calendar**. Try reading, one new event, one change and one deletion there.

**Turn it off:** remove the two settings and restart the Pi. **Full rollback:** Pi first (stop, `backend/rollback-v21.sql`, old `backend/` and `src/`, start), then the Worker. That removes connections, previews and cards, and keeps all chats. Members can remove access at [myaccount.google.com/connections](https://myaccount.google.com/connections).

## Try it locally

`npx vite build`, then `HI_FIXTURE_CALENDAR=1 HI_FIXTURE_GEMMA=1 node tests/local-workspace.mjs`. It uses a simulated Google with invented events. Prompts with a scripted answer are in `tests/calendar-demo.mjs`.

## Known limits

- Tested only against a simulated Google Calendar. The real service, real models and the return from Google inside the installed iPhone app are still to be checked.
- Event cards in old chats show the event as it was then. Opening, editing or deleting always uses the current event.
- Changes made in Google appear when the app next looks (the cache lasts 30 seconds). There is no live push.
- Birthdays, focus time and out-of-office events can be seen, not edited.
- A series with individually set dates can only be changed as a whole in Google Calendar.
- A calendar question takes two or three model requests. With Gemma this uses more of the free daily allowance than a normal reply.
- Event colour names are Google's English names.
