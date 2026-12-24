// Render the sound of a few moments, measure it and draw it:
//   node tools/listen.mjs [scene ...]     (no names: every scene; a few at a time is quicker)
//   node tools/listen.mjs --live          how soon each sound is ready in a real page
//   node tools/listen.mjs --sounds [name ...]   single sounds by the names a story uses, dry, such as knock or 'piano 1-2'
//   node tools/listen.mjs --story FLAT CLOCK SECONDS [LEAN] [RATE]   a stretch of private/play.json as the game would play it
// Each scene leaves shots/tmp/sound-<scene>.wav and .png. In the picture, low
// notes are at the bottom, time runs to the right, and the strip below is level.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { Filter, finish } from '../src/audio/dsp.js';
import { EVENTS, making, partsOf } from '../src/audio/events.js';
import { PLAYERS, playScore } from '../src/audio/score.js';
import { withPage } from './browser.mjs';

const root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'shots/tmp');

// Runs in the page: plays a scene through the real createSound() on an offline clock.
const PAGE = `
import { createSound } from './src/audio/index.js';
import { hearing } from './src/audio/story.js';
import { createSim } from './src/engine/sim.js';
import { stepsAt } from './src/engine/actor.js';
import { BLACKOUT, at } from './src/engine/clock.js';
import { STREET, rateAt } from './src/game/pace.js';
const TUNE = 'E5 1.5,D5 .5,B4 1,G4 1,A4 1.5,B4 .5,D5 2,E5 1,G5 2,F#5 .5,E5 .5,B4 3,- 1,C5 1.5,B4 .5,A4 1,E4 1,G4 1.5,A4 .5,B4 2,D5 1,C5 1,A4 1,F#4 1,G4 4'.split(',').map((n) => ({ note: n.split(' ')[0], beats: +n.split(' ')[1] }));
const spots = { '3B': { sofa: [-1.06, -3.6, 0.06, 'seat', [[0.45, -2.95]]], plants: [-1.7, -1.6, -1.9], aisle: -1.9 }, '3A': { chair: [0, -3, 0] }, '5D': { stand: [0.5, -2, 0] } };
const sim = createSim({ spots, people: { wren: {}, max: {}, ada: {} }, lines: [{ t: '6:20:01', who: 'wren', text: 'Did you hear that? I could have sworn it came from upstairs.' }, { t: '6:20:06', who: 'max', text: 'It is an old building. It talks to itself.' }],
  tracks: { wren: [{ t: '6:00', at: '3B.sofa', do: 'read' }, { t: '6:01', at: '3B.plants', do: 'water' }, { t: '6:02', at: '3B.sofa', do: 'read' }, { t: '6:19', at: '3B.plants', do: 'knock' }, { t: '6:30', at: '5D.stand' }, { t: '6:32', at: 'street' }], max: [{ t: '6:00', at: '3B.plants' }, { t: '6:05', at: '3B.plants', do: 'search' }, { t: '6:40', at: '3A.chair', do: 'ukulele' }], ada: [{ t: '6:00', at: '5D.stand' }] } });
if (sim.problems.length) console.error(sim.problems.join());
const HUMS = ['fridge', 'clock', 'radio', 'tv', 'kettle', 'record', 'rain on glass', 'fridge'], X = { A: -11.65, B: -6.15, C: 2.95, D: 8.45, E: 13.95 };
const rooms = Object.keys(X).flatMap((c, i) => [1, 2, 3, 4, 5, 6, 7, 8].map((f) => ({ id: f + c, x: X[c], z: 4.2 + (f - 1) * 3.3, levels: { lamp: 1, kitchen: 0.6 }, hum: HUMS[(f * 3 + i * 5) % 8] })));
const mains = (t) => {
  const { from, to } = BLACKOUT;
  if (t < from - 0.9 || t > to + 1.6) return 1;
  if (t < from) return Math.sin(t * 71) > 0.1 ? 1 : 0.25;
  if (t < to) return 0;
  const k = (t - to) / 1.6;
  return Math.sin(t * 57) > 0.9 - k * 2.2 ? 0.5 + k * 0.5 : 0.08;
};
const ramp = (u, a, b) => Math.min(1, Math.max(0, (u - a) / (b - a)));
const start = at('6:45'), fiddle = (zone, since) => [{ who: 'ada', zone, since }];
// at(u): what the game would say u seconds in. The rate is worked out from t.
const SCENES = {
  street: { s: 22, at: (u) => ({ t: 3000 + u * 45 }) }, // the night as it usually passes, over the stroke of seven
  still: { s: 14, at: (u) => ({ t: 1500 + u }) },
  lull: { s: 16, at: (u) => ({ t: 4000 + (u < 9 ? 24 * u : 216 + 45 * (u - 9)), focus: '5D', k: u < 9 ? 1 : 1 - ramp(u, 9, 11), violins: fiddle('5D', 3900) }) },
  opening: { s: 15, at: (u) => ({ t: BLACKOUT.from - 6 + (u < 3 ? u : 3 + Math.min((u - 3) * 1.4, 10) + Math.max(0, u - 3 - 10 / 1.4) * 9) }), cue: [[3, 'dread']] }, // as the title sequence paces it
  lean: { s: 14, at: (u) => ({ t: 1500 + u, focus: '3B', k: ramp(u, 3, 6) * (1 - ramp(u, 11, 13)) }), hum: 'record' },
  steps: { s: 16, at: (u) => ({ t: at('6:00:59') + u, focus: '3B', k: 1 }), hum: 'none' },
  stairs: { s: 24, at: (u) => ({ t: at('6:30:01') + u, focus: '3B', k: u < 9 ? 1 : 1 - ramp(u, 9, 11) }), hum: 'none' },
  violin: { s: 36, at: (u) => ({ t: start + u, focus: '5D', k: 1, violins: fiddle('5D', start + 0.5) }), hum: 'none' },
  wall: { s: 20, at: (u) => ({ t: start + u, focus: '5D', k: ramp(u, 9, 12), violins: fiddle('5D', start + 0.5) }), hum: 'none' },
  talk: { s: 11, at: (u) => ({ t: at('6:20:00') + u, focus: '3B', k: 1 }) },
  blackout: { s: 24, at: (u) => ({ t: BLACKOUT.from - 5 + u, focus: '3B', k: 0.9 }), hum: 'record' },
  return: { s: 18, at: (u) => ({ t: BLACKOUT.to - 5 + u, focus: '3B', k: 0.9 }), hum: 'record' },
  rewind: { s: 20, at: (u) => ({ t: start + 20 + (u < 5 ? u : u < 11 ? 10 - u : u < 15 ? -1 - 40 * (u - 11) ** 2 : -641 + (u - 15)), focus: '5D', k: 0.8, violins: fiddle('5D', start) }) },
  fast: { s: 16, at: (u) => ({ t: at('6:29:50') + (u < 3 ? u : 3 + (2 ** ((u - 3) * 0.85) - 1) / 0.6), focus: '3B', k: 0.7 }) },
  cues: { s: 17, at: (u) => ({ t: 3000 + u }), cue: [[1, 'pin'], [3, 'open notebook'], [5.5, 'wrong'], [9, 'solved']] },
  doings: { s: 24, at: (u) => (u < 9 ? { t: at('6:20:16') + u, focus: '3B', k: 1 } : u < 15 ? { t: at('6:06') + u, focus: '3B', k: 1 } : { t: at('6:42') + u, focus: '3A', k: 1 }), hum: 'none' },
  // As the game really runs: lulls that slow into a moment and hurry off again, then a lean out to the street and back
  edge: { s: 24, at: paced((u) => (u < 13 ? 1 : u < 14.7 ? 1 - (u - 13) / 1.7 : u < 16 ? 0 : Math.min(1, (u - 16) / 1.7)), start + 60, [[start + 100, start + 106], [start + 190, start + 200]], { focus: '5D', violins: fiddle('5D', start) }), hum: 'none' },
  // A slow, uneven drag of the clock
  jerks: { s: 14, at: (u) => ({ t: start + 20 + (u < 7 ? Math.floor(u * 10) / 10 * 1.6 : 11 - Math.floor((u - 7) * 6) / 6 * 1.5), focus: '5D', k: 1, violins: fiddle('5D', start) }), frames: true, hum: 'none' },
  passing: { s: 14, at: (u) => ({ t: BLACKOUT.from - 180 + u * 45 }) }, // the power cut from the street, two seconds long
  noises: { s: 24, at: (u) => ({ t: 2000 + u, focus: '3B', k: 1 }), events: ['knock', 'A door closes', 'glass smashes', 'phone', 'thud', 'case latch', 'laughter', 'sobbing', 'a cork pops', 'cat', 'footsteps', 'scream'].map((what, i) => ({ t: 2001 + i * 1.9, where: '3B', what })), hum: 'none' },
  bells: { s: 26, at: (u) => ({ t: 3598 + u }) },
};
// Follows pace.js from t0, as main.js does. The path is walked once and then read off.
function paced(lean, t0, moments, more) {
  const ts = [t0], STEP = 1 / 240;
  for (let u = 0; u < 30; u += STEP) { const k = lean(u), t = ts.at(-1); ts.push(t + STEP * (rateAt(moments, t) * k + STREET * (1 - k) ** 2)); }
  return (u) => {
    const i = u / STEP, j = Math.floor(i), k = lean(u);
    return { t: ts[j] + (ts[j + 1] - ts[j]) * (i - j), k: k * k * (3 - 2 * k), ...more };
  };
}
// How soon after loading each sound is ready, at the pace a real game makes them: a few milliseconds a frame, before any tap
window.live = async (seconds) => {
  const sound = createSound(), went = performance.now(), ready = {}, wanted = ['city', 'wind', 'room', 'wood0', 'death', 'fridge', 'radio', 'record', 'tv'], spent = [];
  while (performance.now() - went < seconds * 1000) {
    await new Promise(requestAnimationFrame);
    const a = performance.now();
    sound.update({ t: 13604, rooms, melody: TUNE }); spent.push(performance.now() - a);
    for (const n of wanted) if (!ready[n] && sound.has(n)) ready[n] = +((performance.now() - went) / 1000).toFixed(1);
    if (!sound.waiting) { ready.everything = +((performance.now() - went) / 1000).toFixed(1); break; }
  }
  spent.sort((a, b) => a - b);
  return { ready, waiting: sound.waiting, frames: spent.length, typicalMs: +spent[spent.length >> 1].toFixed(1), worstMs: +spent.at(-1).toFixed(1), over8ms: spent.filter((x) => x > 8).length };
};
window.names = Object.keys(SCENES);
window.sketch = (name, pcm, sr) => { const x = Float32Array.from(new Int16Array(Uint8Array.from(atob(pcm), (c) => c.charCodeAt(0)).buffer), (v) => v / 32768); return draw(name, x, x, sr); };
// A stretch of the real story, with nothing added to it
window.stage = (story, name, clock, s, focus, k, rate) => {
  for (const x of story.sounds) x.sec = at(x.t);
  const play = createSim(story), rooms = hearing(story, play, mains), from = at(clock);
  SCENES[name] = { s, at: (u) => { const t = from + u * rate; return { t, focus, k, ...rooms(t), people: play.everyone(t).map((p) => (p.moving ? { ...p, steps: (dt) => stepsAt(play, p.who, t + dt) } : p)), lines: play.speaking(t), violins: null }; } };
};
window.render = async (name, sr = 48000) => {
  const sc = SCENES[name], ctx = new OfflineAudioContext(2, sc.s * sr, sr), sound = createSound({ context: ctx, budget: 1e9 }), step = 1 / 60, went = performance.now();
  let spent = 0, worst = 0, frames = 0, was = null; const todo = [...(sc.cue ?? [])];
  sound.start();
  const frame = (u) => {
    const s = sc.at(u), rate = sc.frames ? (s.t - (was?.t ?? s.t)) / step : (sc.at(u + 0.02).t - s.t) / 0.02, a = performance.now();
    while (todo.length && todo[0][0] <= u) sound.cue(todo.shift()[1]);
    sound.update({ rate, focus: null, k: 0, melody: TUNE, violins: [], events: sc.events ?? [], rooms: rooms.map((r) => (r.id === s.focus && sc.hum ? { ...r, hum: sc.hum } : r)), people: sim.everyone(Math.max(0, s.t)), power: mains(s.t), lines: sim.speaking(s.t), ...s });
    const d = performance.now() - a; if (u > 0.1) { spent += d; worst = Math.max(worst, d); frames++; } was = s;
  };
  frame(0);
  for (let u = step; u < sc.s - 0.01; u += step) {
    const q = (Math.ceil((u * sr) / 128) * 128) / sr;
    ctx.suspend(q).then(() => { frame(q); ctx.resume(); });
  }
  const buf = await ctx.startRendering(), L = buf.getChannelData(0), R = buf.getChannelData(1), pcm = new Int16Array(L.length * 2);
  let hot = 0;
  for (let i = 0; i < L.length; i++) {
    hot = Math.max(hot, Math.abs(L[i]), Math.abs(R[i]));
    pcm[i * 2] = Math.round(Math.max(-1, Math.min(1, L[i])) * 32767);
    pcm[i * 2 + 1] = Math.round(Math.max(-1, Math.min(1, R[i])) * 32767);
  }
  const bytes = new Uint8Array(pcm.buffer);
  let str = '';
  for (let i = 0; i < bytes.length; i += 32768) str += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { pcm: btoa(str), sr, hot, png: draw(name, L, R, sr), frameMs: spent / frames, worstMs: worst, load: (performance.now() - went) / 1000 / sc.s };
};

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const w = (-2 * Math.PI) / len, h = len >> 1;
    for (let k = 0; k < h; k++) {
      const c = Math.cos(w * k), s = Math.sin(w * k);
      for (let i = k; i < n; i += len) {
        const x = re[i + h] * c - im[i + h] * s, y = re[i + h] * s + im[i + h] * c;
        re[i + h] = re[i] - x;
        im[i + h] = im[i] - y;
        re[i] += x;
        im[i] += y;
      }
    }
  }
}
function draw(name, L, R, sr) {
  const W = 1500, H = 620, X0 = 46, top = 24, SH = 460, N = 4096, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), wide = W - X0 - 8, img = g.createImageData(wide, SH), lo = Math.log2(40), hi = Math.log2(16000), row = Array.from({ length: SH }, (_, y) => (2 ** (hi - ((hi - lo) * y) / SH) * N) / sr);
  g.fillStyle = '#0b0d12'; g.fillRect(0, 0, W, H);
  for (let x = 0; x < wide; x++) {
    const at = Math.floor((x / wide) * (L.length - N)), re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = (L[at + i] + R[at + i]) * 0.5 * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    fft(re, im);
    for (let y = 0; y < SH; y++) {
      const b = row[y], i = Math.floor(b), m = (j) => Math.hypot(re[j], im[j]), v = 20 * Math.log10((m(i) + (m(i + 1) - m(i)) * (b - i)) / (N / 4) + 1e-9), k = Math.min(1, Math.max(0, (v + 110) / 90)), p = (y * wide + x) * 4;
      img.data[p] = 255 * Math.min(1, k * 1.7) * k ** 0.4;
      img.data[p + 1] = 255 * k ** 2.1;
      img.data[p + 2] = 255 * Math.min(1, 0.12 + Math.sin(Math.PI * Math.min(1, k * 1.25)) * 0.55 + Math.max(0, k - 0.85) * 4);
      img.data[p + 3] = 255;
    }
  }
  g.putImageData(img, X0, top); g.fillStyle = '#c9ced8'; g.font = '12px sans-serif'; g.fillText('sound-' + name + '   -110 to -20 dB', X0, 16);
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
    const y = top + (SH * (hi - Math.log2(f))) / (hi - lo);
    g.fillText(f < 1000 ? f : f / 1000 + 'k', 8, y + 4);
    g.fillStyle = '#ffffff22';
    g.fillRect(X0, y, wide, 1);
    g.fillStyle = '#c9ced8';
  }
  const base = top + SH + 22, LH = 100;
  for (const [d, col] of [[-3, '#a33'], [-20, '#444'], [-40, '#444'], [-60, '#444']]) {
    g.fillStyle = col;
    g.fillRect(X0, base - (d * LH) / 70, wide, 1);
    g.fillStyle = '#c9ced8';
    g.fillText(d, 12, base - (d * LH) / 70 + 4);
  }
  for (let x = 0; x < wide; x++) {
    const a = Math.floor((x / wide) * L.length), b = Math.floor(((x + 1) / wide) * L.length);
    let p = 0, s = 0;
    for (let i = a; i < b; i++) { p = Math.max(p, Math.abs(L[i]), Math.abs(R[i])); s += (L[i] ** 2 + R[i] ** 2) / 2; } const y = (v) => base + Math.min(LH, (-20 * Math.log10(v + 1e-9) * LH) / 70);
    g.fillStyle = '#5d6f92';
    g.fillRect(X0 + x, y(p), 1, base + LH - y(p));
    g.fillStyle = '#e8b45e';
    g.fillRect(X0 + x, y(Math.sqrt(s / (b - a))), 1, 2);
  }
  const secs = L.length / sr; for (let s = 0; s <= secs; s += secs > 20 ? 2 : 1) g.fillText(s + 's', X0 + (s / secs) * wide, H - 4);
  return c.toDataURL('image/png').split(',')[1];
}
window.ready = true;
`;

const dbOf = (v) => (20 * Math.log10(v + 1e-9)).toFixed(1);

function wav(pcm, sr) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(2, 22);
  h.writeUInt32LE(sr, 24);
  h.writeUInt32LE(sr * 4, 28);
  h.writeUInt16LE(4, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// A click is a corner in the wave far sharper than anything around it, before or after.
export function clicks(x, sr) {
  const found = [], w = Math.round(sr * 0.004); let quiet = 0;
  const bend = (i) => Math.abs(x[i + 1] - 2 * x[i] + x[i - 1]);
  for (let i = w * 2; i < x.length - w * 2; i += w) {
    let max = 0, at = 0; for (let j = i; j < i + w; j++) { const b = bend(j); if (b > max) { max = b; at = j; } }
    if (max < 0.004) continue;
    let near = 0; for (let j = at - w; j < at + w; j++) if (Math.abs(j - at) > 3) near += bend(j); near /= w * 2;
    if (max > near * 28) found.push(+(at / sr).toFixed(2)); quiet++;
  }
  return found;
}

// Only what a laptop or a phone can play: 200 Hz to 8 kHz
export function small(x, sr) {
  const lows = [new Filter(sr, 200), new Filter(sr, 200)], highs = [new Filter(sr, 8000), new Filter(sr, 8000)];
  return x.map((v) => highs[1].low(highs[0].low(lows[1].high(lows[0].high(v)))));
}
export const rms = (x, from = 0, to = x.length) => {
  let s = 0;
  for (let i = Math.floor(from); i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / (to - from));
};
// 1 when both ears hear the same thing
function alike(x, y) {
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < x.length; i++) { a += x[i] * y[i]; b += x[i] * x[i]; c += y[i] * y[i]; }
  return a / Math.sqrt(b * c + 1e-20);
}

// Renders scenes and returns what was measured, with the left channel for closer study.
export async function listen(names, stages = []) {
  const code = await bundle();
  return withPage(async (page, errors) => {
    await open(page, code);
    for (const stage of stages) await page.evaluate((a) => window.stage(...a), stage);
    const done = [];
    for (const name of names?.length ? names : await page.evaluate(() => window.names)) {
      const r = await page.evaluate((n) => window.render(n), name), pcm = Buffer.from(r.pcm, 'base64'), all = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
      fs.mkdirSync(out, { recursive: true });
      fs.writeFileSync(path.join(out, `sound-${name}.wav`), wav(pcm, r.sr));
      fs.writeFileSync(path.join(out, `sound-${name}.png`), Buffer.from(r.png, 'base64'));
      const x = Float32Array.from({ length: all.length / 2 }, (_, i) => all[i * 2] / 32768), y = Float32Array.from({ length: all.length / 2 }, (_, i) => all[i * 2 + 1] / 32768);
      let sum = 0;
      for (const v of all) sum += (v / 32768) ** 2;
      done.push({ name, sr: r.sr, left: x, right: y, peak: r.hot, small: rms(small(x, r.sr)), alike: alike(x, y), rms: Math.sqrt(sum / all.length), clicks: [...new Set([...clicks(x, r.sr), ...clicks(y, r.sr)])], frameMs: r.frameMs, worstMs: r.worstMs, load: r.load });
    }
    return { done, errors };
  }, { deadline: 95000 });
}

async function bundle() {
  return (await build({ stdin: { contents: PAGE, resolveDir: root }, bundle: true, write: false, logLevel: 'error' })).outputFiles[0].text;
}
async function open(page, code) {
  await page.setContent('<!DOCTYPE html><p></p>');
  await page.addScriptTag({ content: code });
  await page.waitForFunction(() => window.ready);
}

// One sound on its own, with what a foley artist would ask of it: how fast it arrives, how long it
// takes to fall 20 and 40 dB, where its weight lies, and how much of it is low, middle and high.
export function measure(x, sr) {
  const w = Math.max(1, Math.round(sr * 0.003)), env = [];
  for (let i = 0; i + w <= x.length; i += w) env.push(rms(x, i, i + w));
  const top = Math.max(...env), at = env.indexOf(top), start = env.findIndex((v) => v > top * 0.1), after = (d) => { let i = env.length - 1; while (i > at && env[i] < top * d) i--; return (i - at) * 0.003; };
  const band = (lo, hi) => { const f = [new Filter(sr, lo), new Filter(sr, lo)], g = [new Filter(sr, hi), new Filter(sr, hi)]; return rms(x.map((v) => g[1].low(g[0].low(f[1].high(f[0].high(v)))))); };
  const parts = [[25, 200], [200, 800], [800, 2500], [2500, 9000]].map(([a, b]) => band(a, b) ** 2), all = parts.reduce((a, b) => a + b, 0);
  return { seconds: x.length / sr, peak: x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), attack: (at - start) * 0.003, fall20: after(0.1), fall40: after(0.01), bands: parts.map((v) => v / all), crest: x.reduce((m, v) => Math.max(m, Math.abs(v)), 0) / rms(x) };
}
export function alone(name, melody, nth = 0) {
  const part = partsOf(name)?.[0], sr = part?.score ? PLAYERS[part.score.name].rate : EVENTS[part?.name]?.rate ?? 48000;
  if (!part || part.from) throw new Error(`Nothing is called "${name}"`);
  return { sr, x: finish(part.score ? playScore(part.score, melody, nth, false)(sr) : making({ name: part.name, nth })(sr)) };
}
async function sketches(names) {
  const file = path.join(root, 'private/play.json'), melody = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).melody : [], code = await bundle(), jobs = [];
  fs.mkdirSync(out, { recursive: true });
  for (const name of names.length ? names : Object.keys(EVENTS)) {
    const went = performance.now(), { x, sr } = alone(name, melody), ms = performance.now() - went, m = measure(x, sr), pcm = Int16Array.from({ length: x.length * 2 }, (_, i) => Math.round(x[i >> 1] * 32767)), file = `one-${name.replace(/\W+/g, '-').slice(0, 40)}`;
    fs.writeFileSync(path.join(out, `${file}.wav`), wav(Buffer.from(pcm.buffer), sr));
    jobs.push([file, Buffer.from(Int16Array.from(x, (v) => Math.round(v * 32767)).buffer).toString('base64'), sr]);
    console.log(name.slice(0, 24).padEnd(24), `${m.seconds.toFixed(2)} s`, ` peak ${dbOf(m.peak)}`, ` attack ${(m.attack * 1000).toFixed(0)} ms`, ` -20 dB in ${m.fall20.toFixed(2)} s, -40 in ${m.fall40.toFixed(2)}`, ` low/mid/upper/high ${m.bands.map((v) => Math.round(v * 100)).join('/')}`, ` crest ${dbOf(m.crest)}`, ` clicks ${clicks(x, sr).join(' ') || 'none'}`, ` made in ${ms.toFixed(0)} ms`);
  }
  if (process.env.PLAIN) return; // measured only, no pictures
  await withPage(async (page) => {
    await open(page, code);
    for (const [file, pcm, sr] of jobs) fs.writeFileSync(path.join(out, `${file}.png`), Buffer.from(await page.evaluate((a) => window.sketch(...a), [file, pcm, sr]), 'base64'));
  }, { deadline: 95000 });
}

if (import.meta.filename === process.argv[1] && process.argv[2] === '--sounds') await sketches(process.argv.slice(3));
else if (import.meta.filename === process.argv[1] && process.argv[2] === '--live') {
  const code = await bundle();
  console.log(await withPage(async (page) => { await open(page, code); return page.evaluate(() => window.live(40)); }, { deadline: 80000 }));
} else if (import.meta.filename === process.argv[1]) {
  const [flag, flat, clock, seconds, lean = 1, rate = 1] = process.argv.slice(2), real = flag === '--story' && [JSON.parse(fs.readFileSync(path.join(root, 'private/play.json'), 'utf8')), 'story', clock, +seconds, flat, +lean, +rate];
  const { done, errors } = await (real ? listen(['story'], [real]) : listen(process.argv.slice(2)));
  for (const r of done) console.log(r.name.padEnd(9), `peak ${dbOf(r.peak)} dBFS`, ` average ${dbOf(r.rms)}`, ` on small speakers ${dbOf(r.small)}`, ` ears alike ${r.alike.toFixed(2)}`, ` clicks ${r.clicks.join(' ') || 'none'}`, ` update ${r.frameMs.toFixed(2)} ms (worst ${r.worstMs.toFixed(1)})`, ` rendered at ${(r.load * 100).toFixed(0)}% of real time`);
  errors.forEach((e) => console.log('PAGE ERROR', e)); process.exitCode = errors.length || done.some((r) => r.peak > 0.708) ? 1 : 0;
}
