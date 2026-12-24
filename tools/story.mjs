// Turn the private story into the playable one: node tools/story.mjs [--strict]
//   private/story.json + rooms/<ID>/spots.json -> private/play.json
// Clues, proofs, set notes and the answer stay behind. The ending and the hints are sealed.
// Without --strict, rooms and people that aren't built yet borrow 3B and Wren.
import fs from 'node:fs';
import path from 'node:path';
import { POSES } from '../src/engine/poses.js';
import { PROPS } from '../src/engine/props.js';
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
// The makers' notes that give things away (tools/makers.mjs) are locked in with it.
const ending = await seal(answer, { reveal: s.reveal, after: { epilogue: s.epilogue, makers: fs.existsSync(p('private/makers-sealed.json')) ? read('private/makers-sealed.json') : undefined } });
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
// Until someone has a figure of their own, whoever in the cast looks most like them stands in
const DOUBLES = { tamsin: 'dancer', abel: 'clockmaker', rosalind: 'widow', pell: 'professor', jun: 'courier', gethin: 'porter', demir: 'grocer', leyla: 'teacher', sami: 'carpenter', bibi: 'schoolgirl', felix: 'violinist', colette: 'visitor', marisol: 'cook', iker: 'teenager', dot: 'grandmother', ruddock: 'bachelor', callum: 'watchman', beto: 'courier' };
const double = (k) => (fs.existsSync(p(`people/${DOUBLES[k]}-far.json`)) ? DOUBLES[k] : 'wren');
const people = Object.fromEntries(Object.entries(s.people).map(([k, v]) => { const ok = fs.existsSync(p(`people/${k}.json`)) && fs.existsSync(p(`people/${k}-far.json`)); if (!ok) missing.push(`${k}: figure`); return [k, { name: v.name, home: v.home, ...(v.age >= 66 ? { age: 'old' } : {}), ...(ok ? {} : { model: double(k) }) }]; }));
// How each thing is acted: private/stage.json gives, for a person and a time, the pose, what is in their
// hands there (hold) and on the way (carry), and how they walk. The story's own words for things stay behind.
const stage = fs.existsSync(p('private/stage.json')) ? read('private/stage.json') : {}, loose = { hold: 0, carry: 0 };
const named = (x, k) => { const all = x == null ? [] : [].concat(x), ok = all.filter((n) => PROPS.includes(n)); if (ok.length < all.length) loose[k]++; return ok.length ? ok : undefined; };
const tracks = Object.fromEntries(Object.entries(s.tracks).map(([who, list]) => [who, list.map((e) => {
  const { t, at, do: does, face, mood, hold, carry, top, seat, pair, partner, taller } = { ...e, ...stage[who]?.[e.t] };
  return { t, at, do: does === 'walk' ? 'stand' : does, face, mood, hold: named(hold, 'hold'), carry: named(carry, 'carry'), top, seat, pair, partner, taller };
})]));
for (const [who, all] of Object.entries(stage)) for (const t of Object.keys(all)) if (!s.tracks[who]?.some((e) => e.t === t)) missing.push(`stage: nothing happens to ${who} at ${t}`);
for (const k of ['hold', 'carry']) if (loose[k]) missing.push(`${loose[k]} things to ${k} that nobody has made`);
const foley = fs.existsSync(p('private/sounds.json')) ? read('private/sounds.json') : {}; // which sound each entry makes: see src/audio/score.js
const play = { title: s.title, apartments, people, spots, tracks, states: s.states, lines: s.lines, sounds: s.sounds.map(({ t, where, what, caption }, i) => { const { sound, level, seconds } = foley[i] ?? {}; return { t, where, what, caption, sound, level, seconds }; }), ...(s.melody ? { melody: s.melody } : {}), ...(s.opening ? { opening: s.opening } : {}), options, ending, hints };

const { problems } = createSim(play);
for (const [who, list] of Object.entries(tracks)) for (const e of list) if (e.do && !POSES[e.do]) problems.push(`${who} at ${e.t}: nobody knows how to "${e.do}"`);
console.log(`${apartments.length} apartments, ${Object.keys(people).length} people, ${s.lines.length} captions, ${s.sounds.length} sounds`);
if (missing.length) console.log(`STILL BORROWED OR MISSING (${missing.length})\n  ${missing.join('\n  ')}`);
if (problems.length) console.log(`PROBLEMS (${problems.length})\n  ${problems.join('\n  ')}`);
fs.writeFileSync(p('private/play.json'), JSON.stringify(play));
if (strict && (missing.length || problems.length)) process.exit(1);
