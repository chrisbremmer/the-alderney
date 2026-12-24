// Sounds that go on: the street, the mains, and whatever is running in each room.
// Every bed is a loop without a seam. Beds marked `tape` have a tune or a rhythm,
// so they are played in step with story time, backwards included.
import { Filter, TAU, fill, level, noise, random, seamless, sine, smooth, wander } from './dsp.js';
import { murmur } from './murmur.js';
import { hz } from './violin.js';

// Noise shaped by fn(white noise, seconds), looped by folding the end over the start
function* wash(seconds, sr, seed, fn) {
  const w = noise(seed), fade = Math.round(Math.min(1.5, seconds / 4) * sr);
  return seamless(yield* fill(Math.round(seconds * sr) + fade, (i) => fn(w(), i / sr)), fade);
}
// Struck sounds wrap round the end of the loop, so they need no folding
function* ping(out, sr, at, f, decay, amp) {
  const i0 = Math.round(at * sr), n = Math.round(decay * 7 * sr), die = Math.exp(-1 / (decay * sr)); let e = amp;
  for (let i = 0; i < n; i++) {
    out[(i0 + i) % out.length] += e * sine((f * i) / sr) * Math.min(1, (i / sr) * 1200);
    e *= die;
    if ((i & 4095) === 4095) yield;
  }
}
function* tick(out, sr, at, f, q, decay, amp, seed) {
  const i0 = Math.round(at * sr), n = Math.round(decay * 7 * sr), flt = new Filter(sr, f, q), r = noise(seed), die = Math.exp(-1 / (decay * sr));
  let e = amp;
  for (let i = 0; i < n; i++) {
    out[(i0 + i) % out.length] += e * flt.band(r()) * Math.min(1, (i / sr) * 1500);
    e *= die;
    if ((i & 4095) === 4095) yield;
  }
}
// A bubble rises in pitch as it lets go
function bubble(out, sr, at, f, amp) {
  const i0 = Math.round(at * sr), d = 6 / f, n = Math.round(d * 7 * sr); let p = 0;
  for (let i = 0; i < n; i++) {
    const s = i / sr;
    p += (f * (1 + 0.35 * (s / d))) / sr;
    out[(i0 + i) % out.length] += amp * sine(p) * Math.exp(-s / d) * Math.min(1, s * 900);
  }
}
// A held or plucked musical note made of partials [multiple, level]
function* voice(out, sr, at, seconds, f, amp, parts, { rise = 0.08, fall = 0.2, die = 0, shake = 0, wow = 0 } = {}) {
  const i0 = Math.round(at * sr), n = Math.round((seconds + fall) * sr), k = parts.length, mult = parts.map((p) => p[0]), e = parts.map((p) => p[1] * amp), fade = mult.map((m) => Math.exp((-die * (0.6 + 0.4 * m)) / sr));
  let p = 0;
  for (let i = 0; i < n; i++) {
    const s = i / sr; let y = 0;
    p += (f / sr) * (1 + (shake ? shake * sine(5.1 * s) * smooth((s - 0.2) / 0.5) : 0) + (wow ? wow * sine(0.5 * (at + s)) : 0));
    for (let h = 0; h < k; h++) { y += sine(p * mult[h]) * e[h]; e[h] *= fade[h]; }
    out[(i0 + i) % out.length] += y * (s < rise ? smooth(s / rise) : 1) * (s > seconds ? smooth((seconds + fall - s) / fall) : 1);
    if ((i & 1023) === 1023) yield;
  }
}
const add = (a, b, k = 1) => { for (let i = 0; i < a.length; i++) a[i] += b[i] * k; return a; };
const buzz = (parts) => (_, s) => { let y = 0; for (const [f, a] of parts) y += a * sine(f * s + f * 0.37); return y; };
const tone = (seconds, sr, parts) => fill(Math.round(seconds * sr), (i) => buzz(parts)(0, i / sr));

export const STREET = {
  // A city under snow is mostly missing: a low floor of sound, with one car a long way off
  city: { rate: 16000, *make(sr) {
    const make = function* (seed, car) {
      const lo = new Filter(sr, 105, 0.6), hi = new Filter(sr, 300, 0.7);
      return yield* wash(37, sr, seed, (x, s) => lo.low(x) * (1 + 0.25 * wander(s * 0.2, 1)) + 0.13 * hi.band(x) * Math.exp(-(((s - car) / 3.4) ** 2)) + 0.03 * hi.lo);
    };
    return [yield* level(yield* make('cityL', 15.2), 0.1), yield* level(yield* make('cityR', 16.4), 0.1)];
  } },
  wind: { rate: 24000, *make(sr) {
    const make = function* (seed, k) {
      const a = new Filter(sr, 380, 0.5), eave = new Filter(sr, 560, 9), wire = new Filter(sr, 890, 14), soft = new Filter(sr, 900, 0.6);
      let c = 0;
      return yield* wash(29, sr, seed, (x, s) => {
        if (!(c++ & 63)) {
          a.set(330 * 2 ** (0.5 * wander(s * 0.5, k)));
          eave.set(560 * 2 ** (0.22 * wander(s * 0.35, k + 5)));
          wire.set(860 * 2 ** (0.16 * wander(s * 0.6, k + 9)));
        }
        const y = soft.low(x);
        return a.band(y) + 0.3 * eave.band(y) * (0.5 + 0.5 * wander(s * 0.4, k + 2)) + 0.12 * wire.band(y) * (0.5 + 0.5 * wander(s * 0.5, k + 3));
      });
    };
    return [yield* level(yield* make('windL', 1), 0.1), yield* level(yield* make('windR', 1.4), 0.1)];
  } },
  // Flakes settling. Hardly there, but it is what makes the quiet sound like snow.
  flakes: { *make(sr) {
    const make = function* (seed) {
      const h = new Filter(sr, 3600, 0.6), l = new Filter(sr, 7800, 0.6), r = random(seed), out = yield* wash(11, sr, seed, (x) => 0.5 * l.low(h.high(x)));
      for (let i = 0; i < 420; i++) {
        yield* tick(out, sr, 11 * r(), 3000 + 4500 * r(), 3, 0.0015, 0.5 * r() ** 3, `${seed}${i}`);
        if (i % 30 === 0) yield;
      }
      return yield* level(out, 0.05);
    };
    return [yield* make('flakeL'), yield* make('flakeR')];
  } },
  mains: { rate: 16000, *make(sr) {
    return yield* level(yield* tone(2, sr, [[60, 0.5], [120, 1], [180, 0.28], [240, 0.4], [360, 0.17], [480, 0.09], [600, 0.05], [120.5, 0.12]]), 0.1);
  } },
  // What the ear makes up when a loud thing stops
  ring: { *make(sr) { return yield* level(yield* tone(2, sr, [[3151.5, 1], [3154, 0.7], [5290, 0.4]]), 0.05); } },
  // The stillness of a room, a little different at each ear
  air: { rate: 16000, *make(sr) {
    const make = function* (seed) {
      const l = new Filter(sr, 260, 0.5), m = new Filter(sr, 1500, 0.5);
      return yield* level(yield* wash(13, sr, seed, (x) => l.low(x) + 0.16 * m.low(x)), 0.1);
    };
    return [yield* make('airL'), yield* make('airR')];
  } },
  // Time running backwards: breaths drawn in, each one swelling until it stops
  inhale: { rate: 24000, *make(sr) {
    const make = function* (seed, shift) {
      const S = 10.4, r = random(seed), out = new Float32Array(Math.round(S * sr)), w = noise(seed), a = new Filter(sr, 600, 1.3), b = new Filter(sr, 1500, 1.8), c = new Filter(sr, 3800, 0.8);
      for (let k = 0; k < 4; k++) {
        const len = 3.6 + 0.7 * r(), i0 = Math.round((k * 2.6 + shift) * sr), n = Math.round((len + 0.35) * sr), amp = 0.7 + 0.3 * r();
        for (let i = 0; i < n; i++) {
          const s = i / sr, u = s / len, env = u < 1 ? u ** 2.6 : Math.exp(-(s - len) / 0.075) * smooth((n - i) / (0.1 * sr));
          if (!(i & 63)) { a.set(420 + 330 * Math.min(1, u)); b.set(1050 + 900 * Math.min(1, u) ** 2); } const x = w();
          out[(i0 + i) % out.length] += amp * env * (a.band(x) + 0.5 * b.band(x) + 0.12 * u * c.band(x));
          if ((i & 511) === 511) yield;
        }
      }
      return yield* level(out, 0.1);
    };
    return [yield* make('inL', 0), yield* make('inR', 0.55)];
  } },
  // Time running ahead: air going past
  rush: { rate: 24000, *make(sr) {
    const make = function* (seed, k) {
      const a = new Filter(sr, 700, 0.8), b = new Filter(sr, 2600, 0.7);
      let c = 0;
      return yield* wash(9, sr, seed, (x, s) => {
        if (!(c++ & 63)) {
          a.set(520 * 2 ** (0.6 * wander(s * 1.1, k)));
          b.set(2400 * 2 ** (0.5 * wander(s * 0.8, k + 4)));
        }
        return (a.band(x) + 0.35 * b.band(x)) * (0.75 + 0.25 * wander(s * 1.6, k + 7));
      });
    };
    return [yield* level(yield* make('ruL', 2), 0.1), yield* level(yield* make('ruR', 6), 0.1)];
  } },
};

const REED = [[1, 1], [2, 0.42], [3, 0.24], [4, 0.1], [5, 0.05]], PIANO = [[1, 1], [2.001, 0.5], [3.004, 0.22], [4.01, 0.12], [5.02, 0.06]], BOX = [[1, 1], [2.76, 0.32], [5.4, 0.1]];
const DICKENS = ['Marley was dead, to begin with. There is no doubt whatever about that.', 'Hard and sharp as flint, from which no steel had ever struck out generous fire.', 'What right have you to be merry? You are poor enough.', 'I will honour Christmas in my heart, and try to keep it all the year.', 'It was cold, bleak, biting weather, foggy withal.', 'Come in, come in, and know me better, man!'];
function* talk(out, sr, at, text, pitch, seconds, amp) {
  const v = yield* murmur(text, pitch, seconds, sr), i0 = Math.round(at * sr);
  for (let i = 0; i < v.length; i++) out[(i0 + i) % out.length] += v[i] * amp;
}

// say: how loud against the others. dies: stops with the mains, and `drags` runs down first.
export const ROOMS = {
  fridge: { say: 0.28, dies: true, drags: true, rate: 24000, *make(sr) {
    const box = new Filter(sr, 240, 0.8), out = yield* level(yield* wash(8, sr, 'fridge', (x) => box.low(x)), 0.035);
    add(out, yield* tone(8, sr, [[58.5, 0.09], [117, 0.075], [117.25, 0.03], [175.5, 0.02], [234, 0.022], [351, 0.01], [468, 0.006]]));
    return yield* level(out, 0.1);
  } },
  // A carol from another century, on a small speaker with a tired aerial
  radio: { say: 0.8, dies: true, tape: true, rate: 24000, *make(sr) {
    const Q = 0.62, tune = [[67, 1.5], [69, 0.5], [67, 1], [64, 3], [67, 1.5], [69, 0.5], [67, 1], [64, 3], [74, 2], [74, 1], [71, 3], [72, 2], [72, 1], [67, 3], [69, 2], [69, 1], [72, 1.5], [71, 0.5], [69, 1], [67, 1.5], [69, 0.5], [67, 1], [64, 3], [74, 2], [74, 1], [77, 1.5], [74, 0.5], [71, 1], [72, 3], [76, 3], [72, 1], [67, 1], [64, 1], [67, 1.5], [65, 0.5], [62, 1], [60, 5], [null, 1]];
    const bars = [48, 48, 48, 48, 55, 55, 48, 48, 53, 53, 48, 48, 55, 55, 48, 48, 55, 48, 48], fifth = { 48: [55, 64], 53: [57, 60], 55: [59, 65] };
    const beats = tune.reduce((a, [, b]) => a + b, 0), out = new Float32Array(Math.round(beats * Q * sr)); let b = 0;
    for (const [m, len] of tune) {
      if (m) yield* voice(out, sr, b * Q, len * Q - 0.06, hz(m - 2), 0.4, REED, { rise: 0.09, fall: 0.16, shake: 0.004 });
      b += len;
      yield;
    }
    for (let i = 0; i * 3 < beats; i++) {
      const root = bars[i] ?? 48;
      for (const m of [root, ...fifth[root]]) {
        yield* voice(out, sr, i * 3 * Q, 3 * Q - 0.08, hz(m - 2), m === root ? 0.24 : 0.15, REED, { rise: 0.14, fall: 0.22 });
        yield;
      }
    }
    const lo = new Filter(sr, 330, 0.7), hi = new Filter(sr, 2700, 0.8), w = noise('static'), st = new Filter(sr, 1700, 0.6);
    for (let i = 0; i < out.length; i++) {
      out[i] = hi.low(lo.high(Math.tanh(out[i] * 0.9))) + st.band(w()) * 0.012 * (1 + 0.7 * wander(i / sr, 4));
      if ((i & 511) === 511) yield;
    }
    return yield* level(out, 0.1);
  } },
  // Two people in an old film, with strings under them
  tv: { say: 0.8, dies: true, tape: true, rate: 24000, *make(sr) {
    const S = 34, out = new Float32Array(S * sr); let at = 0.4;
    for (const [i, line] of DICKENS.entries()) {
      const d = Math.max(2.5, line.length * 0.066);
      yield* talk(out, sr, at, line, i % 2 ? 188 : 112, d, 0.8);
      at += d + 0.5;
    }
    for (const [i, ch] of [[45, 60, 64, 69], [41, 57, 60, 65], [43, 58, 62, 67], [40, 56, 59, 64]].entries()) for (const m of ch) {
      yield* voice(out, sr, i * 8.5, 7.6, hz(m), 0.032, REED, { rise: 1.6, fall: 1.7, shake: 0.004 });
      yield;
    }
    const lo = new Filter(sr, 170, 0.7); for (let i = 0; i < out.length; i++) out[i] = lo.high(out[i]);
    return yield* level(out, 0.1);
  } },
  // A slow waltz on a worn record
  record: { say: 0.9, dies: true, drags: true, tape: true, rate: 24000, *make(sr) {
    const Q = 0.68, bars = [[41, 57, 60, 64], [38, 57, 60, 65], [43, 58, 62, 65], [36, 58, 62, 64], [45, 55, 60, 64], [38, 54, 60, 62], [43, 58, 60, 62], [36, 55, 58, 64], [41, 57, 60, 64], [45, 55, 60, 63], [46, 58, 62, 65], [46, 58, 61, 65], [41, 57, 60, 67], [38, 54, 60, 65], [43, 58, 62, 64], [41, 57, 60, 65]];
    const top = [[72, 0, 2], [76, 2, 1], [77, 3, 3], [74, 6, 1], [77, 7, 1], [81, 8, 1], [79, 9, 3], [76, 12, 2], [72, 14, 1], [74, 15, 2], [69, 17, 1], [70, 18, 1], [74, 19, 1], [72, 20, 1], [70, 21, 3], [69, 24, 2], [72, 26, 1], [75, 27, 3], [74, 30, 1], [77, 31, 1], [82, 32, 1], [80, 33, 2], [77, 35, 1], [79, 36, 2], [77, 38, 1], [74, 39, 2], [72, 41, 1], [70, 42, 1], [67, 43, 1], [64, 44, 1], [65, 45, 3]];
    const out = new Float32Array(Math.round(48 * Q * sr)), r = random('record'), piano = { rise: 0.006, fall: 0.25, die: 1.5, wow: 0.0022 };
    for (const [i, [root, ...ch]] of bars.entries()) {
      yield* voice(out, sr, i * 3 * Q + 0.012 * r(), 2.7 * Q, hz(root), 0.42, PIANO, piano);
      for (const b of [1, 2]) for (const m of ch) {
        yield* voice(out, sr, (i * 3 + b) * Q + 0.014 * r(), 0.7 * Q, hz(m), 0.11 + 0.03 * r(), PIANO, piano);
        yield;
      }
    }
    for (const [m, b, len] of top) {
      yield* voice(out, sr, b * Q + 0.016 + 0.02 * r(), len * Q, hz(m), 0.36 + 0.08 * r(), PIANO, { ...piano, die: 1.1 });
      yield;
    }
    const hi = new Filter(sr, 3800, 0.6), lo = new Filter(sr, 95, 0.7), w = noise('groove'), g = new Filter(sr, 2400, 0.5);
    for (let i = 0; i < out.length; i++) {
      out[i] = lo.high(hi.low(out[i])) + 0.011 * g.band(w()) + 0.02 * Math.sin(TAU * 60 * (i / sr)) * 0.2;
      if ((i & 511) === 511) yield;
    }
    for (let i = 0; i < 130; i++) {
      yield* tick(out, sr, (out.length / sr) * r(), 1600 + 2600 * r(), 1.5, 0.0009, 0.14 * r() ** 3 + 0.02, `t${i}`);
      if (i % 20 === 0) yield;
    }
    return yield* level(out, 0.1);
  } },
  kettle: { say: 0.5, rate: 24000, *make(sr) {
    const a = new Filter(sr, 620, 0.9), b = new Filter(sr, 170, 0.8), out = yield* level(yield* wash(9, sr, 'kettle', (x, s) => (a.band(x) + 0.7 * b.low(x)) * (1 + 0.2 * wander(s * 5, 2))), 0.07), r = random('boil');
    for (let i = 0; i < 260; i++) { bubble(out, sr, 9 * r(), 260 + 620 * r() ** 2, 0.07 * r()); if (i % 20 === 0) yield; } return yield* level(out, 0.1);
  } },
  rain: { say: 0.45, *make(sr) {
    const h = new Filter(sr, 2600, 0.5), out = yield* level(yield* wash(12, sr, 'sleet', (x, s) => h.band(x) * (1 + 0.4 * wander(s * 0.6, 3))), 0.012), r = random('drops');
    for (let i = 0; i < 380; i++) {
      yield* tick(out, sr, 12 * r(), 1400 + 3600 * r(), 2.5, 0.002 + 0.002 * r(), 0.32 * r() ** 2, `d${i}`);
      if (i % 4 === 0) yield* ping(out, sr, 12 * r(), 900 + 900 * r(), 0.006, 0.03 * r());
      if (i % 20 === 0) yield;
    }
    return yield* level(out, 0.06);
  } },
  clock: { say: 0.24, tape: true, rate: 24000, *make(sr) {
    const out = new Float32Array(4 * sr);
    for (let i = 0; i < 4; i++) {
      const k = i % 2 ? 0.86 : 1;
      yield* ping(out, sr, i + 0.01, 1850 * k, 0.006, 0.5);
      yield* ping(out, sr, i + 0.01, 620 * k, 0.014, 0.6);
      yield* ping(out, sr, i + 0.01, 240, 0.03, 0.4);
      yield* tick(out, sr, i + 0.01, 3000, 1, 0.002, 0.5, 'tk');
      yield* ping(out, sr, i + 0.075, 1500 * k, 0.004, 0.1);
      yield;
    }
    return yield* level(out, 0.05);
  } },
  // Wound up by hand: a wooden case, a brass escapement, and one side of the swing a little heavier
  metronome: { say: 0.34, tape: true, rate: 24000, *make(sr) {
    const Q = 60 / 66, out = new Float32Array(Math.round(4 * Q * sr));
    for (let i = 0; i < 4; i++) {
      const k = i % 2 ? 0.93 : 1, a = i % 2 ? 0.82 : 1, at = i * Q + 0.01;
      for (const [f, d, g] of [[310, 0.03, 0.4], [655, 0.022, 0.7], [1240, 0.013, 0.6], [2130, 0.007, 0.4], [3480, 0.004, 0.2]]) yield* ping(out, sr, at, f * k, d, g * a);
      yield* tick(out, sr, at, 2700, 0.9, 0.0025, 0.7 * a, `m${i % 2}`);
      // The pallet drops off the wheel and the spring takes it up
      yield* ping(out, sr, at + 0.021, 2900 * k, 0.005, 0.14);
      yield* tick(out, sr, at + 0.42 * Q, 4200, 2, 0.006, 0.04, `s${i}`);
      yield;
    }
    return yield* level(out, 0.05);
  } },
  // A slow foxtrot, sixteen bars, on a record that has been left near a radiator
  foxtrot: { say: 0.9, dies: true, tape: true, rate: 24000, *make(sr) {
    const Q = 60 / 92, r = random('foxtrot'), out = new Float32Array(Math.round(64 * Q * sr)), warp = 0.0045;
    const bars = [[41, 57, 60, 64], [50, 57, 60, 65], [43, 58, 62, 65], [48, 58, 64, 67], [41, 57, 60, 64], [44, 59, 62, 65], [43, 58, 62, 65], [48, 58, 62, 64], [46, 58, 62, 65], [46, 58, 61, 67], [45, 60, 64, 67], [50, 60, 66, 69], [43, 58, 62, 65], [48, 58, 64, 70], [41, 57, 60, 65], [48, 58, 62, 64]];
    const top = [[72, 0.5, 0.5], [74, 1, 0.5], [77, 1.5, 2.3], [76, 4, 1], [74, 5, 1.5], [72, 6.5, 1.3], [70, 8.5, 0.5], [72, 9, 0.5], [74, 9.5, 2.2], [72, 12, 1], [70, 13, 1.5], [67, 14.5, 1.2], [69, 16.5, 0.5], [72, 17, 0.5], [76, 17.5, 2.2], [77, 20, 1], [74, 21, 1.5], [71, 22.5, 1.3], [70, 24, 3], [67, 27, 1], [72, 28, 3.2],
      [74, 32.5, 0.5], [77, 33, 0.5], [82, 33.5, 2.2], [81, 36, 1], [79, 37, 1.5], [77, 38.5, 1.2], [76, 40, 1.5], [79, 41.5, 2], [78, 44, 1.5], [74, 45.5, 2], [77, 48, 1], [74, 49, 1.5], [70, 50.5, 1.2], [72, 52, 1], [76, 53, 1], [74, 54, 1.8], [69, 56, 1.5], [70, 57.5, 0.5], [77, 58, 3.6]];
    const horn = [[1, 1], [2, 0.16], [3, 0.5], [4, 0.09], [5, 0.24], [7, 0.1]], bass = [[1, 1], [2, 0.6], [3, 0.3], [4, 0.12]], banjo = [[1, 1], [2, 0.7], [3, 0.45], [4, 0.25], [5, 0.14]];
    for (const [i, [root, ...ch]] of bars.entries()) {
      for (const [b, m] of [[0, root], [2, root - 5 < 36 ? root + 7 : root - 5]]) yield* voice(out, sr, (i * 4 + b) * Q + 0.012 * r(), 0.8 * Q, hz(m), 0.34, bass, { rise: 0.012, fall: 0.14, die: 2.2, wow: warp });
      for (const b of [1, 3]) for (const [k, m] of ch.entries()) {
        yield* voice(out, sr, (i * 4 + b) * Q + 0.009 * k + 0.012 * r(), 0.24 * Q, hz(m), 0.085 + 0.03 * r(), banjo, { rise: 0.004, fall: 0.1, die: 7, wow: warp });
        yield;
      }
      yield* tick(out, sr, (i * 4 + 1) * Q, 3000, 0.6, 0.03, 0.05, `br${i}`);
      yield* tick(out, sr, (i * 4 + 3) * Q, 3000, 0.6, 0.03, 0.06, `bs${i}`);
    }
    // A clarinet that is never quite on the beat
    for (const [m, b, len] of top) {
      yield* voice(out, sr, b * Q + 0.02 + 0.03 * r(), len * Q * 0.94, hz(m), 0.21 + 0.05 * r(), horn, { rise: 0.045, fall: 0.09, shake: 0.0035, wow: warp });
      yield;
    }
    const hi = new Filter(sr, 3300, 0.7), lo = new Filter(sr, 130, 0.7), w = noise('worn'), g = new Filter(sr, 2600, 0.5), turnOf = (s) => (s * 33.3) / 60;
    for (let i = 0; i < out.length; i++) {
      const s = i / sr, u = turnOf(s) % 1;
      // The surface comes round with the disc
      out[i] = lo.high(hi.low(Math.tanh(out[i] * 0.9))) + 0.02 * g.band(w()) * (1 + 0.6 * Math.exp(-(((u - 0.3) / 0.1) ** 2)));
      if ((i & 511) === 511) yield;
    }
    for (let i = 0; i < 150; i++) {
      const again = i % 3 === 0 ? (Math.floor(r() * 23) * 60) / 33.3 + 0.21 : (out.length / sr) * r();
      yield* tick(out, sr, again % (out.length / sr), 1600 + 2600 * r(), 1.5, 0.0009, 0.16 * r() ** 2 + 0.03, `fx${i}`);
      if (i % 20 === 0) yield;
    }
    return yield* level(out, 0.1);
  } },
  radiator: { say: 0.22, rate: 24000, *make(sr) {
    const a = new Filter(sr, 3300, 1.2), b = new Filter(sr, 200, 0.6), out = yield* level(yield* wash(19, sr, 'steam', (x, s) => a.band(x) * smooth(wander(s * 0.35, 8) * 1.6) + 0.5 * b.low(x)), 0.05), r = random('pipes');
    for (const at of [2.1, 2.62, 3.4, 9.7, 13.2, 13.5, 16.8]) {
      const k = 0.4 + 0.6 * r();
      for (const [f, d, g] of [[410, 0.05, 0.3], [1130, 0.03, 0.18], [1960, 0.018, 0.1], [150, 0.04, 0.3]]) yield* ping(out, sr, at, f * (0.95 + 0.1 * r()), d, g * k);
      yield;
    }
    return yield* level(out, 0.08);
  } },
  aquarium: { say: 0.4, dies: true, rate: 24000, *make(sr) {
    const l = new Filter(sr, 1100, 0.6), out = yield* level(yield* wash(10, sr, 'tank', (x) => l.low(x)), 0.012), r = random('tank');
    add(out, yield* tone(10, sr, [[60, 0.02], [120, 0.03], [240, 0.008]]));
    for (let i = 0; i < 230; i++) {
      bubble(out, sr, 10 * r(), 420 + 900 * r() ** 1.5, 0.1 * r());
      if (i % 20 === 0) yield;
    }
    return yield* level(out, 0.08);
  } },
  fan: { say: 0.4, dies: true, drags: true, rate: 24000, *make(sr) {
    const a = new Filter(sr, 520, 0.6), out = yield* wash(8, sr, 'fan', (x, s) => a.band(x) * (1 + 0.16 * Math.sin(TAU * 23 * s)));
    yield* level(out, 0.08);
    add(out, yield* tone(8, sr, [[60, 0.012], [120, 0.02]]));
    return yield* level(out, 0.09);
  } },
  fire: { say: 0.6, rate: 24000, *make(sr) {
    const l = new Filter(sr, 190, 0.6), m = new Filter(sr, 900, 0.5), out = yield* level(yield* wash(14, sr, 'fire', (x, s) => l.low(x) * (1 + 0.5 * wander(s * 3, 4)) + 0.06 * m.band(x)), 0.07), r = random('embers');
    for (let i = 0; i < 210; i++) {
      yield* tick(out, sr, 14 * r(), 900 + 3400 * r(), 1.6, 0.001 + 0.004 * r() ** 2, 0.9 * r() ** 4 + 0.03, `e${i}`);
      if (i % 15 === 0) yield;
    }
    return yield* level(out, 0.09);
  } },
  typewriter: { say: 0.5, tape: true, *make(sr) {
    const out = new Float32Array(17 * sr), r = random('keys'); let at = 0.3;
    for (let i = 0; at < 14.6; i++) {
      const a = 0.5 + 0.5 * r();
      yield* tick(out, sr, at, 2300 + 500 * r(), 1.4, 0.004, a, `k${i}`);
      yield* ping(out, sr, at, 430 + 60 * r(), 0.014, 0.3 * a);
      yield* ping(out, sr, at + 0.012, 1350, 0.006, 0.16 * a);
      at += r() < 0.17 ? 0.35 + 0.5 * r() : 0.11 + 0.1 * r();
      yield;
    }
    yield* ping(out, sr, 14.9, 2480, 0.25, 0.16);
    yield* tick(out, sr, 15.6, 1500, 1, 0.09, 0.5, 'slide');
    yield* ping(out, sr, 15.85, 240, 0.04, 0.5);
    return yield* level(out, 0.06);
  } },
  sewing: { say: 0.5, dies: true, tape: true, rate: 24000, *make(sr) {
    const out = new Float32Array(13 * sr), r = random('sew');
    for (const [from, to] of [[0.5, 3.6], [5.1, 6.4], [7.6, 11.4]]) for (let at = from, i = 0; at < to; i++) {
      const k = smooth((at - from) / 0.5) * smooth((to - at) / 0.5);
      yield* tick(out, sr, at, 1500, 1.2, 0.005, 0.35 * (0.5 + k), `s${i}`);
      yield* ping(out, sr, at, 175, 0.02, 0.4 * (0.4 + k));
      at += 1 / (5 + 8 * k + r());
      if (i % 6 === 0) yield;
    }
    return yield* level(out, 0.07);
  } },
  party: { say: 0.9, tape: true, rate: 24000, *make(sr) {
    const S = 23, out = new Float32Array(S * sr), r = random('guests');
    for (let i = 0; i < 26; i++) {
      const line = DICKENS[Math.floor(r() * 6)];
      yield* talk(out, sr, S * r(), line, 98 + 125 * r(), line.length * 0.06, 0.25 + 0.4 * r() ** 2);
    }
    for (let i = 0; i < 9; i++) {
      const at = S * r(), f = 1900 + 1500 * r(), a = 0.03 + 0.05 * r();
      yield* ping(out, sr, at, f, 0.12, a);
      yield* ping(out, sr, at, f * 2.32, 0.05, a * 0.5);
    }
    return yield* level(out, 0.1);
  } },
  water: { say: 0.6, rate: 24000, *make(sr) {
    const a = new Filter(sr, 1300, 0.5), out = yield* level(yield* wash(8, sr, 'tap', (x, s) => a.band(x) * (1 + 0.2 * wander(s * 9, 2))), 0.03), r = random('tap');
    for (let i = 0; i < 420; i++) {
      bubble(out, sr, 8 * r(), 500 + 1700 * r() ** 1.5, 0.12 * r());
      if (i % 20 === 0) yield;
    }
    return yield* level(out, 0.08);
  } },
  // A can tipped into a flowerpot
  pour: { say: 0.5, rate: 24000, *make(sr) {
    const l = new Filter(sr, 700, 0.6), out = yield* level(yield* wash(6, sr, 'can', (x, s) => l.band(x) * (1 + 0.3 * wander(s * 7, 2))), 0.012), r = random('can');
    for (let i = 0; i < 300; i++) { bubble(out, sr, 6 * r(), 380 + 1300 * r() ** 2, 0.12 * r()); if (i % 20 === 0) yield; } return yield* level(out, 0.07);
  } },
  // Handwriting without a pause in it. The write pose says when the pen lifts.
  pen: { say: 0.4, rate: 24000, *make(sr) {
    const a = new Filter(sr, 3100, 1), b = new Filter(sr, 900, 0.8);
    return yield* level(yield* wash(11, sr, 'nib', (x, s) => (a.band(x) + 0.6 * b.band(x)) * smooth(1.2 + 1.6 * wander(s * 2.4, 5)) * (0.35 + 0.65 * Math.abs(Math.sin(s * 17 + 2 * wander(s, 3))))), 0.05);
  } },
  purr: { say: 0.35, rate: 24000, *make(sr) {
    const a = new Filter(sr, 240, 0.9);
    return yield* level(yield* wash(9.6, sr, 'cat', (x, s) => {
      const b = (s % 2.4) / 2.4, on = b < 0.55 ? smooth(b / 0.08) * smooth((0.55 - b) / 0.08) : 0.7 * smooth((b - 0.58) / 0.08) * smooth((1 - b) / 0.06);
      return a.low(x) * Math.max(0, Math.sin(TAU * (b < 0.55 ? 25 : 28) * s)) ** 3 * on;
    }), 0.07);
  } },
  musicbox: { say: 0.6, tape: true, rate: 24000, *make(sr) {
    const Q = 0.44, out = new Float32Array(Math.round(48 * Q * sr)), r = random('box');
    for (const [i, m] of [84, 0, 79, 81, 0, 76, 79, 0, 0, 74, 76, 0, 77, 0, 74, 76, 0, 72, 74, 0, 0, 0, 67, 71, 84, 0, 88, 86, 0, 81, 83, 0, 0, 79, 81, 0, 77, 0, 81, 79, 0, 76, 72, 0, 0, 0, 0, 0].entries()) {
      if (m) yield* voice(out, sr, i * Q + 0.02 * r(), 0.05, hz(m), 0.3 + 0.1 * r(), BOX, { rise: 0.002, fall: 1.7, die: 2.4 });
      if (i % 6 === 0) yield* voice(out, sr, i * Q, 0.05, hz([60, 57, 65, 55][(i / 6) % 4]), 0.25, BOX, { rise: 0.002, fall: 1.9, die: 1.9 });
      yield;
    }
    return yield* level(out, 0.05);
  } },
  computer: { say: 0.3, dies: true, rate: 24000, *make(sr) {
    const a = new Filter(sr, 700, 0.6), out = yield* level(yield* wash(9, sr, 'pc', (x) => a.low(x)), 0.05);
    add(out, yield* tone(9, sr, [[120, 0.02], [241, 0.006], [1730, 0.0012]]));
    return yield* level(out, 0.07);
  } },
};
// What a story may call them
const NAMES = [[/tv|telly|television|film|movie/, 'tv'], [/record|gramophone|vinyl|turntable/, 'record'], [/radio|wireless|carol/, 'radio'], [/fridge|freezer|icebox/, 'fridge'], [/kettle|stove|pot|cook|soup|oven/, 'kettle'], [/rain|sleet|drip|hail/, 'rain'], [/typewriter|typing/, 'typewriter'], [/sewing|loom/, 'sewing'], [/musicbox|music box|mobile|nursery/, 'musicbox'], [/clock|tick|metronome/, 'clock'], [/radiator|steam|pipe|heater|boiler/, 'radiator'], [/aquarium|fish|tank/, 'aquarium'], [/fire|hearth|candle|log/, 'fire'], [/party|crowd|guest|people|family|dinner/, 'party'], [/water|shower|bath|tap|sink|wash/, 'water'], [/cat|purr/, 'purr'], [/fan|vent|air|extractor|dehumid/, 'fan'], [/computer|server|laptop|printer|console/, 'computer'], [/hum/, 'fridge']];
export const roomSound = (name) => {
  const s = String(name ?? '').toLowerCase();
  return ROOMS[s] ? s : (NAMES.find(([re]) => re.test(s))?.[1] ?? null);
};
