// Music a story asks for by name, and how its list of sounds is read.
//
// A story's `sound` is one or more parts joined by ' + '. Each part is
//   [after 2.5] name [notes] [at 72] [soft|loud] [in 3B]
//   violin 1-4, -*2, E5*1.5 at 60    bars of the story's melody, a rest, a note and its beats, a tempo
//   door in 3A                       a sound that happens somewhere other than where it is listed
//   from 3A                          whatever is being played in 3A, as it reaches this window through the open air
// 'already' means something else makes this sound; 'none' means there is nothing to hear.
import { Filter, TAU, blankOf, noise, random, saw, smooth, trim, wander } from './dsp.js';
import { puff, strike } from './foley.js';
import { BEAT, VIOLIN_RATE, hz, midi, perform } from './violin.js';

export const SILENT = ['already', 'none'];
const PART = /^(?:after (?<after>[\d.]+) )?(?:from (?<from>\w+)|(?<name>[a-z]+)(?: (?!(?:in|at|soft|loud)\b)(?<notes>[-\w.*#, ]+?))?(?: at (?<bpm>[\d.]+))?(?: (?<touch>soft|loud))?(?: in (?<zone>\w+))?)$/;

// What a sound's name asks for, or null if it makes no sense
export function readSound(text) {
  const parts = String(text).split(' + ').map((p) => PART.exec(p.trim())?.groups);
  if (parts.some((p) => !p || (p.name && !!PLAYERS[p.name] !== !!p.notes))) return null;
  return parts.map(({ after, from, name, notes, bpm, touch, zone }) => ({ after: +(after ?? 0), from, name, zone, ...(notes ? { score: { name, notes, bpm: +(bpm ?? 0), touch } } : {}) }));
}

// '1-4, -*2, E5*1.5' as notes, their beats stretched to the tempo asked for. The melody counts four beats to a bar.
export function notesOf({ notes, bpm }, melody) {
  const slow = bpm ? 60 / bpm / BEAT : 1;
  let beat = 0;
  const bars = melody.map((n) => {
    const bar = n.bar ?? Math.floor(beat / 4 + 1e-6) + 1;
    beat += n.beats;
    return { ...n, bar };
  });
  return notes.split(',').flatMap((s) => {
    const run = /^(\d+)(?:-(\d+))?$/.exec(s.trim()), [note, beats = 1] = s.trim().split('*');
    return run ? bars.filter((n) => n.bar >= +run[1] && n.bar <= +(run[2] ?? run[1])) : [{ note: note === '-' ? null : note, beats: +beats }];
  }).map(({ note, beats }) => ({ note, beats: beats * slow }));
}

// Notes with their times in seconds, each one a little early or late as hands are
function timed(list, seed, loose) {
  const r = random(`time${seed}`);
  let at = 0;
  const notes = [];
  for (const { note, beats } of list) {
    const m = midi(note), dur = beats * BEAT;
    if (m != null) notes.push({ m, at: at + 0.02 + loose * r(), dur, r: r() });
    at += dur;
  }
  return { notes, seconds: at };
}

// --- a piano ---
// Two or three strings to a note, a touch apart, struck by felt: a quick bright fall and then a long quiet one.
// apart: how far the strings have drifted from each other, in cents.
export function* pianoNote(out, sr, at, m, long, force = 0.6, apart = 0.7, seed = m) {
  const f = hz(m), r = random(`hammer${seed}`), i0 = Math.round(at * sr), n = Math.min(out.length - i0, Math.round((long + 0.5) * sr)), off = Math.round(long * sr);
  const stiff = 0.00035 * 2 ** ((m - 69) / 12), felt = 900 + 4200 * force, base = 1.25 * (440 / f) ** 0.6;
  for (let h = 1; h < 15; h++) {
    const fh = f * h * Math.sqrt(1 + stiff * h * h);
    if (fh > Math.min(9500, sr * 0.42)) break;
    // The hammer lands an eighth of the way along, which quiets every eighth partial
    const a = (force * (0.12 + Math.abs(Math.sin((Math.PI * h) / 8.3))) * Math.exp(-fh / felt)) / h ** 0.55 * (0.8 + 0.4 * r());
    const quick = Math.exp(-1 / ((base / (1 + 0.34 * h)) * sr)), slow = Math.exp(-1 / ((base * 4 / (1 + 0.3 * h)) * sr)), damp = Math.exp(-1 / (0.07 * sr));
    // Each string is a sine that finds its next value from its last two
    const w = [-apart, 0.12 * apart, apart].map((c) => (TAU * fh * 2 ** (c / 1200)) / sr), p = w.map(() => 0.1 * r()), k = w.map((v) => 2 * Math.cos(v)), y1 = w.map((v, j) => Math.sin(p[j] - v)), y2 = w.map((v, j) => Math.sin(p[j] - 2 * v));
    let [a1, b1, c1] = y1, [a2, b2, c2] = y2, e1 = a * 0.29, e2 = a * 0.05;
    const [ka, kb, kc] = k;
    for (let i = 0; i < n; i++) {
      const x = ka * a1 - a2, y = kb * b1 - b2, z = kc * c1 - c2;
      a2 = a1; a1 = x; b2 = b1; b1 = y; c2 = c1; c1 = z;
      out[i0 + i] += (x + y + z) * (e1 + e2) * Math.min(1, (i / sr) * 700);
      e1 *= quick; e2 *= slow;
      if (i > off) { e1 *= damp; e2 *= damp; }
      if ((i & 2047) === 2047) yield;
    }
  }
  // The key reaching its bed, and the soundboard taking the blow
  for (const [g, d, a] of [[88, 0.05, 0.3], [143, 0.04, 0.26], [262, 0.028, 0.16], [610, 0.012, 0.07]]) yield* strike(out, sr, at, g * (0.97 + 0.06 * r()), d, a * force);
  yield* puff(out, sr, at, 1500, 0.7, 0.001, 0.006, 0.18 * force, `felt${seed}`);
}
const FORCE = { soft: 0.3, loud: 1 };
function* piano(list, sr, seed, touch, tail) {
  const { notes, seconds } = timed(list, seed, 0.02), out = blankOf(seconds + tail, sr), force = FORCE[touch] ?? 0.58;
  for (const [i, n] of notes.entries()) yield* pianoNote(out, sr, n.at, n.m, n.dur * 0.97 + (i === notes.length - 1 ? tail * 0.6 : 0), force * (0.88 + 0.24 * n.r), 0.7, `${seed}${i}`);
  return yield* trim(out, touch === 'soft' ? 0.3 : 0.5, sr, 0.002, 0.25);
}

// --- a ukulele, picked one string at a time ---
function* ukulele(list, sr, seed, touch, tail) {
  const { notes, seconds } = timed(list, seed, 0.035), out = blankOf(seconds + tail, sr), r = random(`thumb${seed}`);
  for (const [i, n] of notes.entries()) {
    const f = hz(n.m), i0 = Math.round(n.at * sr), len = Math.min(out.length - i0, Math.round((n.dur + (i === notes.length - 1 ? tail : 0.03)) * sr)), amp = 0.7 + 0.35 * n.r, where = 0.24 + 0.06 * r();
    for (let h = 1; h < 11 && f * h < 8000; h++) {
      const w = (f * h * (1 + 0.00012 * h * h)) / sr, die = Math.exp(-1 / (((0.42 * (440 / f) ** 0.4) / (0.6 + 0.4 * h)) * sr));
      let e = (amp * Math.abs(Math.sin(Math.PI * h * where))) / h ** 1.35, p = 0, bend = 0.004;
      for (let k = 0; k < len; k++) {
        p += w * (1 + bend);
        bend *= 0.9996;
        out[i0 + k] += e * Math.sin(TAU * p) * Math.min(1, (k / sr) * 1100) * Math.min(1, (len - k) / (0.025 * sr));
        e *= die;
        if ((k & 2047) === 2047) yield;
      }
    }
    // The little box answers, and the skin of the thumb lets go of the string
    for (const [g, d, a] of [[268, 0.03, 0.2], [492, 0.022, 0.14], [745, 0.014, 0.08]]) yield* strike(out, sr, n.at, g, d, a * amp);
    yield* puff(out, sr, Math.max(0, n.at - 0.008), 1900, 0.8, 0.007, 0.006, 0.16 * amp, `skin${seed}${i}`);
    yield;
  }
  return yield* trim(out, 0.5, sr, 0.002, 0.2);
}

// --- somebody humming ---
// The mouth is shut, so nearly all of it is the low note itself coming down the nose. A low voice takes it an octave under.
function* hum(list, sr, seed, touch, tail) {
  const { notes, seconds } = timed(list, seed, 0.03), n = Math.round((seconds + tail) * sr), w = noise(`nose${seed}`), shake = noise(`fold${seed}`), quirk = random(`hum${seed}`)() * 40;
  const nose = new Filter(sr, 430, 0.9), head = new Filter(sr, 980, 2.5), bright = new Filter(sr, 2250, 4), throat = new Filter(sr, 1300, 0.6), air = new Filter(sr, 1700, 0.8), out = new Float32Array(n);
  let i = 0, p = 0, m = notes[0]?.m ?? 60, amp = 0, uneven = 1, unsteady = 0;
  for (let c = 0; c < n; c += 32) {
    const s = c / sr;
    while (i < notes.length - 1 && s >= notes[i + 1].at) i++;
    const a = notes[i], next = notes[i + 1], u = s - a.at, left = a.at + a.dur - s, long = a.dur > 1.2, breath = !next || left > 0 && long;
    // The voice slides to a note, settles, and only then lets it waver
    m += (a.m - m) * (1 - Math.exp(-32 / sr / 0.028));
    const waver = 0.2 * Math.sin(TAU * 5 * s) * smooth((u - 0.35) / 0.5) * (long ? 1 : 0.4) + 0.05 * wander(s * 7, quirk);
    const f = hz(m - 12 + waver);
    const swell = u < 0 || left < 0 ? 0 : smooth(u / 0.09) * smooth(left / (breath ? 0.32 : 0.05)), body = next && !breath ? 0.6 + 0.4 * swell : swell;
    const want = s < notes[0].at ? 0 : body * (0.75 + 0.25 * wander(s * 1.4, quirk + 3)) * (long ? 0.85 + 0.25 * smooth(u / 0.6) * smooth(left / 0.8) : 0.9);
    // A small sniff before going on
    const sniff = breath && next && left < 0.24 && left > 0.03 ? smooth((0.24 - left) / 0.1) * smooth((left - 0.03) / 0.05) : 0;
    for (let j = 0; j < 32 && c + j < n; j++) {
      amp += (want - amp) * (1 - Math.exp(-1 / (0.016 * sr)));
      const dp = (f * (1 + unsteady)) / sr;
      p += dp;
      if (p >= 1) { p -= 1; unsteady = 0.004 * shake(); uneven = 1 + 0.09 * shake(); }
      const h = w(), x = throat.low(saw(p, dp)) * uneven * amp + 0.02 * amp * h;
      out[c + j] = nose.low(x) + 0.26 * head.band(x) + 0.08 * bright.band(x) + 0.012 * sniff * air.band(h);
    }
    if ((c / 32) % 12 === 11) yield;
  }
  return yield* trim(out, 0.5, sr, 0.03, 0.2);
}

// --- a fiddle in a big hall, by way of a small loudspeaker ---
function* broadcast(list, sr, seed, touch, tail) {
  const dry = yield* perform(list, sr, `hall${seed}`, { times: 1, rest: 0 }), n = Math.max(dry.length, 1), out = new Float32Array(n), r = random(`hall${seed}`);
  // Somebody in the good seats has a cold
  for (let k = 0; k < Math.max(1, Math.round(n / sr / 9)); k++) {
    const at = (n / sr) * (0.08 + 0.84 * r()), deep = 0.8 + 0.5 * r();
    for (const [late, a] of [[0, 1], [0.24 + 0.08 * r(), 0.7]]) {
      yield* puff(dry, sr, at + late, 780 * deep, 1.6, 0.012, 0.05, 0.3 * a, `ahem${k}${late}`, 520 * deep);
      yield* puff(dry, sr, at + late, 1900 * deep, 1.2, 0.006, 0.03, 0.13 * a, `ahum${k}${late}`);
    }
  }
  const lines = [0.0437, 0.0531, 0.0617, 0.0713].map((d) => ({ x: new Float32Array(Math.round(d * sr)), i: 0, was: 0 }));
  const lo = new Filter(sr, 340, 0.7), hi = new Filter(sr, 2900, 0.8), st = new Filter(sr, 1700, 0.6), w = noise(`aerial${seed}`);
  // Twice round, so a loop begins in the echo of its own end
  for (let k = 0; k < n * 2; k++) {
    const i = k % n;
    let far = 0;
    for (const l of lines) { const v = l.x[l.i]; l.was += (v - l.was) * 0.5; l.x[l.i] = dry[i] * 0.4 + l.was * 0.86; l.i = (l.i + 1) % l.x.length; far += v; }
    if (k >= n) out[i] = hi.low(lo.high(Math.tanh((0.55 * dry[i] + 0.4 * far) * 1.5))) + 0.012 * st.band(w()) * (1 + 0.7 * wander(k / sr, 4));
    if ((k & 511) === 511) yield;
  }
  return yield* trim(out, 0.4, sr, 0.004, 0.01);
}

// say: how loud it is in the room it is played in. tail: seconds for the last note to ring, when it is played once.
export const PLAYERS = {
  violin: { say: 0.27, rate: VIOLIN_RATE, tail: 0.5, make: (list, sr, seed, touch, tail) => perform(list, sr, seed, { times: 1, rest: tail / BEAT }) },
  piano: { say: 0.42, rate: VIOLIN_RATE, tail: 1.6, make: piano },
  ukulele: { say: 0.2, rate: VIOLIN_RATE, tail: 0.9, make: ukulele },
  hum: { say: 0.28, rate: 24000, tail: 0.3, make: hum },
  broadcast: { say: 0.2, rate: 24000, tail: 0, make: broadcast },
};

// The work of playing one. round: it is to go round and round, so it must be exactly as long as its notes.
export const playScore = (score, melody, seed, round) => (sr) => PLAYERS[score.name].make(notesOf(score, melody), sr, seed, score.touch, round ? 0 : PLAYERS[score.name].tail);
export const lengthOf = (score, melody) => notesOf(score, melody).reduce((s, n) => s + n.beats * BEAT, 0) + PLAYERS[score.name].tail;
