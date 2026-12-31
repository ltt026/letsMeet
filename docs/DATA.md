# Storing numbers, contacts and calendars

This is the design for the texting version. The demo keeps everything in the browser and uses made-up numbers.

**The web version needs much less.** `web/store.js` has three tables: `plans` (the plan and its messages), `members` (a scrambled key for each person's browser) and `usage` (daily counts). With texting or email on, it also keeps Linq's ID for each chat, and email addresses until the plan is deleted. There are no phone numbers or accounts, addresses are kept only as a daily scrambled code, and a plan is deleted 30 days after anyone last touched it.

## Rules

1. **Contacts belong to the person who added them.** Alex's "Priya" is Alex's nickname for a number. Nobody else can see it.
2. **One record per phone number.** STOP, limits and verification belong to the number, so saving it under a new name doesn't get around them.
3. **Never upload an address book.** Add one person at a time, by text or with the phone's contact picker.
4. **Guests see names, not numbers.** The bot also never says whether a number already uses letsMeet.
5. **AI never gets a phone number.** Numbers are read by rules and blanked first.
6. **Calendars are stored as busy times only.** No event names, places or guests.

## Tables

| Table | Holds | Notes |
|---|---|---|
| `phones` | encrypted number, keyed hash for lookup, verified date, blocked date | one row per real number, in `+17135550134` format |
| `users` | phone, name, time zone | created once someone verifies their number by code |
| `contacts` | owner, phone, nickname | private to the owner |
| `plans` | organizer, title, length, dates, place, state | |
| `participants` | plan, phone, name used, needed or optional, status | |
| `availability` | participant, start, end, free/busy/avoid | deleted after the plan ends |
| `calendars` | user, encrypted access token, which calendars count | |
| `messages` | plan, phone, text | short-lived, for fixing problems |
| `usage` | phone, day, AI reads, texts sent | how the daily limits are enforced |

A plain hash of a phone number can be reversed by trying every number, so the lookup hash needs a secret key kept outside the database.

## Adding someone

- **Has the number:** Alex texts "add Priya 713-555-0134". Her first text says who added her and how to stop.
- **Doesn't have it, or would rather not share it:** Alex forwards a join link. Priya enters her own number. This should be the default, because she agrees to be texted before the bot ever messages her.

## Deleting

Suggested starting points, to check against texting rules and privacy law before launch:

- Messages and availability: 30 days after the plan ends
- Numbers that were added but never replied: 30 days
- Everything about a person: when they ask, except a record that the number is blocked
