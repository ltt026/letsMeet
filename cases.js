// Writes EDGE_CASES.md from the test names, so the list can't drift from what's tested.
import { run } from 'node:test'; import { writeFileSync } from 'node:fs';
const groups = {}; let n = 0, bad = 0;
for await (const { type, data } of run({ files: ['edge', 'contacts', 'dates', 'text', 'web'].map(f => new URL(`test/${f}.test.js`, import.meta.url).pathname) })) {
  if (type === 'test:start' && data.nesting === 0) groups.now = /(edge|contacts|dates|text|web)\.test/.test(data.name) ? groups.now : data.name;
  if ((type === 'test:pass' || type === 'test:fail') && data.nesting === 1) { (groups[groups.now] ??= []).push(`- [${type === 'test:pass' ? 'x' : ' '}] ${data.name}`); n++; bad += type === 'test:fail'; }
}
delete groups.now;
writeFileSync(new URL('EDGE_CASES.md', import.meta.url), `# Edge cases\n\n${n} situations that could come up in production, each with a test in \`test/\`.${bad ? ` ${bad} failing.` : ' All passing.'} Regenerate with \`npm run cases\`.\n\n${Object.entries(groups).map(([g, l]) => `## ${g}\n\n${l.join('\n')}`).join('\n\n')}\n`);
console.log(n, 'cases,', bad, 'failing');
