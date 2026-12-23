// Shared furniture. Every function draws at the current group origin, standing
// on y = 0 and facing +z (towards the street window). Place with b.group().
import { APT } from '../engine/layout.js';

const rnd = (seed) => { let s = seed * 9301 + 49297; return () => ((s = (s * 16807) % 2147483647) & 0xfffffff) / 0xfffffff; };
export { rnd };

export function shell(b, { wall = '#7d8f74', wallMat = 'paper', side = wall, floor = '#7a4a2b', floorMat = 'planks', trim = '#e6dcc6', ceiling = '#cfc6b4', dado = null, door = '#5b3a29', doorX = 0 } = {}) {
  const { w, h, d } = APT, wl = { shadow: false, r: 0, cell: 0.14 };
  b.box([w, 0.08, d], { at: [0, -0.08, -d / 2], color: floor, mat: floorMat, gloss: 0.25, ...wl });
  b.box([w, 0.05, d], { at: [0, h, -d / 2], color: ceiling, ...wl });
  b.box([w, h, 0.05], { at: [0, 0, -d - 0.025], color: wall, mat: wallMat, ...wl });
  for (const s of [-1, 1]) b.box([0.05, h, d], { at: [s * (w / 2 + 0.025), 0, -d / 2], color: side, mat: wallMat, ...wl });
  const strip = (y, hh, t, color, mat = 'none') => {
    b.box([w, hh, t], { at: [0, y, -d + t / 2], color, mat, cell: 0.2, r: 0.006 });
    for (const s of [-1, 1]) b.box([t, hh, d], { at: [s * (w / 2 - t / 2), y, -d / 2], color, mat, cell: 0.2, r: 0.006 });
  };
  if (dado) { strip(0, 0.95, 0.015, dado); strip(0.95, 0.05, 0.035, trim); }
  strip(0, 0.13, 0.03, trim); strip(h - 0.09, 0.09, 0.05, trim);
  b.group([doorX, 0, -d], 0, () => {
    b.box([1.02, 2.16, 0.07], { at: [0, 0, 0.035], color: trim, r: 0.012 });
    b.box([0.86, 2.06, 0.06], { at: [0, 0, 0.06], color: door, mat: 'wood', gloss: 0.4 });
    for (const y of [0.2, 1.12]) for (const x of [-0.2, 0.2]) b.box([0.28, 0.74, 0.02], { at: [x, y, 0.095], color: door, mat: 'wood', gloss: 0.4, r: 0.01 });
    b.ball(0.03, { at: [0.35, 0.98, 0.13], color: '#c9a14a', gloss: 1, shadow: false });
  });
}

export function legs(b, w, d, h, { color = '#4a2f20', r = 0.022, inset = 0.06 } = {}) {
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.cyl(r, r * 0.65, h, { at: [x * (w / 2 - inset), 0, z * (d / 2 - inset)], color, mat: 'wood', sides: 8 });
}
export function table(b, { w = 1.2, d = 0.7, h = 0.74, color = '#8a5a35' } = {}) {
  legs(b, w, d, h - 0.03, { color, r: 0.028 });
  b.box([w - 0.14, 0.07, d - 0.14], { at: [0, h - 0.1, 0], color, mat: 'wood' });
  b.box([w, 0.035, d], { at: [0, h - 0.035, 0], color, mat: 'wood', gloss: 0.45, cell: 0.12 });
}
export function chair(b, { color = '#6b4128', seat = '#b5523b' } = {}) {
  legs(b, 0.42, 0.42, 0.43, { color });
  b.box([0.43, 0.05, 0.43], { at: [0, 0.42, 0], color: seat, mat: 'fabric', r: 0.022 });
  for (const x of [-0.18, 0.18]) b.cyl(0.016, 0.02, 0.5, { at: [x, 0.44, -0.19], rot: [-0.1, 0, 0], color, mat: 'wood', sides: 8 });
  for (const y of [0.68, 0.84]) b.box([0.4, 0.075, 0.022], { at: [0, y, -0.215 - (y - 0.6) * 0.1], rot: [-0.1, 0, 0], color, mat: 'wood' });
}
export function sofa(b, { w = 1.8, color = '#b8683c', cushions = ['#e0b04c', '#3f6a63'], legsColor = '#3b271c' } = {}) {
  legs(b, w, 0.8, 0.12, { color: legsColor, r: 0.026 });
  b.box([w, 0.18, 0.82], { at: [0, 0.12, 0], color, mat: 'fabric', r: 0.05 });
  const n = Math.max(1, Math.round(w / 0.8)), cw = (w - 0.34) / n;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 0.17 + cw * (i + 0.5);
    b.box([cw - 0.012, 0.16, 0.62], { at: [x, 0.29, 0.08], color, mat: 'fabric', r: 0.055, cell: 0.14 });
    b.box([cw - 0.012, 0.42, 0.18], { at: [x, 0.42, -0.27], rot: [-0.14, 0, 0], color, mat: 'fabric', r: 0.07, cell: 0.14 });
  }
  b.box([w, 0.62, 0.15], { at: [0, 0.14, -0.35], color, mat: 'fabric', r: 0.06 });
  for (const s of [-1, 1]) b.box([0.17, 0.46, 0.82], { at: [s * (w / 2 - 0.085), 0.14, 0], color, mat: 'fabric', r: 0.075 });
  cushions.forEach((c, i) => b.box([0.36, 0.36, 0.13], { at: [(i ? 1 : -1) * (w / 2 - 0.36), 0.45, -0.08], rot: [-0.3, i ? -0.25 : 0.25, i ? 0.14 : -0.1], color: c, mat: i % 2 ? 'fabric' : 'knit', r: 0.06 }));
}
export function rug(b, { w = 2.2, d = 1.5, color = '#a3432f', border = '#e2cfa4' } = {}) {
  b.box([w, 0.012, d], { color: border, mat: 'fabric', shadow: false, r: 0.004, cell: 0.14 });
  b.box([w - 0.16, 0.014, d - 0.16], { at: [0, 0.002, 0], color, mat: 'rug', shadow: false, r: 0.004, cell: 0.14 });
}
export function books(b, len, { seed = 1, h = 0.23 } = {}) {
  const r = rnd(seed), colors = ['#8c2f2a', '#23465a', '#d0a24a', '#48603f', '#e3d6b8', '#5a3557', '#b5653a', '#2c2f38'];
  for (let x = 0; x < len - 0.05;) {
    const t = 0.022 + r() * 0.03, hh = h * (0.72 + r() * 0.28);
    if (r() < 0.1) { x += 0.05; continue; }
    b.box([t, hh, 0.15], { at: [x + t / 2, 0, 0], rot: [0, 0, r() < 0.08 ? 0.16 : 0], color: colors[(r() * colors.length) | 0], r: 0.004, cell: 1 });
    x += t + 0.002;
  }
}
export function bookcase(b, { w = 0.9, h = 1.9, d = 0.28, shelves = 5, color = '#6d452b', seed = 3, fill = null } = {}) {
  const T = 0.028, gap = (h - T) / shelves;
  for (const s of [-1, 1]) b.box([T, h, d], { at: [s * (w / 2 - T / 2), 0, 0], color, mat: 'wood' });
  b.box([w, h, 0.012], { at: [0, 0, -d / 2 + 0.006], color, mat: 'wood', cell: 0.2 });
  for (let i = 0; i <= shelves; i++) {
    b.box([w - T, T, d], { at: [0, i * gap, 0], color, mat: 'wood', cell: 0.2 });
    if (i < shelves) b.group([-w / 2 + 0.05, i * gap + T, 0], 0, () => (fill?.(i, w - 0.1, gap - T) ?? books(b, w - 0.1, { seed: seed + i, h: Math.min(0.26, gap - 0.06) })));
  }
}
export function pot(b, r = 0.12, h = 0.2, color = '#b5623e', gloss = 0.15) {
  b.lathe([[r * 0.68, 0], [r * 0.72, 0.01], [r * 0.95, h * 0.82], [r * 1.06, h * 0.83], [r * 1.06, h], [r * 0.9, h], [r * 0.86, h * 0.86], [0, h * 0.86]], { color, gloss, sides: 18 });
  b.cyl(r * 0.84, r * 0.84, 0.01, { at: [0, h * 0.85, 0], color: '#2b1c13', shadow: false, sides: 14 });
}
// kind: 'fern' | 'monstera' | 'snake' | 'trailing' | 'rubber' | 'cactus'
export function plant(b, kind = 'fern', { size = 1, seed = 1, potColor = '#b5623e', bare = false } = {}) {
  const r = rnd(seed), pr = 0.11 * size, ph = 0.19 * size, greens = ['#3f7d3f', '#5a9a45', '#2f6a44', '#79a94c'];
  const pick = () => greens[(r() * greens.length) | 0];
  if (!bare) pot(b, pr, ph, potColor);
  const top = bare ? 0 : ph * 0.85;
  if (kind === 'fern') for (let i = 0; i < 26; i++) {
    const a = i * 2.4, up = 0.3 + r() * 0.9;
    b.leaf((0.26 + r() * 0.2) * size, 0.055 * size, { at: [0, top, 0], rot: [-up, a, 0, 'YXZ'], color: pick(), droop: 0.75, gloss: 0.2 });
  }
  if (kind === 'monstera' || kind === 'rubber') {
    const n = kind === 'monstera' ? 11 : 16;
    if (kind === 'rubber') b.cyl(0.012 * size, 0.018 * size, 0.85 * size, { at: [0, top, 0], color: '#5a4030', sides: 8 });
    for (let i = 0; i < n; i++) {
      const a = i * 2.4 + r() * 0.4, k = i / n, y = top + (kind === 'monstera' ? 0.25 + k * 0.62 : 0.12 + k * 0.74) * size, out = (kind === 'monstera' ? 0.12 + r() * 0.16 : 0.03) * size;
      const x = Math.sin(a) * out, z = Math.cos(a) * out;
      if (kind === 'monstera') b.tube([[0, top, 0], [x * 0.4, top + (y - top) * 0.7, z * 0.4], [x, y, z]], 0.007 * size, { color: '#4b7a3c' });
      b.leaf((kind === 'monstera' ? 0.32 : 0.24) * size, (kind === 'monstera' ? 0.27 : 0.11) * size, { at: [x, y, z], rot: [kind === 'monstera' ? 0.1 + r() * 0.3 : -0.55, a, 0], color: pick(), droop: 0.4, gloss: 0.5 });
    }
  }
  if (kind === 'snake') for (let i = 0; i < 12; i++) b.leaf((0.4 + r() * 0.3) * size, 0.07 * size, { at: [(r() - 0.5) * pr, top, (r() - 0.5) * pr], rot: [-1.38 - r() * 0.12, r() * 6.3, 0], color: i % 3 ? '#4f7d48' : '#a3ad58', droop: 0.02, gloss: 0.4 });
  if (kind === 'trailing') for (let i = 0; i < 9; i++) {
    const a = i * 0.7 + r() * 0.3, len = (0.25 + r() * 0.6) * size, ex = Math.sin(a) * pr * 1.5, ez = Math.cos(a) * pr * 1.5;
    b.tube([[0, top, 0], [ex * 0.8, top + 0.05, ez * 0.8], [ex, top - len * 0.4, ez], [ex * 1.06, top - len, ez * 1.06]], 0.004, { color: '#4b7a3c', sides: 4 });
    for (let k = 0.1; k < 1; k += 0.13) b.leaf(0.075 * size, 0.06 * size, { at: [ex * 1.03, top - len * k, ez * 1.03], rot: [0.5, a + (r() - 0.5) * 2, 0], color: pick(), gloss: 0.4 });
  }
  if (kind === 'cactus') { b.ball(0.075 * size, { at: [0, top, 0], scale: [1, 1.7, 1], color: '#4d8050', mat: 'knit' }); b.ball(0.035 * size, { at: [0.07 * size, top + 0.12 * size, 0], scale: [1, 1.5, 1], color: '#5b9057' }); b.ball(0.018 * size, { at: [0, top + 0.25 * size, 0], color: '#e2577c', shadow: false }); }
}
export function floorLamp(b, id, { h = 1.55, shade = '#f0c98a', color = '#ffb066', power = 1.5 } = {}) {
  b.cyl(0.12, 0.14, 0.025, { color: '#2a2420', gloss: 0.5 });
  b.cyl(0.011, 0.011, h, { color: '#b08d48', gloss: 0.9, sides: 8, shadow: false });
  b.light(id, { at: [0, h - 0.02, 0], color, power });
  b.lathe([[0.2, h - 0.16], [0.13, h + 0.12]], { color: shade, mat: 'fabric', emit: id, glow: 0.62, shadow: false, sides: 24 });
}
export function tableLamp(b, id, { base = '#3f6a63', shade = '#f3d9a6', color = '#ffb873', power = 0.8 } = {}) {
  b.lathe([[0.06, 0], [0.075, 0.03], [0.045, 0.12], [0.015, 0.19]], { color: base, gloss: 0.8, shadow: false });
  b.light(id, { at: [0, 0.27, 0], color, power });
  b.lathe([[0.13, 0.18], [0.075, 0.36]], { color: shade, mat: 'fabric', emit: id, glow: 0.62, shadow: false });
}
export function pendant(b, id, { drop = 0.7, shade = '#2f5d57', color = '#ffc07a', power = 1.3 } = {}) {
  const y = APT.h - drop;
  b.cyl(0.004, 0.004, drop, { at: [0, y, 0], color: '#1d1a18', sides: 5, shadow: false });
  b.light(id, { at: [0, y - 0.13, 0], color, power });
  b.lathe([[0.19, y - 0.12], [0.17, y - 0.05], [0.05, y + 0.03], [0.02, y + 0.06]], { color: shade, gloss: 0.7, shadow: false });
  b.ball(0.045, { at: [0, y - 0.15, 0], color: '#fff3dc', emit: id, glow: 1.6 });
}
// points: a garland path; bulbs hang along it and all belong to one light.
export function stringLights(b, id, points, { color = '#ffc06a', bulbs = ['#ffd08a'], power = 0.5, at = points[(points.length / 2) | 0], every = 0.17 } = {}) {
  b.light(id, { at: [at[0], at[1] - 0.05, at[2] + 0.12], color, power });
  b.tube(points, 0.004, { color: '#1e2a20', sides: 4 });
  let i = 0;
  for (let s = 1; s < points.length; s++) {
    const [p, q] = [points[s - 1], points[s]], n = Math.max(1, Math.round(Math.hypot(...p.map((v, k) => v - q[k])) / every));
    for (let k = 0; k < n; k++) b.ball(0.019, { at: p.map((v, a) => v + ((q[a] - v) * k) / n - (a === 1 ? 0.035 : 0)), color: bulbs[i++ % bulbs.length], emit: id, glow: 1.7, sides: 8 });
  }
}
export function picture(b, w, h, colors = ['#24485a', '#d9a441', '#b5472f'], { frame = '#3c2a1e', seed = 1 } = {}) {
  const r = rnd(seed);
  b.box([w, h, 0.025], { color: frame, mat: 'wood' });
  b.box([w - 0.05, h - 0.05, 0.028], { at: [0, 0.025, 0.002], color: '#efe6d2', r: 0.002, shadow: false });
  for (let i = 0; i < 4; i++) { const s = 0.3 + r() * 0.35; b.box([w * s, h * s * 0.7, 0.03 + i * 0.001], { at: [(r() - 0.5) * w * (0.8 - s), 0.05 + r() * h * (0.82 - s), 0.003], color: colors[i % colors.length], r: 0.001, shadow: false }); }
}
export function counter(b, { w = 1.6, d = 0.6, h = 0.9, color = '#355e58', top = '#d8c7a5', handles = '#c9a14a' } = {}) {
  b.box([w - 0.04, 0.08, d - 0.08], { at: [0, 0, -0.03], color: '#1c1a18' });
  b.box([w, h - 0.12, d - 0.03], { at: [0, 0.08, -0.015], color, cell: 0.2 });
  const n = Math.round(w / 0.5);
  for (let i = 0; i < n; i++) { const x = -w / 2 + (w / n) * (i + 0.5); b.box([w / n - 0.03, h - 0.18, 0.02], { at: [x, 0.11, d / 2 - 0.03], color, r: 0.008 }); b.box([0.1, 0.014, 0.02], { at: [x, h - 0.16, d / 2 - 0.01], color: handles, gloss: 1, shadow: false }); }
  b.box([w + 0.02, 0.04, d + 0.02], { at: [0, h - 0.04, 0], color: top, gloss: 0.6, mat: 'wood', cell: 0.12 });
}
export function fridge(b, { color = '#d9d2bd', magnets = true } = {}) {
  b.box([0.62, 1.62, 0.6], { color, gloss: 0.6, r: 0.06, cell: 0.2 });
  b.box([0.6, 0.008, 0.02], { at: [0, 1.13, 0.295], color: '#6b675c', shadow: false });
  for (const [y, l] of [[0.8, 0.26], [1.2, 0.18]]) b.box([0.022, l, 0.03], { at: [-0.24, y, 0.315], color: '#c8c8c4', gloss: 1 });
  if (magnets) [['#c8443a', 0.05, 1.42], ['#e2b13c', 0.15, 1.3], ['#3b7a8c', -0.05, 0.92], ['#f3ecd9', 0.12, 0.86], ['#f3ecd9', 0.08, 1.45]].forEach(([c, x, y], i) => b.box([i > 2 ? 0.12 : 0.035, i > 2 ? 0.15 : 0.035, 0.008], { at: [x, y, 0.304], rot: [0, 0, (i - 2) * 0.06], color: c, r: 0.002, shadow: false }));
}
export function stove(b, id = 'oven') {
  b.box([0.6, 0.88, 0.58], { color: '#e7e0cf', gloss: 0.6, cell: 0.2 });
  b.box([0.6, 0.03, 0.58], { at: [0, 0.88, 0], color: '#232220', gloss: 0.7 });
  b.light(id, { at: [0, 0.42, 0.42], color: '#ff8a3c', power: 0.35, on: false });
  b.box([0.44, 0.3, 0.02], { at: [0, 0.28, 0.285], color: '#1a1614', gloss: 0.9 });
  b.box([0.36, 0.2, 0.024], { at: [0, 0.33, 0.286], color: '#ffb066', emit: id, glow: 0.8, shadow: false });
  for (let i = 0; i < 4; i++) { b.cyl(0.022, 0.022, 0.025, { at: [-0.2 + i * 0.13, 0.76, 0.295], rot: [Math.PI / 2, 0, 0], color: '#2a2624', shadow: false, sides: 10 }); b.cyl(0.085, 0.085, 0.012, { at: [i % 2 ? 0.15 : -0.15, 0.91, i < 2 ? 0.13 : -0.13], color: '#0f0e0d', shadow: false }); }
}
export function kettle(b, color = '#c8443a') {
  b.lathe([[0.075, 0], [0.09, 0.03], [0.08, 0.1], [0.04, 0.135], [0, 0.14]], { color, gloss: 0.9 });
  b.ball(0.013, { at: [0, 0.137, 0], color: '#1d1a18', shadow: false });
  b.tube([[0.075, 0.05, 0], [0.12, 0.09, 0], [0.135, 0.13, 0]], 0.012, { color, gloss: 0.9 });
  b.tube([[-0.06, 0.11, 0], [-0.04, 0.2, 0], [0.04, 0.2, 0], [0.06, 0.11, 0]], 0.008, { color: '#1d1a18' });
}
export function mug(b, color = '#e8dcc0') {
  b.lathe([[0.034, 0], [0.038, 0.005], [0.038, 0.085], [0.033, 0.085], [0.032, 0.07], [0, 0.07]], { color, gloss: 0.7, sides: 14 });
  b.tube([[0.036, 0.07, 0], [0.062, 0.06, 0], [0.06, 0.03, 0], [0.036, 0.02, 0]], 0.006, { color, gloss: 0.7 });
}
export function radiator(b, { w = 1.2, color = '#d9d2c0' } = {}) {
  for (let i = 0, n = Math.round(w / 0.085); i < n; i++) b.box([0.06, 0.52, 0.1], { at: [-w / 2 + (i + 0.5) * (w / n), 0.1, 0], color, r: 0.028, gloss: 0.35 });
}
export function tv(b, id, { w = 0.95, color = '#8fb4ff', power = 0.7 } = {}) {
  b.box([w + 0.04, w * 0.58, 0.045], { at: [0, 0.05, 0], color: '#141416', gloss: 0.7 });
  b.box([0.3, 0.05, 0.16], { color: '#141416' });
  b.light(id, { at: [0, w * 0.32, 0.35], color, power, flicker: 0.5, on: false });
  b.box([w, w * 0.54, 0.05], { at: [0, 0.066, 0.002], color: '#bcd2ff', emit: id, glow: 0.7, shadow: false, r: 0.004 });
}
