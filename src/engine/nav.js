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

// spots: { '3B': { sofa: [x, z] | [x, z, facing] }, lobby: { bench: [x, z] } }
export function createNav(spots) {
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
    if (name === 'door') return { zone, floor, pos: [o[0], o[1], DOOR_Z + 0.35], facing: Math.PI };
    if (name === 'hall') return { zone: 'corridor', apt: zone, floor, pos: [o[0], o[1], CORRIDOR_Z], facing: 0 };
    const s = spots[zone]?.[name];
    if (!s) throw new Error(`Unknown spot "${ref}"`);
    return { zone, floor, pos: [o[0] + s[0], o[1], s[1]], facing: s[2] ?? 0 };
  }

  const isApt = (p) => /^[1-8][A-E]$/.test(p.zone);

  // Points between a place and the stairwell landing on its floor.
  function toLanding(p) {
    const y = floorY(p.floor), sx = columnX('stairs');
    const landing = { pos: [sx, y, CORRIDOR_Z], zone: 'stairs' };
    if (isApt(p)) {
      const x = aptOrigin(p.zone)[0];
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
  function route(fromRef, toRef) {
    const key = `${fromRef}>${toRef}`;
    if (cache.has(key)) return cache.get(key);
    const a = place(fromRef), b = place(toRef);
    const pts = [{ pos: a.pos, zone: a.zone }];
    if (a.zone !== b.zone || (a.zone === 'corridor' && a.apt !== b.apt)) {
      const out = toLanding(a), back = toLanding(b).reverse();
      if (a.floor === b.floor) {
        // Same floor: skip the landing itself, just use the corridor or lobby.
        pts.push(...out.slice(0, -1), ...back.slice(1));
      } else pts.push(...out, ...flights(a.floor, b.floor), ...back.slice(1));
    }
    pts.push({ pos: b.pos, zone: b.zone });
    const legs = [];
    let t = 0;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1].pos, q = pts[i].pos;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      if (len < 1e-6) continue;
      const dur = len / (pts[i].stair ? CLIMB : WALK);
      // A leg through a doorway belongs to the side being walked on.
      legs.push({ from: p, to: q, t0: t, t1: t + dur, zone: pts[i].zone === pts[i - 1].zone ? pts[i].zone : pts[i - 1].zone, stair: !!pts[i].stair });
      t += dur;
    }
    const r = { legs, duration: t };
    cache.set(key, r);
    return r;
  }

  return { place, route };
}
