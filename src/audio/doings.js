// When the body makes a sound. Each entry follows a pose in poses.js and counts how
// many times its sound has happened by a given moment, so a change in the count is
// the cue, whichever way time runs. The numbers and the dice are the pose's own.
import { POSES, skeleton, wrapping } from '../engine/poses.js';
import { mix, smooth } from './dsp.js';

const { floor, imul } = Math;
const dice = (i, s = 0) => {
  let h = imul(i | 0, 374761393) ^ imul((s * 977 + 13) | 0, 668265263);
  h = imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
// How far through its occasional action a pose is, 0 to 1, or 0 when it is not doing it. i says which one this is.
const moment = (t, every, lasts, s, chance = 1) => {
  const i = floor(t / every), u = (t - i * every - dice(i, s) * (every - lasts)) / lasts;
  return { i, u: dice(i, s + 0.7) > chance ? 0 : Math.min(1, Math.max(0, u)) };
};
const passed = (u, marks) => marks.reduce((n, m) => n + (u >= m), 0);
const ripple = (x, s) => {
  const i = floor(x), f = x - i;
  return mix(dice(i, s), dice(i + 1, s), f * f * f * (f * (f * 6 - 15) + 10)) * 2 - 1;
};
// Hands do not keep perfect time, and the poses' beats wander by exactly this much
const drift = (t, s) => ripple(t, s) * 0.7 + ripple(t * 2.3 + 9, s + 0.5) * 0.3;
const every = (n, k) => ((n % k) + k) % k;

// When the feet land is read off the walk itself, once for each way of walking, so the two cannot drift apart.
// Most people come down on the heel; someone creeping about comes down on the ball of the foot.
const LEFT = ['pelvis', 'thigh.L', 'shin.L', 'foot.L'], SOLE = [[0.125, 0.081, 0.002], [0.125, -0.06, 0.002]];
export function soleHeight(phase, how, bones = LEFT) {
  const { point } = skeleton(POSES.walk(phase, how), bones), foot = bones.at(-1), side = foot.endsWith('L') ? 1 : -1;
  return Math.min(...SOLE.map(([x, y, z]) => { const at = point(foot, [x * side, y, z]); return at.z + (how.rise ?? 0) * at.y; }));
}
const gaits = new Map();
function gait(age, mood, seed, rise) {
  const key = `${age} ${mood} ${seed} ${rise}`, STEP = 0.03, lands = [];
  if (gaits.has(key)) return gaits.get(key);
  const list = Array.from({ length: 110 }, (_, i) => soleHeight(i * STEP, { age, mood, seed, rise })), floorAt = Math.min(...list) + 0.011;
  for (let i = 1; i < list.length; i++) if (list[i - 1] > floorAt && list[i] <= floorAt) lands.push((i - (floorAt - list[i]) / (list[i - 1] - list[i])) * STEP);
  const g = lands.length > 1 ? { first: lands[0], step: (lands.at(-1) - lands[0]) / (lands.length - 1) / 2 } : { first: 0.2, step: 0.5 };
  gaits.set(key, g);
  return g;
}
export const footfall = (phase, { age, mood, seed = 0, rise = 0 } = {}) => {
  const g = gait(age, mood, seed, rise);
  return floor((phase - g.first) / g.step) + 2;
};

// How far a parcel has got, read off the paper itself: rolled out, folded five ways, ribbon and bow
const PARCEL = 84, TEARS = [7, 10]; // seconds to a parcel, and which of its noises are tape
function wrapped(t, s) {
  const { paper: p } = wrapping(t, s), i = floor(t / PARCEL);
  const turned = Math.abs(p.round) / 180, parts = [[p.out, [0.1, 0.6]], [p.left[0] / 90, [0.1, 0.9]], [p.right[0] / 90, [0.1, 0.9]], [p.near / 90, [0.02, 0.6]], [turned, [0.15]], [p.far / 90, [0.02, 0.6]], [p.across, [0.2]], [p.along, [0.2]], [p.bow, [0.2, 0.7]]];
  const all = parts.reduce((n, [, marks]) => n + marks.length, 0), done = parts.reduce((n, [k, marks]) => n + passed(k, marks), 0);
  // The next box comes up with nothing on it, before the count starts again
  return i * (all + 1) + (done === 0 && t - i * PARCEL > PARCEL / 2 ? all : done);
}
const WRAPS = 16;

// pose: { count(phase, seed), sound(n, seed), level }. Counts rise by one for each sound.
export const DOINGS = {
  read: { count: (t, s) => { const { i, u } = moment(t, 15, 1.9, s + 50); return i + passed(u, [0.16]); }, sound: () => 'page', level: 0.16, onset: 0.3 },
  knock: { count: (t, s) => {
    const { i, u } = moment(t, 7.5, 2.4, s + 241), n = 3 + (dice(i, s + 240) > 0.6 ? 1 : 0), raps = Math.min(n, passed(u * 2.4, [0.67, 0.91, 1.15, 1.39]));
    return i * 5 + (u >= 1 ? 5 : raps);
  }, sound: (n) => (n % 5 ? `rap${n % 2}` : null), level: 0.3 },
  eat: { count: (t, s) => {
    const { i, u } = moment(t, 7.5, 4.6, s + 60, 0.88);
    return i * 2 + passed(u, [0.1, 0.2]);
  }, sound: (n) => `fork${n % 3}`, level: 0.09 },
  // The foot comes down about a third of a beat after it sets out
  dance: { count: (t, s) => floor((t * 92) / 60 + 0.1 * drift(t * 0.4, s + 120) - 0.25), sound: (n) => `carpet${every(n, 5)}`, level: 0.2 },
  search: { count: (t, s) => {
    const { u } = moment(t, 19, 3.6, s + 170);
    return u > 0 && u < 0.9 ? null : floor(t * 1.3 + 0.7 * drift(t * 0.4, s + 173) + 0.55);
  }, sound: (n, s) => (dice(n, s + 171) < 0.4 ? null : `rummage${every(n, 3)}`), level: 0.11 }, // some places have nothing in them
  wrap: { count: wrapped, sound: (n) => (every(n, WRAPS) === 0 ? null : TEARS.includes(every(n, WRAPS)) ? 'tear' : `crinkle${every(n, 2)}`), level: 0.13, onset: 0.1 },
  ukulele: { count: (t, s) => {
    const { u } = moment(t, 26, 4, s + 140);
    return u > 0.05 && u < 0.95 ? null : floor(2 * (t * 1.75 + 0.12 * drift(t * 0.3, s + 144)) + 0.5);
  }, sound: (n) => `strum${floor(every(n, 32) / 8)}${n % 2 ? 'up' : 'down'}`, level: 0.3 },
  play: { count: (t, s) => floor(t * 1.5 + 0.1 * drift(t * 0.35, s + 159) + 0.92), sound: (n, s) => (dice(n, s + 153) < 0.82 ? `key${floor(dice(floor(n / 2) * 2 + (n % 2) * 7, s + 151) * 7)}` : null), level: 0.32 },
};

// Things that go on for as long as the pose does: which bed, how loud, and when it comes and goes.
export const ONGOING = {
  water: { bed: 'pour', level: 0.4, when: (t, s) => {
    const { u } = moment(t, 7, 4.6, s + 90.5);
    return smooth((u - 0.18) / 0.12) * smooth((0.95 - u) / 0.12);
  } },
  wash: { bed: 'water', level: 0.7 },
  cook: { bed: 'kettle', level: 0.5 },
  // To the end of a line, back to the start of the next, and sometimes a stop to think
  write: { bed: 'pen', level: 0.35, when: (t, s) => {
    const x = t / 5.5 + 0.22 * drift(t * 0.13, s + 294), line = x - floor(x), { u } = moment(t, 19, 5.5, s + 290);
    return smooth(line / 0.02) * smooth((0.87 - line) / 0.03) * (u > 0.08 && u < 0.92 ? 0 : 1);
  } },
};
