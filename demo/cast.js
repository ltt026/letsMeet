// Made-up people and calendars: [day 0-4, from, to, what]
import { at } from '../core/engine.js';
const CAST = [
  { id: 'alex', phone: '+17135550101', name: 'Alex', organizer: true, week: [[0,9,12,'Classes'],[0,17,22,'Cafe shift'],[1,10,13,'Classes'],[2,9,12,'Classes'],[2,17,22,'Cafe shift'],[3,9,13,'Classes'],[4,9,12,'Classes'],[4,17,22,'Cafe shift']] },
  { id: 'maya', phone: '+17135550102', name: 'Maya', week: [[0,12,15,'Lab'],[1,13,17,'Studio'],[1,19,22,'Choir'],[2,12,15,'Lab'],[3,13,16,'Studio'],[4,12,15,'Lab']] },
  { id: 'leo', phone: '+17135550103', name: 'Leo', week: [[0,15,17.5,'Practice'],[1,9,10.5,'Class'],[1,17,19,'Practice'],[2,15,17.5,'Practice'],[3,16,19,'Practice'],[4,9,10,'Class']] },
  { id: 'sam', phone: '+17135550104', name: 'Sam', week: [[0,10,12,'Class'],[1,14,16,'Class'],[2,10,12,'Class'],[3,18,22,'Work'],[4,14,17,'Lab']] },
];
export const makeCast = monday => CAST.map(({ week, ...c }) => {
  // The same week over and over, from this one to about two months out.
  const events = [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8].flatMap(w => week.map(([d, a, b, what]) => ({ start: at(monday, d + 7 * w, a), end: at(monday, d + 7 * w, b), what })));
  return { ...c, connected: true, events, calendars: [{ name: 'Sample', on: true, events }] };
});
