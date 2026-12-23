// Single sounds: feet, paper, bells, the power going and coming back, and the
// small sounds of the notebook. Each is a job that returns samples.
import { Filter, TAU, fill, noise, random, sine, smooth, trim } from './dsp.js';
import { hz, midi } from './violin.js';

// A struck thing: a sine that dies away. The first moment is eased so it never ticks.
export function* strike(out, sr, at, f, decay, amp, bend = 0) {
  const i0 = Math.round(at * sr), n = Math.min(Math.round(decay * 7 * sr), out.length - i0), die = Math.exp(-1 / (decay * sr)), settle = Math.exp(-45 / sr); let p = 0, e = amp, b = bend;
  for (let i = 0; i < n; i++) { p += (f * (1 + b)) / sr; out[i0 + i] += e * sine(p) * Math.min(1, (i / sr) * 900); e *= die; b *= settle; if ((i & 4095) === 4095) yield; }
}
// A puff of filtered noise with its own rise and fall
export function* puff(out, sr, at, f, q, rise, fall, amp, seed, f2 = f) {
  const flt = new Filter(sr, f, q), r = noise(seed), i0 = Math.round(at * sr), n = Math.min(Math.round((rise + fall * 6) * sr), out.length - i0);
  for (let i = 0; i < n; i++) { const s = i / sr; if (f2 !== f && !(i & 63)) flt.set(f * (f2 / f) ** Math.min(1, s / (rise + fall))); out[i0 + i] += amp * flt.band(r()) * (s < rise ? smooth(s / rise) : Math.exp(-(s - rise) / fall)); if ((i & 1023) === 1023) yield; }
}
const blank = (seconds, sr) => new Float32Array(Math.round(seconds * sr));

// thumps [Hz, seconds, level], the scuff of the sole, and how much later the toe lands
const FLOORS = {
  wood: { thumps: [[78, 0.05, 1], [131, 0.036, 0.7], [212, 0.022, 0.4], [345, 0.016, 0.22], [560, 0.009, 0.1]], scuff: [850, 0.012, 0.5], toe: 0.085 },
  stair: { thumps: [[96, 0.03, 0.8], [188, 0.022, 0.5], [420, 0.012, 0.3], [1180, 0.007, 0.16], [1910, 0.005, 0.08]], scuff: [1700, 0.014, 0.6], toe: 0.07 },
  tile: { thumps: [[105, 0.026, 0.8], [240, 0.014, 0.4], [1350, 0.007, 0.2], [2300, 0.005, 0.12]], scuff: [2100, 0.011, 0.6], toe: 0.08 },
  carpet: { thumps: [[66, 0.05, 1], [108, 0.034, 0.55]], scuff: [380, 0.026, 0.5], toe: 0.09 },
};
export function* step(floor, seed, sr) {
  const r = random(`${floor}${seed}`), out = blank(0.42, sr);
  if (floor === 'snow') {
    // Packed crystals giving way: hundreds of tiny breaks, crowded at the heel and again at the toe
    for (let i = 0; i < 170; i++) { const toe = r() < 0.45, at = 0.02 + (toe ? 0.13 : 0) + 0.11 * r() ** 1.5; yield* puff(out, sr, at, 700 + 2600 * r() ** 2, 2.5, 0.0006, 0.0016 + 0.003 * r(), (0.2 + r()) * (toe ? 0.6 : 1), `c${seed}${i}`); if (i % 8 === 7) yield; }
    yield* puff(out, sr, 0.01, 260, 1, 0.02, 0.04, 2.2, `p${seed}`);
    return yield* trim(out, 0.5, sr);
  }
  const { thumps, scuff, toe } = FLOORS[floor], size = 0.93 + 0.14 * r();
  for (const [at, k] of [[0.004, 1], [0.004 + toe * (0.85 + 0.3 * r()), 0.32 + 0.16 * r()]]) {
    for (const [f, d, a] of thumps) yield* strike(out, sr, at, f * size * (0.97 + 0.06 * r()), d, a * k * (0.75 + 0.5 * r()), 0.12);
    yield* puff(out, sr, at, scuff[0] * size, 0.9, 0.002, scuff[1], scuff[2] * k, `s${floor}${seed}${k}`);
    yield;
  }
  return yield* trim(out, 0.5, sr);
}
// A loaded board: it sticks and slips, faster as the weight comes on
export function* creak(seed, sr) {
  const r = random(`creak${seed}`), n = Math.round(0.42 * sr), base = 34 + 22 * r(), res = [410, 760, 1240].map((f) => new Filter(sr, f * (0.85 + 0.3 * r()), 11));
  let p = 0;
  const out = yield* fill(n, (i) => { const u = i / n; p += (base * (1 + 0.9 * Math.sin(Math.PI * u))) / sr; let x = 0; if (p >= 1) { p -= 1 + 0.12 * (r() - 0.5); x = 14 * Math.sin(Math.PI * u) ** 2 * (0.6 + 0.4 * r()); } return res[0].band(x) + 0.7 * res[1].band(x) + 0.35 * res[2].band(x); });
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
  yield* puff(out, sr, 0, 240, 0.7, 0.09, 0.09, 1, 'c1', 150); yield; yield* puff(out, sr, 0.05, 1500, 0.6, 0.12, 0.06, 0.16, 'c2');
  return yield* trim(out, 0.5, sr, 0.02, 0.1);
}

// One stroke of a church bell a long way off, over snow
export function* bell(sr) {
  const out = blank(9, sr);
  for (const [k, d, a] of [[0.5, 2.6, 0.7], [1, 1.9, 1], [1.183, 1.3, 0.7], [1.506, 1.0, 0.45], [2, 0.9, 0.6], [2.51, 0.5, 0.25], [3.01, 0.35, 0.16]]) { yield* strike(out, sr, 0.01, 311 * k, d, a * 0.5); yield* strike(out, sr, 0.01, 311 * k * 1.0016, d, a * 0.5); yield; }
  return yield* trim(out, 0.5, sr, 0.03, 1.5);
}

// The contactor in the basement drops out, two relays follow it up the building,
// then everything that was turning runs down, and hot metal starts to tick.
export const DEATH_AT = 0.5; // seconds into the sound that the power fails
export function* death(sr) {
  const n = Math.round(13 * sr), L = blank(13, sr), R = blank(13, sr), Z = DEATH_AT, r = random('death');
  const clack = function* (at, size, amp, pan) {
    for (const [out, side] of [[L, 1 - pan], [R, pan]]) {
      for (const [f, d, a] of [[47, 0.13, 1], [71, 0.09, 0.8], [118, 0.06, 0.5], [640, 0.018, 0.2], [1130, 0.012, 0.16], [2240, 0.008, 0.08]]) yield* strike(out, sr, at + (side < 0.5 ? 0.0004 : 0), f * size, d, a * amp * side, 0.1);
      yield* puff(out, sr, at, 1500 * size, 0.8, 0.001, 0.009, 0.5 * amp * side, `k${at}`); yield* puff(out, sr, at + 0.014, 420 * size, 1, 0.004, 0.05, 0.35 * amp * side, `b${at}`);
    }
  };
  yield* clack(Z, 1, 1, 0.5); yield; yield* clack(Z + 0.115, 1.7, 0.34, 0.3); yield; yield* clack(Z + 0.34, 2.1, 0.2, 0.74); yield; yield* clack(Z + 0.93, 1.5, 0.1, 0.4); yield;
  // Motors running down: the hum sags and slows until it is only separate turns
  let p = 0; const soft = new Filter(sr, 420, 0.7);
  const sag = yield* fill(Math.round(3.6 * sr), (i) => { const s = i / sr, k = Math.exp(-s / 0.95); p += (120 * (0.06 + 0.94 * k)) / sr; const w = Math.sin(TAU * p) + 0.5 * Math.sin(TAU * p * 2) + 0.4 * Math.sin(TAU * p * 0.5) + 0.22 * Math.sin(TAU * p * 3); return soft.low(w) * 0.2 * Math.exp(-s / 0.85) * smooth(s / 0.03) * smooth((3.6 - s) / 0.6); });
  sag.forEach((v, i) => { const j = i + Math.round(Z * sr); L[j] += v * 0.9; R[j] += v; });
  // The exhale: air slowing in the ducts and the shafts
  for (const [out, seed] of [[L, 'exL'], [R, 'exR']]) {
    const a = noise(seed), wide = new Filter(sr, 700, 0.6), hollow = new Filter(sr, 190, 2.2);
    for (let i = 0; i < n; i++) {
      const s = i / sr - Z;
      if (s > 0) { if (!(i & 63)) { const k = Math.exp(-s / 2.3); wide.set(120 + 760 * k); hollow.set(74 + 150 * k); } const x = a(); out[i] += (wide.low(x) * 0.3 + hollow.band(x) * 0.42) * smooth(s / 0.5) * Math.exp(-Math.max(0, s - 0.5) / 2.1); }
      if ((i & 511) === 511) yield;
    }
  }
  for (let i = 0, at = Z + 2.6; i < 9; i++, at += 0.45 + 1.3 * r()) { const f = 1500 + 2100 * r(), a = 0.02 + 0.03 * r(), k = r(); if (at < 12.4) { yield* strike(L, sr, at, f, 0.016, a * (1 - k)); yield* strike(R, sr, at, f, 0.016, a * k); yield* strike(L, sr, at, f * 1.61, 0.009, a * 0.4); } }
  yield* trim(L, 0.55, sr, 0.01, 1); yield* trim(R, 0.55, sr, 0.01, 1);
  return [L, R];
}
// And back: the contactor chatters, holds, and the building breathes in.
export function* birth(sr) {
  const S = 9, n = S * sr, L = blank(S, sr), R = blank(S, sr);
  for (const [at, amp, size] of [[0.02, 0.4, 1.3], [0.24, 0.16, 1.9], [0.55, 0.2, 1.7], [0.98, 0.26, 1.6], [1.5, 1, 1.06], [1.66, 0.3, 1.9], [2.2, 0.16, 2.2]]) {
    for (const [out, k] of [[L, 1], [R, 0.85]]) { for (const [f, d, a] of [[52, 0.11, 1], [83, 0.07, 0.7], [690, 0.015, 0.2], [1270, 0.01, 0.14]]) yield* strike(out, sr, at, f * size, d, a * amp * k, 0.08); yield* puff(out, sr, at, 1400 * size, 0.8, 0.001, 0.008, 0.4 * amp * k, `r${at}`); }
    yield;
  }
  let p = 0; const soft = new Filter(sr, 380, 0.7);
  const rise = yield* fill(Math.round(7 * sr), (i) => { const s = i / sr, k = 1 - Math.exp(-s / 0.5); p += (120 * k) / sr; return soft.low(Math.sin(TAU * p) + 0.45 * Math.sin(TAU * 2 * p) + 0.3 * Math.sin(TAU * p * 0.5)) * 0.13 * smooth(s / 0.8) * smooth((7 - s) / 5); });
  rise.forEach((v, i) => { const j = i + Math.round(1.5 * sr); if (j < n) { L[j] += v; R[j] += v * 0.9; } });
  for (const [out, seed] of [[L, 'inL'], [R, 'inR']]) {
    const a = noise(seed), wide = new Filter(sr, 200, 0.6);
    for (let i = 0; i < n; i++) { const s = i / sr - 1.5; if (s > 0) { if (!(i & 63)) wide.set(130 + 520 * smooth(s / 2.6)); out[i] += wide.low(a()) * 0.22 * smooth(s / 2.4) * smooth((7.4 - s) / 4.5); } if ((i & 511) === 511) yield; }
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
  *pin(sr) { const out = blank(1.6, sr); yield* puff(out, sr, 0, 1900, 1, 0.002, 0.006, 0.5, 'pin'); yield* strike(out, sr, 0.002, 190, 0.03, 0.8); yield; yield* felt(out, sr, 0.03, hz(74), 0.34, 0.6); return yield* trim(out, 0.3, sr, 0.001, 0.3); },
  *notebook(sr) {
    const out = blank(1.5, sr), r = random('book');
    yield* puff(out, sr, 0, 420, 0.7, 0.07, 0.05, 0.8, 'n1'); yield* strike(out, sr, 0.1, 118, 0.035, 0.35); yield;
    yield* puff(out, sr, 0.14, 1700, 0.7, 0.2, 0.09, 0.5, 'n2', 3600); yield;
    for (let i = 0; i < 18; i++) yield* puff(out, sr, 0.18 + 0.4 * r(), 1500 + 2500 * r(), 2, 0.002, 0.006 * r() + 0.003, 0.3 * r(), `n${i}`);
    yield* puff(out, sr, 0.6, 330, 0.8, 0.015, 0.05, 0.6, 'n3'); return yield* trim(out, 0.22, sr, 0.02, 0.2);
  },
  // Two low notes that lean on each other and sink. A shake of the head, not a buzzer.
  *wrong(sr) { const out = blank(2.6, sr); yield* felt(out, sr, 0.01, hz(53), 0.9, 0.8); yield* felt(out, sr, 0.01, hz(54), 0.35, 0.5); yield; yield* felt(out, sr, 0.27, hz(50), 0.8, 1); return yield* trim(out, 0.3, sr, 0.004, 0.6); },
  // The tune itself, small and bright, ending on an open chord
  *solved(sr, melody = []) {
    const out = blank(7.5, sr), tune = melody.map((n) => midi(n.note)).filter((m) => m != null).slice(0, 5), base = tune.length > 2 ? tune : [67, 71, 74, 79, 78];
    const last = base.at(-1), low = 43 + ((last - 43) % 12);
    for (let i = 0; i < base.length; i++) { yield* felt(out, sr, 0.02 + i * 0.24, hz(base[i] + (base[i] < 72 ? 12 : 0)), 0.5 + 0.06 * i, 1.1); yield; }
    const t = 0.02 + base.length * 0.24;
    for (const [i, m] of [low, low + 7, low + 12, low + 19, low + 24, low + 31].entries()) { yield* felt(out, sr, t + i * 0.035, hz(m), 0.55 - i * 0.05, 2.1); yield; }
    return yield* trim(out, 0.42, sr, 0.004, 2);
  },
};
