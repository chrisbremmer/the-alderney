import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { BufferAttribute, BufferGeometry, Euler, InterleavedBuffer, InterleavedBufferAttribute, Matrix4, Object3D, Quaternion, Triangle, Vector3 } from 'three';
import { BEDSIDE, EASE, GAITS, HAND, POSES, SURFACES, blend, gaitOf, journey, skeleton, wrapping } from '../src/engine/poses.js';
import { PROPS, PROPS_FOR, giveJoints, holdProp, makeProp } from '../src/engine/props.js';
import { createSim } from '../src/engine/sim.js';

const { bones } = JSON.parse(fs.readFileSync(new URL('../people/wren.json', import.meta.url))), RAD = Math.PI / 180;
const head = Object.fromEntries(bones.map((b) => [b.name, new Vector3(...b.head)]));
const ARMS = ['pelvis', 'spine', 'chest', 'neck', 'head', ...['L', 'R'].flatMap((n) => [`clav.${n}`, `arm.${n}`, `fore.${n}`, `hand.${n}`])];
const quat = (a) => new Quaternion().setFromEuler(new Euler(a[0] * RAD, a[1] * RAD, a[2] * RAD, 'ZYX'));
const NEW = ['fishpan', 'fishpan-open', 'pot', 'pan', 'broom', 'tray', 'oventray', 'foil', 'bowl', 'board', 'knife', 'shears', 'cloth', 'laptop', 'metronome', 'box', 'bag', 'sheets', 'card', 'tangerine', 'cable', 'boat', 'key', 'case-open', 'bike', 'wheelchair'];
const FLAT = [{}, { age: 'old' }, { mood: 'hurried' }, { mood: 'sneaking' }, { mood: 'low' }], STAIRS = [{ rise: 0.46, speed: 0.62 }, { rise: -0.46, speed: 0.62 }], LOADS = ['torch', 'candle', 'mug', 'parcel', 'suitcase', 'can', 'case', 'glass', 'keys', 'letter', ...NEW];
// The small acts, at the heights and with the things that change what the body does
const SMALL = [
  ['busy', { top: 0.66 }], ['busy', { top: 1 }], ['busy', { top: 0.6, seat: 0.43 }], ['tinker', { seat: 0.42, top: 0.66 }], ['give', { carry: 'fishpan' }], ['give', { carry: 'book' }], ['give', { carry: 'plate' }], ['give', { carry: 'foil', seat: 0.42, top: 0.74 }],
  ['take', { carry: 'key' }], ['peruse', { carry: 'card' }], ['peruse', { carry: 'plate', seat: 0.45 }], ['graze', { carry: 'bowl' }], ['across', { carry: 'candle' }], ['across', { carry: 'torch', seat: 0.4, top: 0.42 }], ['tick', { carry: 'pen' }], ['curtains', { carry: 'violin' }], ['haul', { seat: 0.45 }],
  ['rummage', { top: 0.58 }], ['rummage', { top: 1.05 }], ['latch', { carry: 'key' }], ['rest', { carry: 'violin', top: 0.63 }], ['sleep', { seat: 0.445 }], ['curl', { seat: 0.445 }], ['listen', { seat: 0.02 }], ['give', { carry: 'case-open' }], ['propped', { carry: 'book' }], ['embrace', { pair: 1, partner: 1 }], ['kneel', { top: 0.03 }], ['kneel', { top: 0.5, seat: 0.43 }], ['kneel', { top: 0.42, carry: 'oventray' }], ['weep', { seat: 0.02 }],
  ...['busy', 'take', 'latch', 'curtains', 'poise', 'rest', 'lap', 'embrace', 'propped', 'supper', 'thump', 'tick'].map((n) => [n, { age: 'old', seed: 4 }]),
];
const every = [...SMALL, ...Object.keys(POSES).map((n) => [n, {}]), ...[...FLAT.slice(1), ...STAIRS].map((o) => ['walk', o]), ...LOADS.flatMap((carry) => [['walk', { carry }], ['stand', { carry }], ['sit', { carry }]]), ['stand', { age: 'old', seed: 4 }], ['cook', { age: 'old', seed: 9 }]];
const label = (n, o) => `${n} ${JSON.stringify(o)}`;

// [furthest a bone may swing from rest, furthest it may twist about itself], in degrees
const LIMITS = { pelvis: [95, 40], spine: [34, 25], chest: [34, 25], neck: [36, 36], head: [46, 46], clav: [40, 40], arm: [165, 110], fore: [150, 100], hand: [80, 45], index: [80, 12], middle: [80, 12], ring: [80, 12], little: [92, 14], index2: [100, 5], middle2: [100, 5], ring2: [100, 5], little2: [100, 5], thigh: [125, 50], shin: [152, 25], foot: [64, 35], toes: [66, 5], thumb: [65, 65] };
const next = { pelvis: 'spine', spine: 'chest', chest: 'neck', neck: 'head', arm: 'fore', fore: 'hand', clav: 'arm', thigh: 'shin', shin: 'foot' };
function axis(name) {
  const [b, side] = name.split('.'), s = side === 'R' ? -1 : 1, to = next[b] && (side ? `${next[b]}.${side}` : next[b]);
  if (to) return head[to].clone().sub(head[name]).normalize();
  return new Vector3(...{ head: [0, 0, 1], foot: [0, -1, -0.4], toes: [0, -1, 0], thumb: [0.2 * s, -0.7, -0.6], }[b] ?? [0.39 * s, -0.25, -0.89]).normalize();
}

test('every joint stays within human range', () => {
  for (const [n, o] of every) for (let t = 0; t < 80; t += 0.11) for (const [b, a] of Object.entries(POSES[n](t, o))) {
    if (b === 'root') continue;
    const x = axis(b), q = quat(a), [far, round] = LIMITS[b.split('.')[0]];
    const swing = x.clone().applyQuaternion(q).angleTo(x) / RAD, tw = 2 * Math.atan2(q.x * x.x + q.y * x.y + q.z * x.z, q.w), twist = Math.abs(Math.atan2(Math.sin(tw), Math.cos(tw))) / RAD;
    assert.ok(swing <= far && twist <= round, `${label(n, o)}: ${b} at ${t.toFixed(2)} s swings ${swing.toFixed(0)}, twists ${twist.toFixed(0)}`);
  }
});

// How far a bone's turning changes from one frame to the next, in degrees: a pop shows here however small it is.
const spinOf = (a, b) => { const q = quat(b).multiply(quat(a).invert()), k = (q.w < 0 ? -2 : 2) / RAD; return new Vector3(q.x * k, q.y * k, q.z * k); };
test('nothing pops: hips, joints and hands all change speed smoothly', () => {
  // A foot meeting the floor, a key struck and a knuckle on a door are meant to be sudden.
  const sudden = { walk: 7, violin: 3, ukulele: 3, play: 3, knock: 4, dance: 3, wrap: 5, kneel: 3, reach: 3, search: 3 }, quick = { walk: 12, dance: 20, knock: 30 };
  for (const [n, o] of every) {
    const dt = 1 / 60, at = (t) => { const a = POSES[n](t, o); return [a, skeleton(a, ARMS).at]; };
    let [a, p] = at(0), [b, q] = at(dt), v = Object.fromEntries(Object.keys(a).filter((k) => k !== 'root').map((k) => [k, spinOf(a[k], b[k])]));
    for (let t = 2 * dt; t < 60; t += dt) {
      const [c, r] = at(t);
      assert.ok(Math.hypot(...c.root.map((x, i) => x - b.root[i])) < (n === 'dance' ? 0.02 : 0.012), `${label(n, o)}: hips jump at ${t.toFixed(2)}`);
      for (const k in v) { const w = spinOf(b[k], c[k]), d = w.distanceTo(v[k]); assert.ok(d < (sudden[n] ?? 2), `${label(n, o)}: ${k} jerks by ${d.toFixed(1)} degrees at ${t.toFixed(2)}`); v[k] = w; }
      for (const h of ['hand.L', 'hand.R', 'head']) {
        const pull = p[h].clone().add(r[h]).addScaledVector(q[h], -2).length() / dt ** 2, most = o.mood === 'hurried' ? 20 : quick[n] ?? 13;
        assert.ok(pull < most, `${label(n, o)}: ${h} is thrown at ${pull.toFixed(0)} m/s2 at ${t.toFixed(2)}`);
      }
      a = b; p = q; b = c; q = r;
    }
  }
});

// Heel, ball and toe of each foot, where they are after posing
const SOLE = [['foot', 0.125, 0.081, 0.002], ['foot', 0.135, -0.06, 0], ['toes', 0.14, -0.14, 0.004]];
const soles = (a) => { const s = skeleton(a); return ['L', 'R'].map((n) => SOLE.map(([b, x, y, z]) => s.point(`${b}.${n}`, [n === 'L' ? x : -x, y, z]))); };

test('no foot goes through the floor', () => {
  for (const [n, o] of every) {
    if (o.rise || n === 'sleep') continue;
    for (let t = 0; t < 40; t += 0.07) for (const foot of soles(POSES[n](t, o))) for (const p of foot) assert.ok(p.z > -0.012, `${label(n, o)}: ${(p.z * 1000).toFixed(0)} mm at ${t.toFixed(2)}`);
  }
});

test('walking feet are planted: whatever is on the ground stays put on the ground', () => {
  for (const o of [...FLAT, ...STAIRS, { speed: 0.8 }, { seed: 7 }]) {
    // On stairs a foot lies level on its tread, so ankle and ball each have their own height above the slope.
    const rise = o.rise ?? 0, v = (o.speed ?? gaitOf(o).speed) / Math.hypot(1, rise), dt = 0.01, ground = (p, j) => p.z + rise * p.y - (rise ? (j ? -0.105 : 0) * rise + (j ? 0 : 0.09) : 0), touching = rise ? (a) => { const s = skeleton(a); return ['L', 'R'].map((n) => [s.at[`foot.${n}`], s.point(`foot.${n}`, [n === 'L' ? 0.135 : -0.135, -0.06, 0])]); } : soles; let worst = 0, both = 0, none = 0, n = 0;
    for (let t = 1; t < 9; t += dt, n++) {
      const a = touching(POSES.walk(t, o)), b = touching(POSES.walk(t + dt, o)); let down = 0;
      a.forEach((foot, i) => {
        const k = foot.reduce((m, p, j) => (ground(p, j) < ground(foot[m], m) ? j : m), 0), p = foot[k], q = b[i][k];
        if (ground(p, k) > 0.0035 || ground(q, k) > 0.0035) return;
        down++; worst = Math.max(worst, Math.hypot(q.x - p.x, q.y - p.y - v * dt) / dt);
      });
      if (down === 2) both++; if (!down) none++;
    }
    // The allowance is for the last three millimetres before a heel lands; a foot feeling its way down stairs brushes more.
    assert.ok(worst < (rise ? 0.3 : 0.15), `${JSON.stringify(o)}: slides at ${worst.toFixed(2)} m/s`);
    assert.ok(both / n > 0.05 && none / n < 0.1, `${JSON.stringify(o)}: both feet down ${(both / n).toFixed(2)}, neither ${(none / n).toFixed(2)}`);
  }
});

test('standing feet do not move', () => {
  for (const n of ['stand', 'cook', 'wash', 'water', 'phone', 'call', 'torch', 'search', 'toast', 'wave', 'window', 'knock', 'carry', 'wrap', 'violin', 'listen', 'busy', 'knead', 'give', 'take', 'peruse', 'graze', 'tick', 'thump', 'curtains', 'haul', 'string', 'rummage', 'latch', 'poise', 'rest', 'finger', 'shown', 'ahead']) {
    const first = soles(POSES[n](0)).flat();
    for (let t = 0; t < 60; t += 0.3) soles(POSES[n](t)).flat().forEach((p, i) => assert.ok(p.distanceTo(first[i]) < 0.006, `${n}: foot moved ${(p.distanceTo(first[i]) * 1000).toFixed(1)} mm at ${t.toFixed(1)}`));
  }
});

const PALM = { L: [0.348, -0.058, 0.79], R: [-0.348, -0.058, 0.79] }, palms = (a) => { const s = skeleton(a); return ['L', 'R'].map((n) => s.point(`hand.${n}`, PALM[n])); };
test('hands land where the work is, and never go through it', () => {
  for (const n of ['eat', 'write', 'play', 'cook', 'wash', 'wrap', 'busy', 'tinker', 'knead', 'across']) {
    const { top, near } = SURFACES[n]; let low = 9;
    for (let t = 0; t < 60; t += 0.1) for (const p of palms(POSES[n](t))) if (p.y < near) { low = Math.min(low, p.z - top); assert.ok(p.z > top + 0.01, `${n}: hand ${((top - p.z) * 100).toFixed(1)} cm under the top at ${t.toFixed(1)}`); }
    assert.ok(low < 0.12, `${n}: hands never come nearer than ${low.toFixed(2)} m`);
  }
  for (const n of ['knock', 'listen', 'reach', 'tick', 'take', 'string', 'latch']) for (let t = 0; t < 60; t += 0.05) for (const p of palms(POSES[n](t))) assert.ok(p.y > SURFACES[n].wall, `${n}: hand through the wall at ${t.toFixed(2)}`);
});

test('nothing loops: the hands never take the same path again within a minute', () => {
  for (const n of Object.keys(POSES)) {
    if (n === 'walk' || n === 'embrace') continue; // the embrace is over in ten seconds and doesn't come again
    // How alike the path of both hands is to itself so many seconds later, 1 being the same.
    const at = Array.from({ length: 1200 }, (_, i) => { const s = skeleton(POSES[n](i * 0.1), ARMS).at; return [...s['hand.L'].toArray(), ...s['hand.R'].toArray()]; });
    for (let lag = 50; lag <= 600; lag++) {
      const len = at.length - lag, sum = Array.from({ length: 6 }, () => [0, 0, 0, 0, 0]);
      for (let i = 0; i < len; i += 2) for (let j = 0; j < 6; j++) { const x = at[i][j], y = at[i + lag][j], m = sum[j]; m[0] += x; m[1] += y; m[2] += x * x; m[3] += y * y; m[4] += x * y; }
      const k = Math.ceil(len / 2), [xx, yy, xy] = sum.reduce((a, m) => [a[0] + m[2] - m[0] ** 2 / k, a[1] + m[3] - m[1] ** 2 / k, a[2] + m[4] - (m[0] * m[1]) / k], [0, 0, 0]), alike = xy / Math.sqrt(xx * yy);
      assert.ok(alike < 0.85, `${n} is ${alike.toFixed(2)} alike after ${lag / 10} s`);
    }
  }
});

test('people are alive at window distance: breath lifts the shoulders, and quiet poses do something', () => {
  for (const n of ['stand', 'sit', 'listen', 'window', 'read', 'cry', 'carry', 'phone', 'sleep', 'slump', 'weep', 'propped', 'lap', 'poise', 'rest']) {
    let most = 0; for (let from = 0; from < 48; from += 12) { const z = Array.from({ length: 80 }, (_, i) => skeleton(POSES[n](from + i * 0.1), ARMS).at['arm.L'].z); most = Math.max(most, Math.max(...z) - Math.min(...z)); }
    assert.ok(most > 0.008, `${n}: shoulders move ${(most * 1000).toFixed(1)} mm`);
    if (n === 'sleep') continue;
    let still = 0, longest = 0, was = skeleton(POSES[n](0), ARMS).at;
    for (let t = 0.1; t < 120; t += 0.1) {
      const now = skeleton(POSES[n](t), ARMS).at, fast = Math.max(...['hand.L', 'hand.R', 'head'].map((b) => now[b].distanceTo(was[b]) / 0.1)); still = fast > 0.03 ? 0 : still + 0.1; longest = Math.max(longest, still); was = now;
    }
    assert.ok(longest < 22, `${n}: nothing happens for ${longest.toFixed(0)} s`);
  }
});

test('the same moment is the same whichever way time runs, and seeds differ', () => {
  for (const n of Object.keys(POSES)) {
    const there = POSES[n](33.3); POSES[n](80); POSES[n](2);
    assert.deepEqual(POSES[n](33.3), there); assert.notDeepEqual(POSES[n](33.3, { seed: 5 }), there);
  }
});

test('a blend starts and ends exactly, and keeps feet where they are when both poses agree', () => {
  const a = POSES.stand(3), b = POSES.cook(4), feet = soles(a).flat();
  assert.equal(blend(a, b, 0), a); assert.equal(blend(a, b, 1), b);
  for (let k = 0; k <= 1; k += 0.05) soles(blend(a, b, k)).flat().forEach((p, i) => assert.ok(p.distanceTo(feet[i]) < 0.008));
});

test('sitting down keeps the feet still while the hips travel', () => {
  // The sim carries the body half a metre back into the seat with the same easing as the blend.
  const a = POSES.stand(3), b = POSES.sit(0), ease = (k) => k * k * (3 - 2 * k), place = (k) => soles(blend(a, b, k)).map((f) => f[1].clone().add(new Vector3(0, 0.5 * ease(k), 0))), first = place(0);
  for (let k = 0; k <= 1; k += 0.05) place(k).forEach((p, i) => { assert.ok(p.distanceTo(first[i]) < 0.17, `foot moved ${p.distanceTo(first[i]).toFixed(2)} m`); assert.ok(p.z > -0.012); });
});

// How actor.js should put a person together: see walk() and journey() in poses.js.
const placeOf = (p) => [p.pos[0], -p.pos[2], p.facing, p.pos[1]], poseOf = (p, o) => (POSES[p.pose] ?? POSES.stand)(p.phase, o);
function still(p, t, o) {
  if (p.seated == null) return poseOf(p, o);
  const a = blend(POSES.stand(t, o), poseOf(p, o), p.seated); // leaning forwards is what makes getting up look like effort
  return { ...a, spine: [a.spine[0] + Math.sin(Math.PI * p.seated) * 24, a.spine[1], a.spine[2]] };
}
function act(sim, who, t, o = {}) {
  const near = [t, t + EASE, Math.max(0, t - EASE)].map((at) => [at, sim.person(who, at)]).find(([, p]) => p.moving);
  if (!near) { const p = sim.person(who, t); return { body: placeOf(p), angles: still(p, t, o) }; }
  const [at, p] = near, speed = gaitOf(o).speed, t0 = at - p.phase, t1 = at + p.left, tick = 1e-4, before = sim.person(who, t0 - tick), after = sim.person(who, t1 + tick);
  const { legs } = sim.tracks[who].findLast((e) => e.t <= t0 + tick).route, way = journey(legs, { before: before.facing, after: after.facing });
  // What someone was doing carries on under the first step, and what they come to begins under the last.
  const from = (m) => { const u = t0 + m / speed, seat = Math.min(u, t0 - tick); return before.seated == null ? poseOf({ ...before, phase: before.phase + u - t0 }, o) : still(sim.person(who, seat), seat, o); };
  const to = (m) => { const u = t0 + m / speed, seat = Math.max(u, t1 + tick); return after.seated == null ? poseOf({ ...after, phase: after.phase + u - t1 }, o) : still(sim.person(who, seat), seat, o); };
  // Getting out of a chair runs into the first step, and sitting down out of the last.
  const chair = (u) => [[before, Math.min(u, t0 - tick), t0 - tick], [after, Math.max(u, t1 + tick), t1 + tick]].filter(([b]) => b.seated != null).reduce((d, [, a, b]) => d.map((v, i) => v + placeOf(sim.person(who, a))[i] - placeOf(sim.person(who, b))[i]), [0, 0, 0, 0]);
  const where = (m) => { const u = t0 + m / speed, c = chair(u); return way(u - t0).map((v, i) => (i === 2 ? v : v + c[i])); };
  return { body: where((t - t0) * speed), angles: POSES.walk(t, { ...o, gone: (t - t0) * speed, left: (t1 - t) * speed, where, from, to }) };
}

const story = {
  people: { wren: { name: 'Wren', home: '3B' } },
  spots: { '3B': { sofa: [-1.06, -3.6, 0.06, 'seat', [[0.45, -2.95]]], plants: [-1.7, -1.6, -1.9], window: [1.2, -0.8, 0], near: [0.6, -0.8, 0], aisle: -1.5 } },
  tracks: { wren: [{ t: '6:00', at: '3B.sofa', do: 'read' }, { t: '6:01', at: '3B.plants', do: 'water' }, { t: '6:02', at: '3B.window', do: 'window' }, { t: '6:03', at: '3B.near', do: 'phone' }, { t: '6:04', at: '3B.sofa', do: 'cry' }, { t: '6:05', at: '3B.hall', do: 'knock' }] },
};
test('through the real sim, setting off, turning and stopping leave no foot sliding', () => {
  const sim = createSim(story), floor = sim.person('wren', 0).pos[1], dt = 1 / 60; assert.deepEqual(sim.problems, []);
  const place = (t, o) => { const { body: [x, y, f, z], angles } = act(sim, 'wren', t, o); return [angles, soles(angles).map((s) => s.map((p) => new Vector3(x + p.x * Math.cos(f) - p.y * Math.sin(f), y + p.x * Math.sin(f) + p.y * Math.cos(f), z + p.z - floor)))]; };
  for (const e of sim.tracks.wren.slice(1)) {
    let [a, was] = place(e.t - 1);
    for (let t = e.t - 1 + dt; t < e.arrive + 1; t += dt) {
      const [b, now] = place(t);
      now.forEach((foot, i) => {
        const k = was[i].reduce((m, p, j) => (p.z < was[i][m].z ? j : m), 0), p = was[i][k], q = foot[k];
        assert.ok(Math.min(...foot.map((v) => v.z)) > -0.012, `to ${e.at}: foot in the floor at ${(t - e.t).toFixed(2)}`);
        // What is left is a foot swivelling on the spot when the body turns further than a hip can.
        if (p.z < 0.0035 && q.z < 0.0035) assert.ok(Math.hypot(q.x - p.x, q.y - p.y) / dt < 0.75, `to ${e.at}: slides at ${(Math.hypot(q.x - p.x, q.y - p.y) / dt).toFixed(2)} m/s at ${(t - e.t).toFixed(2)}`);
      });
      // To 'near' nav.js goes in to the aisle and out again, a full turn in 1.6 s: that swings a leg harder than people do.
      for (const k in b) if (k !== 'root') assert.ok(spinOf(a[k], b[k]).length() < (ARMS.includes(k) ? 12 : e.at === '3B.near' ? 22 : 14), `to ${e.at}: ${k} turns ${spinOf(a[k], b[k]).length().toFixed(0)} degrees in a frame at ${(t - e.t).toFixed(2)}`);
      a = b; was = now;
    }
  }
});

test('a straight walk from standing to standing plants every step, in every gait', () => {
  for (const o of FLAT) for (const length of [0.7, 1.6, 4.3]) {
    const g = gaitOf(o), stand = (m) => POSES.stand(20 + m / g.speed, o), way = journey([{ from: [0, 0, 0], to: [0, 0, length], t0: 0, t1: length / g.speed }]), dt = 1 / 60; let was = null, slid = 0;
    for (let t = -0.5; t < length / g.speed + 0.5; t += dt) {
      const gone = t * g.speed, [, y] = way(t), a = POSES.walk(20 + t, { ...o, gone, left: length - gone, where: (m) => way(m / g.speed), from: stand, to: stand }), now = soles(a).map((f) => f.map((p) => p.add(new Vector3(0, y, 0))));
      if (was) now.forEach((foot, i) => { const k = was[i].reduce((m, p, j) => (p.z < was[i][m].z ? j : m), 0); if (was[i][k].z < 0.0035 && foot[k].z < 0.0035) slid = Math.max(slid, foot[k].distanceTo(was[i][k]) / dt); });
      was = now;
    }
    assert.ok(slid < 0.25, `${JSON.stringify(o)} over ${length} m: slides at ${slid.toFixed(2)} m/s`);
    assert.ok(Math.abs(was[0][1].y + length + 0.075) < 0.05, 'and ends where it should');
  }
});

test('moving over by a step is a sidestep, without turning round or crossing the feet', () => {
  for (const x of [-0.6, 0.6]) {
    const end = 0.6, dt = 1 / 60, way = journey([{ from: [0, 0, 0], to: [x, 0, 0], t0: 0, t1: end / 1.25 }], { before: 0, after: 0 }), stand = (m) => POSES.stand(20 + m / 1.25); let was = null, last = null;
    for (let t = -0.5; t < 1; t += dt) {
      const [bx, by, f] = way(t), gone = t * 1.25, a = POSES.walk(20 + t, { gone, left: end - gone, where: (m) => way(m / 1.25), from: stand, to: stand });
      assert.ok(Math.abs(f) < 0.35, `turns ${(f / RAD).toFixed(0)} degrees`);
      const now = soles(a).map((foot) => foot.map((p) => new Vector3(bx + p.x * Math.cos(f) - p.y * Math.sin(f), by + p.x * Math.sin(f) + p.y * Math.cos(f), p.z)));
      assert.ok(now[0][1].x - now[1][1].x > 0.03, `feet cross at ${t.toFixed(2)}`);
      if (was) now.forEach((foot, i) => foot.forEach((p, k) => { if (p.z < 0.0035 && was[i][k].z < 0.0035) assert.ok(p.distanceTo(was[i][k]) / dt < 0.35, `slides at ${(p.distanceTo(was[i][k]) / dt).toFixed(2)} m/s at ${t.toFixed(2)}`); }));
      if (last) for (const k in a) if (k !== 'root') assert.ok(spinOf(last[k], a[k]).length() < 12, `${k} jumps at ${t.toFixed(2)}`);
      was = now; last = a;
    }
  }
});

test('each gait is itself: steps, crouch and lean', () => {
  for (const [n, g] of Object.entries(GAITS)) {
    const o = n === 'old' ? { age: n } : { mood: n }, all = Array.from({ length: 300 }, (_, i) => POSES.walk(5 + i / 60, o)), z = all.map((a) => a.root[2]), bob = Math.max(...z) - Math.min(...z);
    const lean = all.map((a) => { const s = skeleton(a, ARMS).at, d = s.neck.clone().sub(s.pelvis); return Math.atan2(-d.y, d.z) / RAD; });
    if (n === 'old') assert.ok(g.stride / 2 <= 0.5 && Math.max(...lean) < 11, `old leans ${Math.max(...lean).toFixed(0)}`);
    if (n === 'sneaking') assert.ok(bob < 0.03, `sneaking bobs ${(bob * 1000).toFixed(0)} mm`);
    assert.ok(bob < 0.06, `${n} bobs ${(bob * 1000).toFixed(0)} mm`);
  }
});

test('two people hugging hold each other, and their heads stay apart', () => {
  const across = (v) => new Vector3(-v.x, -0.36 - v.y, v.z), skull = (s) => s.point('head', [0, -0.02, 1.54]);
  const toLine = (p, a, b) => { const d = b.clone().sub(a), k = Math.min(1, Math.max(0, p.clone().sub(a).dot(d) / d.lengthSq())); return p.distanceTo(a.clone().addScaledVector(d, k)); };
  for (const pair of [0, 1, 2]) for (let t = 0; t < 90; t += 0.2) {
    const a = skeleton(POSES.hug(t, { pair, seed: 4 })), b = skeleton(POSES.hug(t, { pair, partner: 1, seed: 9 })), heads = skull(a).distanceTo(across(skull(b)));
    assert.ok(heads > 0.2, `heads ${(heads * 100).toFixed(0)} cm apart at ${t.toFixed(1)}`);
    for (const [one, other] of [[a, b], [b, a]]) for (const n of ['L', 'R']) {
      const d = toLine(one.point(`hand.${n}`, HAND[n].grip), across(other.at.pelvis), across(other.at.neck));
      assert.ok(d > 0.075 && d < 0.2, `hand ${n} is ${(d * 100).toFixed(0)} cm from the middle of the other's back at ${t.toFixed(1)}`);
    }
  }
});

test('the one on their feet and the one in the bed have hold of each other, and their heads stay apart', () => {
  // The bed as it lies from the chair beside it
  const { at: [x, y], turn } = BEDSIDE, there = (v) => new Vector3(x + v.x * Math.cos(turn) - v.y * Math.sin(turn), y + v.x * Math.sin(turn) + v.y * Math.cos(turn), v.z), skull = (s) => s.point('head', [0, -0.02, 1.54]);
  const near = (p, a, b) => { const d = b.clone().sub(a), k = Math.min(1, Math.max(0, p.clone().sub(a).dot(d) / d.lengthSq())); return p.distanceTo(a.clone().addScaledVector(d, k)); };
  for (const pair of [1, 2]) for (let t = 0; t < 60; t += 0.2) {
    const a = skeleton(POSES.embrace(t, { pair, seed: 4 })), b = skeleton(POSES.embrace(t, { pair, partner: 1, seed: 9 })), heads = skull(a).distanceTo(there(skull(b)));
    assert.ok(heads > 0.18, `heads ${(heads * 100).toFixed(0)} cm apart at ${t.toFixed(1)}`);
    if (t < 9) for (const n of ['L', 'R']) { const d = near(a.point(`hand.${n}`, HAND[n].grip), there(b.at.pelvis), there(b.at.neck)); assert.ok(d < 0.24, `hand ${n} is ${(d * 100).toFixed(0)} cm from the other's back at ${t.toFixed(1)}`); }
  }
});

test('hands stay outside the body', () => {
  const near = (p, a, b) => { const d = b.clone().sub(a), k = Math.min(1, Math.max(0, p.clone().sub(a).dot(d) / d.lengthSq())); return p.distanceTo(a.clone().addScaledVector(d, k)); };
  for (const [n, o] of every) for (let t = 0; t < 60; t += 0.2) {
    const s = skeleton(POSES[n](t, o), ARMS); // the trunk is some 9 cm deep each side of the spine
    for (const h of ['L', 'R']) { const d = near(s.point(`hand.${h}`, HAND[h].grip), s.at.spine, s.at.chest.clone().lerp(s.at.neck, 0.7)); assert.ok(d > 0.085, `${label(n, o)}: hand ${h} is ${(d * 100).toFixed(1)} cm from the spine at ${t.toFixed(1)}`); }
  }
});

test('a parcel is wrapped in order, by hands that are there when it happens', () => {
  for (const seed of [0, 1, 5]) {
    let was = null;
    for (let t = 0.02; t < 84; t += 0.05) {
      const w = wrapping(t, seed), p = w.paper;
      if (was && t < 76) for (const k of ['out', 'near', 'far', 'across', 'along', 'bow']) {
        assert.ok(p[k] >= was[k] - 1e-9, `${k} comes undone at ${t.toFixed(1)}`);
        if (p[k] > was[k] + 1e-6) assert.ok(Math.min(...[w.L, w.R].map(([x, y, z]) => Math.hypot(Math.max(0, Math.abs(x) - 0.45), Math.max(0, Math.abs(y) - 0.28), Math.max(0, z - 0.4)))) < 0.02, `${k} moves by itself at ${t.toFixed(1)}`);
      }
      was = p;
    }
    assert.ok(was);
  }
});

test('fingers are found on both people, and every joint has a bone', () => {
  for (const file of ['wren', 'wren-far']) {
    const info = JSON.parse(fs.readFileSync(new URL(`../people/${file}.json`, import.meta.url))), raw = fs.readFileSync(new URL(`../people/${file}.bin`, import.meta.url)), bin = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), n = info.vertices;
    const i16 = new Int16Array(bin, 0, n * 12), g = new BufferGeometry(), skin = new InterleavedBuffer(new Uint8Array(bin, 0, n * 24), 24), p = new Float32Array(n * 3).map((_, i) => (i16[Math.floor(i / 3) * 12 + (i % 3)] / 32767) * 2);
    g.setAttribute('position', new BufferAttribute(p, 3)); g.setAttribute('bi', new InterleavedBufferAttribute(skin, 4, 16)); g.setAttribute('bw', new InterleavedBufferAttribute(skin, 4, 20, true)); g.setIndex(new BufferAttribute(new Uint32Array(bin, n * 24, info.indices), 1));
    const material = () => ({ vertexShader: 'uniform mat4 bones[22];' }), person = giveJoints({ info, uniforms: { bones: { value: Array.from({ length: 22 }, () => new Matrix4()) } }, mesh: { geometry: g, material: material() }, shadow: material() });
    const { at } = skeleton({}); for (const b of person.info.bones) assert.ok(at[b.name].distanceTo(new Vector3(...b.head)) < 0.006, `${file}: ${b.name} is not where poses.js thinks`);
    for (const b in POSES.stand(1)) if (b !== 'root') assert.ok(person.info.bones.some((x) => x.name === b), `${file} has no ${b}`);
  }
});

test('every prop builds, and stays in the hand it was given to', () => {
  const info = JSON.parse(fs.readFileSync(new URL('../people/wren.json', import.meta.url)));
  for (const n of PROPS) {
    const { geometry: g } = makeProp(n); g.computeBoundingBox();
    const size = g.boundingBox.getSize(new Vector3()), most = Math.max(...size);
    assert.ok(most > 0.03 && most < ({ broom: 1.5, bike: 2.2, wheelchair: 1.3 }[n] ?? 0.8) && g.attributes.position.array.every(Number.isFinite), `${n} is ${most} m`);
    assert.ok(g.attributes.position.count / 3 < 6000, `${n} has ${g.attributes.position.count / 3} triangles`);
  }
  for (const [pose, props] of Object.entries(PROPS_FOR)) for (const name of props) for (let t = 0; t < 40; t += 1.7) {
    // What holdProp needs of a person: bones as they stand, and somewhere to hang the prop.
    const s = skeleton(POSES[pose](t)), at = info.bones.map((b) => new Matrix4().compose(s.at[b.name], s.q[b.name], new Vector3(1, 1, 1)).multiply(new Matrix4().makeTranslation(...b.head.map((v) => -v))));
    const person = { info, mesh: new Object3D(), uniforms: { bones: { value: at }, place: { value: new Matrix4() } } }, mesh = holdProp(makeProp(name), person, pose, t), g = mesh.geometry, back = mesh.material.uniforms.hold.value.clone().invert();
    g.computeBoundingBox(); const near = Math.min(...palms(POSES[pose](t)).map((v) => g.boundingBox.distanceToPoint(v.applyMatrix4(back))));
    assert.ok(near < (pose === 'wrap' ? 0.25 : 0.06), // the parcel stays on the table while hands roll out paper and fetch tape
      `${pose}: ${name} is ${near.toFixed(2)} m from the nearest hand at ${t.toFixed(1)}`);
  }
});

// How far each palm is from the nearest triangle of what is held, in metres
const personAt = (info, s) => ({ info, mesh: new Object3D(), uniforms: { bones: { value: info.bones.map((b) => new Matrix4().compose(s.at[b.name], s.q[b.name], new Vector3(1, 1, 1)).multiply(new Matrix4().makeTranslation(...b.head.map((v) => -v)))) }, place: { value: new Matrix4() } } });
function reachOf(mesh, person, angles) {
  const { position: p, part } = mesh.geometry.attributes, { hold, parts } = mesh.material.uniforms, world = parts.value.map((m) => hold.value.clone().multiply(m)), face = new Triangle(), near = new Vector3(), found = palms(angles).map(() => Infinity), all = palms(angles);
  for (let i = 0; i < p.count; i += 3) {
    ['a', 'b', 'c'].forEach((k, j) => face[k].fromBufferAttribute(p, i + j).applyMatrix4(world[Math.round(part.getX(i))]));
    all.forEach((v, j) => { found[j] = Math.min(found[j], face.closestPointToPoint(v, near).distanceTo(v)); });
  }
  return found;
}
// The cloth lies over the back of the hand; the rest are against the palm.
const ONE_HAND = { mug: 'R', bowl: 'L', pan: 'R', knife: 'R', shears: 'R', cloth: 'R', card: 'R', tangerine: 'R', cable: 'R', boat: 'R', key: 'R' };
test('hands are on what they hold, standing and walking, and both of them where it takes two', () => {
  const info = JSON.parse(fs.readFileSync(new URL('../people/wren.json', import.meta.url)));
  for (const carry of NEW) { const mesh = makeProp(carry); for (const pose of ['stand', 'walk']) for (let t = 0.4; t < 30; t += 4.7) {
    const angles = POSES[pose](t, { carry }), person = personAt(info, skeleton(angles)); mesh.userData = {}; holdProp(mesh, person, pose, t, 0, { carry });
    reachOf(mesh, person, angles).forEach((d, i) => { if (!ONE_HAND[carry] || ONE_HAND[carry] === 'LR'[i]) assert.ok(d < (carry === 'cloth' ? 0.07 : 0.035), `${pose}: ${'LR'[i]} hand is ${(d * 100).toFixed(1)} cm from the ${carry} at ${t.toFixed(1)}`); });
  } }
});
test('hands are on what they hold sitting down too, on any seat, and come to it without a jump', () => {
  const info = JSON.parse(fs.readFileSync(new URL('../people/wren.json', import.meta.url)));
  for (const carry of ['mug', 'letter', 'bowl', 'laptop', 'box', 'tray']) { const mesh = makeProp(carry); for (const seat of [0.4, 0.48]) for (let t = 0.4; t < 60; t += 3.7) {
    const o = { carry, seat }, angles = POSES.sit(t, o), s = skeleton(angles), person = personAt(info, s); mesh.userData = {}; holdProp(mesh, person, 'sit', t, 0, o);
    reachOf(mesh, person, angles).forEach((d, i) => { if (!ONE_HAND[carry] || ONE_HAND[carry] === 'LR'[i]) assert.ok(d < 0.035, `${'LR'[i]} hand is ${(d * 100).toFixed(1)} cm from the ${carry} at ${t.toFixed(1)}`); });
    // All of it is above the lap, and in front of the body.
    const lap = seat + 0.1; for (const [i, p] of palms(angles).entries()) if (!ONE_HAND[carry] || ONE_HAND[carry] === 'LR'[i]) assert.ok(p.z > lap && p.z < seat + 0.55 && p.y < -0.18, `${carry}: ${'LR'[i]} hand at ${p.toArray().map((v) => v.toFixed(2))}`);
  }
  let was = null; for (let k = 0; k <= 1.0001; k += 0.02) { const now = palms(blend(POSES.stand(5, { carry }), POSES.sit(5, { carry }), k)); if (was) now.forEach((p, i) => assert.ok(p.distanceTo(was[i]) < 0.045, `${carry}: hand jumps ${p.distanceTo(was[i]).toFixed(3)} m`)); was = now; } }
});
test('people of every size have both hands on what takes two, and what stands on the floor stands on it', () => {
  const files = fs.readdirSync(new URL('../people', import.meta.url)).filter((f) => f.endsWith('.json') && !f.includes('-far')), X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
  for (const file of files) {
    const info = JSON.parse(fs.readFileSync(new URL(`../people/${file}`, import.meta.url)));
    for (const carry of ['fishpan', 'pot', 'tray', 'box', 'laptop', 'case-open', 'sheets', 'broom', 'bike', 'wheelchair']) for (const pose of ['stand', 'walk']) for (const t of [1.1, 13.9]) {
      const angles = POSES[pose](t, { carry }), world = []; // as person.pose() does it
      info.bones.forEach((b, i) => {
        const a = angles[b.name] ?? [0, 0, 0], h = new Vector3(...b.head), T = new Matrix4().makeTranslation(...h.clone().add(new Vector3(...(i ? [0, 0, 0] : angles.root))));
        [Z, Y, X].forEach((v, j) => T.multiply(new Matrix4().makeRotationAxis(v, a[2 - j] * RAD))); T.multiply(new Matrix4().makeTranslation(-h.x, -h.y, -h.z)); world[i] = b.parent < 0 ? T : world[b.parent].clone().multiply(T);
      });
      const person = { info, mesh: new Object3D(), uniforms: { bones: { value: world }, place: { value: new Matrix4() } } }, mesh = holdProp(makeProp(carry), person, pose, t, 0, { carry }), { position: p, part } = mesh.geometry.attributes, { hold, parts } = mesh.material.uniforms;
      const grips = ['L', 'R'].map((n) => { const i = info.bones.findIndex((b) => b.name === `hand.${n}`); return HAND[n].grip.clone().sub(HAND[n].wrist).add(new Vector3(...info.bones[i].head)).applyMatrix4(world[i]); }), face = new Triangle(), near = new Vector3(), best = [9, 9]; let low = 9;
      for (let i = 0; i < p.count; i += 3) { const m = hold.value.clone().multiply(parts.value[Math.round(part.getX(i))]); ['a', 'b', 'c'].forEach((k, j) => { face[k].fromBufferAttribute(p, i + j).applyMatrix4(m); low = Math.min(low, face[k].z); }); grips.forEach((v, j) => { best[j] = Math.min(best[j], face.closestPointToPoint(v, near).distanceTo(v)); }); }
      best.forEach((d, i) => assert.ok(d < 0.04, `${file} ${pose}: ${'LR'[i]} hand is ${(d * 100).toFixed(1)} cm from the ${carry}`));
      if (['broom', 'bike', 'wheelchair'].includes(carry)) assert.ok(low > -0.03 && low < 0.02, `${file}: the ${carry} is ${(low * 100).toFixed(1)} cm off the floor`);
    }
  }
});
