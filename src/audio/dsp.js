// Small signal tools. Every sound here is worked out sample by sample from a
// seed, so the same night always sounds the same.
export const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a, b, k) => a + (b - a) * k;
export const smooth = (k) => { k = clamp(k); return k * k * (3 - 2 * k); };
export const db = (d) => 10 ** (d / 20);

export function hash(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}
export function random(seed) {
  let a = hash(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let r = Math.imul(a ^ (a >>> 15), 1 | a);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
export const noise = (seed) => { const r = random(seed); return () => r() * 2 - 1; };

// A sawtooth at a phase counted in turns, its corner rounded so it does not alias. dp: turns per sample.
export function saw(phase, dp) {
  const y = 1 - 2 * phase;
  if (phase < dp) {
    const x = phase / dp;
    return y + x + x - x * x - 1;
  }
  if (phase > 1 - dp) {
    const x = (phase - 1) / dp;
    return y + x * x + x + x + 1;
  }
  return y;
}

// Smooth wandering between -1 and 1, about one turn per unit. Any x can be asked for directly.
export function wander(x, seed = 0) {
  const i = Math.floor(x), at = (n) => {
    const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
  };
  return mix(at(i), at(i + 1), smooth(x - i));
}

// State-variable filter: stays steady while its frequency moves.
export class Filter {
  constructor(sr, f, q = 0.707) { this.sr = sr; this.a = this.b = 0; this.set(f, q); }
  set(f, q = 1 / this.r) {
    this.g = Math.tan((Math.PI * Math.min(f, this.sr * 0.45)) / this.sr);
    this.r = 1 / q;
    this.h = 1 / (1 + this.g * (this.g + this.r));
  }
  tick(x) {
    this.hi = (x - this.a * (this.g + this.r) - this.b) * this.h;
    this.bp = this.a + this.g * this.hi; this.a = this.bp + this.g * this.hi;
    this.lo = this.b + this.g * this.bp; this.b = this.lo + this.g * this.bp;
  }
  low(x) { this.tick(x); return this.lo; }
  high(x) { this.tick(x); return this.hi; }
  band(x) { this.tick(x); return this.bp * this.r; }
}

export const blankOf = (seconds, sr) => new Float32Array(Math.round(seconds * sr));

// Long renders pause every few hundred samples, so the game can spread them over frames.
export function* fill(n, fn) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) { out[i] = fn(i); if ((i & 511) === 511) yield; }
  return out;
}
export function finish(job) { let r; do r = job.next(); while (!r.done); return r.value; }

// Sine of a phase counted in turns. A table, because the long renders ask for it by the million.
const TABLE = Float32Array.from({ length: 8193 }, (_, i) => Math.sin((i / 8192) * TAU));
export const sine = (turns) => {
  const x = (turns - Math.floor(turns)) * 8192, i = x | 0;
  return TABLE[i] + (TABLE[i + 1] - TABLE[i]) * (x - i);
};

// Folds the last stretch of a sound over its start, so it can loop without a seam.
export function seamless(x, fade) {
  const n = x.length - fade, out = x.slice(0, n);
  for (let i = 0; i < fade; i++) { const k = (i / fade) * (Math.PI / 2); out[i] = x[i] * Math.sin(k) + x[n + i] * Math.cos(k); }
  return out;
}
// Eases both ends to nothing and sets the loudest sample.
export function* trim(x, peak, sr, a = 0.002, z = 0.02) {
  const n = x.length; let m = 1e-9;
  for (let i = 0; i < n; i++) { const v = Math.abs(x[i]); if (v > m) m = v; if ((i & 65535) === 65535) yield; }
  const i1 = Math.max(1, a * sr), i2 = Math.max(1, z * sr);
  for (let i = 0; i < n; i++) {
    x[i] *= (peak / m) * (i < i1 ? smooth(i / i1) : 1) * (n - 1 - i < i2 ? smooth((n - 1 - i) / i2) : 1);
    if ((i & 65535) === 65535) yield;
  }
  return x;
}
// Sets the average level instead, for sounds that go on.
export function* level(x, rms) {
  let s = 0; for (let i = 0; i < x.length; i++) { s += x[i] * x[i]; if ((i & 65535) === 65535) yield; }
  const g = rms / Math.sqrt(s / x.length + 1e-18);
  for (let i = 0; i < x.length; i++) { x[i] *= g; if ((i & 65535) === 65535) yield; }
  return x;
}
