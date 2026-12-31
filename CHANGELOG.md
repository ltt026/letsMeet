# What changed

Newest first. Every push gets an entry: what changed, why, and what to look at.

## 31 December 2026: everything is on `main`

- `main` now has the web version, any dates, texting and email. Before this it only had the first demo.
- The README says plainly what works and what hasn't been tried for real.

## 31 December 2026: real texts and email

Why: with only a link, people had to keep the page open or keep checking it. Hearing about it, and answering in your own words, is the point of this app.

**New**
- **Texting, both ways** (`web/text.js`, through Linq). Start a plan by texting the bot, or open a link, tap "Answer by text" and send the message that opens. After that everything happens by text: questions, answers, nudges, changes and the final time.
- **Email updates** (`web/mail.js`), for people who'd rather not text. One email when something needs them, with a button that signs them in. Replies to emails aren't read yet.
- Both are off until they're set up in `.env`. Start from `.env.example`, and see `docs/TEST.md` for a free test with friends.

**Safety**
- Phone numbers aren't stored, only Linq's ID for each chat. Incoming texts have to be signed by Linq.
- Limits on texts and emails per person, per plan and per day. Email stops after three that nobody opens.

**Fixed**
- "yep works" wasn't read as a yes.

**Not tested yet**: Linq's real service and real Gmail. Both were tested against stand-ins built from their documentation.

## 31 December 2026: plans on any date

**New**
- Plans can cover any dates in the next year, up to 62 days each: "tomorrow night", "this weekend", "jan 15, 18 or 20", "fridays in march after 6". With no date, the link version looks at the next 7 days.
- Guests can answer with dates ("only the 13th") or ask for a day outside the plan, which goes to the organizer.
- Labels show the date whenever a weekday alone could be unclear.
- Long stretches offer days from across the whole range, not just the first few.

**How it works**
- `core/dates.js` finds dates and numbers each day from the plan's first one. `frame` in the code means the days one plan covers.
- Dates the rules read are exact, so AI only fills in ones they don't know, like "valentines".

**Fixed**
- "thursdays" for a plan that's after 7pm offered each Thursday twice, once from 9am.
- Plans were deleted 30 days after the last message, even if the event was later. Now it's 30 days after the event.
- A text sent after all of a plan's dates had passed caused an error.

**Speed**: calendars are sorted once and then searched. The slowest message for 30 people over 62 days takes about 0.1 seconds.

**Not tested yet**: the changed AI prompts against live AI. The earlier accuracy numbers were measured before dates existed.

## 31 December 2026: a real web version

**New**
- `web/`: a working server. The organizer says what they're planning, approves it, and gets one link for the group chat. Everyone else picks their name and answers. No accounts, phone numbers or packages.
- Private to each person: guests see names and statuses, never each other's messages. Names can be claimed once, and the organizer can reset one.
- Calendar files are read on the phone. Only busy hours are sent.
- Daily limits on the server, per person, plan, address and for the whole service, plus one cap on AI. Opening more plans doesn't get around them.
- `docs/LAUNCH.md`: costs, rules and the order to build things in.

**Moved**
- The demo is in `demo/`, unchanged for anyone using it. Shared logic is in `core/`, used by both.
- What each screen says (`core/view.js`) is now one copy instead of two.

**Fixed**
- Two groups planning in the same week would have got the same calendar event ID, so one invite could replace the other.
- A server in another time zone would have shifted every time. Plans now keep their own clock (`core/zone.js`).
- "dinner with maya leo and sam" added only Sam when nobody was a saved contact.
- Answering "Who's it with?" with just names didn't work.

**Checked and left alone**
- Speed. A text takes 1 to 4 ms, a request about 0.3 ms, and a 30-person plan is 62 KB, so storing messages separately isn't worth it yet.

**Not tested yet**: real phones, live AI on the server, the `Dockerfile`, or a real host.

## 31 December 2026: adding people by number

- Adding someone the bot has no number for no longer stalls the plan.
- Numbers never go to AI, and STOP blocks the number, not the name.
- 40 AI reads a day per chat and 20 per person, which cancelling doesn't reset.
