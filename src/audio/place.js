// Where the listener is, and what the building does to a sound on its way there.
import { aptOrigin } from '../engine/layout.js';
import { clamp, mix, smooth, wander } from './dsp.js';

const FAR = 30, NEAR = 2.4; // metres from the glass, across the street and leaning in
export const isApt = (zone) => /^[1-8][A-E]$/.test(zone);
export const curve = (a, b, k) => a * (b / a) ** k;
export const originOf = (zone) => (isApt(zone) ? aptOrigin(zone) : [0, zone === 'street' ? 0 : 16, 0]);

export function listener(focus, k) {
  const s = focus ? smooth(k) : 0, o = focus ? aptOrigin(focus) : [0, 16, 0];
  return { focus, s, open: focus ? smooth((k - 0.2) / 0.8) : 0, x: o[0] * s, y: mix(16, o[1], s), d: curve(FAR, NEAR, s) };
}

// How loud, how muffled (cut, in Hz), how far to one side, and how much of the
// answer comes from a room (wet) or from a stairwell (big).
export function hear(ear, zone, x, y) {
  const dx = x - ear.x, dy = Math.abs(y - ear.y), s = ear.s, inside = isApt(zone) && zone === ear.focus;
  // The room opens out around you as you lean into it
  const depth = inside ? mix(ear.d * 0.7, 1.1, ear.open) : ear.d * 0.7, pan = (0.75 * dx) / Math.hypot(dx, depth);
  const out = (gain, cut, wet, big = 0) => ({ gain, cut, pan, wet, big });
  if (isApt(zone)) {
    const spread = 1 / (1 + Math.hypot(dx, dy) / 26);
    if (inside) return out(curve(0.24 * spread, 1, ear.open), curve(560, 15000, ear.open), mix(0.22, 0.75, ear.open));
    // Next door comes through the plaster; anything further is lost
    const next = dy < 1 ? Math.max(0, 1 - Math.abs(dx) / 9) : Math.max(0, 1 - Math.hypot(dx, dy) / 6);
    return out(0.24 * spread * mix(1, 0.75 * next, s), curve(560, 270, s), 0.15);
  }
  if (zone === 'street') return out(mix(0.7, 0.16, s), curve(9000, 1000, s), 0, 0.12);
  if (zone === 'stairs') return out(mix(0.42, 0.6 / (1 + Math.hypot(dx, dy) / 5), s), curve(1100, 620, s), 0, 0.7);
  if (zone === 'corridor') return out(mix(0.05, dy < 1 ? 0.95 / (1 + Math.abs(dx) / 5) : 0.03, s), curve(300, 850, s), 0, 0.25);
  if (zone === 'lobby') return out(mix(0.36, 0.02, s), 900, 0, 0.6);
  if (zone === 'roof') return out(mix(0.35, dy < 5 ? 0.25 : 0.02, s), 1100, 0, 0.1);
  return out(0, 200, 0);
}

// Music from another floor, by way of the street and a window left open a hand's width
export const afar = (ear) => ({ gain: 0.1 * ear.open, cut: 1500, pan: 0.18, wet: 0.35, big: 0.5 });

const FLOOR = { street: 'snow', away: 'snow', roof: 'snow', stairs: 'stair', lobby: 'tile', basement: 'tile', corridor: 'carpet' };
export const surface = (zone) => FLOOR[zone] ?? 'wood';

// The faster time runs, the more steps share one sound.
export const thin = (rate) => {
  const a = Math.abs(rate);
  return a <= 1.6 ? 1 : 2 ** Math.ceil(Math.log2(a / 1.6));
};

// The same wind seen at two scales, so gusts still come slowly when the night goes by quickly
export const gust = (t, rate = 1) => {
  const at = (x) => smooth(0.5 + 0.5 * wander(x / 19, 1)) * (0.45 + 0.55 * (0.5 + 0.5 * wander(x / 5.3, 2)));
  return mix(at(t), at(t / 45), smooth(Math.log2(Math.max(1, Math.abs(rate))) / 5));
};

// The clock can arrive in jerks: a slow scrub is a run of stops and starts. Sounds
// follow its drift instead, kept as asinh(rate) so 4000 settles to 1 as easily as 3 does.
const SETTLE = 0.12; // seconds
export const settle = (flow, rate, dt) => mix(flow, Math.asinh(rate), 1 - Math.exp(-Math.max(0, dt) / SETTLE));

// How much of a room's light is on, 0 to 1. Two lamps count as lit.
export const share = (levels) => {
  if (levels == null) return 1;
  if (typeof levels === 'number') return clamp(levels);
  const lit = Object.entries(levels).filter(([n]) => n !== 'night').map(([, v]) => +v || 0);
  return lit.length ? Math.min(1, lit.reduce((a, b) => a + b, 0) / Math.min(2, lit.length)) : 1;
};
