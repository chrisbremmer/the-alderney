// Turns "from this spot to that spot" into a timed walk through the building.
import { APT, CORRIDOR_Z, ROOF, STAIR_W, aptOrigin, columnX, floorY, parseApt } from './layout.js';

export const WALK = 1.25; // metres per second
export const CLIMB = 0.62; // along a stair flight

const DOOR_Z = -APT.d;
const COMMON = {
  street: { floor: 0, pos: [columnX('stairs'), 0, 5] },
  away: { floor: 0, pos: [columnX('A') - 24, 0, 5] },
  lobby: { floor: 0, pos: [columnX('stairs'), 0, -2] },
  roof: { floor: ROOF, pos: [columnX('stairs') + 3, floorY(ROOF), -2.5] },
  basement: { floor: -1, pos: [columnX('stairs') + 3, floorY(-1), -2.5] },
};

// spots: { '3B': { sofa: [x, z] | [x, z, facing] | [x, z, facing, 'seat'], aisle: z }, lobby: { bench: [x, z] } }
// aisle is a clear strip across the room, so people walk round furniture, not through it.
// A fifth value lists points to pass on the way from a spot to the aisle, such as
// the end of a coffee table: sofa: [x, z, facing, 'seat', [[x, z]]].
// Seats are left and reached from a step in front of them.
export const STEP = 0.5;
export const NEAR = 0.9; // walk.py checks the same paths

export function createNav(spots) {
  // Front doors stand right of centre unless a room says otherwise
  const doorway = (zone) => aptOrigin(zone)[0] + (spots[zone]?.doorX ?? 0.68);
  function place(ref) {
    const [zone, name] = ref.split('.');
    if (COMMON[zone]) {
      const base = COMMON[zone];
      if (!name) return { zone, floor: base.floor, pos: base.pos, facing: 0 };
      const s = spots[zone]?.[name];
      if (!s) throw new Error(`Unknown spot "${ref}"`);
      return { zone, floor: base.floor, pos: [base.pos[0] + s[0], base.pos[1], base.pos[2] + s[1]], facing: s[2] ?? 0 };
    }
    const o = aptOrigin(zone), { floor } = parseApt(zone);
    if (name === 'door') return { zone, floor, pos: [doorway(zone), o[1], DOOR_Z + 0.35], facing: Math.PI };
    if (name === 'hall') return { zone: 'corridor', apt: zone, floor, pos: [doorway(zone), o[1], CORRIDOR_Z], facing: 0 };
    const s = spots[zone]?.[name];
    if (!s) throw new Error(`Unknown spot "${ref}"`);
    return { zone, floor, pos: [o[0] + s[0], o[1], s[1]], facing: s[2] ?? 0, seat: s[3] === 'seat', via: (s[4] ?? []).map(([x, z]) => [o[0] + x, o[1], z]) };
  }

  const front = (p) => (p.seat ? [p.pos[0] + Math.sin(p.facing) * STEP, p.pos[1], p.pos[2] + Math.cos(p.facing) * STEP] : p.pos);
  // Points that carry someone between two places in one apartment without crossing furniture
  function around(zone, p, q, out = [], back = []) {
    const z = spots[zone]?.aisle, wrap = (pts) => [...out, ...pts, ...[...back].reverse()].map((pos) => (pos.pos ? pos : { pos, zone }));
    p = out.at(-1) ?? p; q = back.at(-1) ?? q;
    // To a place within reach people just take a step or two, and don't go by the aisle
    const near = !out.length && !back.length && Math.hypot(p[0] - q[0], p[2] - q[2]) < NEAR;
    if (z == null || near || Math.abs(p[0] - q[0]) < 0.35) return wrap([]);
    return wrap([[p[0], p[1], z], [q[0], p[1], z]].filter((m, i) => Math.abs((i ? q : p)[2] - z) > 0.15));
  }

  const isApt = (p) => /^[1-8][A-E]$/.test(p.zone);

  // Points between a place and the stairwell landing on its floor.
  function toLanding(p) {
    const y = floorY(p.floor), sx = columnX('stairs');
    const landing = { pos: [sx, y, CORRIDOR_Z], zone: 'stairs' };
    if (isApt(p)) {
      const x = doorway(p.zone);
      return [
        { pos: [x, y, DOOR_Z + 0.35], zone: p.zone },
        { pos: [x, y, CORRIDOR_Z], zone: 'corridor' },
        landing,
      ];
    }
    if (p.zone === 'street' || p.zone === 'away')
      return [{ pos: [sx, y, 5], zone: 'street' }, { pos: [sx, y, -2], zone: 'lobby' }, landing];
    return [landing];
  }

  function flights(from, to) {
    const out = [], dir = Math.sign(to - from), sx = columnX('stairs'), dx = STAIR_W / 2 - 0.55;
    for (let f = from; f !== to; f += dir) {
      const y0 = floorY(f), y1 = floorY(f + dir), mid = (y0 + y1) / 2;
      // Up the right-hand flight to the half landing by the window, then back up the left.
      const a = dir > 0 ? dx : -dx, b = -a;
      out.push(
        { pos: [sx + a, y0, CORRIDOR_Z + 0.9], zone: 'stairs' },
        { pos: [sx + a, mid, -0.9], zone: 'stairs', stair: true },
        { pos: [sx + b, mid, -0.9], zone: 'stairs' },
        { pos: [sx + b, y1, CORRIDOR_Z + 0.9], zone: 'stairs', stair: true },
        { pos: [sx, y1, CORRIDOR_Z], zone: 'stairs' },
      );
    }
    return out;
  }

  const cache = new Map();
  function route(fromRef, toRef, pace = WALK) {
    const key = `${fromRef}>${toRef}>${pace}`;
    if (cache.has(key)) return cache.get(key);
    const a = place(fromRef), b = place(toRef);
    const start = front(a), end = front(b), pts = [{ pos: start, zone: a.zone }];
    if (isApt(a)) pts.push(...around(a.zone, start, a.zone === b.zone ? end : toLanding(a)[0].pos, a.via, a.zone === b.zone ? b.via : []));
    if (a.zone !== b.zone || (a.zone === 'corridor' && a.apt !== b.apt)) {
      const out = toLanding(a), back = toLanding(b).reverse();
      if (a.floor === b.floor) {
        // Same floor: skip the landing itself, just use the corridor or lobby.
        pts.push(...out.slice(0, -1), ...back.slice(1));
      } else pts.push(...out, ...flights(a.floor, b.floor), ...back.slice(1));
    }
    if (isApt(b) && a.zone !== b.zone) pts.push(...around(b.zone, toLanding(b)[0].pos, end, [], b.via));
    pts.push({ pos: end, zone: b.zone });
    const legs = [];
    let t = 0;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1].pos, q = pts[i].pos;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      if (len < 1e-6) continue;
      const dur = len / (pts[i].stair ? CLIMB * Math.min(1.2, pace / WALK) : pace);
      // A leg through a doorway belongs to the side being walked on.
      legs.push({ from: p, to: q, t0: t, t1: t + dur, zone: pts[i].zone === pts[i - 1].zone ? pts[i].zone : pts[i - 1].zone, stair: !!pts[i].stair });
      t += dur;
    }
    const r = { legs, duration: t };
    cache.set(key, r);
    return r;
  }

  return { place, route, front };
}
