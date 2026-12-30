# Scheduling by text (demo)

A bot finds a group meeting time by text. No grid. It stops asking once no remaining answer could change the result.

- `scheduler.js` pure logic: best time, whether it's settled, who to ask next
- `parser.js` message to structured times: the Claude prompt, output checks, and a rule-based fallback
- `calendar.js` reads real `.ics` files into busy times
- `scenarios.js` edge cases, used by both the page and the tests
- `engine.js` the conversation: messages in, bot texts out, plain JSON state
- `app.js`, `index.html`, `cast.js` the simulated phones and made-up calendars

`npm test` runs the tests. `npm start` serves the page locally, where replies use the fallback rules because Claude is only available on the published page.

For real iMessage, keep the first three files and replace the page with a messaging API webhook.
