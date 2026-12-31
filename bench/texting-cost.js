// What one plan would cost over SMS, counted from the bot's real messages. Prices: Twilio US long code, checked 2026-12-31.
import * as bot from '../core/engine.js'; import { makeCast } from '../demo/cast.js'; import { deliver } from '../test/play.js';
const OUT = 0.0083 + 0.0045, IN = 0.0083 + 0.0025; // per segment, with T-Mobile's carrier fee
// Plain letters fit 160 to a segment, or 153 each when split. One emoji or curly quote drops that to 70 and 67.
export const segments = t => { const plain = /^[\x20-\x7E\n£¥èéùìòÇØøÅåÆæßÉÄÖÑÜäöñüà]*$/.test(t), n = t.length, [one, many] = plain ? [160, 153] : [70, 67]; return n <= one ? 1 : Math.ceil(n / many); };
function cost(steps) {
  const s = bot.newState(makeCast(bot.nextMonday(Date.now())), bot.nextMonday(Date.now()));
  for (const [id, t] of steps) if (deliver(s, id, t) === 'read') bot.reply(s, id, bot.understand(s, bot.person(s, id), t).reply);
  const all = s.people.flatMap(p => p.chat), sum = (who, f) => all.filter(m => (m.from === 'me') === who).reduce((n, m) => n + f(m.text), 0), out = sum(false, segments), inn = sum(true, segments);
  return { texts: all.length, out, in: inn, dollars: +(out * OUT + inn * IN).toFixed(3), phase: s.phase };
}
const first = ['alex', '1 hr project meeting next week w/ Maya, Leo, and Sam if he can'];
console.log('smooth plan  ', cost([first, ['alex', 'yes'], ['maya', 'yes'], ['leo', 'yes'], ['sam', 'yes']]));
console.log('messier plan ', cost([first, ['alex', 'yes'], ['maya', 'thursday after 8'], ['leo', 'only friday'], ['alex', 'yes'], ['maya', 'yes'], ['leo', 'yes'], ['sam', "can't make it"], ['maya', "can't make it anymore"], ['alex', 'yes']]));
