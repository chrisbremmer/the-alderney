// A solo violin. The melody is only notes and lengths; the playing (bows, slurs,
// slides, vibrato, the shape of a phrase) is worked out here. Then a bowed string
// is run through the resonances of a wooden body, sample by sample.
import { Filter, TAU, clamp, hash, mix, noise, random, saw, smooth, trim, wander } from './dsp.js';

export const BEAT = 1 / 1.12; // seconds. The bow arm in poses.js keeps the same time.
export const REST = 4; // beats of quiet before the tune comes round again
export const VIOLIN_RATE = 32000; // nothing a violin does through a window needs more
const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// 'A4', 'C#5', 'Bb3' or a MIDI number. Anything else is a rest.
export function midi(note) {
  if (typeof note === 'number') return note;
  const m = /^([A-Ga-g])([#♯b♭]?)(-?\d)$/.exec(note ?? '');
  if (!m) return null;
  const bend = m[2] ? (/[#♯]/.test(m[2]) ? 1 : -1) : 0;
  return NAMES[m[1].toUpperCase()] + bend + 12 * (+m[3] + 1);
}
export const hz = (m) => 440 * 2 ** ((m - 69) / 12);

function phrasesOf(notes) {
  const middle = notes.map((n) => n.beats).sort((a, b) => a - b)[notes.length >> 1] ?? 1, out = [];
  let now = [];
  const close = () => {
    if (now.length) out.push(now);
    now = [];
  };
  for (const n of notes) {
    if (n.m == null) {
      close();
      continue;
    }
    now.push(n);
    if (n.beats >= Math.max(2, middle * 1.9) && n.beat + n.beats - now[0].beat >= 6) close();
  }
  close();
  return out;
}

// Decides how the notes are played. Times are in seconds from the start.
// hands: whose playing it is. Every name has its own habits, and the tune stays the tune.
export function phrase(melody, hands = '', rest = REST) {
  let beat = 0;
  const notes = melody.map(({ note, beats }) => {
    const n = { m: midi(note), beat, beats };
    beat += beats;
    return n;
  });
  const total = beat, r = random(`hands${hands}`), phrases = phrasesOf(notes);
  const all = phrases.flat(), pitches = all.map((n) => n.m), lowest = Math.min(...pitches), span = Math.max(5, Math.max(...pitches) - lowest);
  const slur = 2.6 + 1.2 * r(), sway = 0.07 + 0.05 * r(); // beats to a bow, and how much the tempo gives

  phrases.forEach((p, pi) => {
    const t0 = p[0].beat, len = p.at(-1).beat + p.at(-1).beats - t0;
    // Each phrase leans towards its highest note and lets go after it. Tempo gives a little at both ends.
    const time = (b) => { const u = (b - t0) / len; return (t0 + len * (u + (sway / TAU) * Math.sin(TAU * u))) * BEAT; };
    const top = p.reduce((a, n) => (n.m >= a.m && n.beats >= a.beats * 0.5 ? n : a));
    const peak = clamp((top.beat - t0 + top.beats * 0.3) / len, 0.25, 0.85), end = pi === phrases.length - 1;
    let bow = 0;
    p.forEach((n, i) => {
      const was = p[i - 1], u = (n.beat - t0) / len, arch = u < peak ? smooth(u / peak) : 1 - 0.75 * smooth((u - peak) / (1 - peak));
      n.at = time(n.beat);
      n.end = time(n.beat + n.beats);
      n.dur = n.end - n.at;
      n.loud = 0.42 + 0.36 * arch + 0.2 * ((n.m - lowest) / span) - (end ? 0.12 * u : 0) + 0.06 * (r() - 0.5);
      n.first = !i;
      n.last = i === p.length - 1;
      n.final = n.last && end;
      n.bow = !i || was.m === n.m || bow + n.beats > slur + 0.01;
      bow = n.bow ? n.beats : bow + n.beats;
      // One or two slides a phrase, into the notes that matter. More would be syrup.
      const jump = was ? Math.abs(n.m - was.m) : 0, matters = n === top || (n.last && n.beats >= 2);
      n.slide = !!was && jump >= 3 && jump <= 9 && matters && n.m > was.m - 8 && r() < 0.8;
      n.heart = n === top || n.last ? 1 : 0.62 + 0.38 * r();
      n.swell = 0.3 + 0.55 * r(); // where in a long note the bow leans hardest
      n.was = was?.m ?? n.m;
    });
    p.at(-1).end -= Math.min(0.12, p.at(-1).dur * 0.12);
  });
  return { notes: all, seconds: (total + rest) * BEAT };
}

// Body: the air in the box, the main plate modes, then a thicket of small ones
// that peak at the bridge's own resonance near 2.6 kHz. As vibrato sweeps the
// harmonics across the thicket each one flickers, which is what sounds like wood.
export const MODES = (() => {
  const r = random('body'), out = [[274, 13, 1.05], [402, 14, 0.62], [462, 26, 1.0], [548, 26, 1.12]];
  for (let f = 640, i = 0; f < 9500; f *= 1.052 + 0.05 * r(), i++) {
    const hill = Math.exp(-((Math.log2(f / 2700) / 0.62) ** 2)), low = Math.exp(-((Math.log2(f / 820) / 0.45) ** 2));
    const size = (0.24 + 0.62 * low + 0.9 * hill) * (0.6 + 0.65 * r()) * Math.min(1, (4600 / f) ** 1.2);
    out.push([f, 13 + 15 * r(), (i % 2 ? -1 : 1) * size]);
  }
  return out;
})();
export function body(f) {
  let re = 0.05, im = 0;
  for (const [c, q, g] of MODES) {
    const d = q * (f / c - c / f), k = g / (1 + d * d);
    re += k;
    im -= k * d;
  }
  return Math.hypot(re, im);
}
// The harder the bow leans, the sharper the corner it puts in the string
const corner = (bright) => 1750 + 4600 * bright;
function loudness(m, bright) {
  let s = 0;
  for (let h = 1, f = hz(m); h * f < 7000; h++) s += (body(h * f) / h / (1 + (h * f / corner(bright)) ** 2)) ** 2;
  return Math.sqrt(s);
}

// The same modes as one tight loop: this is where nearly all the time goes.
function resonator(sr) {
  const n = MODES.length, [A, B, C, y1, y2] = Array.from({ length: 5 }, () => new Float64Array(n));
  let x1 = 0, x2 = 0;
  MODES.forEach(([f, q, g], i) => {
    const w = (TAU * f) / sr, a = Math.sin(w) / (2 * q);
    A[i] = (g * a) / (1 + a);
    B[i] = (2 * Math.cos(w)) / (1 + a);
    C[i] = (a - 1) / (1 + a);
  });
  return (x) => {
    const d = x - x2;
    let sum = 0;
    x2 = x1;
    x1 = x;
    for (let i = 0; i < n; i++) {
      const y = A[i] * d + B[i] * y1[i] + C[i] * y2[i];
      y2[i] = y1[i];
      y1[i] = y;
      sum += y;
    }
    return sum;
  };
}

// The left hand: the pitch meant at a moment, before vibrato
function finger(a, next, s) {
  const into = s - a.at;
  if (!a.first && !a.slide && into < 0.02) return mix(a.was, a.m, smooth(into / 0.02));
  if (next && !next.first && next.slide) {
    const len = Math.min(0.13, a.dur * 0.3), k = (s - (next.at - len)) / len;
    if (k > 0) return mix(a.m, next.m, smooth(k) ** 1.5);
  }
  return a.m;
}

// The right hand: how hard the bow is pulling
function bowing(a, was, next, s) {
  const into = s - a.at, left = a.end - s, u = clamp(into / a.dur), joined = next && !next.first;
  if (into < 0 || left < 0) return 0;
  // Loudness flows from note to note; only the bow starts afresh
  let force = a.loud;
  if (u < 0.5 && !a.first) force = mix((a.loud + was.loud) / 2, a.loud, smooth(u * 2));
  else if (u > 0.5 && joined) force = mix(a.loud, (a.loud + next.loud) / 2, smooth(u * 2 - 1));
  // A long note is never left alone: it grows, leans, and gives a little
  if (a.dur > 0.9) force *= 0.9 + 0.32 * Math.exp(-(((u - a.swell) / 0.32) ** 2));
  if (a.bow) force *= mix(a.first ? 0 : 0.72, 1, smooth(into / (a.first ? 0.17 : 0.06)));
  if (a.last) force *= smooth(left / (a.final ? a.dur * 0.72 : Math.min(0.34, a.dur * 0.4)));
  else if (joined && next.bow) force *= mix(0.72, 1, smooth(left / 0.05));
  else if (!a.bow) force *= 1 - 0.12 * Math.exp(-((into / 0.03) ** 2));
  return force;
}

const STEP = 32;
function* play(melody, sr, hands, rest) {
  const { notes, seconds } = phrase(melody, hands, rest), n = Math.round(seconds * sr), out = new Float32Array(n);
  if (!notes.length) return out;
  // A player evens out the body's strong and weak notes, but never completely.
  const even = new Map();
  for (const { m } of notes) even.set(m, loudness(m, 0.4) ** -0.7);
  const seed = hash(hands) % 50, habit = random(`habit${hands}`), speed = 5.2 + 0.5 * habit(), width = 0.92 + 0.22 * habit();
  const hiss = noise(`rosin${hands}`), wobble = noise(`bow${hands}`), box = resonator(sr);
  const string = new Filter(sr, 3000, 0.6), scrape = new Filter(sr, 3600, 0.5), hair = new Filter(sr, 1500, 0.7), rumble = new Filter(sr, 150, 0.7);
  // The other strings ring along faintly with whatever they agree with.
  const open = [55, 62, 69, 76].map((m) => ({ line: new Float32Array(Math.round(sr / hz(m))), i: 0, was: 0 }));
  let i = 0, phase = 0, amp = 0, pitch = notes[0].m, bright = 0, grit = 0, jitter = 0, turn = 0;

  for (let c = 0; c < n; c += STEP) {
    const s = c / sr;
    while (i < notes.length - 1 && s >= notes[i + 1].at) i++;
    const a = notes[i], next = notes[i + 1], into = s - a.at;
    const long = clamp((a.dur - 0.25) / 0.7), wait = a.bow ? 0.13 : 0.05, tail = a.final ? 1 - 0.55 * smooth((into / a.dur - 0.45) / 0.5) : 1;
    const vib = smooth((into - wait) / 0.42) * (0.35 + 0.65 * long) * tail;
    turn += (TAU * (speed + 0.5 * a.loud + 0.3 * wander(s * 0.9, seed + 3)) * STEP) / sr;
    const reach = (0.2 + 0.17 * a.loud) * width * a.heart * vib * (1 + 0.2 * wander(s * 1.7, seed + 5)), roll = Math.sin(turn);
    // The finger rolls back from the note, hardly ever past it, and is never quite still
    const drift = 0.022 * wander(s * 6, seed + 7) + 0.012 * wander(s * 23, seed + 8), catching = a.bow ? 0.1 * Math.exp(-Math.max(0, into) / 0.03) : 0;
    const target = finger(a, next, s) + reach * (roll - 0.1) + drift - catching;

    const pressure = 1 + 0.07 * wander(s * 1.3, seed + 11) + 0.04 * wander(s * 4.1, seed + 12) + 0.11 * vib * Math.sin(turn + 0.6);
    const force = bowing(a, notes[i - 1], next, s) * pressure, bite = a.bow && into >= 0 ? Math.exp(-into / (a.first ? 0.07 : 0.045)) : 0;
    const toBright = clamp(force * 0.95 + 0.1 * roll * vib - 0.1), toGrit = 0.34 + 1.5 * bite + 0.22 * (1 - force);
    const toAmp = force ** 1.6 * even.get(a.m), amp0 = amp, pitch0 = pitch, grit0 = grit, end = Math.min(STEP, n - c);
    bright += (toBright - bright) * 0.12;
    string.set(corner(bright));
    // Hold the last pitch while the bow is off, so nothing slides in silence
    if (force > 0) pitch = target;
    const f0 = hz(pitch0) / sr, f1 = hz(pitch) / sr;
    for (let j = 0; j < end; j++) {
      const k = (j + 1) / STEP, dp = (f0 + (f1 - f0) * k) * (1 + jitter);
      amp = amp0 + (toAmp - amp0) * k;
      grit = grit0 + (toGrit - grit0) * k;
      phase += dp;
      if (phase >= 1) {
        phase -= 1;
        jitter = 0.0022 * wobble() * (1 + 3 * bite);
      }
      // Stick and slip: a sawtooth, and hiss that comes in puffs as the string lets go
      const slip = phase < 0.16 ? 1 : 0.35, h = hiss();
      const x = amp * (string.low(saw(phase, dp)) + grit * slip * (scrape.band(h) + hair.low(h) * 0.3)), y = 0.05 * x + box(x);
      let ring = 0;
      for (const w of open) {
        const v = w.line[w.i];
        w.was += (v - w.was) * 0.55;
        w.line[w.i] = y * 0.012 + w.was * 0.9945;
        w.i = (w.i + 1) % w.line.length;
        ring += v;
      }
      out[c + j] = rumble.high(y + ring * 0.5);
    }
    if ((c / STEP) % 9 === 8) yield;
  }
  return yield* trim(out, 0.5, sr, 0.01, 0.3);
}

// The tune as somebody plays it. A short one is played twice, never quite the same way,
// so that hearing it come round again is hearing a person and not a loop.
export function* perform(melody, sr, hands = '', { times = 2, rest = REST } = {}) {
  const first = yield* play(melody, sr, `${hands} 1`, rest);
  if (times < 2 || first.length > 60 * sr) return first;
  const second = yield* play(melody, sr, `${hands} 2`, rest), out = new Float32Array(first.length + second.length);
  out.set(first);
  out.set(second, first.length);
  return out;
}
