// The shipped story must open with the right answer only, and must not contain the private notes.
import fs from 'node:fs';
import path from 'node:path';
import { unseal } from '../src/game/lock.js';
const read = (f) => fs.readFileSync(path.resolve(import.meta.dirname, '..', f), 'utf8'), play = JSON.parse(read('private/play.json')), s = JSON.parse(read('private/story.json')), text = JSON.stringify(play), bad = [];
const right = Object.fromEntries(['who', 'how', 'why'].map((k) => [k, play.options[k].find((o) => o.text === s.solution.options[k][s.solution.options.correct[k]]).id]));
if (!(await unseal(right, play.ending))?.reveal?.length) bad.push('the right answer does not open the ending');
const tries = play.options.who.flatMap((w) => play.options.how.flatMap((h) => play.options.why.map((y) => ({ who: w.id, how: h.id, why: y.id })))).filter((a) => ['who', 'how', 'why'].some((k) => a[k] !== right[k]));
for (const a of tries.filter((_, i) => i % 12 === 0)) if (await unseal(a, play.ending)) bad.push('a wrong answer opens the ending');
const secrets = [...s.reveal.map((r) => r.shows), ...s.clues.flatMap((c) => [c.seen, c.proves]), ...s.apartments.flatMap((a) => [a.set, a.story]), ...Object.values(s.solution.wrongAnswers ?? {})].filter((x) => x?.length > 12);
const leaked = secrets.filter((x) => text.includes(JSON.stringify(x).slice(1, -1))).length;
if (leaked) bad.push(`${leaked} private notes are in the shipped story`);
console.log(bad.length ? `FAILED\n${bad.join('\n')}` : `sealed: right answer opens it, ${Math.ceil(tries.length / 12)} wrong ones don't, ${secrets.length} private notes stay out`); process.exitCode = bad.length ? 1 : 0;
