"""4B: one room, two people. Yellow walls, a sky painted on the ceiling, and a castle that used to be a box."""
import math, random
from mathutils import noise
from lib import *
from kit import *

CAMERA = dict(at=(0.25, -4.7, 1.62), look=(-0.02, 2.2, 1.2), lens=33)
PI = math.pi
WALLS = {'back': (PI / 2, 0, 0), 'right': (PI / 2, 0, -PI / 2), 'left': (PI / 2, 0, PI / 2), 'glass': (PI / 2, 0, PI), 'flat': (0, 0, 0)}
RED, BLUE, GREEN, SUN, BLACK, PINK, BROWN, SKY, ORANGE = (0.6, 0.035, 0.03), (0.03, 0.1, 0.42), (0.03, 0.27, 0.08), (0.85, 0.5, 0.02), (0.018, 0.016, 0.02), (0.75, 0.2, 0.3), (0.2, 0.075, 0.025), (0.12, 0.42, 0.68), (0.8, 0.22, 0.02)


# --- making things ---------------------------------------------------------------
def put(o, at, wall='flat', roll=0.0):
    o.matrix_world = Matrix.Translation(at) @ Euler(WALLS[wall]).to_matrix().to_4x4() @ Matrix.Rotation(roll, 4, 'Z')
    return o


def picture(name, w, h, marks, paper=(0.8, 0.75, 0.63), px=460, grain=0.3, rough=0.85, see=0.0, uv=False, front=False, base=None, seed=1):
    """A sheet somebody has drawn on. marks: ('line', colour, width, points), ('fill', colour, points) or ('dot', colour, radius, centre), in metres from the bottom left."""
    import numpy as np
    nx, ny = px, max(8, int(px * h / w))
    X, Y = np.meshgrid((np.arange(nx) + 0.5) / nx * w, (np.arange(ny) + 0.5) / ny * h)
    rng = np.random.default_rng(seed)
    c = base(X, Y, np, rng) if base else np.ones((ny, nx, 3)) * paper * (0.96 + 0.05 * rng.random((ny, nx, 1)))
    tooth, soft = rng.random((ny, nx)), 1.2 * w / nx
    for kind, col, *rest in marks:
        if kind == 'fill':
            P, inside = rest[0], np.zeros((ny, nx), bool)
            for (ax, ay), (bx, by) in zip(P, P[1:] + P[:1]):
                if ay != by:
                    inside ^= ((ay > Y) != (by > Y)) & (X < (bx - ax) * (Y - ay) / (by - ay) + ax)
            # Coloured in by hand: strokes that miss a little
            m = inside * (0.62 + 0.38 * (np.sin((X + 0.6 * Y) * 900) > -0.55))
        elif kind == 'dot':
            m = np.clip((rest[0] - np.hypot(X - rest[1][0], Y - rest[1][1])) / soft + 0.5, 0, 1)
        else:
            r, P, d = rest[0] / 2, rest[1], np.full((ny, nx), 9.0)
            for (ax, ay), (bx, by) in zip(P, P[1:]):
                L = (bx - ax) ** 2 + (by - ay) ** 2 + 1e-12
                k = np.clip(((X - ax) * (bx - ax) + (Y - ay) * (by - ay)) / L, 0, 1)
                d = np.minimum(d, np.hypot(X - ax - k * (bx - ax), Y - ay - k * (by - ay)))
            m = np.clip((r - d) / soft + 0.5, 0, 1)
        m = (m * (1 - grain * (tooth > 0.6)))[..., None]
        c = c * (1 - m) + np.array(col) * m
    img = bpy.data.images.new(name, nx, ny, float_buffer=True)
    img.colorspace_settings.name = 'Linear Rec.709'
    img.pixels.foreach_set(np.dstack([c, np.ones((ny, nx))]).astype('f4').ravel()); img.pack()
    m = bpy.data.materials.new(name); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    p, t, co = n['Principled BSDF'], n.new('ShaderNodeTexImage'), n.new('ShaderNodeTexCoord')
    t.image, t.extension = img, 'EXTEND'
    l.new(co.outputs['UV' if uv else 'Generated'], t.inputs['Vector']); l.new(t.outputs['Color'], p.inputs['Base Color'])
    if front:  # for boxes: lay the picture on x and z
        a, b = n.new('ShaderNodeSeparateXYZ'), n.new('ShaderNodeCombineXYZ')
        l.new(co.outputs['Generated'], a.inputs[0]); l.new(a.outputs[0], b.inputs[0]); l.new(a.outputs[2], b.inputs[1]); l.new(b.outputs[0], t.inputs['Vector'])
    p.inputs['Roughness'].default_value = rough
    if see:  # thin paper with a lit room behind it
        tr, mx = n.new('ShaderNodeBsdfTranslucent'), n.new('ShaderNodeMixShader')
        mx.inputs[0].default_value = see
        l.new(t.outputs['Color'], tr.inputs[0]); l.new(p.outputs[0], mx.inputs[1]); l.new(tr.outputs[0], mx.inputs[2]); l.new(mx.outputs[0], n['Material Output'].inputs['Surface'])
    return m


def sheet(name, w, h, mat, curl=0.012, seed=0, n=10):
    """Paper is never quite flat."""
    r = random.Random(seed); a, b, c = (r.uniform(0.2, 1) for _ in range(3))
    v = [((i / n - 0.5) * w, (j / n - 0.5) * h, curl * (a * (2 * i / n - 1) ** 2 * (j / n) + b * (1 - j / n) ** 3 + 0.25 * c * math.sin(i / n * 5 + j / n * 3)) + 0.002) for j in range(n + 1) for i in range(n + 1)]
    f = [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)]
    return mesh(name, v, f, mat, True)


def pin_up(at, w, h, marks, wall='back', roll=0.0, see=0.0, seed=0, paper=(0.8, 0.75, 0.63), curl=0.012, tape=True):
    put(sheet('drawing', w, h, picture('drawing', w, h, marks, paper, see=see, seed=seed), curl, seed), at, wall, roll)
    if tape:
        m = bpy.data.materials.get('tape') or material('tape', (0.72, 0.6, 0.36), 0.3, Alpha=0.75)
        M = Euler(WALLS[wall]).to_matrix().to_4x4() @ Matrix.Rotation(roll, 4, 'Z')
        for k, (sx, sy) in enumerate(((-1, 1), (1, 1))):
            o = box('tape', (0.045, 0.018, 0.0008), (0, 0, 0), m, 0)
            o.matrix_world = Matrix.Translation(at) @ M @ Matrix.Translation((sx * w * 0.46, sy * h * 0.485, 0.006)) @ Matrix.Rotation(sx * sy * -0.7 + 0.2 * k, 4, 'Z')


def sweep(name, pts, radii, mat, sides=28, flat=1.0, folds=0, amp=0.0, steps=8, seed=0, up=(0, 0, 1)):
    """A soft limb through pts: sleeves, socks, hats, ears."""
    P, R_ = [Vector(p) for p in pts], list(radii)
    line, rad = [], []
    for i in range(len(P) - 1):
        a, b, c, d = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
        for s in range(steps):
            t = s / steps
            line.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)); rad.append(R_[i] + (R_[i + 1] - R_[i]) * (t * t * (3 - 2 * t)))
    line.append(P[-1]); rad.append(R_[-1])
    v, f, N = [], [], len(line)
    t0 = (line[1] - line[0]).normalized(); x = t0.cross(Vector(up) if abs(t0.dot(Vector(up))) < 0.95 else Vector((0, 1, 0))).normalized()
    for k in range(N):
        t = (line[min(k + 1, N - 1)] - line[max(k - 1, 0)]).normalized()
        x = (x - t * x.dot(t)).normalized(); y = t.cross(x)
        for i in range(sides):
            a = 2 * PI * i / sides
            w = noise.noise(Vector((math.cos(a) * 1.5, math.sin(a) * 1.5, k * 0.22 + seed * 7.1)))
            r = rad[k] * (1 + amp * (math.sin(folds * a + seed + k * 0.12) * 0.6 + w))
            v.append(line[k] + x * r * math.cos(a) + y * r * flat * math.sin(a))
    for k in range(N - 1):
        f += [(k * sides + i, k * sides + (i + 1) % sides, (k + 1) * sides + (i + 1) % sides, (k + 1) * sides + i) for i in range(sides)]
    v += [line[0], line[-1]]
    f += [(len(v) - 2, (i + 1) % sides, i) for i in range(sides)] + [(len(v) - 1, (N - 1) * sides + i, (N - 1) * sides + (i + 1) % sides) for i in range(sides)]
    return mesh(name, v, f, mat, True)


def blob(name, at, r, mat, lump=0.0, freq=9.0, seed=0, rot=(0, 0, 0), n=28):
    v, f = [], []
    for j in range(n + 1):
        b = PI * j / n
        for i in range(2 * n):
            a = PI * i / n
            d = Vector((math.sin(b) * math.cos(a), math.sin(b) * math.sin(a), -math.cos(b)))
            k = 1 + lump * noise.noise(d * freq + Vector((seed * 3.7, 0, 0)))
            v.append((d.x * r[0] * k, d.y * r[1] * k, d.z * r[2] * k))
    m = 2 * n
    for j in range(n):
        f += [(j * m + i, j * m + (i + 1) % m, (j + 1) * m + (i + 1) % m, (j + 1) * m + i) for i in range(m)]
    o = mesh(name, v, f, mat, True); o.location, o.rotation_euler = at, rot
    return o


def pillow(name, at, w, d, h, mat, rot=(0, 0, 0), seed=0, n=34):
    v, f = [], []
    for side in (1, -1):
        for j in range(n + 1):
            for i in range(n + 1):
                a, b = 2 * i / n - 1, 2 * j / n - 1
                e = max(0, (1 - abs(a) ** 2.8) * (1 - abs(b) ** 2.8)) ** 0.5
                q = noise.noise(Vector((a * 2.2 + seed * 5, b * 2.2, side * 0.7))) * 0.24 + noise.noise(Vector((a * 6, b * 6 + seed, side))) * 0.07
                v.append((a * w / 2 * (1 - 0.07 * b * b * abs(a)), b * d / 2 * (1 - 0.07 * a * a * abs(b)), side * h / 2 * e * (1 + q) + h / 2))
    m = (n + 1) ** 2
    for k in (0, 1):
        for j in range(n):
            for i in range(n):
                q = [k * m + j * (n + 1) + i, k * m + j * (n + 1) + i + 1, k * m + (j + 1) * (n + 1) + i + 1, k * m + (j + 1) * (n + 1) + i]
                f.append(q if k == 0 else q[::-1])
    o = mesh(name, v, f, mat, True); o.location, o.rotation_euler = at, rot
    return o


def cutout(name, outline, holes, mat, thick=0.006):
    """A flat panel with holes in it, lying in local x and y."""
    c = bpy.data.curves.new(name, 'CURVE'); c.dimensions, c.fill_mode, c.extrude = '2D', 'BOTH', thick / 2
    for ring in [outline, *holes]:
        s = c.splines.new('POLY'); s.points.add(len(ring) - 1); s.use_cyclic_u = True
        for p, q in zip(s.points, ring):
            p.co = (q[0], q[1], 0, 1)
    tmp = link(bpy.data.objects.new(name, c))
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp)
    me.materials.clear(); me.materials.append(mat)
    xs, ys = [q[0] for q in outline], [q[1] for q in outline]
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    uv = me.uv_layers.new()
    for lo in me.loops:
        c = me.vertices[lo.vertex_index].co
        uv.data[lo.index].uv = ((c.x - min(xs)) / (max(xs) - min(xs)), (c.y - min(ys)) / (max(ys) - min(ys)))
    return link(bpy.data.objects.new(name, me))


def ring(x, y, r, n=28, star=0):
    k = star * 2 or n
    return [(x + r * (0.45 if star and i % 2 else 1) * math.sin(2 * PI * i / k), y + r * (0.45 if star and i % 2 else 1) * math.cos(2 * PI * i / k)) for i in range(k)]


def surface(o):
    """Something to press other things against: f(from, direction) gives the point hit and its normal."""
    from mathutils.bvhtree import BVHTree
    me = o.data; M = o.matrix_world.copy()
    tree = BVHTree.FromPolygons([M @ v.co for v in me.vertices], [tuple(q.vertices) for q in me.polygons])
    return lambda a, d: tree.ray_cast(Vector(a), Vector(d))[:2]


def worn(tint, under, chips=0.6, size=0.8):
    """Paint with an older coat showing where it has been knocked."""
    m = scanned('beige_wall_001', size, tint=tint, sat=0.6, val=1.2, bump=0.6, rough_add=-0.2)
    n, l = m.node_tree.nodes, m.node_tree.links
    c = n['Principled BSDF'].inputs['Base Color']; was = c.links[0].from_socket
    co, no, k, mx = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeMapRange'), n.new('ShaderNodeMix')
    no.inputs['Scale'].default_value, no.inputs['Detail'].default_value, no.inputs['Roughness'].default_value = 7, 9, 0.68
    k.inputs['From Min'].default_value, k.inputs['From Max'].default_value = chips, chips + 0.012
    mx.data_type = 'RGBA'; mx.inputs['B'].default_value = (*under, 1)
    l.new(co.outputs['Object'], no.inputs['Vector']); l.new(no.outputs[0], k.inputs['Value']); l.new(k.outputs[0], mx.inputs['Factor']); l.new(was, mx.inputs['A']); l.new(mx.outputs['Result'], c)
    return m


LETTERS = {'A': [[(0, 0), (0.5, 1), (1, 0)], [(0.2, 0.4), (0.8, 0.4)]], 'B': [[(0, 0), (0, 1), (0.7, 0.95), (0.8, 0.75), (0.6, 0.55), (0, 0.52), (0.8, 0.45), (0.95, 0.2), (0.7, 0.02), (0, 0)]],
           'C': [[(0.95, 0.85), (0.5, 1), (0.08, 0.7), (0.05, 0.3), (0.45, 0), (0.95, 0.15)]], 'E': [[(0.9, 1), (0, 1), (0, 0), (0.95, 0)], [(0, 0.5), (0.7, 0.5)]], 'F': [[(0.9, 1), (0, 1), (0, 0)], [(0, 0.52), (0.7, 0.52)]],
           'I': [[(0.5, 0), (0.5, 1)]], 'K': [[(0, 0), (0, 1)], [(0.85, 1), (0, 0.42), (0.95, 0)]], 'N': [[(0, 0), (0, 1), (0.9, 0), (0.9, 1)]], 'O': [[(0.5, 1), (0.05, 0.7), (0.05, 0.3), (0.5, 0), (0.95, 0.3), (0.95, 0.7), (0.5, 1)]],
           'P': [[(0, 0), (0, 1), (0.8, 0.95), (0.9, 0.7), (0.7, 0.48), (0, 0.45)]], 'R': [[(0, 0), (0, 1), (0.8, 0.95), (0.9, 0.7), (0.7, 0.5), (0, 0.48), (0.95, 0)]], 'S': [[(0.9, 0.85), (0.5, 1), (0.1, 0.8), (0.2, 0.55), (0.8, 0.45), (0.9, 0.2), (0.5, 0), (0.05, 0.15)]],
           'T': [[(0, 1), (1, 1)], [(0.5, 1), (0.5, 0)]], 'U': [[(0, 1), (0.05, 0.2), (0.5, 0), (0.92, 0.2), (0.95, 1)]], 'M': [[(0, 0), (0.05, 1), (0.5, 0.35), (0.95, 1), (1, 0)]], 'D': [[(0, 0), (0, 1), (0.6, 0.9), (0.95, 0.5), (0.6, 0.08), (0, 0)]]}


def words(text, x, y, size, col, width, seed=1):
    r, out = random.Random(seed), []
    for ch in text:
        if ch in LETTERS:
            s, dy, a = size * r.uniform(0.88, 1.12), size * r.uniform(-0.08, 0.08), r.uniform(-0.12, 0.12)
            for q in LETTERS[ch]:
                out.append(('line', col, width, [(x + s * (0.68 * px - a * py), y + dy + s * (py + a * px)) for px, py in q]))
        x += size * (0.5 if ch == 'I' else 0.92)
    return out


def loop(x, y, rx, ry=None, n=22, wob=0.06, seed=1, a0=0.0, a1=2 * PI):
    r = random.Random(seed); ry = ry or rx; p = r.random() * 6
    return [(x + rx * (1 + wob * math.sin(3 * a + p)) * math.cos(a), y + ry * (1 + wob * math.sin(2 * a + p)) * math.sin(a)) for a in [a0 + (a1 - a0) * i / n for i in range(n + 1)]]


def rays(x, y, r0, r1, n, col, w):
    return [('line', col, w, [(x + r0 * math.cos(a), y + r0 * math.sin(a)), (x + r1 * math.cos(a), y + r1 * math.sin(a))]) for a in [2 * PI * i / n for i in range(n)]]


def figure(x, y, s, coat, seed=1, hat=None, hair=None):
    """A person, as a nine-year-old draws one."""
    m = [('fill', coat, [(x - 0.2 * s, y + 0.25 * s), (x + 0.2 * s, y + 0.25 * s), (x + 0.09 * s, y + 0.66 * s), (x - 0.09 * s, y + 0.66 * s)]), ('fill', (0.55, 0.3, 0.16), loop(x, y + 0.8 * s, 0.14 * s, seed=seed)), ('line', BLACK, 0.003, loop(x, y + 0.8 * s, 0.14 * s, seed=seed))]
    for k in (-1, 1):
        m += [('line', BLACK, 0.004, [(x + k * 0.08 * s, y + 0.25 * s), (x + k * 0.09 * s, y), (x + k * 0.16 * s, y)]), ('line', coat, 0.006, [(x + k * 0.09 * s, y + 0.58 * s), (x + k * 0.33 * s, y + (0.5 + 0.12 * k) * s)]), ('dot', BLACK, 0.0035, (x + k * 0.05 * s, y + 0.83 * s))]
    m.append(('line', RED, 0.003, loop(x, y + 0.79 * s, 0.07 * s, a0=PI * 1.15, a1=PI * 1.85, n=8, wob=0)))
    if hat:
        m += [('fill', hat, [(x - 0.15 * s, y + 0.9 * s), (x + 0.15 * s, y + 0.9 * s), (x + 0.12 * s, y + 1.2 * s)]), ('dot', (0.9, 0.88, 0.82), 0.045 * s, (x + 0.12 * s, y + 1.2 * s)), ('line', (0.35, 0.35, 0.38), 0.004, loop(x, y + 0.72 * s, 0.1 * s, 0.13 * s, a0=PI, a1=2 * PI, n=10))]
    if hair:
        m += [('line', hair, 0.009, [(x + k * 0.13 * s, y + 0.86 * s), (x + k * 0.22 * s, y + 0.6 * s)]) for k in (-1, 1)] + [('line', hair, 0.008, loop(x, y + 0.83 * s, 0.14 * s, a0=0.2, a1=PI - 0.2, n=10))]
    return m


def drawings():
    """Everything in the folder, as marks on a 21 x 29.7 cm sheet (or that turned sideways)."""
    r = random.Random(5)
    two = figure(0.075, 0.05, 0.13, RED, 2, hat=RED) + figure(0.15, 0.05, 0.09, SUN, 3, hair=BROWN) + [('line', GREEN, 0.006, [(0.01, 0.046), (0.09, 0.05), (0.2, 0.045)]), ('fill', SUN, loop(0.17, 0.25, 0.02)), *rays(0.17, 0.25, 0.026, 0.04, 9, SUN, 0.004)]
    house = [('fill', (0.3, 0.09, 0.06), [(0.05, 0.03), (0.16, 0.03), (0.16, 0.25), (0.05, 0.25)]), ('line', BLACK, 0.004, [(0.05, 0.03), (0.05, 0.25), (0.16, 0.25), (0.16, 0.03), (0.05, 0.03)])]
    house += [('fill', SUN if r.random() < 0.6 else BLUE, [(x, y), (x + 0.018, y), (x + 0.018, y + 0.02), (x, y + 0.02)]) for y in [0.06 + 0.032 * i for i in range(6)] for x in (0.06, 0.096, 0.13)] + [('dot', SKY, 0.0035, (r.uniform(0.01, 0.2), r.uniform(0.02, 0.29))) for _ in range(40)]
    star = [('fill', SUN, ring(0.105, 0.17, 0.085, star=5)), ('line', ORANGE, 0.004, (lambda q: q + q[:1])(ring(0.105, 0.17, 0.087, star=5))), ('dot', BLACK, 0.005, (0.085, 0.18)), ('dot', BLACK, 0.005, (0.125, 0.18)), ('line', RED, 0.004, loop(0.105, 0.168, 0.022, a0=PI * 1.1, a1=PI * 1.9, n=8, wob=0))]
    rocket = [('fill', RED, [(0.075, 0.09), (0.135, 0.09), (0.135, 0.2), (0.105, 0.265), (0.075, 0.2)]), ('fill', SKY, loop(0.105, 0.185, 0.017)), ('fill', BLUE, [(0.075, 0.09), (0.045, 0.07), (0.075, 0.14)]), ('fill', BLUE, [(0.135, 0.09), (0.165, 0.07), (0.135, 0.14)]), ('fill', ORANGE, [(0.085, 0.085), (0.125, 0.085), (0.105, 0.02)])] + [('fill', SUN, ring(r.uniform(0.01, 0.2), r.uniform(0.03, 0.28), 0.009, star=5)) for _ in range(12)]
    tree = [('fill', GREEN, [(0.03 + 0.012 * k, 0.05 + 0.06 * k), (0.18 - 0.012 * k, 0.05 + 0.06 * k), (0.105, 0.15 + 0.06 * k)]) for k in range(3)] + [('fill', BROWN, [(0.095, 0.02), (0.115, 0.02), (0.115, 0.05), (0.095, 0.05)]), ('fill', SUN, ring(0.105, 0.28, 0.016, star=5))] + [('dot', (RED, BLUE, PINK, ORANGE)[i % 4], 0.006, (0.105 + r.uniform(-0.4, 0.4) * (0.27 - y) * 0.5, y)) for i, y in enumerate([0.07 + 0.012 * i for i in range(14)])]
    cat = [('fill', ORANGE, loop(0.1, 0.09, 0.055, 0.06, seed=4)), ('fill', ORANGE, loop(0.1, 0.185, 0.045, seed=5)), ('fill', ORANGE, [(0.06, 0.205), (0.065, 0.255), (0.095, 0.225)]), ('fill', ORANGE, [(0.14, 0.205), (0.135, 0.255), (0.105, 0.225)]), ('line', ORANGE, 0.011, [(0.15, 0.06), (0.185, 0.09), (0.18, 0.15), (0.195, 0.18)]), ('dot', BLACK, 0.006, (0.083, 0.195)), ('dot', BLACK, 0.006, (0.117, 0.195))]
    cat += [('line', BLACK, 0.002, [(0.1 + k * 0.012, 0.175), (0.1 + k * 0.065, 0.17 + 0.012 * j)]) for k in (-1, 1) for j in (0, 1, 2)]
    rainbow = [('line', c, 0.011, loop(0.148, 0.05, 0.125 - 0.012 * i, 0.13 - 0.012 * i, a0=0.05, a1=PI - 0.05, wob=0.015)) for i, c in enumerate((RED, ORANGE, SUN, GREEN, BLUE, PINK))] + figure(0.148, 0.02, 0.07, PINK, 9, hair=BLACK)
    bird = [('fill', (0.25, 0.28, 0.33), loop(0.14, 0.09, 0.07, 0.045, seed=8)), ('fill', (0.2, 0.32, 0.3), loop(0.205, 0.14, 0.026, seed=3)), ('fill', ORANGE, [(0.228, 0.145), (0.255, 0.137), (0.228, 0.132)]), ('dot', BLACK, 0.004, (0.21, 0.146)), ('line', PINK, 0.004, [(0.13, 0.05), (0.13, 0.015)]), ('line', PINK, 0.004, [(0.155, 0.05), (0.155, 0.015)]), ('line', BLACK, 0.004, [(0.1, 0.1), (0.13, 0.075), (0.165, 0.09)])]
    return dict(two=two, house=house, star=star, rocket=rocket, tree=tree, cat=cat, rainbow=rainbow, bird=bird)


def smaller(marks, k):
    fit = lambda q: q * k if isinstance(q, (int, float)) else [(a * k, b * k) for a, b in q] if isinstance(q, list) else (q[0] * k, q[1] * k)
    return [(m[0], m[1], *map(fit, m[2:])) for m in marks]


# --- the room --------------------------------------------------------------------
def build(cast=True):
    trim = shell(wall=(1.0, 0.66, 0.1), trim=(0.88, 0.82, 0.7), ceiling=(0.3, 0.52, 0.76), wainscot=False)
    sky = scanned('beige_wall_001', 2.2, tint=(0.3, 0.52, 0.76), sat=0.4, val=1.15, bump=0.8)
    box('frieze', (W, 0.008, 0.42), (0, D - 0.004, 2.34), sky, 0)
    for s in (-1, 1):
        box('frieze', (0.008, D, 0.42), (s * (W / 2 - 0.004), D / 2, 2.34), sky, 0)
        box('picture rail', (0.03, D, 0.045), (s * (W / 2 - 0.015), D / 2, 2.31), trim, 0.01)
    box('picture rail', (W, 0.03, 0.045), (0, D - 0.015, 2.31), trim, 0.01)
    door(trim, tint=(0.09, 0.26, 0.36))
    lino()
    d = drawings()
    red_cloth = scanned('velour_velvet', 0.5, tint=(1.0, 0.5, 0.5), sat=1.25, val=0.85, sheen=0.3)
    fur = scanned('curly_teddy_natural', 0.16, tint=(1.0, 0.97, 0.9), sat=0.3, val=1.35, bump=2.5)
    white = material('enamel', (0.78, 0.76, 0.7), 0.16, Coat_Weight=0.5)
    steel = material('steel', (0.5, 0.5, 0.5), 0.28, 1.0)
    dark = material('iron', (0.02, 0.02, 0.022), 0.45, 0.6)

    bed(red_cloth, fur)
    kitchen(d, trim, white, steel, dark)
    table(d, red_cloth, fur, white)
    castle(d, red_cloth)
    window_seat(d)
    by_the_door(red_cloth, fur)
    play_things(d, white)
    paper_chains()
    bedside()

    # On the walls
    A4 = (0.21, 0.297)
    for (y, z, k, roll, s) in ((2.95, 1.62, 'cat', 0.05, 1), (2.7, 1.98, 'rocket', -0.04, 2), (2.62, 1.52, 'tree', 0.03, 3), (3.3, 1.9, 'house', -0.06, 4)):
        pin_up((-W / 2 + 0.004, y, z), *A4, d[k], 'left', roll, seed=s, paper=((0.8, 0.75, 0.63), (0.42, 0.6, 0.68), (0.8, 0.5, 0.52))[s % 3])
    pin_up((-0.3, D - 0.004, 2.06), 0.297, 0.21, d['rainbow'], 'back', 0.03, seed=7)
    pin_up((1.42, D - 0.004, 2.08), *A4, d['star'], 'back', -0.05, seed=8, paper=(0.3, 0.42, 0.55))
    # A giraffe for measuring against
    gold, spot = (0.8, 0.45, 0.05), (0.32, 0.12, 0.03)
    g = [('fill', gold, [(0.13, 0), (0.27, 0), (0.24, 0.9), (0.15, 0.9)]), ('fill', gold, [(0.13, 0.88), (0.24, 0.88), (0.34, 0.95), (0.33, 1.01), (0.2, 1.06), (0.13, 1.02)]), ('dot', BLACK, 0.008, (0.21, 0.99)), ('line', gold, 0.014, [(0.16, 1.04), (0.15, 1.11)]), ('line', gold, 0.014, [(0.2, 1.05), (0.2, 1.12)]), ('dot', spot, 0.013, (0.15, 1.115)), ('dot', spot, 0.013, (0.2, 1.125))]
    g += [('fill', spot, loop(0.2 + 0.035 * (-1) ** i, 0.07 + 0.085 * i, 0.024, 0.03, seed=i)) for i in range(10)] + [('line', BLACK, 0.004, [(0.02, 0.05 * i), (0.07 if i % 2 else 0.1, 0.05 * i)]) for i in range(1, 23)] + [('line', RED, 0.006, [(0.03, z), (0.13, z + 0.004)]) for z in (0.31, 0.43, 0.52, 0.6)]
    pin_up((-W / 2 + 0.004, 2.2, 1.32), 0.38, 1.18, g, 'left', 0.015, seed=9, curl=0.008)
    # On the glass, for the people inside to look at
    for (x, z, k, roll, s, size) in ((-1.98, 1.86, 'star', 0.06, 1, A4), (-1.63, 1.72, 'two', -0.05, 2, A4), (1.62, 1.83, 'house', 0.04, 3, A4), (1.95, 1.66, 'tree', -0.07, 4, A4), (1.98, 1.24, 'bird', 0.03, 5, A4[::-1])):
        pin_up((x, 0.012, z), *size, d[k], 'glass', roll, see=0.55, seed=s, curl=0.006)

    # Curtains: two bedsheets on a wire, not a pair
    bedsheets()
    tube('wire', [(-2.6, 0.12, 2.775), (0, 0.12, 2.765), (2.6, 0.12, 2.775)], 0.004, steel)

    peg = scanned('plywood', 0.3, tint=(0.85, 0.62, 0.4))
    for x in (-2.58, -2.46, -2.34, -2.22, -2.1, 2.2, 2.3, 2.4, 2.5):
        for k in (-1, 1):
            box('peg', (0.011, 0.007, 0.075), (x, 0.12 + k * 0.006, 2.715), peg, 0.002, (k * 0.06, 0, 0.1 * k))

    # The lights
    px, py = -0.25, 2.3
    enamel, inner = material('pendant', (0.62, 0.06, 0.03), 0.18, Coat_Weight=0.8), material('pendant inside', (0.85, 0.8, 0.68), 0.5)
    lathe('pendant', [(0.27, 2.02), (0.262, 2.035), (0.2, 2.1), (0.1, 2.17), (0.045, 2.2), (0.04, 2.27), (0.012, 2.28), (0, 2.28)], (px, py, 0), enamel)
    lathe('pendant', [(0.266, 2.021), (0.258, 2.032), (0.197, 2.095), (0.098, 2.164), (0, 2.17)], (px, py, 0), inner)
    lathe('rim', [(0.27, 2.017), (0.274, 2.02), (0.27, 2.024), (0.265, 2.02), (0.27, 2.017)], (px, py, 0), white)
    tube('flex', [(px, py, 2.28), (px + 0.004, py, 2.6), (px, py, H)], 0.0035, dark)
    lathe('rose', [(0, H - 0.035), (0.03, H - 0.035), (0.055, H - 0.01), (0.055, H)], (px, py, 0), white)
    blob('bulb', (px, py, 2.075), (0.034, 0.034, 0.042), glow('bulb', kelvin(2900), 14)).lightgroup = group('ceiling')
    lamp('ceiling', (px, py, 2.03), 185, kelvin(3250), 0.045)
    place('folding_wooden_stool', (1.62, 1.8, 0), 0.35, 0.86)
    star_projector((1.62, 1.8, 0.38))
    outside()
    camera(**CAMERA)


def bedsheets():
    def striped(X, Y, np, rng):
        c = np.ones(X.shape + (3,)) * (0.86, 0.79, 0.64)
        u = X % 0.2
        c[u < 0.085] = (0.72, 0.1, 0.06)
        c[(u > 0.125) & (u < 0.135)] = (0.72, 0.1, 0.06); c[(u > 0.15) & (u < 0.16)] = (0.72, 0.1, 0.06)
        return c * (0.92 + 0.1 * rng.random(X.shape + (1,)))

    def sprigged(X, Y, np, rng):
        c = np.ones(X.shape + (3,)) * (0.84, 0.74, 0.5)
        row = np.floor(Y / 0.075)
        u, w = (X + (row % 2) * 0.05) % 0.1 - 0.05, Y % 0.075 - 0.0375
        for dx, dy, r, col in ((0, 0.009, 0.0085, (0.75, 0.2, 0.1)), (-0.01, -0.007, 0.0085, (0.75, 0.2, 0.1)), (0.01, -0.007, 0.0085, (0.1, 0.3, 0.32))):
            c[np.hypot(u - dx, w - dy) < r] = col
        c[(Y < 0.13) | ((Y > 0.15) & (Y < 0.163))] = (0.05, 0.2, 0.26)
        return c * (0.92 + 0.1 * rng.random(X.shape + (1,)))
    for side, width, bottom, folds, tie, seed, base, pegs in ((-1, 0.52, 0.02, 7, 1.02, 3, striped, 4), (1, 0.4, 0.5, 4, None, 8, sprigged, 4)):
        m = picture('bedsheet', 1.25, 2.7, [], px=900, uv=True, base=base, rough=0.95, see=0.4)
        n = m.node_tree.nodes; n['Principled BSDF'].inputs['Sheen Weight'].default_value = 0.3
        o = curtain('curtain', side * 2.6, width, 0.12, 2.76, bottom, m, folds, tie, seed)
        nx, me = folds * 16, o.data
        uv = me.uv_layers.new()
        for lo in me.loops:
            uv.data[lo.index].uv = ((lo.vertex_index % (nx + 1)) / nx, 1 - (lo.vertex_index // (nx + 1)) / 90)
        for v in me.vertices:  # hangs in swags from its pegs, and never quite straight
            u, k = (v.index % (nx + 1)) / nx, (v.index // (nx + 1)) / 90
            v.co.z -= 0.05 * abs(math.sin(PI * u * pegs)) * math.exp(-k * 7) + 0.05 * k * k * math.sin(u * 4 + seed)
            v.co.y += 0.012 * noise.noise(Vector((u * 9, k * 7, seed)))
        if tie:  # held back with a dressing-gown cord
            cord = material('cord', (0.62, 0.66, 0.74), 0.85, Sheen_Weight=0.4)
            w = width * 0.34
            for dz in (0, 0.02):
                tube('cord', [(-2.6, 0.2, tie + 0.1 + dz), (-2.6 + w * 0.5, 0.045, tie + 0.03 + dz), (-2.6 + w + 0.03, 0.05, tie - 0.01 + dz), (-2.6 + w + 0.055, 0.12, tie + dz), (-2.6 + w * 0.6, 0.2, tie + 0.04 + dz), (-2.6, 0.22, tie + 0.1 + dz)], 0.009, cord)
            for a, L in ((0.012, 0.3), (-0.02, 0.23)):
                tube('cord', [(-2.6 + w, 0.045, tie), (-2.6 + w + a, 0.03, tie - 0.05), (-2.6 + w + a * 1.8, 0.035, tie - L)], 0.007, cord)
                blob('tassel', (-2.6 + w + a * 1.8, 0.035, tie - L - 0.025), (0.016, 0.016, 0.035), cord, 0.2)


def lino():
    m = scanned('beige_wall_001', 0.8, sat=0.25, val=1.15, bump=0.35, rough_add=-0.32)
    n, l = m.node_tree.nodes, m.node_tree.links
    p = n['Principled BSDF']; was = p.inputs['Base Color'].links[0].from_socket
    co, ch, no, mx, wear = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeTexChecker'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeMix'), n.new('ShaderNodeMix')
    ch.inputs['Scale'].default_value = 1 / 0.33
    ch.inputs['Color1'].default_value, ch.inputs['Color2'].default_value = (0.86, 0.74, 0.54, 1), (0.1, 0.27, 0.26, 1)
    no.inputs['Scale'].default_value, no.inputs['Detail'].default_value = 1.7, 8
    for q in (mx, wear):
        q.data_type, q.blend_type = 'RGBA', 'MULTIPLY'; q.inputs['Factor'].default_value = 1
    ramp = n.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (0.62, 0.55, 0.46, 1), (1.1, 1.08, 1.05, 1)
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.32, 0.62
    l.new(co.outputs['Object'], ch.inputs['Vector']); l.new(co.outputs['Object'], no.inputs['Vector']); l.new(no.outputs[0], ramp.inputs[0])
    l.new(was, mx.inputs['A']); l.new(ch.outputs['Color'], mx.inputs['B']); l.new(mx.outputs['Result'], wear.inputs['A']); l.new(ramp.outputs[0], wear.inputs['B']); l.new(wear.outputs['Result'], p.inputs['Base Color'])
    f = bpy.data.objects['floor']; f.data.materials.clear(); f.data.materials.append(m)
    # A braided rag rug
    cols = [scanned('cotton_jersey', 0.2, tint=c, bump=2) for c in ((0.62, 0.1, 0.06), (0.12, 0.3, 0.42), (0.85, 0.72, 0.5), (0.8, 0.42, 0.08), (0.2, 0.36, 0.2), (0.1, 0.1, 0.16))]
    r = random.Random(8)
    for k in range(19):
        a, b, N, S, v, fc = 0.33 + 0.027 * k, 0.02 + 0.027 * k, 260, 7, [], []
        turns = int(2 * PI * (a + b) / 2 / 0.05)
        for i in range(N):
            t = 2 * PI * i / N
            for s in range(S):
                q = 2 * PI * s / S
                rr = 0.0142 * (1 + 0.22 * math.sin(turns * t + 2 * q))
                v.append(((a + rr * math.cos(q)) * math.cos(t), (b + rr * math.cos(q)) * math.sin(t), 0.009 + 0.55 * rr * math.sin(q)))
        for i in range(N):
            j = (i + 1) % N
            fc += [(i * S + s, j * S + s, j * S + (s + 1) % S, i * S + (s + 1) % S) for s in range(S)]
        o = mesh('rag rug', v, fc, cols[(k * 5 + k // 4) % 6 if k < 17 else 5], True)
        o.location, o.rotation_euler = (0.42, 1.38, 0), (0, 0, 0.07)


def bed(red_cloth, fur):
    """The sofa, folded out and made up."""
    cord = scanned('ribbed_corduroy', 0.45, tint=(0.95, 0.33, 0.18), sat=0.75, val=1.5, bump=2)
    linen = scanned('rough_linen', 0.35, tint=(0.95, 0.93, 0.88), sat=0.3, val=1.3, bump=1.2)
    wood = scanned('plywood', 0.7, tint=(0.5, 0.3, 0.16))
    x0, x1, y0, y1 = -2.42, -0.42, 0.63, 1.9
    for x in (-2.3, -0.56):
        for y in (0.74, 1.78):
            lathe('leg', [(0.014, 0), (0.024, 0.14), (0, 0.14)], (x, y, 0), wood, 20)
    box('sofa base', (x1 - x0 - 0.04, y1 - y0 - 0.06, 0.13), ((x0 + x1) / 2, (y0 + y1) / 2, 0.13), cord, 0.02)
    for a, b in ((y0, 1.255), (1.275, y1)):
        box('sofa cushion', (x1 - x0, b - a, 0.17), ((x0 + x1) / 2, (a + b) / 2, 0.25), cord, 0.035)
    box('sofa arm', (0.15, y1 - y0 + 0.02, 0.5), (-2.5, (y0 + y1) / 2, 0.13), cord, 0.05)
    # Bottom sheet, tucked in badly
    n, m, v, f = 60, 44, [], []
    for j in range(m + 1):
        for i in range(n + 1):
            a, b = i / n, j / m
            x, y = x0 + 0.02 + (x1 - x0 - 0.05) * a, y0 + 0.01 + (y1 - y0 - 0.02) * b
            edge = min(a * 12, (1 - a) * 12, b * 8, (1 - b) * 8, 1)
            v.append((x, y, 0.422 + 0.012 * edge + 0.007 * noise.noise(Vector((x * 7, y * 3.2, 0))) + 0.004 * noise.noise(Vector((x * 17, y * 9, 4)))))
    f = [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(m) for i in range(n)]
    mesh('sheet', v, f, linen, True)
    # and pulled out altogether at the front
    n, m, v = 44, 26, []
    for j in range(m + 1):
        for i in range(n + 1):
            a, b = i / n, j / m
            x, q = -2.4 + 0.66 * a, b * 0.33
            drop, out = max(0, q - 0.055), min(q / 0.055, 1)
            lift = (1 - a) ** 0.5 if a > 0.8 else 1
            wave = math.sin(a * 21 + 0.8 * math.sin(a * 5)) + 0.6 * noise.noise(Vector((a * 6, b * 2, 5)))
            v.append((x + 0.012 * wave * b, y0 + 0.055 - 0.062 * out ** 1.6 - (0.014 + 0.012 * wave) * min(1, drop / 0.1) * lift, 0.441 - 0.006 * out ** 3 - drop * (0.86 + 0.13 * math.sin(a * 4.4 + 0.6))))
    mesh('sheet', v, [(j * (n + 1) + i, (j + 1) * (n + 1) + i, (j + 1) * (n + 1) + i + 1, j * (n + 1) + i + 1) for j in range(m) for i in range(n)], linen, True).modifiers.new('t', 'SOLIDIFY').thickness = 0.003
    case = scanned('gingham_check', 0.32, tint=(0.95, 1.0, 1.0), sat=1.0, val=1.1)
    a = pillow('pillow', (-2.13, 0.98, 0.43), 0.42, 0.6, 0.15, linen, (0, -0.14, 0.05), 1)
    b = pillow('pillow', (-2.14, 1.56, 0.43), 0.4, 0.56, 0.16, case, (0, -0.2, -0.12), 2)

    # The quilt falls on to the bed and stays as it lands
    QW, QH = 1.72, 1.75
    pal = [(0.62, 0.06, 0.04), (0.04, 0.13, 0.33), (0.78, 0.68, 0.5), (0.1, 0.38, 0.4), (0.75, 0.3, 0.22), (0.3, 0.52, 0.64), (0.82, 0.5, 0.1), (0.72, 0.62, 0.48)]

    def patch(X, Y, np, rng):
        s = 0.172
        i, j = np.floor(X / s).astype(int), np.floor(Y / s).astype(int)
        k = np.random.default_rng(12).integers(0, 8, (30, 30))[j, i]
        c = np.array(pal)[k]
        u, w = X % s, Y % s
        p = np.random.default_rng(13).integers(0, 5, (30, 30))[j, i]
        cream = np.array((0.8, 0.72, 0.56))
        dots = (np.hypot((u + (np.floor(w / 0.03) % 2) * 0.015) % 0.03 - 0.015, w % 0.03 - 0.015) < 0.0055) & (p == 1)
        stripe = ((u % 0.022) < 0.007) & (p == 2)
        check = (((u % 0.036) < 0.018) ^ ((w % 0.036) < 0.018)) & (p == 3)
        c = np.where((dots | stripe)[..., None], cream, c); c = np.where(check[..., None], c * 0.55 + cream * 0.3, c)
        seam = np.minimum(np.minimum(u, s - u), np.minimum(w, s - w))
        c = c * (0.55 + 0.45 * np.clip(seam / 0.006, 0, 1))[..., None]
        edge = np.minimum(np.minimum(X, QW - X), np.minimum(Y, QH - Y))
        return np.where((edge < 0.03)[..., None], np.array(pal[0]), c) * (0.9 + 0.12 * rng.random(X.shape + (1,)))
    m = picture('quilt', QW, QH, [], px=1400, uv=True, base=patch, rough=0.95)
    p = m.node_tree.nodes['Principled BSDF']; p.inputs['Sheen Weight'].default_value = 0.25
    nx, ny, v = 76, 78, []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x, y = (i / nx - 0.5) * QW, (j / ny - 0.5) * QH
            v.append((x, y, 0.05 * noise.noise(Vector((x * 2.6, y * 2.6, 1))) + 0.035 * noise.noise(Vector((x * 6, y * 5, 3)))))
    q = mesh('quilt', v, [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(ny) for i in range(nx)], m, True)
    uv = q.data.uv_layers.new()
    for lo in q.data.loops:
        uv.data[lo.index].uv = ((lo.vertex_index % (nx + 1)) / nx, (lo.vertex_index // (nx + 1)) / ny)
    q.location, q.rotation_euler = (-1.0, 1.2, 0.56), (0.03, 0, 0.09)
    hard = [box('fall', (x1 - x0, y1 - y0, 0.42), ((x0 + x1) / 2, (y0 + y1) / 2, 0.012), None, 0.03), box('fall', (6, 6, 0.1), (0, 2, -0.1), None, 0), box('fall', (0.24, 0.5, 0.07), (-1.3, 1.5, 0.42), None, 0.03)]
    for o in hard:
        o.modifiers.new('solid', 'COLLISION'); o.collision.thickness_outer, o.collision.cloth_friction = 0.008, 20
    c = q.modifiers.new('cloth', 'CLOTH'); k = c.settings
    k.quality, k.mass, k.tension_stiffness, k.compression_stiffness, k.shear_stiffness, k.bending_stiffness, k.air_damping = 5, 0.35, 14, 14, 6, 1.4, 1.5
    c.collision_settings.collision_quality, c.collision_settings.distance_min = 2, 0.006
    c.point_cache.frame_start, c.point_cache.frame_end = 1, 38
    s = bpy.context.scene; s.frame_start, s.frame_end = 1, 38
    import time; t0 = time.time()
    for fr in range(1, 39):
        s.frame_set(fr)
    print('quilt settled', f'{time.time() - t0:.1f}s')
    me = bpy.data.meshes.new_from_object(q.evaluated_get(bpy.context.evaluated_depsgraph_get())); M = q.matrix_world.copy()
    for o in [q, *hard]:
        bpy.data.objects.remove(o)
    s.frame_set(1)
    o = link(bpy.data.objects.new('quilt', me)); o.matrix_world = M
    t = o.modifiers.new('pad', 'SOLIDIFY'); t.thickness, t.offset = 0.014, 0.6
    o.modifiers.new('round', 'SUBSURF').render_levels = 1

    # A rabbit who has been through the wash
    grey = scanned('curly_teddy_natural', 0.2, tint=(0.55, 0.5, 0.56), sat=0.6, val=1.1, bump=2.5)
    pink = scanned('cotton_jersey', 0.2, tint=(0.75, 0.32, 0.32))
    x, y, z = -1.86, 1.62, 0.5
    blob('rabbit', (x, y, z + 0.09), (0.075, 0.07, 0.1), grey, 0.06); blob('rabbit', (x - 0.005, y - 0.03, z + 0.225), (0.065, 0.06, 0.06), grey, 0.05, seed=2)
    blob('rabbit', (x - 0.005, y - 0.085, z + 0.212), (0.03, 0.02, 0.022), fur, 0.05); blob('nose', (x - 0.005, y - 0.106, z + 0.22), (0.008, 0.005, 0.006), pink)
    for k in (-1, 1):
        sweep('rabbit ear', [(x + k * 0.028, y - 0.02, z + 0.27), (x + k * 0.05, y - 0.02, z + 0.36), (x + k * (0.09 if k > 0 else 0.06), y - 0.05, z + (0.35 if k > 0 else 0.45))], [0.018, 0.028, 0.012], grey, 16, 0.4)
        sweep('rabbit leg', [(x + k * 0.04, y - 0.04, z + 0.03), (x + k * 0.075, y - 0.14, z + 0.012), (x + k * 0.085, y - 0.19, z + 0.03)], [0.032, 0.028, 0.03], grey, 16)
        sweep('rabbit arm', [(x + k * 0.06, y - 0.02, z + 0.14), (x + k * 0.1, y - 0.07, z + 0.09), (x + k * 0.09, y - 0.11, z + 0.06)], [0.022, 0.021, 0.022], grey, 16)
        blob('eye', (x - 0.005 + k * 0.03, y - 0.083, z + 0.242), (0.006, 0.005, 0.007), material('eye', (0.01, 0.01, 0.01), 0.1))
    # Her place in the big book, pressed into the quilt
    bx, by = -0.74, 1.5
    hit = surface(o)
    under = [hit((bx + dx, by + dy, 1), (0, 0, -1))[0] for dx in (-0.09, 0, 0.09) for dy in (-0.09, 0, 0.09)]
    mid = sum(under, Vector()) / 9
    nrm = Vector((-sum((under[6 + i].z - under[i].z) for i in range(3)) / 3 / 0.18, -sum((under[3 * i + 2].z - under[3 * i].z) for i in range(3)) / 3 / 0.18, 1)).normalized()
    parts = place('book_encyclopedia_set_01', (0, 0, 0), 0.0, pick=4, tilt=(0, PI / 2))
    pts = [p.matrix_world @ v.co for p in parts for v in p.data.vertices]
    lo, hi = [min(p[k] for p in pts) for k in range(3)], [max(p[k] for p in pts) for k in range(3)]
    M = Matrix.Translation(mid + nrm * 0.011) @ Vector((0, 0, 1)).rotation_difference(nrm).to_matrix().to_4x4() @ Matrix.Rotation(0.5, 4, 'Z') @ Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))
    for p in parts:
        p.matrix_world = M @ p.matrix_world


def kitchen(d, trim, white, steel, dark):
    # The fridge is new; the box it came in has been put to use
    fx, fy = -2.27, 4.07
    shell_ = material('fridge', (0.8, 0.82, 0.8), 0.2, Coat_Weight=0.6)
    box('fridge', (0.6, 0.56, 1.7), (fx, fy, 0.02), shell_, 0.02)
    for z, h in ((0.05, 0.6), (0.67, 1.04)):
        box('fridge door', (0.6, 0.045, h), (fx, fy - 0.305, z), shell_, 0.018)
        tube('handle', [(fx + 0.24, fy - 0.33, z + h - (0.05 if z < 0.5 else 0.75)), (fx + 0.24, fy - 0.365, z + h - (0.09 if z < 0.5 else 0.7)), (fx + 0.24, fy - 0.365, z + h - (0.25 if z < 0.5 else 0.45)), (fx + 0.24, fy - 0.33, z + h - (0.29 if z < 0.5 else 0.4))], 0.009, steel)
    bars = [('fill', c, [(0.01, 0.13 - 0.017 * i), (0.035 + 0.008 * i, 0.13 - 0.017 * i), (0.035 + 0.008 * i, 0.142 - 0.017 * i), (0.01, 0.142 - 0.017 * i)]) for i, c in enumerate((GREEN, (0.2, 0.45, 0.05), SUN, ORANGE, RED))]
    pin_up((fx - 0.2, fy - 0.33, 1.56), 0.1, 0.16, bars + [('line', BLUE, 0.008, [(0.01, 0.152), (0.09, 0.152)])], tape=False, curl=0.001)
    pin_up((fx - 0.02, fy - 0.33, 1.32), 0.21, 0.297, d['two'], roll=-0.05, tape=False, seed=3, curl=0.01)
    pin_up((fx - 0.14, fy - 0.334, 0.98), 0.12, 0.17, [('line', BLACK, 0.002, [(0.015, 0.14 - i * 0.018), (0.05 + 0.04 * R.random(), 0.14 - i * 0.018)]) for i in range(7)], roll=0.08, tape=False, seed=4, curl=0.01)
    for x, z, c in ((fx - 0.02, 1.455, RED), (fx - 0.15, 1.055, SUN), (fx + 0.13, 1.6, BLUE), (fx + 0.09, 1.02, GREEN)):
        lathe('magnet', [(0, 0), (0.014, 0), (0.014, 0.006), (0, 0.008)], (x, fy - 0.334, z), material('magnet', c, 0.3), 20).rotation_euler = (PI / 2, 0, 0)

    def newsprint(X, Y, np, rng):
        c = np.ones(X.shape + (3,)) * (0.62, 0.57, 0.46)
        ink = (np.sin(Y * 900) > 0.0) & (np.sin(X * 2100 + 9 * np.sin(np.floor(Y * 143) * 7)) > -0.5) & ((X % 0.08) > 0.008) & ((Y % 0.1) < 0.074)
        c[ink] *= 0.4; c[((Y % 0.1) > 0.08) & (np.sin(X * 330) > -0.3)] *= 0.2
        c[(X > 0.17) & (X < 0.23) & (Y > 0.03) & (Y < 0.07)] = (0.16, 0.15, 0.14)
        return c
    news = picture('newsprint', 0.32, 0.2, [], base=newsprint, px=700, front=True)
    string = material('string', (0.72, 0.58, 0.36), 0.9)
    for x, y, z, w, dd, h, a in ((fx - 0.1, fy + 0.02, 1.72, 0.32, 0.26, 0.15, 0.15), (fx + 0.13, fy - 0.06, 1.72, 0.17, 0.2, 0.22, -0.3), (fx - 0.12, fy, 1.87, 0.22, 0.17, 0.08, -0.12)):
        box('parcel', (w, dd, h), (x, y, z), news, 0.006, (0, 0, a))
        box('string', (0.006, dd + 0.004, h + 0.004), (x, y, z), string, 0.001, (0, 0, a)); box('string', (w + 0.004, 0.006, h + 0.004), (x, y, z), string, 0.001, (0, 0, a))

    # Worktop with two rings
    x0, x1, yf, top = -1.95, -0.62, 3.96, 0.9
    green = scanned('beige_wall_001', 0.8, tint=(0.4, 0.62, 0.55), sat=0.4, val=1.1, bump=0.4, rough_add=-0.3)
    wood = scanned('plywood', 0.9, tint=(0.75, 0.5, 0.3), rough_add=-0.1)
    box('cupboard', (x1 - x0, D - yf - 0.03, 0.78), ((x0 + x1) / 2, (yf + 0.03 + D) / 2, 0.08), green, 0.004)
    box('kick', (x1 - x0 - 0.04, 0.3, 0.09), ((x0 + x1) / 2, 4.2, 0), dark, 0)
    w = (x1 - x0) / 3
    for i in range(3):
        cx = x0 + w * (i + 0.5)
        if i == 1:
            for k in range(3):
                box('drawer', (w - 0.012, 0.02, 0.245), (cx, yf + 0.02, 0.095 + k * 0.255), green, 0.006)
                tube('pull', [(cx - 0.05, yf + 0.008, 0.25 + k * 0.255), (cx, yf - 0.012, 0.25 + k * 0.255), (cx + 0.05, yf + 0.008, 0.25 + k * 0.255)], 0.005, steel)
        else:
            o = box('cupboard door', (w - 0.012, 0.02, 0.755), (cx, yf + 0.02, 0.095), green, 0.006, (0, 0.012 * (i - 1), 0))
            tube('pull', [(cx - (i - 1) * 0.16, yf + 0.008, 0.62), (cx - (i - 1) * 0.16, yf - 0.012, 0.67), (cx - (i - 1) * 0.16, yf + 0.008, 0.72)], 0.005, steel)
    box('worktop', (x1 - x0 + 0.03, D - yf, 0.035), ((x0 + x1) / 2, (yf + D) / 2, 0.865), wood, 0.006)
    r = random.Random(3)
    glaze = [material('tile', (0.75 * k, 0.72 * k, 0.62 * k), 0.12, Coat_Weight=0.4) for k in (1, 0.94, 0.88)] + [material('tile', (0.1, 0.33, 0.4), 0.12, Coat_Weight=0.4)]
    for j in range(3):
        for i in range(13):
            box('tile', (0.0985, 0.012, 0.0985), (x0 + 0.055 + i * 0.102, D - 0.006 - r.random() * 0.002, 0.905 + j * 0.102), glaze[3 if r.random() < 0.17 else r.randrange(3)], 0.004)
    hx = -1.2
    box('two rings', (0.52, 0.32, 0.07), (hx, 4.17, 0.905), white, 0.014)
    for k in (-1, 1):
        lathe('ring', [(0, 0.004), (0.085, 0.004), (0.092, 0), (0.095, 0.006), (0.088, 0.012), (0, 0.012)], (hx + k * 0.125, 4.2, 0.973), dark, 40)
        lathe('dial', [(0, 0), (0.018, 0), (0.016, 0.016), (0, 0.018)], (hx + k * 0.13, 4.012, 0.94), dark, 24).rotation_euler = (PI / 2, 0, 0)
    place('pot_enamel_01', (hx + 0.125, 4.2, 0.985), 0.3, 1.0, pick=0); place('pot_enamel_01', (hx + 0.16, 4.18, 1.1), 0.3, 1.0, pick=1, tilt=(0.0, 0.2))
    sweep('spoon', [(hx + 0.08, 4.18, 1.05), (hx + 0.02, 4.12, 1.2), (hx - 0.01, 4.09, 1.27)], [0.012, 0.006, 0.007], wood, 12)
    lathe('pan', [(0, 0), (0.1, 0), (0.125, 0.035), (0.128, 0.035), (0.102, -0.003), (0, -0.003)], (hx - 0.125, 4.2, 0.99), dark, 40)
    tube('pan handle', [(hx - 0.2, 4.1, 1.02), (hx - 0.27, 4.0, 1.035), (hx - 0.32, 3.93, 1.04)], 0.009, dark)
    place('wooden_cutting_board', (-1.62, 4.33, 0.9), 0, 0.75, tilt=(1.3, 0)); place('long_life_food', (-1.58, 4.13, 0.9), 0.5, pick=0); place('long_life_food', (-1.5, 4.24, 0.9), 0.9, pick=3); place('bananas', (-1.78, 4.17, 0.9), 0.9, pick=2)
    # Plates drying
    china = [material('china', c, 0.15, Coat_Weight=0.5) for c in ((0.75, 0.72, 0.64), (0.15, 0.38, 0.45), (0.7, 0.2, 0.1))]
    for i in range(5):
        o = lathe('plate', [(0, 0), (0.05, 0), (0.095 - 0.006 * (i % 2), 0.013), (0.096 - 0.006 * (i % 2), 0.016), (0.05, 0.005), (0, 0.005)], (-0.84 + i * 0.032, 4.2, 1.0), china[(0, 0, 1, 0, 2)[i]], 40)
        o.rotation_euler = (0, 1.42, 0.12)
    for y in (4.13, 4.27):
        tube('rack', [(-0.88, y, 0.94), (-0.76, y, 0.93), (-0.64, y, 0.94)], 0.003, steel)
    # Shelf
    box('shelf', (1.3, 0.2, 0.026), (-1.27, 4.3, 1.46), wood, 0.004)
    for x in (-1.75, -0.8):
        box('bracket', (0.02, 0.17, 0.02), (x, 4.31, 1.44), dark, 0.003); box('bracket', (0.02, 0.014, 0.16), (x, 4.392, 1.3), dark, 0.003)

    def mug(at, mat, turn=0.0):
        lathe('mug', [(0, 0.004), (0.034, 0), (0.038, 0.006), (0.039, 0.088), (0.036, 0.09), (0.034, 0.012), (0, 0.01)], at, mat, 32)
        c, s = math.cos(turn), math.sin(turn)
        tube('mug handle', [(at[0] + c * q, at[1] + s * q, at[2] + z) for q, z in ((0.036, 0.07), (0.058, 0.066), (0.06, 0.035), (0.036, 0.024))], 0.005, mat)
    for x, c, t in ((-0.78, 0, 5.2), (-0.89, 2, 4.0), (-1.0, 1, 5.6)):
        mug((x, 4.3, 1.486), china[c], t)
    for i in range(6):
        lathe('bowl', [(0, 0), (0.035, 0), (0.07, 0.035), (0.072, 0.036), (0.036, 0.004), (0, 0.004)], (-1.17, 4.3, 1.486 + i * 0.012), china[(0, 1, 0, 0, 2, 0)[i]], 36)
    glass = material('jar', (0.9, 0.95, 0.92), 0.05, Transmission_Weight=1.0)
    for x, c, h in ((-1.34, (0.7, 0.45, 0.15), 0.1), (-1.45, (0.35, 0.12, 0.05), 0.07), (-1.56, (0.75, 0.68, 0.55), 0.12)):
        lathe('jar filling', [(0, 0), (0.037, 0), (0.037, h), (0, h + 0.004)], (x, 4.31, 1.49), scanned('curly_teddy_natural', 0.05, tint=c, sat=0.4, bump=3), 28)
        lathe('jar', [(0, 0), (0.042, 0), (0.042, 0.14), (0.034, 0.152), (0.034, 0.16)], (x, 4.31, 1.486), glass, 32); lathe('jar lid', [(0, 0.175), (0.037, 0.175), (0.038, 0.158), (0, 0.158)], (x, 4.31, 1.486), steel, 28)
    for i, (x, c, e) in enumerate(((-1.68, RED, SUN), (-1.79, BLUE, (0.85, 0.8, 0.7)))):
        m = picture('cereal', 0.1, 0.25, [('fill', e, loop(0.05, 0.12, 0.036)), ('fill', c, ring(0.05, 0.12, 0.024, star=5)), ('fill', e, [(0.01, 0.19), (0.09, 0.2), (0.09, 0.225), (0.01, 0.215)])], c, px=260, rough=0.4)
        box('cereal', (0.065, 0.25, 0.1), (0, 0, 0), m, 0.002).matrix_world = Matrix.Translation((x, 4.31, 1.486 + 0.125)) @ Euler((PI / 2, 0, 0.1 * i - 0.05)).to_matrix().to_4x4() @ Matrix.Translation((0, 0, -0.05)) @ Matrix.Scale(1.5, 4, (1, 0, 0))
    # Two odd socks, hung up in hope
    for i, (x, t, s) in enumerate(((-0.71, (0.62, 0.05, 0.04), 1.0), (-0.98, (0.2, 0.33, 0.2), 1.25))):
        knit = scanned('knitted_fleece', 0.13, tint=t, val=1.5, bump=2)
        sweep('stocking', [(x, 4.18, 1.45), (x, 4.178, 1.36), (x, 4.175, 1.45 - 0.2 * s), (x - 0.03, 4.17, 1.45 - 0.25 * s), (x - 0.1, 4.17, 1.45 - 0.265 * s)], [0.042, 0.042, 0.038, 0.043, 0.027], knit, 22, 0.5, 4, 0.08, seed=i)
        sweep('stocking top', [(x, 4.18, 1.47), (x, 4.18, 1.43)], [0.047, 0.047], scanned('knitted_fleece', 0.13, tint=(0.85, 0.8, 0.7), val=1.8, bump=2), 22, 0.5)


def table(d, red_cloth, fur, white):
    top = 0.8 * 0.92
    tx, ty = -1.48, 3.0
    place('wooden_table_02', (tx, ty, 0), 0.03, 0.92)
    for at, a in (((-0.72, 3.0, 0), 0.3), ((-2.23, 3.02, 0), PI / 2 - 0.2)):
        place('painted_wooden_chair_01', at, a)
    # The hat
    x, y = tx + 0.3, ty - 0.12
    sweep('hat', [(x, y, top + 0.02), (x, y, top + 0.06), (x - 0.01, y, top + 0.15), (x - 0.07, y - 0.02, top + 0.21), (x - 0.15, y - 0.05, top + 0.16), (x - 0.2, y - 0.08, top + 0.07)], [0.105, 0.108, 0.086, 0.056, 0.036, 0.016], red_cloth, 40, 0.95, 5, 0.1, seed=2)
    band = lathe('hat band', [(0.112 + 0.024 * math.cos(q), 0.032 + 0.03 * math.sin(q)) for q in [2 * PI * i / 16 for i in range(17)]], (x, y, top), fur, 72)
    for p in band.data.vertices:
        p.co += p.co.normalized() * 0.013 * noise.noise(p.co * 45)
    blob('hat bobble', (x - 0.215, y - 0.09, top + 0.04), (0.04, 0.04, 0.038), fur, 0.35, 5)
    # Supper, and what was going on before supper
    china = material('plates', (0.75, 0.72, 0.64), 0.15, Coat_Weight=0.5); teal = material('cup', (0.12, 0.35, 0.4), 0.15, Coat_Weight=0.5)
    for px, py in ((tx + 0.36, ty + 0.17), (tx - 0.36, ty - 0.02)):
        lathe('plate', [(0, 0), (0.06, 0), (0.11, 0.014), (0.112, 0.018), (0.06, 0.006), (0, 0.006)], (px, py, top), china, 48)
        tube('fork', [(px - 0.05, py - 0.07, top + 0.021), (px + 0.02, py, top + 0.013), (px + 0.09, py + 0.05, top + 0.024)], 0.0035, material('fork', (0.55, 0.55, 0.55), 0.25, 1.0))
        blob('crust', (px - 0.02, py + 0.04, top + 0.015), (0.035, 0.014, 0.011), material('crust', (0.4, 0.17, 0.05), 0.9), 0.3, 6)
    for px, py, m in ((tx + 0.12, ty + 0.2, teal), (tx - 0.42, ty + 0.2, china)):
        lathe('cup', [(0, 0.004), (0.032, 0), (0.037, 0.006), (0.038, 0.086), (0.035, 0.087), (0.033, 0.012), (0, 0.01)], (px, py, top), m, 32)
        tube('cup handle', [(px + 0.036, py - 0.01, top + 0.07), (px + 0.06, py - 0.02, top + 0.06), (px + 0.058, py - 0.02, top + 0.035), (px + 0.035, py - 0.01, top + 0.024)], 0.005, m)
    place('long_life_food', (tx - 0.12, ty + 0.2, top), 0.4, pick=1)
    place('stationery_supplies', (tx - 0.1, ty - 0.14, top), 0.4, 1.1, pick=[8]); place('stationery_supplies', (tx - 0.1, ty - 0.14, top + 0.02), 0.4, 1.1, pick=[4, 7], tilt=(1.2, 0.2))
    for i, (px, py, a, k) in enumerate(((tx - 0.02, ty + 0.02, 0.5, 'cat'), (tx - 0.3, ty - 0.2, -0.3, 'rocket'))):
        put(sheet('page', 0.21, 0.297, picture('page', 0.21, 0.297, d[k], seed=i), 0.006, i), (px, py, top + 0.002 + 0.002 * i), 'flat', a)
    # Links waiting to be joined
    for i in range(9):
        o = box('strip', (0.19, 0.022, 0.0012), (tx - 0.36 + R.uniform(-0.05, 0.05), ty - 0.26 + R.uniform(-0.03, 0.05), top + 0.006 + i * 0.0014), CHAIN()[i % 5], 0, (0, 0, R.uniform(-0.7, 0.7)))
    # A small jumper over the back of the small chair
    knit = scanned('knitted_fleece', 0.22, tint=(0.12, 0.32, 0.45), val=1.7, bump=1.6)
    sweep('jumper', [(-2.43, 3.0, 0.62), (-2.42, 3.0, 0.8), (-2.4, 3.0, 0.98), (-2.36, 3.0, 0.985), (-2.33, 3.0, 0.82), (-2.325, 3.0, 0.66)], [0.17, 0.175, 0.165, 0.16, 0.165, 0.17], knit, 30, 0.1, 5, 0.1, up=(1, 0, 0))


def CHAIN():
    cols = ((0.62, 0.05, 0.035), (0.85, 0.78, 0.62), (0.06, 0.3, 0.14), (0.85, 0.42, 0.04), (0.08, 0.28, 0.45))
    return [bpy.data.materials.get(f'paper {i}') or material(f'paper {i}', c, 0.75) for i, c in enumerate(cols)]


def paper_chains():
    r, S = random.Random(6), 18
    links = []
    for m in CHAIN():
        v = [(q * math.cos(2 * PI * i / S), q * 0.78 * math.sin(2 * PI * i / S), z) for q in (0.037, 0.0362) for z in (-0.0125, 0.0125) for i in range(S)]
        f = []
        for i in range(S):
            j = (i + 1) % S
            f += [(i, j, S + j, S + i), (2 * S + j, 2 * S + i, 3 * S + i, 3 * S + j), (S + i, S + j, 3 * S + j, 3 * S + i), (j, i, 2 * S + i, 2 * S + j)]
        o = mesh('link', v, f, m, True); links.append(o.data); bpy.data.objects.remove(o)
    hub = Vector((-0.25, 2.3, 2.85))
    ends = [((-2.52, 4.3, 2.62), 0.34), ((2.52, 4.3, 2.6), 0.4), ((-2.5, 1.0, 2.62), 0.33), ((2.5, 1.05, 2.64), 0.4)]
    for e, sag in ends:
        e = Vector(e); L = (e - hub).length; n = int(L * 1.06 / 0.054)
        for i in range(n):
            t = i / (n - 1)
            at = lambda t: hub.lerp(e, t) - Vector((0, 0, sag * 4 * t * (1 - t)))
            T = (at(t + 0.01) - at(t - 0.01)).normalized()
            a = T.cross(Vector((0, 0, 1))).normalized(); b = T.cross(a)
            q = (PI / 2 if i % 2 else 0) + r.uniform(-0.45, 0.45)
            ax = a * math.cos(q) + b * math.sin(q)
            M = Matrix((T, ax.cross(T), ax)).transposed().to_4x4(); M.translation = at(t)
            o = link(bpy.data.objects.new('link', links[(i * 3 + (i // 7)) % 5])); o.matrix_world = M


def castle(d, red_cloth):
    """Was a fridge box."""
    def card(X, Y, np, rng):
        g = rng.random(X.shape)
        flute = 0.93 + 0.07 * np.sin(X * 2 * PI / 0.0105) + 0.05 * np.sin(X * 61 + 2 * np.sin(X * 23))
        blot = 0.94 + 0.09 * np.sin(X * 5 + 2 * np.sin(Y * 3.1)) * np.sin(Y * 4 + X)
        c = np.ones(X.shape + (3,)) * (0.42, 0.205, 0.075) * (flute * blot * (0.95 + 0.08 * g))[..., None]
        for q in (0.62, 1.25):
            c *= (1 - 0.16 * np.exp(-((Y - q) / 0.004) ** 2))[..., None]  # creases
        return c
    r = random.Random(11)

    def bricks(w, h, skip, n=20):
        out = []
        for _ in range(n):
            x, y = r.uniform(0.04, w - 0.16), round(r.uniform(0.06, h - 0.1) / 0.075) * 0.075
            if any(a < x + 0.12 and x < b and lo < y + 0.06 and y < hi for a, b, lo, hi in skip):
                continue
            j = lambda: r.uniform(-0.005, 0.005)
            out.append(('line', BLACK, 0.0055, [(x + j(), y + j()), (x + 0.12 + j(), y + j()), (x + 0.12 + j(), y + 0.055 + j()), (x + j(), y + 0.055 + j()), (x + j(), y + j())]))
        return out

    def crenels(w, h, n, cut=0.13):
        s = w / (2 * n - 1)
        pts = [(w, 0), (0, 0)][::-1]
        for i in range(2 * n - 2, -1, -1):
            z = h - (cut if i % 2 else 0)
            pts += [((i + 1) * s, z), (i * s, z)]
        return pts
    X0, X1, Y0, Y1, Hc = 1.4, 2.36, 3.14, 4.08, 1.9
    w, dp = X1 - X0, Y1 - Y0
    # Front
    marks = bricks(w, Hc, [(0.08, 0.9, 1.0, 1.7), (0.3, 1, 0, 0.75)], 34) + words('FORT', 0.16, 1.5, 0.15, RED, 0.02, 4) + [('line', BLACK, 0.008, loop(0.27, 1.22, 0.135, wob=0.03)), ('line', BLACK, 0.008, loop(0.68, 1.22, 0.125, wob=0.03))] + rays(0.27, 1.22, 0.15, 0.185, 12, SUN, 0.012)
    marks += [('fill', GREEN, [(0.02 + 0.03 * i, 0.0), (0.045 + 0.03 * i, 0.0), (0.03 + 0.03 * i, 0.06 + 0.03 * r.random())]) for i in range(12)]
    front = cutout('card', crenels(w, Hc, 4), [ring(0.27, 1.22, 0.1, star=5), ring(0.68, 1.22, 0.085), [(0.42, 0.1), (0.9, 0.1), (0.9, 0.6), (0.42, 0.6)], [(0.13, 0.78), (0.17, 0.78), (0.17, 0.95), (0.13, 0.95)], [(0.475, 0.8), (0.515, 0.8), (0.515, 0.97), (0.475, 0.97)]], picture('card front', w, Hc, marks, px=900, base=card, grain=0.1, uv=True, rough=0.9))
    put(front, (X0, Y0, 0), 'back')
    # Side with the doorway, and its flap
    a, b, dh = 0.2, 0.78, 1.65
    pts = crenels(dp, Hc, 4)
    put(cutout('card', [pts[0], (a, 0), (a, dh), (b, dh), (b, 0)] + pts[1:], [], picture('card side', dp, Hc, bricks(dp, Hc, [(a, b, 0, dh)], 12), px=600, base=card, grain=0.1, uv=True)), (X0, Y1, 0), 'right')
    flap = cutout('card', [(0, 0.02), (0.42, 0.02), (0.42, 1.6), (0, 1.6)], [ring(0.21, 1.2, 0.05)], picture('card flap', 0.42, 1.58, words('KNOCK', 0.04, 0.92, 0.085, BLACK, 0.011, 6) + words('FIRST', 0.05, 0.78, 0.085, BLACK, 0.011, 7) + [('line', BLACK, 0.007, loop(0.35, 0.62, 0.02)), ('fill', PINK, loop(0.2, 0.42, 0.05, 0.045)), ('fill', SUN, loop(0.2, 0.42, 0.02))] + rays(0.2, 0.42, 0.045, 0.085, 7, PINK, 0.028) + [('line', GREEN, 0.012, [(0.2, 0.33), (0.21, 0.02)])], px=600, base=card, grain=0.1, uv=True))
    flap.matrix_world = Matrix.Translation((X0 - 0.01 - 0.42 * math.cos(0.72), Y1 - 0.18 + 0.42 * math.sin(0.72), 0)) @ Euler((PI / 2, 0, -0.72)).to_matrix().to_4x4()
    plain = picture('card plain', w, Hc, bricks(w, Hc, [], 10), px=500, base=card, grain=0.1, uv=True)
    put(cutout('card', crenels(w, Hc, 4), [], plain), (X0, Y1, 0), 'back')
    put(cutout('card', crenels(dp, Hc, 4), [], plain), (X1, Y1, 0), 'right')
    box('card', (w - 0.01, dp - 0.01, 0.006), ((X0 + X1) / 2, (Y0 + Y1) / 2, 1.7), picture('card roof', w, dp, [], px=500, base=card), 0)
    # Lower keep
    kx0, kx1, ky0, kh = 1.76, 2.5, 2.56, 0.78
    kw, kd = kx1 - kx0, Y0 - ky0
    put(cutout('card', crenels(kw, kh, 4, 0.08), [ring(0.37, 0.4, 0.13)], picture('card keep', kw, kh, bricks(kw, kh, [(0.18, 0.56, 0.2, 0.6)], 16) + [('line', BLACK, 0.008, loop(0.37, 0.4, 0.16, wob=0.03)), ('line', BLACK, 0.007, [(0.37, 0.56), (0.37, 0.64)])], px=800, base=card, grain=0.1, uv=True)), (kx0, ky0, 0), 'back')
    side = picture('card keep side', kd, kh, bricks(kd, kh, [], 6), px=500, base=card, grain=0.1, uv=True)
    lid = picture('card lid', 1, 1, [], px=500, base=card)
    put(cutout('card', crenels(kd, kh, 3, 0.08), [ring(0.29, 0.42, 0.06, star=5)], side), (kx0, Y0, 0), 'right'); put(cutout('card', crenels(kd, kh, 3, 0.08), [], side), (kx1, Y0, 0), 'right')
    box('card', (kw, kd, 0.006), ((kx0 + kx1) / 2, (ky0 + Y0) / 2, 0.69), lid, 0)
    # What the box said about itself; it is standing on its head
    ink = material('stencil', (0.03, 0.035, 0.05), 0.8)

    def stencil(text, x, y, z, size, roll):
        c = bpy.data.curves.new('stencil', 'FONT'); c.body, c.size, c.align_x, c.align_y = text, size, 'CENTER', 'CENTER'; c.materials.append(ink)
        put(link(bpy.data.objects.new('stencil', c)), (x, y, z), 'back', roll)
    stencil('THIS WAY UP', X0 + 0.2, Y0 - 0.005, 0.56, 0.042, PI); stencil('FRIDGE\nFREEZER', X0 + 0.2, Y0 - 0.005, 0.4, 0.05, PI)
    for k in (-1, 1):
        put(mesh('stencil', [(-0.012, 0, 0), (0.012, 0, 0), (0.012, 0.06, 0), (0.03, 0.06, 0), (0, 0.1, 0), (-0.03, 0.06, 0), (-0.012, 0.06, 0)], [tuple(range(7))], ink), (X0 + 0.2 + k * 0.06, Y0 - 0.005, 0.27), 'back', PI)
    # Brown tape along the seams
    tape = material('parcel tape', (0.3, 0.15, 0.05), 0.18, Coat_Weight=0.5)
    for z, x, L, a in ((0.72, X0 + 0.19, 0.36, 0.02), (1.72, X0 + 0.5, 0.5, -0.03)):
        box('parcel tape', (L, 0.0015, 0.05), (x, Y0 - 0.0045, z), tape, 0, (0, a, 0))
    for z in (0.2, 0.8, 1.35):
        box('parcel tape', (0.11, 0.0015, 0.05), (X0 + 0.056, Y0 - 0.005, z), tape, 0, (0, 0.06, 0)); box('parcel tape', (0.0015, 0.09, 0.05), (X0 - 0.005, Y0 + 0.045, z), tape, 0)
    # Flag
    wood = scanned('plywood', 0.5, tint=(0.6, 0.38, 0.2))
    tube('pole', [(X1 - 0.12, Y0 + 0.1, 1.0), (X1 - 0.115, Y0 + 0.1, 1.7), (X1 - 0.1, Y0 + 0.09, 2.3)], 0.011, wood)
    v = [(-0.36 * i / 14, 0.018 * math.sin(i * 0.8) * (i / 14), (j / 6 - 0.5) * 0.24 * (1 - i / 14.5) - 0.03 * (i / 14) ** 2) for i in range(15) for j in range(7)]
    mesh('flag', v, [(i * 7 + j, i * 7 + j + 1, (i + 1) * 7 + j + 1, (i + 1) * 7 + j) for i in range(14) for j in range(6)], scanned('cotton_jersey', 0.3, tint=(0.75, 0.06, 0.04)), True).location = (X1 - 0.11, Y0 + 0.09, 2.15)
    # Furnished
    place('plastic_crate_01', (2.0, 3.6, 0), PI / 2, 1.0)
    pillow('pillow', (1.98, 3.6, 0.27), 0.42, 0.46, 0.17, red_cloth, seed=5)
    pillow('pillow', (2.2, 3.9, 0.02), 0.3, 0.3, 0.12, scanned('terry_cloth', 0.4, tint=(0.8, 0.9, 1)), seed=6)
    # Propped up so that it shines at the back wall: what gets out is what comes through the holes
    lamp('torch', (2.02, 3.4, 0.6), 48, kelvin(3000), 0.02, 'SPOT', rot=Vector((-0.02, 0.68, 0.62)).to_track_quat('-Z', 'Y').to_euler(), spot=(2.0, 0.7))
    lamp('torch', (2.16, 2.9, 0.42), 10, kelvin(3000), 0.02)
    # Left over from the building work
    off = picture('card offcut', 0.4, 0.5, [('line', BLACK, 0.004, [(0.05, 0.1), (0.3, 0.42)])], px=300, base=card, grain=0.1, uv=True)
    o = cutout('offcut', [(0, 0), (0.4, 0.02), (0.38, 0.3), (0.22, 0.31), (0.2, 0.5), (0.02, 0.48)], [ring(0.12, 0.2, 0.06, star=5)], off); o.matrix_world = Matrix.Translation((1.36, 2.98, 0.005)) @ Euler((1.32, 0, -0.12)).to_matrix().to_4x4()
    put(cutout('offcut', ring(0, 0, 0.098, star=5), [], off), (1.38, 2.62, 0.006), 'flat', 0.4)
    lathe('tape roll', [(0.038, 0), (0.055, 0), (0.055, 0.05), (0.038, 0.05), (0.038, 0)], (1.58, 2.72, 0), tape, 48)


def window_seat(d):
    cream = worn((0.88, 0.82, 0.7), (0.3, 0.2, 0.12), 0.66)
    teal, inside = worn((0.12, 0.34, 0.4), (0.8, 0.7, 0.52), 0.63), material('cubby', (0.16, 0.24, 0.24), 0.8)
    x0, x1, yf, yb, zt = 1.47, 2.62, 0.075, 0.54, 0.38
    box('window seat', (1.2, 0.54, 0.035), (2.03, 0.305, zt), cream, 0.012)
    # A chest under it: one end has lost its door
    for x in (x0 + 0.011, 1.853, x1 - 0.011):
        box('seat side', (0.022, yb - yf, zt), (x, (yf + yb) / 2, 0), teal, 0.003)
    box('seat back', (x1 - x0, 0.02, zt), ((x0 + x1) / 2, yb - 0.01, 0), inside, 0); box('seat base', (x1 - x0 - 0.004, yb - yf - 0.008, 0.043), ((x0 + x1) / 2, (yf + yb) / 2, 0.001), teal, 0.003)
    box('seat lining', (1.853 - x0 - 0.03, yb - yf - 0.04, 0.004), ((x0 + 1.853) / 2, (yf + yb) / 2, 0.045), inside, 0)
    box('seat rail', (1.853 - x0 - 0.034, 0.018, 0.03), ((x0 + 1.853) / 2, yf + 0.013, zt - 0.031), teal, 0.003)
    for x, w in ((2.055, 0.375), (2.43, 0.35)):
        box('seat panel', (w, 0.018, zt - 0.05), (x, yf + 0.012, 0.046), teal, 0.003)
        for dx in (-w / 2 + 0.03, w / 2 - 0.03):
            box('mould', (0.024, 0.016, 0.272), (x + dx, yf, 0.07), teal, 0.004)
        for z in (0.07, 0.318):
            box('mould', (w - 0.085, 0.014, 0.024), (x, yf + 0.001, z), teal, 0.004)
    for k in (0.16, 0.44):
        box('mould', (0.016, 0.024, 0.27), (x0 - 0.004, k, 0.07), teal, 0.004)
    # Kept in the open end
    for x, w, h, c, a in ((1.515, 0.028, 0.255, (0.75, 0.42, 0.08), 0.0), (1.548, 0.022, 0.225, (0.7, 0.08, 0.05), 0.03), (1.582, 0.03, 0.27, (0.75, 0.68, 0.52), 0.12)):
        box('book', (w, 0.18, h), (x, 0.21, 0.05), material('cover', c, 0.5), 0.003, (0, a, 0))
    red = material('boot', (0.68, 0.07, 0.04), 0.3, Coat_Weight=0.4)
    for o in place('rubber_boots', (1.725, 0.2, 0.049), 2.2, 0.7, pick=0):
        o.data = o.data.copy(); o.data.materials.clear(); o.data.materials.append(red)
    # Taped to the next one along
    pin_up((1.99, yf - 0.012, 0.215), 0.15, 0.212, smaller(d['rocket'], 0.714), roll=0.09, seed=31, curl=0.008)
    pin_up((2.14, yf - 0.014, 0.185), 0.15, 0.212, smaller(d['cat'], 0.714), roll=-0.13, seed=32, curl=0.01, paper=(0.5, 0.68, 0.72))
    cord = scanned('ribbed_corduroy', 0.4, tint=(1.0, 0.24, 0.2), sat=0.85, val=1.5, bump=2)
    pillow('cushion', (1.675, 0.33, 0.405), 0.47, 0.42, 0.08, cord, (0, 0, 0.03), 7)
    # A crocheted blanket, dragged half off the corner
    def squares(X, Y, np, rng):
        s = 0.1; i, j = np.floor(X / s).astype(int), np.floor(Y / s).astype(int)
        pal = np.array([(0.75, 0.1, 0.06), (0.85, 0.55, 0.1), (0.15, 0.42, 0.42), (0.8, 0.35, 0.35), (0.3, 0.45, 0.2)])
        q = np.maximum(abs(X % s - s / 2), abs(Y % s - s / 2)) / (s / 2)
        c = pal[(i * 3 + j * 2) % 5]; c = np.where((q < 0.55)[..., None], pal[(i + j * 3 + 2) % 5], c); c = np.where((q < 0.25)[..., None], (0.88, 0.8, 0.62), c)
        c = np.where((q > 0.8)[..., None], (0.88, 0.8, 0.62), c)
        return c * (0.8 + 0.2 * np.abs(np.sin(X * 420) * np.sin(Y * 420)))[..., None]
    n, m, v, L = 48, 60, [], 0.62
    top, edge = zt + 0.04, 0.035
    for j in range(m + 1):
        for i in range(n + 1):
            a, b = i / n, j / m
            s = L * b - 0.27 + 0.05 * a  # along the cloth, 0 at the edge of the seat
            wave = math.sin(a * 17 + 1.2 * math.sin(a * 4)) + 0.7 * noise.noise(Vector((a * 4, b * 3, 9)))
            if s < 0:
                y, z = edge - 0.004 - s, top + 0.004 + 0.006 * (1 + noise.noise(Vector((a * 7, b * 7, 2)))) + 0.01 * max(0, wave) * max(0, 1 + s * 9)
            else:
                k = min(1, s / 0.03)
                y, z = edge - 0.006 - 0.01 * k - 0.011 * (1 + wave) * min(1, s / 0.12), top + 0.006 - s + 0.01 * max(0, wave) * max(0, 1 - s * 9)
            v.append((2.24 + 0.36 * a + 0.05 * (b - 0.5) + 0.008 * wave * b, max(y, 0.004), z))
    wool = picture('blanket', 0.4, 0.6, [], px=700, uv=True, base=squares, rough=0.95); wool.node_tree.nodes['Principled BSDF'].inputs['Sheen Weight'].default_value = 0.4
    o = mesh('blanket', v, [(j * (n + 1) + i, (j + 1) * (n + 1) + i, (j + 1) * (n + 1) + i + 1, j * (n + 1) + i + 1) for j in range(m) for i in range(n)], wool, True)
    uv = o.data.uv_layers.new()
    for lo in o.data.loops:
        uv.data[lo.index].uv = ((lo.vertex_index % (n + 1)) / n, (lo.vertex_index // (n + 1)) / m)
    o.modifiers.new('t', 'SOLIDIFY').thickness = 0.007

    # A ball of string, made fast to the catch
    brass = material('catch', (0.75, 0.5, 0.16), 0.25, 1.0)
    jute = scanned('caban', 0.1, tint=(0.95, 0.82, 0.48), sat=0.45, val=1.7)
    cx, cy, cz = 1.945, 0.06, 0.415
    paint = worn((0.88, 0.82, 0.7), (0.3, 0.2, 0.12), 0.66)
    box('catch post', (0.05, 0.03, 0.12), (cx, cy, cz), paint, 0.006)
    lathe('catch', [(0, 0), (0.013, 0), (0.013, 0.004), (0.006, 0.008), (0.006, 0.026), (0.012, 0.034), (0.008, 0.042), (0, 0.044)], (cx, cy, cz + 0.12), brass, 24)
    tube('catch', [(cx + 0.012, cy - 0.006, cz + 0.127), (cx - 0.08, cy - 0.01, cz + 0.128), (cx - 0.17, cy - 0.012, cz + 0.124), (cx - 0.196, cy - 0.012, cz + 0.112), (cx - 0.19, cy - 0.012, cz + 0.098)], 0.006, brass)
    for k in range(3):
        lathe('catch', [(0.0062, -0.003), (0.0095, -0.003), (0.0095, 0.003), (0.0062, 0.003)], (cx - 0.05 - 0.04 * k, cy - 0.0095, cz + 0.128), brass, 16).rotation_euler = (0, PI / 2, 0)
    r = random.Random(2)
    br = 0.062; bx, by, bz = 2.05, 0.13, cz + br + 0.004
    blob('string ball', (bx, by, bz), (br, br, br), jute)
    for i in range(44):
        ax = Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1))).normalized(); u = ax.orthogonal().normalized(); w = ax.cross(u); off = r.uniform(-0.6, 0.6); q = math.sqrt(1 - off * off)
        tube('string', [Vector((bx, by, bz)) + (ax * off + (u * math.cos(t) + w * math.sin(t)) * q) * (br + 0.0015) for t in [2 * PI * k / 10 for k in range(11)]], 0.0026, jute)
    for i in range(5):  # turns round the post
        tube('string', [(cx + 0.029 * sx, cy + 0.019 * sy, cz + 0.05 + i * 0.0055 + 0.001 * sx) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))], 0.0026, jute)
    tube('string', [(cx + 0.028, cy + 0.01, cz + 0.055), (cx + 0.05, cy + 0.03, cz + 0.02), (bx - 0.045, by - 0.04, cz + 0.02), (bx - 0.03, by - 0.045, bz - 0.02)], 0.0026, jute)
    tube('string', [(cx - 0.028, cy - 0.01, cz + 0.055), (cx - 0.07, cy - 0.012, cz + 0.018), (cx - 0.13, cy + 0.005, cz + 0.003), (1.775, 0.05, cz + 0.004), (1.752, 0.03, cz - 0.004), (1.747, 0.026, cz - 0.05), (1.757, 0.03, 0.2), (1.75, 0.034, 0.05), (1.735, 0.035, 0.004), (1.69, 0.028, 0.004), (1.66, 0.045, 0.004), (1.69, 0.06, 0.005), (1.73, 0.045, 0.007), (1.72, 0.022, 0.006), (1.66, 0.02, 0.004), (1.6, 0.04, 0.004)], 0.003, jute)


def by_the_door(red_cloth, fur):
    rail = scanned('plywood', 0.6, tint=(0.62, 0.4, 0.22))
    brass = material('hook', (0.6, 0.4, 0.15), 0.3, 1.0)
    box('hook rail', (0.62, 0.022, 0.08), (-0.25, D - 0.012, 1.66), rail, 0.006)
    for x in (-0.47, -0.26, -0.05):
        tube('hook', [(x, D - 0.02, 1.7), (x, D - 0.06, 1.69), (x, D - 0.075, 1.72)], 0.006, brass)

    def coat(x, z, s, mat, lining, seed, width=0.2, lean=0.08, bend=1, gape=0.0, mitten=None, inner=None):
        y, made = D - 0.155, []
        keep = lambda o: made.append(o) or o
        slip = 0.03 * bend  # it hangs by its hood, a little off centre
        body = keep(sweep('coat', [(x + slip, y + 0.05, z), (x + slip, y + 0.03, z - 0.06 * s), (x, y, z - 0.35 * s), (x - 0.01 * bend, y, z - 0.62 * s), (x + 0.012, y - 0.01, z - 0.8 * s)], [0.06 * s, width * 0.72 * s, width * 0.8 * s, width * 0.95 * s, width * 1.12 * s], mat, 72, 0.58, 7, 0.17, seed=seed, up=(0, 1, 0)))
        hit = surface(body)

        def front(px, pz, off=0.0):
            p, n = hit((px, y - 1, pz), (0, 1, 0))
            return Vector((px, (p.y if p else y - 0.08) - off, pz))
        for k in (-1, 1):
            q = x + k * width * 0.74 * s; crook = 0.05 if k == bend else 0.0
            pts = [(x + slip + k * width * 0.4 * s, y + 0.01, z - 0.05 * s), (q, y - 0.02, z - 0.16 * s), (q + k * 0.035, y - 0.05 - crook * 0.4, z - 0.37 * s), (q + k * 0.01 - k * crook * 1.3, y - 0.07 - crook * 1.4, z - (0.58 - crook * 0.6) * s)]
            keep(sweep('sleeve', pts, [0.06 * s, 0.066 * s, 0.056 * s, 0.05 * s], mat, 26, 0.85, 5, 0.22, seed=seed + k))
            e = Vector(pts[3])
            keep(sweep('cuff', [e + Vector((0, 0.002, 0.03 * s)), e + Vector((0, -0.001, -0.004))], [0.056 * s, 0.054 * s], mat, 26, 0.85, seed=seed))
            if mitten and k == bend:
                keep(tube('mitten cord', [e + Vector((0, 0, 0.01)), e + Vector((0.012, -0.012, -0.05)), e + Vector((0.004, -0.008, -0.1))], 0.003, mitten))
                m = e + Vector((0.004, -0.01, -0.145))
                keep(blob('mitten', m, (0.033, 0.018, 0.05), mitten, 0.08, 3)); keep(blob('mitten', m + Vector((-0.034, 0, 0.008)), (0.013, 0.012, 0.024), mitten, rot=(0, -0.5, 0)))
                keep(sweep('mitten', [m + Vector((0, 0, 0.062)), m + Vector((0, 0, 0.034))], [0.024, 0.025], lining, 18, 0.6))
        keep(blob('hood', (x + slip, y - 0.03, z - 0.09 * s), (0.105 * s, 0.09 * s, 0.12 * s), mat, 0.3, 2.5, seed, (0.35, 0.12 * bend, 0.1)))
        hx, hy = x + slip, y - 0.02
        keep(sweep('hood edge', [(hx - 0.078 * s, hy - 0.07, z - 0.06 * s), (hx - 0.06 * s, hy - 0.105, z - 0.15 * s), (hx, hy - 0.125, z - 0.2 * s), (hx + 0.055 * s, hy - 0.105, z - 0.16 * s), (hx + 0.078 * s, hy - 0.07, z - 0.08 * s)], [0.012, 0.017, 0.02, 0.017, 0.012], lining, 16, 1, 5, 0.3, seed=seed))
        # Done up part of the way: below that the edges part and show the lining
        N = 26
        zs = [z - (0.22 + 0.57 * i / N) * s for i in range(N + 1)]
        wob = lambda i: x + 0.01 + 0.012 * math.sin(i * 0.31 + seed)
        part = lambda i: gape * max(0, (i / N - 0.42) / 0.58) ** 1.3
        for k in (-1, 1):
            keep(sweep('placket', [front(wob(i) + k * (part(i) + 0.013), zs[i], 0.003) for i in range(0, N + 1, 2)], [0.012 * s] * (N // 2 + 1), mat, 12, 0.6, 0, 0.06, 4, seed + k, (0, 1, 0)))
        keep(tube('zip', [front(wob(i), zs[i], 0.004) for i in range(0, 13 if gape else N + 1, 2)], 0.0032, brass))
        if gape:
            i0 = 10; C = 7; rows = [front(wob(i) + (2 * j / (C - 1) - 1) * (part(i) + 0.007), zs[i], 0.003) for i in range(i0, N + 1) for j in range(C)]
            keep(mesh('lining', rows, [(r * C + c, (r + 1) * C + c, (r + 1) * C + c + 1, r * C + c + 1) for r in range(N - i0) for c in range(C - 1)], inner, True))
        for k in (-1, 1):  # patch pockets
            px, pz = x + k * width * 0.52 * s, z - 0.58 * s
            a, b = front(px - 0.04 * s, pz), front(px + 0.04 * s, pz)
            keep(box('pocket', (0.105 * s, 0.014, 0.11 * s), front(px, pz - 0.055 * s, 0.002), mat, 0.006, (0.05, 0, math.atan2(b.y - a.y, b.x - a.x))))
            keep(box('pocket flap', (0.112 * s, 0.018, 0.032 * s), front(px, pz + 0.035 * s, 0.006), mat, 0.006, (0.12, 0.03 * k, math.atan2(b.y - a.y, b.x - a.x))))
        bpy.context.view_layer.update()
        M = Matrix.Translation((x, y, z)) @ Matrix.Rotation(lean, 4, 'Y') @ Matrix.Translation((-x, -y, -z))
        for o in made:
            o.matrix_world = M @ o.matrix_world
    coat(-0.45, 1.7, 1.2, scanned('denim_fabric', 0.5, tint=(0.3, 0.38, 0.27), sat=0.25, val=1.6), scanned('curly_teddy_natural', 0.1, tint=(0.8, 0.66, 0.48), sat=0.6, val=1.1, bump=2.5), 1, 0.155, 0.06, 1, 0.045,
         inner=scanned('gingham_check', 0.16, tint=(1.0, 0.5, 0.25), val=1.0))
    coat(-0.05, 1.7, 0.78, scanned('caban', 0.3, tint=(0.68, 0.08, 0.1), sat=0.8), scanned('cotton_jersey', 0.3, tint=(0.85, 0.66, 0.42)), 4, 0.18, -0.09, -1, 0.0, scanned('knitted_fleece', 0.12, tint=(0.95, 0.66, 0.2), val=1.9, bump=2))
    sweep('scarf', [(-0.3, D - 0.05, 1.71), (-0.27, D - 0.11, 1.69), (-0.255, D - 0.12, 1.4), (-0.25, D - 0.12, 1.05)], [0.03, 0.04, 0.045, 0.05], scanned('knitted_fleece', 0.16, tint=(0.8, 0.45, 0.1), val=1.7, bump=2), 20, 0.4, 3, 0.1)
    # Boots, and a bag from the shop
    place('rubber_boots', (-0.02, 4.2, 0), 0.25, 0.68, pick=2); place('rubber_boots', (0.075, 4.22, 0), -0.1, 0.68, pick=3)
    kraft = picture('bag', 0.3, 0.38, [('fill', RED, ring(0.15, 0.21, 0.07, star=6))], (0.5, 0.32, 0.17), px=300, grain=0.1)
    for y, t in ((4.12, 0.03), (4.26, -0.03)):
        o = put(sheet('bag', 0.3, 0.38, kraft, 0.012, 4), (-0.4, y, 0.19), 'back'); o.rotation_euler.z = 0.1
        tube('bag handle', [(-0.46, y, 0.37), (-0.44, y - t * 0.5, 0.45), (-0.36, y - t * 0.5, 0.45), (-0.34, y, 0.37)], 0.004, rail)
    for x in (-0.549, -0.251):
        box('bag', (0.002, 0.14, 0.37), (x, 4.19, 0), kraft, 0, (0, 0, 0.1))
    pillow('tissue', (-0.4, 4.19, 0.28), 0.27, 0.13, 0.13, material('tissue', (0.82, 0.8, 0.76), 0.8), seed=9)
    # Paper wreath
    r = random.Random(4)
    leafy = [material('leaf', c, 0.8) for c in ((0.05, 0.25, 0.09), (0.09, 0.34, 0.12), (0.03, 0.17, 0.08))]
    for i in range(46):
        a = 2 * PI * i / 23 + r.uniform(-0.1, 0.1); q = 0.135 + (0.035 if i % 2 else 0) + r.uniform(-0.01, 0.01)
        o = mesh('leaf', [(-0.018, 0, 0), (0.018, 0, 0), (0.026, 0.04, 0.007), (0, 0.095, 0.014), (-0.026, 0.04, 0.007)], [(0, 1, 2, 3, 4)], leafy[i % 3])
        o.matrix_world = Matrix.Translation((0.68 + q * math.cos(a), D - 0.085 - 0.002 * (i % 5), 1.62 + q * math.sin(a))) @ Euler(WALLS['back']).to_matrix().to_4x4() @ Matrix.Rotation(a - PI / 2 + r.uniform(-0.7, 0.7), 4, 'Z')
    for i in range(7):
        a = 2 * PI * i / 7 + 0.3
        blob('berry', (0.68 + 0.15 * math.cos(a), D - 0.105, 1.62 + 0.15 * math.sin(a)), (0.012, 0.012, 0.012), bpy.data.materials['paper 0'] if 'paper 0' in bpy.data.materials else CHAIN()[0], n=10)
    # Mat
    box('door mat', (0.72, 0.4, 0.014), (0.68, 3.98, 0), scanned('curly_teddy_natural', 0.12, tint=(0.36, 0.22, 0.11), sat=0.8, bump=3), 0.004, (0, 0, 0.03))


def play_things(d, white):
    # Shelf and crates along the right
    place('painted_wooden_shelves', (2.4, 2.02, 0), -PI / 2, 1.05)
    for z in (0.15, 0.452):
        place('plastic_crate_01', (2.56, 1.36, z), tilt=(0, -PI / 2))
    tones = [(0.62, 0.08, 0.04), (0.05, 0.16, 0.36), (0.8, 0.5, 0.1), (0.1, 0.34, 0.2), (0.78, 0.72, 0.6), (0.45, 0.12, 0.3), (0.12, 0.4, 0.5)]
    covers = [material('cover', c, 0.45) for c in tones]; paper = material('pages', (0.78, 0.7, 0.55), 0.9)
    r = random.Random(9)

    def book(at, t, w, h, m, turn=0.0, tilt=0.0, flat=False):
        M = Matrix.Translation(at) @ Euler((0, 0, turn)).to_matrix().to_4x4() @ (Euler((PI / 2, 0, 0)).to_matrix().to_4x4() if flat else Euler((tilt, 0, 0)).to_matrix().to_4x4())
        for s, c, k in (((w, t, h), m, 0), ((w - 0.004, t - 0.006, h - 0.01), paper, 0.005)):
            o = box('book', s, (0, 0, 0), c, 0.0015); o.matrix_world = M @ Matrix.Translation((-0.004 if k else 0, 0, k if not flat else k))
    y = 1.2
    while y < 1.5:  # lower crate
        t = r.uniform(0.012, 0.032); book((2.43, y, 0.012), t, 0.17, r.uniform(0.18, 0.25), r.choice(covers), tilt=-0.03); y += t + 0.002
    for z0, n in ((0.42, 7),):  # shelf
        y = 1.84
        for i in range(n):
            t = r.uniform(0.012, 0.03); book((2.4, y, z0), t, 0.16, r.uniform(0.17, 0.22), r.choice(covers), tilt=-0.04); y += t + 0.003
    for i, (t, a, c, e) in enumerate(((0.055, 0.05, 2, RED), (0.045, -0.12, 6, SUN), (0.04, 0.2, 0, SKY))):  # board games
        z = (0.722, 0.778, 0.824)[i]
        box('game', (0.2, 0.27, t), (2.36, 1.98, z), covers[c], 0.003, (0, 0, a)); box('game label', (0.204, 0.17, t * 0.55), (2.36, 1.98, z + t * 0.2), material('label', e, 0.5), 0, (0, 0, a))
    # The duck keeps watch from the battlements, on a pile of library books
    for i, (t, a, c) in enumerate(((0.032, 0.12, 1), (0.024, -0.2, 2), (0.03, 0.3, 0))):
        box('book', (0.24, 0.18, t), (2.18, 2.76, (0.697, 0.73, 0.755)[i]), covers[c], 0.003, (0, 0, a)); box('pages', (0.232, 0.183, t - 0.009), (2.18, 2.76, (0.697, 0.73, 0.755)[i] + 0.0045), paper, 0, (0, 0, a))
    place('rubber_duck_toy', (2.17, 2.75, 0.786), -0.5, 0.52)
    place('dirty_football', (1.98, 2.28, 0), 0.4, 1.0)
    # On the floor: a story, a tower and a page half done
    for i, (t, a) in enumerate(((0.022, 0.2), (0.03, -0.1), (0.016, 0.35), (0.024, 0.05))):
        box('book', (0.24, 0.17, t), (2.02, 1.02, (0, 0.022, 0.052, 0.068)[i]), covers[(i * 3) % 7], 0.002, (0, 0, a))
    for i, (x, y, z, a, c) in enumerate(((1.5, 1.42, 0, 0.3, 0), (1.565, 1.44, 0, 0.1, 6), (1.53, 1.43, 0.055, 0.6, 2), (1.53, 1.43, 0.11, 0.2, 3), (1.52, 1.43, 0.165, 0.7, 4), (1.66, 1.36, 0, 0.9, 5), (1.42, 1.3, 0, 1.2, 1))):
        box('block', (0.055, 0.055, 0.055), (x, y, z), covers[c], 0.004, (0, 0, a))
    for i, (x, y, a, k, s) in enumerate(((1.62, 0.92, 0.25, 'rainbow', (0.297, 0.21)), (1.4, 0.82, -0.4, 'bird', (0.297, 0.21)), (1.95, 1.42, 0.9, 'star', (0.21, 0.297)))):
        put(sheet('page', *s, picture('page', *s, d[k], seed=i + 20), 0.008, i + 3), (x, y, 0.002 + 0.002 * i), 'flat', a)
    wax = [material('crayon', c, 0.5) for c in (RED, BLUE, GREEN, SUN, PINK, ORANGE, SKY)]
    for i in range(12):
        x, y, a = 1.42 + r.random() * 0.45, 0.72 + r.random() * 0.4, r.random() * 6
        o = lathe('crayon', [(0, 0), (0.0055, 0), (0.0055, 0.06), (0.002, 0.075), (0, 0.075)], (x, y, 0.012), wax[i % 7], 12); o.rotation_euler = (PI / 2, 0, a)


def bedside():
    """Slippers kicked off, scraps where they fell."""
    felt = scanned('caban', 0.2, tint=(0.95, 0.27, 0.2), sat=0.9, val=1.3); fleece = scanned('curly_teddy_natural', 0.12, tint=(0.9, 0.85, 0.75), sat=0.3, val=1.2, bump=2)
    for x, y, a in ((-1.98, 0.4, 0.3), (-1.8, 0.3, -0.75)):
        c, q = math.cos(a), math.sin(a)
        at = lambda u, z, w=0.0: (x - q * u + c * w, y + c * u + q * w, z)
        sweep('slipper sole', [at(-0.108, 0.009), at(-0.05, 0.009), at(0.03, 0.009), at(0.105, 0.009)], [0.032, 0.046, 0.042, 0.036], fleece, 24, 0.17)
        sweep('slipper', [at(-0.106, 0.026), at(-0.05, 0.032), at(0.02, 0.036)], [0.029, 0.043, 0.044], felt, 24, 0.75)
        sweep('slipper trim', [at(0.022, 0.012, -0.043), at(0.02, 0.045, -0.035), at(0.016, 0.066, 0), at(0.02, 0.045, 0.035), at(0.022, 0.012, 0.043)], [0.009, 0.011, 0.012, 0.011, 0.009], fleece, 12, 1, 4, 0.2)
        blob('slipper bobble', at(-0.06, 0.07), (0.016, 0.016, 0.015), fleece, 0.3)
    # A picture book, left open on its face-up side
    d = drawings()
    M = Matrix.Translation((-0.98, 0.17, 0)) @ Matrix.Rotation(0.22, 4, 'Z')
    cover = material('cover', (0.62, 0.08, 0.05), 0.5); page = material('pages', (0.84, 0.77, 0.62), 0.9)
    for k, name in ((-1, 'two'), (1, 'tree')):
        box('book', (0.225, 0.31, 0.004), (0, 0, 0), cover, 0.001).matrix_world = M @ Matrix.Translation((k * 0.113, 0, 0.001))
        N, w, v = 12, 0.21, []
        swell = lambda u: 0.006 + 0.02 * math.sin(PI * min(1, u * 1.15 + 0.12)) ** 0.8 * (1 - 0.35 * u)
        for z0 in (0, 1):
            for j in (-1, 1):
                v += [(k * w * i / N, j * 0.1485, swell(i / N) if z0 else 0.004) for i in range(N + 1)]
        q, f = N + 1, []
        for i in range(N):
            f += [(i, 2 * q + i, 2 * q + i + 1, i + 1), (q + i, q + i + 1, 3 * q + i + 1, 3 * q + i)]
        f.append((N, 2 * q + N, 3 * q + N, q + N))
        mesh('pages', v, f, page).matrix_world = M
        o = mesh('page', v[2 * q:], [(i, i + 1, q + i + 1, q + i) for i in range(N)], picture('page', 0.21, 0.297, d[name], (0.84, 0.77, 0.62), seed=k + 41, uv=True), True); o.matrix_world = M @ Matrix.Translation((0, 0, 0.0006))
        uv = o.data.uv_layers.new()
        for lo in o.data.loops:
            i, j = lo.vertex_index % q, lo.vertex_index // q
            uv.data[lo.index].uv = (i / N if k > 0 else 1 - i / N, j)
    for i, (x, y, a, k, s) in enumerate(((-1.5, 0.21, 0.28, 'rainbow', (0.297, 0.21)), (-0.71, 0.27, -0.85, 'star', (0.21, 0.297)))):
        put(sheet('page', *s, picture('page', *s, d[k], seed=i + 50), 0.012, i + 13), (x, y, 0.003), 'flat', a)
    r = random.Random(21)
    for i in range(11):
        x, y = r.uniform(-0.25, 0.45), r.uniform(0.62, 0.85)
        box('scrap', (r.uniform(0.03, 0.12), 0.02, 0.001), (x, y, 0.001 + 0.0006 * i), CHAIN()[i % 5], 0, (0, 0, r.random() * 3))


def star_projector(at):
    """A plastic dome that throws a sky on the ceiling."""
    x, y, z = at
    body = material('projector', (0.05, 0.09, 0.2), 0.25, Coat_Weight=0.6)
    lathe('projector', [(0, 0), (0.07, 0), (0.078, 0.012), (0.074, 0.05), (0.066, 0.06), (0.06, 0.06), (0.055, 0.045), (0, 0.045)], at, body, 48)
    lathe('dome', [(0.057, 0.055), (0.05, 0.08), (0.032, 0.1), (0, 0.109)], at, glow('dome', (0.25, 0.5, 1.0), 2.2), 40).lightgroup = group('stars')
    o = lamp('stars', (x, y, z + 0.125), 11, (0.62, 0.8, 1.0), 0.004)
    t = o.data; t.use_nodes = True
    n, l = t.node_tree.nodes, t.node_tree.links
    n.clear()
    out, em, geo = n.new('ShaderNodeOutputLight'), n.new('ShaderNodeEmission'), n.new('ShaderNodeNewGeometry')
    vor, ramp, size, no, haze, add, tint = n.new('ShaderNodeTexVoronoi'), n.new('ShaderNodeMapRange'), n.new('ShaderNodeSeparateColor'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeMapRange'), n.new('ShaderNodeMath'), n.new('ShaderNodeMix')
    vor.inputs['Scale'].default_value = 13
    ramp.inputs['From Min'].default_value, ramp.inputs['From Max'].default_value, ramp.inputs['To Min'].default_value, ramp.inputs['To Max'].default_value = 0.19, 0.13, 0, 90
    no.inputs['Scale'].default_value, no.inputs['Detail'].default_value = 1.8, 5
    haze.inputs['From Min'].default_value, haze.inputs['From Max'].default_value, haze.inputs['To Min'].default_value, haze.inputs['To Max'].default_value = 0.36, 0.7, 2, 20
    tint.data_type = 'RGBA'; tint.inputs['A'].default_value, tint.inputs['B'].default_value = (0.16, 0.34, 1.0, 1), (0.95, 0.95, 1.0, 1)
    pick = n.new('ShaderNodeMath'); pick.operation = 'GREATER_THAN'; pick.inputs[1].default_value = 1
    # Little of it goes sideways, so the walls and the furniture keep their own colours
    up, high, mul = n.new('ShaderNodeSeparateXYZ'), n.new('ShaderNodeMapRange'), n.new('ShaderNodeMath')
    high.inputs['From Min'].default_value, high.inputs['From Max'].default_value, high.inputs['To Min'].default_value = 0.52, 0.8, 0.02
    mul.operation = 'MULTIPLY'
    # and no stars below the picture rail, where they would only look like snow
    gate, sky = n.new('ShaderNodeMapRange'), n.new('ShaderNodeMath'); sky.operation = 'MULTIPLY'
    gate.inputs['From Min'].default_value, gate.inputs['From Max'].default_value = 0.68, 0.82
    l.new(up.outputs[2], gate.inputs['Value']); l.new(ramp.outputs[0], sky.inputs[0]); l.new(gate.outputs[0], sky.inputs[1])
    l.new(geo.outputs['Incoming'], up.inputs[0]); l.new(up.outputs[2], high.inputs['Value']); l.new(haze.outputs[0], mul.inputs[0]); l.new(high.outputs[0], mul.inputs[1]); l.new(mul.outputs[0], add.inputs[1])
    for a, b in ((geo.outputs['Incoming'], vor.inputs['Vector']), (vor.outputs['Distance'], ramp.inputs['Value']), (geo.outputs['Incoming'], no.inputs['Vector']), (no.outputs[0], haze.inputs['Value']), (sky.outputs[0], add.inputs[0]),
                 (add.outputs[0], em.inputs['Strength']), (sky.outputs[0], pick.inputs[0]), (pick.outputs[0], tint.inputs['Factor']), (tint.outputs['Result'], em.inputs['Color']), (em.outputs[0], out.inputs['Surface'])):
        l.new(a, b)
