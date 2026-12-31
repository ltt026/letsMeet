# What changed

Newest first. Every push gets an entry: what changed, why, and what to look at.

## 31 December 2026: a real web version, on `web-app`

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

## 31 December 2026: adding people by number, on `overnight`

- Adding someone the bot has no number for no longer stalls the plan.
- Numbers never go to AI, and STOP blocks the number, not the name.
- 40 AI reads a day per chat and 20 per person, which cancelling doesn't reset.
