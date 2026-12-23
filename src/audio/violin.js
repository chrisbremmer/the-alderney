// A solo violin. The melody is only notes and lengths; the playing (bows, slurs,
// slides, vibrato, the shape of a phrase) is worked out here. Then a bowed string
// is run through the resonances of a wooden body, sample by sample.
import { Filter, TAU, clamp, mix, noise, random, smooth, trim, wander } from './dsp.js';

export const BEAT = 60 / 63; // seconds
export const REST = 4; // beats of quiet before the tune comes round again
const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// 'A4', 'C#5', 'Bb3' or a MIDI number. Anything else is a rest.
export function midi(note) {
  if (typeof note === 'number') return note;
  const m = /^([A-Ga-g])([#♯b♭]?)(-?\d)$/.exec(note ?? '');
  return m ? NAMES[m[1].toUpperCase()] + (m[2] ? (/[#♯]/.test(m[2]) ? 1 : -1) : 0) + 12 * (+m[3] + 1) : null;
}
export const hz = (m) => 440 * 2 ** ((m - 69) / 12);

// Decides how the notes are played. Times are in seconds from the start.
export function phrase(melody) {
  let beat = 0;
  const notes = melody.map(({ note, beats }) => { const n = { m: midi(note), beat, beats }; beat += beats; return n; });
  const total = beat, middle = notes.map((n) => n.beats).sort((a, b) => a - b)[notes.length >> 1] ?? 1;
  const phrases = [], r = random('hands'); let now = [];
  const close = () => { if (now.length) phrases.push(now); now = []; };
  for (const n of notes) {
    if (n.m == null) { close(); continue; }
    now.push(n);
    if (n.beats >= Math.max(2, middle * 1.9) && n.beat + n.beats - now[0].beat >= 6) close();
  }
  close();
  const all = phrases.flat(), lowest = Math.min(...all.map((n) => n.m)), span = Math.max(5, Math.max(...all.map((n) => n.m)) - lowest);
  phrases.forEach((p, pi) => {
    const t0 = p[0].beat, len = p.at(-1).beat + p.at(-1).beats - t0;
    // Each phrase leans towards its highest note and lets go after it. Tempo gives a little at both ends.
    const time = (b) => { const u = (b - t0) / len; return (t0 + len * (u + (0.09 / TAU) * Math.sin(TAU * u))) * BEAT; };
    const top = p.reduce((a, n) => (n.m >= a.m && n.beats >= a.beats * 0.5 ? n : a)), peak = clamp((top.beat - t0 + top.beats * 0.3) / len, 0.25, 0.85);
    let bow = 0;
    p.forEach((n, i) => {
      const was = p[i - 1], u = (n.beat - t0) / len, arch = u < peak ? smooth(u / peak) : 1 - 0.75 * smooth((u - peak) / (1 - peak));
      n.at = time(n.beat); n.end = time(n.beat + n.beats); n.dur = n.end - n.at;
      n.loud = 0.36 + 0.42 * arch + 0.2 * ((n.m - lowest) / span) - (pi === phrases.length - 1 ? 0.12 * u : 0);
      n.first = !i; n.last = i === p.length - 1; n.final = n.last && pi === phrases.length - 1;
      n.bow = !i || was.m === n.m || bow + n.beats > 3.01; bow = n.bow ? n.beats : bow + n.beats;
      const jump = was ? Math.abs(n.m - was.m) : 0;
      // One or two slides a phrase, into the notes that matter. More would be syrup.
      n.slide = !!was && jump >= 3 && jump <= 9 && (n === top || (n.last && n.beats >= 2)) && n.m > was.m - 8;
      n.heart = n === top || n.last ? 1 : 0.55 + 0.35 * r();
      n.was = was?.m ?? n.m;
    });
    if (p.length) p.at(-1).end -= Math.min(0.12, p.at(-1).dur * 0.12);
  });
  return { notes: all, seconds: (total + REST) * BEAT };
}

// Body: the air in the box, the main plate modes, then a thicket of small ones
// that peak at the bridge's own resonance near 2.6 kHz. As vibrato sweeps the
// harmonics across the thicket each one flickers, which is what sounds like wood.
export const MODES = (() => {
  const r = random('body'), out = [[274, 13, 1.05], [402, 14, 0.62], [462, 26, 1.0], [548, 26, 1.12]];
  for (let f = 640, i = 0; f < 8200; f *= 1 + 0.052 + 0.05 * r(), i++) {
    const hill = Math.exp(-((Math.log2(f / 2550) / 0.52) ** 2)), low = Math.exp(-((Math.log2(f / 820) / 0.45) ** 2));
    out.push([f, 13 + 15 * r(), (i % 2 ? -1 : 1) * (0.2 + 0.62 * low + 0.95 * hill) * (0.6 + 0.65 * r()) * Math.min(1, (3900 / f) ** 1.35)]);
  }
  return out;
})();
export function body(f) {
  let re = 0.05, im = 0;
  for (const [c, q, g] of MODES) { const d = q * (f / c - c / f), k = g / (1 + d * d); re += k; im -= k * d; }
  return Math.hypot(re, im);
}
const loudness = (m, bright) => { let s = 0; for (let h = 1, f = hz(m); h * f < 7000; h++) s += (body(h * f) / h / (1 + (h * f / corner(bright)) ** 2)) ** 2; return Math.sqrt(s); };
const corner = (bright) => 1100 + 4300 * bright;

// The same modes as one tight loop: this is where nearly all the time goes.
function resonator(sr) {
  const n = MODES.length, [A, B, C, y1, y2] = Array.from({ length: 5 }, () => new Float64Array(n)); let x1 = 0, x2 = 0;
  MODES.forEach(([f, q, g], i) => { const w = (TAU * f) / sr, a = Math.sin(w) / (2 * q); A[i] = (g * a) / (1 + a); B[i] = (2 * Math.cos(w)) / (1 + a); C[i] = (a - 1) / (1 + a); });
  return (x) => {
    const d = x - x2; let sum = 0; x2 = x1; x1 = x;
    for (let i = 0; i < n; i++) { const y = A[i] * d + B[i] * y1[i] + C[i] * y2[i]; y2[i] = y1[i]; y1[i] = y; sum += y; }
    return sum;
  };
}

const STEP = 48;
export function* perform(melody, sr) {
  const { notes, seconds } = phrase(melody), n = Math.round(seconds * sr), out = new Float32Array(n);
  if (!notes.length) return out;
  // A player evens out the body's strong and weak notes, but never completely.
  const even = new Map(); for (const { m } of notes) even.set(m, loudness(m, 0.5) ** -0.7);
  const hiss = noise('rosin'), wobble = noise('bow'), box = resonator(sr);
  const round1 = new Filter(sr, 3000, 0.6), scrape = new Filter(sr, 3400, 0.7), rumble = new Filter(sr, 150, 0.7), hair = new Filter(sr, 1900, 0.8);
  // The other strings ring along faintly with whatever they agree with.
  const open = [55, 62, 69, 76].map((m) => ({ line: new Float32Array(Math.round(sr / hz(m))), i: 0, was: 0 }));
  let i = 0, phase = 0, amp = 0, pitch = notes[0].m, bright = 0, grit = 0, jitter = 0, vibPhase = 0;

  for (let c = 0; c < n; c += STEP) {
    const s = c / sr;
    while (i < notes.length - 1 && s >= notes[i + 1].at) i++;
    const a = notes[i], next = notes[i + 1], into = s - a.at, left = a.end - s, joined = next && !next.first;
    // Left hand
    let m = a.m;
    if (!a.first && !a.slide && into < 0.02) m = mix(a.was, a.m, smooth(into / 0.02));
    if (joined && next.slide) { const len = Math.min(0.11, a.dur * 0.3), k = (s - (next.at - len)) / len; if (k > 0) m = mix(a.m, next.m, smooth(k) ** 1.5); }
    const long = clamp((a.dur - 0.25) / 0.7), wait = a.bow ? 0.13 : 0.05;
    const vib = smooth((into - wait) / 0.42) * (0.35 + 0.65 * long) * (a.final ? 1 - 0.55 * smooth((into / a.dur - 0.45) / 0.5) : 1);
    vibPhase += (TAU * (5.35 + 0.5 * a.loud + 0.28 * wander(s * 0.9, 3)) * STEP) / sr;
    const reach = (0.1 + 0.13 * a.loud) * a.heart * vib * (1 + 0.2 * wander(s * 1.7, 5));
    const target = m + reach * (Math.sin(vibPhase) - 0.12) + 0.022 * wander(s * 6, 7) + 0.012 * wander(s * 23, 8) - (a.bow ? 0.1 * Math.exp(-Math.max(0, into) / 0.03) : 0);
    // Right hand
    const soft = a.first ? 0.17 : 0.055, u = clamp(into / a.dur);
    let force = a.loud * (1 + (a.dur > 1.1 ? 0.2 * Math.sin(Math.PI * Math.min(1, u * 1.15)) : 0)) * (1 + 0.035 * wander(s * 3.1, 11));
    if (a.bow) force *= mix(a.first ? 0 : 0.34, 1, smooth(into / soft));
    if (a.last) force *= smooth(left / (a.final ? a.dur * 0.72 : Math.min(0.34, a.dur * 0.4)));
    else if (joined && next.bow) force *= mix(0.34, 1, smooth(left / 0.05));
    else if (!a.bow) force *= 1 - 0.16 * Math.exp(-((into / 0.03) ** 2));
    if (into < 0 || left < 0) force = 0;
    const bite = a.bow && into >= 0 ? Math.exp(-into / (a.first ? 0.06 : 0.035)) : 0;
    const toBright = clamp(force * 0.95 + 0.07 * Math.sin(vibPhase) * vib - 0.12), toGrit = 0.05 + 0.16 * bite + 0.05 * (1 - force);
    const toAmp = force ** 1.6 * (even.get(a.m) ?? 1), k = 1 / STEP, amp0 = amp, pitch0 = pitch, grit0 = grit, end = Math.min(STEP, n - c);
    bright += (toBright - bright) * 0.12; round1.set(corner(bright));
    // Hold the last pitch while the bow is off, so nothing slides in silence
    if (force > 0) pitch = target;
    const f0 = hz(pitch0) / sr, f1 = hz(pitch) / sr;
    for (let j = 0; j < end; j++) {
      amp = amp0 + (toAmp - amp0) * k * (j + 1); grit = grit0 + (toGrit - grit0) * k * (j + 1);
      const dp = (f0 + ((f1 - f0) * (j + 1)) / STEP) * (1 + jitter);
      phase += dp;
      if (phase >= 1) { phase -= 1; jitter = 0.0022 * wobble() * (1 + 3 * bite); }
      // Stick and slip: a sawtooth with its corner rounded by the bow, and hiss that comes in puffs as the string lets go
      let saw = 1 - 2 * phase;
      if (phase < dp) { const x = phase / dp; saw += x + x - x * x - 1; } else if (phase > 1 - dp) { const x = (phase - 1) / dp; saw += x * x + x + x + 1; }
      const slip = phase < 0.16 ? 1 : 0.3, h = hiss();
      const x = amp * (round1.low(saw) + grit * slip * (scrape.band(h) * 1.6 + hair.low(h) * 0.5));
      const y = 0.05 * x + box(x);
      let ring = 0;
      for (const w of open) { const v = w.line[w.i]; w.was += (v - w.was) * 0.55; w.line[w.i] = y * 0.012 + w.was * 0.9945; w.i = (w.i + 1) % w.line.length; ring += v; }
      out[c + j] = rumble.high(y + ring * 0.5);
    }
    if ((c / STEP) % 6 === 5) yield;
  }
  return yield* trim(out, 0.5, sr, 0.01, 0.3);
}
