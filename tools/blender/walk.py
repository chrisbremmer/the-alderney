"""Can people reach every spot in rooms/<ID>/spots.json without passing through furniture?
Follows the same paths as src/engine/nav.js: door, aisle, via points, spot."""
import json, math, os
from mathutils import Vector
import lib

BODY, HEIGHTS, STEP, NEAR = 0.15, (0.2, 0.45, 0.75, 1.05, 1.35, 1.6), 0.5, 0.9


def check(apt):
    folder, bad = os.path.join(lib.ROOT, 'rooms', apt), []
    spots = json.load(open(os.path.join(folder, 'spots.json')))
    aisle, door = spots.get('aisle'), (spots.get('doorX', 0.68), -4.05)
    named = {k: v for k, v in spots.items() if k not in ('aisle', 'doorX')}
    story = os.path.join(lib.ROOT, 'private/story.json')
    if os.path.exists(story):
        for a in json.load(open(story))['apartments']:
            if a['id'] == apt:
                bad += [f'missing spot "{k}"' for k in a['spots'] if k not in named and k not in ('door', 'aisle')]
    scene, dg = lib.bpy.context.scene, lib.bpy.context.evaluated_depsgraph_get()

    def touching(x, z):
        """Names of whatever a body standing at x, z would overlap"""
        out = set()
        for h in HEIGHTS:
            for i in range(12):
                a = i * math.pi / 6
                hit, _, _, _, o, _ = scene.ray_cast(dg, Vector((x, -z, h)), Vector((math.cos(a), math.sin(a), 0)), distance=BODY)
                if hit:
                    out.add(o.name)
        return out

    def front(s):
        return (s[0] + math.sin(s[2]) * STEP, s[1] + math.cos(s[2]) * STEP) if len(s) > 3 and s[3] == 'seat' else (s[0], s[1])

    ends = {'door': (door, [])}
    for k, s in named.items():
        if len(s) < 3:
            bad.append(f'{k}: needs [x, z, facing]'); continue
        if abs(s[0]) > 2.2 or not -4.3 < s[1] < -0.3:
            bad.append(f'{k}: outside the part of the room you can see')
        ends[k] = (front(s), [tuple(p) for p in (s[4] if len(s) > 4 else [])])
        if len(s) > 3 and s[3] == 'seat':
            hit, at, *_ = scene.ray_cast(dg, Vector((s[0], -s[1], 0.9)), Vector((0, 0, -1)), distance=0.9)
            if not hit or not 0.33 < at.z < 0.56:
                bad.append(f'{k}: the seat under it is {at.z:.2f} m high, expected about 0.42' if hit else f'{k}: nothing to sit on')
    names, seen = list(ends), {}
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            (p, via_p), (q, via_q) = ends[a], ends[b]
            out, back = [p, *via_p], [q, *via_q]
            near = not via_p and not via_q and math.dist(p, q) < NEAR
            mid = [] if aisle is None or near or abs(out[-1][0] - back[-1][0]) < 0.35 else [(out[-1][0], aisle), (back[-1][0], aisle)]
            path = out + mid + back[::-1]
            for u, v in zip(path, path[1:]):
                n = max(1, round(math.dist(u, v) / 0.06))
                for j in range(n + 1):
                    x, z = u[0] + (v[0] - u[0]) * j / n, u[1] + (v[1] - u[1]) * j / n
                    for o in touching(x, z):
                        seen.setdefault(o, (a, b, x, z))
    bad += [f'walking {a} to {b} passes through {o} near x {x:.2f}, z {z:.2f}' for o, (a, b, x, z) in seen.items()]
    return bad
