# To do

Things to actually build, roughly in order inside each section. What's built and what isn't proven yet is at the top of the [README](README.md).

## Next up

In order. Everything below this section is the longer list.

1. [ ] Set up free texting and do one fake plan with a second phone ([docs/TEST.md](docs/TEST.md))
2. [ ] Add a way to save replies from the demo, with the person's okay, along with what the bot understood and what was right
3. [ ] Run 3 to 5 real plans with friends and note where they get stuck
4. [ ] Email Lilie about 2027 competition dates and small prototype funding
5. [x] Decided and built in the demo: AI reads the organizer's first text, the organizer confirms the plan before anyone is texted, and each person picks which calendars count
6. [ ] Build the kickoff questions (location, format, guests, times)
7. [x] Build the web link version, with the demo moved to `demo/` 
   - [ ] Pick a host and put it online
   - [ ] Try it on real phones, including adding the invite
   - [ ] Turn on AI with a key and a small spending cap
8. [ ] Finish the limits and abuse list before it goes public. The basics are in, enough for a test with friends

## Ground rules for the web app

- [x] **Keep the demo.** It's in `demo/` and still runs. Never delete it. Commit `f2dd8ca` is a full working copy from before the web app.
- [x] Move `scheduler.js`, `parser.js`, `engine.js`, `calendar.js` and `cost.js` to `core/`, used by both the demo and the web app, so there's one copy of the logic
- [x] Keep the demo's tests running with everything else

## Kickoff: what the bot asks the organizer

Read as much as possible from the first text, then ask only for what's missing, in one message. Never a long form.

**Always needed**
- [ ] Guests: who's coming, and who is required or optional
- [ ] Length
- [x] Date range: any dates in the next year, up to 62 days per plan
- [x] Sensible hours by type, so a dinner isn't offered at 9am (meals and nights out so far)
- [ ] More than one plan at a time from the same phone. For now it asks which one to keep, or sends a link to the other
- [ ] Times before 9am and after 10pm
- [ ] Format: in person, video call or phone

**Ask only when it matters**
- [ ] Location if in person, or a link if it's a call (let the organizer say "decide later")
- [ ] Time limits, like "evenings only" or "not before 10am"
- [ ] Answer-by deadline, which sets when nudges go out
- [ ] Minimum number of people for it to go ahead
- [ ] Time zone, if anyone is somewhere else
- [ ] One-time or repeating
- [ ] Title and notes, like an agenda or what to bring

**Behavior**
- [ ] Sensible defaults, shown back for a quick "looks right"
- [ ] Let the organizer change any of these later by text
- [ ] Remember the usual answers for groups that meet often

## Calendar invites

- [ ] Change "Your invite is updated" to "Tap to update your calendar" until updates are automatic
- [ ] Show the organizer as host in the invite notes
- [ ] Test updating and cancelling in the real Google, Apple and Outlook apps
- [ ] Make the organizer the real host: one event on their calendar, with everyone else as guests
- [ ] Send time, place and guest changes automatically
- [ ] Treat Yes/No/Maybe in a calendar app the same as a text to the bot
- [ ] If the organizer has no calendar connected, let the app host and email the invites
- [ ] Collect guests' email addresses (the web link is a good place)

## Calendars and accounts

- [ ] Accounts and a database
- [x] Measured storing messages separately: not worth it. A 30-person plan is 62 KB and loads in under a millisecond
- [ ] **Ask people to connect their calendar**, instead of waiting for them to find the .ics upload on the plan's page. Connect once, and store only busy times
  - [ ] Google first, asking only for `calendar.freebusy`. Needs a Google Cloud project, and 100 people at most until Google reviews it ([docs/LAUNCH.md](docs/LAUNCH.md))
  - [ ] By text: send a private link when the bot asks for times, and when someone says "connect my calendar"
  - [ ] On the web page: a button next to the times, not hidden under "Calendar and other options"
  - [ ] Check again before locking a time in, in case something was added since. Needs saved, encrypted access
  - [ ] Apple, which has no free/busy permission like Google's, so work out how first
- [ ] Keep the numbered list for anyone who hasn't connected

### People with several calendars

The demo merges any number of calendars per person, each with an on/off switch, keeps copied events once, and ignores declined invites. Still to decide or build:

- [ ] When someone connects an account, list their calendars and ask which count. Remember the choice, and ask again when a new one appears. (The demo does this for imported files, with holiday, birthday, family and shared ones unticked to start)
- [ ] Different providers at once, like a Google school account and a personal iCloud
- [ ] Which calendar the meeting gets added to. Ask once, then remember
- [ ] Never add the same meeting to two of their calendars
- [ ] Privacy: read only busy times, so work event names never leave the work account
- [ ] School and work accounts that block outside apps, which need a fallback: the numbered list
- [ ] "Tentative" events: count as busy, or as "would rather not"?
- [ ] Travel time between back-to-back events in different places
- [ ] A calendar that hasn't synced in days, or access that was taken away, should say so instead of looking free
- [ ] All-day events marked busy (trips) versus reminders
- [ ] Events that change after a time is locked: warn the person, don't silently move it

## Getting it to people

- [x] Web link people can answer from any phone
- [ ] App Clip on the same link
- [ ] Real texting, with consent and STOP handled by the provider too
- [ ] Privacy policy

## Text reminders

Nudges for people who haven't answered are built. These are for after a time is set.

- [ ] Text everyone who's coming a reminder before it starts, with the time and place. Decide when: the day before, an hour before, or both
- [ ] Skip the day-before one when the plan was made that same day, and never text overnight
- [ ] Let people turn reminders off without leaving the plan, and let the organizer pick when they go out
- [ ] Move or drop the reminder when the time changes, the plan is cancelled or someone drops out
- [ ] Take "running late" or "can't make it" as a reply, and tell the others

## Reading people

- [x] AI reads the organizer's first text, and the plan is shown back before anyone is texted
- [x] Compared one AI read, two AI reads and rules: one AI read wins (`bench/two-step.js`)
- [ ] Rerun that with real people's messages

## Contacts and numbers

How it should be stored is in [docs/DATA.md](docs/DATA.md).

- [x] Add someone by texting their name and number, at any point in a plan
- [x] Numbers never go to AI, and STOP blocks the number, not the name
- [x] Join link for people the organizer has no number for
- [ ] **Text people right away when the organizer gives their numbers**, like "dinner with Maya 713-555-0134", with no link to pass on
  - [ ] Get a line that can text first. Linq's free plan can't: everyone has to text the bot before it can text them
  - [ ] Turn on numbers for real texts. The demo already asks by number, but `web/app.js` only uses the link
  - [ ] Show the organizer who will be texted, and text nobody until they say yes
  - [ ] First text says who invited them, what it's for and how to stop (see Spam and harassment below)
  - [ ] Keep the link for anyone without a number, or whose text doesn't go through
- [ ] Pick one person from the phone's contacts in the iPhone app, without uploading the address book
- [ ] Verify numbers by code before showing anyone their data
- [ ] Delete numbers that were never used, and everything about a person on request

## Where people can use it

`core/engine.js` only deals in people and messages, so each of these is a new file next to `web/text.js`.

- [x] Web link
- [x] Texts, through Linq (needs trying for real)
- [x] Email updates (needs trying for real)
- [ ] Replying to emails
- [ ] Texts from our own Mac with `imsg`, if it works on the current macOS
- [ ] GroupMe bot
- [ ] Slack app, for clubs, labs and project teams
- [ ] Discord bot
- [ ] WhatsApp, for friends outside the US
- [ ] Instagram and Messenger, if people ask
- [ ] Work out how a bot in a group chat should behave: listen only when mentioned, and ask people privately

## Backend for a real launch

Today it's one Node process and one SQLite file, run from a laptop through a temporary tunnel. Enough for a test with friends, and not for the public. In order:

- [ ] Put it on an always-on host with a disk and a fixed web address, so closing a laptop doesn't stop it
- [ ] Require `APP_SECRET` there, and keep keys in the host's secret settings
- [ ] Automatic database backups, and one practice restore
- [ ] Error alerts, uptime checks and logs, without message contents
- [ ] Run the tests on every pull request, then deploy from main, with a way to roll back
- [ ] Numbered database changes, so an update never breaks saved plans
- [ ] Accounts by verified phone number, so calendars, contacts and limits follow the person instead of one plan (tables in [docs/DATA.md](docs/DATA.md))
- [ ] Save incoming texts before answering "ok" to the provider, and remember which were handled. Today a crash loses them, and the list of repeats is only in memory
- [ ] Load test to find where one process stops being enough
- [ ] Only then: a shared database like Postgres, a job queue, and more than one server. Today "one change at a time per plan" only works inside a single process

## Design

- [ ] UI refresh of the web pages (`web/public/`). Luke's collaborator is doing this one, so leave the look alone until then
  - [ ] Pick one app we love as the reference, and save a few of its screens (Mobbin has plenty)
  - [ ] Try a few looks for the three screens (start, who are you, the plan) in Google Stitch, v0 or Claude Design, and pick one together
  - [ ] Keep it to one font, one accent color and the same spacing everywhere, and cut anything that isn't needed
  - [ ] Rebuild the chosen look in the plain HTML and CSS here. v0 writes React, so copy the look, not the code
  - [ ] Check it on real phones, in light and dark, and watch one person who hasn't seen it make a plan

## Limits and abuse

Must be in place before real texting goes live, since every text and AI read costs money. Already in the demo: one AI read per question, 10 per meeting, 5 per plan, texts cut at 500 characters, one nudge per question, and STOP.

**Spending**
- [ ] Hard monthly caps on AI and texting, with an alert at half. At the cap, AI turns off and the plain rules take over
- [x] Daily AI limits in the shared logic: 20 per person, 40 per chat. Cancelling, starting over or adding people doesn't reset them
- [ ] Count those limits on the server by verified phone number, plus a daily limit per organizer across all their chats and one for the whole service
- [x] Daily limits on texts and emails sent, for the whole service
- [x] Keep API keys on the server only
- [ ] Make the AI useless for anything else: the server builds the prompt and accepts only a short text from a verified number in an active plan, caps the answer's length, and returns only checked times, never the model's words. (The demo already never shows what the model writes to guests)
- [ ] No public "ask AI" address of any kind, and alerts when one number or plan uses far more than usual

**Spam and harassment**
- [ ] Verify the organizer's phone number before they can plan anything
- [ ] Limits on plans per day, guests per plan and new numbers texted per day, starting low for new accounts
- [ ] A guest's first text says who invited them and how to stop. No reply means one nudge, then silence
- [ ] STOP blocks that number across every plan and organizer, not just this one
- [ ] Stop someone being invited, removed and re-invited over and over
- [ ] Let guests block an organizer or report a plan, and pause organizers who get reported
- [ ] Don't pass on links or abusive text in names, titles, places or "running late" messages

**Attacks**
- [x] Limit new plans, joins and new emails per address
- [x] Hard-to-guess web links that expire, and never show one guest's calendar to another
- [x] Check that incoming texts really come from the texting provider
- [ ] Block texts to premium-rate and unexpected countries, a common way to run up bills
- [ ] Keep testing texts that try to give the AI orders
- [ ] Log what hit a limit without storing message contents, and have one switch that stops all sending

## Scheduling gaps

- [ ] More than one plan at a time
- [x] This week, weekends and later weeks
- [ ] Different time zones: guests are told which zone the times are in, but can't see them in their own
- [ ] Repeating meetings
- [ ] Guests bringing someone

## Our own small model

A side project next to the app, not a replacement for Claude until it wins on the benchmark. Worth it for privacy, speed and learning, not cost: AI reading is about $0.07 per 1,000 texts.

- [ ] Collect real replies with permission, and keep some aside that are never trained on
- [ ] Decide the labels: intent, plus which words are days, times and "not"
- [ ] Make a few thousand practice examples, after checking the terms of any AI used to write them
- [ ] Fine-tune a small pretrained model (tens of millions of parameters)
- [ ] Let it say "not sure" and pass those texts to Claude
- [ ] Shrink it and run it on a normal CPU, then try it in the browser
- [ ] Compare rules, this model and Claude in `bench/` on accuracy, speed and cost. To beat: 91% overall, 88% when the rules answer

## Proof it works

- [ ] Time it against When2meet with a real group
- [ ] Rerun the benchmark on about 200 real replies, since today's scores use AI-written ones
