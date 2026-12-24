// How fast the night passes. From the street it hurries; at a window it slows to life
// speed whenever that room has something to show, and drifts quickly through the lulls.
import { at } from '../engine/clock.js';

export const STREET = 45, LULL = 24;

export function momentsOf(sim, id, sounds = []) {
  const out = [];
  for (const [who, list] of Object.entries(sim.tracks)) for (const e of list) {
    const i = list.indexOf(e), from = list[i - 1]?.place.zone;
    if (from && (e.place.zone === id || from === id)) out.push([e.t - 1.5, Math.min(e.arrive ?? e.t, e.t + 40) + 7]);
  }
  for (const l of sim.lines) if ((l.where ?? sim.person(l.who, l.t).zone) === id) out.push([l.t - 2.5, l.t + l.dur + 2]);
  for (const [k, list] of Object.entries(sim.states)) if (k.startsWith(`${id}.`)) for (const e of list) if (e.t > 0) out.push([e.t - 2, e.t + 5]);
  for (const e of sounds) if (e.where === id && e.caption) { const t = typeof e.t === 'number' ? e.t : at(e.t); out.push([t - 2.5, t + Math.min(e.seconds ?? 4, 12) + 1]); }
  out.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const m of out) { const last = merged.at(-1); if (last && m[0] <= last[1] + 4) last[1] = Math.max(last[1], m[1]); else merged.push([...m]); }
  return merged;
}

// Real speed inside a moment, easing up to LULL in the gaps between.
export function rateAt(moments, t) {
  let gap = Infinity;
  for (const [a, b] of moments) { if (t >= a && t <= b) return 1; gap = Math.min(gap, t < a ? a - t : (t - b) * 0.6); }
  return Math.min(LULL, 1 + gap * 0.55);
}
