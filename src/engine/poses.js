// Poses as pure functions of time. A pose says where the feet stand, where the
// hands work and what the eyes are on; solve() bends the joints to suit, so hands
// land on their work and feet stay on the floor whatever the body does above them.
//
// What comes out is what person.pose() takes: degrees about the building's axes,
// seen from the rest pose (x tips forwards, y leans sideways, z turns), and root,
// which moves the hips in metres. The body faces -y and its left side is +x.
//
// options, all optional:
//   seed           give each person their own, or two people doing one thing do it in step
//   age: 'old', mood: 'hurried' | 'sneaking' | 'low'
//   carry          a name from LOADS, for standing, walking and sitting
//   seat, top      heights of the furniture, where it differs from SURFACES (listen with a seat: the spot is for sitting against that wall, so stand back from it)
//   pair, partner, taller   for a hug, see hug()
//   speed, rise, gone, left, ease, where, from, to   for a walk, see walk() and journey()
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

const { sin, cos, PI, abs, min, max, floor, sqrt, hypot } = Math, TAU = PI * 2, RAD = PI / 180;
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const clamp = (v, a = 0, b = 1) => min(b, max(a, v)), mix = (a, b, k) => a + (b - a) * k;
const smooth = (k) => { k = clamp(k); return k * k * (3 - 2 * k); };
const mix3 = (a, b, k) => a.map((v, i) => mix(v, b[i], k)), add = (a, b) => a.map((v, i) => v + b[i]);
const times = (v, k) => v.map((x) => x * k);

// Heights the poses were made for, in metres, and how far in front (-y) things are.
// Rooms should put their furniture here; seat and top can be changed with options.
export const SURFACES = {
  sit: { seat: 0.4 }, read: { seat: 0.4 }, cry: { seat: 0.4 }, ukulele: { seat: 0.4 },
  eat: { seat: 0.45, top: 0.74, near: -0.2 }, write: { seat: 0.45, top: 0.74, near: -0.2 },
  play: { seat: 0.48, top: 0.72, near: -0.28 },
  cook: { top: 0.9, near: -0.2 }, wash: { top: 0.9, near: -0.2 }, wrap: { top: 0.84, near: -0.2 },
  busy: { top: 0.9, near: -0.2 }, tinker: { seat: 0.45, top: 0.74, near: -0.2 }, knead: { top: 0.9, near: -0.2 }, across: { seat: 0.45, top: 0.74, near: -0.2 }, rummage: { top: 0.8, near: -0.2 },
  curl: { bed: 0.45 }, tick: { wall: -0.5 }, take: { wall: -0.5 }, string: { wall: -0.5 }, latch: { wall: -0.5 }, lap: { seat: 0.43 }, propped: { bed: 0.44 }, supper: { bed: 0.44 }, dial: { bed: 0.44 }, beckon: { bed: 0.44 },
  knock: { wall: -0.52 }, listen: { wall: -0.37 }, reach: { wall: -0.5, shelf: 1.86 }, sleep: { bed: 0.45 },
};

// --- small human irregularities, each a function of time alone -------------------
const hash = (i, s = 0) => {
  let h = Math.imul(i | 0, 374761393) ^ Math.imul((s * 977 + 13) | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const wander = (x, s) => {
  const i = floor(x), f = x - i;
  return mix(hash(i, s), hash(i + 1, s), f * f * f * (f * (f * 6 - 15) + 10)) * 2 - 1;
};
// Drifts between -1 and 1 and never repeats; about one change of mind a second.
const drift = (t, s = 0) => wander(t, s) * 0.7 + wander(t * 2.3 + 9, s + 0.5) * 0.3;
// Holds still, then moves to a new value (0 to 1): how eyes, weight and attention behave.
const shift = (t, every, s, takes = 0.7) => {
  const x = t / every, i = floor(x), at = 0.55 * hash(i, s + 0.3);
  return mix(hash(i - 1, s), hash(i, s), smooth(((x - i - at) * every) / takes));
};
// The same for a yes or no, eased between 0 and 1.
const choice = (t, every, s, chance = 0.5, takes = 1) => {
  const x = t / every, i = floor(x), at = 0.55 * hash(i, s + 0.3), is = (j) => (hash(j, s) < chance ? 1 : 0);
  return mix(is(i - 1), is(i), smooth(((x - i - at) * every) / takes));
};
// Something done once in each stretch of time: u runs 0 to 1 while it happens and stays at 1 after.
const episode = (t, every, lasts, s) => {
  const x = t / every, i = floor(x);
  return { i, u: clamp(((x - i) * every - hash(i, s) * (every - lasts)) / lasts) };
};
// Something done now and then: 0 when it is not happening, else how far through it is.
const moment = (t, every, lasts, s, chance = 1) => {
  const { i, u } = episode(t, every, lasts, s);
  return hash(i, s + 0.7) > chance || u === 1 ? 0 : u;
};
// Several small things a person does in no fixed order, one in each stretch of time.
// Gives how far through each one is, 0 if it is not happening.
const beats = (t, every, lasts, s, names) => {
  const { i, u } = episode(t, every, lasts, s), n = names.length, round = floor(i / n), at = i - round * n;
  const order = names.map((name, j) => [hash(round * n + j, s + 0.9), name]).sort((a, b) => a[0] - b[0]);
  return Object.fromEntries(order.map(([, name], j) => [name, j === at && u < 1 ? u : 0]));
};
// Up between a and b, down between c and d, of something that is u of the way through.
const span = (u, a, b, c = 1, d = 1) => (u ? smooth((u - a) / (b - a)) * (d > c ? 1 - smooth((u - c) / (d - c)) : 1) : 0);
const held = (u) => span(u, 0, 0.2, 0.8, 1);
const bump = (u) => (u > 0 && u < 1 ? sin(PI * u) ** 2 : 0);
const frac = (x) => x - floor(x);
// Breathing in is quicker than breathing out, and no two breaths match.
const breath = (t, s = 0, rate = 0.25) => {
  const f = frac(t * rate + 0.12 * drift(t * 0.17, s + 5));
  return (f < 0.4 ? smooth(f / 0.4) : 1 - smooth((f - 0.4) / 0.6)) * (0.8 + 0.2 * drift(t * 0.11, s + 6));
};

// --- the skeleton, from people/wren.json; the finger joints are what giveJoints() adds ----
const REST = { pelvis: [0, 0.01, 0.9], spine: [0, 0.01, 1.03], chest: [0, 0.01, 1.18], neck: [0, 0.02, 1.375], head: [0, -0.01, 1.45] };
const PARENT = { spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck' };
const SIDES = { L: 1, R: -1 }, FINGERS = ['index', 'middle', 'ring', 'little'];
const ARM = {
  clav: ['chest', [0.02, 0, 1.345]], arm: ['clav', [0.155, 0.005, 1.315]], fore: ['arm', [0.24, 0.03, 1.075]], hand: ['fore', [0.335, -0.035, 0.87]],
  thumb: ['hand', [0.351, -0.065, 0.834]],
  index: ['hand', [0.378, -0.093, 0.783]], middle: ['hand', [0.38, -0.069, 0.774]], ring: ['hand', [0.382, -0.047, 0.766]], little: ['hand', [0.384, -0.02, 0.756]],
  index2: ['index', [0.397, -0.118, 0.746]], middle2: ['middle', [0.399, -0.088, 0.735]], ring2: ['ring', [0.401, -0.062, 0.726]], little2: ['little', [0.403, -0.028, 0.713]],
};
const LEGBONES = { thigh: ['pelvis', [0.09, 0, 0.86]], shin: ['thigh', [0.112, -0.012, 0.47]], foot: ['shin', [0.125, 0.045, 0.09]], toes: ['foot', [0.125, -0.055, 0.012]] };
for (const [n, s] of Object.entries(SIDES)) for (const [b, [parent, [x, y, z]]] of Object.entries({ ...ARM, ...LEGBONES })) {
  REST[`${b}.${n}`] = [x * s, y, z];
  PARENT[`${b}.${n}`] = parent === 'chest' || parent === 'pelvis' ? parent : `${parent}.${n}`;
}
const ORDER = Object.keys(REST);
const at0 = Object.fromEntries(Object.entries(REST).map(([n, p]) => [n, V(...p)]));
const step0 = Object.fromEntries(Object.entries(PARENT).map(([n, p]) => [n, at0[n].clone().sub(at0[p])]));

const basis = (u, w) => {
  const x = u.clone().normalize(), z = V().crossVectors(x, w).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, V().crossVectors(z, x), z));
};
const turn = (axis, deg) => new Quaternion().setFromAxisAngle(axis, deg * RAD), X = V(1), Z = V(0, 0, 1);
const euler = new Euler();
const toQuat = (a) => new Quaternion().setFromEuler(euler.set((a?.[0] ?? 0) * RAD, (a?.[1] ?? 0) * RAD, (a?.[2] ?? 0) * RAD, 'ZYX'));
const toAngles = (q) => { euler.setFromQuaternion(q, 'ZYX'); return [euler.x / RAD, euler.y / RAD, euler.z / RAD]; };

// A limb is two bones and the plane they bend in.
const limb0 = (a, b, c) => {
  const u = at0[b].clone().sub(at0[a]), f = at0[c].clone().sub(at0[b]), h = V().crossVectors(u, f);
  return { a: u.length(), b: f.length(), top: basis(u, h).invert(), low: basis(f, h).invert(), along: f.clone().normalize() };
};
// The hand at rest: where a held thing sits in the palm, where the fingers point, which way the palm faces.
export const HAND = Object.fromEntries(Object.entries(SIDES).map(([n, s]) => [n, {
  wrist: V(...REST[`hand.${n}`]), grip: V(0.348 * s, -0.058, 0.79), tip: V(0.416 * s, -0.104, 0.698),
  dir: V(0.39 * s, -0.25, -0.89).normalize(), palm: V(-0.9 * s, -0.07, -0.375).normalize(),
}]));
const LIMB = {}, HAND0 = {}, HINGE = {};
for (const n of ['L', 'R']) {
  LIMB[`arm.${n}`] = limb0(`arm.${n}`, `fore.${n}`, `hand.${n}`);
  LIMB[`thigh.${n}`] = limb0(`thigh.${n}`, `shin.${n}`, `foot.${n}`);
  HAND0[n] = basis(HAND[n].dir, HAND[n].palm).invert();
  HINGE[n] = V().crossVectors(HAND[n].dir, HAND[n].palm).normalize();
}
const LEG = LIMB['thigh.L'].a + LIMB['thigh.L'].b, BALL = V(0.01, -0.105, -0.09), HEEL = V(0, 0.036, -0.088);
const COLLAR = hypot(0.135, 0.03);

const softly = (x, e = 0.012) => (x > e ? x : x < -e ? 0 : (x + e) ** 2 / (4 * e)); // max(x, 0) without the corner
// Bend a limb from `from` to reach `to`, its middle joint pushed towards `pole`.
function bend(L, from, to, pole, give = 0.004) {
  // It eases into its full length, or the joint would snap straight.
  const d = to.clone().sub(from), far = (L.a + L.b) * 0.9992;
  const close = abs(L.a - L.b) + 0.09, D = close + softly(far - softly(far - d.length(), give) - close), u = d.normalize();
  const c = clamp((L.a * L.a + D * D - L.b * L.b) / (2 * L.a * D), -1, 1);
  const out = pole.clone().addScaledVector(u, -pole.dot(u)).normalize(), h = V().crossVectors(out, u);
  const up = u.clone().multiplyScalar(c).addScaledVector(out, sqrt(1 - c * c)), end = from.clone().addScaledVector(u, D);
  const low = end.clone().sub(from).addScaledVector(up, -L.a);
  return { top: basis(up, h).multiply(L.top), low: basis(low, h).multiply(L.low), end };
}

// Where every bone is and how it is turned, for a set of angles.
export function skeleton(angles, only = ORDER) {
  const at = {}, q = {};
  for (const n of only) {
    const p = PARENT[n], own = toQuat(angles[n]);
    if (!p) { at[n] = at0[n].clone().add(V(...(angles.root ?? [0, 0, 0]))); q[n] = own; continue; }
    at[n] = step0[n].clone().applyQuaternion(q[p]).add(at[p]); q[n] = q[p].clone().multiply(own);
  }
  // A point given in the rest pose, carried along by a bone
  return { at, q, point: (n, p) => (p.isVector3 ? p.clone() : V(...p)).sub(at0[n]).applyQuaternion(q[n]).add(at[n]) };
}

const TRUNK = ['pelvis', 'spine', 'chest'], LEGS = ['pelvis', ...['L', 'R'].flatMap((n) => [`thigh.${n}`, `shin.${n}`, `foot.${n}`])];

// Put the legs of `out` where the feet want to be. feet: { L: { ankle, turn, pole } }
// spare: length to leave in the knees. A mix of poses that have it already asks for none, so it is not taken twice.
function plant(out, feet, lower = true, spare = 0.006) {
  const body = skeleton(out, ['pelvis', 'thigh.L', 'thigh.R']);
  if (lower) {
    // The hips drop just enough for both feet to reach the floor.
    let drop = 0;
    for (const n of ['L', 'R']) {
      const h = body.at[`thigh.${n}`], a = feet[n].ankle, flat = hypot(h.x - a.x, h.y - a.y);
      const more = softly(h.z - a.z - sqrt(max(0, (LEG * 0.998) ** 2 - flat * flat)) + spare, spare ? 0.045 : 0.006);
      drop += softly(more - drop, spare ? 0.06 : 1e-4); // the greater of the two, without a corner where they change over
    }
    out.root[2] -= drop; for (const n of ['L', 'R']) body.at[`thigh.${n}`].z -= drop;
  }
  for (const n of ['L', 'R']) {
    const f = feet[n], leg = bend(LIMB[`thigh.${n}`], body.at[`thigh.${n}`], f.ankle, f.pole);
    out[`thigh.${n}`] = toAngles(body.q.pelvis.clone().invert().multiply(leg.top));
    out[`shin.${n}`] = toAngles(leg.top.clone().invert().multiply(leg.low));
    out[`foot.${n}`] = toAngles(leg.low.clone().invert().multiply(f.turn));
  }
}

const FOOT = { L: { at: [0.105, 0.03], out: 9 }, R: { at: [-0.105, 0.045], out: 11 } };
// The foot rolls over its heel with the toes up and over its ball with the heel up.
function footing(f, s) {
  const flat = turn(Z, f.out * s), q = flat.clone().multiply(turn(X, f.pitch ?? 0)), pole = f.knee ? V(...f.knee) : V(0.12 * s, -1, 0).applyQuaternion(flat);
  if (f.ankle) return { ankle: V(...f.ankle), turn: q, pole };
  const pivot = f.pivot ?? ((f.pitch ?? 0) > 0 ? 1 : 0), roll = (b) => b.clone().applyQuaternion(flat).sub(b.clone().applyQuaternion(q));
  const ankle = V(f.at[0], f.at[1], (f.z ?? 0) + 0.09).addScaledVector(roll(BALL), pivot).addScaledVector(roll(HEEL), 1 - pivot);
  return { ankle, turn: q, pole };
}

// How the fingers of a relaxed hand differ: they curl more towards the little one, and close up sideways.
const CASCADE = { index: 0.8, middle: 0.96, ring: 1.08, little: 1.2 }, CLOSE = { index: 9, middle: 2.5, ring: -4, little: -11 };
const HANG = Object.fromEntries(Object.entries(SIDES).map(([n, s]) => [n, {
  on: 'chest', at: [0.232 * s, -0.012, 0.772], dir: [0.04 * s, -0.16, -1], palm: [-s, -0.12, 0], curl: 40, elbow: [0.35 * s, 1, 0], hangs: true,
}]));
// Part of the way from one thing a hand does to another. arc: how far it swings out on the way.
const toward = (a, b, k, arc = [0, 0, 0]) => ({ a, b, k, arc });

/* pose = {
     root, pelvis, spine, chest: as in the output; b: breath, 0 to 1, which lifts the shoulders
     look: [x, y, z] the head turns to face; tilt: ear towards shoulder; or neck and head, as in the output
     legs: { L, R: { at: [x, y] under the ankle, z: height of the sole, out: toes turned out, pitch: heel up (+) or toes up (-),
             ankle: [x, y, z] instead of at, knee: which way it points, bones: [thigh, shin, foot] to skip all this } }
     arms: { L, R: { at: where the grip (or by: 'tip', the fingertips) goes, dir: way the fingers point, palm: way it faces,
             curl: fingers, each: [index, middle, ring, little] added to that, spread: 0 to 1, elbow: way it points,
             on: a bone, when these are given in the rest pose and ride on that bone } or toward(one, another, k) } } */
function solve(p, o = {}) {
  const old = o.age === 'old' ? 1 : 0, low = o.mood === 'low' ? 1 : 0;
  const out = {
    root: [...(p.root ?? [0, 0, 0])], pelvis: p.pelvis ?? [0, 0, 0],
    spine: add(p.spine ?? [0, 0, 0], [old * 4 + low * 3, 0, 0]), chest: add(p.chest ?? [0, 0, 0], [old * 9 + low * 5, 0, 0]),
  };
  const legs = p.legs ?? {}, feet = {};
  for (const [n, s] of Object.entries(SIDES)) {
    const f = { ...FOOT[n], ...legs[n] };
    if (f.bones) { ['thigh', 'shin', 'foot'].forEach((b, i) => { out[`${b}.${n}`] = [0, 1, 2].map((j) => f.bones[i][j] ?? 0); }); continue; }
    out[`toes.${n}`] = [-(f.toes ?? (f.ankle ? 0 : max(0, f.pitch ?? 0))), 0, 0]; // flat on the floor while the heel lifts
    feet[n] = footing(f, s);
  }
  if (feet.L && feet.R) plant(out, feet, !p.sitting);
  face(out, p);
  const body = skeleton(out, [...TRUNK, 'neck', 'head']);
  for (const n of ['L', 'R']) reachWith(out, n, handOf(p.arms?.[n], n, body, p.b ?? 0), body, p.b ?? 0);
  return out;
}

// Turn the head to what it looks at, most of it in the head and the rest in the neck.
function face(out, p) {
  if (!p.look) { out.neck = p.neck ?? [0, 0, 0]; out.head = p.head ?? [0, 0, 0]; return; }
  const body = skeleton(out, TRUNK), eye = V(0, -0.05, 1.53).sub(at0.chest).applyQuaternion(body.q.chest).add(body.at.chest);
  const d = V(...p.look).sub(eye).normalize().applyQuaternion(body.q.chest.clone().invert()), tilt = p.tilt ?? 0;
  const yaw = 66 * Math.tanh(Math.atan2(d.x, -d.y) / RAD / 66), nod = 40 * Math.tanh((Math.atan2(-d.z, hypot(d.x, d.y)) / RAD) * 0.8 / 40);
  out.neck = [nod * 0.42, tilt * 0.4, yaw * 0.4]; out.head = [nod * 0.58, tilt * 0.6, yaw * 0.6];
}

const LIFT = 5.5; // degrees a full breath raises the collarbones: about a centimetre at the shoulder
const fingersOf = (n, curl, i) => {
  const f = FINGERS[i], bent = curl * CASCADE[f];
  return { near: turn(HINGE[n], bent * 0.8), end: turn(HINGE[n], bent * 0.75) };
};

// Where the wrist goes and how the hand is turned, for an entry in arms.
function handOf(a, n, body, b) {
  if (a?.k != null) {
    if (a.k <= 0) return handOf(a.a, n, body, b); if (a.k >= 1) return handOf(a.b, n, body, b);
    const A = handOf(a.a, n, body, b), B = handOf(a.b, n, body, b), k = a.k;
    return {
      wrist: A.wrist.lerp(B.wrist, k).addScaledVector(V(...a.arc), 4 * k * (1 - k)), hand: A.hand.slerp(B.hand, k), elbow: A.elbow.normalize().lerp(B.elbow.normalize(), k),
      curl: mix(A.curl, B.curl, k), shrug: mix(A.shrug, B.shrug, k), spread: mix(A.spread, B.spread, k), each: mix3(A.each, B.each, k),
    };
  }
  const s = SIDES[n]; if (!a?.at) a = { ...HANG[n], ...a };
  const h = HAND[n], ride = (v) => (a.on ? V(...v).applyQuaternion(body.q[a.on]) : V(...v)), curl = a.curl ?? 26;
  const wrist = a.on ? body.point(a.on, a.at) : V(...a.at), hand = basis(ride(a.dir), ride(a.palm)).multiply(HAND0[n]);
  if (a.hangs) wrist.z += COLLAR * sin(LIFT * RAD * b);
  let point = h.grip;
  if (a.by === 'tip') {
    const { near, end } = fingersOf(n, curl, 1);
    point = h.tip.clone().sub(at0[`middle2.${n}`]).applyQuaternion(end).add(step0[`middle2.${n}`]).applyQuaternion(near).add(at0[`middle.${n}`]);
  }
  wrist.sub(point.clone().sub(h.wrist).applyQuaternion(hand));
  return { wrist, hand, elbow: ride(a.elbow ?? [0.45 * s, 0.6, -0.8]), curl, shrug: a.shrug ?? 0, spread: a.spread ?? 0.1, each: a.each ?? [0, 0, 0, 0] };
}

function reachWith(out, n, h, body, b) {
  const s = SIDES[n], chest = body.q.chest, inv = chest.clone().invert(), { hand, curl } = h;
  // The shoulder blade follows the arm up and forwards, and the breath lifts it.
  const palm = HAND[n].grip.clone().sub(HAND[n].wrist).applyQuaternion(hand).add(h.wrist);
  const rel = palm.sub(body.point('chest', at0[`arm.${n}`])).applyQuaternion(inv);
  const lift = smooth((rel.z + 0.15) / 0.6), fwd = smooth((-rel.y - 0.15) / 0.45), over = smooth((-rel.x * s - 0.05) / 0.35);
  const clav = toQuat([0, -s * (24 * lift + h.shrug + LIFT * b), -s * (9 * fwd + 9 * over)]), clavQ = chest.clone().multiply(clav);
  const from = step0[`arm.${n}`].clone().applyQuaternion(clav).add(step0[`clav.${n}`]).applyQuaternion(chest).add(body.at.chest);
  const arm = bend(LIMB[`arm.${n}`], from, h.wrist, h.elbow, 0.018);
  // Turning the hand over is mostly done by the forearm, not the wrist.
  const rest = arm.low.clone().invert().multiply(hand), ax = LIMB[`arm.${n}`].along;
  let tw = 2 * Math.atan2(rest.x * ax.x + rest.y * ax.y + rest.z * ax.z, rest.w); tw = Math.atan2(sin(tw), cos(tw));
  const low = arm.low.clone().multiply(turn(ax, (tw / RAD) * 0.7));
  out[`clav.${n}`] = toAngles(clav); out[`arm.${n}`] = toAngles(clavQ.invert().multiply(arm.top));
  out[`fore.${n}`] = toAngles(arm.top.clone().invert().multiply(low)); out[`hand.${n}`] = toAngles(low.clone().invert().multiply(hand));
  FINGERS.forEach((f, i) => {
    const { near, end } = fingersOf(n, max(0, curl + h.each[i]), i);
    out[`${f}.${n}`] = toAngles(near.multiply(turn(HAND[n].palm, -s * CLOSE[f] * (1 - h.spread)))); out[`${f}2.${n}`] = toAngles(end);
  });
  out[`thumb.${n}`] = toAngles(turn(HAND[n].dir, s * (10 * (1 - h.spread) + 44 * smooth(curl / 80))));
}

// --- holding things while standing or walking about -----------------------------
const steady = (t, s, k = 0.006) => [k * drift(t * 0.9, s), k * drift(t * 0.7, s + 1), k * drift(t * 0.8, s + 2)];
const HANDLE = (t, dz) => (dz ? {} : { R: { on: 'chest', at: [-0.25, -0.01, 0.768], dir: [0.02, -0.1, -1], palm: [1, 0, 0], curl: 88, elbow: [-0.3, 1, 0], hangs: true } });
// A hand closed round the middle of something r thick, wherever that is
const ROUND = (held, dir, palm, r, curl, elbow) => {
  const d = V(...dir).normalize(), p = V(...palm).addScaledVector(d, -d.dot(V(...palm))).normalize();
  return { at: V(...held).addScaledVector(p, -r - 0.012).addScaledVector(d, -0.018).toArray(), dir, palm, curl, elbow };
};
// Both hands alike, x metres either side. They drift as one, or what is between them would stretch.
const EITHER = (x, y, z, { dir, palm, r, curl, elbow = [0.7, 0.7, -0.6], k = 0.006 }) => (t) => {
  const s = steady(t, 5, k);
  return Object.fromEntries(Object.entries(SIDES).map(([n, q]) => [n, ROUND([x * q + s[0], y + s[1], z + s[2]], [dir[0] * q, dir[1], dir[2]], [palm[0] * q, palm[1], palm[2]], r, curl, [elbow[0] * q, elbow[1], elbow[2]])]));
};
const ONE = (held, dir, palm, r, curl, elbow = [-0.5, 0.4, -1]) => (t) => ({ R: ROUND(add(held, steady(t, 5)), dir, palm, r, curl, elbow) });
const LUGS = { dir: [-0.76, -0.65, 0.02], palm: [-0.12, 0.08, 1], r: 0.006, curl: 84 }; // fingers up round the handles at both ends
const UNDER = { dir: [-0.5, -0.86, 0.02], palm: [-0.3, 0, 0.95], r: 0.008, curl: 20 }; // palms up under both edges
// Hands are where they go standing up; sitting down, dz says how much lower they are, and what stands on the floor is let go of.
const LOADS = {
  torch: (t) => ({ R: {
    at: add([-0.17, -0.34, 1.06], [0.05 * drift(t * 0.5, 3), 0, 0.03 * drift(t * 0.6, 4)]), dir: [0.55, -0.55, 0.1], palm: [0.55, 0.45, -0.5], curl: 78, elbow: [-0.5, 0.5, -0.9] } }),
  candle: (t) => ({
    R: { at: add([-0.12, -0.33, 1.1], steady(t, 5)), dir: [0.75, -0.65, 0], palm: [0.55, 0.7, 0.1], curl: 72, elbow: [-0.5, 0.4, -1] },
    L: { at: add([0.05, -0.38, 1.24], steady(t, 8)), dir: [-0.75, -0.3, 0.5], palm: [-0.3, 0.9, 0], curl: 32, spread: 0, elbow: [0.6, 0, -0.9] },
  }),
  mug: (t) => ({ R: { at: add([-0.13, -0.29, 1.09], steady(t, 5)), dir: [0.75, -0.6, 0.05], palm: [0.6, 0.75, 0], curl: 66, elbow: [-0.5, 0.4, -1] } }),
  parcel: (t) => ({
    R: { at: add([-0.165, -0.29, 1.0], steady(t, 5)), dir: [0.12, -0.95, 0.1], palm: [0.75, 0.05, 0.65], curl: 22, elbow: [-0.5, 0.8, -0.5] },
    L: { at: add([0.165, -0.3, 0.985], steady(t, 5)), dir: [-0.12, -0.95, 0.05], palm: [-0.65, 0.05, 0.75], curl: 22, elbow: [0.5, 0.8, -0.5] },
  }),
  glass: (t) => ({ R: { at: add([-0.12, -0.28, 1.12], steady(t, 5)), dir: [0.72, -0.62, 0.05], palm: [0.62, 0.72, 0], curl: 66, elbow: [-0.5, 0.4, -1] } }),
  keys: (t) => ({ R: { at: add([-0.15, -0.3, 1.02], steady(t, 5)), dir: [0.5, -0.8, -0.1], palm: [0.4, 0, -0.9], curl: 74, elbow: [-0.4, 0.5, -1] } }),
  letter: (t) => ({
    R: { at: add([-0.08, -0.3, 1.13], steady(t, 5)), dir: [0.35, -0.55, 0.75], palm: [0.45, 0.75, 0.4], curl: 42, elbow: [-0.4, 0.4, -1] },
    L: { at: add([0.08, -0.305, 1.125], steady(t, 5)), dir: [-0.35, -0.55, 0.75], palm: [-0.45, 0.75, 0.4], curl: 42, elbow: [0.4, 0.4, -1] },
  }),
  suitcase: HANDLE, case: HANDLE, can: HANDLE,
  fishpan: EITHER(0.25, -0.3, 1.0, LUGS), 'fishpan-open': EITHER(0.25, -0.31, 1.02, LUGS), pot: EITHER(0.178, -0.33, 1.05, LUGS), tray: EITHER(0.238, -0.33, 1.02, LUGS), bag: EITHER(0.212, -0.39, 1.1, { ...LUGS, palm: [-0.4, 0.05, 0.9], r: 0.008 }),
  oventray: EITHER(0.175, -0.33, 1.02, UNDER), foil: EITHER(0.085, -0.31, 1.04, UNDER), laptop: EITHER(0.13, -0.31, 1.0, UNDER), 'case-open': EITHER(0.2, -0.33, 0.98, { ...UNDER, dir: [-0.5, -0.8, -0.3], palm: [-0.3, -0.35, 0.88] }),
  board: EITHER(0.165, -0.3, 1.03, { ...UNDER, dir: [-0.5, -0.8, -0.32], palm: [-0.36, -0.34, 0.86] }), box: EITHER(0.19, -0.31, 1.05, { dir: [-0.12, -0.75, -0.65], palm: [-1, 0, 0.1], r: 0, curl: 14 }),
  metronome: EITHER(0.05, -0.31, 1.06, { dir: [-0.12, -0.9, 0.3], palm: [-1, -0.1, 0.1], r: 0, curl: 26 }), sheets: EITHER(0.09, -0.31, 1.13, { dir: [-0.35, -0.55, 0.75], palm: [-0.45, 0.75, 0.4], r: 0, curl: 42 }),
  pan: ONE([-0.19, -0.27, 1.03], [0.42, -0.9, 0.05], [0.1, 0.15, 0.98], 0.011, 84), boat: ONE([-0.17, -0.31, 1.08], [0.75, -0.6, 0.05], [0.6, 0.75, 0], 0.005, 82), tangerine: ONE([-0.12, -0.32, 1.09], [0.62, -0.75, 0.15], [0.25, 0.3, 0.9], 0.028, 46),
  knife: ONE([-0.17, -0.31, 1.03], [0.5, -0.8, -0.2], [0.6, 0.25, -0.7], 0.011, 84), shears: ONE([-0.17, -0.31, 1.05], [0.5, -0.8, -0.2], [0.6, 0.25, -0.7], 0.008, 78), card: ONE([-0.1, -0.31, 1.12], [0.35, -0.55, 0.75], [0.45, 0.75, 0.4], 0, 46),
  key: ONE([-0.14, -0.33, 1.12], [0.5, -0.8, 0.05], [0.4, 0, -0.9], 0.002, 80), cable: ONE([-0.17, -0.3, 1.14], [0.5, -0.8, 0.05], [0.4, 0, -0.9], 0.013, 82), cloth: ONE([-0.13, -0.33, 1.1], [0.8, -0.58, 0], [0.05, 0, -1], 0, 22),
  bowl: (t) => ({ L: ROUND(add([0.11, -0.31, 1.06], steady(t, 5)), [-0.6, -0.78, 0.05], [-0.1, 0.05, 1], 0.004, 34, [0.5, 0.4, -1]) }),
  // The lower hand sweeps; the upper one is what it swings about. Sitting, it stands beside the chair.
  broom: (t, dz) => {
    const s = steady(t, 5); if (dz) return { R: ROUND(add([-0.33, -0.33, 0.84 - dz], s), [0.2, -0.95, 0.1], [0.95, 0.2, 0], 0.013, 84, [-0.8, 0.3, -0.6]) };
    return { R: ROUND(add([-0.05, -0.215, 1.22], s), [0.3, -0.9, 0.3], [0.95, 0.3, 0], 0.013, 84, [-0.8, 0.3, -0.5]), L: ROUND(add([0.045, -0.315, 0.9], s), [-0.4, -0.85, 0.15], [-0.9, 0.4, -0.05], 0.013, 84, [0.6, 0.6, -0.8]) };
  },
  bike: (t, dz) => (dz ? {} : { L: ROUND([-0.16, -0.31, 1.018], [-0.72, -0.68, -0.1], [-0.1, 0.05, -1], 0.016, 80, [0.6, 0.3, -0.8]), R: ROUND([-0.41, 0.17, 0.94], [-0.62, -0.42, -0.66], [-0.55, -0.1, -0.8], 0, 34, [-0.4, 1, 0]) }),
  wheelchair: (t, dz) => (dz ? {} : EITHER(0.22, -0.38, 0.92, { dir: [-0.62, -0.78, -0.1], palm: [0, 0.1, -1], r: 0.016, curl: 82, elbow: [0.6, 0.8, -0.4], k: 0 })(t)),
};
function load(p, o, t, dz = 0) {
  if (!LOADS[o.carry]) return p;
  if (o.carry === 'suitcase' || o.carry === 'case') p.chest = add(p.chest ?? [0, 0, 0], [0, 4, 0]); // lean away from the weight
  // A letter is for reading, over and over, with a look up between times.
  if (o.carry === 'letter') p.look = mix3([0.05 * drift(t * 0.8, 9), -0.33, 1.14 + dz], [0.4, -3, 1.2 + dz], choice(t, 9, 10, 0.3, 0.9));
  const arms = LOADS[o.carry](t, dz);
  if (dz) for (const a of Object.values(arms)) if (!a.on) a.at = add(a.at, [0, 0, dz]);
  return { ...p, arms: { ...p.arms, ...arms } };
}

// --- walking ---------------------------------------------------------------------
// speed: metres a second this walk belongs to; stride: metres for two steps at that speed.
// trail: how much further the feet go behind the body than in front of it.
// arm: where the upper arm hangs, how far it swings, how bent the elbow is and how much more it bends going forwards.
export const GAITS = {
  usual: { speed: 1.25, stride: 1.25, stance: 0.61, width: 0.07, lift: 0.045, strike: 21, push: 54, hips: -0.012, bob: 0.02,
    lean: 3, sway: 0.02, yaw: 6, out: 7, surge: 0.006, arm: [1, 20, 15, 15], curl: 44, eyes: 1.38 },
  // Short flat steps on a wide base, bent at the top of the back and not at the hips.
  old: { speed: 0.8, stride: 0.96, stance: 0.68, width: 0.095, lift: 0.022, trail: 0.02, strike: 7, push: 28, hips: -0.026, bob: 0.009,
    lean: 2, stoop: 5, sway: 0.034, yaw: 2.5, out: 15, surge: 0.012, arm: [5, 8, 30, 4], curl: 48, eyes: 0.85 },
  hurried: { speed: 1.7, stride: 1.42, stance: 0.55, width: 0.062, lift: 0.06, strike: 22, push: 60, hips: -0.022, bob: 0.024,
    lean: 6, sway: 0.012, yaw: 8, out: 5, surge: 0.004, arm: [-4, 27, 74, 16], curl: 66, eyes: 1.4 },
  // Toes first; the body all but stops over each step before it trusts the next.
  sneaking: { speed: 0.5, stride: 0.74, stance: 0.7, width: 0.075, lift: 0.06, trail: 0.03, strike: -12, push: 34, hips: -0.05, bob: 0.007,
    lean: 6, stoop: 3, sway: 0.024, yaw: 3, out: 8, surge: 0.046, arm: [16, 4, 52, 4], curl: 26, eyes: 1.3 },
  low: { speed: 1, stride: 1.12, stance: 0.63, width: 0.075, lift: 0.036, strike: 13, push: 46, hips: -0.01, bob: 0.017,
    lean: 2, sway: 0.024, yaw: 4, out: 9, surge: 0.01, arm: [2, 10, 12, 6], curl: 42, eyes: 0.7 },
};
export const gaitOf = (o = {}) => GAITS[o.age === 'old' ? 'old' : o.mood] ?? GAITS.usual;

/* The way a body really goes along the straight legs of nav.route(): it takes EASE seconds either side of
   each corner, and of the start and end, to change its speed and heading. before and after are the ways it
   faces at the ends. Gives (seconds since setting off) => [x, y, facing, height], y inwards as in a room. */
export const EASE = 0.28;
const gather = (t, h) => { const x = clamp((t + h) / (2 * h)); return x * x * x * (x * (x * 6 - 15) + 10); };
const gathered = (t, h) => { const x = clamp((t + h) / (2 * h)); return 2 * h * x ** 4 * (x * (x - 3) + 2.5) + max(0, t - h); }; // how far that takes you
export function journey(legs, { before, after } = {}) {
  const stops = [], n = legs.length, speed = legs.map((l) => l.to.map((v, i) => (v - l.from[i]) / (l.t1 - l.t0)));
  const heading = legs.map((l, i) => (hypot(l.to[0] - l.from[0], l.to[2] - l.from[2]) < 1e-6 ? null : Math.atan2(speed[i][0], speed[i][2])));
  let facing = before ?? heading[0] ?? 0, was = [0, 0, 0]; const first = facing;
  // Nobody turns round twice to move over by a step: they go sideways, or back.
  const far = legs.reduce((d, l) => d + hypot(l.to[0] - l.from[0], l.to[2] - l.from[2]), 0), turned = smooth((far - 0.6) / 0.6);
  for (let i = 0; i <= n; i++) {
    const v = speed[i] ?? [0, 0, 0], to = i < n ? heading[i] ?? facing : after ?? facing, turn = Math.atan2(sin(to - facing), cos(to - facing)) * (i < n ? turned : 1);
    // The further round, the longer it takes; but not before the first step or after the last.
    const at = i < n ? legs[i].t0 : legs[n - 1].t1, slow = legs[i]?.still || legs[i - 1]?.still, h = EASE * (1 + (slow ? 2.1 : 0.8) * abs(turn) / PI), about = i === 0 ? at - EASE + h : i === n ? at + EASE - h : at;
    stops.push({ at, more: v.map((x, j) => x - was[j]), turn, about, h }); facing += turn; was = v;
  }
  return (t) => {
    const p = [...legs[0].from]; let f = first;
    for (const s of stops) { const d = gathered(t - s.at, EASE); for (let j = 0; j < 3; j++) p[j] += s.more[j] * d; f += s.turn * gather(t - s.about, s.h); }
    return [p[0], -p[2], f, p[1]];
  };
}

// Where a planted foot of a pose stands: under its flattened ankle, and how far its heel is up.
function standing(angles, n) {
  const s = skeleton(angles, LEGS), q = s.q[`foot.${n}`], toe = V(0, -1, 0).applyQuaternion(q), out = Math.atan2(toe.x, -toe.y) / RAD, flat = turn(Z, out);
  const pitch = Math.asin(clamp(-toe.z, -1, 1)) / RAD, at = s.at[`foot.${n}`].clone();
  at.sub(BALL.clone().applyQuaternion(flat)).add(BALL.clone().applyQuaternion(q));
  return { at: [at.x, at.y], out, pitch: max(0, pitch) };
}

// Where the feet land along a walk: half a stride (S) apart from m1 on, `first` being the foot that goes first.
// On a journey they are spaced to fit it exactly.
function paces(o, g, speed, slope, flat, where) {
  const s = o.seed ?? 0, trip = o.left != null, ease = trip ? o.ease ?? EASE * speed : 0, end = trip ? o.gone + o.left : 0;
  let S = slope ? speed * flat * 1.12 : g.stride * (speed / g.speed) ** 0.6 * (trip ? 1 : 1 + 0.05 * (hash(s, 21) - 0.5)), m1 = -0.3 * S, last = Infinity;
  // Someone who has to turn or go sideways as they set off leads with the foot on that side, in shorter steps.
  const [a0, a1] = trip ? [where(-ease), where(min(end, 0.6 * S))] : [[0, 0, 0], [0, 0, 0]], veer = a1[2] - a0[2];
  const first = veer + 3 * ((a1[0] - a0[0]) * cos(a0[2]) + (a1[1] - a0[1]) * sin(a0[2])) < -0.2 ? 'R' : 'L';
  if (trip) {
    S *= 1 - 0.3 * min(1, abs(veer) / PI) * min(1, 2 / end);
    const lead = 0.13 * speed - ease, room = end + (g.trail ?? 0.08) - 0.015 - lead, fit = (j) => room / ((j + 1) / 2 - g.stance / 2);
    last = 1; while (fit(last) > 1.04 * S) last++;
    S = fit(last); m1 = lead + (1 - g.stance) * S;
  }
  return { S, m1, last, first };
}
// How many feet have come down since setting off, for whoever wants to hear them. Takes what walk() takes.
export function landed(o) {
  const g = gaitOf(o), speed = o.speed ?? g.speed, { S, m1 } = paces(o, g, speed, 0, 1, o.where);
  return floor((o.gone - m1) / (S / 2));
}

/* Feet are planted in the world and the body passes over them, so they cannot slide.
   With only a time, or a time and a speed, it is a steady walk on the spot marker of person.pose().
   For a whole journey give metres instead, as the clock counts them at the gait's speed:
     gone, left   since setting off and to go; the first and last steps start `ease` early and end `ease` late,
                  which leaves room for a body that gathers and loses speed
     where(m)     [x, y, facing, height] of the body m metres along, as given to person.pose(); journey() makes one.
                  A straight line if left out
     from, to     (m) => angles of what it does before and after, whose feet it leaves and arrives in
   rise is the slope, for a steady walk on stairs; with where(m) the height says it. */
function walk(t, options) {
  // A bare number used to set the stride; people who pass one still get a walk.
  const o = typeof options === 'object' && options ? options : {}, g = gaitOf(o), s = o.seed ?? 0;
  const speed = o.speed ?? g.speed, slope = o.rise ?? 0, flat = 1 / hypot(1, slope), trip = o.left != null;
  const ease = trip ? o.ease ?? EASE * speed : 0, end = trip ? o.gone + o.left : 0;
  const gone = trip ? clamp(o.gone, -ease, end + ease) : o.gone ?? speed * flat * t;
  const where = o.where ?? ((m) => [0, gone - m, 0, slope * (m - gone)]);

  const { S, m1, last, first } = paces(o, g, speed, slope, flat, where);
  const here = where(gone), ahead = (g.stance * S) / 2 - (g.trail ?? 0.08) + (slope > 0 ? 0.17 : slope < 0 ? 0.03 : 0);
  const p = (gone - m1) / S + (first === 'L' ? 0 : 0.5), legs = {}, ends = trip ? [[where(-ease), o.from?.(-ease)], [where(end + ease), o.to?.(end + ease)]] : [];

  // Footfall k of one foot, in the world: x, y, height, which way it points and how far the heel is up.
  const fall = (n, k) => {
    const side = SIDES[n], land = m1 + (k + (n === first ? 0 : 0.5)) * S, j = 2 * k + (n === first ? 1 : 2);
    const spot = trip && j < 1 ? ends[0] : trip && j >= last ? ends[1] : null;
    const { at, out, pitch } = spot ? (spot[1] ? standing(spot[1], n) : { at: FOOT[n].at, out: FOOT[n].out * side, pitch: 0 }) : { at: [side * (g.width + 0.016 * (hash(k, s + side * 7 + 34) - 0.5)), 0], out: side * (g.out + 5 * (hash(k, s + side * 7 + 35) - 0.5)), pitch: 0 };
    const [x, y, f, z = 0] = spot ? spot[0] : where(land + ahead + 0.012 * S * (hash(k, s + side * 7 + 36) - 0.5));
    return { x: x + at[0] * cos(f) - at[1] * sin(f), y: y + at[0] * sin(f) + at[1] * cos(f), z, f: f + out * RAD, pitch, first: j < 1, final: j > last };
  };
  for (const [n, side] of Object.entries(SIDES)) {
    const q = (gone - m1) / S - (n === first ? 0 : 0.5), k = floor(q), u = q - k, down = u / g.stance, w = (u - g.stance) / (1 - g.stance);
    const A = fall(n, k), B = fall(n, k + 1), long = (a, b) => hypot(b.x - a.x, b.y - a.y);
    // Small steps roll the foot less, and one that goes nowhere stays down.
    const far = long(A, B), size = smooth(far / (0.6 * S)), climb = clamp(abs(B.z - A.z) / 0.15), roll = mix(1, 0.35, climb), push = g.push * size * roll;
    let x = A.x, y = A.y, z = A.z, f = A.f, pitch, pivot, toes;
    if (w < 0) {
      // On the floor: heel, flat, then up on to the ball.
      const strike = down < 0.17 && !A.final ? g.strike * smooth(long(fall(n, k - 1), A) / (0.6 * S)) * roll * (1 - smooth(down / 0.17)) : 0;
      const off = clamp((down - 0.42) / 0.58) ** 1.8 * (A.first ? smooth((gone + ease) / (0.13 * speed)) : 1);
      pitch = A.pitch + (push - A.pitch * off) * off - strike; pivot = pitch > 0 || g.strike < 0 ? 1 : 0;
    } else {
      // In the air: it leaves from rest and is at rest again a moment before it lands.
      const e = smooth((w - 0.08) / 0.84), strike = B.final ? 0 : g.strike * size * roll, kick = w < 0.12 ? 6 * size * roll * sin((PI * w) / 0.24) * (1 - w / 0.12) : 0;
      const rise = B.z > A.z ? smooth(w * 1.7) : smooth(w * 1.7 - 0.7), spin = B.f - A.f;
      x = mix(A.x, B.x, e); y = mix(A.y, B.y, e); f = A.f + spin * e;
      z = mix(A.z, B.z, climb ? rise : e) + (g.lift * smooth(far / (0.25 * S)) + climb * 0.07) * sin(PI * w * (1.28 - 0.28 * w)) ** 1.3 * (1.25 - 0.6 * w);
      pitch = w < 0.12 ? push + kick : mix(push, B.pitch - strike, smooth((w - 0.12) / 0.68)); pivot = g.strike < 0 ? 1 : smooth((pitch + 5) / 10);
      toes = kick + mix(push, max(0, B.pitch - strike), smooth(w / 0.9));
      const wide = 0.012 * sin(PI * w) * size * side; x += wide * cos(f); y += wide * sin(f);
    }
    // From the world to the body
    const dx = x - here[0], dy = y - here[1], c = cos(here[2]), i = sin(here[2]), out = (f - here[2]) / RAD;
    // A leg only turns so far in its hip, so on a sharp turn the foot swivels with the body.
    legs[n] = { at: [dx * c + dy * i, dy * c - dx * i], z: z - (here[3] ?? 0), pitch, pivot, toes, out: side * Math.sign(out) * (abs(out) - softly(abs(out) - 60, 15)) };
  }

  const out = solve(load(stepping(t, p, o, g, slope || (trip && o.where ? grade(where, gone) : 0), legs), o, t), { ...o, age: undefined, mood: undefined });
  if (!trip) return out;
  // The rest of the body comes out of one pose and settles into the next over about a step.
  const feet = { L: footing({ ...FOOT.L, ...legs.L }, 1), R: footing({ ...FOOT.R, ...legs.R }, -1) }, over = 0.6 * speed;
  const a = o.from ? mixed(o.from(gone), out, smooth((gone + ease) / over), feet) : out;
  const b = o.to ? mixed(a, o.to(gone), 1 - smooth((end + ease - gone) / over), feet) : a;
  return { ...b, 'toes.L': out['toes.L'], 'toes.R': out['toes.R'] };
}
const grade = (where, m) => { const a = where(m - 0.15), b = where(m + 0.15), d = hypot(b[0] - a[0], b[1] - a[1]); return d > 0.05 ? clamp(((b[3] ?? 0) - (a[3] ?? 0)) / d, -0.5, 0.5) : 0; };

// What the body does over the feet. p counts strides: whole when the left foot lands, and a half when the right does.
function stepping(t, p, o, g, slope, legs) {
  const s = o.seed ?? 0, c = cos(TAU * p), late = cos(TAU * (p - 0.05)), over = cos(TAU * (p - 0.3)), dip = cos(2 * TAU * (p - 0.03));
  const stoop = g.stoop ?? 0, twist = g.yaw / 6, up = max(0, slope), down = max(0, -slope), arms = {};
  for (const [n, side] of Object.entries(SIDES)) {
    // The left arm opposes the left leg and swings a little less. Elbows bend a moment after the arm comes forwards.
    const [hang, swing, bent, more] = g.arm, near = n === 'L' ? 0.88 : 1, a = -side * late * near, lag = -side * cos(TAU * (p - 0.12)) * near;
    const top = (hang + swing * a * (1 + 0.14 * drift(t * 0.5, s + side * 3 + 38))) * RAD, elbow = (bent + more * (0.5 + 0.5 * lag)) * RAD, low = top + elbow, mid = top + elbow / 2;
    arms[n] = {
      on: 'chest', hangs: true, curl: g.curl, palm: [-side, 0.1 * a, -0.25 * sin(low)], elbow: [side * 0.3, cos(mid), -sin(mid)],
      at: [side * (0.232 - 0.035 * a - 0.05 * sin(elbow)), 0.005 - 0.255 * sin(top) - 0.315 * sin(low), 1.315 - 0.25 * cos(top) - 0.305 * cos(low)],
      dir: [side * (0.03 - 0.12 * sin(low)), -sin(low + 0.12), -cos(low + 0.12)],
    };
  }
  const glance = 0.45 * drift(t * 0.33, s + 31), wary = 2.6 * (shift(t, 2.4, s + 9, 0.5) - 0.5);
  return {
    b: breath(t, s, 0.32), legs, arms, tilt: 1.2 * over,
    root: [g.sway * over, 0.01 + g.surge * sin(2 * TAU * (p - 0.06)), g.hips - 0.022 - g.bob * dip - 0.026 * up - down * (0.07 + 0.035 * dip)],
    pelvis: [1 + g.lean * 0.3, -3.2 * over, -g.yaw * c],
    spine: [g.lean * 0.4 + stoop * 0.3 + 9 * up, -1.6 * over, 4 * twist * c],
    chest: [g.lean * 0.3 + stoop * 0.7 + dip, 1.2 * over, 5.5 * twist * late],
    look: o.mood === 'sneaking' ? [wary, -2, g.eyes] : [glance, -3, g.eyes + 0.1 * drift(t * 0.4, s + 33) - 0.9 * down],
  };
}

// --- standing, the base for most work on two feet ------------------------------------
// Weight sits on one leg, then after a while on the other; the hips move over the standing foot.
function upright(t, s, { every = 12, amount = 1, lean = 0 } = {}) {
  const w = (shift(t, every, s, 1.5) * 2 - 1) * amount, side = 0.8 * Math.tanh(2 * w) + 0.05 * drift(t * 0.3, s + 1), b = breath(t, s);
  return {
    b, side, root: [0.036 * side, -0.012 + 0.006 * drift(t * 0.35, s + 2), 0], pelvis: [lean * 0.3, 3.4 * side, 3 * side],
    spine: [1 + b * 0.8 + lean * 0.4, -2.2 * side, -1.6 * side + drift(t * 0.21, s + 3)], chest: [lean * 0.3 - b * 3, -1.4 * side, -1.4 * side],
  };
}
// Eyes that wander about a room, resting on one thing and then another
const room = (t, s, every = 6) => [3 * (shift(t, every, s + 11, 0.6) - 0.5) + 0.1 * drift(t * 0.7, s + 12), -3, 1.3 + 0.5 * (shift(t, every, s + 13, 0.6) - 0.5)];
const idle = (t, n, s) => ({ ...HANG[n], curl: 40 + 6 * drift(t * 0.7, s), each: [4 * drift(t * 0.9, s + 0.1), 0, 0, 5 * drift(t * 0.8, s + 0.2)] });

// Hands to the back of the neck, a hip and the other arm: what people do with nothing to do.
// Going up it passes in front of the shoulder, or the hand would have to turn over all at once.
const BESIDE = { on: 'chest', at: [0.24, -0.19, 1.34], dir: [-0.3, -0.05, 0.95], palm: [-0.8, 0.45, 0], curl: 34, elbow: [0.8, 0.1, -0.7] };
const toNeck = (own, t, k) => toward(toward(own, BESIDE, smooth(k / 0.62)), { ...NECK, at: add(NECK.at, [0.012 * sin(t * 3.1), 0, 0.02 * sin(t * 3.1)]) }, smooth((k - 0.38) / 0.62));
const NECK = { on: 'chest', at: [0.062, 0.052, 1.455], dir: [-0.62, 0.62, -0.05], palm: [-0.7, -0.6, 0], curl: 40, spread: 0, elbow: [0.7, -0.8, 0.1] };
const HIP = { at: [-0.152, -0.055, 0.985], dir: [0.55, -0.75, -0.45], palm: [0.72, 0.5, 0.05], curl: 30, elbow: [-1, 0.45, 0.1] };
const FOLD = {
  R: { on: 'chest', at: [0.115, -0.172, 1.115], dir: [0.95, -0.02, 0.28], palm: [-0.05, 0.95, 0], curl: 36, elbow: [-0.6, 0.1, -1] },
  L: { on: 'chest', at: [-0.105, -0.142, 1.06], dir: [-0.97, 0.1, 0.15], palm: [0.05, 0.95, -0.1], curl: 32, elbow: [0.6, 0.1, -1] },
};

function stand(t, o = {}) {
  const s = o.seed ?? 0, p = upright(t, s), u = beats(t, 13, 8.5, s + 40, ['fold', 'neck', 'hip', 'floor']);
  const fold = held(u.fold), neck = span(u.neck, 0, 0.24, 0.62, 0.86), hip = held(u.hip), floorwards = held(u.floor);
  const R = toward(toward(idle(t, 'R', s + 6), HIP, hip, [-0.05, 0, 0]), FOLD.R, fold, [-0.03, -0.12, 0]);
  const L = toward(toNeck(idle(t, 'L', s + 5), t, neck), FOLD.L, fold, [0.03, -0.14, 0]);
  return solve(load({
    ...p, arms: { L, R }, tilt: 2 * drift(t * 0.2, s + 4) - 7 * neck,
    chest: add(p.chest, [3 * floorwards + 2 * neck, 0, 0]), look: mix3(room(t, s), [0.15 * drift(t * 0.4, s + 7), -0.75, 0], max(floorwards, neck * 0.7)),
  }, o, t), o);
}

// --- sitting ------------------------------------------------------------------------
const SEATED = { L: { at: [0.1, -0.37], out: 6 }, R: { at: [-0.115, -0.33], out: 9 } };
function chair(t, s, seat, { lean = -10, every = 17 } = {}) {
  const w = shift(t, every, s, 1.3) * 2 - 1, b = breath(t, s);
  return {
    b, w, sitting: true, legs: SEATED, root: [0.014 * w, 0, seat - 0.815], pelvis: [lean, 1.6 * w, 0],
    spine: [-lean * 0.55 + b * 0.8, -2 * w, 1.5 * drift(t * 0.2, s + 3)], chest: [-lean * 0.35 - b * 3, -w, 0],
  };
}
const toes = (t, s) => softly(drift(t * 0.31, s + 14) - 0.25, 0.08) * 9 * (0.5 + 0.5 * sin(t * 7.4)); // a foot that taps for a while, then stops
// A foot going from one place on the floor to another, off the ground on the way
const placed = (a, b, k) => ({ at: a.map((v, i) => mix(v, b[i], k)), z: 0.14 * k * (1 - k) });

function sit(t, o = {}) {
  const s = o.seed ?? 0, seat = o.seat ?? 0.4, p = chair(t, s, seat), dz = seat - 0.4, thumb = drift(t * 1.9, s + 16);
  const u = beats(t, 10, 7.5, s + 41, ['rub', 'back', 'neck', 'forward'].map((n) => (LOADS[o.carry] ? '' : n))), rub = held(u.rub), back = span(u.back, 0, 0.25, 0.75, 1), neck = span(u.neck, 0, 0.27, 0.62, 0.9), forward = held(u.forward);
  const fold = shift(t, 19, s + 15, 1.4), crossed = choice(t, 24, s + 18, 0.5, 1.5), stroke = 0.055 * sin(u.rub * 19) * rub;
  const lap = { at: [0.045 + 0.05 * fold, -0.235, 0.565 + dz], dir: [-0.72, -0.6, -0.12], palm: [-0.12, 0.1, -1], curl: 36 + 3 * thumb, elbow: [0.8, 0.4, -0.6] };
  const over = {
    at: [-0.03 - 0.1 * fold, -0.265 - 0.03 * fold, 0.597 - 0.045 * fold + dz], dir: mix3([0.75, -0.55, -0.12], [0.2, -0.95, -0.2], fold), palm: [0.1, 0, -1],
    curl: 38 - 5 * thumb, elbow: [-0.8, 0.4, -0.6] };
  // Palms along the thighs, down towards the knees and back
  const thigh = (n, q) => ({ at: [0.115 * q, -0.25 + stroke, 0.56 + dz], dir: [-0.12 * q, -0.98, -0.1], palm: [0.02, 0.05, -1], curl: 24, elbow: [0.7 * q, 0.5, -0.5] });
  // Forearms on the knees, hands together, looking at the floor
  const knees = (n, q) => ({ at: [0.028 * q, -0.45, 0.545 + dz], dir: [-0.5 * q, -0.75, -0.45], palm: [-0.8 * q, 0.35, -0.2], curl: 48 + 4 * thumb, elbow: [0.9 * q, 0.35, -0.3] });
  const hands = (n, own) => toward(toward(own, thigh(n, SIDES[n]), max(rub, back)), knees(n, SIDES[n]), forward, [0, 0, 0.03]);
  return solve(load({
    ...p, pelvis: add(p.pelvis, [18 * forward - 6 * back, 0, 0]), spine: add(p.spine, [15 * forward - 4 * back, 0, 0]), chest: add(p.chest, [9 * forward - 5 * back, 0, 0]),
    look: mix3(room(t, s, 7), [0.1, -1.1, 0.2 + 1.5 * back], max(forward, back * 0.6)), tilt: 3 * drift(t * 0.15, s + 4) - 8 * neck,
    legs: {
      L: { ...placed([0.1, -0.37], [0.03, -0.41], crossed), out: 6 },
      R: { ...placed([-0.125, -0.34], [0.055, -0.5], crossed), out: 9 - 9 * crossed, pitch: -toes(t, s) * (1 - crossed) },
    },
    arms: { L: toNeck(hands('L', lap), t, neck), R: hands('R', over) },
  }, o, t, seat - 0.735), o); // what is carried comes down to just above the lap
}

function read(t, o = {}) {
  // A page turns every fifteen seconds or so; now and then she looks up and thinks about it.
  const s = o.seed ?? 0, seat = o.seat ?? 0.4, p = chair(t, s, seat, { lean: -13 }), u = moment(t, 15, 1.9, s + 50);
  const lift = span(u, 0, 0.3, 0.7, 1), sweep = span(u, 0.25, 0.65, 0.75, 1), up = span(moment(t, 27, 5, s + 51), 0, 0.12, 0.88, 1), sink = choice(t, 31, s + 52, 0.5, 2);
  // The eyes do most of the reading. The head follows by a degree or two, and no two lines are as long.
  const x = t / 2.7 + 0.35 * drift(t * 0.19, s + 53), i = floor(x), f = x - i, long = 0.55 + 0.45 * hash(i, s + 54);
  const line = (long * min(f, 0.88)) / 0.88 * (1 - smooth((f - 0.88) / 0.12)), down = frac(t / 41);
  const z = 0.825 + seat - 0.4 + 0.004 * drift(t * 0.5, s + 7) - 0.05 * up - 0.035 * sink;
  const words = [0.02 * (0.5 - line), -0.3, 0.915 - 0.03 * (down < 0.96 ? down / 0.96 : 1 - smooth((down - 0.96) / 0.04)) - 0.02 * sink];
  const right = toward(
    { at: [-0.105, -0.3, z], dir: [0.42, -0.72, 0.42], palm: [0.45, 0.3, 0.8], curl: 30, elbow: [-0.7, 0.3, -1] },
    { at: [-0.105 + 0.16 * sweep, -0.32, z + 0.075], dir: [0.65, -0.7, 0], palm: [0.5, 0.45, -0.6], curl: 34, elbow: [-0.7, 0.3, -1] }, lift);
  return solve({
    ...p, pelvis: add(p.pelvis, [-5 * sink, 0, 0]), spine: add(p.spine, [4 * sink, 2.5 * sink, 0]), look: mix3(words, [0.7, -3, 1.15], up), tilt: 2.5 + 2 * drift(t * 0.13, s + 4) - 3 * sink,
    legs: { L: { at: [0.1, -0.36], out: 6 }, R: { ...placed([-0.1, -0.4], [0.02, -0.47], choice(t, 33, s + 55, 0.5, 1.5)), out: 8, pitch: -toes(t, s) } },
    arms: { L: { at: [0.105, -0.3, z], dir: [-0.42, -0.72, 0.42], palm: [-0.45, 0.3, 0.8], curl: 30, elbow: [0.7, 0.3, -1] }, R: right },
  }, o);
}

function eat(t, o = {}) {
  const s = o.seed ?? 0, seat = o.seat ?? 0.45, top = o.top ?? 0.74, p = chair(t, s, seat, { lean: 3 }), u = moment(t, 7.5, 4.6, s + 60, 0.88);
  const up = span(u, 0.22, 0.46, 0.62, 0.86), dig = span(u, 0, 0.12, 0.2, 0.3), away = span(moment(t, 13, 4, s + 65), 0, 0.12, 0.85, 1) * (1 - up * 0.8);
  const chew = softly(drift(t * 0.3, s + 61) + 0.45, 0.1) * 1.1 * sin(t * 8.4) * (1 - up), rest = shift(t, 21, s + 62, 1);
  const plate = [-0.02, -0.42, top], fork = {
    at: [-0.13 + 0.03 * dig, -0.37 + 0.012 * drift(t * 1.3, s + 66), top + 0.075 - 0.02 * dig], dir: [0.5, -0.7, -0.3], palm: [0.55, 0.1, -0.8], curl: 70, elbow: [-0.6, 0.3, -0.9] };
  const mouth = { at: [-0.105, -0.26, seat + 0.62], dir: [0.86, 0.02, 0.32], palm: [0.1, 0.95, -0.2], curl: 70, elbow: [-0.6, 0.3, -0.9] };
  return solve({
    ...p, spine: add(p.spine, [6 + 7 * up, 0, 0]), chest: add(p.chest, [5 + 3 * up, 0, 0]), tilt: 1.5 * drift(t * 0.2, s + 4),
    look: add(mix3(plate, [1.6 * (shift(t, 9, s + 64, 0.5) - 0.3), -2, 1.05], away), [0, 0, 0.012 * chew]),
    legs: { L: { at: [0.09, -0.32], out: 6 }, R: { at: [-0.1, -0.22], out: 8, pitch: 18 } },
    arms: {
      L: { at: mix3([0.17, -0.36, top + 0.045], [0.21, -0.27, top + 0.045], rest), dir: [-0.6, -0.78, -0.12], palm: [-0.1, 0.05, -1], curl: 38 + 4 * drift(t, s + 63), elbow: [0.45, 0.4, -0.9] },
      R: toward(fork, mouth, up),
    },
  }, o);
}

// --- in the kitchen -------------------------------------------------------------------
function cook(t, o = {}) {
  // Stirring, a taste now and then, a look over the shoulder at whatever else is on.
  const s = o.seed ?? 0, top = o.top ?? 0.9, p = upright(t, s, { every: 14, amount: 0.8, lean: 7 }), u = moment(t, 31, 5.5, s + 70);
  const taste = span(u, 0.15, 0.4, 0.6, 0.85), pause = max(held(moment(t, 12, 3, s + 71)), span(u, 0, 0.1, 0.92, 1)), over = span(moment(t, 17, 4, s + 74), 0, 0.15, 0.85, 1) * (1 - taste);
  const a = 3.7 * t + 3.2 * drift(t * 0.3, s + 72), r = 0.05 * (1 - pause) * (0.8 + 0.25 * drift(t * 0.5, s + 73)), pan = [0.03, -0.4, top + 0.03], work = r / 0.05;
  const stir = { at: [pan[0] - 0.1 + r * cos(a), pan[1] + 0.06 + r * 0.8 * sin(a), top + 0.215 + 0.12 * r * sin(a * 2)], dir: [0.45, -0.72, -0.4], palm: [0.72, 0.1, -0.6], curl: 74, elbow: [-0.5, 0.45, -0.9] };
  const lips = { at: [-0.13, -0.33, 1.43], dir: [0.75, -0.3, 0.5], palm: [0.45, 0.85, 0.1], curl: 74, elbow: [-0.5, 0.45, -0.9] };
  const handle = { at: [0.27 + 0.004 * drift(t, s + 75), -0.3, top + 0.115], dir: [-0.62, -0.75, -0.12], palm: [-0.2, 0.05, -1], curl: 66, elbow: [0.5, 0.6, -0.8] };
  const hip = { ...HIP, at: [0.152, -0.055, 0.985], dir: [-0.55, -0.75, -0.45], palm: [-0.72, 0.5, 0.05], elbow: [1, 0.45, 0.1] };
  return solve({
    ...p, look: mix3(mix3(pan, [0.9, -0.9, 1.1], over), [0, -1.2, 1.2], taste), tilt: 3 * drift(t * 0.18, s + 4) - 3 * taste,
    spine: add(p.spine, [0, 0, 2.2 * cos(a) * work]), chest: add(p.chest, [2, 0, 1.4 * cos(a - 0.4) * work]),
    arms: { R: toward(stir, lips, taste), L: toward(handle, hip, choice(t, 19, s + 76, 0.4, 1.2), [0.04, 0, 0.04]) },
  }, o);
}

function wash(t, o = {}) {
  // Scrub, turn it over, rinse, and up on to the rack at her left; then the next one.
  const s = o.seed ?? 0, top = o.top ?? 0.9, p = upright(t, s, { every: 15, amount: 0.7, lean: 9 }), u = moment(t, 16, 5, s + 80);
  const rack = span(u, 0.25, 0.5, 0.62, 0.9), busy = 1 - span(u, 0, 0.15, 0.9, 1), gaze = span(moment(t, 21, 6, s + 85), 0, 0.12, 0.85, 1) * (1 - rack);
  const a = 6.4 * t + 3.4 * drift(t * 0.4, s + 81), hard = busy * (0.55 + 0.45 * drift(t * 0.45, s + 82)), roll = 0.35 * drift(t * 0.5, s + 84);
  const dish = [0.05, -0.37, top + 0.035 + 0.012 * drift(t * 0.6, s + 83)];
  const plate = { at: [dish[0] + 0.07, dish[1] - 0.005, dish[2]], dir: [-0.55, -0.8, -0.05 + roll * 0.3], palm: [-0.55, 0.3, 0.6 + roll], curl: 34, elbow: [0.5, 0.5, -0.8] };
  const racked = { at: [0.44, -0.33, top + 0.13], dir: [0.1, -0.9, 0.2], palm: [-0.9, 0, 0.2], curl: 34, elbow: [0.5, 0.5, -0.8] };
  return solve({
    ...p, look: mix3(mix3(dish, [0.2, -2.5, 1.35], gaze), [0.5, -0.45, top + 0.1], rack), tilt: 2 * drift(t * 0.18, s + 4),
    spine: add(p.spine, [2, 0, 9 * rack + 0.8 * hard * sin(a)]), chest: add(p.chest, [3, 0, 8 * rack + 0.8 * hard * sin(a - 0.3)]),
    arms: {
      L: toward(plate, racked, rack, [0, 0, 0.03]),
      R: {
        at: [dish[0] - 0.045 + 0.035 * hard * cos(a), dish[1] + 0.03 * hard * sin(a), dish[2] + 0.055 + 0.03 * rack], dir: [0.6, -0.7, -0.25], palm: [0.4, 0, -0.9], curl: 42, elbow: [-0.5, 0.5, -0.8] },
    },
  }, o);
}

function water(t, o = {}) {
  // Along the plants one at a time, tipping the can only when it is over a pot.
  const s = o.seed ?? 0, p = upright(t, s, { every: 9, amount: 0.8, lean: 6 }), at = shift(t, 7, s + 90, 1.2) - 0.5, u = moment(t, 7, 4.6, s + 90.5);
  const pour = span(u, 0.12, 0.3, 0.8, 0.97), touch = span(moment(t, 25, 5, s + 91), 0, 0.2, 0.8, 1), pot = [0.34 * at - 0.05, -0.62, 0.95];
  const leaf = { at: [0.18 + 0.2 * at, -0.46, 1.12], dir: [-0.25, -0.9, 0.1], palm: [-0.4, 0, 0.9], curl: 32 + 10 * drift(t, s + 93), elbow: [0.4, 0.95, -0.4] };
  return solve({
    ...p, look: pot, tilt: 4 * at, spine: add(p.spine, [2, 0, 9 * at]), chest: add(p.chest, [2, 0, 9 * at]),
    arms: {
      R: {
        at: [-0.14 + 0.18 * at, -0.36, 1.13 + 0.05 * pour + 0.004 * drift(t * 2, s + 92)], dir: [0.14 + 0.5 * at, -0.8 + 0.1 * pour, -0.05 - 0.4 * pour],
        palm: [0.95, 0.15, 0.1 + 0.05 * pour], curl: 84, elbow: [-0.45 - 0.25 * pour, 0.5, -0.9 + 0.5 * pour] },
      L: toward(idle(t, 'L', s + 94), leaf, touch, [0, 0, 0]),
    },
  }, o);
}

// --- telephones -------------------------------------------------------------------------
const RIBS = { at: [0.02, -0.17, 1.05], dir: [-0.97, -0.1, 0.02], palm: [-0.05, 0.95, -0.25], curl: 40, elbow: [0.6, 0.2, -1] }; // the left arm across the front

function phone(t, o = {}) {
  // Thumbing down a page: flick, flick, stop, read, and sometimes a small laugh through the nose.
  const s = o.seed ?? 0, p = upright(t, s, { every: 10 }), going = choice(t, 4, s + 100, 0.55, 0.5), flick = bump(frac(t * 1.15 + 0.4 * drift(t * 0.3, s + 101)) / 0.45) * going;
  const up = span(moment(t, 24, 4, s + 102), 0, 0.15, 0.85, 1), ha = span(moment(t, 33, 1.6, s + 103), 0, 0.2, 0.5, 1), both = choice(t, 18, s + 104, 0.5, 1.3);
  const z = 1.17 - 0.07 * up + 0.004 * drift(t * 0.8, s + 105);
  const thumbing = { at: [0.02, -0.3, z + 0.055 + 0.02 * flick], dir: [-0.75, -0.45, 0.42], palm: [0.25, 0.45, -0.8], curl: 40 + 14 * flick, elbow: [0.6, 0.2, -1] };
  return solve({
    ...p, chest: add(p.chest, [4 - 3 * ha, 0, 0]), look: mix3([-0.06, -0.34, z + 0.06], room(t, s), up), tilt: 3 + 2 * drift(t * 0.15, s + 4),
    arms: { R: { at: [-0.075, -0.285, z], dir: [0.3, -0.55, 0.72], palm: [0.42, 0.75, 0.42], curl: 44, elbow: [-0.5, 0.35, -1] }, L: toward(RIBS, thumbing, both) },
  }, o);
}

function call(t, o = {}) {
  // Listening is still; talking moves the free hand. It hugs the ribs between times.
  const s = o.seed ?? 0, talk = choice(t, 6, s + 110, 0.6, 1.1), p = upright(t, s, { every: 8 });
  const g = [0.07 * drift(t * 1.5, s + 111), -0.05 * drift(t * 1.2, s + 112), 0.09 * drift(t * 1.7, s + 113)], nod = bump(frac(t * 0.9) / 0.6) * (1 - talk) * softly(drift(t * 0.3, s + 114), 0.1);
  const open = { at: add([0.2, -0.36, 1.12], g), dir: [-0.2, -0.9, 0.35 + g[2] * 2], palm: [-0.55, 0.1, 0.8], curl: 34 + 14 * drift(t * 1.1, s + 118), elbow: [0.6, 0.3, -1] };
  return solve({
    ...p, spine: add(p.spine, [0, 0, 7 * drift(t * 0.16, s + 115)]), tilt: -7 + 2 * drift(t * 0.2, s + 4),
    look: [1.6 * (shift(t, 5, s + 116, 0.7) - 0.4), -2, 1.0 + 0.5 * shift(t, 7, s + 117, 0.7) - 0.5 * nod],
    // The elbow hangs: nobody holds it up for a whole conversation.
    arms: { R: { on: 'head', at: [-0.108, -0.055, 1.485], dir: [0.16, 0.3, 0.94], palm: [0.96, -0.16, -0.05], curl: 52, elbow: [-0.28, -0.42, -1] }, L: toward({ ...RIBS, curl: 34 }, open, talk) },
  }, o);
}

// --- music and dancing ---------------------------------------------------------------------
// Three things her arms do, always on the beat. swing: -1 to 1 over two beats; bob: 1 at the top of each.
const GROOVES = [
  // Loose fists, one forwards as the other comes back
  (q, swing, bob) => ({ on: 'chest', at: [0.235 * q, -0.17 - 0.1 * swing * q, 1.04 + 0.05 * swing * q], dir: [-0.35 * q, -0.85, 0.35], palm: [-0.8 * q, 0.1, -0.4], curl: 60, elbow: [0.5 * q, 0.6, -0.9] }),
  // Both hands high, going over from side to side
  (q, swing, bob) => ({ on: 'chest', at: [0.27 * q + 0.09 * swing, -0.13, 1.76 + 0.03 * bob], dir: [-0.12 * q + 0.35 * swing, -0.15, 1], palm: [-0.55 * q, -0.75, 0], curl: 24, elbow: [0.9 * q, -0.35, -0.2] }),
  // Out to the sides, wrists rolling
  (q, swing, bob) => ({ on: 'chest', at: [0.4 * q + 0.04 * swing, -0.2, 1.19 + 0.05 * bob * q * swing + 0.03 * bob], dir: [0.35 * q, -0.8, 0.25 + 0.3 * swing * q], palm: [-0.2 * q, 0.25, -1], curl: 36 - 14 * bob, elbow: [0.5 * q, 0.5, -0.9] }),
];
function dance(t, o = {}) {
  // Side, together, side, tap, at 92 beats a minute, the hips landing on every step. The arms keep changing their mind.
  const s = o.seed ?? 0, beat = (t * 92) / 60 + 0.1 * drift(t * 0.4, s + 120), bar = floor(beat / 4), b = beat - bar * 4, big = 0.85 + 0.25 * drift(t * 0.12, s + 121);
  const by = (at) => smooth((b - at + 0.3) / 0.6), hop = (at) => bump((b - at + 0.34) / 0.68), out = 0.21 * big;
  // The left foot steps out on 1 and comes back on 4; the right follows on 2 and goes back on 3.
  const xL = -0.05 + out * (by(0) - by(3) + by(4)), xR = -0.16 + out * (by(1) - by(2)), hopL = hop(0) + hop(3) + hop(4), hopR = hop(1) + hop(2);
  const swing = sin(PI * (beat + 0.5)), roll = sin(PI * (beat + 0.28)), bob = cos(TAU * beat), deep = shift(t, 5, s + 126, 1.5);
  // Her weight goes with the foot that steps out, and stays there while the other taps beside it.
  const over = mix(xR, xL, 0.18 + 0.64 * (by(0) - by(2) + by(4)));
  const x = t / 5.6 + 0.3 * drift(t * 0.21, s + 122), i = floor(x), k = smooth((x - i) / 0.24), style = (j) => { const three = floor(j / 3), way = hash(three, s + 123) < 0.5 ? 1 : 2; return ((j - three * 3) * way + floor(hash(three, s + 125) * 3)) % 3; };
  const arm = (q) => toward(GROOVES[style(i - 1)](q, swing, bob), GROOVES[style(i)](q, swing, bob), k, [0.08 * q, -0.06, 0]);
  return solve({
    b: breath(t, s, 0.4), root: [over, 0.01 * swing, -0.026 - 0.02 * deep - 0.02 * bob],
    pelvis: [3, 9 * swing * big, 9 * roll], spine: [3 + 2 * bob, -7 * swing * big, -7 * roll], chest: [2 - 2.5 * bob, -4 * roll, -7 * roll],
    look: [1.2 * (shift(t, 4, s + 127, 0.7) - 0.5) + 0.3 * swing, -2, 1.3 + 0.35 * shift(t, 6, s + 124, 0.8)], tilt: 7 * roll * big,
    legs: {
      L: { at: [xL, 0.02], z: 0.045 * hopL, pitch: 12 * hopL, pivot: 1, out: 13 },
      R: { at: [xR, 0.05], z: 0.045 * hopR, pitch: 12 * hopR, pivot: 1, out: 15 },
    },
    arms: { L: arm(1), R: arm(-1) },
  }, o);
}

// The violin rides on the left shoulder. These are given in the rest pose and move with the chest.
export const VIOLIN = { chin: [0.078, -0.072, 1.382], along: [0.56, -0.82, 0.1], string: 0.235, bowTo: [-0.8, -0.56, -0.2] };
const unit = (v) => { const l = hypot(...v); return v.map((x) => x / l); };
// Where the bow is along its length, 0 at the heel and 1 at the tip. Every bar has an even number of strokes, so each begins at the heel.
const BARS = [[2, 2], [1, 1, 1, 1], [3, 1], [1.5, 0.5, 1, 1], [1, 1, 1.5, 0.5], [2.5, 1.5]];
export function bowing(t, s = 0) {
  const beat = t * 1.12, bar = floor(beat / 4), n = BARS[floor(hash(bar, s + 130) * BARS.length)]; let b = beat - bar * 4, i = 0;
  while (i < n.length - 1 && b >= n[i]) b -= n[i++];
  // Strokes join up: each ends where the next begins.
  const end = (k) => (k % 2 ? 0.45 + 0.5 * min(1, n[k - 1] / 2.2) : 0.1), u = b / n[i], e = u - sin(TAU * u) / TAU * 0.85;
  return { at: mix(end(i), end(i + 1), e), note: bar * 4 + i, beat };
}
// One finger at a time goes down as the notes change.
const fingering = (t, every, s, down) => {
  const x = t / every, i = floor(x), k = smooth(((x - i) * every) / 0.11), on = (j) => floor(hash(j, s) * 5);
  return [0, 1, 2, 3].map((f) => down * mix(on(i - 1) > f ? 1 : 0, on(i) > f ? 1 : 0, k));
};
function violin(t, o = {}) {
  const s = o.seed ?? 0, { at, beat } = bowing(t, s), along = unit(VIOLIN.along), bow = unit(VIOLIN.bowTo);
  const string = add(add(VIOLIN.chin, times(along, VIOLIN.string)), [0, 0, 0.055]), heel = add(string, times(bow, 0.09 + 0.42 * at));
  const p = upright(t, s, { every: 7, amount: 1.1 }), phrase = drift(t * 0.22, s + 131), sway = sin((beat * PI) / 4);
  const vib = 0.0035 * sin(t * 34) * smooth(drift(t * 0.6, s + 133) + 0.6), slide = 0.36 + 0.07 * shift(t, 3.6, s + 134, 0.25);
  return solve({
    ...p, root: add(p.root, [0.02 * sway, 0, 0]), spine: add(p.spine, [1 + 3 * phrase, 2 * sway, 5 * drift(t * 0.3, s + 135)]), chest: add(p.chest, [-1, 0, 2]),
    neck: [8 + 3 * phrase, 9, 12], head: [7 + 2 * phrase, 8, 13],
    arms: {
      L: {
        on: 'chest', at: add(add(VIOLIN.chin, times(along, slide + vib)), [0.012, 0.004, -0.045]), dir: [-0.42, -0.3, 0.85], palm: [-0.7, 0.55, -0.15],
        curl: 52, each: fingering(t, 0.45, s + 132, 24), elbow: [0.05, -0.45, -1] },
      R: {
        on: 'chest', at: add(heel, [0, 0, 0.028]), dir: [0.42 + 0.1 * at, -0.78, -0.4 + 0.25 * at], palm: [0.4, 0, -0.9],
        curl: 48, each: [-10, 0, 0, -14], elbow: [-1, 0.35, -0.55 + 0.3 * at] },
    },
  }, o);
}

// Held against the ribs, again in the rest pose and moving with the chest.
export const UKULELE = { at: [-0.175, -0.165, 1.13], along: [0.96, -0.12, 0.22], face: [0.08, -0.96, 0.2] };
function ukulele(t, o = {}) {
  const s = o.seed ?? 0, p = chair(t, s, o.seat ?? 0.4, { lean: -8 }), beat = t * 1.75 + 0.12 * drift(t * 0.3, s + 144), rest = span(moment(t, 26, 4, s + 140), 0, 0.15, 0.85, 1);
  const str = cos(TAU * beat) * (0.7 + 0.3 * drift(t, s + 141)) * (1 - rest), chord = shift(t, 2.3, s + 142, 0.2), listen = max(rest, choice(t, 8, s + 143, 0.4, 0.8));
  return solve({
    ...p, spine: add(p.spine, [5, 0, -4 + 1.5 * sin((PI * beat) / 2)]), look: mix3([0.32, -0.4, 0.87], [-0.7, -2.4, 1.2], listen), tilt: 2.4 * sin((PI * beat) / 2 - 0.5),
    legs: { ...SEATED, R: { at: [-0.11, -0.35], out: 8, pitch: -9 * softly(sin(PI * beat), 0.15) * (1 - rest) } },
    arms: {
      L: {
        on: 'chest', at: [0.245 - 0.06 * chord, -0.21 + 0.007 * chord, 1.195 - 0.014 * chord], dir: [-0.3, -0.45, 0.85], palm: [-0.45, 0.6, 0.55],
        curl: 60, each: fingering(t, 2.3, s + 145, 26), elbow: [0.55, 0.1, -1] },
      R: { on: 'chest', at: [-0.055, -0.245, 1.175 + 0.028 * str], dir: [0.86, 0.02, -0.42 - 0.25 * str], palm: [0.1, 0.96, -0.15], curl: 40, elbow: [-0.75, 0.55, -0.35] },
    },
  }, o);
}

function play(t, o = {}) {
  if (o.instrument === 'ukulele') return ukulele(t, o);
  // Left hand: slow bass and chord. Right hand: a tune with rests in it. Hands lift before they move.
  const s = o.seed ?? 0, top = o.top ?? 0.72, p = chair(t, s, o.seat ?? 0.48, { lean: 2, every: 11 }), beat = t * 1.5 + 0.1 * drift(t * 0.35, s + 159), lean = drift(t * 0.25, s + 154);
  const press = (b, q) => (hash(floor(b), q) < 0.82 ? smooth(frac(b) / 0.12) * (1 - smooth((frac(b) - 0.55) / 0.35)) : 0);
  const along = (b, q, lo, hi) => mix(lo, hi, mix(hash(floor(b), q), hash(floor(b) + 1, q), smooth((frac(b) - 0.48) / 0.5)));
  const key = (b, x, q, turned) => {
    const down = press(b, q), struck = floor(hash(floor(b), q + 0.1) * 4);
    return {
      by: 'tip', at: [x, -0.4 - 0.012 * drift(t * 0.7, q), top + 0.016 - 0.012 * down + 0.022 * bump((frac(b) - 0.55) / 0.45)], dir: [turned, -0.98, -0.12], palm: [0, 0.12, -1],
      curl: 40, each: [0, 1, 2, 3].map((f) => (f === struck ? 12 : -5) * down), spread: 0.8, elbow: [-6 * turned, 0.6, -0.7] };
  };
  const xl = 0.25 + along(beat / 2, s + 150, -0.08, 0.1), xr = -0.13 + along(beat, s + 151, -0.11, 0.08), pedal = 1 - bump(frac(beat / 4) / 0.25);
  return solve({
    ...p, spine: add(p.spine, [5 + 3 * lean, 1.5 * lean, 2 * drift(t * 0.3, s + 155)]), chest: add(p.chest, [4 + 2 * lean, 0, 0]), tilt: 4 * drift(t * 0.21, s + 4),
    look: mix3([0.5 * (xl + xr), -0.42, top], [0, -1, 1.15], choice(t, 6, s + 156, 0.45, 0.8)), legs: { L: { at: [0.12, -0.2], out: 8 }, R: { at: [-0.06, -0.36], out: 4, pitch: -7 * pedal } },
    arms: { L: key(beat / 2, xl, s + 157, -0.11), R: key(beat, xr, s + 158, 0.11) },
  }, o);
}

// --- in the dark --------------------------------------------------------------------------------
function torch(t, o = {}) {
  const s = o.seed ?? 0, p = upright(t, s, { every: 7, lean: 3 }), across = (at) => 2.2 * (shift(at, 3.2, s + 160, 0.8) - 0.5), x = across(t) + 0.25 * drift(t * 0.9, s + 161);
  const z = 0.7 + 1.0 * (shift(t, 4.1, s + 162, 0.7) - 0.4), a = Math.atan2(x, 2.4);
  // The beam arrives a moment before the eyes do, and the free hand feels for the furniture.
  return solve({
    ...p, look: [across(t - 0.25), -2.4, z + 0.2], spine: add(p.spine, [2, 0, 9 * a]), chest: add(p.chest, [2, 0, 14 * a]),
    arms: {
      R: {
        at: [-0.13 + 0.14 * a, -0.38, 1.12 + 0.05 * (z - 0.8)], dir: [0.68 * cos(a) + 0.55 * sin(a), 0.68 * sin(a) - 0.55 * cos(a), 0.05], palm: [0.1 * sin(a), 0.2, -1],
        curl: 80, elbow: [-0.4, 0.5, -1] },
      L: {
        at: [0.27, -0.28 - 0.08 * drift(t * 0.5, s + 163), 0.98 + 0.05 * drift(t * 0.5, s + 164)], dir: [0.12, -0.95, -0.05], palm: [-0.15, -0.1, -1],
        curl: 26, each: [-8, 0, 0, 6], elbow: [0.4, 0.6, -0.9] },
    },
  }, o);
}

function search(t, o = {}) {
  // Bent over a drawer or shelf, torch by the ear, turning things over; then stops dead and listens.
  const s = o.seed ?? 0, freeze = span(moment(t, 19, 3.6, s + 170), 0, 0.16, 0.8, 1), p = upright(t, s, { every: 5, lean: 26 - 14 * freeze });
  const x = 0.5 * (shift(t, 2.7, s + 171, 0.6) - 0.5), y = -0.42 - 0.08 * shift(t, 3.3, s + 172, 0.6), dig = (1 - freeze) * bump(frac(t * 1.3 + 0.7 * drift(t * 0.4, s + 173)));
  const heard = [2.6 * (hash(floor(t / 19), s + 174) - 0.5), -1.6, 1.3];
  const lit = { at: [-0.16 + 0.3 * x, -0.33, 1.13], dir: [0.6, -0.55, -0.35], palm: [-0.35, 0.45, -0.8], curl: 80, elbow: [-0.7, 0.2, -0.7] };
  return solve({
    ...p, spine: add(p.spine, [2, 0, 20 * x]), chest: add(p.chest, [2, 0, 14 * x]), look: mix3([x + 0.02, y, 0.8], heard, freeze), tilt: 5 * x,
    arms: {
      R: toward(lit, { ...lit, at: [-0.12, -0.3, 1.0], dir: [0.8, -0.3, -0.3] }, freeze),
      L: {
        at: [0.1 + 0.8 * x, y, 0.83 + 0.075 * dig + 0.03 * freeze], dir: [-0.35 + 0.25 * drift(t * 0.9, s + 175), -0.75, -0.5], palm: [-0.35 - 0.4 * dig, 0.1, -0.85 + 0.5 * dig],
        curl: 30 + 34 * dig, elbow: [0.5, 0.7, -0.5] },
    },
  }, o);
}

// --- feeling ----------------------------------------------------------------------------------------
const caught = (t, s) => { const u = moment(t, 11, 1.5, s + 184, 0.75); return u ? (0.5 + 0.5 * sin(TAU * 2.5 * u - PI / 2)) * (1 - u) * smooth(u * 6) : 0; };
function cry(t, o = {}) {
  // Grief is stillness, and one hand that will not settle: it lifts off the knee, does not
  // know where it was going, and is put back somewhere else and pressed there.
  const s = o.seed ?? 0, seat = o.seat ?? 0.4, dz = seat - 0.4, p = chair(t, s, seat, { lean: 6, every: 41 }), c = caught(t, s), up = span(moment(t, 43, 9, s + 185), 0, 0.25, 0.75, 1);
  const { i, u } = episode(t, 7.3, 4.4, s + 180), off = span(u, 0, 0.24, 0.6, 0.86), spot = (j) => [0.085 * (hash(j, s + 181) - 0.5), 0.09 * (hash(j, s + 182) - 0.5)];
  const [x, y] = mix3(spot(i - 1), spot(i), smooth((u - 0.3) / 0.45)), press = bump((u - 0.84) / 0.16), rub = choice(t, 5, s + 186, 0.45, 0.6) * (1 - off);
  const wipe = span(moment(t, 36, 5, s + 187), 0, 0.3, 0.66, 1);
  const knee = {
    shrug: 5 * c, at: [-0.05 + x, -0.275 + y, 0.6 + dz + 0.085 * off - 0.008 * press], dir: [0.55 + 3 * x, -0.72, -0.12 + 0.3 * off], palm: [0.15, 0.05, -1],
    curl: 44 - 12 * off + 14 * press, each: [7 * rub * sin(t * 3.7), 3 * rub * sin(t * 3.7 - 0.5), 0, 0], elbow: [-0.7, 0.6, -0.5] };
  const cheek = { on: 'head', at: [-0.06, -0.125, 1.475], dir: [0.45, 0.15, 0.9], palm: [0.5, 0.85, 0], curl: 30, elbow: [-0.4, -0.5, -1] };
  return solve({
    ...p, spine: add(p.spine, [17 - 9 * up - 2.4 * c, 0, 0]), chest: add(p.chest, [13 - 6 * up - 4 * c, 0, 0]), neck: [14 - 13 * up, 0, 7 * up], head: [17 - 18 * up, -3, 9 * up],
    legs: { L: { at: [0.075, -0.33], out: 2 }, R: { at: [-0.075, -0.3], out: -3 } },
    arms: {
      L: toward(
        { on: 'head', shrug: 5 * c, at: [0.035, -0.135, 1.555], dir: [-0.72, -0.05, 0.62], palm: [-0.12, 0.98, -0.1], curl: 28, elbow: [0.35, -0.55, -1] },
        { on: 'head', shrug: 5 * c, at: [0.02, -0.155, 1.44], dir: [-0.8, -0.15, 0.45], palm: [-0.12, 0.98, -0.1], curl: 34, elbow: [0.35, -0.55, -1] }, up),
      R: toward(knee, cheek, wipe, [-0.03, -0.09, 0]),
    },
  }, o);
}

/* Partners stand 36 cm apart, facing, and hold each other as one: both are given the same `pair`
   (any number), and one of them partner: 1, so they sway together. taller: how much taller the
   other one is, in metres. Each goes to their own left, which puts the heads side by side. */
function hug(t, o = {}) {
  const s = o.pair ?? 0, own = (o.seed ?? 0) + (o.partner ? 0.4 : 0), way = o.partner ? -1 : 1, up = clamp((o.taller ?? 0) / 0.2, -1, 1), nestle = max(0, up), stoop = max(0, -up);
  const sway = way * sin(t * 0.8 + 1.3 * drift(t * 0.2, s + 190)), tight = 0.5 + 0.5 * drift(t * 0.2, s + 191), b = breath(t, own, 0.2);
  const pat = bump(frac(t * 2.1)) * held(moment(t, 14, 3.5, own + 192)), rub = 0.05 * sin(t * 1.3) * smooth(drift(t * 0.25, own + 193) * 2), sigh = held(moment(t, 26, 5, own + 195));
  return solve({
    b: b + 0.5 * sigh, root: [0.045 + 0.018 * sway, -0.015, -0.014], pelvis: [3, 1.6 * sway, 0], spine: [4 + 7 * stoop + b, 3 + 1.2 * sway, 2 * sway], chest: [5 + 7 * stoop - 2 * b + 1.5 * tight, 4 + 0.8 * sway, 0],
    // Chin over the other's shoulder; against their chest if they are tall, and down over them if they are not
    neck: [6 + 5 * stoop, 5, -3 - 9 * nestle], head: [6 + 2 * tight + 3 * sigh + 5 * stoop, 5, -5 - 16 * nestle + 3 * drift(t * 0.15, own + 194)],
    legs: { L: { at: [0.135, 0.03], out: 8 }, R: { at: [-0.075, 0.09], out: 12, pitch: 5 + 4 * softly(sway, 0.2) } },
    arms: {
      R: { at: [-0.015, -0.4 + 0.02 * tight + 0.012 * pat, 1.33 + 0.1 * up + 0.01 * sway], dir: [0.95, -0.02, -0.12], palm: [0.06, 0.98, -0.1], curl: 16, elbow: [-1, -0.35, -0.25] },
      L: { at: [-0.04, -0.435 + 0.02 * tight, 1.13 + 0.05 * up + rub], dir: [-0.95, 0.03, 0.2], palm: [-0.05, 0.98, 0], curl: 16, elbow: [1, -0.35, -0.45] },
    },
  }, o);
}

// --- floor, shelf and bed -------------------------------------------------------------------------------
function kneel(t, o = {}) {
  // On one knee, both hands busy at the height of `top`. With both hands full, it goes in and comes out again: an oven, a low shelf.
  const s = o.seed ?? 0, b = breath(t, s), w = drift(t * 0.3, s + 200), x = 0.24 * (shift(t, 4.3, s + 201, 0.8) - 0.5), z = o.top ?? 0.3, dip = clamp((0.3 - z) / 0.3, -1.5, 1), by = 0.1 * max(0, dip);
  const work = bump(frac(t * 0.8 + 0.6 * drift(t * 0.3, s + 202))), up = span(moment(t, 22, 5.5, s + 203), 0, 0.22, 0.76, 1), low = dip > 0 ? dip * (1 - up) : dip;
  const busy = { at: [x + 0.1, -0.41 + by, z + 0.03 * work], dir: [-0.45, -0.8, -0.35], palm: [-0.75, 0.1, -0.6], curl: 34 + 8 * work, elbow: [0.6, 0.6, -0.4] };
  const full = LOADS[o.carry]?.(t, 0) ?? {}, slid = shift(t, 6, s + 204, 1.6);
  const thigh = { at: [0.115, -0.28, 0.6], dir: [-0.35, -0.9, -0.2], palm: [-0.1, 0.1, -1], curl: 34, elbow: [0.6, 0.6, -0.4] };
  return solve({
    sitting: true, b, root: [0.012 * w, 0.05, -0.415], pelvis: [9 + (dip > 0 ? 29 : 9) * low - 5 * up, 1.5 * w, 0], spine: [13 + (dip > 0 ? 16 : 8) * low - 8 * up + b, -1.5 * w, 14 * x], chest: [11 + (dip > 0 ? 14 : 8) * low - 6 * up - 3 * b, 0, 14 * x],
    look: mix3([x, -0.42, z], [0.9, -2, 0.9], up), tilt: 3 * w,
    legs: { L: { at: [0.13, -0.36], out: 8 }, R: { ankle: [-0.11, 0.42, 0.068], pitch: 146, out: 4, knee: [-0.15, -0.7, -1] } },
    arms: {
      L: toward(busy, thigh, up),
      R: { at: [x - 0.09 + 0.02 * work, -0.4 + by - 0.02 * work, z + 0.01 + 0.05 * (1 - work)], dir: [0.4, -0.8, -0.4], palm: [0.7, 0.05, -0.65], curl: 44 - 10 * work, elbow: [-0.6, 0.6, -0.4] },
      ...(full.L && full.R && !full.R.on ? moved(full, [0, -0.06 - 0.12 * slid, z - 1 + 0.02 * up]) : {}),
    },
  }, o);
}

function reach(t, o = {}) {
  // Feeling along a high shelf: flat-footed, then on to the toes, and down again.
  const s = o.seed ?? 0, u = moment(t, 6.5, 4.4, s + 210), high = span(u, 0.05, 0.3, 0.72, 0.95), wob = drift(t * 2.2, s + 211) * high, down = 1 - high;
  const along = shift(t, 6.5, s + 212, 1) - 0.5, feel = 0.05 * drift(t * 1.6, s + 213) * high;
  return solve({
    b: breath(t, s), root: [-0.02 + 0.012 * wob, -0.05 * high - 0.01, -0.012 + 0.062 * high], pelvis: [-3 * high, -3 * high, -4], spine: [-3 * high, -4 * high, -3 + 8 * along], chest: [-5 * high, -5 * high, 0],
    look: [-0.1 + 0.5 * along, -0.5, 1.9], tilt: -4 * high,
    legs: { L: { at: [0.095, 0.02], out: 8, pitch: 27 * high, pivot: 1 }, R: { at: [-0.095, -0.03], out: 9, pitch: 24 * high, pivot: 1 } },
    arms: {
      R: {
        by: 'tip', at: [-0.13 + 0.22 * along + feel, -0.36 - 0.1 * high, 1.72 + 0.2 * high], dir: [0.06, -0.3 - 0.35 * down, 0.95], palm: [0.15, -0.9, -0.2],
        curl: 26 + 20 * down, each: [-8 * high, 0, 0, 0], elbow: [-0.9, -0.5, -0.2] },
      L: { at: [0.2, -0.45, 1.36 + 0.02 * high], dir: [-0.3, -0.42, 0.85], palm: [0.1, -0.9, -0.4], curl: 6, spread: 0.7, elbow: [0.85, 0.2, -0.7] },
    },
  }, o);
}

function sleep(t, o = {}) {
  // On her right side, facing the way the spot faces, head towards -x. Slow deep breaths; now
  // and then a hand or a foot moves, and once in a while all of her stirs.
  const s = o.seed ?? 0, b = breath(t, s, 0.19), u = beats(t, 21, 9, s + 220, ['stir', 'hand', 'foot']), z = (o.seat ?? 0.45) + 0.165 - 0.9;
  const stir = span(u.stir, 0, 0.3, 0.7, 1), hand = span(u.hand, 0, 0.16, 0.7, 1), foot = span(u.foot, 0, 0.2, 0.6, 1), knees = shift(t, 53, s + 221, 3) - 0.5, twitch = 9 * bump(moment(t, 17, 0.7, s + 222));
  return solve({
    sitting: true, b: 1.6 * b, root: [0.1, 0.02, z], pelvis: [0, -90, 7 + 5 * stir], spine: [8 - 4 * stir, 2 + b, 3 + b * 2.2], chest: [9 - 3 * stir - 2 * b, 3 + 1.8 * b, 2 + b * 3.4],
    neck: [10, 5, 0], head: [8 - 6 * stir, 9, -3 + 7 * stir],
    legs: {
      L: { bones: [[-62 + 14 * stir + 10 * knees, 9, 0], [72 - 16 * stir - 14 * knees + 9 * foot], [22 - 12 * foot]] },
      R: { bones: [[-34 - 5 * stir, 2, 0], [58 + 6 * stir], [26 + 6 * foot]] },
    },
    arms: {
      R: { on: 'head', at: [-0.075, -0.105, 1.475], dir: [0.1, 0.25, 0.95], palm: [0.96, 0.1, 0], curl: 26 + twitch, elbow: [0.1, -1, -0.5] },
      L: {
        on: 'chest', at: [0.03 * stir - 0.02 * hand, -0.3 - 0.03 * hand, 1.1 - 0.02 * b + 0.085 * hand], dir: [-0.85, -0.35, -0.35 + 0.5 * hand], palm: [-0.4, 0.4, -0.75],
        curl: 40 + 14 * stir + twitch, elbow: [0.6, 0.1, -1] },
    },
  }, o);
}

// --- comings and goings -------------------------------------------------------------------------------------
function carry(t, o = {}) {
  // Getting heavier: hitched up on one knee's worth of effort, peered over, shifted across.
  const s = o.seed ?? 0, p = upright(t, s, { every: 6, amount: 0.9, lean: -7 }), hitch = bump(moment(t, 12, 1, s + 230)), sag = frac(t / 12) * 0.018, look = held(moment(t, 15, 4, s + 232));
  const z = 0.035 * hitch - sag * (1 - smooth((frac(t / 12) - 0.92) / 0.08)) - 0.006 * p.b, tip = 0.02 * drift(t * 0.4, s + 233), arms = LOADS.parcel(t);
  arms.L.at = add(arms.L.at, [0.02 * p.side, 0, z + tip]); arms.R.at = add(arms.R.at, [0.02 * p.side, 0, z - tip]);
  return solve({ ...p, root: add(p.root, [0, 0.015, 0.008 * hitch]), look: mix3([1.4 * (shift(t, 5, s + 231, 0.6) - 0.5), -2, 1.2], [0.1, -0.5, 0.9], look), arms }, o);
}

function knock(t, o = {}) {
  // Three or four raps, a step's worth of waiting, an ear for footsteps, then again.
  const s = o.seed ?? 0, every = 7.5, i = floor(t / every), raps = 3 + (hash(i, s + 240) > 0.6 ? 1 : 0), u = moment(t, every, 2.4, s + 241), up = span(u, 0, 0.2, 0.78, 1);
  const r = (u * 2.4 - 0.55) / 0.24, rap = r > 0 && r < raps ? sin(PI * frac(r)) ** 2 * (r < 1 ? 1 : 0.8) : 0;
  const p = upright(t, s, { every: 9, lean: 2 }), ear = span(moment(t, every * 2, 4, s + 242), 0, 0.15, 0.85, 1) * (1 - up);
  const fist = { at: [-0.06, -0.407 - 0.065 * rap, 1.36], dir: [0.25, -0.62 - 0.3 * rap, 0.62 - 0.25 * rap], palm: [0.55, 0.45, -0.6], curl: 92, elbow: [-0.45, 0.6, -1] };
  return solve({
    ...p, chest: add(p.chest, [1 + 2 * up, 0, 6 * up]), look: mix3([0.05, -0.8, 1.42], [1.5, -1.2, 1.2], ear), tilt: 6 * ear,
    arms: { L: idle(t, 'L', s + 243), R: toward(idle(t, 'R', s + 244), fist, up, [0, -0.07, 0]) },
  }, o);
}

function listen(t, o = {}) {
  // Right ear to the door. The breath stops now and then; between times she eases off and
  // presses back, moves a hand along the wood, changes feet, or checks behind her.
  const s = o.seed ?? 0, hold = held(moment(t, 14, 5, s + 250)), b = breath(t, s) * (1 - hold), w = shift(t, 9, s + 251, 1.6) * 2 - 1, u = beats(t, 8.5, 6, s + 253, ['ease', 'glance', 'hand', 'still', 'low']);
  const ease = span(u.ease, 0, 0.16, 0.42, 0.62), glance = span(u.glance, 0, 0.16, 0.6, 0.8), low = span(u.low, 0, 0.25, 0.7, 1), away = max(ease, glance), feel = 0.1 * (shift(t, 25.5, s + 254, 1.1) - 0.5), pat = span(u.hand, 0, 0.12, 0.2, 0.32);
  return solve({
    b, root: [-0.02 + 0.03 * w, -0.03 + 0.035 * away, -0.02 * low], pelvis: [4 + 3 * low, 2.6 * w, 9], spine: [5 + b - 5 * away + 5 * low, -2 - 2 * w, 11 + 6 * glance], chest: [4 - b * 3 - 5 * away + 4 * low, -2 - w, 11 + 8 * glance],
    neck: [3, -5 + 4 * away, 24 + 5 * glance], head: [4 + 3 * low, -8 + 7 * away, 36 + 7 * glance], legs: { L: { at: [0.1, 0.0], out: 16 }, R: { at: [-0.09, 0.13], out: 2, pitch: 12 } },
    arms: {
      R: { at: [-0.225 + 0.3 * feel, -0.34, 1.37 - 0.05 * low], dir: [0.12, -0.2, 0.95], palm: [0.05, -1, -0.2], curl: 8 + 4 * hold, spread: 0.6, elbow: [-0.95, 0.35, -0.75] },
      L: {
        at: [0.225 + feel, -0.33 + 0.035 * pat, 1.3 + 0.8 * feel - 0.05 * low], dir: [-0.35, -0.22, 0.9], palm: [-0.05, -0.95, -0.3], curl: 12 + 10 * pat, spread: 0.6,
        each: times([1, 0.6, 0.3, 0], 14 * bump(frac(t * 1.3)) * held(u.still)), elbow: [0.95, 0.4, -0.75] },
    },
  }, o);
}

function wave(t, o = {}) {
  const s = o.seed ?? 0, u = moment(t, 8.5, 5.2, s + 260, 0.9), n = floor(t / 8.5), big = hash(n, s + 265), p = upright(t, s, { every: 9 });
  // Some waves are wide and long, and some are a hand held up for a moment.
  const until = 0.5 + 0.24 * big, up = span(u, 0, 0.24, until, until + 0.26), a = (0.35 + 0.65 * big) * sin(TAU * (1.4 + 0.5 * hash(n, s + 266)) * u * 5.2 + 0.6 * drift(t, s + 261)) * span(u, 0.16, 0.28, until - 0.04, until + 0.1);
  const high = { at: [-0.3 - 0.06 * big - 0.07 * a, -0.27, 1.38 + 0.16 * big + 0.012 * a * a], dir: [-0.02 - 0.42 * a, -0.12, 0.95], palm: [0.05, -1, -0.1], curl: 12, spread: 0.7, elbow: [-0.8, 0.1, -1] };
  return solve({
    ...p, spine: add(p.spine, [0, -3 * up, 0]), look: [0.3 * drift(t * 0.3, s + 262), -3, 1.55 + 0.1 * up], tilt: 5 * up,
    // Up and down in front of the body, so the elbow never goes out behind.
    arms: { L: idle(t, 'L', s + 263), R: toward({ ...idle(t, 'R', s + 264), elbow: [-0.45, 0.8, -0.3] }, high, up, [-0.03, -0.13, 0]) },
  }, o);
}

function toast(t, o = {}) {
  // Glass at the chest, up with a word, held, a sip, and down.
  const s = o.seed ?? 0, p = upright(t, s, { every: 8 }), u = moment(t, 12, 7, s + 270), up = span(u, 0, 0.14, 0.34, 0.48), sip = span(u, 0.46, 0.6, 0.72, 0.88), who = 1.8 * (shift(t, 5, s + 271, 0.5) - 0.5);
  const glass = { at: add(mix3([-0.12, -0.28, 1.14], [-0.09, -0.46, 1.46], up), steady(t, s + 272, 0.005)), dir: [0.72, -0.62, 0.05], palm: [0.62, 0.72, 0], curl: 62, elbow: [-0.7, 0.2, -0.9] };
  const lips = { ...glass, at: [-0.045, -0.265, 1.405], dir: [0.78, 0.15, 0.35], palm: [0.2, 0.93, -0.15] };
  return solve({
    ...p, chest: add(p.chest, [-3 * sip, 0, 5 * up]), look: [who * (1 - sip), -2, mix(1.5, 1.42, up)], tilt: 3 * up + 2 * drift(t * 0.2, s + 4),
    arms: { R: toward(glass, lips, sip), L: toward(idle(t, 'L', s + 273), { ...HIP, at: [0.152, -0.055, 0.985], dir: [-0.55, -0.75, -0.45], palm: [-0.72, 0.5, 0.05], elbow: [1, 0.45, 0.1] }, choice(t, 14, s + 274, 0.4, 1.2), [0.05, 0, 0]) },
  }, o);
}

function window(t, o = {}) {
  // One hand near the mouth, the other arm across; the street is always worth another look.
  const s = o.seed ?? 0, p = upright(t, s, { every: 16, amount: 1.1 }), sigh = span(moment(t, 21, 4, s + 280), 0, 0.35, 0.45, 1), x = shift(t, 5, s + 281, 0.9) - 0.5;
  const u = beats(t, 14, 8, s + 286, ['close', 'glass', 'fold']), close = held(u.close), glass = held(u.glass), fold = held(u.fold);
  const chin = {
    shrug: 4 * sigh, at: [0.02 + 0.01 * drift(t * 0.6, s + 284), -0.225, 1.355], dir: [0.38, 0.12, 0.9], palm: [0.15, 0.95, -0.1], curl: 50 + 6 * drift(t * 0.8, s + 285), elbow: [-0.45, -0.1, -1] };
  const pane = { at: [-0.2, -0.45, 1.42], dir: [0.12, -0.35, 0.92], palm: [0.05, -0.95, -0.3], curl: 16, spread: 0.6, elbow: [-0.8, 0.3, -0.8] };
  return solve({
    ...p, spine: add(p.spine, [6 * close + 3 * glass, 0, 0]), chest: add(p.chest, [4 * close - 3 * sigh, 0, 0]), look: [3.4 * x, -3, 0.95 + 0.9 * (shift(t, 7, s + 282, 0.9) - 0.3) - 1.2 * close], tilt: 5 * drift(t * 0.12, s + 283),
    arms: { L: toward({ ...RIBS, at: [0.02, -0.165, 1.055], dir: [-0.97, -0.12, 0.05], curl: 34, shrug: 4 * sigh }, FOLD.L, fold), R: toward(toward(chin, pane, glass, [0, -0.03, 0]), FOLD.R, fold, [0, -0.06, 0]) },
  }, o);
}

// --- fine work --------------------------------------------------------------------------------------------------
function write(t, o = {}) {
  // Lines go left to right (his left is +x), the hand skips back, and every so often the pen stops.
  const s = o.seed ?? 0, seat = o.seat ?? 0.45, top = o.top ?? 0.74, p = chair(t, s, seat, { lean: 5, every: 23 }), think = span(moment(t, 19, 5.5, s + 290), 0, 0.12, 0.88, 1);
  const x = t / 5.5 + 0.22 * drift(t * 0.13, s + 294), i = floor(x), f = x - i, back = smooth((f - 0.87) / 0.13), skip = bump((f - 0.87) / 0.13), long = 0.6 + 0.4 * hash(i, s + 295);
  const row = (j) => (((j % 9) + 9) % 9) / 9, at = [0.045 - 0.115 * long * min(1, f / 0.87) * (1 - back), -0.405 + 0.1 * mix(row(i), row(i + 1), back)], going = (1 - think) * (1 - skip);
  const jot = [0.0035 * sin(t * 17 + 2 * drift(t, s + 291)) * going, 0.005 * sin(t * 13.3 + 3 * drift(t * 0.7, s + 292)) * going, 0];
  const pen = { at: add([at[0] - 0.035, at[1] + 0.05, top + 0.052 + 0.014 * skip], jot), dir: [0.62, -0.66, -0.38], palm: [0.72, 0.22, -0.62], curl: 52, elbow: [-0.55, 0.4, -0.8] };
  const chin = { at: [-0.1, -0.24, seat + 0.595], dir: [0.5, 0.05, 0.85], palm: [0.55, 0.8, -0.15], curl: 52, elbow: [-0.55, 0.4, -0.8] };
  // The other hand holds the paper, and moves it up only now and then.
  const paper = shift(t, 17, s + 296, 0.8);
  return solve({
    ...p, spine: add(p.spine, [8 - 3 * think, 0, 3]), chest: add(p.chest, [6 - 2 * think, 0, 3]), tilt: 5 - 3 * think,
    look: mix3([at[0] * 0.6 + 0.02, at[1], top], [0.9 * (hash(floor(t / 19), s + 293) - 0.3), -1.6, 1.15], think), legs: { L: { at: [0.09, -0.3], out: 6 }, R: { at: [-0.1, -0.2], out: 10, pitch: 20 } },
    arms: {
      R: toward(pen, chin, think),
      L: { at: [0.17 - 0.02 * paper, -0.355 + 0.045 * paper, top + 0.032], dir: [-0.72, -0.68, -0.08], palm: [-0.05, 0.05, -1], curl: 20, elbow: [0.6, 0.4, -0.8] },
    },
  }, o);
}

// The box being wrapped, half its size each way, and where its middle stands on the table.
export const BOX = { x: 0.15, y: 0.11, z: 0.15, at: [0, -0.42] };
/* Wrapping a parcel, for the hands here and for the paper in props.js: unroll, one side over, crease,
   the other side, tape, one end, turn it round, the other end, ribbon, bow, a look at it, and away
   beside her for the next. No two take the same steps in quite the same time or place.
   Hands are given from the middle of the box, up from the table top; a fourth number turns the palm in, for its sides. */
const STEPS = { unroll: 6, side: 4.5, crease: 3.5, other: 5, tape: 5, end: 5, tuck: 4, round: 3, back: 5, tuck2: 4, across: 5, along: 5, bow: 9, admire: 6, away: 4, fetch: 4 };
const PARCEL = 84;
export function wrapping(t, s = 0) {
  const i = floor(t / PARCEL), hs = (k) => hash(i * 64 + k, s + 300), m = hs(0) < 0.5 ? 1 : -1, way = hs(1) < 0.5 ? 1 : -1, now = {}, names = Object.keys(STEPS);
  const lasts = names.map((n, k) => STEPS[n] * (0.7 + 0.6 * hs(k + 2))), all = lasts.reduce((a, b) => a + b, 0), when = {};
  let sum = 0; names.forEach((n, k) => { const a = sum, b = (sum += (lasts[k] / all) * PARCEL); when[n] = (f) => a + f * (b - a); now[n] = clamp((t - i * PARCEL - a) / (b - a)); });
  const part = (n, a, b) => smooth((now[n] - a) / (b - a)), T = t - i * PARCEL;
  // Paper goes up the side, then over the top; and up at the ends.
  const over = (k) => [90 * smooth(k * 1.7), 90 * smooth((k - 0.42) / 0.58)], { x: hx, y: hy, z: h } = BOX;
  const edge = (k) => { const [a, b] = over(k).map((d) => d * RAD); return [hx + h * cos(a) + hx * cos(a + b), 0, h * sin(a) + hx * sin(a + b)]; };
  const lip = (k) => [0, -hy - h * cos(k * PI / 2), h * sin(k * PI / 2)];
  const side = part('side', 0.25, 0.85), other = part('other', 0.2, 0.75), end = part('end', 0.3, 0.8), back = part('back', 0.3, 0.8), round = part('round', 0.25, 0.8);

  // The hands' day, as [when, where, a path to follow instead of a straight line]. `one` does the side
  // that goes first and `two` steadies; which of them is the left hand is up to m.
  const j = (k, by = 0.03) => (hs(k) - 0.5) * by, up = 0.03, rest = [hx + 0.05, 0.05, 0.03], fold = (k) => add(edge(k), [0.01, -0.03, up]), nip = (q) => (k) => add(lip(k), [q * 0.075, -0.01, 0.02]);
  const spin = (sense) => (k) => { const a = (k - 0.5) * PI * 0.6 * way * sense; return [cos(a) * (hx + 0.02), sin(a) * (hy + 0.03), 0.08]; };
  const hold = (q) => [q * (hx - 0.05 + j(31)), -0.02 + j(32), h + up], stroke = [hx - 0.03 + j(33), -0.09, h + up], stroked = [hx - 0.03 + j(34), 0.07, h + up];
  const seam = [0.015 + j(35), -0.05 + j(36), h + up], roll = [hx + 0.2 + j(37, 0.05), 0.1 + j(38, 0.05), up], knot = [0.035, -0.015, h + 0.045], loop = [0.085 + j(39), -0.05, h + 0.08 + j(40, 0.04)];
  const one = [
    [0, rest], [when.unroll(0.2), [0.17, -0.05, up]], [when.unroll(0.6), [0.4 + j(41), -0.05 + j(42), up]], [when.unroll(0.95), [0.34, 0.05 + j(43), up]],
    [when.side(0.25), fold(0)], [when.side(0.85), fold(1), fold], [when.crease(0.2), stroke], [when.crease(0.5), stroked], [when.crease(0.8), stroke],
    [when.other(0.2), hold(1)], [when.other(0.9), hold(1)], [when.tape(0.35), roll], [when.tape(0.5), add(roll, [0, 0, 0.03])], [when.tape(0.8), seam], [when.tape(1), add(seam, [0.03, 0.06, 0])],
    [when.end(0.3), nip(1)(0)], [when.end(0.8), nip(1)(1), nip(1)], [when.tuck(0.35), add(roll, [0, -0.02, 0])], [when.tuck(0.75), [0.02 + j(44), -hy - 0.03, 0.12]],
    [when.round(0.22), [...spin(m)(0), 1]], [when.round(0.82), [...spin(m)(1), 1], spin(m)], [when.back(0.3), nip(1)(0)], [when.back(0.8), nip(1)(1), nip(1)],
    [when.tuck2(0.35), roll], [when.tuck2(0.75), [0.02 + j(45), -hy - 0.03, 0.12]], [when.across(0.35), [0.05, 0, h + 0.2]], [when.across(0.8), [hx + 0.03, 0, 0.05, 1]],
    [when.along(0.3), [0.03, -0.02, h + 0.16]], [when.along(0.8), [0.03, -hy - 0.035, 0.06]], [when.bow(0.1), knot], [when.bow(0.25), loop], [when.bow(0.4), knot], [when.bow(0.55), add(loop, [0.02, 0.03, -0.02])],
    [when.bow(0.68), knot], [when.bow(0.85), [0.12, -0.03, h + 0.07]], [when.admire(0.15), [hx + 0.04, 0.05, 0.05, 1]], [when.admire(0.5), [hx + 0.03 + j(46), 0.02, 0.07, 1]],
    [when.admire(0.65), [0.05, -0.02, h + 0.06]], [when.admire(0.95), [hx + 0.03, 0, 0.07, 1]],
  ];
  const two = [
    [0, rest], [when.unroll(0.2), [0.17, -0.02, up]], [when.unroll(0.6), [0.41 + j(47), -0.02 + j(48), up]], [when.unroll(1), hold(1)], [when.side(1), hold(1)], [when.crease(1), hold(1)],
    [when.other(0.2), fold(0)], [when.other(0.75), fold(1), fold], [when.other(1), [0.03, 0.03, h + up]], [when.tape(0.9), [0.03, 0.03, h + up]],
    [when.end(0.3), nip(1)(0)], [when.end(0.8), nip(1)(1), nip(1)], [when.tuck(0.8), [0.075, -hy - 0.012, h - 0.01]],
    [when.round(0.22), [...spin(-m)(0), 1]], [when.round(0.82), [...spin(-m)(1), 1], spin(-m)], [when.back(0.3), nip(1)(0)], [when.back(0.8), nip(1)(1), nip(1)], [when.tuck2(0.8), [0.075, -hy - 0.012, h - 0.01]],
    [when.across(0.35), [0.05, 0, h + 0.2]], [when.across(0.8), [hx + 0.03, 0, 0.05, 1]], [when.along(0.3), [0.03, 0.05, h + 0.16]], [when.along(0.8), [0.03, 0.05, h + up]],
    [when.bow(0.1), knot], [when.bow(0.27), add(loop, [0.02, 0, 0.02])], [when.bow(0.4), knot], [when.bow(0.57), loop], [when.bow(0.68), knot], [when.bow(0.85), [0.12, -0.03, h + 0.07]],
    [when.admire(0.15), [hx + 0.04, 0.04, 0.06, 1]], [when.admire(0.95), [hx + 0.03, 0, 0.07, 1]],
  ];
  // It goes away held by the bow in the left hand, down beside her, and the next box comes up the same way.
  const bow = [0, 0, h + 0.05], clear = [0.36, 0.28, h + 0.24], below = [0.44, 0.36, -0.28], put = { L: [[when.away(0.25), bow], [when.away(0.6), clear], [when.away(0.95), below], [when.fetch(0.12), below], [when.fetch(0.45), clear], [when.fetch(0.8), bow], [PARCEL, rest]] };
  put.R = [[when.away(0.3), [hx + 0.05, 0.08, 0.04]], [when.fetch(0.5), [hx + 0.06, 0.06, 0.04]], [PARCEL, rest]];
  const flip = (v) => [-v[0], ...v.slice(1)], mine = { [m > 0 ? 'L' : 'R']: one, [m > 0 ? 'R' : 'L']: two };
  const out = { L: follow([...mine.L, ...put.L], T), R: flip(follow([...mine.R, ...put.R], T)) };
  const gone = T > when.away(0.25) && T < when.fetch(0.8), fresh = T >= when.fetch(0) + 0.06 * (when.fetch(1) - when.fetch(0));
  const done = (v) => (fresh ? 0 : v);
  return {
    ...out, shift: gone ? add(bow, times(out.L, -1)).map((x) => -x) : [0, 0, 0], away: part('away', 0.25, 0.9) * (1 - part('fetch', 0.1, 0.8)), admire: held(now.admire < 1 ? now.admire : 0),
    // How far on the paper is: rolled out, each side and end folded, turned round, ribbons, bow
    paper: {
      out: done(part('unroll', 0.2, 0.62)), left: over(done(m > 0 ? side : other)), right: over(done(m > 0 ? other : side)), near: 90 * done(end), far: 90 * done(back), round: 180 * way * done(round),
      across: done(part('across', 0.35, 0.8)), along: done(part('along', 0.3, 0.85)), bow: done(part('bow', 0.35, 0.8)),
    },
  };
}
// Along a list of [when, where, path], resting a moment at each.
function follow(keys, t) {
  let k = 0; while (k < keys.length - 2 && t > keys[k + 1][0]) k++;
  const [a, p] = keys[k], [b, q, path] = keys[k + 1], e = smooth((t - a) / (b - a));
  return [...(path ? path(e) : mix3(p.slice(0, 3), q, e)), mix(p[3] ?? 0, q[3] ?? 0, e)];
}
function wrap(t, o = {}) {
  const s = o.seed ?? 0, top = o.top ?? 0.84, p = upright(t, s, { every: 9, lean: 14 }), w = wrapping(t, s), look = span(moment(t, 28, 4, s + 301), 0, 0.15, 0.85, 1) * (1 - w.away);
  const hand = (n) => {
    // Flat to the table and the top of the box, palms in when they are at its sides.
    const v = w[n], q = SIDES[n], hang = n === 'L' ? w.away : 0, wide = min(0.9, 3 * softly(v[0] * q - 0.12, 0.08)); // a hand reaching out to the side points that way
    const flat = { at: add([v[0] + BOX.at[0], v[1] + BOX.at[1], v[2] + top], [0.006 * drift(t * 1.1, s + 302 + q), 0.006 * drift(t * 0.9, s + 304 + q), 0]), dir: [(wide - 0.62) * q, -0.75, -0.2], palm: [-0.4 * q, 0.05, -1], curl: 34 + 6 * drift(t * 1.2, s + 306 + q), elbow: [0.5 * q, 0.5, -0.8] };
    return toward(toward(flat, { ...flat, dir: [-0.35 * q, -0.92, -0.1], palm: [-1, 0.1 * q, -0.3].map((x, i) => (i ? x : x * q)) }, v[3]), { ...flat, dir: [-0.05, -0.35, -1], palm: [-1, -0.2, 0], curl: 76, elbow: [0.5, 1, 0.1] }, hang);
  };
  const mid = 0.5 * (w.L[0] + w.R[0]);
  return solve({
    ...p, spine: add(p.spine, [3 + 4 * w.away, 13 * w.away, 14 * mid + 14 * w.away]), chest: add(p.chest, [2 - 4 * w.admire, 9 * w.away, 14 * mid + 8 * w.away]), tilt: 5 * drift(t * 0.2, s + 4) + 9 * w.admire,
    look: mix3(mix3([mid, BOX.at[1], top + 0.1], [w.L[0], w.L[1] + BOX.at[1] - 0.1, top + w.L[2]], w.away), [0.9, -2, 1.3], look), arms: { L: hand('L'), R: hand('R') },
  }, o);
}

// --- small acts: what people do with their hands between one thing and the next --------------------------
// The sim puts whoever is at a seat in it. For something done standing there, this gives back the step it took.
const inFront = (pose, always) => (t, o = {}) => { const out = pose(t, o); return always || o.seat ? { ...out, root: add(out.root, [0, -0.5, 0]) } : out; };
// Going from one place to another now and then: which two, and how far along
const hop = (t, every, s, takes = 0.7) => { const x = t / every, i = floor(x); return [i, smooth(((x - i - 0.55 * hash(i, s + 0.3)) * every) / takes)]; };
// A number from 0 to 1 that changes to another every so often: something is always on the move, if only a little
const fidget = (t, every, s, takes) => { const [i, k] = hop(t, every, s, takes); return mix(hash(i - 1, s + 0.5), hash(i, s + 0.5), k); };
// What is carried, held somewhere else: further out, up or down
const moved = (arms, by) => Object.fromEntries(Object.entries(arms).map(([n, a]) => [n, a.on ? a : { ...a, at: add(a.at, by) }]));
// Asleep on something too short to lie down on, like a window seat: knees drawn up, and all of it further along, for a spot near the head end.
function curl(t, o = {}) {
  const a = sleep(t, o), [x, y, z] = a['thigh.R'], [i, j, k] = a['shin.R'];
  return { ...a, root: add(a.root, [0.34, 0, 0]), 'thigh.R': [x - 20, y, z], 'shin.R': [i + 26, j, k] };
}
// The arms for whatever that is; a book and a plate are only ever held still, so they are not in LOADS.
const HELD = {
  book: (t) => ({ L: { at: add([0.1, -0.3, 1.09], steady(t, 5)), dir: [-0.42, -0.72, 0.42], palm: [-0.45, 0.3, 0.8], curl: 30, elbow: [0.7, 0.3, -1] } }),
  plate: (t) => ({ L: { at: add([0.12, -0.32, 1.06], steady(t, 5)), dir: [-0.41, -0.88, 0.0], palm: [-0.2, 0.0, 0.98], curl: 30, elbow: [0.6, 0.4, -0.9] } }),
};
const armsFor = (o, t) => LOADS[o.carry]?.(t, 0) ?? HELD[o.carry]?.(t) ?? {};
// Something done once, on getting there: up from a to b seconds, and down again from c to d
const once = (t, a, b, c = 1e9, d = 2e9) => smooth((t - a) / (b - a)) * (1 - smooth((t - c) / (d - c)));

/* Two hands with small things to do on a table or worktop: one is picked up here and put down there, turned
   about, squared with its neighbour; then both go flat and smooth it all out from the middle. */
function handiwork(t, s, top, out = 0) {
  const u = moment(t, 13, 4.4, s + 310), flat = span(u, 0, 0.16, 0.84, 1), wipe = 0.5 - 0.5 * cos(TAU * 2 * clamp((u - 0.16) / 0.68));
  const hand = (n, q, every) => {
    const [i, k] = hop(t, every, s + 311 + q), spot = (j) => [q * (0.075 + 0.2 * hash(j, s + 313 + q)), -0.32 - 0.16 * hash(j, s + 315 + q) - out], [x, y] = mix3(spot(i - 1), spot(i), k), fuss = drift(t * 1.7, s + 317 + q);
    const own = { at: [x + 0.008 * fuss, y + 0.008 * drift(t * 1.4, s + 319 + q), top + 0.052 + 0.085 * bump(k)], dir: [(-0.5 + 0.25 * fuss) * q, -0.78, -0.34], palm: [-0.45 * q, 0.05, -1], curl: 44 + 11 * fuss - 14 * bump(k), elbow: [0.55 * q, 0.5, -0.8] };
    return toward(own, { ...own, at: [q * (0.07 + 0.17 * wipe), -0.4 - out, top + 0.034], dir: [-0.3 * q, -0.95, -0.06], palm: [0, 0.03, -1], curl: 12, spread: 0.5 }, flat, [0, 0, 0.02]);
  };
  const L = hand('L', 1, 2.3), R = hand('R', -1, 1.9), [l, r] = [L, R].map((a) => mix3(a.a.at, a.b.at, a.k)), eye = 0.5 + 0.35 * drift(t * 0.6, s + 321);
  return { arms: { L, R }, look: [mix(l[0], r[0], eye), mix(l[1], r[1], eye), top] };
}
const glance = (t, s, every, lasts) => span(moment(t, every, lasts, s), 0, 0.14, 0.86, 1);
// Standing at it. The lower it is the further they bend.
function busy(t, o = {}) {
  const s = o.seed ?? 0, top = o.top ?? 0.9, low = max(0, 0.9 - top), p = upright(t, s, { every: 11, amount: 0.9, lean: 9 + 118 * low }), { arms, look } = handiwork(t, s, top), up = glance(t, s + 322, 23, 4);
  return solve({
    ...p, root: add(p.root, [0, 0.17 * low, -0.45 * low]), arms, look: mix3(look, [1.1 * (hash(floor(t / 23), s + 323) - 0.5), -2, 1.35], up), tilt: 4 * drift(t * 0.2, s + 4),
    spine: add(p.spine, [2 - 4 * up, 0, 16 * look[0]]), chest: add(p.chest, [2 - 3 * up, 0, 16 * look[0]]),
  }, o);
}
// The same sitting down
function tinker(t, o = {}) {
  const s = o.seed ?? 0, seat = o.seat ?? 0.45, top = o.top ?? 0.74, p = chair(t, s, seat, { lean: 5, every: 19 }), { arms, look } = handiwork(t, s, top, 0.02), up = glance(t, s + 324, 21, 4);
  return solve({
    ...p, arms, look: mix3(look, [1.6 * (hash(floor(t / 21), s + 325) - 0.5), -2, 1.15], up), tilt: 4 * drift(t * 0.2, s + 4),
    spine: add(p.spine, [10 - 5 * up, 0, 14 * look[0]]), chest: add(p.chest, [7 - 4 * up, 0, 14 * look[0]]), legs: { L: { at: [0.1, -0.3], out: 6 }, R: { at: [-0.11, -0.22], out: 9, pitch: 16 } },
  }, o);
}

// Dough: folded back over itself with the fingers, then pushed away with the heels of both hands and the weight of the back.
function knead(t, o = {}) {
  const s = o.seed ?? 0, top = o.top ?? 0.9, x = t * 0.72 + 0.28 * drift(t * 0.23, s + 330), i = floor(x), f = x - i, rest = max(glance(t, s + 331, 26, 5), glance(t, s + 332, 17, 2.6)), work = 1 - rest;
  const push = smooth(f / 0.42) * (1 - smooth((f - 0.52) / 0.4)) * work, lift = bump((f - 0.55) / 0.45) * work, [j, k] = hop(t, 5.2, s + 333, 0.9), way = 0.22 * mix(hash(j - 1, s + 334) - 0.5, hash(j, s + 334) - 0.5, k);
  const p = upright(t, s, { every: 15, amount: 0.5, lean: 13 + 9 * push }), hand = (q) => ({
    at: [q * (0.062 + 0.012 * drift(t, s + 335 + q)) + way * push, -0.335 - 0.13 * push + 0.03 * lift + 0.015 * q * way, top + 0.075 - 0.018 * push + 0.05 * lift],
    dir: [-0.28 * q, -0.9, 0.12 + 0.2 * push - 0.35 * lift], palm: [-0.1 * q, -0.15 - 0.2 * push, -1], curl: 26 + 40 * lift, elbow: [0.6 * q, 0.6 - 0.4 * push, -0.7] });
  return solve({
    ...p, root: add(p.root, [0, 0.03 - 0.045 * push, -0.008 * push]), arms: { L: hand(1), R: hand(-1) }, tilt: 3 * drift(t * 0.18, s + 4),
    look: mix3([way, -0.42, top], [1.3 * (hash(floor(t / 26), s + 336) - 0.5), -1.8, 1.35], glance(t, s + 331, 26, 5)), chest: add(p.chest, [3 * push, 0, 25 * way * push]),
  }, o);
}

/* Holding something out to someone, for as long as it takes them. It is lifted from the chest, offered at arm's length
   to their hands, looked at, looked up from; now and then drawn back an inch and offered again. With both `seat` and `top`
   they stay in the chair to do it, and it goes out over the table. */
function give(t, o = {}) {
  const s = o.seed ?? 0, u = moment(t, 9, 3.4, s + 340), back = held(u), k = once(t, 0.1, 1.2) * (1 - 0.55 * back), seated = o.seat && o.top, dz = seated ? o.top - 0.87 : o.carry === 'case-open' ? -0.2 : 0, p = seated ? chair(t, s, o.seat, { lean: 2 + 3 * k, every: 19 }) : upright(t, s, { every: 10, amount: 0.7, lean: 2 + 7 * k }), down = choice(t, 3.4, s + 341, 0.42, 0.6);
  const open = { R: { at: [-0.12, -0.3, 1.02], dir: [0.1, -0.98, 0.1], palm: [0.25, 0.1, 0.97], curl: 20, spread: 0.4, elbow: [-0.5, 0.5, -0.8] } }, own = o.carry === 'candle' ? {} : armsFor(o, t), mine = !own.L && !own.R || own.R?.on ? open : own;
  return solve({
    ...p, arms: { L: idle(t, 'L', s + 342), ...(seated ? { L: { at: [0.15, -0.28, o.top + 0.04], dir: [-0.6, -0.78, -0.12], palm: [-0.1, 0.05, -1], curl: 34, elbow: [0.5, 0.4, -0.9] } } : {}), ...moved(mine, [0, -0.2 * k, 0.07 * k + dz]) }, tilt: 5 * back + 2 * drift(t * 0.2, s + 4),
    look: mix3([0.1 * drift(t * 0.5, s + 343), -1.2, seated ? 1.1 : 1.52], [0, -0.52, 1.08 + dz], down), chest: add(p.chest, [2 * k, 0, mine.L && mine.R ? 0 : (mine.L ? -7 : 7) * k]),
  }, o);
}

/* Something off a hook by the door at the height of the eyes: a hand goes up to it, closes, lifts it clear, and brings it
   down to be looked at. Then they stand there with it. */
function take(t, o = {}) {
  const s = o.seed ?? 0, p = upright(t, s, { every: 9, amount: 0.7 }), up = once(t, 0.15, 1.15, 1.9, 3.1), clear = once(t, 1.45, 1.9), shut = once(t, 1.05, 1.4), mull = glance(t, s + 350, 19, 7);
  const own = LOADS[o.carry]?.(t, 0), kept = own?.R && !own.R.on && !own.L ? own.R : LOADS.key(t, 0).R, look = [0.03, -0.36, 1.12];
  const hook = { at: [-0.1, -0.44, 1.5 + 0.045 * clear], dir: [0.2, -0.75, 0.5], palm: [0.45, -0.1, -0.85], curl: 26 + 52 * shut, elbow: [-0.7, 0.4, -0.7] };
  return solve({
    ...p, spine: add(p.spine, [3 * up, 0, 0]), chest: add(p.chest, [2 * up + 4 * (1 - up) * (1 - mull), 0, 5 * up]), tilt: 3 * drift(t * 0.2, s + 4),
    look: mix3(mix3(look, [0.3 * drift(t * 0.4, s + 351), -2, 1.35], mull * (1 - up)), [-0.05, -0.5, 1.52], up),
    arms: { L: idle(t, 'L', s + 352), R: toward({ ...kept, at: add(kept.at, [0.03 * drift(t * 0.5, s + 353), 0, 0.03 * drift(t * 0.37, s + 354) - 0.06 * mull]) }, hook, up, [0, -0.03, 0]) },
  }, o);
}

// Reading something on their feet: held up, eyes along the lines, lowered to think, and gone back to.
function peruse(t, o = {}) {
  const s = o.seed ?? 0, p = upright(t, s, { every: 13 }), away = glance(t, s + 360, 17, 4.5), near = shift(t, 11, s + 361, 1.2) - 0.5, x = t / 2.5 + 0.35 * drift(t * 0.2, s + 362), line = min(1, frac(x) / 0.86) * (1 - smooth((frac(x) - 0.86) / 0.14));
  const own = armsFor(o, t), arms = moved((own.L || own.R) && !own.R?.on ? own : LOADS.letter(t, 0), [0, 0.02 * near, 0.05 + 0.03 * near - 0.11 * away]);
  return solve({
    ...p, chest: add(p.chest, [5 - 4 * away, 0, 0]), tilt: 3 + 3 * drift(t * 0.14, s + 4), arms: { [arms.L ? 'R' : 'L']: arms.L ? { ...idle(t, 'R', s + 364) } : RIBS, ...arms },
    look: mix3([0.05 * (0.5 - line), -0.33, 1.16 - 0.03 * frac(t / 37)], [0.9 * (hash(floor(t / 17), s + 363) - 0.4), -2.4, 1.3], away),
  }, o);
}

// Eating on their feet: whatever it is in is held up under the chin, so the fork has no way to go and nothing is spilt.
function graze(t, o = {}) {
  const s = o.seed ?? 0, p = upright(t, s, { every: 9, amount: 0.9 }), u = moment(t, 6.5, 4.2, s + 550, 0.88), up = span(u, 0.24, 0.48, 0.62, 0.86), dig = span(u, 0, 0.12, 0.2, 0.32), away = glance(t, s + 551, 12, 6) * (1 - 0.8 * up);
  const chew = softly(drift(t * 0.3, s + 552) + 0.45, 0.1) * 1.1 * sin(t * 8.1) * (1 - up), low = 0.05 * away, dish = { at: [0.07, -0.29, 1.13 - low + 0.02 * up], dir: [-0.6, -0.78, 0.05], palm: [-0.1, 0.05, 1], curl: 34, elbow: [0.5, 0.4, -1] };
  return solve({
    ...p, spine: add(p.spine, [2 * up, 0, 0]), chest: add(p.chest, [3 + 3 * up - 3 * away, 0, 0]), tilt: 2 * drift(t * 0.2, s + 4),
    look: add(mix3([0, -0.36, 1.16], [1.6 * (hash(floor(t / 12), s + 553) - 0.5), -2.2, 1.35], away), [0, 0, 0.012 * chew]),
    arms: {
      L: dish, R: toward({ at: [-0.09 + 0.03 * dig, -0.31 + 0.01 * drift(t * 1.3, s + 554), 1.285 - low - 0.02 * dig], dir: [0.6, -0.65, -0.3], palm: [0.5, 0.1, -0.8], curl: 70, elbow: [-0.7, 0.3, -0.8] }, { on: 'head', at: [-0.105, -0.17, 1.47], dir: [0.86, 0.02, 0.32], palm: [0.1, 0.95, -0.2], curl: 70, elbow: [-0.7, 0.3, -0.8] }, up),
    },
  }, o);
}

// Over the table to something on the far side of it: one hand on the edge takes the weight, the other goes out, does it, and comes home.
function across(t, o = {}) {
  const s = o.seed ?? 0, seat = o.seat ?? 0.45, top = o.top ?? 0.74, p = chair(t, s, seat, { lean: 3, every: 21 }), u = moment(t, 9.5, 6.4, s + 370), out = max(span(u, 0, 0.2, 0.78, 1), once(t, 0.2, 1.4, 5, 6.4)), [i, k] = hop(t, 2.1, s + 371, 0.8);
  const spot = (j) => [0.34 * (hash(j, s + 372) - 0.5), -0.68 - 0.08 * hash(j, s + 373)], [x, y] = mix3(spot(i - 1), spot(i), k), flame = o.carry === 'candle', h = top + (flame ? 0.17 : 0.075);
  const hold = flame ? LOADS.candle(t, 0).R : { dir: [0.18, -0.95, -0.2], palm: [0.25, 0.05, -1], curl: 46 + 9 * drift(t * 1.6, s + 374) };
  return solve({
    ...p, pelvis: add(p.pelvis, [15 * out, 0, 0]), spine: add(p.spine, [5 + 13 * out, 0, 8 * out]), chest: add(p.chest, [5 + 7 * out, 0, 12 * out]), look: mix3([0.02, -0.5, top], [x, y, top + 0.05], out), tilt: 3 * drift(t * 0.2, s + 4),
    legs: { L: { at: [0.11, -0.3], out: 7 }, R: { at: [-0.12, -0.14], out: 9, pitch: 22 } },
    arms: {
      L: { at: [0.23, -0.3 - 0.03 * out, top + 0.036], dir: [-0.55, -0.82, -0.08], palm: [0, 0.05, -1], curl: 16, spread: 0.5, elbow: [0.7, 0.5, -0.6] },
      R: toward({ ...hold, at: [-0.13, -0.34, h], elbow: [-0.6, 0.4, -0.8] }, { ...hold, at: [x, y, h + 0.03 * bump(k)], elbow: [-0.7, 0.1, -0.6] }, out, [0, 0, 0.035]),
    },
  }, o);
}

/* At a list on the wall. With a pen: up to the line, along it, and that is that one done. Then, as without one,
   a finger goes down what is left, stopping at each. */
function tick(t, o = {}) {
  const s = o.seed ?? 0, pen = o.carry === 'pen', p = upright(t, s, { every: 13, amount: 0.7, lean: 2 }), strike = pen ? once(t, 0.2, 1.1, 2.9, 3.9) : 0, u = moment(t, 16, 9.5, s + 380), run = span(u, 0, 0.12, 0.86, 1) * (pen ? once(t, 4, 5) : 1);
  const [i, k] = hop(t, 1.9, s + 381, 0.45), line = (j) => 1.5 - 0.052 * ((((j % 7) + 7) % 7)), z = mix(line(i - 1), line(i), k), along = smooth((t - 1.35) / 0.9), hand = pen ? { dir: [0.62, -0.73, 0.22], palm: [0.72, -0.3, -0.59], curl: 52, elbow: [-0.6, 0.35, -0.9] } : { dir: [0.16, -0.64, 0.74], palm: [0.32, -0.55, -0.75], curl: 12, each: [0, 52, 58, 56], elbow: [-0.6, 0.35, -0.9] };
  const own = pen ? { ...LOADS.key(t, 0).R, curl: 60 } : idle(t, 'R', s + 382), y = pen ? -0.415 : -0.4;
  const at = toward(toward(own, { ...hand, at: [-0.05 + 0.012 * drift(t * 1.2, s + 383), y, z] }, run, [0, -0.05, 0]), { ...hand, at: [0.055 - 0.15 * along, y + 0.012 * once(t, 2.3, 2.6), 1.42] }, strike, [0, -0.02, 0]);
  return solve({
    ...p, look: mix3([0.02, -0.5, 1.36], [0, -0.5, z], run), chest: add(p.chest, [2, 0, 3 * run]), tilt: 4 * drift(t * 0.15, s + 4) + 3, arms: { L: toward({ ...HIP, at: [0.152, -0.055, 0.985], dir: [-0.55, -0.75, -0.45], palm: [-0.72, 0.5, 0.05], elbow: [1, 0.45, 0.1] }, RIBS, choice(t, 15, s + 384, 0.5, 1.2), [0.03, -0.06, 0]), R: at },
  }, o);
}

// Both hands up a pole, and the end of it into the ceiling: once, twice, three times. Then a face turned up, waiting for an answer.
function thump(t, o = {}) {
  const s = o.seed ?? 0, p = upright(t, s, { every: 12, amount: 0.5, lean: -3 }), n = floor(t / 24), T = t - n * 24, due = n && hash(n, s + 390) < 0.4 ? 9 : n ? 1e9 : 0.9, blow = [0, 0.95, 1.95].reduce((a, d) => a + bump((T - due - d) / 0.72), 0), up = p.b * 0.004 + 0.13 * blow;
  const sag = 0.06 * smooth((T - due - 5) / 3) * (1 - smooth((T - 21) / 2.5)), z = 1.3 + up - sag, lean = 0.02 * drift(t * 0.4, s + 391);
  return solve({
    ...p, root: add(p.root, [0, 0.01, -0.016 + 0.014 * blow]), spine: add(p.spine, [-3, 0, 0]), chest: add(p.chest, [-4 - 3 * blow, 0, 0]), look: [0.1 + 0.2 * drift(t * 0.3, s + 392), -0.85, 2.5], tilt: 5 * drift(t * 0.2, s + 393),
    arms: {
      L: ROUND([0.0 + lean, -0.32, z + 0.17], [-0.55, -0.62, 0.45], [-0.8, 0.55, 0.1], 0.013, 84, [0.8, 0.1, -0.6]),
      R: ROUND([0.0 - lean, -0.3, z - 0.19], [0.5, -0.8, 0.2], [0.85, 0.5, 0], 0.013, 84, [-0.7, 0.4, -0.7]),
    },
  }, o);
}

// Curtains: both arms up and wide, a handful of cloth in each, and across until they meet; a tug at the join, and a moment with the hands still in them.
// With a violin in the left hand the right one does it alone: first one curtain, then the other.
function curtains(t, o = {}) {
  const s = o.seed ?? 0, p = upright(t, s, { every: 10, amount: 0.5 }), up = once(t, 0, 1.1), shut = once(t, 1.4, 2.9), down = once(t, 3.8, 5.2), tug = bump((t - 3.05) / 0.55), k = up * (1 - down), stay = glance(t, s + 400, 17, 6) * down;
  const cloth = (q) => ({ at: [q * mix(0.43, 0.06, shut), -0.36 - 0.05 * bump(shut), 1.62 - 0.05 * shut - 0.035 * tug + 0.006 * drift(t, s + 401 + q)], dir: [-0.1 * q, -0.55, 0.8], palm: [-0.55 * q, -0.45, -0.5], curl: 20 + 58 * once(t, 0.9, 1.3), elbow: [0.85 * q, 0.15, -0.6] });
  const hem = (q) => ({ at: [q * 0.065, -0.36, 1.2 - 0.04 * drift(t * 0.3, s + 403)], dir: [-0.3 * q, -0.6, 0.65], palm: [-0.7 * q, -0.3, -0.4], curl: 62, elbow: [0.6 * q, 0.3, -0.9] });
  if (o.carry === 'violin') {
    const over = once(t, 2.3, 3.2), back = once(t, 3.4, 4.5), x = mix(mix(mix(-0.42, 0.0, once(t, 1.1, 2.2)), 0.2, over), 0.0, back), done = once(t, 4.7, 6), one = cloth(-1), go = up * (1 - done), face = smooth((x + 0.05) / 0.2);
    return solve({
      ...p, chest: add(p.chest, [-2 * go, 0, 14 * x * go]), spine: add(p.spine, [0, 0, 12 * x * go]), look: mix3([0.1 * drift(t * 0.3, s + 405), -0.7, 1.15], [x, -0.8, 1.6], go),
      arms: { L: rest(t, o, true).L, R: toward(toward(idle(t, 'R', s + 403), hem(-1), once(t, 3.8, 4.6, 6.4, 8), [0, -0.05, 0]), { ...one, at: [x, -0.37 - 0.05 * bump(over), 1.58], dir: mix3(one.dir, [0.25, -0.75, 0.55], face), palm: mix3(one.palm, [0.2, -0.6, -0.7], face) }, go, [-0.05, -0.06, 0]) },
    }, o);
  }
  const arm = (n, q) => toward(toward(idle(t, n, s + 404 + q), hem(q), max(stay, once(t, 3.4, 4.2, 6.5, 8.5)), [0, -0.05, 0]), cloth(q), k, [0.05 * q, -0.06, 0]);
  return solve({ ...p, chest: add(p.chest, [-3 * k + 3 * stay, 0, 0]), look: mix3([0.1 * drift(t * 0.3, s + 405), -0.7, 1.15], [0, -0.8, 1.7], k), arms: { L: arm('L', 1), R: arm('R', -1) } }, o);
}

/* A string over a window sill, drawn in hand over hand: one pulls while the other goes out for more, and between times
   it is held still, or felt for a tug. Sitting, the window is at their left. */
function haul(t, o = {}) {
  const s = o.seed ?? 0, seated = !!o.seat, rest = glance(t, s + 410, 12, 4.4), pace = t * 0.62 + 0.25 * drift(t * 0.3, s + 411), dz = seated ? o.seat - 0.42 : 0, p = seated ? chair(t, s, o.seat, { lean: -4, every: 23 }) : upright(t, s, { every: 11, amount: 0.6, lean: 7 });
  const pull = (q) => {
    const f = frac(pace + (q > 0 ? 0 : 0.5)), home = f < 0.56 ? smooth(f / 0.56) : 1 - smooth((f - 0.56) / 0.44), over = f > 0.56 ? bump((f - 0.56) / 0.44) : 0, k = mix(home, q > 0 ? 0.25 : 0.7, rest), curl = 82 - 50 * over * (1 - rest);
    // Out over the sill and in to the chest
    const from = seated ? [q > 0 ? 0.48 : 0.29, q > 0 ? -0.18 : -0.24, 0.76 + dz] : [0.02 * q, -0.53, 1.03], to = seated ? [0.15, -0.28 - 0.02 * q, 0.83 + dz] : [0.045 * q, -0.27, 1.17], at = add(mix3(from, to, k), seated ? [0, -0.02 * over, 0.07 * over] : [0.02 * q * over, 0, 0.07 * over]);
    return { at, curl, dir: seated ? (q > 0 ? [0.55, -0.75, 0.05] : [0.88, -0.35, 0.05]) : [-0.45 * q, -0.85, 0.1], palm: seated ? [0.3, 0.1, -0.95] : [-0.35 * q, 0.1, -0.93], elbow: seated ? [q > 0 ? 0.35 : -0.5, 0.5, -0.8] : [0.6 * q, 0.45, -0.8] };
  };
  const look = seated ? mix3([0.6, -0.3, 0.7 + dz], [1.1, -0.4, 0.3 + dz], 1 - 0.7 * rest) : mix3([0.05, -0.62, 0.95], [0.1, -0.95, 0.45], 1 - 0.7 * rest), sway = drift(t * 0.7, s + 412);
  return solve({
    ...p, look, tilt: 4 * drift(t * 0.2, s + 4), arms: { L: pull(1), R: pull(-1) }, ...(seated ? { legs: SEATED } : {}),
    spine: add(p.spine, seated ? [3, -4, 16 + 2 * sway] : [2 + 1.5 * sway, 0, 0]), chest: add(p.chest, seated ? [3, -3, 16 + 2 * sway] : [3, 0, 3 * sway]),
  }, o);
}

/* A string that hangs down outside the glass, with something on the end of it: caught and undone at the height of the
   eyes, read or turned over in both hands, tied on again, and two tugs. Then a look up after it. */
function string(t, o = {}) {
  const s = o.seed ?? 0, n = floor(t / 47), T = t - n * 47, late = n ? 10 * hash(n, s + 420) : 0, long = 9 * hash(n, s + 422), at = (a) => a + late + (a > 6 ? long : 0);
  const reachUp = once(T, 0.1 + 0.6 * late, 1.2 + 0.6 * late, at(5.5), at(5.5) + 1.3), tie = once(T, at(17), at(17) + 1.3, at(23.5), at(23.5) + 1.4), up = max(reachUp, tie), tug = bump((T - at(22)) / 0.45) + bump((T - at(22) - 0.6) / 0.45), after = once(T, at(23.5), at(23.5) + 0.8, 45.8, 46.9), p = upright(t, s, { every: 14, amount: 0.7, lean: 3 * up });
  const fuss = (q) => [0.012 * drift(t * 1.9, s + 424 + q), 0.01 * drift(t * 1.6, s + 426 + q), 0.014 * drift(t * 1.7, s + 428 + q)];
  const high = (q) => ({ at: add([0.045 * q, -0.44, 1.47 + 0.05 * q - 0.05 * tug], fuss(q)), dir: [-0.4 * q, -0.6, 0.65], palm: [-0.75 * q, -0.15, -0.3], curl: 54 + 12 * drift(t * 2, s + 430 + q), elbow: [0.65 * q, 0.35, -0.8] });
  const low = (q) => { const a = LOADS.letter(t, 0)[q > 0 ? 'L' : 'R']; return { ...a, at: add(a.at, [-0.03 * q, 0, 0.02 * drift(t * 0.6, s + 432)]) }; };
  const arm = (n, q) => toward(toward(low(q), idle(t, n, s + 433 + q), once(T, at(23.5) + 0.4, at(23.5) + 1.8, 45, 46.9), [0, -0.04, 0]), high(q), up, [0, -0.04, 0]);
  return solve({
    ...p, chest: add(p.chest, [4 * (1 - up) * (1 - after), 0, 0]), arms: { L: arm('L', 1), R: arm('R', -1) }, tilt: 3 * drift(t * 0.2, s + 4),
    look: mix3(mix3([0.03 * drift(t, s + 434), -0.33, 1.14], [0, -0.5, 1.5], up), [0.1, -0.9, 2.05], after * (1 - up)),
  }, o);
}

// Bent over the edge of something deep, both arms in it to the elbow: things are turned over, moved aside, lifted for a look and put back.
function rummage(t, o = {}) {
  const s = o.seed ?? 0, top = o.top ?? 0.8, low = max(0, 0.95 - top), stop = glance(t, s + 440, 21, 4), found = held(moment(t, 14, 3.6, s + 441)) * (1 - stop), p = upright(t, s, { every: 8, amount: 0.7, lean: 31 + 72 * low - 15 * stop });
  const hand = (q, every) => {
    const [i, k] = hop(t, every, s + 442 + q, 0.55), spot = (j) => [q * (0.03 + 0.15 * hash(j, s + 444 + q)), -0.39 - 0.1 * hash(j, s + 446 + q)], [x, y] = mix3(spot(i - 1), spot(i), k), dig = bump(frac(t * 0.7 + 0.5 * q + 0.6 * drift(t * 0.35, s + 448 + q)));
    const lift = q < 0 ? found : 0, z = top - 0.09 + 0.05 * dig + 0.05 * bump(k) + 0.24 * lift + 0.1 * stop;
    return { at: [x * (1 - 0.6 * lift), mix(y, -0.38, lift), z], dir: [-0.3 * q, -0.7, -0.65 + 0.5 * lift + 0.5 * stop + 1.6 * max(0, top - 0.8)], palm: [-0.7 * q, 0.2, -0.6 + 0.5 * lift], curl: 32 + 34 * dig + 20 * lift, elbow: [0.65 * q, 0.6, -0.3] };
  };
  const L = hand(1, 2.2), R = hand(-1, 1.8), x = 0.5 * (L.at[0] + R.at[0]);
  return solve({
    ...p, root: add(p.root, [0, 0.05 + 0.2 * low, -0.03 - 0.5 * low]), arms: { L, R }, look: mix3(mix3([x, -0.46, top - 0.12], R.at, found), [1.8 * (hash(floor(t / 21), s + 449) - 0.5), -1.6, 1.3], stop), tilt: 5 * drift(t * 0.25, s + 4),
    spine: add(p.spine, [0, 0, 40 * x]), chest: add(p.chest, [0, 0, 40 * x]),
  }, o);
}

/* At a door from inside or out: a hand to the lock and the other flat on the wood. A key goes at it, misses, misses again, and is in;
   without one the handle is turned slowly, and held while they listen. */
function latch(t, o = {}) {
  const s = o.seed ?? 0, key = o.carry === 'key' || o.carry === 'keys', up = once(t, 0, 0.8), p = upright(t, s, { every: 14, amount: 0.4, lean: 6 + 3 * up }), stab = key ? [1.1, 2.1].reduce((a, d) => a + bump((t - d) / 0.8), 0) : 0, home = key ? once(t, 3.1, 3.8) : once(t, 0.8, 1.2);
  const again = held(moment(max(0, t - 5), 9, 3, s + 450)), round = (key ? once(t, 3.9, 5) : once(t, 1.6, 3)) * (1 - 0.6 * again), ear = glance(t, s + 451, 11, 5), off = key ? (1 - home) * 0.03 * drift(t * 1.9, s + 452) : 0;
  const lock = { at: [-0.1 + off, -0.375 - (key ? 0.035 * stab + 0.05 * home : 0.055), 1.05 + 0.8 * off + 0.004 * drift(t, s + 453)], dir: [0.4, -0.88, -0.05], palm: [0.45 + 0.5 * round, 0, -0.9 + 0.5 * round], curl: key ? 78 : 62, elbow: [-0.6, 0.5, -0.8 + 0.3 * round] };
  const wood = { at: [0.17, -0.44, 1.3 + 0.02 * drift(t * 0.4, s + 454)], dir: [-0.2, -0.3, 0.92], palm: [-0.05, -0.97, -0.25], curl: 10, spread: 0.6, elbow: [0.8, 0.3, -0.8] };
  return solve({
    ...p, chest: add(p.chest, [4, 0, 5]), arms: { R: toward(idle(t, 'R', s + 455), lock, up, [0, -0.06, 0]), L: toward(toward(idle(t, 'L', s + 456), { at: [0.22, -0.32, 1.08], dir: [-0.15, -0.95, 0.15], palm: [-0.75, -0.2, -0.6], curl: 24, elbow: [0.7, 0.4, -0.8] }, once(t, 0.2, 1.1)), wood, once(t, 0.7, 1.8)) },
    look: mix3([-0.08, -0.5, 1.05], [0.35, -0.7, 1.42], ear * once(t, 4, 5)), tilt: 7 * ear * once(t, 4, 5) + 2 * drift(t * 0.2, s + 4),
  }, o);
}

/* A violin that is not being played. `poise`: still up under the chin, the bow taken off the strings and hanging from the hand.
   `rest`: down at their side by the neck; with a `top`, the other hand does one small thing there first. `lap`: sitting, with it across the knees. props.js hangs it from the hands given here. */
function poise(t, o = {}) {
  const s = o.seed ?? 0, p = upright(t, s, { every: 9, amount: 1 }), along = unit(VIOLIN.along), ease = 0.09 * (fidget(t, 5, s + 460, 1.2) - 0.5), look = shift(t, 6, s + 461, 0.9);
  return solve({
    ...p, neck: [6 - 2 * look, 7 - 4 * look, 11 - 10 * look], head: [5 - 3 * look, 6 - 4 * look, 12 - 16 * look + 3 * drift(t * 0.3, s + 462)],
    arms: {
      L: { on: 'chest', at: add(add(VIOLIN.chin, times(along, 0.37)), [0.012, 0.004, -0.045]), dir: [-0.42, -0.3, 0.85], palm: [-0.7, 0.55, -0.15], curl: 50, each: times([1, 0.7, 0.4, 0], 9 * drift(t * 1.1, s + 463)), elbow: [0.05, -0.45, -1] },
      R: { at: [-0.24 + ease, -0.2 + 0.5 * ease, 0.86 + 0.012 * drift(t * 0.33, s + 464)], dir: [0.22, -0.62, -0.75], palm: [0.85, 0.1, -0.3], curl: 54, elbow: [-0.6, 0.8, -0.4] },
    },
  }, o);
}
function rest(t, o = {}, only) {
  const s = o.seed ?? 0, p = upright(t, s, { every: 11 }), down = choice(t, 9, s + 470, 0.4, 1), lift = 0.05 * choice(t, 13, s + 471, 0.4, 1.4), at = o.top ? once(t, 0.2, 1.3, 5, 6.4) : 0, arms = {
    L: { at: [0.2 + 0.006 * drift(t * 0.6, s + 472), -0.24, 1.04 + lift], dir: [-0.5, -0.82, 0.15], palm: [-0.75, 0.45, 0.1], curl: 66, elbow: [0.5, 0.7, -0.8] },
    R: { at: [-0.25, -0.14 + 0.02 * drift(t * 0.35, s + 473), 0.84 + 0.4 * lift], dir: [0.12, -0.5, -0.85], palm: [0.9, 0.05, -0.1], curl: 56, elbow: [-0.4, 1, -0.2] },
  };
  if (only) return arms;
  if (at) arms.R = toward(arms.R, { at: [-0.06 + 0.02 * drift(t * 1.6, s + 474), -0.4 + 0.02 * drift(t * 1.3, s + 475), o.top + 0.14], dir: [0.3, -0.75, -0.55], palm: [0.6, 0, -0.75], curl: 64, elbow: [-0.6, 0.5, -0.6] }, at, [0, -0.04, 0.05]);
  const bow = o.top ? 90 * max(0, 0.95 - o.top) * at : 0;
  return solve({
    ...p, look: mix3(mix3(room(t, s), [0.22, -0.4, 0.95], down), [-0.05, -0.45, (o.top ?? 1) + 0.08], at), tilt: 2 * drift(t * 0.2, s + 4), arms,
    pelvis: add(p.pelvis, [0.4 * bow, 0, 0]), spine: add(p.spine, [0.35 * bow, 0, 0]), chest: add(p.chest, [2 * down + 0.25 * bow, 0, 0]),
  }, o);
}
function lap(t, o = {}) {
  const s = o.seed ?? 0, seat = o.seat ?? 0.43, p = chair(t, s, seat, { lean: -3, every: 25 }), down = 1 - 0.85 * choice(t, 10, s + 480, 0.4, 1), feel = 1.6 * fidget(t, 5, s + 481, 1.1), dz = seat - 0.43;
  return solve({
    ...p, spine: add(p.spine, [7 * down, 0, 0]), chest: add(p.chest, [7 * down, 0, 0]), look: mix3([0.9, -2.2, 1.15], [0.1 * feel, -0.36, 0.62 + dz], down), tilt: 3 * drift(t * 0.15, s + 4), legs: { L: { at: [0.13, -0.34], out: 8 }, R: { at: [-0.13, -0.33], out: 9 } },
    arms: {
      L: { at: [0.215 + 0.006 * drift(t * 0.5, s + 482), -0.315, 0.685 + dz], dir: [-0.35, -0.85, -0.25], palm: [-0.35, 0.25, -0.9], curl: 64, each: times([1, 0.7, 0.4, 0], 10 * drift(t * 1.2, s + 483)), elbow: [0.7, 0.5, -0.6] },
      R: { at: [-0.15 + 0.05 * feel, -0.29, 0.69 + dz], dir: [0.3, -0.88, -0.2], palm: [0.2, 0.1, -1], curl: 58, elbow: [-0.7, 0.5, -0.6] },
    },
  }, o);
}

// Both sides of a coat held wide open, for someone to see there is nothing in it: one side offered, then the other, and a shrug.
function shown(t, o = {}) {
  const s = o.seed ?? 0, p = upright(t, s, { every: 7, amount: 0.8, lean: -3 }), k = once(t, 0.2, 1.4), way = (shift(t, 4.6, s + 560, 1.1) - 0.5) * 2, shrug = held(moment(t, 8, 2.2, s + 561)), slack = 0.07 * choice(t, 9, s + 562, 0.3, 1.2);
  const hand = (n, q) => toward(idle(t, n, s + 563 + q), { at: [q * (0.45 - slack + 0.05 * q * way) + 0.02 * drift(t * 0.6, s + 565 + q), -0.2, 1.1 + 0.05 * shrug - 0.5 * slack + 0.02 * drift(t * 0.5, s + 567 + q)], dir: [0.35 * q, -0.85, 0.35], palm: [-0.45 * q, -0.3, 0.8], curl: 64, elbow: [0.9 * q, 0.5, -0.6], shrug: 9 * shrug }, k, [0.03 * q, -0.08, 0]);
  return solve({ ...p, pelvis: add(p.pelvis, [0, 0, 7 * way * k]), chest: add(p.chest, [-3, 0, 9 * way * k]), look: [0.15 * drift(t * 0.4, s + 569), -2.2, mix(1.5, o.top ?? 2.4, k)], tilt: 5 * shrug + 3 * drift(t * 0.2, s + 4), arms: { L: hand('L', 1), R: hand('R', -1) } }, o);
}

// A tune with nothing to play it on: one forearm held up across the chest, and four fingers going up and down it.
function finger(t, o = {}) {
  const s = o.seed ?? 0, p = upright(t, s, { every: 8, amount: 1.1 }), beat = t * 1.6 + 0.2 * drift(t * 0.3, s + 490), note = (j) => floor(hash(j, s + 491) * 4), i = floor(beat), hit = smooth(frac(beat) / 0.42) * (1 - smooth((frac(beat) - 0.5) / 0.5)), stop = glance(t, s + 492, 15, 3.4), slide = 0.07 * (shift(t, 3.7, s + 493, 0.4) - 0.5);
  return solve({
    ...p, spine: add(p.spine, [2, 2 * sin(beat * 0.8), 0]), look: mix3([0.02, -0.3, 1.15], [0.6, -2, 1.45], stop), tilt: 5 + 4 * drift(t * 0.25, s + 4), chest: add(p.chest, [3, 0, 0]),
    arms: {
      L: { at: [-0.075, -0.3, 1.08 + 0.008 * drift(t * 0.7, s + 494)], dir: [-0.94, -0.3, 0.16], palm: [-0.15, 0.6, -0.75], curl: 30, elbow: [0.7, 0.05, -0.8] },
      R: { at: [slide - 0.01, -0.35, 1.185 + 0.01 * stop], dir: [0.84, -0.05, -0.5], palm: [-0.35, 0.25, -0.9], curl: 40, each: [0, 1, 2, 3].map((f) => (1 - stop) * ((f === note(i) ? 38 * hit : 0) - 14)), spread: 0.3, elbow: [-0.75, 0.3, -0.75] },
    },
  }, o);
}

/* Sitting on the floor against a wall 48 cm behind: down it with the back sliding, then knees up, arms over them.
   `weep` is the same with the face in the arms. A `seat` says they are down there already. */
const floored = (weep) => (t, o = {}) => {
  const s = o.seed ?? 0, b = breath(t, s), c = weep ? caught(t, s) : 0, w = drift(t * 0.13, s + 500), up = weep ? glance(t, s + 501, 38, 8) : 0, bow = weep ? 1 - up : 0.8 * choice(t, 12, s + 502, 0.35, 1.6), back = weep ? 0 : (1 - bow) * choice(t, 9, s + 503, 0.5, 1.4), rub = 0.02 * sin(t * 1.1 + 2 * drift(t * 0.3, s + 504));
  const pose = solve({
    sitting: true, b, root: [0, 0.35, -0.79], pelvis: [-12 + 7 * bow, 1.5 * w, 0], spine: [16 + 10 * bow - 6 * back + b - 2 * c, 0, 2 * w], chest: [9 + 11 * bow - 9 * back - 3 * b - 4 * c, 0, 0], tilt: 4 * w,
    ...(weep ? { neck: [15 + 9 * bow, 0, 0], head: [12 + 18 * bow - 2 * c, 3 * w, 0] } : { look: mix3(mix3([1.4 * (shift(t, 8, s + 505, 0.8) - 0.5), -2, 0.65], [0.02, -0.25, 0.2], bow), [0.3 * w, -1.6, 1.6], back) }),
    legs: { L: { at: [0.105, -0.265], out: 5, knee: [0.12, -0.5, 1] }, R: { at: [-0.1, -0.24 - 0.025 * shift(t, 23, s + 506, 1.4)], out: 7, knee: [-0.1, -0.5, 1] } },
    arms: {
      // Over the knees with one wrist held; or folded on top of them, for a face to go into
      L: toward({ shrug: 5 * c, at: [-0.035, -0.155, 0.4], dir: [-0.75, -0.55, -0.4], palm: [-0.2, 0.25, -0.95], curl: 56 + 6 * drift(t * 0.6, s + 507), elbow: [0.9, 0.3, 0.1] }, { shrug: 5 * c, at: [-0.09, 0.0, 0.47], dir: [-0.97, -0.1, -0.1], palm: [0, 0.1, -1], curl: 26, elbow: [0.9, -0.1, -0.1] }, weep ? bow : 0),
      R: toward({ shrug: 5 * c, at: [0.0 + rub, -0.19, 0.375], dir: [0.45, -0.7, -0.55], palm: [0.5, 0.3, -0.8], curl: 38 + 6 * drift(t * 0.7, s + 508), elbow: [-0.9, 0.3, 0.1] }, { shrug: 5 * c, at: [0.09 + 1.2 * rub, -0.03, 0.5], dir: [0.97, -0.1, -0.1], palm: [0, 0.1, -1], curl: 26, elbow: [-0.9, -0.1, -0.1] }, weep ? bow : 0),
    },
  }, o);
  return t >= 1.9 || o.seat ? pose : mixed(stand(t, { ...o, carry: undefined }), pose, max(1e-6, smooth(t / 1.9)));
};

/* Sitting up in a hospital bed: hips on the mattress (seat), back against the raised end, legs out straight under the covers.
   Only the left hand does things; the right one lies where it is.
     propped  resting, or with a book held up      supper  from a tray across the lap
     dial     out to the locker by the pillow      beckon  a hand held out to someone across the room: come here, show me */
function inBed(t, o, act) {
  const s = o.seed ?? 0, seat = o.seat ?? 0.44, b = breath(t, s, 0.22), w = drift(t * 0.09, s + 510), z = seat - 0.44, book = act === 'propped' && o.carry === 'book', [i, k] = hop(t, 8, s + 511, 1.6), pat = 5 * drift(t * 0.9, s + 512);
  const lie = (j) => [[0.07, -0.2, 0.66], [0.17, -0.16, 0.62], [0.02, -0.12, 0.72], [0.12, -0.27, 0.64]][floor(hash(j, s + 513) * 4)];
  const lapped = { at: add(mix3(lie(i - 1), lie(i), k), [0, 0, z + 0.05 * bump(k)]), dir: [-0.62, -0.75, -0.1], palm: [-0.15, 0.1, -1], curl: 34 + pat, elbow: [0.8, 0.5, -0.5] };
  let L = lapped, look = room(t, s, 8), p = { pelvis: [-31, 1.5 * w, 0], spine: [3 + b, 0, 2 * w], chest: [7 - 3 * b, 0, 0] }, tilt = 5 * drift(t * 0.12, s + 4);
  if (book) {
    const u = moment(t, 19, 5, s + 514), up = span(u, 0, 0.2, 0.75, 1), sink = 0.03 * shift(t, 23, s + 515, 2);
    L = { at: [0.1, -0.13 + 0.02 * up, 0.93 + z - sink - 0.07 * up], dir: [-0.42, -0.72, 0.42], palm: [-0.45, 0.3, 0.8], curl: 30, elbow: [0.7, 0.3, -1] };
    look = mix3([0.02 * drift(t * 1.4, s + 516), -0.16, 1.02 + z - sink], [0.4, -3, 1.2], up); p.chest = [12 - 3 * b, 0, 0];
  } else if (act === 'supper') {
    const u = moment(t, 9, 5.6, s + 517, 0.9), up = span(u, 0.2, 0.46, 0.62, 0.86), dip = span(u, 0, 0.12, 0.18, 0.28), chew = softly(drift(t * 0.27, s + 518) + 0.4, 0.1) * 0.014 * sin(t * 7.3) * (1 - up);
    L = toward({ at: [0.12 - 0.03 * dip, -0.3, 0.75 + z - 0.025 * dip], dir: [-0.5, -0.7, -0.3], palm: [-0.55, 0.1, -0.8], curl: 68, elbow: [0.7, 0.4, -0.8] }, { at: [0.115, 0.03, 1.01 + z], dir: [-0.86, 0.1, 0.3], palm: [-0.1, 0.95, -0.2], curl: 68, elbow: [0.7, 0.2, -0.8] }, up);
    look = add(mix3([0, -0.35, 0.7 + z], [-0.9, -1.6, 1.15], glance(t, s + 519, 15, 5) * (1 - up)), [0, 0, chew]); p.chest = [13 + 3 * up - 3 * b, 0, 0]; p.spine = [6 + 3 * up, 0, 0];
  } else if (act === 'dial') {
    const out = once(t, 0.2, 1.7, 5.4, 7), turnIt = drift(t * 1.3, s + 520);
    L = toward(lapped, { at: [0.64, 0.24, 0.69 + z], dir: [0.86, 0.35, -0.25 + 0.1 * turnIt], palm: [0.15 + 0.25 * turnIt, -0.2, -0.95], curl: 48, elbow: [0.3, 0.7, -0.8] }, out, [0.02, -0.1, 0.05]);
    look = mix3(look, [0.95, 0.2, 0.66 + z], out); p = { pelvis: [-31 + 5 * out, 4 * out, 4 * out], spine: [3 + 4 * out, 13 * out, 9 * out], chest: [7 - 3 * b, 12 * out, 13 * out] };
  } else if (act === 'beckon') {
    const out = max(once(t, 0.1, 1.2, 5, 6.3), t > 12 ? 0.8 * glance(t, s + 521, 16, 5) : 0), fold = bump((t - 1.7) / 0.9) + bump((t - 2.8) / 0.9);
    L = toward(lapped, { at: [0.14, -0.27, 1.06 + z + 0.02 * drift(t * 0.6, s + 522)], dir: [-0.05, -0.92, 0.35], palm: [-0.35, 0.25, 0.9], curl: 12 + 48 * fold, spread: 0.5, elbow: [0.6, 0.4, -0.8] }, out, [0, -0.02, 0]);
    look = mix3(look, [0.1, -3, 1.35], out); p.chest = [7 + 7 * out - 3 * b, 0, 0]; p.spine = [3 + 4 * out, 0, 0];
  }
  return {
    ...p, b, sitting: true, root: [0.004 * w, 0.05, seat - 0.8], look, tilt, arms: { L, R: { at: [-0.2, -0.13, 0.58 + z + 0.004 * b], dir: [0.18, -0.95, -0.12], palm: [0.1, 0.05, -1], curl: 42, elbow: [-0.6, 0.8, -0.3] } },
    legs: Object.fromEntries(Object.entries(SIDES).map(([n, q]) => [n, { ankle: [0.085 * q, -0.68 - 0.006 * q, seat + 0.05], pitch: -58, out: 8, knee: [0.15 * q, 0, 1] }])),
  };
}
const abed = (act) => (t, o = {}) => solve(inBed(t, o, act), o);

/* One gets the other up the pillows and holds on a moment longer than the job needs. The one in the bed (partner: 1) is
   propped(); the one on their feet starts from a chair beside it, BEDSIDE giving the bed from there. Both are given the same `pair`.
   A sway, another, and over; let down again; then the pillow and the covers are put straight, and two steps back to the chair. */
export const BEDSIDE = { at: [0.339, -1.322], turn: -2.1208, stand: [0.568, -0.74] };
function embrace(t, o = {}) {
  const s = o.pair ?? 0, sway = bump((t - 1.2) / 1.1) + bump((t - 2.5) / 1.1), heave = once(t, 3.8, 5.0, 6.4, 8.2), clasp = 1 - once(t, 9.2, 11.4), own = (o.seed ?? 0) + (o.partner ? 0.4 : 0);
  const hers = inBed(t, { ...o, seed: s + 530, carry: undefined }, 'propped'), c = cos(BEDSIDE.turn), i = sin(BEDSIDE.turn);
  hers.pelvis = add(hers.pelvis, [clasp * 7 + 3 * sway + 11 * heave, 0, 0]); hers.root = add(hers.root, [0, 0.035 * heave, 0.012 * sway + 0.035 * heave]);
  const away = once(t, 53, 54), last = once(t, 54, 55.2), gone = 0.5 * (away + last), base = mix3([...BEDSIDE.stand, 0], [0, -0.5, 0], gone), tidy = (1 - clasp) * (1 - once(t, 51, 52.6)), p = upright(t, s + 531, { every: 13, amount: 0.5 * (1 - clasp) });
  const stoop = clasp * (1 - 0.1 * sway - 0.2 * heave) + 0.62 * tidy, his = {
    ...p, root: [base[0] + p.root[0], base[1] + p.root[1] + 0.03 * stoop, -0.05 * stoop], pelvis: add(p.pelvis, [44 * stoop, 0, 0]), spine: add(p.spine, [19 * stoop, 0, 0]), chest: add(p.chest, [11 * stoop, 0, 0]),
  };
  const [H, B] = [his, hers].map((x) => skeleton({ root: x.root, pelvis: x.pelvis, spine: x.spine, chest: x.chest }, [...TRUNK, 'neck', 'head']));
  // From the bed's side of things to the chair's, and back
  const toChair = (v) => [BEDSIDE.at[0] + v.x * c - v.y * i, BEDSIDE.at[1] + v.x * i + v.y * c, v.z], toBed = (v) => { const x = v.x - BEDSIDE.at[0], y = v.y - BEDSIDE.at[1]; return [x * c + y * i, y * c - x * i, v.z]; };
  if (o.partner) {
    const neck = toBed(H.point('chest', [-0.03, 0.12, 1.33])), arm = { at: neck, dir: [-0.75, -0.55, 0.25], palm: [-0.5, 0.75, -0.1], curl: 22, elbow: [0.9, 0.3, -0.5] };
    return solve({ ...hers, look: mix3(hers.look, [-0.35, -0.6, 1.25], clasp), tilt: hers.tilt * (1 - clasp) + 13 * clasp + drift(t * 0.3, own + 542), arms: { ...hers.arms, L: toward(hers.arms.L, arm, clasp, [0.05, -0.08, 0.05]) } }, o);
  }
  const back = toChair(B.point('chest', [-0.04, 0.12, 1.2])), far = toChair(B.point('chest', [0.13, 0.1, 1.27])), fuss = (q) => [0.03 * drift(t * 0.9, s + 532 + q), 0.03 * drift(t * 0.8, s + 534 + q), 0.02 * drift(t * 1.1, s + 536 + q)];
  const [j, k] = hop(t, 6, s + 537, 1), puff = (n) => (n % 2 ? [[0.6, -1.3, 0.78], [0.3, -1.26, 0.62]] : [[0.72, -1.2, 0.7], [0.18, -1.2, 0.56]]), [pL, pR] = [0, 1].map((n) => add(mix3(puff(j - 1)[n], puff(j)[n], k), fuss(n)));
  const work = (n, q, at) => toward(idle(t, n, own + 538 + q), { at, dir: [-0.35 * q, -0.85, -0.3], palm: [-0.4 * q, 0.1, -0.9], curl: 36 + 14 * drift(t * 1.2, own + 540 + q), elbow: [0.7 * q, 0.3, -0.6] }, tidy, [0, -0.05, 0]);
  const pace = (v, n, k) => ({ at: add(mix3([BEDSIDE.stand[0], BEDSIDE.stand[1]], [0, -0.5], k), v), z: 0.12 * k * (1 - k), out: n });
  return solve({
    ...his, look: mix3(mix3([0.1, -1.6, 1.2], [0.4, -1.25, 0.75], tidy), [BEDSIDE.stand[0] - 0.35, BEDSIDE.stand[1] - 0.9, 0.95], clasp), tilt: 15 * clasp + 3 * (1 - clasp) * drift(t * 0.2, own + 541),
    legs: { L: pace([0.125, 0.0], 9, last), R: pace([-0.115, 0.07], 12, away) },
    arms: {
      L: toward(work('L', 1, pL), { at: back, dir: [-0.55, -0.8, 0.1], palm: [-0.75, 0.6, 0.1], curl: 18, elbow: [1, 0.1, -0.4] }, clasp, [0.06, 0.04, 0]),
      R: toward(work('R', -1, pR), { at: far, dir: [0.7, -0.68, 0.1], palm: [0.65, 0.7, 0.1], curl: 18, elbow: [-1, -0.05, -0.2] }, clasp, [-0.06, 0.04, 0.03]),
    },
  }, o);
}

export const POSES = {
  stand, walk, sit, read, eat, cook, wash, water, phone, call: inFront(call), dance, violin, ukulele, play, search, torch, cry, hug, kneel: inFront(kneel), reach, sleep,
  carry, knock, listen: (t, o = {}) => { const a = listen(t, o); return o.seat ? { ...a, root: add(a.root, [0, 0.17, 0]) } : a; }, write, wrap, toast, wave, window,
  ahead: inFront(stand, true), busy: inFront(busy), tinker, knead, give: (t, o = {}) => (o.top ? give : inFront(give))(t, o), take, peruse: inFront(peruse), graze: inFront(graze), across, tick, thump, curtains, haul, string, rummage: inFront(rummage), latch, poise, rest, lap, finger, shown, curl,
  slump: floored(false), weep: floored(true), propped: abed('propped'), supper: abed('supper'), dial: abed('dial'), beckon: abed('beckon'), embrace,
};

// Part of the way from one pose to another. Joints turn the short way round, and
// the feet go straight from where they were to where they will be, so they don't skate.
export function blend(a, b, k) {
  k = smooth(k);
  if (k <= 0) return a; if (k >= 1) return b;
  // Nobody goes from their feet to flat on their back in one: sit on the edge first.
  const flat = (p) => abs(p.pelvis?.[1] ?? 0) > 45;
  if (flat(a) === flat(b)) return mixed(a, b, k);
  const edge = sit(0, { seat: 0.45 }), i = flat(b) ? k : 1 - k, [up, down] = flat(b) ? [a, b] : [b, a];
  return i < 0.5 ? mixed(up, edge, smooth(i * 2)) : mixed(edge, down, smooth(i * 2 - 1));
}
// feet: where the feet have to be, if not somewhere between the two poses
function mixed(a, b, k, feet) {
  if (k <= 0 && !feet) return a;
  const out = { root: mix3(a.root ?? [0, 0, 0], b.root ?? [0, 0, 0], k) };
  for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) if (n !== 'root') out[n] = toAngles(toQuat(a[n]).slerp(toQuat(b[n]), k));
  if (!feet) {
    if (abs(a.pelvis?.[1] ?? 0) > 45 || abs(b.pelvis?.[1] ?? 0) > 45) return out;
    const A = skeleton(a, LEGS), B = skeleton(b, LEGS); feet = {};
    const knee = (S, n) => {
      const h = S.at[`thigh.${n}`], u = S.at[`foot.${n}`].clone().sub(h).normalize(), m = S.at[`shin.${n}`].clone().sub(h);
      return m.addScaledVector(u, -m.dot(u)).add(V(0, -0.03, 0)).normalize();
    };
    for (const n of ['L', 'R']) feet[n] = {
      ankle: A.at[`foot.${n}`].clone().lerp(B.at[`foot.${n}`], k), turn: A.q[`foot.${n}`].clone().slerp(B.q[`foot.${n}`], k), pole: knee(A, n).lerp(knee(B, n), k) };
  }
  plant(out, feet, true, 0);
  return out;
}
