// Speech with the words taken out: the tune, rhythm and vowels of a line, as you
// hear it through a pane of glass. Built from the text, so each line is its own.
import { Filter, TAU, clamp, hash, mix, noise, smooth, trim, wander } from './dsp.js';

const VOWELS = { a: [690, 1150, 2500], e: [510, 1650, 2450], i: [370, 1950, 2600], o: [500, 900, 2400], u: [370, 980, 2250], y: [350, 1850, 2550] };

// A speaker's pitch in Hz when the story does not give one. Kept to a quiet adult range.
export const pitchOf = (who) => { const h = hash(who); return (h & 1 ? 104 : 172) + ((h >>> 3) % 37); };

export function syllables(text) {
  const out = [];
  for (const word of text.toLowerCase().replace(/\d/g, ' en ').match(/[a-z']+|[.,;:!?—–-]+/g) ?? []) {
    if (!/[a-z]/.test(word)) { if (out.length) { out.at(-1).pause = /[.!?]/.test(word) ? 0.34 : 0.17; out.at(-1).end = word; } continue; }
    const parts = word.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy]+$)?/g) ?? [word];
    // A silent e does not get a beat of its own
    if (parts.length > 1 && /^[^aeiouyl]+e$/.test(parts.at(-1))) parts.pop();
    parts.forEach((p, i) => out.push({ vowel: p.match(/[aeiouy]/)?.[0] ?? 'e', hard: /^(p|t|k|c|s|f|h|q|x)/.test(p), hiss: /s|c|f|x|t/.test(p[0]), stress: i === 0 && word.length > 3, pause: 0 }));
  }
  return out;
}

export function* murmur(text, pitch, seconds, sr) {
  const syl = syllables(text), n = Math.round(seconds * sr), out = new Float32Array(n);
  if (!syl.length) return out;
  let at = 0; for (const s of syl) { s.at = at; s.len = (s.stress ? 0.215 : 0.155) * (s.pause ? 1.35 : 1); at += s.len + s.pause; }
  // People finish a little before the subtitle does
  const fit = Math.min(1.25, (seconds - 0.25) / at), size = pitch > 150 ? 1.13 : 1;
  let from = 0; syl.forEach((s, i) => { s.at = 0.06 + s.at * fit; s.len *= fit; if (s.pause || i === syl.length - 1) { for (let j = from; j <= i; j++) syl[j].fall = (j - from) / Math.max(1, i - from); syl[i].stop = true; from = i + 1; } });
  const forms = [0, 1, 2].map((i) => new Filter(sr, 500 * (i + 1), 6)), throat = new Filter(sr, 1000, 0.6), teeth = new Filter(sr, 3600, 1), floor = new Filter(sr, 90, 0.7);
  const air = noise(text), now = [...VOWELS[syl[0].vowel]], seed = hash(text) % 97;
  let i = 0, phase = 0, f = pitch, amp = 0, hiss = 0;
  for (let c = 0; c < n; c += 48) {
    const s = c / sr;
    while (i < syl.length - 1 && s >= syl[i + 1].at) i++;
    const y = syl[i], u = (s - y.at) / y.len, on = u >= 0 && u <= 1;
    // The voice drifts down through a sentence, lifts on the words that count, and turns up for a question
    let bend = 1.6 - 3.4 * y.fall + (y.stress ? 1.7 : 0);
    if (y.stop) bend += /\?/.test(y.end) ? 5 * smooth(u) : -2.2 * smooth(u);
    f += (pitch * 2 ** ((bend + 0.35 * wander(s * 7, seed)) / 12) - f) * 0.03;
    const want = on ? smooth(u / 0.24) * smooth((1 - u) / 0.34) * (y.stress ? 1 : 0.72) * (1 - 0.3 * y.fall) : 0;
    const to = Math.max(want, on && !y.hard ? 0.3 * (1 - y.fall * 0.5) : 0), toHiss = on && y.hiss ? Math.exp(-(((u - 0.06) / 0.09) ** 2)) : 0;
    VOWELS[y.vowel].forEach((v, k) => { now[k] += (v * size - now[k]) * 0.022; forms[k].set(now[k], [5, 8, 9][k]); });
    for (let j = 0, m = Math.min(48, n - c); j < m; j++) {
      amp += (to - amp) * 0.0016; hiss += (toHiss - hiss) * 0.003;
      const dp = f / sr; phase += dp; if (phase >= 1) phase -= 1;
      let saw = 1 - 2 * phase;
      if (phase < dp) { const x = phase / dp; saw += x + x - x * x - 1; } else if (phase > 1 - dp) { const x = (phase - 1) / dp; saw += x * x + x + x + 1; }
      const h = air(), x = throat.low(saw + 0.22 * h) * amp;
      out[c + j] = floor.high(forms[0].band(x) + 0.42 * forms[1].band(x) + 0.16 * forms[2].band(x) + 0.12 * x) + 0.05 * hiss * teeth.band(h);
    }
    if ((c / 48) % 8 === 7) yield;
  }
  return yield* trim(out, 0.5, sr, 0.01, 0.06);
}
