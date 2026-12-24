// Single sounds: feet, paper, bells, the power going and coming back, and the
// small sounds of the notebook. Each is a job that returns samples.
import { Filter, TAU, blankOf, fill, noise, random, saw, sine, smooth, trim, wander } from './dsp.js';
import { body, hz, midi } from './violin.js';

// A struck thing: a sine that dies away. The first moment is eased so it never ticks.
export function* strike(out, sr, at, f, decay, amp, bend = 0) {
  const i0 = Math.round(at * sr), n = Math.min(Math.round(decay * 7 * sr), out.length - i0), die = Math.exp(-1 / (decay * sr)), settle = Math.exp(-45 / sr);
  let p = 0, e = amp, b = bend;
  for (let i = 0; i < n; i++) {
    p += (f * (1 + b)) / sr;
    out[i0 + i] += e * sine(p) * Math.min(1, (i / sr) * 900);
    e *= die;
    b *= settle;
    if ((i & 4095) === 4095) yield;
  }
}
// A puff of filtered noise with its own rise and fall
export function* puff(out, sr, at, f, q, rise, fall, amp, seed, f2 = f) {
  const flt = new Filter(sr, f, q), r = noise(seed), i0 = Math.round(at * sr), n = Math.min(Math.round((rise + fall * 6) * sr), out.length - i0);
  for (let i = 0; i < n; i++) {
    const s = i / sr;
    if (f2 !== f && !(i & 63)) flt.set(f * (f2 / f) ** Math.min(1, s / (rise + fall)));
    out[i0 + i] += amp * flt.band(r()) * (s < rise ? smooth(s / rise) : Math.exp(-(s - rise) / fall));
    if ((i & 1023) === 1023) yield;
  }
}
export const blank = blankOf;

// thumps [Hz, seconds, level]: the weight going into the floor.
// heel [Hz, sharpness, seconds, level]: the shoe itself, which is what small speakers can play.
// sole: the same for the drag of the leather or the pile giving way. toe: how much later the toe lands.
const FLOORS = {
  wood: {
    thumps: [[82, 0.042, 0.42], [131, 0.036, 0.5], [212, 0.028, 0.5], [345, 0.022, 0.42], [560, 0.015, 0.32], [910, 0.01, 0.24], [1480, 0.006, 0.16]],
    heel: [[1900, 0.7, 0.006, 1.5], [3300, 0.9, 0.0035, 0.8]], sole: [1500, 0.6, 0.03, 0.34], toe: 0.085,
  },
  stair: {
    thumps: [[96, 0.03, 0.42], [188, 0.024, 0.45], [420, 0.016, 0.36], [760, 0.011, 0.26], [1180, 0.008, 0.2], [1910, 0.005, 0.12]],
    heel: [[2300, 0.7, 0.007, 1.5], [3900, 0.9, 0.003, 0.7]], sole: [1900, 0.6, 0.026, 0.36], toe: 0.07,
  },
  tile: {
    thumps: [[105, 0.026, 0.36], [240, 0.016, 0.36], [620, 0.01, 0.26], [1350, 0.008, 0.26], [2300, 0.006, 0.18]],
    heel: [[2700, 0.8, 0.006, 1.6], [4300, 1, 0.003, 0.8]], sole: [2400, 0.6, 0.022, 0.32], toe: 0.08,
  },
  carpet: {
    thumps: [[72, 0.046, 0.42], [118, 0.036, 0.42], [205, 0.026, 0.3], [330, 0.018, 0.2]],
    heel: [[520, 0.6, 0.02, 0.8], [1250, 0.6, 0.014, 0.5]], sole: [1100, 0.5, 0.055, 0.42], toe: 0.09,
  },
};

// Packed crystals giving way: hundreds of tiny breaks, crowded at the heel and again at the toe
function* snowStep(seed, r, sr) {
  const out = blank(0.42, sr);
  for (let i = 0; i < 170; i++) {
    const toe = r() < 0.45, at = 0.02 + (toe ? 0.13 : 0) + 0.11 * r() ** 1.5;
    yield* puff(out, sr, at, 700 + 2600 * r() ** 2, 2.5, 0.0006, 0.0016 + 0.003 * r(), (0.2 + r()) * (toe ? 0.6 : 1), `c${seed}${i}`);
    if (i % 8 === 7) yield;
  }
  yield* puff(out, sr, 0.01, 260, 1, 0.02, 0.04, 2.2, `p${seed}`);
  return yield* trim(out, 0.5, sr);
}

export function* step(floor, seed, sr) {
  const r = random(`${floor}${seed}`);
  if (floor === 'snow') return yield* snowStep(seed, r, sr);
  const out = blank(0.42, sr), { thumps, heel, sole, toe } = FLOORS[floor], size = 0.93 + 0.14 * r();
  for (const [at, k] of [[0.004, 1], [0.004 + toe * (0.85 + 0.3 * r()), 0.32 + 0.16 * r()]]) {
    for (const [f, d, a] of thumps) yield* strike(out, sr, at, f * size * (0.97 + 0.06 * r()), d, a * k * (0.75 + 0.5 * r()), 0.12);
    for (const [f, q, d, a] of heel) yield* puff(out, sr, at, f * size * (0.9 + 0.2 * r()), q, 0.0012, d, a * k * (0.7 + 0.6 * r()), `h${floor}${seed}${f}${k}`);
    yield;
  }
  const [f, q, d, a] = sole;
  yield* puff(out, sr, 0.03, f * size, q, 0.025, d, a * (0.7 + 0.6 * r()), `s${floor}${seed}`, f * 1.4);
  return yield* trim(out, 0.5, sr);
}

// A loaded board: it sticks and slips, faster as the weight comes on
export function* creak(seed, sr) {
  const r = random(`creak${seed}`), n = Math.round(0.42 * sr), base = 34 + 22 * r(), res = [410, 760, 1240].map((f) => new Filter(sr, f * (0.85 + 0.3 * r()), 11));
  const dull = new Filter(sr, 1100, 0.6); let p = 0;
  const out = yield* fill(n, (i) => {
    const u = i / n;
    p += (base * (1 + 0.9 * Math.sin(Math.PI * u))) / sr;
    let x = 0;
    if (p >= 1) { p -= 1 + 0.12 * (r() - 0.5); x = 14 * Math.sin(Math.PI * u) ** 2 * (0.6 + 0.4 * r()); } x = dull.low(x);
    return res[0].band(x) + 0.7 * res[1].band(x) + 0.35 * res[2].band(x);
  });
  return yield* trim(out, 0.5, sr, 0.01, 0.08);
}
export function* page(sr) {
  const out = blank(0.9, sr), r = random('page');
  yield* puff(out, sr, 0, 2300, 0.8, 0.22, 0.07, 0.5, 'p1', 4200); yield;
  for (let i = 0; i < 26; i++) yield* puff(out, sr, 0.05 + 0.42 * r(), 1800 + 3200 * r(), 2, 0.002, 0.004 + 0.008 * r(), 0.5 * r(), `f${i}`);
  yield; yield* puff(out, sr, 0.46, 900, 0.8, 0.012, 0.035, 0.8, 'p2');
  return yield* trim(out, 0.5, sr, 0.03, 0.1);
}
export function* cushion(sr) {
  const out = blank(0.8, sr);
  yield* puff(out, sr, 0, 240, 0.7, 0.09, 0.09, 1, 'c1', 150);
  yield;
  yield* puff(out, sr, 0.05, 1500, 0.6, 0.12, 0.06, 0.16, 'c2');
  return yield* trim(out, 0.5, sr, 0.02, 0.1);
}

// Knuckles on a front door, two of them so four raps are not one rap four times
export function* rap(v, sr) {
  const out = blank(0.4, sr), k = 1 + 0.05 * v;
  for (const [f, d, a] of [[112, 0.045, 0.9], [236, 0.03, 1], [417, 0.02, 0.7], [690, 0.012, 0.4], [1240, 0.006, 0.18]]) yield* strike(out, sr, 0.004, f * k, d, a, 0.06);
  yield* puff(out, sr, 0.004, 1300, 0.8, 0.001, 0.005, 0.7, `rap${v}`); return yield* trim(out, 0.5, sr);
}
export function* fork(v, sr) {
  const out = blank(0.5, sr), k = [1, 1.13, 0.91][v];
  for (const [f, d, a] of [[2140, 0.05, 0.5], [3370, 0.035, 0.4], [5210, 0.02, 0.22], [860, 0.012, 0.3]]) yield* strike(out, sr, 0.004, f * k, d, a);
  if (v) yield* puff(out, sr, 0.03, 3100, 1, 0.05, 0.02, 0.12, `fk${v}`); return yield* trim(out, 0.5, sr, 0.001, 0.1);
}
// Hands in a drawer
export function* rummage(v, sr) {
  const out = blank(0.6, sr), r = random(`rummage${v}`);
  yield* puff(out, sr, 0.02, 900 + 500 * r(), 0.7, 0.06, 0.05, 0.6, `rm${v}`);
  for (let i = 0; i < 4; i++) yield* strike(out, sr, 0.05 + 0.2 * r(), 260 + 900 * r(), 0.012, 0.25 + 0.4 * r());
  return yield* trim(out, 0.5, sr, 0.02, 0.1);
}
export function* crinkle(v, sr) {
  const out = blank(0.8, sr), r = random(`crinkle${v}`);
  for (let i = 0; i < 60; i++) yield* puff(out, sr, 0.01 + 0.5 * r() ** 1.3, 1700 + 4200 * r(), 2, 0.001, 0.002 + 0.006 * r(), r() ** 2, `cr${v}${i}`);
  yield* puff(out, sr, 0, 2600, 0.6, 0.1, 0.09, 0.3, `cq${v}`); return yield* trim(out, 0.5, sr, 0.01, 0.1);
}
export function* tear(sr) {
  const out = blank(0.6, sr), r = random('tape');
  for (let i = 0, at = 0.02; at < 0.4; i++, at += 0.0045 + 0.004 * r()) yield* puff(out, sr, at, 2400 + 1600 * at, 1.2, 0.0005, 0.0016, 0.5 + 0.5 * r(), `te${i}`);
  return yield* trim(out, 0.4, sr, 0.02, 0.08);
}
// Nylon and piano strings: partials that die faster the higher they are
function* pluck(out, sr, at, f, amp, long, bright) {
  for (let h = 1; h < 8 && f * h < 7000; h++) yield* strike(out, sr, at, f * h * (1 + 0.0002 * h * h), long / (0.55 + 0.45 * h), (amp * bright ** (h - 1)) / h);
}
const CHORDS = [[67, 60, 64, 72], [67, 60, 64, 69], [69, 60, 65, 69], [67, 62, 65, 71]]; // C, A minor, F, G7, as a ukulele has them
export function* strum(chord, up, sr) {
  const out = blank(1.6, sr), notes = up ? [...CHORDS[chord]].reverse() : CHORDS[chord];
  for (const [i, m] of notes.entries()) yield* pluck(out, sr, 0.004 + i * 0.013, hz(m), up ? 0.6 : 1, 0.34, 0.62);
  yield* puff(out, sr, 0.004, 1500, 0.7, 0.01, 0.02, 0.08, `st${up}`); return yield* trim(out, up ? 0.32 : 0.5, sr, 0.002, 0.3);
}
export function* key(v, sr) {
  const out = blank(2.2, sr);
  yield* pluck(out, sr, 0.004, hz([60, 64, 67, 69, 72, 74, 76][v]), 1, 0.7, 0.55);
  yield* strike(out, sr, 0.004, 95, 0.02, 0.25);
  return yield* trim(out, 0.5, sr, 0.002, 0.4);
}

// One stroke of a church bell a long way off, over snow
export function* bell(sr) {
  const out = blank(9, sr);
  for (const [k, d, a] of [[0.5, 2.6, 0.7], [1, 1.9, 1], [1.183, 1.3, 0.7], [1.506, 1.0, 0.45], [2, 0.9, 0.6], [2.51, 0.5, 0.25], [3.01, 0.35, 0.16]]) {
    yield* strike(out, sr, 0.01, 311 * k, d, a * 0.5);
    yield* strike(out, sr, 0.01, 311 * k * 1.0016, d, a * 0.5);
    yield;
  }
  return yield* trim(out, 0.5, sr, 0.03, 1.5);
}

// The contactor in the basement drops out, two relays follow it up the building,
// then everything that was turning runs down, and hot metal starts to tick.
export const DEATH_AT = 0.5; // seconds into the sound that the power fails
export function* death(sr) {
  const n = Math.round(13 * sr), L = blank(13, sr), R = blank(13, sr), Z = DEATH_AT, r = random('death');
  const clack = function* (at, size, amp, pan) {
    for (const [out, side] of [[L, 1 - pan], [R, pan]]) {
      for (const [f, d, a] of [[47, 0.13, 0.7], [71, 0.09, 0.7], [118, 0.07, 0.6], [214, 0.06, 0.6], [331, 0.05, 0.5], [497, 0.036, 0.4], [640, 0.024, 0.3], [1130, 0.014, 0.2], [2240, 0.008, 0.1]]) yield* strike(out, sr, at + (side < 0.5 ? 0.0004 : 0), f * size, d, a * amp * side, 0.1);
      yield* puff(out, sr, at, 1500 * size, 0.8, 0.001, 0.009, 0.8 * amp * side, `k${at}`);
      yield* puff(out, sr, at + 0.014, 420 * size, 1, 0.004, 0.05, 0.35 * amp * side, `b${at}`);
    }
  };
  yield* clack(Z, 1, 1, 0.5);
  yield;
  yield* clack(Z + 0.115, 1.7, 0.34, 0.3);
  yield;
  yield* clack(Z + 0.34, 2.1, 0.2, 0.74);
  yield;
  yield* clack(Z + 0.93, 1.5, 0.1, 0.4);
  yield;
  // Motors running down: the hum sags and slows until it is only separate turns
  let p = 0; const soft = new Filter(sr, 420, 0.7);
  const sag = yield* fill(Math.round(3.6 * sr), (i) => {
    const s = i / sr, k = Math.exp(-s / 0.95);
    p += (120 * (0.06 + 0.94 * k)) / sr;
    const w = Math.sin(TAU * p) + 0.5 * Math.sin(TAU * p * 2) + 0.4 * Math.sin(TAU * p * 0.5) + 0.22 * Math.sin(TAU * p * 3);
    return soft.low(w) * 0.2 * Math.exp(-s / 0.85) * smooth(s / 0.03) * smooth((3.6 - s) / 0.6);
  });
  sag.forEach((v, i) => { const j = i + Math.round(Z * sr); L[j] += v * 0.9; R[j] += v; });
  // The exhale: air slowing in the ducts and the shafts
  for (const [out, seed] of [[L, 'exL'], [R, 'exR']]) {
    const a = noise(seed), wide = new Filter(sr, 700, 0.6), hollow = new Filter(sr, 190, 2.2);
    for (let i = 0; i < n; i++) {
      const s = i / sr - Z;
      if (s > 0) {
        if (!(i & 63)) { const k = Math.exp(-s / 2.3); wide.set(120 + 760 * k); hollow.set(74 + 150 * k); } const x = a();
        out[i] += (wide.low(x) * 0.3 + hollow.band(x) * 0.42) * smooth(s / 0.5) * Math.exp(-Math.max(0, s - 0.5) / 2.1);
      }
      if ((i & 511) === 511) yield;
    }
  }
  for (let i = 0, at = Z + 2.6; i < 9; i++, at += 0.45 + 1.3 * r()) {
    const f = 1500 + 2100 * r(), a = 0.02 + 0.03 * r(), k = r();
    if (at < 12.4) {
      yield* strike(L, sr, at, f, 0.016, a * (1 - k));
      yield* strike(R, sr, at, f, 0.016, a * k);
      yield* strike(L, sr, at, f * 1.61, 0.009, a * 0.4);
    }
  }
  yield* trim(L, 0.55, sr, 0.01, 1); yield* trim(R, 0.55, sr, 0.01, 1);
  return [L, R];
}
// The same two moments when the night is hurrying past: over almost as soon as they begin
export const DROP_AT = 0.05, LIFT_AT = 0.004;
const CONTACTOR = [[71, 0.07, 0.7], [118, 0.055, 0.6], [214, 0.045, 0.6], [331, 0.036, 0.5], [497, 0.026, 0.4], [1130, 0.012, 0.22], [2240, 0.007, 0.1]];
export function* drop(sr) {
  const out = blank(0.75, sr);
  for (const [at, amp, size] of [[DROP_AT, 1, 1], [DROP_AT + 0.09, 0.3, 1.7]]) {
    for (const [f, d, a] of CONTACTOR) yield* strike(out, sr, at, f * size, d, a * amp, 0.1);
    yield* puff(out, sr, at, 1500 * size, 0.8, 0.001, 0.009, 0.8 * amp, `dr${at}`);
  }
  yield* puff(out, sr, DROP_AT, 760, 0.6, 0.05, 0.11, 0.55, 'gone', 170);
  return yield* trim(out, 0.5, sr, 0.004, 0.15);
}
export function* lift(sr) {
  const out = blank(0.75, sr);
  for (const [f, d, a] of CONTACTOR) yield* strike(out, sr, LIFT_AT, f * 1.1, d, a, 0.08);
  yield* puff(out, sr, LIFT_AT, 1650, 0.8, 0.001, 0.009, 0.8, 'li');
  yield* puff(out, sr, LIFT_AT, 200, 0.6, 0.16, 0.08, 0.5, 'back', 800);
  return yield* trim(out, 0.5, sr, 0.001, 0.15);
}

// And back: the contactor chatters, holds, and the building breathes in.
export const BIRTH_AT = 1.5; // when it holds
export function* birth(sr) {
  const S = 9, n = S * sr, L = blank(S, sr), R = blank(S, sr);
  for (const [at, amp, size] of [[0.02, 0.4, 1.3], [0.24, 0.16, 1.9], [0.55, 0.2, 1.7], [0.98, 0.26, 1.6], [1.5, 1, 1.06], [1.66, 0.3, 1.9], [2.2, 0.16, 2.2]]) {
    for (const [out, k] of [[L, 1], [R, 0.85]]) {
      for (const [f, d, a] of [[52, 0.11, 0.7], [83, 0.08, 0.7], [205, 0.06, 0.55], [318, 0.045, 0.45], [470, 0.03, 0.35], [690, 0.018, 0.28], [1270, 0.01, 0.18]]) yield* strike(out, sr, at, f * size, d, a * amp * k, 0.08);
      yield* puff(out, sr, at, 1400 * size, 0.8, 0.001, 0.008, 0.7 * amp * k, `r${at}`);
    }
    yield;
  }
  let p = 0; const soft = new Filter(sr, 380, 0.7);
  const rise = yield* fill(Math.round(7 * sr), (i) => {
    const s = i / sr, k = 1 - Math.exp(-s / 0.5);
    p += (120 * k) / sr;
    return soft.low(Math.sin(TAU * p) + 0.45 * Math.sin(TAU * 2 * p) + 0.3 * Math.sin(TAU * p * 0.5)) * 0.09 * smooth(s / 0.8) * smooth((7 - s) / 5);
  });
  rise.forEach((v, i) => { const j = i + Math.round(1.5 * sr); if (j < n) { L[j] += v; R[j] += v * 0.9; } });
  for (const [out, seed] of [[L, 'inL'], [R, 'inR']]) {
    const a = noise(seed), wide = new Filter(sr, 200, 0.6);
    for (let i = 0; i < n; i++) {
      const s = i / sr - 1.5;
      if (s > 0) {
        if (!(i & 63)) wide.set(130 + 520 * smooth(s / 2.6));
        out[i] += wide.low(a()) * 0.22 * smooth(s / 2.4) * smooth((7.4 - s) / 4.5);
      }
      if ((i & 511) === 511) yield;
    }
  }
  // Somewhere a clock starts blinking twelve
  for (const at of [2.05, 2.21]) { yield* strike(R, sr, at, 2093, 0.035, 0.035); yield* strike(L, sr, at, 2093, 0.035, 0.015); }
  yield* trim(L, 0.5, sr, 0.005, 1); yield* trim(R, 0.5, sr, 0.005, 1);
  return [L, R];
}

// A felt-covered note: the notebook's own voice, so it sits apart from the building
function* felt(out, sr, at, f, amp, long = 1) {
  for (const [k, d, a] of [[1, 1.1, 1], [2.003, 0.5, 0.3], [3.01, 0.26, 0.12], [4.03, 0.13, 0.05]]) yield* strike(out, sr, at, f * k, d * long * (300 / f) ** 0.35, a * amp);
  yield* puff(out, sr, at, 500, 0.8, 0.003, 0.012, 0.25 * amp, `h${at}${f}`);
}
export const CUES = {
  // A pin pushed into card
  *pin(sr) {
    const out = blank(1.6, sr);
    yield* puff(out, sr, 0, 1900, 1, 0.002, 0.006, 0.5, 'pin');
    yield* strike(out, sr, 0.002, 190, 0.03, 0.8);
    yield;
    yield* felt(out, sr, 0.03, hz(74), 0.34, 0.6);
    return yield* trim(out, 0.3, sr, 0.001, 0.3);
  },
  *notebook(sr) {
    const out = blank(1.5, sr), r = random('book');
    yield* puff(out, sr, 0, 420, 0.7, 0.07, 0.05, 0.8, 'n1'); yield* strike(out, sr, 0.1, 118, 0.035, 0.35); yield;
    yield* puff(out, sr, 0.14, 1700, 0.7, 0.2, 0.09, 0.5, 'n2', 3600); yield;
    for (let i = 0; i < 18; i++) yield* puff(out, sr, 0.18 + 0.4 * r(), 1500 + 2500 * r(), 2, 0.002, 0.006 * r() + 0.003, 0.3 * r(), `n${i}`);
    yield* puff(out, sr, 0.6, 330, 0.8, 0.015, 0.05, 0.6, 'n3'); return yield* trim(out, 0.22, sr, 0.02, 0.2);
  },
  // Two low notes that lean on each other and sink. A shake of the head, not a buzzer.
  *wrong(sr) {
    const out = blank(2.6, sr);
    yield* felt(out, sr, 0.01, hz(53), 0.9, 0.8);
    yield* felt(out, sr, 0.01, hz(54), 0.35, 0.5);
    yield;
    yield* felt(out, sr, 0.27, hz(50), 0.8, 1);
    return yield* trim(out, 0.3, sr, 0.004, 0.6);
  },
  // Something is about to happen: a low chord draws itself up and stops dead as
  // the lights go, which the title sequence reaches 2.14 seconds after asking for it
  *dread(sr) {
    const n = Math.round(3.4 * sr), hit = 2.14, air = noise('dread'), lp = new Filter(sr, 90, 0.8), wind = new Filter(sr, 300, 1.4), parts = [[36.7, 0.5], [55, 0.7], [55.4, 0.5], [73.4, 0.8], [77.8, 0.34], [110, 0.55], [155.6, 0.34], [220.6, 0.4], [233.1, 0.22], [329.6, 0.26], [440.8, 0.16], [587.3, 0.08]];
    const out = yield* fill(n, (i) => {
      const s = i / sr, u = Math.min(1, s / hit), up = u ** 2.4 * (s > hit ? Math.exp(-(s - hit) / 0.05) : 1);
      if (!(i & 63)) { lp.set(140 + 1300 * u ** 2.4); wind.set(240 + 900 * u ** 2); } let y = 0;
      for (const [f, a] of parts) y += a * (sine(f * s) + 0.4 * sine(f * 2.003 * s) + 0.2 * sine(f * 3.01 * s));
      return (lp.low(y) + 0.5 * wind.band(air())) * up;
    });
    return yield* trim(out, 0.36, sr, 0.05, 0.4);
  },
  // The tune itself, small and bright, ending on an open chord
  *solved(sr, melody = []) {
    const out = blank(7.5, sr), tune = melody.map((n) => midi(n.note)).filter((m) => m != null).slice(0, 5), base = tune.length > 2 ? tune : [67, 71, 74, 79, 78];
    const last = base.at(-1), low = 43 + ((last - 43) % 12);
    for (let i = 0; i < base.length; i++) {
      yield* felt(out, sr, 0.02 + i * 0.24, hz(base[i] + (base[i] < 72 ? 12 : 0)), 0.5 + 0.06 * i, 1.1);
      yield;
    }
    const t = 0.02 + base.length * 0.24;
    for (const [i, m] of [low, low + 7, low + 12, low + 19, low + 24, low + 31].entries()) { yield* felt(out, sr, t + i * 0.035, hz(m), 0.55 - i * 0.05, 2.1); yield; }
    return yield* trim(out, 0.34, sr, 0.004, 2);
  },
};
// A small relay chattering while the mains stutter
export function* relay(seed, sr) {
  const out = blank(0.25, sr), k = 0.9 + 0.2 * random(`relay${seed}`)();
  for (const [f, d, a] of [[92, 0.03, 0.8], [740, 0.012, 0.35], [1490, 0.008, 0.2]]) yield* strike(out, sr, 0.004, f * k, d, a);
  yield* puff(out, sr, 0.004, 1700 * k, 0.8, 0.001, 0.005, 0.5, `rl${seed}`);
  return yield* trim(out, 0.5, sr);
}

// --- things about the house ---
// A struck object: each of its modes [Hz, seconds, level] a little off where it was last time, and a tap of
// noise [Hz, sharpness, seconds, level] for the contact itself.
function* hit(out, sr, at, r, modes, amp = 1, size = 1, tap = null) {
  // Real things have more ways to ring than a list can hold: each mode is a close pair, with a rough edge of its own
  for (const [f, d, a] of modes) {
    const g = f * size * (0.98 + 0.04 * r()), b = a * amp * (0.75 + 0.5 * r());
    yield* strike(out, sr, at, g, d * (0.8 + 0.3 * r()), b * 0.7, 0.03);
    yield* strike(out, sr, at + 0.0012 * r(), g * (1.035 + 0.06 * r()), d * (0.5 + 0.3 * r()), b * 0.45, 0.03);
    yield* puff(out, sr, at, g * 1.1, 1.6, 0.0008, Math.min(0.02, d * 0.35), b * 0.9, `edge${at}${f}${r()}`);
  }
  if (tap) yield* puff(out, sr, at, tap[0] * size * (0.9 + 0.2 * r()), tap[1], 0.0008, tap[2], 2.4 * tap[3] * amp, `tap${at}${r()}`);
}
// Two dry surfaces dragged across each other: they catch and let go, rate(u) times a second, and whatever they
// belong to answers. res: [Hz, sharpness, level]. ragged: how uneven the catching is.
function* rub(out, sr, at, seconds, r, { rate, push = (u) => Math.sin(Math.PI * u), res, ragged = 0.3, amp = 1, grit = 0 }) {
  const i0 = Math.round(at * sr), n = Math.min(Math.round(seconds * sr), out.length - i0), w = noise(`rub${at}${r()}`), ring = res.map(([f, q, a]) => [new Filter(sr, f * (0.94 + 0.12 * r()), q), a * q]), soft = new Filter(sr, 2700, 0.6);
  let p = 0, next = 1;
  for (let i = 0; i < n; i++) {
    const u = i / n, k = push(u);
    p += rate(u) / sr;
    let x = 0;
    if (p >= next) { p = 0; next = 1 + ragged * (r() - 0.5) * 2; x = (0.5 + 0.8 * r()) * 6; }
    x = soft.low(x + grit * w()) * k;
    let y = 0;
    for (const [f, a] of ring) y += a * f.band(x);
    out[i0 + i] += y * amp;
    if ((i & 511) === 511) yield;
  }
}
// Many small things knocking together. lean: above 1 they crowd towards the start
function* rattle(out, sr, at, seconds, count, r, { from, to, ring = 0.012, amp = 0.4, lean = 1 }) {
  for (let i = 0; i < count; i++) {
    const f = from * (to / from) ** r(), a = amp * (0.25 + 0.75 * r() ** 1.6), when = at + seconds * r() ** lean;
    yield* strike(out, sr, when, f, ring * (0.6 + 0.8 * r()), a);
    yield* strike(out, sr, when, f * (1.52 + 0.4 * r()), ring * 0.6, a * 0.5);
    if (i % 6 === 5) yield;
  }
}
const dice = (name, seed) => random(`${name} ${seed}`);

const PORCELAIN = [[1180, 0.045, 0.5], [2460, 0.075, 0.6], [3870, 0.05, 0.4], [5610, 0.03, 0.22], [7700, 0.014, 0.12]], TABLE = [[96, 0.05, 0.6], [171, 0.04, 0.5], [318, 0.025, 0.3], [640, 0.012, 0.16]];
// A plate taken off a laid table, held, and put back where it was
export const PLATE_DOWN = 4.6;
export function* plate(sr, seed = 0) {
  const out = blank(5.6, sr), r = dice('plate', seed);
  yield* puff(out, sr, 0.02, 1500, 0.7, 0.05, 0.05, 0.12, `cloth${seed}`);
  yield* hit(out, sr, 0.06, r, PORCELAIN, 0.34, 1.02, [3200, 0.8, 0.003, 0.2]);
  yield* hit(out, sr, 0.13, r, PORCELAIN, 0.13, 1.4);
  yield;
  // It goes down on one edge of its foot first
  yield* hit(out, sr, PLATE_DOWN, r, TABLE, 0.55, 1, [1100, 0.7, 0.008, 0.4]);
  yield* hit(out, sr, PLATE_DOWN, r, PORCELAIN, 0.5, 1);
  const rock = 0.045 + 0.03 * r();
  yield* hit(out, sr, PLATE_DOWN + rock, r, PORCELAIN, 0.3, 1.01);
  yield* hit(out, sr, PLATE_DOWN + rock, r, TABLE, 0.3);
  yield* hit(out, sr, PLATE_DOWN + rock * 1.6, r, PORCELAIN, 0.1, 0.99);
  yield* puff(out, sr, PLATE_DOWN + 0.05, 1300, 0.7, 0.03, 0.06, 0.1, `cloth2${seed}`);
  return yield* trim(out, 0.5, sr, 0.004, 0.2);
}

// One ruled stroke with a pencil: the lead skips along the grain of the paper, slows, and is lifted off
export function* pencil(sr, seed = 0) {
  const r = dice('pencil', seed), stroke = 0.62 + 0.24 * r(), at = 0.07, out = blank(at + stroke + 0.45, sr), w = noise(`lead${seed}`), lead = new Filter(sr, 3000, 0.9), wood = new Filter(sr, 760, 1.4), sheet = new Filter(sr, 330, 1.2);
  yield* hit(out, sr, at - 0.03, r, [[1650, 0.005, 0.4], [860, 0.008, 0.35], [240, 0.018, 0.4]], 0.6);
  let grain = 0, tooth = 0;
  for (let i = 0; i < stroke * sr; i++) {
    const u = i / (stroke * sr), speed = Math.sin(Math.PI * Math.min(1, u * 0.93 + 0.07)) ** 0.6;
    grain += (900 * speed) / sr;
    if (grain >= 1) { grain -= 0.4 + 1.2 * r(); tooth = 0.25 + 0.75 * r() ** 2; }
    if (!(i & 63)) lead.set(1500 + 2300 * speed);
    const x = w() * tooth * speed * (0.8 + 0.2 * Math.sin(TAU * 9 * u + seed));
    out[Math.round(at * sr) + i] += lead.band(x) + 0.5 * wood.band(x) + 0.5 * sheet.band(x);
    if ((i & 511) === 511) yield;
  }
  yield* hit(out, sr, at + stroke + 0.12, r, [[1450, 0.005, 0.3], [700, 0.009, 0.25]], 0.35);
  return yield* trim(out, 0.5, sr, 0.004, 0.1);
}
const STICK = [[1620, 0.007, 0.5], [2890, 0.005, 0.35], [870, 0.011, 0.5], [310, 0.016, 0.4]];
// A pencil picked up and, after a moment, put down, where it rolls half over
export function* laid(sr, seed = 0) {
  const out = blank(4.2, sr), r = dice('laid', seed);
  yield* hit(out, sr, 0.02, r, STICK, 0.4);
  yield* hit(out, sr, 0.09, r, STICK, 0.18, 1.1);
  yield* puff(out, sr, 0.03, 2400, 0.8, 0.03, 0.04, 0.1, `lift${seed}`);
  for (const [i, at] of [3.1, 3.16, 3.3, 3.42, 3.51].entries()) yield* hit(out, sr, at + 0.012 * r(), r, STICK, [1, 0.6, 0.3, 0.2, 0.12][i], 0.96 + 0.08 * r(), [2600, 0.8, 0.002, 0.15]);
  return yield* trim(out, 0.5, sr, 0.004, 0.2);
}

// A paper cracker: card creaking as it is pulled, not enough, then again and the snap goes
export const CRACK_AT = 2.35;
export function* cracker(sr, seed = 0) {
  const out = blank(4, sr), r = dice('cracker', seed);
  const strain = function* (at, seconds, amp) {
    for (let i = 0; i < seconds * 110; i++) yield* puff(out, sr, at + seconds * r() ** 0.7, 1100 + 3600 * r() ** 1.5, 2.2, 0.0008, 0.002 + 0.005 * r(), amp * r() ** 2, `st${seed}${at}${i}`);
    yield* rub(out, sr, at, seconds, r, { rate: (u) => 38 + 70 * u, push: (u) => u ** 1.5 * smooth((1 - u) / 0.06), res: [[520, 5, 0.5], [980, 6, 0.35], [1700, 5, 0.2]], ragged: 0.5, amp: amp * 0.35 });
  };
  yield* strain(0.05, 0.7, 0.3);
  yield* puff(out, sr, 0.78, 700, 0.7, 0.01, 0.05, 0.14, `slip${seed}`);
  yield* strain(1.75, CRACK_AT - 1.75, 0.36);
  // A pinch of powder: over in a thousandth of a second, and the tube it goes off in
  const i0 = Math.round(CRACK_AT * sr);
  for (let i = 0; i < 0.004 * sr; i++) { const s = i / sr; out[i0 + i] += 2.6 * (1 - s / 0.00032) * Math.exp(-s / 0.00032) * smooth(s / 0.00005); }
  yield* puff(out, sr, CRACK_AT, 3300, 0.45, 0.0003, 0.0045, 4.6, `snap${seed}`);
  yield* puff(out, sr, CRACK_AT, 950, 0.7, 0.0008, 0.022, 1.7, `tube${seed}`, 500);
  yield* hit(out, sr, CRACK_AT, r, [[182, 0.03, 0.7], [430, 0.024, 0.8], [905, 0.013, 0.5]], 1.1);
  yield* puff(out, sr, CRACK_AT + 0.006, 2300, 0.6, 0.012, 0.055, 0.6, `rip${seed}`);
  // What was in it lands on the cloth
  for (const [at, a] of [[0.42, 1], [0.5, 0.45], [0.55, 0.25]]) yield* hit(out, sr, CRACK_AT + at + 0.02 * r(), r, [[2240, 0.009, 0.4], [3900, 0.006, 0.25], [410, 0.014, 0.3]], 0.3 * a);
  for (let i = 0; i < 24; i++) yield* puff(out, sr, CRACK_AT + 0.25 + 0.5 * r(), 1700 + 3000 * r(), 2, 0.001, 0.004 + 0.004 * r(), 0.08 * r(), `hat${seed}${i}`);
  return yield* trim(out, 0.55, sr, 0.004, 0.2);
}

// The knob of an old wireless: a stiff switch in a wooden box, and the loudspeaker jumping
export function* dial(sr, seed = 0) {
  const out = blank(0.7, sr), r = dice('dial', seed);
  yield* rub(out, sr, 0.005, 0.07, r, { rate: () => 210, res: [[1500, 4, 0.4], [2700, 4, 0.3]], amp: 0.12 });
  yield* hit(out, sr, 0.085, r, [[1420, 0.007, 0.6], [2680, 0.005, 0.45], [4100, 0.003, 0.25], [395, 0.018, 0.6], [212, 0.03, 0.5]], 1, 1, [2400, 0.8, 0.0025, 0.5]);
  yield* hit(out, sr, 0.112, r, [[62, 0.04, 0.45], [117, 0.035, 0.4], [230, 0.024, 0.3], [395, 0.016, 0.25]], 0.5);
  for (let i = 0; i < 9; i++) yield* puff(out, sr, 0.12 + 0.2 * r(), 1500 + 900 * r(), 1.5, 0.0005, 0.0015, 0.2 * r(), `dust${seed}${i}`);
  return yield* trim(out, 0.5, sr, 0.003, 0.15);
}

// The supply sagging under a load: iron groans, a relay cannot make up its mind, and it all picks up again
export function* sag(sr, seed = 0) {
  const r = dice('sag', seed), out = blank(1.9, sr), soft = new Filter(sr, 1300, 0.7), at = 0.03;
  let p = 0;
  for (let i = 0; i < out.length; i++) {
    const s = i / sr - at, k = smooth(s / 0.06) * smooth((1.02 - s) / 0.05), low = smooth(s / 0.14) * smooth((1.05 - s) / 0.1);
    p += (120 - 9 * low) / sr;
    // Loose laminations slap once every half turn of the mains
    out[i] = soft.low(Math.tanh(3.4 * (sine(p) + 0.45 * sine(2.004 * p) + 0.3 * sine(3.01 * p) + 0.12 * Math.sin(TAU * 0.5 * p)))) * 0.2 * k * (0.8 + 0.2 * wander(s * 21, seed));
    if ((i & 511) === 511) yield;
  }
  for (const [when, a, size] of [[0, 0.9, 1], [0.09, 0.3, 1.5], [0.17, 0.2, 1.6], [0.94, 0.3, 1.5], [1.02, 1, 1.08]]) {
    for (const [f, d, g] of CONTACTOR) yield* strike(out, sr, at + when, f * size * (0.98 + 0.04 * r()), d, g * a * 0.6, 0.08);
    yield* puff(out, sr, at + when, 1500 * size, 0.8, 0.001, 0.008, 0.45 * a, `sag${seed}${when}`);
  }
  return yield* trim(out, 0.5, sr, 0.004, 0.3);
}
// The big switch itself: a stiff handle dragged over, the blades going home, and the steel cupboard ringing
export function* breaker(sr, seed = 0) {
  const out = blank(2.6, sr), r = dice('breaker', seed), at = 0.34;
  yield* rub(out, sr, 0.02, at - 0.03, r, { rate: (u) => 26 + 46 * u, push: (u) => u ** 1.4, res: [[310, 6, 0.6], [720, 7, 0.5], [1530, 6, 0.3]], ragged: 0.4, amp: 0.3 });
  for (const [f, d, a] of [[47, 0.12, 0.7], [71, 0.09, 0.8], [118, 0.07, 0.7], [214, 0.06, 0.7], [331, 0.05, 0.6], [497, 0.036, 0.45], [1130, 0.014, 0.25], [2240, 0.008, 0.14]]) yield* strike(out, sr, at, f * (0.98 + 0.04 * r()), d, a, 0.1);
  yield* puff(out, sr, at, 1500, 0.7, 0.001, 0.01, 1, `blade${seed}`);
  yield* hit(out, sr, at + 0.004, r, [[286, 0.16, 0.24], [461, 0.13, 0.2], [742, 0.1, 0.16], [1210, 0.07, 0.12], [1965, 0.045, 0.08]], 1);
  yield* hit(out, sr, at + 0.075, r, [[118, 0.05, 0.6], [331, 0.04, 0.5], [742, 0.05, 0.3]], 0.35);
  yield;
  const soft = new Filter(sr, 420, 0.7), i0 = Math.round((at + 0.05) * sr);
  for (let i = i0; i < out.length; i++) {
    const s = (i - i0) / sr;
    out[i] += soft.low(sine(120 * s) + 0.4 * sine(240 * s) + 0.25 * sine(60 * s) + 0.15 * sine(360 * s)) * 0.12 * smooth(s / 0.9) * smooth((2.2 - s) / 0.9);
    if ((i & 511) === 511) yield;
  }
  return yield* trim(out, 0.5, sr, 0.004, 0.4);
}

// A string stopped and let go with the thumb: soft-edged, and gone almost at once. slide: semitones by the second
const WOODEN = [[274, 0.035, 0.24], [402, 0.03, 0.14], [462, 0.026, 0.2], [548, 0.02, 0.16]];
function* thumbs(out, sr, at, m, amp, slide = null) {
  const i0 = Math.round(at * sr), f = hz(m), n = Math.min(out.length - i0, Math.round(1.7 * sr));
  for (let h = 1; h * f < 6500; h++) {
    const a = (amp * body(h * f) * Math.abs(Math.sin(Math.PI * h * 0.19)) * Math.exp((-h * f) / 2600)) / h ** 0.7, die = Math.exp(-1 / ((0.34 / (0.6 + 0.4 * h)) * sr));
    let e = a, p = 0, w = (f * h) / sr;
    for (let i = 0; i < n; i++) {
      if (slide && !(i & 63)) w = (f * h * 2 ** (slide(i / sr) / 12)) / sr;
      p += w;
      out[i0 + i] += e * sine(p) * Math.min(1, (i / sr) * 450);
      e *= die;
      if ((i & 4095) === 4095) yield;
    }
  }
  for (const [g, d, a] of WOODEN) yield* strike(out, sr, at, g, d, a * amp);
  yield* puff(out, sr, at, 1300, 0.7, 0.004, 0.006, 0.1 * amp, `pad${at}`);
}
export function* thumbed(sr, seed = 0) {
  const out = blank(1.9, sr);
  yield* thumbs(out, sr, 0.01, 69, 1);
  return yield* trim(out, 0.5, sr, 0.002, 0.3);
}
// An ebony peg turning in its hole: dry, tight, a run of ticks that nearly becomes a note
const PEG = [[640, 7, 0.4], [1130, 9, 0.6], [1890, 9, 0.5], [2950, 7, 0.25]];
const turn = (out, sr, at, seconds, r, amp) => rub(out, sr, at, seconds, r, { rate: (u) => 46 + 120 * Math.sin(Math.PI * u) ** 1.5, push: (u) => smooth(u / 0.1) * smooth((1 - u) / 0.15), res: PEG, ragged: 0.45, amp });
export function* peg(sr, seed = 0) {
  const out = blank(2.7, sr), r = dice('peg', seed);
  // The string goes slack as it slips
  yield* thumbs(out, sr, 0.03, 69, 0.4, (s) => -5 * smooth(s / 0.35));
  yield* turn(out, sr, 0.05, 0.2, r, 0.35);
  yield* turn(out, sr, 0.85, 0.34, r, 0.5);
  yield* turn(out, sr, 1.5, 0.5, r, 0.6);
  yield* hit(out, sr, 2.05, r, [[880, 0.009, 0.3], [1900, 0.006, 0.2]], 0.3);
  return yield* trim(out, 0.4, sr, 0.004, 0.2);
}
// Tuning: a string that is a little flat, brought up while it rings, and then the one beside it
export function* strings(sr, seed = 0) {
  const out = blank(5.6, sr), r = dice('strings', seed);
  yield* thumbs(out, sr, 0.02, 68.55, 1);
  yield* turn(out, sr, 1.35, 0.32, r, 0.4);
  yield* thumbs(out, sr, 1.95, 68.62, 0.9, (s) => 0.38 * smooth((s - 0.16) / 0.42));
  yield* turn(out, sr, 2.08, 0.46, r, 0.3);
  yield* thumbs(out, sr, 3.75, 62, 1);
  return yield* trim(out, 0.5, sr, 0.004, 0.4);
}

// The end of a broom handle on a plaster ceiling, three times
export function* broom(sr, seed = 0) {
  const out = blank(2.2, sr), r = dice('broom', seed);
  for (const [i, at] of [0.01, 0.53 + 0.04 * r(), 1.08 + 0.05 * r()].entries()) {
    const amp = [0.8, 0.9, 1][i];
    yield* hit(out, sr, at, r, [[73, 0.06, 0.45], [118, 0.05, 0.6], [187, 0.04, 0.8], [296, 0.026, 0.7]], amp, 1, [620, 0.7, 0.012, 1]);
    yield* hit(out, sr, at, r, [[415, 0.022, 0.8], [830, 0.015, 0.6], [1490, 0.009, 0.4], [2320, 0.005, 0.2]], amp, 1);
    // A little of the ceiling comes down each time
    for (let k = 0; k < 12; k++) yield* puff(out, sr, at + 0.12 + 0.4 * r(), 2400 + 3000 * r(), 2, 0.0005, 0.0015, 0.05 * r(), `dust${seed}${i}${k}`);
    yield;
  }
  return yield* trim(out, 0.5, sr, 0.001, 0.2);
}
// A heel brought down hard on boards
export function* stamp(sr, seed = 0) {
  const out = blank(0.9, sr), r = dice('stamp', seed);
  yield* hit(out, sr, 0.006, r, [[58, 0.07, 0.4], [84, 0.06, 0.6], [133, 0.05, 0.75], [214, 0.04, 0.8], [352, 0.028, 0.7], [570, 0.018, 0.5], [930, 0.011, 0.35], [1540, 0.006, 0.2]], 1, 1, [1500, 0.7, 0.007, 0.9]);
  yield* hit(out, sr, 0.034, r, [[133, 0.05, 0.4], [352, 0.02, 0.3]], 0.4);
  yield* rattle(out, sr, 0.04, 0.16, 9, r, { from: 1100, to: 3600, ring: 0.008, amp: 0.05 });
  return yield* trim(out, 0.5, sr, 0.001, 0.2);
}

// Doors. The leaf is a big soft drum, the frame a stiffer one, the lock a handful of small brass parts.
const LEAF = [[84, 0.065, 0.45], [139, 0.055, 0.6], [231, 0.045, 0.65], [365, 0.03, 0.5], [790, 0.013, 0.3]], BRASS = [[1210, 0.012, 0.5], [2390, 0.01, 0.4], [3780, 0.007, 0.25], [430, 0.014, 0.35]];
// A handle turned and a door eased open
export function* opens(sr, seed = 0) {
  const out = blank(1.7, sr), r = dice('opens', seed);
  yield* rub(out, sr, 0.005, 0.11, r, { rate: () => 130, res: [[1250, 5, 0.5], [2500, 5, 0.3]], amp: 0.13 });
  yield* hit(out, sr, 0.13, r, BRASS, 0.75, 0.95, [2300, 0.8, 0.003, 0.4]);
  yield* hit(out, sr, 0.19, r, LEAF, 0.3, 1.15);
  yield* puff(out, sr, 0.18, 300, 0.6, 0.07, 0.16, 0.34, `air${seed}`, 520);
  yield* rub(out, sr, 0.28, 0.85, r, { rate: (u) => 23 + 30 * Math.sin(Math.PI * u), push: (u) => Math.sin(Math.PI * u) ** 2, res: [[540, 9, 0.5], [1080, 11, 0.4], [1720, 9, 0.2]], ragged: 0.35, amp: 0.2 });
  yield* hit(out, sr, 1.18, r, BRASS, 0.16, 1.1);
  return yield* trim(out, 0.5, sr, 0.004, 0.3);
}
const PLATE_BRASS = [[1930, 0.03, 0.4], [3160, 0.026, 0.4], [4720, 0.018, 0.28], [6350, 0.01, 0.15]];
const pins = function* (out, sr, at, r, amp) { for (let i = 0; i < 6; i++) yield* hit(out, sr, at + i * 0.031 + 0.008 * r(), r, [[2650, 0.005, 0.5], [4150, 0.004, 0.35], [980, 0.007, 0.3]], amp * (0.55 + 0.45 * r()), 1 + 0.02 * i); };
const bolt = function* (out, sr, at, r, amp) {
  yield* rub(out, sr, at - 0.1, 0.1, r, { rate: () => 95, push: (u) => u, res: [[1100, 5, 0.5], [2300, 5, 0.3]], amp: 0.14 * amp });
  yield* hit(out, sr, at, r, BRASS, amp, 0.82, [1900, 0.8, 0.004, 0.6]);
  yield* hit(out, sr, at + 0.003, r, LEAF, 0.45 * amp, 1.1);
};
// A key and a lock that keep missing each other
export function* fumble(sr, seed = 0) {
  const out = blank(7.2, sr), r = dice('fumble', seed);
  const skate = (at, seconds, amp) => rub(out, sr, at, seconds, r, { rate: (u) => 240 + 260 * u, push: (u) => smooth(u / 0.08) * (1 - u) ** 0.5, res: [[1950, 6, 0.3], [3200, 8, 0.45], [4750, 8, 0.35]], ragged: 0.7, grit: 0.7, amp });
  for (const [at, a] of [[0.05, 0.6], [0.62, 0.35], [1.75, 0.65], [2.05, 0.4], [3.3, 0.6], [3.52, 0.3], [4.5, 0.45]]) yield* hit(out, sr, at + 0.03 * r(), r, PLATE_BRASS, a, 1, [3000, 0.8, 0.002, 0.4]);
  yield;
  yield* skate(0.08, 0.42, 0.055); yield* skate(1.78, 0.24, 0.045); yield* skate(2.08, 0.5, 0.06); yield* skate(3.55, 0.38, 0.05); yield* skate(4.52, 0.2, 0.035);
  yield* pins(out, sr, 5.05, r, 0.75);
  yield* bolt(out, sr, 5.95, r, 1);
  yield* hit(out, sr, 6.35, r, BRASS, 0.45, 0.95);
  return yield* trim(out, 0.5, sr, 0.003, 0.3);
}
// A key that knows its lock
export function* unlock(sr, seed = 0) {
  const out = blank(1.9, sr), r = dice('unlock', seed);
  yield* rattle(out, sr, 0, 0.3, 7, r, { from: 2700, to: 6400, ring: 0.02, amp: 0.16 });
  yield* pins(out, sr, 0.12, r, 0.7);
  yield* bolt(out, sr, 0.62, r, 0.85);
  yield* rattle(out, sr, 0.6, 0.35, 8, r, { from: 2700, to: 6400, ring: 0.022, amp: 0.15 });
  yield* hit(out, sr, 1.02, r, BRASS, 0.8, 0.95, [2300, 0.8, 0.003, 0.4]);
  yield* hit(out, sr, 1.05, r, LEAF, 0.3, 1.1);
  yield* puff(out, sr, 1.04, 300, 0.6, 0.06, 0.12, 0.24, `air${seed}`, 520);
  return yield* trim(out, 0.5, sr, 0.003, 0.3);
}

// A telephone face down on a worktop: a small tune out of a smaller speaker, and the motor walking it about.
// Exactly three seconds, so it can ring for as long as it likes.
export function* mobile(sr) {
  const n = 3 * sr, out = blank(3, sr), top = [[214, 0.024, 0.5], [447, 0.018, 0.5], [905, 0.01, 0.35], [1610, 0.006, 0.2]].map(([f, d, a]) => [new Filter(sr, f, Math.PI * f * d), a]), r = random('mobile'), small = new Filter(sr, 900, 0.7);
  let p = 0, buzz = 0;
  for (let i = 0; i < n; i++) {
    const s = i / sr, on = smooth(s / 0.05) * smooth((1.15 - s) / 0.06) + smooth((s - 1.5) / 0.05) * smooth((2.65 - s) / 0.06);
    p += (158 * (0.35 + 0.65 * Math.min(1, on))) / sr;
    // It is thrown clear of the wood and lands again, once a turn, never twice as hard
    let x = 0;
    if (p >= 1) { p -= 1; buzz = 0.5 + 0.9 * r(); x = 7 * buzz * on; }
    let y = 0;
    for (const [f, a] of top) y += a * f.band(x);
    out[i] = 0.3 * y + 0.03 * on * sine(158 * s);
    if ((i & 511) === 511) yield;
  }
  const bell = blank(3, sr);
  for (const from of [0.03, 1.53]) for (const [k, f] of [1319, 1568, 1976, 1568, 1319, 1568, 1976].entries()) for (const [m, d, a] of [[1, 0.07, 0.6], [2, 0.05, 0.25], [3.93, 0.022, 0.2]]) yield* strike(bell, sr, from + k * 0.145, f * m, d, a * 0.5);
  for (let i = 0; i < n; i++) out[i] += 0.55 * small.high(Math.tanh(1.4 * bell[i]));
  return yield* trim(out, 0.45, sr, 0.004, 0.05);
}

// Something slim and wooden knocked by a sleeve, rocking on its feet until it is still
export function* nudge(sr, seed = 0) {
  const out = blank(1, sr), r = dice('nudge', seed), wood = [[236, 0.035, 0.6], [468, 0.03, 0.7], [815, 0.02, 0.5], [1390, 0.01, 0.3], [2250, 0.005, 0.15]];
  let at = 0.006, gap = 0.13;
  for (const a of [1, 0.34, 0.22, 0.13, 0.07]) {
    yield* hit(out, sr, at, r, wood, a, a === 1 ? 1 : 0.8, [1500, 0.8, 0.003, 0.4]);
    at += gap * (0.9 + 0.2 * r()); gap *= 0.74;
  }
  return yield* trim(out, 0.5, sr, 0.001, 0.15);
}
// A cardboard box of books, bumped into
export function* carton(sr, seed = 0) {
  const out = blank(1.2, sr), r = dice('carton', seed);
  yield* hit(out, sr, 0.006, r, [[69, 0.05, 0.4], [112, 0.04, 0.7], [183, 0.03, 0.9], [294, 0.02, 0.8], [470, 0.013, 0.5]], 1, 1, [560, 0.5, 0.02, 1.4]);
  yield* puff(out, sr, 0.012, 1250, 0.6, 0.006, 0.035, 1.3, `card${seed}`, 700);
  // It gives, slides a hand's width, and what is inside settles
  yield* rub(out, sr, 0.05, 0.34, r, { rate: (u) => 170 - 90 * u, push: (u) => (1 - u) ** 1.3 * smooth(u / 0.06), res: [[340, 2, 0.5], [820, 2, 0.4], [1700, 2, 0.2]], ragged: 0.8, grit: 1.2, amp: 0.4 });
  yield* hit(out, sr, 0.29, r, [[140, 0.03, 0.5], [260, 0.02, 0.4]], 0.4, 1, [700, 0.7, 0.01, 0.3]);
  yield* hit(out, sr, 0.41, r, [[165, 0.025, 0.4], [330, 0.016, 0.3]], 0.2);
  return yield* trim(out, 0.5, sr, 0.001, 0.2);
}

// Matches: a rasp down the side of the box, and at the last one a head that catches. tries: when each is struck.
export const matches = (tries, seconds) => function* (sr, seed = 0) {
  const out = blank(seconds, sr), r = dice('matches', seed);
  for (const [i, at] of tries.entries()) {
    const lit = i === tries.length - 1, rasp = lit ? 0.2 : 0.13 + 0.05 * r();
    yield* rub(out, sr, at, rasp, r, { rate: (u) => 420 + 500 * u, push: (u) => smooth(u / 0.12) * smooth((1 - u) / 0.2), res: [[930, 2, 0.35], [2700, 1.2, 0.5], [5200, 1, 0.4]], ragged: 0.8, grit: 1.6, amp: lit ? 0.4 : 0.3 });
    yield* hit(out, sr, at + 0.01, r, [[610, 0.012, 0.3], [1080, 0.008, 0.25]], 0.25);
    if (!lit) { yield* puff(out, sr, at + rasp * 0.8, 2600, 0.5, 0.015, 0.03, 0.12, `out${seed}${i}`); continue; }
    // The head goes up with a small roar, spits, and settles to a flame that says nothing
    yield* puff(out, sr, at + rasp * 0.7, 1500, 0.4, 0.045, 0.13, 1.5, `flare${seed}`, 620);
    yield* puff(out, sr, at + rasp * 0.7, 5200, 0.5, 0.02, 0.08, 0.5, `hiss${seed}`);
    for (let k = 0; k < 22; k++) yield* puff(out, sr, at + rasp + 0.4 * r() ** 1.6, 1500 + 3800 * r(), 1.6, 0.0004, 0.001 + 0.002 * r(), 0.7 * r() ** 2, `spit${seed}${k}`);
    yield* puff(out, sr, at + rasp + 0.1, 420, 0.6, 0.12, 0.2, 0.22, `burn${seed}`);
  }
  return yield* trim(out, 0.4, sr, 0.006, 0.25);
};

// A cupboard's worth: a drawer out and shoved home, then a wardrobe and its hangers
export function* drawers(sr, seed = 0) {
  const out = blank(4.8, sr), r = dice('drawers', seed), drag = { res: [[185, 2.5, 0.5], [410, 3, 0.5], [880, 3, 0.25]], ragged: 0.7, grit: 0.8 };
  yield* rub(out, sr, 0.02, 0.5, r, { ...drag, rate: (u) => 60 + 70 * u, push: (u) => smooth(u / 0.15) * smooth((1 - u) / 0.08), amp: 0.3 });
  yield* hit(out, sr, 0.5, r, TABLE, 0.6, 1.2, [900, 0.7, 0.006, 0.3]);
  yield* rattle(out, sr, 0.5, 0.7, 13, r, { from: 380, to: 2600, ring: 0.012, amp: 0.2 });
  yield* rub(out, sr, 1.3, 0.24, r, { ...drag, rate: () => 150, push: (u) => 0.4 + 0.6 * u, amp: 0.34 });
  yield* hit(out, sr, 1.54, r, [[92, 0.05, 0.5], [164, 0.045, 0.8], [282, 0.035, 0.9], [520, 0.02, 0.6], [960, 0.011, 0.35]], 1, 1, [1000, 0.7, 0.01, 1]);
  yield* rattle(out, sr, 1.55, 0.12, 6, r, { from: 380, to: 2600, ring: 0.01, amp: 0.16 });
  yield;
  yield* hit(out, sr, 2.45, r, LEAF, 0.4, 1.3, [1600, 0.8, 0.004, 0.3]);
  yield* rub(out, sr, 2.5, 0.55, r, { rate: (u) => 30 + 34 * u, push: (u) => Math.sin(Math.PI * u) ** 1.5, res: [[470, 9, 0.5], [930, 11, 0.4], [1500, 9, 0.2]], ragged: 0.3, amp: 0.26 });
  // Hangers along a rail
  yield* rattle(out, sr, 3.15, 0.75, 15, r, { from: 1300, to: 4300, ring: 0.022, amp: 0.16, lean: 1.3 });
  yield* puff(out, sr, 3.15, 800, 0.6, 0.2, 0.2, 0.16, `coats${seed}`);
  yield* hit(out, sr, 4.2, r, LEAF, 0.8, 1.2, [800, 0.7, 0.01, 0.5]);
  return yield* trim(out, 0.5, sr, 0.004, 0.25);
}
// Two spring catches on a hard case
export function* catches(sr, seed = 0) {
  const out = blank(1.2, sr), r = dice('catches', seed);
  for (const [at, a] of [[0.03, 0.9], [0.45 + 0.05 * r(), 1]]) {
    yield* hit(out, sr, at - 0.022, r, [[2100, 0.004, 0.3], [3600, 0.003, 0.2]], 0.3 * a);
    yield* hit(out, sr, at, r, [[1580, 0.011, 0.6], [2840, 0.012, 0.55], [4460, 0.008, 0.35], [6900, 0.004, 0.18]], a, 1, [3400, 0.7, 0.002, 0.8]);
    yield* hit(out, sr, at + 0.001, r, [[172, 0.05, 0.55], [296, 0.045, 0.5], [521, 0.03, 0.4], [870, 0.018, 0.22]], a);
  }
  return yield* trim(out, 0.5, sr, 0.001, 0.2);
}
// Curtains drawn in two pulls: rings chasing each other down a brass rail, and the weight of the cloth
export function* curtains(sr, seed = 0) {
  const out = blank(2.3, sr), r = dice('curtains', seed);
  for (const [at, len, n] of [[0.03, 0.55, 20], [1, 0.62, 23]]) {
    for (let i = 0; i < n; i++) {
      const when = at + len * (i / n) ** 0.85 + 0.02 * r(), f = 1900 * 2.1 ** r(), a = (0.12 + 0.3 * r()) * (0.7 + 0.5 * (i / n));
      for (const [k, d, g] of [[1, 0.011, 1], [1.83, 0.013, 0.7], [2.71, 0.008, 0.45], [3.6, 0.004, 0.2]]) yield* strike(out, sr, when, f * k * (0.96 + 0.08 * r()), d * (0.7 + 0.6 * r()), a * g);
      yield* puff(out, sr, when, 3400, 0.8, 0.0006, 0.003, 1.2 * a, `ring${seed}${at}${i}`);
      if (i % 5 === 4) yield;
    }
    yield* rub(out, sr, at, len, r, { rate: () => 330, push: (u) => smooth(u / 0.15) * smooth((1 - u) / 0.1), res: [[1500, 3, 0.4], [2900, 4, 0.4]], ragged: 0.8, grit: 0.8, amp: 0.035 });
    yield* puff(out, sr, at, 620, 0.5, len * 0.8, 0.11, 0.42, `cloth${seed}${at}`, 950);
    yield* puff(out, sr, at + len * 0.95, 240, 0.7, 0.03, 0.07, 0.3, `fall${seed}${at}`);
  }
  return yield* trim(out, 0.5, sr, 0.004, 0.25);
}

// A knife into something baked: the top breaks, the middle gives, the point finds the dish, and it comes out again
export function* knife(sr, seed = 0) {
  const out = blank(2.4, sr), r = dice('knife', seed);
  for (let i = 0; i < 34; i++) yield* puff(out, sr, 0.03 + 0.22 * r(), 1300 + 3000 * r() ** 1.5, 2, 0.0005, 0.0015 + 0.003 * r(), 0.7 * r() ** 1.5, `crust${seed}${i}`);
  yield* puff(out, sr, 0.12, 520, 0.8, 0.12, 0.09, 0.5, `soft${seed}`, 330);
  yield* hit(out, sr, 0.42, r, [[2720, 0.03, 0.3], [4390, 0.022, 0.24], [880, 0.02, 0.4], [330, 0.03, 0.3]], 0.6, 1, [2600, 0.8, 0.002, 0.25]);
  yield;
  // Wet: a string of small bubbles closing behind the blade
  yield* puff(out, sr, 1.25, 700, 1, 0.16, 0.05, 0.32, `draw${seed}`, 1250);
  for (let i = 0; i < 26; i++) yield* strike(out, sr, 1.25 + 0.3 * r(), 420 + 1100 * r(), 0.004 + 0.005 * r(), 0.22 * r(), 0.5);
  yield* hit(out, sr, 1.62, r, [[3050, 0.05, 0.12], [5230, 0.03, 0.08]], 0.7);
  return yield* trim(out, 0.5, sr, 0.004, 0.2);
}
// A plug pushed home, and the thing on the end of it switched on
export function* plug(sr, seed = 0) {
  const out = blank(0.8, sr), r = dice('plug', seed);
  yield* rub(out, sr, 0.005, 0.13, r, { rate: () => 190, push: (u) => 0.3 + 0.7 * u, res: [[720, 3, 0.5], [1650, 4, 0.4], [3100, 4, 0.2]], ragged: 0.7, grit: 0.7, amp: 0.14 });
  yield* hit(out, sr, 0.14, r, [[236, 0.022, 0.5], [445, 0.017, 0.7], [960, 0.011, 0.5], [2150, 0.006, 0.3]], 0.8, 1, [1700, 0.8, 0.004, 0.5]);
  yield* hit(out, sr, 0.41, r, [[1880, 0.007, 0.6], [3240, 0.005, 0.4], [345, 0.014, 0.5]], 1, 1, [2800, 0.8, 0.0018, 0.5]);
  return yield* trim(out, 0.5, sr, 0.003, 0.15);
}

// A short laugh, mouth half shut: a push of breath, then the voice, falling a little each time.
// The throat makes a buzz, the mouth shapes it, and most of what is left is air.
export function* laugh(sr, seed = 0) {
  const r = dice('laugh', seed), pulses = [];
  let at = 0.12;
  for (let i = 0; i < 5; i++) { pulses.push({ at, len: 0.085 + 0.02 * r() + (i === 4 ? 0.09 : 0), pitch: [9, 10.5, 8, 5.5, 2][i] + 0.8 * r(), loud: [0.6, 1, 0.85, 0.6, 0.4][i] }); at += 0.165 + 0.012 * i + 0.02 * r(); }
  const w = noise(`gust${seed}`), fold = noise(`fold${seed}`), n = Math.round((at + 0.5) * sr), forms = [[790, 6, 1], [1380, 8, 0.5], [2850, 9, 0.22], [3900, 8, 0.08]].map(([f, q, a]) => [new Filter(sr, f * (0.96 + 0.08 * r()), q), a]);
  const throat = new Filter(sr, 1900, 0.6), air = new Filter(sr, 1500, 0.9), chest = new Filter(sr, 170, 0.7);
  let i = 0, p = 0, amp = 0, gasp = 0, uneven = 1, off = 0;
  const out = yield* fill(n, (c) => {
    const s = c / sr;
    while (i < pulses.length - 1 && s >= pulses[i + 1].at - 0.06) i++;
    const a = pulses[i], u = (s - a.at) / a.len, want = u > 0 && u < 1 ? a.loud * smooth(u / 0.25) * smooth((1 - u) / 0.55) : 0, puffed = Math.exp(-(((s - a.at + 0.022) / 0.024) ** 2)) + 0.5 * smooth(u) * smooth((1.9 - u) / 0.9);
    amp += (want - amp) * (1 - Math.exp(-1 / (0.007 * sr)));
    gasp += (a.loud * puffed - gasp) * (1 - Math.exp(-1 / (0.006 * sr)));
    const f = 208 * 2 ** ((a.pitch + 1.2 * Math.sin(Math.PI * Math.min(1, Math.max(0, u))) - 1.5 * u) / 12), dp = (f * (1 + off)) / sr;
    p += dp;
    if (p >= 1) { p -= 1; off = 0.012 * fold(); uneven = 1 + 0.16 * fold(); }
    const h = w(), x = throat.low(saw(p, dp)) * uneven * amp + (0.05 + 0.1 * amp) * h * gasp;
    let y = 0.1 * x;
    for (const [flt, g] of forms) y += g * flt.band(x);
    return chest.high(y) + 0.03 * gasp * air.band(h);
  });
  return yield* trim(out, 0.5, sr, 0.02, 0.15);
}

// How a space answers: a few early reflections, then a tail that darkens as it fades
export function* space(seconds, dark, first, sr) {
  const out = [];
  for (const side of ['L', 'R']) {
    const r = random(`space${side}${seconds}`), w = noise(`tail${side}${seconds}`), lp = new Filter(sr, 6000, 0.6), hp = new Filter(sr, 140, 0.7), n = Math.round(seconds * 1.15 * sr);
    const x = yield* fill(n, (i) => {
      const s = i / sr;
      if (!(i & 63)) lp.set(dark * (0.12 + 0.88 * Math.exp((-3.2 * s) / seconds)), 0.6);
      return hp.high(lp.low(w())) * Math.exp((-6.9 * s) / seconds) * smooth((s - first * 0.6) / (first * 3));
    });
    for (let i = 0; i < 9; i++) {
      const at = first * (1 + 5 * r()), a = (0.9 * (r() < 0.5 ? -1 : 1)) / (1 + at / first);
      yield* puff(x, sr, at, dark * 0.35, 0.6, 0.0004, 0.0007, a * 2.2, `e${side}${i}`);
    }
    out.push(yield* trim(x, 0.6, sr, 0.0002, seconds * 0.2));
  }
  return out;
}
