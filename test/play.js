// Shared by the tests: delivers a text the way the app does, using the rules in place of AI.
import * as bot from '../core/engine.js';
// Returns 'read' if it's about availability and the caller should read it. New plans are read and approved on the spot.
export function deliver(s, id, text, key) {
  const next = bot.route(s, id, text, key);
  if (next !== 'plan') return next;
  bot.startPlan(s, bot.readPlan(s, text).rules);
  if (s.phase === 'confirm') bot.confirmPlan(s);
  return 'done';
}
