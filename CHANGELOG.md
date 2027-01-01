# What changed

Newest first. Every push gets an entry: what changed, why, and what to look at.

## 1 January 2027: steps for the UI refresh

Why: the to-do list only said "UI refresh", with no way to start.

- `TODO.md` now breaks it into steps under Design: pick a reference app, try a few looks, choose one, rebuild it here, then check it on phones.
- It's still the collaborator's job, and no page has changed.
- Only words changed, so no tests were run.

## 1 January 2027: README after the bug hunt

Why: it was written before the bug hunt landed.

- It covers the made-up group chats, what they don't prove, and what the bot handles now, including its 9am to 10pm limit.
- The download links in `CONTRIBUTING.md` and `docs/TEST.md` use the new GitHub username.
- The license names lttjiong, the GitHub username.
- Only words changed, so no tests were run again.

## 1 January 2027: a bug hunt with whole group chats

Why: every real chat so far has broken something, so this ran about 100 made-up ones from the first text to a set time, plus thousands of random ones, and fixed what broke. Over 100 bugs, by a rough count.

The worst ones, where it quietly got the plan wrong:

- "ok 7:30" was taken as "ok", and 8pm got locked in.
- If the only guest dropped out and the organizer texted a new time, the plan was cancelled. Now the guest is asked about the new time.
- "ill be 15 late but yes" counted as can't come, and "i work until 6:30" as free until 6:30.
- "30 minute call" was an hour, "mon-thurs" was a guest called Mon-thurs, and "mornings only" a guest called Mornings.
- "anytime after 8" about Friday opened up every day of the week.
- "tues 5-8, weds 6-9" used the overlap for both days. Each day keeps its own hours now.

What else changed:

- Dinner, lunch, brunch and breakfast get sensible hours when none are given, and keep them when the day moves.
- A guest's own idea ("could we do 12 instead") goes to the organizer, even if they'd only offered 11.
- "Is this still happening", "huh" and "whats the plan" get the plan instead of a thumbs up.
- Guests' questions are passed to the organizer, and "main st lanes" after "where is it" becomes the place.
- Every yes or no from the organizer gets an answer back.
- It says so when a time is outside 9am to 10pm, when one text holds two plans, and when a phone joins a second plan.

Not tested: real AI. There was no key here, so every chat ran with AI off or with made-up AI answers. Nothing here was tried on real phones either.

Look at `test/group-chats.txt` (the chats, and how each should end), `test/group.js` (runs them), `test/group-random.js` (makes random ones), and `core/parser.js` and `core/engine.js` for the fixes.

## 1 January 2027: README brought up to date

Why: it still said nobody outside the project had used it.

- It now says what real phones have shown, what still isn't proven, and what comes next.
- Names in the examples and tests from the PR debrief are made up now.

## 1 January 2027: lunch with Jo

Why: a new lunch was sent four times while an old plan was still open and never understood, and the lunch itself ended for good when Jo said no and then yes.

- A different plan sent while one is open gets a question: "new" cancels the old one and starts it, "keep" carries on.
- "2hr" stretches a plan that starts at 1pm to 1-3pm. A length that didn't fit is remembered and used when the hours change.
- One exact time isn't asked about again after "yes" to the plan.
- "That works but I can also do before and later" opens up the whole day.
- If the only guest drops out and then can come after all, the plan comes back, unless the organizer has moved on or cancelled it.
- A stretch too short for the plan says so, "hi" in the middle of a plan says where it stands, and cancelling doesn't claim to have told people who never opened the link.
- "1 hr 1pm" was read as 1 hour 1 minute, and "1pm lunch" was titled "Pm lunch".
- Look at `isAnother` in `web/app.js`, `startPlan`, `confirmPlan` and `handle` in `core/engine.js`, and `test/lunch.test.js`.

## 1 January 2027: full names, and the rest of the PR debrief

Why: a real plan with two full names turned into four people, and neither a correction nor the form could fix it.

- "priya raman and daniel lee" is two people. When only one side has two words, like "maya leo and sam", it's still three.
- Saying the full names again puts split ones back together, and the form is taken word for word.
- "yes it's right" is a yes, with either kind of apostrophe.
- A window like 2:15 to 6pm no longer loses its last 15 minutes. It can start at 2:15, and then on the half hours.
- The first question about times says how to answer, instead of "take out any that don't work".
- Look at `peopleIn` and `listed` in `core/parser.js`, `joinNames` in `core/engine.js`, `startsIn` in `core/scheduler.js`, and `test/full-names.test.js`.

## 1 January 2027: a plan with nobody in it

Why: "2hr 30 min pr debrief tmrw" after a cancelled dinner got "The dinner is cancelled, so nothing to do."

- A plan that doesn't say who it's with is kept, and the bot asks. Just the names is enough of an answer, and "never mind" drops it.
- "hr 30 min" is an hour and a half. It was read as 30 minutes.
- A text it can't read after a cancelled plan is told how to start a new one.
- Look at `isPlan` and `withWho` in `web/app.js`, and `test/ask-who.test.js`.

## 1 January 2027: second round with real people

Why: a friend planning "4 hours of roblox" answered the name question with "on friday", and the day was lost.

- A day, time, length or person sent instead of a name is added to the plan, and the bot asks for the name again. "Joyce, on friday" works too.
- Changing the day or hours keeps the length when AI leaves it out. It used to go back to an hour.
- A plan that could land on any of several days says "sometime Sat Jan 2 to Fri Jan 8", so it doesn't read like a week-long event.
- After a plan is cancelled, a text that isn't about planning gets told how to start a new one instead of a thumbs up.
- Look at `nameAndMore` in `web/app.js`, `checkPlan` in `core/parser.js`, and `test/second-round.test.js`.

## 1 January 2027: see texts as they happen

Why: during a test there was no easy way to see what people sent and what the bot said back.

- It also prints each AI call, with how long it took and what it read, and the startup line says whether AI is on.
- `npm run watch` runs the app and prints every text in and out, with phones shown as their last four digits. `npm start` still prints none of them.
- Look at `watched` in `web/text.js`.

## 1 January 2027: bugs found by the first real people

Why: a friend texted a 3pm to 9pm plan and couldn't get the bot to say 6 hours.

- Lengths over 4 hours were quietly cut to 4. Now any length that fits the day is kept, and one that doesn't fit is said out loud.
- "It lasts from 3pm to 9pm" and "it's the whole time" now set the length. When only the hours are given, it still guesses an hour, but says how to fix it.
- "Ok fine" and similar now accept the plan.
- Look at `minutesIn` and `LASTS` in `core/parser.js`, `tooLong` and `OK_FINE` in `core/engine.js`, and `test/length.test.js`. The AI instructions changed by one line and haven't been measured again.

## 1 January 2027: bugs found before the first real test

Why: texting, AI and email had only been tried against stand-ins, so the code was checked against what the real services document, and every path was read and run through 800 made-up conversations.

**Would have broken the first test**
- Linq would have refused every text. It wants the message inside `message`, and the stand-in in the tests had the same mistake.
- Claude Haiku 5.5 thinks before it answers, and that counted towards a 600-token cap, so answers could be cut off and the plain rules used without anyone knowing. Effort is now low, there's room for the answer, and a failure is logged.

**Fixed**
- "I can join sunday" was taken for a join code, so the answer was lost.
- If the text with the group link failed, the link was never sent again.
- Two quick texts from someone new started two plans.
- A locked plan with an unanswered question never ended, so the organizer couldn't start another by text.
- A guest couldn't start their own plan by text after the first one was over. And "had so much fun with Maya" from the organizer started a new plan.
- STOP was ignored from someone over a daily limit.
- A failed text could make someone who had just joined another plan miss its first question, and someone the organizer had reset could still get a queued text.
- One failed email could be lost for good after someone's second email. "Stop emails" now also works on one about to go out.
- Long email subjects with an accent or emoji were cut off at 40 characters.
- An organizer with no open times who added a corrected calendar wasn't offered new ones.
- "with Alex was so fun" no longer finds someone called Was.
- The page could briefly go back to an older version after an answer. It now says when a calendar has monthly or yearly repeats it can't read, and that a new upload replaces the last.

**Faster**
- Up to 10 texts and 5 emails go out at once, so one slow answer doesn't hold up every plan.
- Pages that haven't changed aren't downloaded again.
- Calendars are merged on the phone before they're sent, so big ones aren't refused.
- Everything else was fast enough to leave alone: with 30 people over two months, nearly every request took under 20 ms.

**Not tested yet**: still no real Linq, Claude or Gmail account. The accuracy numbers in the README were measured before this AI setting.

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
