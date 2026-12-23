// The whole building as a pure function of time. Nothing here remembers the
// previous frame, so playing, rewinding and jumping always agree.
import { at } from './clock.js';
import { createNav } from './nav.js';

const seconds = (t) => (typeof t === 'number' ? t : at(t));

// Index of the last entry with entry.t <= t, or -1.
export function lastAt(list, t) {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].t <= t) lo = mid + 1; else hi = mid;
  }
  return lo - 1;
}

/* story = {
     spots:  { '3B': { sofa: [x, z, facing] } },
     people: { ida: { name, home } },
     tracks: { ida: [{ t: '6:00', at: '3B.sofa', do: 'sit' }, ...] },
     lines:  [{ t, who, text, dur? }],
     states: { '3B.tv': [{ t, v }] },
   }
   A track entry means "at t, set off for this spot, and do this on arrival". */
export function createSim(story) {
  const nav = createNav(story.spots ?? {});
  const tracks = {}, problems = [];

  for (const [who, raw] of Object.entries(story.tracks)) {
    if (!story.people[who]) problems.push(`${who}: has a track but is not in people`);
    const list = raw.map((e) => ({ ...e, t: seconds(e.t) }));
    if (!list.length || list[0].t !== 0) { problems.push(`${who}: must start at 6:00`); continue; }
    list.forEach((e, i) => {
      const prev = list[i - 1];
      if (prev && e.t <= prev.t) problems.push(`${who}: entries out of order at ${e.at}`);
      try {
        e.place = nav.place(e.at);
        e.route = prev && prev.at !== e.at ? nav.route(prev.at, e.at) : null;
      } catch (err) { problems.push(`${who}: ${err.message}`); return; }
      e.arrive = e.t + (e.route?.duration ?? 0);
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

  function person(who, t) {
    const list = tracks[who];
    const e = list[Math.max(0, lastAt(list, t))];
    if (e.route && t < e.arrive) {
      const dt = t - e.t;
      const leg = e.route.legs.find((l) => dt < l.t1) ?? e.route.legs.at(-1);
      const k = Math.min(1, (dt - leg.t0) / (leg.t1 - leg.t0));
      const pos = leg.from.map((v, i) => v + (leg.to[i] - v) * k);
      return {
        who, pos, zone: leg.zone, moving: true, stair: leg.stair, pose: 'walk', carry: e.carry ?? null,
        facing: Math.atan2(leg.to[0] - leg.from[0], leg.to[2] - leg.from[2]), phase: dt, since: e.t,
      };
    }
    return {
      who, pos: e.place.pos, zone: e.place.zone, moving: false, stair: false, pose: e.do ?? 'stand',
      carry: e.hold ?? null, facing: e.face ?? e.place.facing, phase: t - e.arrive, since: e.arrive, spot: e.at,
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
