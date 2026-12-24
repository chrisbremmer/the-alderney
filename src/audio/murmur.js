// Speech with the words taken out: the tune, pace and breath of a line, as you hear
// it through a pane of glass. Built from the text, so each line is its own, and from
// the speaker, so each person has their own way of talking.
import { Filter, clamp, hash, mix, noise, random, saw, smooth, trim, wander } from './dsp.js';

const VOWELS = { a: [690, 1150, 2500], e: [510, 1650, 2450], i: [370, 1950, 2600], o: [500, 900, 2400], u: [370, 980, 2250], y: [350, 1850, 2550] };
const EASY = [500, 1350, 2450]; // where a relaxed mouth rests. Nobody shapes every vowel fully.
// Little words that are swallowed on the way to the ones that matter
const SMALL = new Set('a an the of to and or in on at it is its was be been i he she you we they me my your his her as if so but for from by that this with had has have do did can will would could not no'.split(' '));

// A speaker's pitch in Hz when the story does not give one. Kept to a quiet adult range.
export const pitchOf = (who) => {
  const h = hash(who);
  return (h & 1 ? 104 : 172) + ((h >>> 3) % 37);
};

// How someone talks: how quickly, how far the voice moves, how much of it is breath
export function mannerOf(who, mood) {
  const r = random(`manner${who}`), quick = { hurried: 1.16, low: 0.86, sneaking: 0.94 }[mood] ?? 1;
  return { pace: (0.88 + 0.26 * r()) * quick, range: (0.75 + 0.5 * r()) * (mood === 'low' ? 0.75 : 1), breath: 0.2 + 0.25 * r(), halting: 0.05 + 0.1 * r() };
}

// Beats of speech, with how long each lasts, how much it matters and what starts it
export function syllables(text, who = '', mood) {
  const { pace, halting } = mannerOf(who, mood), r = random(`say${who}${text}`), out = [];
  for (const word of text.toLowerCase().replace(/’/g, "'").replace(/\d+/g, ' eleven ').match(/[a-z']+|[.,;:!?—–-]+/g) ?? []) {
    if (!/[a-z]/.test(word)) {
      if (out.length) Object.assign(out.at(-1), { end: word, pause: (/[.!?]/.test(word) ? 0.36 + 0.26 * r() : 0.14 + 0.16 * r()) / pace });
      continue;
    }
    const parts = word.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy]+$)?/g) ?? [word], small = SMALL.has(word);
    // A silent e does not get a beat of its own
    if (parts.length > 1 && /^[^aeiouyl]+e$/.test(parts.at(-1))) parts.pop();
    // Long words sometimes have to be looked for
    if (out.length && !small && word.length > 5 && !out.at(-1).pause && r() < halting) out.at(-1).pause = 0.1 + 0.14 * r();
    parts.forEach((p, i) => {
      const vowels = p.match(/[aeiouy]+/)?.[0] ?? 'e', stress = small ? 0 : i === 0 ? 1 : 0.35, crowd = p.length - vowels.length;
      const len = (0.075 + 0.05 * stress + 0.02 * crowd + (vowels.length > 1 ? 0.045 : 0) + (/[ao]/.test(vowels) ? 0.018 : 0)) * (0.8 + 0.4 * r());
      out.push({ vowel: vowels[0], len: len / pace, stress, lift: r(), starts: /^[ptkbdgcq]/.test(p) ? 'stop' : /^[sfhxzv]/.test(p) ? 'hiss' : /^[mnlrwy]/.test(p) ? 'hum' : 'open', pause: 0 });
    });
  }
  if (!out.length) return out;
  out.at(-1).pause ||= 0.01;
  // A breath-group slows into its end, and one word in it carries the weight
  let from = 0;
  out.forEach((s, i) => {
    if (!s.pause) return;
    const group = out.slice(from, i + 1), heart = group.reduce((a, b) => (b.stress * b.len * (1 + b.lift) > a.stress * a.len * (1 + a.lift) ? b : a));
    group.forEach((g, j) => { g.fall = j / Math.max(1, group.length - 1); });
    heart.heart = true;
    heart.len *= 1.2;
    s.last = i === out.length - 1 || /[.!?]/.test(s.end ?? '');
    if (s.last || s.pause > 0.12) s.len *= 1.65;
    group[0].first = !from || out[from - 1].pause > 0.3;
    from = i + 1;
  });
  for (const s of out) s.len = clamp(s.len, 0.08, 0.35);
  return out;
}

export function* murmur(text, pitch, seconds, sr, who = '', mood) {
  const syl = syllables(text, who, mood), n = Math.round(seconds * sr), out = new Float32Array(n);
  if (!syl.length) return out;
  const { range, breath } = mannerOf(who, mood), LEAD = 0.28; // room for the breath before the first word
  let at = 0;
  for (const s of syl) {
    s.at = at;
    at += s.len + s.pause;
  }
  // People finish a little before the subtitle does
  const fit = Math.min(1.12, (seconds - LEAD - 0.15) / at), size = pitch > 150 ? 1.13 : 1;
  for (const s of syl) {
    s.at = LEAD + s.at * fit;
    s.len *= fit;
    s.pause *= fit;
  }
  const forms = [0, 1, 2].map((i) => new Filter(sr, EASY[i], 5)), throat = new Filter(sr, 1300, 0.6), floor = new Filter(sr, 95, 0.7);
  const lips = new Filter(sr, 2500, 0.8), mouth = new Filter(sr, 1100, 0.7);
  const air = noise(text), shake = noise(`shake${text}`), now = [...EASY], seed = hash(who + text) % 97;
  let i = 0, phase = 0, f = pitch, amp = 0, hiss = 0, gasp = 0, unsteady = 1, uneven = 1;
  for (let c = 0; c < n; c += 48) {
    const s = c / sr;
    while (i < syl.length - 1 && s >= syl[i + 1].at) i++;
    const y = syl[i], next = syl[i + 1], u = (s - y.at) / y.len, on = u >= 0 && u <= 1;
    // The voice drifts down through a sentence, lifts on the words that count, and turns up for a question
    let bend = 2.2 - 4.6 * y.fall + y.stress * (0.8 + 1.8 * y.lift) + (y.heart ? 3.4 * Math.sin(Math.PI * clamp(u * 0.9 + 0.1)) : 0);
    if (y.last) bend += /\?/.test(y.end) ? 7 * smooth(u) : -3 * smooth(u);
    f += (pitch * 2 ** ((bend * range + 0.5 * wander(s * 5, seed)) / 12) - f) * 0.035;
    // Some sounds run into each other, some stop the breath for a moment
    const runsOn = next && !y.pause && next.starts !== 'stop', open = y.starts === 'hum' ? 0.55 : y.starts === 'stop' ? 0 : 0.25;
    const rise = mix(open, 1, smooth(u / (y.starts === 'stop' ? 0.2 : 0.38))), close = runsOn ? mix(0.5, 1, smooth((1 - u) / 0.3)) : smooth((1 - u) / (y.pause ? 0.6 : 0.3));
    const want = on ? rise * close * (0.42 + 0.4 * y.stress + (y.heart ? 0.25 : 0)) * (1 - 0.42 * y.fall) : 0;
    const start = y.starts === 'hiss' ? Math.exp(-(((u - 0.1) / 0.16) ** 2)) : y.starts === 'stop' ? 0.8 * Math.exp(-(((u - 0.04) / 0.06) ** 2)) : 0;
    // The breath taken before setting off, drawn in and cut short
    const before = !on && next?.first && next.at - s < 0.26 ? (next.at - s) / 0.26 : i === 0 && syl[0].at - s > 0 ? (syl[0].at - s) / 0.26 : -1;
    const toGasp = before > 0 && before < 1 ? smooth((1 - before) / 0.7) * smooth(before / 0.22) : 0;
    const clear = 0.3 + 0.4 * y.stress;
    for (let k = 0; k < 3; k++) {
      now[k] += (mix(EASY[k], VOWELS[y.vowel][k], clear) * size - now[k]) * 0.03;
      forms[k].set(now[k], [4, 6, 7][k]);
    }
    for (let j = 0, m = Math.min(48, n - c); j < m; j++) {
      amp += (want - amp) * 0.0022;
      hiss += (start - hiss) * 0.004;
      gasp += (toGasp - gasp) * 0.003;
      const dp = (f * unsteady) / sr;
      phase += dp;
      if (phase >= 1) {
        phase -= 1;
        // No two turns of the vocal folds are quite alike
        unsteady = 1 + 0.009 * shake();
        uneven = 1 + 0.09 * shake();
      }
      const h = air(), x = throat.low(saw(phase, dp) * uneven + breath * h * (phase < 0.5 ? 1.4 : 0.5)) * amp + 0.1 * gasp * h;
      const voice = forms[0].band(x) + 0.5 * forms[1].band(x) + 0.26 * forms[2].band(x) + 0.12 * x;
      out[c + j] = floor.high(voice) + hiss * (0.13 * lips.band(h) + 0.05 * mouth.band(h));
    }
    if ((c / 48) % 8 === 7) yield;
  }
  return yield* trim(out, 0.5, sr, 0.01, 0.06);
}
