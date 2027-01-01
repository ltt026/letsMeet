# Small free test: planning by real texts

For up to 20 people, on your laptop, with nothing to pay. About 20 minutes to set up.

**What the free plan allows:** 20 people in total, ever, and each one has to be added by you, then text the bot first. So friends tap your link once, send the message that opens, and everything after that is by text. No group chats. The free plan is for personal projects, so move to a paid one if this becomes a business ([Linq](https://linqapp.com/pricing)).

## Set up

1. Get the code: `git clone https://github.com/lttjiong/letsMeet && cd letsMeet && cp .env.example .env`
2. Get a number: `npm install -g @linqapp/cli`, then `linq signup`. `linq tokens` manages your key. Put the key and number in `.env` as `LINQ_API_KEY` and `LINQ_NUMBER`. If you aren't on US Central time, change `ZONE` too.
3. Add every phone that will text the bot, **yours first**: `linq contacts add +17135550134`. Do this before they text it. Each one counts towards your 20.
4. Give your laptop a public address and leave it running: `brew install cloudflared`, then `cloudflared tunnel --url http://localhost:3000`. Put the address it prints in `.env` as `PUBLIC_URL`.
5. Tell Linq where to send texts: `npm run text-setup`. Put the secret it prints in `.env`.
6. `npm start`. It should say `texting on`.

If the tunnel restarts, its address changes, so repeat steps 4 to 6. Delete old webhooks in Linq if texts start failing.

## Try it alone first

To see every text and AI call as it happens, run `npm run watch` instead of `npm start`. Tell your testers you can read them.

Text the bot's number: "1 hr dinner tomorrow with (a friend)". Go through the whole thing, using a second phone or the page as the friend.

## Then 3 to 5 real plans

Write down for each one:

- How many people finished without being chased
- How long from the first text to a set time
- Every reply it got wrong, word for word
- Whether anyone asked to use it for their own plan

**Worth continuing if** at least 4 in 5 people answer without being chased, and at least one friend starts their own plan. If people stop at the link, that step is the problem to fix before anything else.

## If it goes quiet

Look at the window running `npm start`. `text failed` means Linq refused a text, and the number after it says why (403 is usually someone who isn't in your contacts or who texted STOP). `AI failed` means Claude couldn't be reached and the plain rules answered instead.

## Email instead

Some people won't want texts. Make a new Gmail account, turn on 2-Step Verification, create an app password, and put both in `.env`. People can then leave an email on the page. Gmail allows about 500 a day.
