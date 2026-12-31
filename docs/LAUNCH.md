# Getting to a real launch

Checked 31 December 2026. Prices and rules change, so check again before paying for anything.

## The order

| | What | Needs | Monthly cost |
|---|---|---|---|
| 1 | **Link in the group chat** (built) | a host | about $0 to $3 |
| 2 | **Real texts, through a third party** (built, not tried for real) | a Linq account | $0 for 20 people, then $100 to $290 |
| 3 | Connect Google Calendar | a domain, a privacy policy, Google's review | domain only |
| 4 | GroupMe bot, if groups there want it | a GroupMe login per group | $0 |
| 5 | Regular texting | US carrier registration | about $3, plus $0.30 to $0.50 a plan |
| 6 | iPhone app with an App Clip | Apple developer account ($99 a year) | |

## Why the link comes first

- **Apple doesn't offer iMessage for bots.** Its business version only lets the customer write first ([CM.com](https://developers.cm.com/messaging/docs/apple-messages-for-business)). Third parties do sell iMessage numbers (see below), but at $100 a month and up.
- **Partiful works this way too.** It spreads by link, then asks for a phone number so it can text reminders.
- **Texting is the expensive part, not AI.** Counting the bot's real messages, a four-person plan takes 24 to 39 message segments, or $0.30 to $0.48 (`node bench/texting-cost.js`, [Twilio prices](https://www.twilio.com/en-us/sms/pricing/us)). AI reading is about $0.07 per 1,000 texts.
- The link goes in the chat people already have, so nobody gets a message from a stranger, and nobody's number is needed.

**The link is the way in, not where people stay.** From it they can switch to texts or leave an email, and close the page. The bot still can't reach someone who never opens the link. The organizer sees who hasn't.

To try it with friends for free, follow [TEST.md](TEST.md).

## Hosting

The app is one Node process and one SQLite file, with no packages to install. `Dockerfile` is ready.

- **Small always-on machine with a disk** (Fly.io or similar, about $2 a month): runs as it is. Recommended to start.
- **Cloudflare Durable Objects**: one object per plan suits this well, and the free plan allows [100,000 requests a day](https://developers.cloudflare.com/durable-objects/platform/pricing). `web/store.js` and `web/server.js` would need rewriting, and `node:crypto` calls checked.
- **Free tiers with no disk** (Render's, for example) lose the database on every restart.

Settings: `APP_SECRET` (long and random), `ANTHROPIC_API_KEY` (optional, the plain rules work without it), `TRUST_PROXY=1` only behind a host that sets `X-Forwarded-For`.

## Google Calendar

- Ask only for `calendar.freebusy`, which shows busy times and no event details.
- Before Google approves the app, people see a warning and only [100 can ever connect](https://support.google.com/cloud/answer/13463817). Enough for testing with friends.
- Review needs a home page and privacy policy on a domain you own, a reason for the access, and a [demo video](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification).
- Schools can block apps they haven't approved, so test with a Rice account early.
- Until then, people can add an `.ics` file. The phone reads it and sends only the busy hours.

## iMessage

Companies such as Sendblue and Linq rent out numbers that send blue bubbles. Checked 31 December 2026 from comparison pages, mostly written by competing providers, so confirm on their own sites:

- **Free to try:** [Linq's free plan](https://linqapp.com/pricing) covers 20 people in total, who have to text first, with no group chats. Sendblue's covers 10, and sources disagree on whether it can receive texts automatically.
- **Paid:** a dedicated number is roughly [$100 to $289 a month](https://flow.engineer/blog/imessage-api-pricing). On the $100 one, people have to text the bot first.
- **Risk:** none of this is run by Apple, so a number could stop working.
- `web/text.js` is the only file that knows about Linq, so switching companies means changing that one.

### Your own Mac, for free

The companies above are running Macs signed in to Messages, and one Mac can do the same. [`imsg`](https://imsg.sh) sends and receives from the command line, including group chats, without turning off the Mac's protections.

- **Not checked on our Mac yet.** On macOS 26, Messages sometimes [reports a text as sent when it wasn't](https://imsg.sh/send.html), so test it with a real person first.
- Give the bot its own Apple Account and its own user login. Apple can block an account that looks like spam, and [one company was banned within a day](https://www.lindy.ai/engineering/imessage-api) after sending 10,000 messages.
- Good for testing past Linq's 20 people. Not for a launch: it's one computer and one account.

An iMessage app of our own (the kind that opens inside a chat) needs everyone in the group to install it, so a link is less work for guests.

## Texting, later

- US numbers need carrier registration. Twilio has a sole proprietor path meant for people without a tax ID, [students included](https://www.twilio.com/docs/messaging/compliance/a2p-10dlc.md). It needs a US or Canadian address and mobile number.
- About $4.50 once, $15 for review, then $2 a month plus $1.15 for the number.
- Limits are roughly 1,000 texts a day to T-Mobile, so it's fine for a campus and not for more.
- A company with a tax ID can't use that path, so decide on the company first.

## App Clip, later

It needs the full app published in the App Store first. Developers report that links in Messages often open the web page instead of the clip ([Apple forums](https://developer.apple.com/forums/thread/843314)), so the web page has to be good on its own.

## Before anyone outside the test group uses it

- [ ] Privacy policy, and a contact address
- [ ] Read the AI provider's terms on what it keeps
- [ ] Backups of the database file
- [ ] Alerts when a daily limit is hit
- [ ] Try it on a real iPhone and Android phone, including adding the invite
