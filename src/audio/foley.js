// Single sounds: feet, paper, bells, the power going and coming back, and the
// small sounds of the notebook. Each is a job that returns samples.
import { Filter, TAU, fill, noise, random, sine, smooth, trim } from './dsp.js';
import { hz, midi } from './violin.js';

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
export const blank = (seconds, sr) => new Float32Array(Math.round(seconds * sr));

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
