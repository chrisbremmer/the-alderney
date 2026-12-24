// Turns a person's place in the story into a body pose. Like the story itself it
// depends only on the time asked for, so motion is identical forwards and backwards.
import { EASE, POSES, blend, journey, landed } from './poses.js';
import { lastAt } from './sim.js';

const { max, min, sin, cos, PI } = Math, TICK = 1e-4;
const CHANGE = 0.9; // seconds to go from one thing to another on the same spot
const wrap = (a) => Math.atan2(sin(a), cos(a)), smooth = (k) => { k = min(1, max(0, k)); return k * k * (3 - 2 * k); };

// What a pose needs to know besides the time
const habits = (p) => ({ seed: p.seed, age: p.age, mood: p.mood, carry: p.carry, seat: p.seat, top: p.top, pair: p.pair, partner: p.partner, taller: p.taller });
const placeOf = (p) => [p.pos[0], -p.pos[2], p.facing, p.pos[1]];
const poseOf = (p, phase = p.phase) => (POSES[p.pose] ?? POSES.stand)(phase, habits(p));

// On one spot: doing something, changing to something else, or getting in or out of a chair
function still(sim, who, t) {
  const p = sim.person(who, t);
  if (p.seated != null) {
    const a = blend(POSES.stand(t, habits(p)), poseOf(p), p.seated), [x = 0, y = 0, z = 0] = a.spine ?? [];
    return { ...a, spine: [x + sin(PI * p.seated) * 24, y, z] }; // leaning forwards is what makes getting up look like effort
  }
  const list = sim.tracks[who], i = lastAt(list, t), e = list[i], was = list[i - 1];
  if (!was || e.route || t - e.t >= CHANGE) return poseOf(p);
  const before = sim.person(who, e.t - TICK);
  return blend(poseOf(before, before.phase + t - e.t), poseOf(p), (t - e.t) / CHANGE);
}
function facingAt(sim, who, t) {
  const p = sim.person(who, t), list = sim.tracks[who], i = lastAt(list, t), e = list[i];
  if (p.moving || p.seated != null || !i || e.route || t - e.t >= CHANGE) return p.facing;
  const from = sim.person(who, e.t - TICK).facing;
  return from + wrap(p.facing - from) * smooth((t - e.t) / CHANGE);
}

// Everything about one walk that doesn't change while it happens
const plans = new WeakMap();
function plan(sim, who, e) {
  if (plans.has(e)) return plans.get(e);
  const speed = e.pace, t0 = e.t + e.rise, t1 = t0 + e.route.duration;
  const before = sim.person(who, t0 - TICK), after = sim.person(who, t1 + TICK), way = journey(e.route.legs, { before: before.facing, after: after.facing });
  // What someone was doing carries on under the first step, and what they come to begins under the last.
  const from = (m) => { const u = t0 + m / speed; return before.seated == null ? poseOf(before, before.phase + u - t0) : still(sim, who, min(u, t0 - TICK)); };
  const to = (m) => { const u = t0 + m / speed; return after.seated == null ? poseOf(after, max(0, after.phase + u - t1)) : still(sim, who, max(u, t1 + TICK)); };
  // Getting out of a chair runs into the first step, and sitting down out of the last.
  const ends = [[before, -1, t0 - TICK], [after, 1, t1 + TICK]].filter(([p]) => p.seated != null).map(([p, side, edge]) => [side, edge, placeOf(p)]);
  const where = (m) => {
    const u = t0 + m / speed, at = way(u - t0);
    for (const [side, edge, there] of ends) if ((u - edge) * side > 0) placeOf(sim.person(who, u)).forEach((v, i) => { if (i !== 2) at[i] += v - there[i]; });
    return at;
  };
  const p = { speed, t0, t1, from, to, where };
  plans.set(e, p);
  return p;
}

// The walk someone is on, or is just gathering themselves for, or just coming out of
function walkAt(sim, who, t) {
  const list = sim.tracks[who], i = lastAt(list, t);
  let best = null, near = EASE;
  for (const e of [list[i], list[i + 1]]) {
    if (!e?.route) continue;
    const t0 = e.t + e.rise, off = max(0, t0 - t, t - t0 - e.route.duration);
    if (off < near) { near = off; best = e; }
  }
  return best;
}

export function act(sim, who, t) {
  const p = sim.person(who, t), e = walkAt(sim, who, t);
  if (!e) return { ...p, facing: wrap(facingAt(sim, who, t)), angles: still(sim, who, t) };
  const { speed, t0, t1, from, to, where } = plan(sim, who, e), gone = (t - t0) * speed, [x, y, facing, z] = where(gone);
  return { ...p, pos: [x, z, -y], facing: wrap(facing), angles: POSES.walk(t, { ...e.habits, speed, carry: [].concat(e.carry ?? [])[0], gone, left: (t1 - t) * speed, where, from, to }) };
}

// How many steps someone has taken on the walk they are on: the feet that are drawn are the feet that are heard
export function stepsAt(sim, who, t) {
  const p = sim.person(who, t);
  if (!p.moving) return null;
  const e = sim.tracks[who][lastAt(sim.tracks[who], t)], { speed, t0, t1, where } = plan(sim, who, e);
  return landed({ ...e.habits, speed, gone: (t - t0) * speed, left: (t1 - t) * speed, where });
}

// Building coordinates (y up, z towards the street) to a room's own (z up, y inwards).
export const toRoom = ([x, y, z], [ox, oy]) => [x - ox, -z, y - oy];
