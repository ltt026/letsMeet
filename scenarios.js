// Edge cases you can load with one tap. Each step is [who, message], or 'skip' to let hours pass, or 'yes'/'no' for the organizer's decision.
export const FIRST = '1 hr project meeting next week w/ Maya, Leo, and Sam if he can';
export const SCENARIOS = [
  { name: 'Alex checks the plan first', see: 'alex', unchecked: true, steps: [] },
  { name: 'A surprise party', see: 'alex', unchecked: true, first: '1 hr call w/ Leo and Sam to plan mayas bday, she cannot know', steps: [] },
  { name: 'Someone never answers', see: 'alex', steps: [['alex', 'yes'], ['maya', 'yes'], 'skip', 'skip'] },
  { name: 'Only an optional person is silent', see: 'alex', off: true, steps: [['alex', 'thurs after 6'], ['maya', 'yes'], ['leo', 'yes'], 'skip', 'skip'] },
  { name: 'The organizer goes quiet', see: 'alex', steps: ['skip'] },
  { name: "Someone needed can't come at all", see: 'alex', steps: [['alex', 'yes'], ['maya', 'yes'], ['leo', "i can't come at all"]] },
  { name: "Someone shouldn't be in the meeting", see: 'leo', steps: [['alex', 'yes'], ['leo', "i'm not supposed to be in this meeting"]] },
  { name: 'Someone frees up after it locks', see: 'maya', steps: [['alex', 'yes'], ['maya', 'yes'], ['leo', 'yes'], ['sam', 'actually i can make it']] },
  { name: 'Someone needed drops out after it locks', see: 'alex', steps: [['alex', 'yes'], ['maya', 'yes'], ['leo', 'yes'], ['leo', "can't make it anymore"]] },
  { name: 'Someone asks for a different time', see: 'alex', steps: [['alex', 'yes'], ['maya', 'can we do wed at 1 instead?']] },
  { name: 'Someone asks to move it after it locks', see: 'alex', steps: [['alex', 'yes'], ['maya', 'yes'], ['leo', 'yes'], ['maya', 'can we move it to wed at 1?']] },
  { name: 'Someone uninvited texts in', see: 'alex', first: '1 hr project meeting next week w/ Maya and Leo', steps: [['alex', 'yes'], ['sam', 'can i come']] },
  { name: 'No time works for everyone', see: 'alex', steps: [['alex', 'yes'], ['maya', 'only friday'], ['leo', 'only thursday']] },
  { name: 'Someone changes their mind midway', see: 'maya', steps: [['alex', 'yes'], ['maya', 'yes'], ['maya', 'cant thurs'], ['leo', 'yes']] },
  { name: 'A vague answer', see: 'leo', steps: [['alex', 'yes'], ['maya', 'yes'], ['leo', 'idk maybe friday']] },
  { name: 'Someone busy says they can come', see: 'sam', steps: [['alex', 'yes'], ['sam', 'actually i can make it']] },
  { name: 'Organizer shortens it after it locks', see: 'maya', steps: [['alex', 'yes'], ['maya', 'yes'], ['leo', 'yes'], ['alex', 'make it 30 min']] },
  { name: 'Someone texts STOP', see: 'alex', steps: [['alex', 'yes'], ['leo', 'STOP']] },
  { name: 'Running late', see: 'maya', steps: [['alex', 'yes'], ['maya', 'yes'], ['leo', 'yes'], ['leo', 'running 10 min late sorry']] },
  { name: 'Nobody has a calendar connected', see: 'alex', off: true, steps: [] },
];
