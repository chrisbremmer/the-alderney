// Turn the private story into the playable one: node tools/story.mjs [--strict]
//   private/story.json + rooms/<ID>/spots.json -> private/play.json
// Clues, proofs, set notes and the answer stay behind. The ending and the hints are sealed.
// Without --strict, rooms and people that aren't built yet borrow 3B and Wren.
import fs from 'node:fs';
import path from 'node:path';
import { createSim } from '../src/engine/sim.js';
import { seal } from '../src/game/lock.js';

const root = path.resolve(import.meta.dirname, '..'), p = (...x) => path.join(root, ...x), strict = process.argv.includes('--strict');
const read = (f) => JSON.parse(fs.readFileSync(p(f), 'utf8')), s = read('private/story.json'), sol = s.solution, missing = [];
const cast = fs.existsSync(p('tools/blender/cast.json')) ? read('tools/blender/cast.json') : {};

// Lists are shown alphabetically, so their order says nothing.
const options = {}, answer = {}, ids = {};
for (const k of ['who', 'how', 'why']) {
  const list = sol.options[k], right = list[sol.options.correct[k]], sorted = [...list].sort((a, b) => a.localeCompare(b));
  if (right === undefined) throw new Error(`No correct option for "${k}"`);
  if (new Set(list).size !== list.length) throw new Error(`Two "${k}" options read the same`);
  options[k] = sorted.map((text, i) => ({ id: `${k}${i}`, text }));
  ids[k] = new Map(sorted.map((text, i) => [text, `${k}${i}`])); answer[k] = ids[k].get(right);
}
const ending = await seal(answer, { reveal: s.reveal, after: s.epilogue });
// One sealed box for every suspect, right or wrong, so the set of boxes says nothing either.
const hints = [];
for (const o of options.who) {
  const who = Object.entries(s.people).find(([id, v]) => o.text.toLowerCase().includes(id) || o.text.includes(v.name))?.[0];
  if (!who) missing.push(`the option for one suspect matches nobody in the cast`);
  const text = o.id === answer.who ? 'You have the right person. Look again at how they did it, and why.' : sol.wrongAnswers?.[who] ?? 'Follow them through the ninety seconds of darkness. They were somewhere else.';
  hints.push(await seal({ who: o.id, how: 'hint', why: '' }, { text }));
}

const spots = { lobby: { door: [0, 1.7, 0], step: [0, 2.8, 0], bench: [-1.3, 0.3, 1.2], board: [1.3, 0.1, 2.2] } };
const apartments = s.apartments.map((a) => {
  const f = `rooms/${a.id}/spots.json`, built = fs.existsSync(p(f)) && ['room.json', 'far/room.json', 'reach.bin'].every((x) => fs.existsSync(p('rooms', a.id, x)));
  spots[a.id] = fs.existsSync(p(f)) ? read(f) : { aisle: -1.5 };
  const lost = Object.keys(a.spots).filter((k) => !spots[a.id][k] && k !== 'door');
  if (lost.length) missing.push(`${a.id}: ${lost.length} spots`);
  lost.forEach((k, i) => { spots[a.id][k] = [-1.6 + (3.2 * i) / Math.max(1, lost.length - 1), -1.5, 0]; });
  if (built) { const have = Object.keys(read(`rooms/${a.id}/room.json`).layers), dark = a.lights.map((l) => l.id).filter((l) => !have.includes(l)); if (dark.length) missing.push(`${a.id}: no picture for ${dark.length} of its lights`); } else missing.push(`${a.id}: room`);
  // Lights a builder added beyond the story's own are ordinary lamps that burn all evening
  const extra = built ? Object.keys(read(`rooms/${a.id}/room.json`).layers).filter((l) => l !== 'night' && !a.lights.some((x) => x.id === l)).map((id) => ({ id, mains: true })) : [];
  return { id: a.id, residents: a.residents, lights: [...a.lights.map(({ id, mains }) => ({ id, mains })), ...extra], ...(built ? {} : { plate: '3B' }) };
});
const people = Object.fromEntries(Object.entries(s.people).map(([k, v]) => { const ok = fs.existsSync(p(`people/${k}.json`)) && fs.existsSync(p(`people/${k}-far.json`)); if (!ok) missing.push(`${k}: figure`); return [k, { name: v.name, home: v.home, ...(ok ? {} : { model: 'wren' }) }]; }));
const play = { title: s.title, apartments, people, spots, tracks: s.tracks, states: s.states, lines: s.lines, sounds: s.sounds.map(({ t, where, what, caption }) => ({ t, where, what, caption })), ...(s.melody ? { melody: s.melody } : {}), ...(s.opening ? { opening: s.opening } : {}), options, ending, hints };

const { problems } = createSim(play);
console.log(`${apartments.length} apartments, ${Object.keys(people).length} people, ${s.lines.length} captions, ${s.sounds.length} sounds`);
if (missing.length) console.log(`STILL BORROWED OR MISSING (${missing.length})\n  ${missing.join('\n  ')}`);
if (problems.length) console.log(`PROBLEMS (${problems.length})\n  ${problems.join('\n  ')}`);
fs.writeFileSync(p('private/play.json'), JSON.stringify(play));
if (strict && (missing.length || problems.length)) process.exit(1);
