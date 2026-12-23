// Poses as pure functions of time. A pose says where the feet stand, where the
// hands work and what the eyes are on; solve() bends the joints to suit, so hands
// land on their work and feet stay on the floor whatever the body does above them.
//
// What comes out is what person.pose() takes: degrees about the building's axes,
// seen from the rest pose (x tips forwards, y leans sideways, z turns), and root,
// which moves the hips in metres. The body faces -y and its left side is +x.
//
// options, all optional: { seed, age: 'old', mood: 'hurried' | 'sneaking' | 'low',
//   speed, rise, carry, seat, top }. Give each person their own seed, or two people
// doing the same thing will do it in step.
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

const { sin, cos, PI, abs, min, max, floor, sqrt, hypot } = Math, TAU = PI * 2, RAD = PI / 180;
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const clamp = (v, a = 0, b = 1) => min(b, max(a, v)), mix = (a, b, k) => a + (b - a) * k;
const smooth = (k) => { k = clamp(k); return k * k * (3 - 2 * k); };
const mix3 = (a, b, k) => a.map((v, i) => mix(v, b[i], k)), add = (a, b) => a.map((v, i) => v + b[i]);

// Heights the poses were made for, in metres, and how far in front (-y) things are.
// Rooms should put their furniture here; seat and top can be changed with options.
export const SURFACES = {
  sit: { seat: 0.4 }, read: { seat: 0.4 }, cry: { seat: 0.4 }, ukulele: { seat: 0.4 },
  eat: { seat: 0.45, top: 0.74, near: -0.2 }, write: { seat: 0.45, top: 0.74, near: -0.2 }, play: { seat: 0.48, top: 0.72, near: -0.28 },
  cook: { top: 0.9, near: -0.2 }, wash: { top: 0.9, near: -0.2 }, wrap: { top: 0.84, near: -0.2 },
  knock: { wall: -0.52 }, listen: { wall: -0.27 }, reach: { wall: -0.5, shelf: 1.86 }, sleep: { bed: 0.45 },
};

// --- small human irregularities, each a function of time alone -------------------
const hash = (i, s = 0) => { let h = Math.imul(i | 0, 374761393) ^ Math.imul((s * 977 + 13) | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// Drifts between -1 and 1 and never repeats; about one change of mind a second.
const drift = (t, s = 0) => { const n = (x, q) => { const i = floor(x), f = x - i; return mix(hash(i, q), hash(i + 1, q), f * f * f * (f * (f * 6 - 15) + 10)) * 2 - 1; }; return n(t, s) * 0.7 + n(t * 2.3 + 9, s + 0.5) * 0.3; };
// Holds still, then moves to a new value (0 to 1): how eyes, weight and attention behave.
const shift = (t, every, s, takes = 0.7) => { const x = t / every, i = floor(x), at = 0.55 * hash(i, s + 0.3); return mix(hash(i - 1, s), hash(i, s), smooth(((x - i - at) * every) / takes)); };
// Something done now and then: 0 when it is not happening, else how far through it is.
const moment = (t, every, lasts, s, chance = 1) => { const x = t / every, i = floor(x); if (hash(i, s + 0.7) > chance) return 0; const u = ((x - i) * every - hash(i, s) * (every - lasts)) / lasts; return u > 0 && u < 1 ? u : 0; };
const span = (u, a, b, c = 1, d = 1) => (u ? smooth((u - a) / (b - a)) * (d > c ? 1 - smooth((u - c) / (d - c)) : 1) : 0);
const bump = (u) => (u > 0 && u < 1 ? sin(PI * u) ** 2 : 0);
// Moves through [when, value] pairs, resting briefly at each.
const through = (u, keys) => { let k = 0; while (k < keys.length - 2 && u > keys[k + 1][0]) k++; const [a, p] = keys[k], [b, q] = keys[k + 1], e = smooth((u - a) / (b - a)); return p.map((v, i) => mix(v, q[i], e)); };
// Breathing in is quicker than breathing out, and no two breaths match.
const breath = (t, s = 0, rate = 0.25) => { const x = t * rate + 0.12 * drift(t * 0.17, s + 5), f = x - floor(x); return (f < 0.4 ? smooth(f / 0.4) : 1 - smooth((f - 0.4) / 0.6)) * (0.8 + 0.2 * drift(t * 0.11, s + 6)); };

// --- the skeleton, from people/wren.json ----------------------------------------
const REST = { pelvis: [0, 0.01, 0.9], spine: [0, 0.01, 1.03], chest: [0, 0.01, 1.18], neck: [0, 0.02, 1.375], head: [0, -0.01, 1.45] };
const PARENT = { spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck' };
const SIDES = { L: 1, R: -1 };
for (const [n, s] of Object.entries(SIDES)) {
  Object.assign(REST, { [`clav.${n}`]: [0.02 * s, 0, 1.345], [`arm.${n}`]: [0.155 * s, 0.005, 1.315], [`fore.${n}`]: [0.24 * s, 0.03, 1.075], [`hand.${n}`]: [0.335 * s, -0.035, 0.87], [`fingers.${n}`]: [0.378 * s, -0.062, 0.774],
    [`thigh.${n}`]: [0.09 * s, 0, 0.86], [`shin.${n}`]: [0.112 * s, -0.012, 0.47], [`foot.${n}`]: [0.125 * s, 0.045, 0.09] });
  Object.assign(PARENT, { [`clav.${n}`]: 'chest', [`arm.${n}`]: `clav.${n}`, [`fore.${n}`]: `arm.${n}`, [`hand.${n}`]: `fore.${n}`, [`fingers.${n}`]: `hand.${n}`, [`thigh.${n}`]: 'pelvis', [`shin.${n}`]: `thigh.${n}`, [`foot.${n}`]: `shin.${n}` });
}
const ORDER = ['pelvis', 'spine', 'chest', 'neck', 'head', ...['L', 'R'].flatMap((n) => ['clav', 'arm', 'fore', 'hand', 'fingers', 'thigh', 'shin', 'foot'].map((b) => `${b}.${n}`))];
const at0 = Object.fromEntries(Object.entries(REST).map(([n, p]) => [n, V(...p)])), step0 = Object.fromEntries(Object.entries(PARENT).map(([n, p]) => [n, at0[n].clone().sub(at0[p])]));

const basis = (u, w) => { const x = u.clone().normalize(), z = V().crossVectors(x, w).normalize(); return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, V().crossVectors(z, x), z)); };
const turn = (axis, deg) => new Quaternion().setFromAxisAngle(axis, deg * RAD), X = V(1), Y = V(0, 1), Z = V(0, 0, 1);
const euler = new Euler();
const toQuat = (a) => new Quaternion().setFromEuler(euler.set((a?.[0] ?? 0) * RAD, (a?.[1] ?? 0) * RAD, (a?.[2] ?? 0) * RAD, 'ZYX'));
const toAngles = (q) => { euler.setFromQuaternion(q, 'ZYX'); return [euler.x / RAD, euler.y / RAD, euler.z / RAD]; };

// A limb is two bones and the plane they bend in.
const limb0 = (a, b, c) => { const u = at0[b].clone().sub(at0[a]), f = at0[c].clone().sub(at0[b]), h = V().crossVectors(u, f); return { a: u.length(), b: f.length(), top: basis(u, h).invert(), low: basis(f, h).invert(), along: f.clone().normalize() }; };
// The hand at rest: where a held thing sits in the palm, where the fingers point, which way the palm faces.
export const HAND = Object.fromEntries(Object.entries(SIDES).map(([n, s]) => [n, { grip: V(0.348 * s, -0.058, 0.79), tip: V(0.408 * s, -0.085, 0.705), dir: V(0.39 * s, -0.25, -0.89).normalize(), palm: V(-0.9 * s, -0.07, -0.375).normalize() }]));
const LIMB = {}, HAND0 = {}, HINGE = {};
for (const n of ['L', 'R']) { LIMB[`arm.${n}`] = limb0(`arm.${n}`, `fore.${n}`, `hand.${n}`); LIMB[`thigh.${n}`] = limb0(`thigh.${n}`, `shin.${n}`, `foot.${n}`); HAND0[n] = basis(HAND[n].dir, HAND[n].palm).invert(); HINGE[n] = V().crossVectors(HAND[n].dir, HAND[n].palm).normalize(); }
const LEG = LIMB['thigh.L'].a + LIMB['thigh.L'].b, BALL = V(0.01, -0.105, -0.09), HEEL = V(0, 0.036, -0.088);

// Bend a limb from `from` to reach `to`, its middle joint pushed towards `pole`.
function bend(L, from, to, pole) {
  const d = to.clone().sub(from), far = (L.a + L.b) * 0.997, D = clamp(d.length(), abs(L.a - L.b) + 0.09, far), u = d.normalize();
  const c = clamp((L.a * L.a + D * D - L.b * L.b) / (2 * L.a * D), -1, 1), out = pole.clone().addScaledVector(u, -pole.dot(u)).normalize(), h = V().crossVectors(out, u);
  const up = u.clone().multiplyScalar(c).addScaledVector(out, sqrt(1 - c * c)), end = from.clone().addScaledVector(u, D), low = end.clone().sub(from).addScaledVector(up, -L.a);
  return { top: basis(up, h).multiply(L.top), low: basis(low, h).multiply(L.low), end };
}

// Where every bone is and how it is turned, for a set of angles.
export function skeleton(angles, only = ORDER) {
  const at = {}, q = {};
  for (const n of only) {
    const p = PARENT[n], own = toQuat(angles[n]);
    if (!p) { at[n] = at0[n].clone().add(V(...(angles.root ?? [0, 0, 0]))); q[n] = own; } else { at[n] = step0[n].clone().applyQuaternion(q[p]).add(at[p]); q[n] = q[p].clone().multiply(own); }
  }
  // A point given in the rest pose, carried along by a bone
  return { at, q, point: (n, p) => (p.isVector3 ? p.clone() : V(...p)).sub(at0[n]).applyQuaternion(q[n]).add(at[n]) };
}

const TRUNK = ['pelvis', 'spine', 'chest'], LEGS = ['pelvis', ...['L', 'R'].flatMap((n) => [`thigh.${n}`, `shin.${n}`, `foot.${n}`])];
const softly = (x, e = 0.012) => (x > e ? x : x < -e ? 0 : (x + e) ** 2 / (4 * e));

// Put the legs of `out` where the feet want to be. feet: { L: { ankle, turn, pole } }
function plant(out, feet, lower = true) {
  let body = skeleton(out, ['pelvis', 'thigh.L', 'thigh.R']);
  if (lower) {
    // The hips drop just enough for both feet to reach the floor.
    let drop = 0;
    for (const n of ['L', 'R']) { const h = body.at[`thigh.${n}`], a = feet[n].ankle, flat = hypot(h.x - a.x, h.y - a.y); drop = max(drop, softly(h.z - a.z - sqrt(max(0, (LEG * 0.996) ** 2 - flat * flat)))); }
    out.root[2] -= drop; for (const n of ['L', 'R']) body.at[`thigh.${n}`].z -= drop;
  }
  for (const n of ['L', 'R']) {
    const f = feet[n], leg = bend(LIMB[`thigh.${n}`], body.at[`thigh.${n}`], f.ankle, f.pole);
    out[`thigh.${n}`] = toAngles(body.q.pelvis.clone().invert().multiply(leg.top));
    out[`shin.${n}`] = toAngles(leg.top.clone().invert().multiply(leg.low));
    out[`foot.${n}`] = toAngles(leg.low.clone().invert().multiply(f.turn));
  }
}

/* pose = {
     root, pelvis, spine, chest: as in the output
     look: [x, y, z] the head turns to face; tilt: ear towards shoulder
     legs: { L, R: { at: [x, y] under the ankle, z: height of the sole, out: toes turned out, pitch: heel up (+) or toes up (-),
             ankle: [x, y, z] instead of at, knee: which way it points, bones: [thigh, shin, foot] to skip all this } }
     arms: { L, R: { at: where the grip (or by: 'tip', the fingertips) goes, dir: way the fingers point, palm: way it faces,
             curl: fingers, elbow: way it points, on: a bone, when these are given in the rest pose and ride on that bone } } } */
function solve(p, o = {}) {
  const old = o.age === 'old' ? 1 : 0, low = o.mood === 'low' ? 1 : 0;
  const out = { root: [...(p.root ?? [0, 0, 0])], pelvis: p.pelvis ?? [0, 0, 0], spine: add(p.spine ?? [0, 0, 0], [old * 9 + low * 4, 0, 0]), chest: add(p.chest ?? [0, 0, 0], [old * 9 + low * 5, 0, 0]) };
  const legs = p.legs ?? {}, feet = {};
  for (const [n, s] of Object.entries(SIDES)) {
    const f = { ...FOOT[n], ...legs[n] };
    if (f.bones) { ['thigh', 'shin', 'foot'].forEach((b, i) => { out[`${b}.${n}`] = f.bones[i]; }); continue; }
    const flat = turn(Z, f.out * s), q = flat.clone().multiply(turn(X, f.pitch ?? 0));
    let ankle;
    if (f.ankle) ankle = V(...f.ankle);
    else {
      // The foot rolls over its heel with the toes up and over its ball with the heel up.
      const pivot = f.pivot ?? ((f.pitch ?? 0) > 0 ? 1 : 0), roll = (b) => b.clone().applyQuaternion(flat).sub(b.clone().applyQuaternion(q));
      ankle = V(f.at[0], f.at[1], (f.z ?? 0) + 0.09).addScaledVector(roll(BALL), pivot).addScaledVector(roll(HEEL), 1 - pivot);
    }
    feet[n] = { ankle, turn: q, pole: f.knee ? V(...f.knee) : V(0.12 * s, -1, 0).applyQuaternion(flat) };
  }
  if (feet.L && feet.R) plant(out, feet, !p.sitting);

  const body = skeleton(out, TRUNK), arms = p.arms ?? {};
  if (p.look) {
    const eye = V(0, -0.05, 1.53).sub(at0.chest).applyQuaternion(body.q.chest).add(body.at.chest), d = V(...p.look).sub(eye).normalize().applyQuaternion(body.q.chest.clone().invert());
    const yaw = 66 * Math.tanh(Math.atan2(d.x, -d.y) / RAD / 66), nod = clamp(Math.atan2(-d.z, hypot(d.x, d.y)) / RAD, -42, 52), tilt = p.tilt ?? 0;
    out.neck = [nod * 0.42, tilt * 0.4, yaw * 0.4]; out.head = [nod * 0.58, tilt * 0.6, yaw * 0.6];
  } else { out.neck = p.neck ?? [0, 0, 0]; out.head = p.head ?? [0, 0, 0]; }
  const all = skeleton(out, [...TRUNK, 'neck', 'head']);
  for (const [n, s] of Object.entries(SIDES)) {
    const a = { ...HANG[n], ...arms[n] }, h = HAND[n], ride = (v) => (a.on ? V(...v).applyQuaternion(all.q[a.on]) : V(...v));
    let to = a.on ? all.point(a.on, a.at) : V(...a.at);
    const hand = basis(ride(a.dir), ride(a.palm)).multiply(HAND0[n]), curl = a.curl ?? 26;
    // The shoulder blade follows the arm up and forwards.
    const inv = all.q.chest.clone().invert(), rel = to.clone().sub(all.point('chest', at0[`arm.${n}`])).applyQuaternion(inv), lift = smooth((rel.z + 0.15) / 0.6), fwd = smooth((-rel.y - 0.15) / 0.45), over = smooth((-rel.x * s - 0.05) / 0.35);
    const clav = toQuat([0, -s * (24 * lift + (a.shrug ?? 0)), -s * (9 * fwd + 9 * over)]), from = step0[`arm.${n}`].clone().applyQuaternion(clav).add(step0[`clav.${n}`]).applyQuaternion(all.q.chest).add(all.at.chest);
    const point = a.by === 'tip' ? h.tip.clone().sub(at0[`fingers.${n}`]).applyQuaternion(turn(HINGE[n], curl)).add(at0[`fingers.${n}`]) : h.grip;
    to.sub(point.clone().sub(at0[`hand.${n}`]).applyQuaternion(hand));
    const arm = bend(LIMB[`arm.${n}`], from, to, ride(a.elbow ?? [0.45 * s, 0.6, -0.8])), clavQ = all.q.chest.clone().multiply(clav);
    // Turning the hand over is mostly done by the forearm, not the wrist.
    const rel2 = arm.low.clone().invert().multiply(hand), ax = LIMB[`arm.${n}`].along;
    let tw = 2 * Math.atan2(rel2.x * ax.x + rel2.y * ax.y + rel2.z * ax.z, rel2.w); tw = Math.atan2(sin(tw), cos(tw));
    const low = arm.low.clone().multiply(turn(ax, (tw / RAD) * 0.7));
    out[`clav.${n}`] = toAngles(clav); out[`arm.${n}`] = toAngles(clavQ.clone().invert().multiply(arm.top));
    out[`fore.${n}`] = toAngles(arm.top.clone().invert().multiply(low)); out[`hand.${n}`] = toAngles(low.clone().invert().multiply(hand)); out[`fingers.${n}`] = toAngles(turn(HINGE[n], curl));
  }
  return out;
}

const FOOT = { L: { at: [0.105, 0.03], out: 9 }, R: { at: [-0.105, 0.045], out: 11 } };
const HANG = Object.fromEntries(Object.entries(SIDES).map(([n, s]) => [n, { on: 'chest', at: [0.232 * s, -0.012, 0.772], dir: [0.04 * s, -0.16, -1], palm: [-1, -0.12 * s, 0].map((v, i) => (i ? v * s : v * s)), curl: 34, elbow: [0.35 * s, 1, 0] }]));
