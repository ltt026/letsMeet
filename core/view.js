// What each person's screen says about a plan. Used by the demo and the web app, so they can't disagree.
import * as bot from './engine.js';
import { statusAt } from './scheduler.js';
const { person, timeText, spanText } = bot;

export const isIn = (s, p) => s.locked !== null && p.invited && !p.out && ['yes', 'maybe'].includes(statusAt(p, s.locked, s.length));
export function status(s, p) {
  if (p.stopped) return 'Opted out';
  if (s.phase === 'start') return p.organizer ? 'Organizer' : 'No texts yet';
  if (!p.invited) return 'Not in it';
  if (p.out) return "Can't come";
  if (s.phase === 'cancelled') return 'Cancelled';
  if (s.phase === 'confirm') return p.organizer ? 'Check the plan' : `Waits for ${bot.boss(s).name}`;
  if (p.organizer && s.decisions.length) return 'Decision needed';
  if (s.move?.ids.includes(p.id)) return 'Asked to move';
  if (s.locked !== null) return { no: 'Busy then', unknown: 'Not confirmed' }[statusAt(p, s.locked, s.length)] || 'Coming';
  if (p.asked) return p.guess ? 'Clarifying' : p.nudged ? 'Nudged' : 'Asked';
  return p.questions ? 'Answered' : s.phase === 'organizer' ? `Waits for ${bot.boss(s).name}` : 'Not needed yet';
}
export function chips(s, p) {
  if (p.stopped) return ['START'];
  if (s.phase === 'start' && p.organizer && !s.links && s.needs[0]) return [`${s.needs[0]} 713-555-01${20 + s.people.length}`];
  if (s.phase === 'start' || s.phase === 'cancelled' || s.phase === 'done') return [];
  const number = p.organizer && !s.links && s.needs[0] ? [`${s.needs[0]} 713-555-01${20 + s.people.length}`] : []; // a made-up number to tap
  if (s.phase === 'confirm') return p.organizer ? [...bot.PLAN_BUTTONS, ...number] : [];
  const q = p.organizer && bot.question(s);
  if (q) return q.text.slice(1);
  if (!p.invited) return ['can i come'];
  if (p.out) return ['actually i can make it'];
  if (p.guess || s.move?.ids.includes(p.id)) return ['yes', 'no'];
  if (s.locked !== null) return isIn(s, p) ? ["can't make it anymore", 'can we do another time?'] : p.asked ? ['yes', 'no'] : ['actually i can make it'];
  const c = [...number];
  if (p.organizer && bot.canLock(s)) c.push('lock it in now');
  if (p.asked) { const h = bot.toHours(s, p.asked[0]).from; if (h < 20) c.push(`nah but after ${(Math.floor(h) + 1) % 12 || 12} is fine`); }
  if (p.asked && !p.organizer) c.push('can we do another time?', "i can't come at all", "i'm not supposed to be in this");
  return c;
}
export function headline(s) {
  const quiet = bot.group(s).filter(q => q.asked && !q.organizer).map(q => q.name), decide = s.decisions.length > 0;
  if (s.phase === 'start') return ['No plan yet', `Waiting for ${bot.boss(s).name}'s first text.`];
  if (s.phase === 'cancelled') return ['Cancelled', s.links ? 'Everyone has been told.' : 'Everyone who was texted has been told.'];
  if (s.phase === 'done') return ['All done', 'The meeting has happened.'];
  if (s.phase === 'confirm') return ['No plan yet', `Waiting for ${bot.boss(s).name} to check the plan.${s.links ? '' : ' Nobody else has been texted.'}`];
  if (s.phase === 'organizer') return ['No plan yet', `Waiting for ${bot.boss(s).name}'s times.${s.links || s.people.some(p => !p.organizer && p.heard) ? '' : ' Nobody else has been texted.'}`];
  if (s.move) return [timeText(s, s.locked), `Checking ${timeText(s, s.move.start)} with ${s.move.ids.map(i => person(s, i).name).join(', ')}. This time stays on until they agree.`, s.locked];
  if (s.locked !== null) return [timeText(s, s.locked), decide ? `Locked, but ${bot.boss(s).name} has something to decide.` : s.links ? 'Locked in.' : `Locked in after ${s.texts} texts from the group.`, s.locked];
  if (s.phase === 'stuck') return [timeText(s, s.near), "Closest option. It doesn't work for everyone needed.", s.near];
  const { start } = bot.plan(s);
  return [start === null ? 'No plan yet' : timeText(s, start), `In front so far. ${decide ? `${bot.boss(s).name} has something to decide.` : quiet.length ? `Waiting on ${quiet.join(', ')}.` : ''}`, start];
}
// What sending the time picker means. on: which of the offered times still work.
export function picked(s, p, on) {
  const w = p.asked, yes = w.filter((_, i) => on.includes(i)), all = yes.length === w.length;
  return { all, count: yes.length, text: all ? (w.length > 1 ? 'All of those work' : 'That works') : yes.length ? yes.map(w => spanText(s, w)).join(', ') + (yes.length > 1 ? ' work' : ' works') : 'None of those work',
    reply: all ? { intent: 'yes', times: [] } : yes.length ? { intent: 'times', times: yes.map(x => ({ kind: 'free', ...bot.toHours(s, x) })) } : { intent: 'no', times: [] } };
}
