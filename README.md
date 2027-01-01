<div align="center">

# letsMeet

**Find a time to meet by text. No grid to paint, no one to chase.**

![Status](https://img.shields.io/badge/status-testing_with_friends-ffd02e?style=flat-square&labelColor=15130a)
![Dependencies](https://img.shields.io/badge/dependencies-none-1c4fe0?style=flat-square&labelColor=15130a)

<img src="docs/one-text.png" alt="Maya's phone, with one text listing the open times to keep or turn off" width="860">

</div>

## The idea

When2meet makes everyone paint a grid, then leaves you to nag people and pick a time. Here, one person texts what they need:

> 1 hr project meeting next week w/ Maya, Leo, and Sam if he can

The bot checks calendars, asks each person **once**, settles on a time and sends the invite. If someone's answer can't change the result, they never get asked.

## Where it is right now

**Built, and passing its tests:** planning by text, by a shared web link, or with email updates, on any dates in the next year.

**Being tried for real:** on 1 January 2027, friends started texting it from their own phones, through Linq's free plan and with AI reading on. Each round found bugs, and each fix has a test and a note in [CHANGELOG.md](CHANGELOG.md).

**Tried hard with made-up chats:** the same day, about 100 pretend group chats and thousands of random ones went through the bot, from the first text on. That turned up over 100 more bugs, now fixed, and the [chats](test/group-chats.txt) run with every test. They ran without real AI, so they show the rules hold up, not that the AI reads people right. New chats were still turning up a bug or two at the end, so expect more.

**Not proven yet:** no real plan has made it all the way to a set time. Email and the hosting file have only been tested against stand-ins. It isn't online, so it runs on one laptop and stops when the laptop does.

| Way in | State |
|---|---|
| [Simulated phones](demo) | Works. Good for showing someone the idea |
| Web link | Works on your own computer |
| Texts, through Linq | Works with real phones, still being tested ([guide](docs/TEST.md)). On the free plan, 20 people at most, and each has to text the bot first |
| Email updates | Built, needs trying with a real Gmail account |

<div align="center"><img src="docs/web.png" alt="The web version on a phone: starting a plan, picking your name from the link, and the time once it's set" width="760"></div>

## How it works

```mermaid
flowchart LR
    A[Organizer texts the plan] --> P[Bot shows the plan back]
    P --> B[Organizer approves it and picks times]
    B --> C[Everyone else gets one text]
    C --> D{Settled?}
    D -- yes --> E[Locked in, invites sent]
    D -- someone's quiet --> F[Nudge, then the organizer decides]
    F --> D
    E -- plans change --> G[Everyone's told, invite updated]
```

**Settled** means every required person said yes, and no other time could still beat it.

## What it handles

| | |
|---|---|
| **Any dates** | "tomorrow night", "this weekend", "feb 2-20 after 6", "tues 5-8, weds 6-9" |
| **Sensible hours** | Dinner means evening and lunch means midday, unless you say otherwise. Only 9am to 10pm for now, and it says so if you ask for anything else |
| **Natural replies** | "nah but after 8 is fine", "all but 2", "ill be 15 late but yes" |
| **Other ideas** | "could we do 12 instead" goes to the organizer, who decides |
| **Questions** | "is this still happening" gets the plan. "can i bring a friend" is passed to the organizer |
| **Silence** | One nudge, a heads-up to everyone waiting, then the organizer can lock it in |
| **Drop-outs and late yeses** | Everyone hears about it, the organizer picks whether to keep or move the time, and the same calendar event is updated |
| **People who shouldn't be there** | "wrong number", "count me out", STOP |
| **Missing details** | Asks who it's with if you don't say, and takes "on friday" or "make it 2 hours" later |
| **Changes** | Add or remove people, change the length, set a place, cancel |
| **A second plan** | Text a new one while another is open, and it asks whether to switch or keep going. One at a time for now |
| **Calendars** | Several per person, from Google, Apple or Outlook `.ics` files, each on or off |

Every one of these is tested, along with [many stranger ones](EDGE_CASES.md).

<div align="center"><img src="docs/locked-in.png" alt="A locked-in plan after Sam joins late, with a button to update the calendar invite" width="860"></div>

## Reading people

Taps, numbers and a plain "yes" or "no" never touch AI. A small model reads everything else, starting with the organizer's first text, and the organizer approves that plan before anyone is texted.

When it isn't sure, it doesn't guess:

1. It asks the person to confirm its best guess
2. Then it asks for the numbers that work, or an exact format like `Thu 7pm-9pm`
3. Then it tells the organizer, instead of going in circles

Each question gets two AI reads at most, and small talk after a time is locked gets none. On top of that, a chat gets at most 40 AI reads a day and one person 20, and cancelling or starting over doesn't reset them.

**Is one AI read enough?** On 105 replies kept aside while building:

| | Right | Asked to be sure | Wrong without asking |
|---|---|---|---|
| Rules first, AI when unsure (before) | 96% | 1% | 3% |
| **AI first (now)** | **99%** | **1%** | **0%** |
| Two AI reads that must agree | 94% | 3% | 3% |

A second read made the same mistakes as the first, so it wasn't worth twice the calls. First texts are right 94% of the time (78% with rules alone), and the organizer checks every one.

These were measured before plans could cover any dates, and the AI instructions have changed since. The messages were written by AI to sound like students, and the model read them in batches, so real accuracy will be lower. Rerun it with `node bench/two-step.js bench/readings`.

The demo shows a running estimate of what those calls would cost on the API.

## Run it

```bash
npm start      # the web version, at http://localhost:3000
npm run watch  # the same, and prints every text and AI call while you test
npm run demo   # the simulated phones, at http://localhost:8123/demo/
npm test       # runs every test, including the made-up group chats
npm run cases  # rebuilds EDGE_CASES.md
```

It needs Node 22 and nothing else. To use real texts, copy `.env.example` to `.env` and follow [docs/TEST.md](docs/TEST.md). The demo uses only the plain rules when run locally. The web version does too, unless you set `ANTHROPIC_API_KEY`.

## What's in here

| File | Job |
|---|---|
| `core/scheduler.js` | Picks the best time and decides who still needs asking. Pure logic, no AI. |
| `core/contacts.js` | Reads names and phone numbers, and blanks numbers before anything goes to AI. |
| `core/parser.js` | Turns a text into times. Holds the rules, the AI prompt and the checks on what comes back. |
| `core/engine.js` | Runs the conversation, from the first text to the invite. |
| `core/calendar.js` | Reads `.ics` files, including time zones and repeating events. |
| `core/view.js` | What each person's screen says about a plan. |
| `core/dates.js` | Works out which dates people mean. |
| `core/zone.js` | Keeps each plan in its own time zone. |
| `core/cost.js` | Estimates API cost. |
| `demo/` | The simulated phones. |
| `web/` | The real web version: `app.js` answers requests, `store.js` is the database, `ai.js` is the only place that calls AI, `text.js` sends and receives texts, and `mail.js` sends email. |
| `test/` | The tests. `group-chats.txt` holds whole chats and how each should end, and `group.js` explains how to write one. |

## Where it stands

- [x] Full conversation, simulated in the browser
- [x] Calendar import and updating invites
- [x] Web version: one link for the group chat, answered from each person's phone
- [x] Real texts and email updates, so nobody has to keep a page open
- [x] First real texts from real people ([how to run a small free test](docs/TEST.md))
- [x] About 100 made-up group chats, kept as tests
- [ ] A real plan that gets to a set time
- [ ] Online, on a host that stays up, with backups and alerts
- [ ] Asks people to connect their calendar, starting with Google, instead of waiting for a file
- [ ] Texts people right away when given their numbers
- [ ] A UI refresh

Next up: 3 to 5 real plans with friends, all the way to a set time. The order and costs are in [docs/LAUNCH.md](docs/LAUNCH.md), what changed is in [CHANGELOG.md](CHANGELOG.md), the full list is in [TODO.md](TODO.md), the storage plan is in [docs/DATA.md](docs/DATA.md), and setup for collaborators is in [CONTRIBUTING.md](CONTRIBUTING.md).

The people and calendars in the demo are made up.
