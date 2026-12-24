// The story's own noises: a knock, a dropped glass, a door on another floor. An entry may name
// its sound (score.js says how). If it does not, this finds one that fits the story's words.
import { at as seconds } from '../engine/clock.js';
import { ROOMS } from './beds.js';
import { Filter, fill, noise, random, sine, smooth, trim } from './dsp.js';
import * as F from './foley.js';
import { SILENT, pianoNote, readSound } from './score.js';
import { VIOLIN_RATE, hz } from './violin.js';

const { blank, puff, strike } = F;
function* struck(out, sr, at, parts, amp = 1, size = 1) {
  for (const [f, d, a] of parts) yield* strike(out, sr, at, f * size, d, a * amp, 0.05);
}
const THUD = [[74, 0.07, 0.6], [128, 0.055, 0.7], [221, 0.04, 0.5], [390, 0.022, 0.3], [760, 0.01, 0.16]];
const DOOR = [[88, 0.08, 0.7], [142, 0.06, 0.7], [236, 0.045, 0.6], [370, 0.03, 0.4], [820, 0.012, 0.22]];
const LATCH = [[1180, 0.012, 0.5], [2350, 0.009, 0.4], [3700, 0.006, 0.25], [420, 0.012, 0.3]];

// Several of one sound, each placed by hand
const series = (seconds, make, marks) => function* (sr) {
  const out = blank(seconds, sr);
  for (const [n, [at, amp]] of marks.entries()) {
    const x = yield* make(n, sr), i0 = Math.round(at * sr);
    for (let i = 0; i < x.length && i0 + i < out.length; i++) out[i0 + i] += x[i] * amp;
  }
  return yield* trim(out, 0.5, sr, 0.002, 0.1);
};

// A voice with no words at all. parts: [when, how long, semitones from, to, level]
const voiced = (seconds, pitch, parts, breath) => function* (sr) {
  const a = new Filter(sr, 620, 3), b = new Filter(sr, 1250, 4), w = noise(`voice${pitch}`);
  let p = 0;
  const out = yield* fill(Math.round(seconds * sr), (i) => {
    const s = i / sr, now = parts.find(([at, len]) => s >= at && s < at + len);
    if (!now) return a.band(0) + b.band(0);
    const [at, len, from, to, level] = now, u = (s - at) / len, env = smooth(u / 0.2) * smooth((1 - u) / 0.45) * level;
    p += (pitch * 2 ** ((from + (to - from) * u + 0.3 * sine(5.6 * s)) / 12)) / sr;
    const x = (sine(p) + 0.5 * sine(2 * p) + 0.34 * sine(3 * p) + 0.2 * sine(4 * p) + 0.1 * sine(5 * p) + breath * w()) * env;
    return a.band(x) + 0.5 * b.band(x) + 0.1 * x;
  });
  return yield* trim(out, 0.5, sr, 0.02, 0.1);
};

// say: how loud it is in the room. onset: where in the sound the thing itself happens.
// tuned: it has a pitch of its own, so one playing is not made a little bigger or smaller than the next.
export const EVENTS = {
  knock: { say: 0.5, make: series(1.3, F.rap, [[0, 1], [0.24, 0.85], [0.47, 0.95]]) },
  steps: { say: 0.4, make: series(2.9, (n, sr) => F.step('stair', n % 5, sr), [[0, 0.7], [0.48, 0.8], [0.97, 0.9], [1.44, 1], [1.93, 0.85], [2.42, 0.65]]) },
  creak: { say: 0.22, onset: 0.2, make: (sr) => F.creak(1, sr) },
  page: { say: 0.2, onset: 0.3, make: F.page },
  rummage: { say: 0.3, make: series(1.7, F.rummage, [[0, 0.8], [0.5, 1], [1, 0.7]]) },
  door: { say: 0.5, onset: 0.42, *make(sr) {
    const out = blank(1.2, sr);
    yield* puff(out, sr, 0, 420, 0.8, 0.3, 0.05, 0.12, 'swing', 700);
    yield* struck(out, sr, 0.42, DOOR);
    yield* puff(out, sr, 0.42, 700, 0.7, 0.002, 0.03, 0.8, 'jamb');
    yield* struck(out, sr, 0.47, LATCH, 0.6);
    return yield* trim(out, 0.5, sr, 0.03, 0.2);
  } },
  slam: { say: 0.85, *make(sr) {
    const out = blank(1.4, sr);
    yield* struck(out, sr, 0.004, DOOR, 1.2, 0.9);
    yield* puff(out, sr, 0.004, 900, 0.6, 0.001, 0.05, 1.5, 'slam', 300);
    yield* struck(out, sr, 0.03, LATCH, 0.7);
    yield* struck(out, sr, 0.09, DOOR, 0.25, 1.4);
    return yield* trim(out, 0.5, sr, 0.001, 0.3);
  } },
  latch: { say: 0.32, *make(sr) {
    const out = blank(0.6, sr);
    yield* struck(out, sr, 0.004, LATCH, 0.8, 0.9);
    yield* struck(out, sr, 0.16, LATCH, 1);
    yield* puff(out, sr, 0.16, 2600, 0.7, 0.001, 0.008, 0.7, 'snap');
    return yield* trim(out, 0.5, sr, 0.001, 0.1);
  } },
  thud: { say: 0.6, *make(sr) {
    const out = blank(0.8, sr);
    yield* struck(out, sr, 0.004, THUD);
    yield* puff(out, sr, 0.004, 520, 0.6, 0.003, 0.035, 0.8, 'thud');
    yield* struck(out, sr, 0.17, THUD, 0.22, 1.2);
    return yield* trim(out, 0.5, sr, 0.001, 0.2);
  } },
  smash: { say: 0.6, *make(sr) {
    const out = blank(1.8, sr), r = random('smash');
    yield* puff(out, sr, 0.004, 3600, 0.5, 0.001, 0.03, 1.6, 'burst');
    for (let i = 0; i < 46; i++) {
      const late = r() ** 2.2;
      yield* strike(out, sr, 0.01 + 1.1 * late, 1900 + 5200 * r(), 0.012 + 0.05 * r(), 0.32 * (1 - 0.75 * late) * r());
      if (i % 6 === 5) yield;
    }
    return yield* trim(out, 0.5, sr, 0.001, 0.3);
  } },
  clink: { tuned: true, say: 0.3, *make(sr) {
    const out = blank(1.6, sr);
    for (const [at, k, amp] of [[0.004, 1, 1], [0.05, 1.127, 0.5]]) yield* struck(out, sr, at, [[2093, 0.3, 0.5], [4930, 0.13, 0.25], [7800, 0.05, 0.1]], amp, k);
    return yield* trim(out, 0.4, sr, 0.001, 0.3);
  } },
  phone: { tuned: true, say: 0.24, *make(sr) {
    const out = yield* fill(Math.round(3.4 * sr), (i) => {
      const s = i / sr, on = s < 1.1 || (s > 1.7 && s < 2.8), u = s < 1.4 ? s : s - 1.7, beat = 0.55 + 0.45 * sine(21 * s);
      return on ? beat * smooth(u / 0.03) * smooth((1.1 - u) / 0.25) * (sine(1046 * s) + 0.7 * sine(1318 * s) + 0.25 * sine(2637 * s)) : 0;
    });
    return yield* trim(out, 0.4, sr, 0.01, 0.2);
  } },
  buzzer: { tuned: true, say: 0.35, *make(sr) {
    const soft = new Filter(sr, 1500, 0.7);
    const out = yield* fill(Math.round(1.1 * sr), (i) => {
      const s = i / sr;
      return soft.low(Math.tanh(3 * sine(120 * s) + sine(240 * s))) * smooth(s / 0.02) * smooth((0.8 - s) / 0.05);
    });
    return yield* trim(out, 0.4, sr, 0.01, 0.1);
  } },
  chime: { tuned: true, say: 0.35, *make(sr) {
    const out = blank(3, sr);
    for (const [at, f] of [[0.004, 659.3], [0.62, 523.3]]) yield* struck(out, sr, at, [[f, 0.5, 0.8], [f * 2.76, 0.16, 0.2], [f * 5.4, 0.05, 0.08]]);
    return yield* trim(out, 0.4, sr, 0.002, 0.5);
  } },
  scrape: { say: 0.35, *make(sr) {
    const r = random('scrape'), a = new Filter(sr, 640, 5), b = new Filter(sr, 1450, 4);
    let p = 0;
    const out = yield* fill(Math.round(1.1 * sr), (i) => {
      const u = i / (1.1 * sr);
      p += (95 + 50 * Math.sin(Math.PI * u)) / sr;
      const x = p >= 1 ? 9 * (0.5 + r()) : 0;
      if (p >= 1) p -= 1 + 0.2 * (r() - 0.5);
      return (a.band(x) + 0.6 * b.band(x)) * Math.sin(Math.PI * u) ** 0.7;
    });
    return yield* trim(out, 0.5, sr, 0.04, 0.1);
  } },
  keys: { say: 0.25, *make(sr) {
    const out = blank(1.1, sr), r = random('ring of keys');
    for (let i = 0; i < 15; i++) yield* strike(out, sr, 0.01 + 0.7 * r(), 2600 + 4200 * r(), 0.02 + 0.03 * r(), 0.2 + 0.5 * r());
    return yield* trim(out, 0.4, sr, 0.002, 0.2);
  } },
  pop: { say: 0.4, *make(sr) {
    const out = blank(0.9, sr);
    yield* strike(out, sr, 0.004, 390, 0.022, 1, -0.4);
    yield* puff(out, sr, 0.004, 1100, 0.7, 0.001, 0.012, 1.2, 'cork');
    yield* puff(out, sr, 0.05, 4300, 0.5, 0.05, 0.12, 0.2, 'fizz');
    return yield* trim(out, 0.5, sr, 0.001, 0.2);
  } },
  click: { say: 0.22, *make(sr) {
    const out = blank(0.2, sr);
    yield* struck(out, sr, 0.004, [[1900, 0.006, 0.6], [3300, 0.004, 0.4], [340, 0.01, 0.5]]);
    return yield* trim(out, 0.5, sr, 0.001, 0.05);
  } },
  match: { say: 0.25, make: F.matches([0.02], 1.5) },
  siren: { tuned: true, say: 0.2, *make(sr) {
    let p = 0;
    const soft = new Filter(sr, 900, 0.7), out = yield* fill(9 * sr, (i) => {
      const s = i / sr;
      p += (620 + 190 * sine(s * 0.23)) / sr;
      return soft.low(sine(p) + 0.4 * sine(2 * p)) * smooth(s / 3) * smooth((9 - s) / 4);
    });
    return yield* trim(out, 0.4, sr, 0.1, 0.5);
  } },
  engine: { say: 0.3, *make(sr) {
    const low = new Filter(sr, 300, 0.6), w = noise('engine'), hum = new Filter(sr, 900, 0.5);
    const out = yield* fill(7 * sr, (i) => {
      const s = i / sr, u = (s - 3.2) / 1.7, near = Math.exp(-u * u);
      if (!(i & 63)) hum.set(300 + 900 * near);
      return (low.low(w()) * 1.4 + 0.35 * hum.band(w()) + 0.12 * sine(74 * s)) * near;
    });
    return yield* trim(out, 0.5, sr, 0.3, 0.8);
  } },
  lift: { tuned: true, say: 0.35, *make(sr) {
    const out = yield* fill(4 * sr, (i) => {
      const s = i / sr;
      return (0.3 * sine(97 * s) + 0.2 * sine(194.6 * s) + 0.1 * sine(389 * s)) * smooth(s / 0.4) * smooth((3.4 - s) / 0.5);
    });
    yield* struck(out, sr, 3.3, [[880, 0.4, 0.4], [2430, 0.12, 0.1]]);
    yield* struck(out, sr, 0.02, THUD, 0.4);
    return yield* trim(out, 0.4, sr, 0.004, 0.2);
  } },
  whistle: { tuned: true, say: 0.22, *make(sr) {
    const w = noise('spout'), f = new Filter(sr, 2350, 9);
    let p = 0;
    const out = yield* fill(4 * sr, (i) => {
      const s = i / sr, up = smooth(s / 1.6);
      p += (1700 + 650 * up) / sr;
      return (sine(p) * 0.5 * up + f.band(w()) * 0.7) * up * smooth((4 - s) / 0.6);
    });
    return yield* trim(out, 0.35, sr, 0.05, 0.4);
  } },
  twang: { tuned: true, say: 0.4, *make(sr) {
    const out = blank(2.6, sr);
    for (const [n, m] of [55, 62, 69].entries()) for (let h = 1; h < 9; h++) yield* strike(out, sr, 0.004 + n * 0.02, hz(m) * h, 0.9 / h ** 0.8, (0.5 * 0.68 ** h) / (1 + n * 0.4));
    return yield* trim(out, 0.5, sr, 0.002, 0.5);
  } },
  drip: { say: 0.25, *make(sr) {
    const out = blank(2.4, sr);
    for (const [at, f] of [[0.004, 980], [0.93, 1080], [1.88, 940]]) yield* strike(out, sr, at, f, 0.02, 0.8, -0.35);
    return yield* trim(out, 0.4, sr, 0.001, 0.2);
  } },
  clap: { say: 0.4, *make(sr) {
    const out = blank(3, sr), r = random('hands together');
    for (let i = 0; i < 130; i++) {
      yield* puff(out, sr, 0.02 + 2.6 * r(), 900 + 1500 * r(), 1.3, 0.001, 0.009, 0.3 + 0.7 * r(), `cl${i}`);
      if (i % 8 === 7) yield;
    }
    return yield* trim(out, 0.4, sr, 0.05, 0.8);
  } },
  dog: { say: 0.4, make: voiced(1.1, 250, [[0.01, 0.16, 5, -5, 1], [0.42, 0.18, 4, -6, 0.8]], 0.8) },
  cat: { say: 0.18, make: voiced(1.1, 560, [[0.02, 0.8, -3, 1, 1]], 0.05) },
  laugh: { say: 0.2, onset: 0.1, make: F.laugh },
  sob: { say: 0.28, make: voiced(2.4, 235, [[0.05, 0.5, 2, -4, 0.8], [0.72, 0.2, -1, 1, 0.5], [1.0, 0.22, -1, 1, 0.5], [1.4, 0.8, 1, -6, 0.7]], 1) },
  cry: { say: 0.34, make: voiced(1.5, 330, [[0.02, 1.2, 1, 6, 1]], 0.25) },
  sigh: { say: 0.25, make: voiced(1.8, 150, [[0.05, 1.5, 1, -5, 0.7]], 2.4) },
  pages: { say: 0.2, onset: 0.3, make: series(2.9, (n, sr) => F.page(sr * (n ? 1.05 : 1)), [[0, 0.95], [1.9, 0.8]]) },
  plate: { say: 0.3, make: F.plate },
  pencil: { say: 0.17, make: F.pencil },
  laid: { say: 0.2, make: F.laid },
  cracker: { say: 0.6, onset: 0.05, make: F.cracker },
  dial: { say: 0.3, onset: 0.08, make: F.dial },
  sag: { say: 0.45, onset: 0.03, make: F.sag },
  breaker: { say: 0.7, onset: 0.34, make: F.breaker },
  thumbed: { tuned: true, say: 0.3, make: F.thumbed },
  peg: { say: 0.24, make: F.peg },
  strings: { tuned: true, say: 0.3, make: F.strings },
  broom: { say: 0.6, make: F.broom },
  stamp: { say: 0.5, make: F.stamp },
  opens: { say: 0.42, make: F.opens },
  fumble: { say: 0.45, make: F.fumble },
  unlock: { say: 0.32, make: F.unlock },
  mobile: { tuned: true, say: 0.3, make: F.mobile },
  nudge: { say: 0.42, make: F.nudge },
  carton: { say: 0.85, make: F.carton },
  matches: { say: 0.3, make: F.matches([0.02, 1.35, 2.75], 4.3) },
  drawers: { say: 0.4, make: F.drawers },
  catches: { say: 0.4, onset: 0.03, make: F.catches },
  curtains: { say: 0.34, make: F.curtains },
  knife: { say: 0.24, make: F.knife },
  plug: { say: 0.24, onset: 0.14, make: F.plug },
  unison: { tuned: true, say: 0.42, rate: VIOLIN_RATE, *make(sr) {
    // One note struck over and over while its strings are drawn together
    const r = random('unison'), out = blank(15.5, sr);
    let at = 0.02;
    for (let i = 0; i < 11; i++) {
      const gap = 1.12 + 0.24 * r() + (i % 4 === 3 ? 0.35 : 0);
      yield* pianoNote(out, sr, at, 69, gap - 0.04, 0.5 + 0.14 * r(), 7 * 0.72 ** i + 0.3, i);
      at += gap;
    }
    return yield* trim(out, 0.5, sr, 0.002, 0.4);
  } },
  foxtrot: { tuned: true, say: 0.5, rate: ROOMS.foxtrot.rate, *make(sr) { return yield* trim(yield* ROOMS.foxtrot.make(sr), 0.45, sr, 0.01, 0.01); } },
};

const CALLED = [
  [/violin string|strings? (snap|break)|pluck|twang/, 'twang'], [/smash|shatter|\bbreaks?\b|broken/, 'smash'], [/clink|toast|glasses|cheers/, 'clink'], [/slam|bang/, 'slam'], [/latch|lock|clasp|bolt|snap|violin case|case (open|clos|shut)/, 'latch'],
  [/door ?bell|chime/, 'chime'], [/buzz|intercom/, 'buzzer'], [/phone|\brings?\b|\bringing/, 'phone'], [/knock|rap\b|taps? (on|at)/, 'knock'], [/\bkeys?\b/, 'keys'], [/(?<!next )door/, 'door'],
  [/footstep|steps|feet|running|footfall|stairs/, 'steps'], [/creak|floorboard|squeak/, 'creak'], [/lift|elevator/, 'lift'], [/thud|thump|falls?\b|drop|bump|knocked over/, 'thud'],
  [/scrap|drag|chair/, 'scrape'], [/\bcork|\bpops?\b/, 'pop'], [/kettle|whistl/, 'whistle'], [/sob|weep|crying|sniff/, 'sob'], [/scream|cries|cry\b|shout|yell|shriek/, 'cry'],
  [/laugh|giggl|chuckl/, 'laugh'], [/sigh|breath|exhal/, 'sigh'], [/dog|bark/, 'dog'], [/\bcat\b|meow|\bmews?\b/, 'cat'], [/siren|ambulance|police/, 'siren'], [/\bcar\b|taxi|\bcab\b|engine|truck|plough|plow|\bvan\b/, 'engine'],
  [/applau|clap/, 'clap'], [/match|lighter|candle/, 'match'], [/drip|drop of/, 'drip'], [/page|paper|envelope|letter|unwrap/, 'page'], [/rummag|drawer|cupboard|search/, 'rummage'], [/click|switch|breaker/, 'click'],
];
// Which sound a story's entry asks for: its own `sound` if it has one, or else whatever fits its words.
// `what` is asked first, then the caption. null means nothing is played for it.
export function eventSound({ sound, what, caption } = {}) {
  if (sound != null) return SILENT.includes(sound) ? null : sound;
  for (const words of [what, caption]) {
    const s = String(words ?? '').toLowerCase();
    if (EVENTS[s]) return s;
    const found = CALLED.find(([re]) => re.test(s));
    if (found) return found[1];
  }
  return null;
}

// The parts of a named sound, or null if any of them is unknown
export function partsOf(name) {
  const parts = readSound(name);
  return parts?.every((p) => p.from || p.score || EVENTS[p.name]) ? parts : null;
}

// A story's list of noises, ready to be asked about by time. Lists are read once.
// where: the room it happens in. seconds: it goes round for that long. nth: how many of the same came before.
// score: it is music. from: this is only a window on what is being played somewhere else.
const read = new WeakMap(), VARIANTS = 3;
export function timetable(events) {
  if (read.has(events)) return read.get(events);
  const list = [], count = {};
  for (const [i, e] of events.entries()) {
    const name = eventSound(e), when = e.sec ?? (typeof e.t === 'number' ? e.t : seconds(e.t));
    for (const [k, p] of (name ? partsOf(name) ?? [] : []).entries()) {
      const item = { key: `event ${i}${k ? `.${k}` : ''}`, when: when + p.after, where: p.zone ?? e.where, name: p.name ?? 'from' };
      if (p.score) item.score = p.score;
      if (p.from) item.from = p.from;
      if (e.level != null) item.level = e.level;
      if (e.seconds != null) item.seconds = e.seconds - p.after;
      const nth = (count[item.name] = (count[item.name] ?? -1) + 1) % VARIANTS;
      if (nth) item.nth = nth;
      list.push(item);
    }
  }
  read.set(events, list);
  return list;
}
// The making of one, a hair larger or smaller each time so that no two are quite the same
export const making = ({ name, nth = 0 }) => (sr) => EVENTS[name].make(EVENTS[name].tuned ? sr : sr * [1, 1.022, 0.982][nth], nth);
