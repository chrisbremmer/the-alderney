// The whole building as a pure function of time. Nothing here remembers the
// previous frame, so playing, rewinding and jumping always agree.
import { at } from './clock.js';
import { WALK, createNav } from './nav.js';
import { gaitOf } from './poses.js';

export const RISE = 1.3;
// Things done on the floor or lying down, which take as long to get up from as a chair
const LOW = new Set(['kneel', 'sleep', 'slump', 'weep']);
const seconds = (t) => (typeof t === 'number' ? t : at(t));

const held = (x) => (x == null ? [] : [].concat(x));
// People keep their own habits: a number that never changes, worked out from their name
const own = (who) => [...who].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7);

// Index of the last entry with entry.t <= t, or -1.
export function lastAt(list, t) {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].t <= t) lo = mid + 1; else hi = mid;
  }
  return lo - 1;
}

// Turning right round takes a few steps on the spot, before setting off or on getting there.
const TURN = 1.25, bend = (a, b) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
const spin = (a, b) => (bend(a, b) < 1 ? 0 : (TURN * bend(a, b)) / Math.PI);
const way = (l) => Math.atan2(l.to[0] - l.from[0], l.to[2] - l.from[2]);
function turned(route, before, after) {
  const { legs } = route, first = legs[0], last = legs.at(-1);
  if (!first || route.duration < 0.3) return route;
  const a = spin(before, way(first)), b = spin(way(last), after), move = (l, by) => ({ ...l, t0: l.t0 + by, t1: l.t1 + by }), end = a + route.duration;
  const spot = (pos, zone, t0, t1, facing) => ({ from: pos, to: pos, zone, t0, t1, still: true, facing });
  return { legs: [...(a ? [spot(first.from, first.zone, 0, a, before)] : []), ...legs.map((l) => move(l, a)), ...(b ? [spot(last.to, last.zone, end, end + b, after)] : [])], duration: end + b };
}

/* story = {
     spots:  { '3B': { sofa: [x, z, facing] } },
     people: { ida: { name, home, age: 'old' } },
     tracks: { ida: [{ t: '6:00', at: '3B.sofa', do: 'sit' }, ...] },
     lines:  [{ t, who, text, dur? }],
     states: { '3B.tv': [{ t, v }] },
   }
   A track entry means "at t, set off for this spot, and do this on arrival".
   It may also say hold (what is in their hands there), carry (what is in them on
   the way), mood (how they walk) and face. hold and carry are prop names, one or a list. */
export function createSim(story) {
  const nav = createNav(story.spots ?? {});
  const tracks = {}, problems = [];

  for (const [who, raw] of Object.entries(story.tracks)) {
    if (!story.people[who]) problems.push(`${who}: has a track but is not in people`);
    const me = story.people[who] ?? {}, habits = { seed: own(who), age: me.age };
    const list = raw.map((e) => ({ ...e, t: seconds(e.t), habits: { ...habits, mood: e.mood, top: e.top, seat: e.seat, pair: e.pair, partner: e.partner, taller: e.taller } }));
    if (!list.length || list[0].t !== 0) { problems.push(`${who}: must start at 6:00`); continue; }
    list.forEach((e, i) => {
      const prev = list[i - 1];
      if (prev && e.t <= prev.t) problems.push(`${who}: entries out of order at ${e.at}`);
      try {
        e.place = nav.place(e.at);
        e.route = prev && prev.at !== e.at ? nav.route(prev.at, e.at) : null;
      } catch (err) { problems.push(`${who}: ${err.message}`); return; }
      // Getting out of a seat and into one both take a moment.
      e.low = e.place?.seat || LOW.has(e.do);
      e.rise = e.route && prev.low ? RISE : 0;
      e.settle = e.route && e.low ? RISE : 0;
      // Someone short of time walks faster than they like to, and then turns on their heel
      const until = list[i + 1]?.t ?? Infinity, faces = [prev?.face ?? prev?.place?.facing, e.face ?? e.place.facing], usual = gaitOf(e.habits).speed;
      for (const [pace, round] of e.route ? [[usual, true], [WALK, true], [WALK, false]] : []) {
        const r = nav.route(prev.at, e.at, Math.max(usual, pace));
        e.route = round ? turned(r, ...faces) : r; e.pace = Math.max(usual, pace);
        if (e.t + e.rise + e.route.duration + e.settle <= until) break;
      }
      e.arrive = e.t + (e.route ? e.rise + e.route.duration + e.settle : 0);
      if (prev && prev.arrive > e.t + 1e-6)
        problems.push(`${who}: still walking to ${prev.at} when leaving for ${e.at} (${Math.ceil(prev.arrive - e.t)}s short)`);
    });
    tracks[who] = list;
  }
  for (const who of Object.keys(story.people)) if (!story.tracks[who]) problems.push(`${who}: has no track`);

  const lines = (story.lines ?? [])
    .map((l) => ({ ...l, t: seconds(l.t), dur: l.dur ?? Math.max(2.5, l.text.length * 0.065) }))
    .sort((a, b) => a.t - b.t);
  const states = {};
  for (const [k, v] of Object.entries(story.states ?? {}))
    states[k] = v.map((e) => ({ ...e, t: seconds(e.t) })).sort((a, b) => a.t - b.t);

  const hands = (x) => { const all = held(x); return { carry: all[0] ?? null, holds: all }; };
  function person(who, t) {
    const list = tracks[who];
    const i = Math.max(0, lastAt(list, t)), e = list[i];
    if (e.route && t < e.arrive) {
      const dt = t - e.t - e.rise, seated = dt < 0 ? list[i - 1] : dt >= e.route.duration ? e : null;
      if (seated) {
        const k = dt < 0 ? -dt / e.rise : (dt - e.route.duration) / e.settle, p = seated.place, f = nav.front(p), s = k * k * (3 - 2 * k);
        return { who, pos: f.map((v, j) => v + (p.pos[j] - v) * s), zone: p.zone, moving: false, stair: false, pose: seated.do ?? 'sit', seated: k,
          ...hands(seated.hold), ...seated.habits, facing: seated.face ?? p.facing, phase: dt < 0 ? t - seated.arrive : 0, since: e.t, spot: seated.at };
      }
      const leg = e.route.legs.find((l) => dt < l.t1) ?? e.route.legs.at(-1);
      const k = Math.min(1, (dt - leg.t0) / (leg.t1 - leg.t0));
      const pos = leg.from.map((v, i) => v + (leg.to[i] - v) * k);
      return {
        who, pos, zone: leg.zone, moving: true, stair: leg.stair, pose: 'walk', ...hands(e.carry), ...e.habits,
        facing: leg.facing ?? way(leg), phase: dt, since: e.t, left: e.route.duration - dt, was: list[i - 1].place.seat ? null : { pose: list[i - 1].do ?? 'stand', phase: t - list[i - 1].arrive },
      };
    }
    return {
      who, pos: e.place.pos, zone: e.place.zone, moving: false, stair: false, pose: e.do ?? 'stand',
      ...hands(e.hold), ...e.habits, facing: e.face ?? e.place.facing, phase: t - e.arrive, since: e.arrive, spot: e.at,
    };
  }

  const value = (key, t, fallback = null) => {
    const list = states[key];
    const i = list ? lastAt(list, t) : -1;
    return i < 0 ? fallback : list[i].v;
  };

  return {
    nav, problems, tracks, lines, states, person, value,
    people: Object.keys(tracks),
    everyone: (t) => Object.keys(tracks).map((w) => person(w, t)),
    speaking: (t) => lines.filter((l) => t >= l.t && t < l.t + l.dur),
  };
}
