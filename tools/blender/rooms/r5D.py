"""5D: brown on brown and nothing out of line. The upright is off the wall with its front panel out, so the works show."""
import math, random
from lib import *
from kit import *

CAMERA = dict(at=(0.25, -4.7, 1.62), look=(-0.02, 2.2, 1.2), lens=33)
RAIL = 1.46            # height of the panelling
PIANO = (-1.98, 2.35, math.radians(65))
rnd = random.Random(55)


def wood(tex='dark_wood', size=0.9, tint=(0.5, 0.34, 0.2), sat=0.72, val=1.55, gloss=-0.25, grain='x', bump=0.5):
    """Varnished timber. grain = the direction it runs: 'x', 'z' on faces that look along y, or 'zs' on faces that look along x."""
    m = scanned(tex, size, tint=tint, sat=sat, val=val, bump=bump, rough_add=gloss)
    mp = next(n for n in m.node_tree.nodes if n.type == 'MAPPING')
    mp.inputs['Rotation'].default_value = {'x': (0, 0, 0), 'z': (0, math.pi / 2, 0), 'zs': (math.pi / 2, 0, 0), 'y': (0, 0, math.pi / 2)}[grain]
    return m


class at:
    """Everything made inside `with at(place, turn):` is built round the origin, then moved there."""
    def __init__(self, loc, turn=0.0, tilt=(0, 0)):
        self.m = Matrix.Translation(loc) @ Euler((tilt[0], tilt[1], turn)).to_matrix().to_4x4()
    def __enter__(self):
        self.old = set(bpy.context.scene.objects)
    def __exit__(self, *_):
        for o in set(bpy.context.scene.objects) - self.old:
            o.matrix_world = self.m @ o.matrix_basis


def boxes(name, items, mat):
    """Many plain blocks as one mesh. items = (size, base centre)."""
    v, f = [], []
    for (w, d, h), (x, y, z) in items:
        n = len(v)
        v += [(x + i * w / 2, y + j * d / 2, z + k * h) for i in (-1, 1) for j in (-1, 1) for k in (0, 1)]
        f += [tuple(n + i for i in q) for q in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3))]
    return mesh(name, v, f, mat)


def picture(name, w, h, draw, loc, rot, rough=0.85, weave=None):
    m, _ = painted(name, w, h, draw, rough, weave)
    o = mesh(name, [(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], [(0, 1, 2, 3)], m)
    o.location, o.rotation_euler = loc, rot
    return o



def draped(name, width, path, mat, wave=0.005, folds=3.0, drop=0.0):
    """Cloth hung over something. path = (y, z) from the front hem, over the top, to the back hem; drop = how far one bottom corner hangs lower."""
    pts, v, f, nx = [], [], [], 28
    for (y0, z0), (y1, z1) in zip(path, path[1:]):
        n = max(1, round(math.hypot(y1 - y0, z1 - z0) / 0.012))
        pts += [(y0 + (y1 - y0) * k / n, z0 + (z1 - z0) * k / n) for k in range(n)]
    pts.append(path[-1])
    top = max(z for _, z in pts); low = top - min(z for _, z in pts)
    for y, z in pts:
        t = (top - z) / low
        for i in range(nx + 1):
            u = i / nx - 0.5
            v.append((u * width * (1 - 0.05 * t), y + wave * t * math.sin(u * folds * 6.283 + 0.9), z - (drop * (u + 0.5) + 0.004 * math.sin(u * 9)) * t))
    for j in range(len(pts) - 1):
        f += [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for i in range(nx)]
    o = mesh(name, v, f, mat, True)
    o.modifiers.new('t', 'SOLIDIFY').thickness = 0.003
    return o


def handled(m, spots, foot=True):
    """Grime on old paint: round the places a hand goes, and scuffs along the bottom. Points are (x, z) on the object itself."""
    n, l = m.node_tree.nodes, m.node_tree.links
    p = n['Principled BSDF']; base = p.inputs['Base Color'].links[0].from_socket
    co, xyz, no = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeSeparateXYZ'), n.new('ShaderNodeTexNoise')
    no.inputs['Scale'].default_value, no.inputs['Detail'].default_value = 26, 5
    l.new(co.outputs['Object'], xyz.inputs[0]); l.new(co.outputs['Object'], no.inputs['Vector'])
    def calc(op, a, b):
        q = n.new('ShaderNodeMath'); q.operation = op
        for k, w in enumerate((a, b)):
            if hasattr(w, 'links'): l.new(w, q.inputs[k])
            else: q.inputs[k].default_value = w
        return q.outputs[0]
    total = 0.0
    for x, z in spots:
        dx, dz = calc('DIVIDE', calc('SUBTRACT', xyz.outputs['X'], x), 0.055), calc('DIVIDE', calc('SUBTRACT', xyz.outputs['Z'], z), 0.075)
        g = calc('EXPONENT', calc('MULTIPLY', calc('ADD', calc('MULTIPLY', dx, dx), calc('MULTIPLY', dz, dz)), -1.0), 0)
        total = calc('ADD', g, total)
    if foot:
        total = calc('ADD', total, calc('EXPONENT', calc('MULTIPLY', xyz.outputs['Z'], -40.0), 0))
    amount = n.new('ShaderNodeMath'); amount.operation, amount.use_clamp = 'MULTIPLY', True
    l.new(total, amount.inputs[0]); l.new(calc('MULTIPLY', no.outputs[0], 1.5), amount.inputs[1])
    mix = n.new('ShaderNodeMix'); mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
    l.new(amount.outputs[0], mix.inputs['Factor']); l.new(base, mix.inputs['A']); mix.inputs['B'].default_value = (0.5, 0.4, 0.28, 1)
    l.new(mix.outputs['Result'], p.inputs['Base Color'])
    return m


def walls():
    dark = wood()
    shell(wall=(0.42, 0.27, 0.12), trim=(0.3, 0.2, 0.1), ceiling=(0.74, 0.55, 0.32), wainscot=False)
    for o in list(bpy.context.scene.objects):
        if o.name.split('.')[0] == 'trim':
            o.data.materials.clear(); o.data.materials.append(dark)

    def stripes(width):
        def draw(x, y, np):
            X, Y = x * width, y * (H - RAIL)
            g = np.random.default_rng(8)
            u = (X % 0.17) / 0.17
            pale, deep, line = (np.array(c) for c in ((0.44, 0.27, 0.095), (0.2, 0.105, 0.04), (0.62, 0.42, 0.17)))
            c = np.where((u < 0.5)[..., None], pale, deep) * 1.0
            c[(np.abs(u - 0.06) < 0.017) | (np.abs(u - 0.44) < 0.017)] = deep * 1.25
            c[(np.abs(u - 0.75) < 0.03)] = line * 0.62
            # a small lozenge up the dark stripe
            d = np.abs(u - 0.75) * 0.17 + np.abs((Y % 0.13) - 0.065) * 0.6
            c[d < 0.017] = line
            old = 0.88 + 0.12 * np.sin(X * 2.3 + 1.1) * np.sin(Y * 2.1) - 0.2 * np.clip((Y - 0.95) / 0.5, 0, 1)  # years of pipe smoke, higher up
            t = (old + 0.05 * g.random(x.shape))[..., None]
            return [(c * t)[..., i] for i in range(3)]
        return draw
    zc = (RAIL + H) / 2
    picture('paper', W, H - RAIL, stripes(W), (0, D - 0.003, zc), (math.pi / 2, 0, 0), 0.62)
    for s in (-1, 1):
        picture('paper', D, H - RAIL, stripes(D), (s * (W / 2 - 0.003), D / 2, zc), (math.pi / 2, 0, -s * math.pi / 2), 0.62)

    # Panelling: boards, frames and fielded panels up to the plate rail
    up, ups = wood(grain='z', tint=(0.44, 0.29, 0.17)), wood(grain='zs', tint=(0.44, 0.29, 0.17))
    box('boards', (W, 0.012, RAIL), (0, D - 0.006, 0), up, 0)
    for s in (-1, 1):
        box('boards', (0.012, D, RAIL), (s * (W / 2 - 0.006), D / 2, 0), ups, 0)
    def panels(length, put, m):
        n = round(length / 0.52); w = length / n
        for i in range(n + 1):
            put(-length / 2 + i * w, 0.17, (0.085, 0.02, RAIL - 0.17), m, 0.004)
        for z, h in ((0.17, 0.09), (0.93, 0.08), (RAIL - 0.1, 0.1)):
            put(0, z, (length, 0.021, h), dark, 0.004)
        for i in range(n):
            for z0, z1 in ((0.29, 0.9), (1.04, RAIL - 0.13)):
                put(-length / 2 + (i + 0.5) * w, z0 + 0.03, (w - 0.17, 0.016, z1 - z0 - 0.06), m, 0.012)
        for a, b in ((-W / 2, 0.15), (1.21, W / 2)) if length == W else ((-length / 2, length / 2),):  # the rail stops at the door
            put((a + b) / 2, RAIL - 0.012, (b - a, 0.075, 0.022), dark, 0.006)
            put((a + b) / 2, RAIL - 0.04, (b - a, 0.045, 0.028), dark, 0.008)
    panels(W, lambda u, z, s, m, b: box('panel', s, (u, D - 0.012 - s[1] / 2, z), m, b), up)
    for q in (-1, 1):
        panels(D, lambda u, z, s, m, b: box('panel', (s[1], s[0], s[2]), (q * (W / 2 - 0.012 - s[1] / 2), D / 2 + u, z), m, b), ups)

    # Fitted carpet, vacuumed this afternoon in straight lines
    def carpet(x, y, np):
        X, Y = x * W, y * D
        g = np.random.default_rng(2)
        n, soft = g.random(x.shape), sum(np.sin(X * a + Y * b + p) for a, b, p in ((3.1, 2.2, 0), (5.7, -3.9, 1), (9.1, 7.7, 2))) / 3
        k = (X + 0.035 * np.sin(Y * 1.7 + 1.3 * np.floor(X / 0.48)) + 0.012 * np.sin(Y * 5.3 + X * 2) + 0.1) / 0.24
        nap = np.tanh(np.sin(np.pi * k) * 3) * 0.5 + 0.5
        c = np.ones(x.shape + (3,)) * (0.185, 0.088, 0.03)
        a, b = (X / 0.115) % 1 - 0.5, (Y / 0.115 + 0.5 * (np.floor(X / 0.115) % 2)) % 1 - 0.5
        c[np.abs(a) + np.abs(b) < 0.17] = (0.33, 0.17, 0.05)
        c[np.abs(np.abs(a) + np.abs(b) - 0.27) < 0.035] = (0.085, 0.036, 0.013)
        t = ((0.8 + 0.32 * nap) * (0.8 + 0.4 * n) * (1 + 0.06 * soft))[..., None]
        return [(c * t)[..., i] for i in range(3)]
    picture('carpet', W, D, carpet, (0, D / 2, 0.004), (0, 0, 0), 0.97, 420).data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Sheen Weight'].default_value = 0.06


def dented_ceiling():
    """The ceiling as one sheet, marked over the corner by the piano."""
    old = next(o for o in bpy.context.scene.objects if o.name.split('.')[0] == 'ceiling')
    plaster = old.data.materials[0]
    old.location.z += 0.06
    x0, x1, y0, y1 = -2.05, -0.2, 1.5, 3.8
    marks = []
    r = random.Random(12)
    stray = [(-1.86, 1.86), (-0.42, 3.42), (-0.36, 2.06), (-1.72, 3.5)]
    while len(marks) < 24:
        a, q = r.uniform(0, 2 * math.pi), abs(r.gauss(0, 0.62))
        x, y = stray[len(marks)] if len(marks) < len(stray) else (-1.08 + 0.72 * q * math.cos(a), 2.6 + 1.1 * q * math.sin(a))
        mr = r.uniform(0.022, 0.044)
        if x0 + 0.12 < x < x1 - 0.12 and y0 + 0.14 < y < y1 - 0.14 and math.hypot(x + 1.02, (y - 2.62) * 0.6) > 0.15 and all(math.hypot(x - m[0], (y - m[1]) * 0.6) > 0.14 for m in marks):
            marks.append((x, y, mr, r.uniform(0.02, 0.03)))
    fell = [(-1.02, 2.62, 0.06)]  # where the plaster has come away
    import numpy as np
    nx, ny = 620, 700
    X, Y = np.meshgrid(np.linspace(x0, x1, nx + 1), np.linspace(y0, y1, ny + 1))
    rough = 0.006 * np.sin(X * 210 + 3 * np.sin(Y * 90)) + 0.006 * np.sin(Y * 190 + 2 * np.sin(X * 120))
    Z, kind = np.zeros_like(X), np.zeros(X.shape, 'i4')
    for mx, my, mr, md in marks:
        q = np.hypot(X - mx, (Y - my) / 2) / mr + rough * 5
        Z = np.where(q < 1, np.maximum(Z, md * (1 - np.clip(q, 0, 1) ** 3)), np.where(q < 1.6, Z - 0.005 * np.sin((np.clip(q, 1, 1.6) - 1) / 0.6 * np.pi), Z))
        kind[(q < 1.17) & (kind == 0)] = 1; kind[q < 0.9] = 2
    wander = 0.02 * np.sin(X * 47) + 0.02 * np.sin(Y * 39 + X * 20) + 0.012 * np.sin(Y * 91) + rough
    e = np.min([np.hypot(X - a, Y - b) - c for a, b, c in fell], axis=0) + wander
    Z = np.where(e < 0, 0.024, np.where(e < 0.025, Z + 0.006, Z))
    kind[e < 0.025] = 1; kind[e < 0] = 2
    Z[[0, -1]] = 0; Z[:, [0, -1]] = 0
    v = np.dstack([X, Y, H + Z]).reshape(-1, 3).tolist()
    q = (np.arange(ny)[:, None] * (nx + 1) + np.arange(nx)).ravel()
    f = np.stack([q, q + nx + 1, q + nx + 2, q + 1], 1).tolist()
    idx = np.maximum(kind[:-1, :-1], kind[1:, 1:]).ravel().tolist()
    n = len(v)
    v += [(x, y, H) for y in (0, y0, y1, D) for x in (-W / 2, x0, x1, W / 2)]
    for j in range(3):
        for i in range(3):
            if (i, j) != (1, 1):
                q = n + j * 4 + i
                f.append((q, q + 4, q + 5, q + 1)); idx.append(0)
    chalk = scanned('beige_wall_001', 0.6, tint=(0.85, 0.76, 0.6), sat=0.15, val=1.25, bump=2.0)
    grey = scanned('beige_wall_001', 0.5, tint=(0.16, 0.13, 0.1), sat=0.3, bump=1.5)
    o = mesh('ceiling sheet', v, f, plaster)
    o.data.materials.append(chalk); o.data.materials.append(grey)
    o.data.polygons.foreach_set('material_index', idx)
    lath = wood(tint=(1.0, 0.75, 0.5), gloss=0.3, val=1.3)
    items = [((0.2, 0.028, 0.006), (-1.02, 2.546 + k * 0.037, H + 0.017)) for k in range(5)]
    boxes('laths', items, lath)
    crack = material('crack', (0.05, 0.035, 0.022), 0.9)
    for a0, L, sx, sy in ((0.9, 0.34, -0.9, 2.62), (2.2, 0.4, -1.18, 2.82), (4.0, 0.36, -1.1, 2.52), (5.0, 0.42, -0.9, 2.44)):
        x, y, a, pts = sx, sy, a0, []
        for k in range(12):
            pts.append((x, y, H - 0.0005)); a += r.uniform(-0.5, 0.5) * 0.8; a += (a0 - a) * 0.3
            x += math.cos(a) * L / 12; y += math.sin(a) * L / 12
        tube('crack', pts, 0.0014, crack)


def piano():
    """Local axes: x along the keys, the player at -y."""
    lac = scanned('lacquered_cherry_wood', 1.2, tint=(1.0, 0.5, 0.3), sat=1.0, val=3.6, bump=0.3, rough_add=-0.12)
    raw = wood('black_walnut_veneer_01', 0.5, (0.75, 0.55, 0.36), 0.9, 0.9, 0.0)
    ebony, ivory = material('ebony', (0.012, 0.01, 0.009), 0.28), material('ivory', (0.74, 0.66, 0.5), 0.25, Coat_Weight=0.4)
    gilt, brass, steel = material('iron frame', (0.62, 0.38, 0.12), 0.38, 0.85), material('brass', (0.72, 0.47, 0.16), 0.24, 1.0), material('steel', (0.55, 0.55, 0.56), 0.22, 1.0)
    felt, red = material('hammer felt', (0.78, 0.74, 0.64), 0.95), material('red felt', (0.5, 0.02, 0.018), 0.95)
    with at((PIANO[0], PIANO[1], 0), PIANO[2]):
        for s in (-1, 1):
            box('piano side', (0.045, 0.34, 1.22), (s * 0.72, 0.13, 0), lac, 0.006)
            box('piano arm', (0.045, 0.31, 0.12), (s * 0.72, -0.175, 0.665), lac, 0.022)
            box('key block', (0.055, 0.2, 0.075), (s * 0.672, -0.2, 0.69), lac, 0.01)
            lathe('leg', [(0.0, 0), (0.028, 0), (0.028, 0.04), (0.022, 0.06), (0.03, 0.1), (0.024, 0.2), (0.034, 0.42), (0.036, 0.46), (0.026, 0.49), (0.04, 0.53), (0.04, 0.6)], (s * 0.67, -0.27, 0.04), lac, 28)
            box('toe', (0.07, 0.4, 0.06), (s * 0.7, -0.14, 0.025), lac, 0.014)
        box('piano back', (1.4, 0.03, 1.2), (0, 0.285, 0), raw, 0)
        box('key bed', (1.48, 0.42, 0.055), (0, -0.11, 0.61), lac, 0.008)
        box('key slip', (1.4, 0.022, 0.05), (0, -0.308, 0.662), lac, 0.006)
        box('bottom door', (1.39, 0.022, 0.46), (0, -0.02, 0.13), lac, 0.004)
        for x in (-0.45, 0.45):
            box('bottom field', (0.42, 0.014, 0.32), (x, -0.036, 0.2), lac, 0.007)
        box('plinth', (1.4, 0.05, 0.13), (0, -0.035, 0.0), lac, 0.008)
        for x in (-0.06, 0.06):
            tube('pedal', [(x, -0.04, 0.075), (x, -0.1, 0.07), (x, -0.15, 0.055)], 0.011, brass)
        box('lid', (1.55, 0.42, 0.03), (0, 0.1, 1.22), lac, 0.011)
        # keys
        kw, x0 = 1.23 / 52, -0.615
        boxes('naturals', [((kw - 0.0012, 0.15, 0.022), (x0 + (i + 0.5) * kw, -0.22, 0.708)) for i in range(52)], ivory)
        boxes('sharps', [((0.0115, 0.095, 0.013), (x0 + (i + 1) * kw, -0.19, 0.73)) for i in range(51) if (i + 5) % 7 not in (1, 4)], ebony)
        box('name felt', (1.25, 0.006, 0.006), (0, -0.138, 0.731), red, 0)
        # the fall stands open, with the maker's name in gold
        box('fall', (1.32, 0.016, 0.15), (0, -0.115, 0.745), lac, 0.005, (-0.12, 0, 0))
        q = bpy.data.curves.new('maker', 'FONT'); q.body, q.size, q.align_x, q.extrude = 'Harbottle & Sons', 0.045, 'CENTER', 0.0003
        q.materials.append(brass)
        o = link(bpy.data.objects.new('maker', q)); o.location, o.rotation_euler = (0, -0.1275, 0.8), (math.pi / 2 - 0.12, 0, 0)
        # the works
        box('frame', (1.38, 0.03, 0.64), (0, 0.16, 0.58), gilt, 0.004)
        for x in (-0.36, 0.02, 0.4):
            box('frame bar', (0.026, 0.05, 0.6), (x, 0.135, 0.6), gilt, 0.008)
        box('pin block', (1.38, 0.02, 0.1), (0, 0.142, 1.115), gilt, 0.006)
        pins, strings = [], []
        for i in range(84):
            x = -0.66 + i * 1.32 / 83
            strings += [((0.0016 if i < 26 else 0.0009, 0.0012, 0.5), (x + d, 0.118, 0.64)) for d in ((0,) if i < 26 else (-0.003, 0.003))]
            pins += [((0.005, 0.04, 0.005), (x + d, 0.12, 1.135 + 0.02 * (i % 3) + e)) for d, e in ((-0.003, 0), (0.003, 0.008))]
        boxes('strings', strings, steel); boxes('pins', pins, steel)
        box('hammer rail', (1.36, 0.035, 0.03), (0, -0.02, 0.945), raw, 0.004)
        box('rest rail', (1.36, 0.018, 0.024), (0, -0.045, 1.035), raw, 0.004)
        v, f, sh, dm, wp = [], [], [], [], []
        for i in range(88):
            x, h = -0.655 + i * 1.31 / 87, 0.034 - 0.012 * i / 87
            if i in (22, 45, 62):  # breaks where the frame bars run
                continue
            z, n = 1.06 + 0.012 * i / 87, len(v)
            pr = [(-0.022, -h * 0.5), (0.01, -h * 0.55), (0.036, -h * 0.12), (0.036, h * 0.12), (0.01, h * 0.55), (-0.022, h * 0.5)]
            v += [(x + s * 0.0052, y + 0.0, z + q) for s in (-1, 1) for y, q in pr]
            f += [tuple(n + k for k in range(5, -1, -1)), tuple(n + 6 + k for k in range(6))] + [(n + k, n + (k + 1) % 6, n + 6 + (k + 1) % 6, n + 6 + k) for k in range(6)]
            sh.append(((0.0035, 0.0035, 0.11), (x, -0.02, 0.965)))
            sh.append(((0.008, 0.02, 0.028), (x, -0.028, 1.045)))
            if i < 70: dm.append(((0.009, 0.014, 0.034), (x, 0.095, 0.985)))
            wp.append(((0.007, 0.05, 0.07), (x, 0.0, 0.86)))
        mesh('hammers', v, f, felt); boxes('shanks', sh, raw); boxes('dampers', dm, felt); boxes('levers', wp, raw)
        # a strip of felt threaded through the strings, as tuners do
        t, w = [], []
        for k in range(121):
            x = -0.3 + 0.86 * k / 120
            y = 0.108 + 0.012 * math.sin(k * 1.4)
            t += [(x, y, 1.085), (x, y, 1.112)]
        mesh('strip', t, [(2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1) for k in range(120)], red, True)
        tube('strip end', [(0.56, 0.1, 1.1), (0.6, 0.02, 1.08), (0.61, -0.05, 1.0), (0.6, -0.06, 0.9)], 0.006, red)
        # tuning lever laid on the keys
        tube('lever', [(-0.06, -0.24, 0.745), (0.08, -0.215, 0.75), (0.14, -0.205, 0.75)], 0.0055, steel)
        with at((0.14, -0.205, 0.75), 0.18, (0, math.pi / 2)):
            lathe('lever grip', [(0, 0), (0.008, 0), (0.013, 0.02), (0.015, 0.07), (0.011, 0.12), (0, 0.128)], (0, 0, 0), material('grip', (0.2, 0.07, 0.025), 0.3), 24)
        tube('lever head', [(-0.06, -0.24, 0.732), (-0.06, -0.24, 0.775)], 0.009, steel)
        # on the lid: metronome, jar of forks, candlestick, folded cloth
        box('runner', (0.5, 0.26, 0.004), (-0.4, 0.06, 1.25), scanned('cotton_jersey', 0.4, tint=(0.34, 0.05, 0.03), bump=0.6), 0.001)
        metronome((-0.52, 0.09, 1.254), 0.24, 0.1)
        glass = material('pane jar', (0.85, 0.95, 0.9), 0.03, Transmission_Weight=1.0, IOR=1.45)
        lathe('jar', [(0, 0.004), (0.043, 0.004), (0.045, 0.02), (0.045, 0.11), (0.04, 0.125), (0.042, 0.135), (0.0395, 0.135), (0.037, 0.125), (0.042, 0.11), (0.042, 0.02), (0.04, 0.008), (0, 0.008)], (-0.27, 0.05, 1.254), glass, 40)
        fork = material('fork steel', (0.82, 0.8, 0.76), 0.35, 1.0)
        for dx, dy, L, lean in ((-0.012, 0.014, 0.2, -0.2), (0.0, -0.002, 0.17, 0.03), (0.012, -0.016, 0.15, 0.25)):
            c, q = math.cos(-0.83), math.sin(-0.83)
            with at((-0.27 - 0.6 * lean * 0.07 * c - dy * q, 0.05 - 0.6 * lean * 0.07 * q + dy * c, 1.27), -0.83 + dx * 8, (0.03, lean)):
                tube('fork', [(0, 0, 0), (0, 0, 0.05)], 0.0045, fork)
                tube('fork', [(-0.013, 0, 0.05 + L), (-0.013, 0, 0.074), (-0.008, 0, 0.057), (0, 0, 0.051), (0.008, 0, 0.057), (0.013, 0, 0.074), (0.013, 0, 0.05 + L)], 0.0045, fork)
        lathe('stick', [(0, 0), (0.052, 0), (0.055, 0.008), (0.03, 0.014), (0.012, 0.022), (0.009, 0.05), (0.016, 0.06), (0.009, 0.07), (0.011, 0.1), (0.02, 0.108), (0.02, 0.114), (0.012, 0.116)], (0.66, 0.12, 1.25), brass, 40)
        box('matches', (0.055, 0.036, 0.016), (0.6, -0.04, 1.25), material('matchbox', (0.5, 0.3, 0.06), 0.7), 0.001, (0, 0, 0.12))
        candle('candle', (0.66, 0.12, 1.36), 0.13, 17)
        # brass strip lamp over the works, on the same switch as the desk
        lathe('lamp foot', [(0, 0), (0.06, 0), (0.062, 0.012), (0.02, 0.02), (0.008, 0.03)], (-0.02, 0.15, 1.25), brass, 36)
        tube('lamp arm', [(-0.02, 0.15, 1.27), (-0.02, 0.14, 1.42), (-0.02, 0.05, 1.475), (-0.02, -0.13, 1.43)], 0.0065, brass)
        v, f = [], []
        for i in range(2):
            for k in range(15):
                a = math.radians(-25 + 200 * k / 14)
                v.append((-0.02 + (i - 0.5) * 0.28, -0.14 + 0.036 * math.cos(a), 1.395 + 0.036 * math.sin(a)))
        f = [(k, k + 1, k + 16, k + 15) for k in range(14)]
        mesh('strip shade', v, f, brass, True).modifiers.new('t', 'SOLIDIFY').thickness = 0.002
        o = tube('strip bulb', [(-0.12, -0.14, 1.39), (0.08, -0.14, 1.39)], 0.008, glow('strip bulb', kelvin(2700), 3))
        bpy.context.view_layer.update()
        me = bpy.data.meshes.new_from_object(o); bpy.data.objects.remove(o)
        link(bpy.data.objects.new('strip bulb', me)).lightgroup = group('banker')
        lamp('banker:works', (-0.02, -0.17, 1.35), 42, kelvin(2700), 0.03).visible_camera = False
    # what gets past the strip lamp and up to the ceiling
    up = (Vector((-1.35, 2.35, H)) - Vector((-2.15, 1.5, 2.0))).to_track_quat('-Z', 'Y').to_euler()
    lamp('banker:up', (-2.15, 1.5, 2.0), 32, kelvin(2700), 0.03, kind='SPOT', rot=up, spot=(math.radians(150), 0.9)).visible_camera = False
    # stool
    n = (math.sin(PIANO[2]), -math.cos(PIANO[2]))
    sx, sy = PIANO[0] + n[0] * 0.99, PIANO[1] + n[1] * 0.99
    hide = scanned('brown_leather', 0.5, tint=(0.35, 0.2, 0.12), val=0.9, bump=1.0)
    lathe('stool seat', [(0, 0.42), (0.1, 0.422), (0.16, 0.415), (0.178, 0.4), (0.175, 0.38), (0.165, 0.372)], (sx, sy, 0), hide, 56)
    lathe('stool ring', [(0.165, 0.34), (0.172, 0.345), (0.172, 0.37), (0.165, 0.375), (0, 0.375)], (sx, sy, 0), lac, 56)
    lathe('stool screw', [(0.018, 0.2), (0.018, 0.345)], (sx, sy, 0), steel, 20)
    lathe('stool post', [(0, 0.1), (0.03, 0.1), (0.045, 0.13), (0.028, 0.17), (0.04, 0.22), (0.045, 0.25), (0.02, 0.26)], (sx, sy, 0), lac, 28)
    for k in range(3):
        a = k * 2.094 + 0.5
        c, s = math.cos(a), math.sin(a)
        tube('stool foot', [(sx + 0.02 * c, sy + 0.02 * s, 0.17), (sx + 0.1 * c, sy + 0.1 * s, 0.15), (sx + 0.17 * c, sy + 0.17 * s, 0.05), (sx + 0.2 * c, sy + 0.2 * s, 0.018)], 0.016, lac)
    return lac, raw, brass, steel


def metronome(p, h=0.22, swing=0.0, tint=(0.42, 0.24, 0.13)):
    s = h / 0.22
    m, face = wood(tint=tint, size=0.4, gloss=-0.3), material('dial', (0.7, 0.55, 0.3), 0.4)
    def slab(name, z0, z1, a0, a1, b0, b1, mat, y=0):
        v = [(i * (a0, a1)[k], y + j * (b0, b1)[k], (z0, z1)[k]) for i in (-1, 1) for j in (-1, 1) for k in (0, 1)]
        o = mesh(name, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat)
        o.location, o.scale = p, (s, s, s)
        b = o.modifiers.new('b', 'BEVEL'); b.width, b.segments = 0.003, 2
        return o
    slab('metronome', 0, 0.02, 0.064, 0.064, 0.064, 0.064, m)
    slab('metronome', 0.02, 0.21, 0.056, 0.024, 0.056, 0.024, m)
    slab('metronome', 0.21, 0.22, 0.027, 0.014, 0.027, 0.014, m)
    slab('metronome dial', 0.055, 0.185, 0.014, 0.011, 0.05, 0.0265, face, -0.0015)
    b = material('rod', (0.75, 0.72, 0.65), 0.2, 1.0)
    o = tube('rod', [(0, 0, 0), (0, 0, 0.145)], 0.0022, b)
    o.location, o.rotation_euler, o.scale = (p[0], p[1] - 0.054 * s, p[2] + 0.05 * s), (-0.17, swing, 0), (s, s, s)
    o = box('weight', (0.02, 0.008, 0.016), (0, 0, 0), b, 0.002)
    o.location, o.scale = (p[0] + 0.1 * s * math.sin(swing), p[1] - 0.038 * s, p[2] + 0.145 * s), (s, s, s)


def desk(brass):
    x, y, w, d, h = 1.72, 1.62, 1.36, 0.62, 0.77
    m = wood(tint=(0.4, 0.29, 0.16), sat=0.5)
    front = wood(grain='z', tint=(0.6, 0.38, 0.2), val=2.4, gloss=-0.45)
    side = wood(grain='zs', tint=(0.6, 0.38, 0.2), val=2.4, gloss=-0.45)
    box('desk top', (w, d, 0.035), (x, y, h - 0.035), m, 0.009)
    box('desk edge', (w - 0.05, d - 0.05, 0.02), (x, y, h - 0.055), m, 0.006)
    box('writing leather', (w - 0.16, d - 0.14, 0.003), (x, y, h), scanned('brown_leather', 0.6, tint=(0.045, 0.1, 0.055), sat=0.3, bump=0.7), 0.001)
    for q in (-1, 1):
        cx = x + q * (w / 2 - 0.24)
        box('pedestal', (0.4, d - 0.09, h - 0.14), (cx, y, 0.085), side, 0.004)
        box('pedestal foot', (0.43, d - 0.06, 0.085), (cx, y, 0), m, 0.01)
        for z, hh in ((0.13, 0.24), (0.41, 0.24)):
            box('front panel', (0.29, 0.014, hh), (cx, y - d / 2 + 0.041, z), front, 0.012)
    box('modesty', (w - 0.86, 0.02, 0.5), (x, y - d / 2 + 0.09, 0.2), front, 0.003)
    box('modesty field', (w - 0.98, 0.014, 0.36), (x, y - d / 2 + 0.076, 0.27), front, 0.01)
    slot = material('keyhole', (0.008, 0.006, 0.005), 0.9)
    for q in (-1, 1):
        cx = x + q * (w / 2 - 0.24)
        box('kick strip', (0.434, 0.004, 0.03), (cx, y - d / 2 + 0.028, 0.03), brass, 0.001)
        o = lathe('keyhole plate', [(0, 0.003), (0.015, 0.003), (0.019, 0.0015), (0.02, 0)], (cx, y - d / 2 + 0.034, 0.53), brass, 32)
        o.rotation_euler, o.scale = (math.pi / 2, 0, 0), (1, 1.6, 1)
        lathe('keyhole', [(0.0045, 0), (0.0045, 0.0006), (0, 0.0006)], (cx, y - d / 2 + 0.0308, 0.536), slot, 16).rotation_euler = (math.pi / 2, 0, 0)
        box('keyhole', (0.004, 0.0008, 0.016), (cx, y - d / 2 + 0.0306, 0.518), slot, 0)

    paper, ink, cream = material('sheet', (0.78, 0.73, 0.62), 0.8), material('ink', (0.01, 0.012, 0.03), 0.15), material('china', (0.75, 0.72, 0.64), 0.15, Coat_Weight=0.6)
    def letter(x, y, np):
        c = np.ones(x.shape + (3,)) * (0.62, 0.57, 0.46)
        Y = (1 - y) * 0.297; X = x * 0.21
        row, k = np.floor((Y - 0.055) / 0.0165), ((Y - 0.055) % 0.0165) / 0.0165
        wob = np.sin(X * 900 + row * 5) * 0.12 + np.sin(X * 2300 + row * 9) * 0.1
        gap = np.sin(X * 330 + row * 17) + np.sin(X * 170 + row * 7) > -1.25
        c[(np.abs(k - 0.5 - wob) < 0.17) & gap & (row >= 0) & (row < 10) & ((row < 9) | (X < 0.11)) & (X > 0.022) & (X < 0.19)] = (0.03, 0.035, 0.09)
        c[(np.abs(Y - 0.03) < 0.003) & (X > 0.12) & (X < 0.19)] = (0.03, 0.035, 0.09)
        return [c[..., i] for i in range(3)]
    box('blotter', (0.46, 0.34, 0.006), (x + 0.03, y + 0.09, h + 0.003), material('blotter', (0.03, 0.05, 0.035), 0.95), 0.002)
    v, n = [], 24  # the top of the page still curls from the envelope
    for j in range(n + 1):
        t = j / n
        v += [(i * 0.105, (0.5 - t) * 0.297, 0.004 + 0.065 * t ** 1.4) for i in (-1, 1)]
    mesh('letter', v, [(2 * j, 2 * j + 2, 2 * j + 3, 2 * j + 1) for j in range(n)], painted('letter', 0.21, 0.297, letter, 0.8)[0], True)
    o = bpy.context.scene.objects['letter']; o.location, o.rotation_euler = (x + 0.03, y + 0.1, h + 0.0085), (0, 0, math.pi)
    # finished pages squared off, and carbon copies tied in bundles
    boxes('pages', [((0.21, 0.297, 0.0007), (x + 0.37 + rnd.uniform(-0.0008, 0.0008), y + 0.08 + rnd.uniform(-0.0008, 0.0008), h + 0.003 + k * 0.0008)) for k in range(26)], paper)
    string = material('string', (0.5, 0.35, 0.18), 0.9)
    for k, (dz, hh) in enumerate(((0, 0.055), (0.056, 0.05), (0.107, 0.042))):
        boxes('copies', [((0.23, 0.16, 0.0014), (x + 0.5 + rnd.uniform(-0.002, 0.002), y - 0.17 + rnd.uniform(-0.002, 0.002), h + 0.003 + dz + j * 0.002)) for j in range(int(hh / 0.002))], material('copies', ((0.6, 0.5, 0.32), (0.68, 0.6, 0.45), (0.55, 0.47, 0.36))[k], 0.85))
        box('string', (0.004, 0.166, hh + 0.002), (x + 0.5, y - 0.17, h + 0.003 + dz), string, 0.001)
        box('string', (0.236, 0.004, hh + 0.002), (x + 0.5, y - 0.17, h + 0.003 + dz), string, 0.001)
    # ink, pens in a row, letter rack, spike
    lathe('ink', [(0, 0), (0.024, 0), (0.026, 0.006), (0.026, 0.032), (0.012, 0.04), (0.012, 0.05), (0.015, 0.05), (0.015, 0.062), (0, 0.063)], (x - 0.24, y + 0.17, h + 0.003), ink, 28)
    for k in range(3):
        tube('pen', [(x - 0.31 - 0.022 * k, y + 0.01, h + 0.008), (x - 0.31 - 0.022 * k, y + 0.15, h + 0.008)], 0.0042, (ink, material('pen', (0.25, 0.03, 0.02), 0.2), brass)[k])
    rx, ry = x + 0.2, y - 0.21
    for k in range(4):
        box('rack', (0.24, 0.005, (0.13, 0.13, 0.11, 0.09)[k]), (rx, ry + 0.045 - k * 0.03, h + 0.012), brass if k == 3 else m, 0.002)
    box('rack foot', (0.25, 0.11, 0.012), (rx, ry, h + 0.002), m, 0.003)
    for k in range(9):
        box('envelope', (0.22, 0.0015, 0.115), (rx, ry - 0.036 + k * 0.0085, h + 0.016 + 0.024 * (k // 3)), (paper, material('manila', (0.55, 0.38, 0.18), 0.8), paper)[k % 3], 0)
    lathe('saucer', [(0, 0.006), (0.03, 0.006), (0.036, 0.004), (0.068, 0.016), (0.07, 0.018), (0.036, 0.0), (0, 0.0)], (x - 0.2, y - 0.22, h + 0.003), cream, 44)
    foam = material('foam', (0.6, 0.11, 0.004), 0.9)
    for dx, dy, a in ((-0.02, 0.0, 0.5), (0.024, 0.012, 1.4)):
        with at((x - 0.2 + dx, y - 0.22 + dy, h + 0.021), a, (0, math.pi / 2)):
            lathe('plug', [(0, -0.0192), (0.0104, -0.0176), (0.0099, 0.0064), (0.0064, 0.0192), (0, 0.0208)], (0, 0, 0), foam, 18)
    lathe('spike', [(0, 0), (0.04, 0), (0.04, 0.008), (0.006, 0.014), (0.0016, 0.02), (0.0016, 0.17), (0, 0.18)], (x - 0.37, y - 0.19, h + 0.003), brass, 24)
    for k in range(16):
        box('slip', (0.1 + rnd.uniform(-0.02, 0.02), 0.075, 0.001), (x - 0.37, y - 0.19, h + 0.03 + k * 0.0048), (paper, cream)[k % 2], 0, (rnd.uniform(-0.05, 0.05), rnd.uniform(-0.05, 0.05), rnd.uniform(-0.5, 0.5)))
    place('magnifying_glass_01', (x - 0.02, y + 0.255, h + 0.004), 0, 0.6, tilt=(math.pi / 2, 0), drop=-0.012)

    # The banker's lamp
    lx, ly = x - 0.48, y + 0.02
    lathe('lamp base', [(0, 0), (0.088, 0), (0.092, 0.008), (0.085, 0.018), (0.05, 0.028), (0.02, 0.04), (0.011, 0.06), (0.016, 0.075), (0.009, 0.09), (0.008, 0.3)], (lx, ly + 0.03, h), brass, 48)
    tube('lamp neck', [(lx, ly + 0.03, h + 0.29), (lx, ly + 0.03, h + 0.42), (lx, ly, h + 0.425)], 0.006, brass)
    lathe('lamp nut', [(0, 0), (0.012, 0.002), (0.014, 0.01), (0.006, 0.02), (0.008, 0.028), (0, 0.034)], (lx, ly, h + 0.412), brass, 24)
    green = glow('green glass', (0.02, 0.6, 0.13), 0.6)
    p = green.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value, p.inputs['Roughness'].default_value, p.inputs['Coat Weight'].default_value = (0.01, 0.2, 0.06, 1), 0.06, 1.0
    nd, ln = green.node_tree.nodes, green.node_tree.links  # brightest low down, where the bulbs are
    co, xyz, ramp = nd.new('ShaderNodeTexCoord'), nd.new('ShaderNodeSeparateXYZ'), nd.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (0.14, 1.0, 0.16, 1), (0.002, 0.12, 0.025, 1)
    ramp.color_ramp.elements[0].position = 0.05
    ln.new(co.outputs['Generated'], xyz.inputs[0]); ln.new(xyz.outputs['Z'], ramp.inputs[0]); ln.new(ramp.outputs[0], p.inputs['Emission Color'])
    white = material('opal', (0.9, 0.92, 0.8), 0.4)
    shades = []
    for nm, r, L, mat in (('shade green', 1.0, 0.29, green), ('shade lining', 0.95, 0.284, white)):
        v, f, n = [], [], 24
        for i in range(2):
            for k in range(n + 1):
                a = math.pi * k / n
                v.append(((i - 0.5) * L, 0.092 * r * math.cos(a), 0.085 * r * math.sin(a) ** 0.8))
        f = [(k, k + 1, k + n + 2, k + n + 1) for k in range(n)] + [tuple(range(n, -1, -1)), tuple(range(n + 1, 2 * n + 2))]
        o = mesh(nm, v, f, mat)
        o.data.polygons.foreach_set('use_smooth', [i < n for i in range(len(f))])
        o.location = (lx, ly, h + 0.335)
        shades.append(o)
        if mat is green: o.lightgroup = group('banker')
    tube('chain', [(lx + 0.06, ly - 0.05, h + 0.35), (lx + 0.06, ly - 0.052, h + 0.24)], 0.0016, brass)
    lathe('pull', [(0, 0), (0.005, 0.004), (0.005, 0.012), (0, 0.018)], (lx + 0.06, ly - 0.052, h + 0.222), brass, 12)
    for k, dx in enumerate((-0.06, 0.06)):
        lamp('banker:desk', (lx + dx, ly, h + 0.325), 48, kelvin(3000), 0.028).visible_camera = False
    g = lamp('banker:glass', (lx, ly, h + 0.47), 34, (0.13, 1.0, 0.33), 0.05)
    g.visible_camera = False  # the light that comes through the green glass

    skip = bpy.data.collections.new('not the shade itself')
    for o in shades:
        skip.objects.link(o)
    g.light_linking.receiver_collection = skip
    for c in skip.collection_objects:
        c.light_linking.link_state = 'EXCLUDE'

    # chair, basket
    place('GreenChair_01', (x + 0.04, y + 1.0, 0), 0, 0.95)
    place('wicker_basket_02', (x - 0.9, y - 0.12, 0), 0.0, 1.15, pick=0)
    for k in range(9):
        v, f, n = [], [], 9
        for i in range(n):
            for j in range(n * 2):
                t, a = math.pi * i / (n - 1), math.pi * j / n
                r = 0.036 * rnd.uniform(0.72, 1.1)
                v.append((r * math.sin(t) * math.cos(a), r * math.sin(t) * math.sin(a), r * math.cos(t)))
        for i in range(n - 1):
            for j in range(n * 2):
                f.append((i * 2 * n + j, (i + 1) * 2 * n + j, (i + 1) * 2 * n + (j + 1) % (2 * n), i * 2 * n + (j + 1) % (2 * n)))
        a = k * 2.4
        mesh('draft', v, f, paper).location = (x - 0.9 + 0.045 * math.cos(a) * (k < 6), y - 0.12 + 0.045 * math.sin(a) * (k < 6), 0.15 + 0.018 * (k % 3) + 0.05 * (k >= 6))


def kitchenette(brass, steel):
    x0, x1, y = -1.27, -0.05, D - 0.27
    cx, w = (x0 + x1) / 2, x1 - x0
    enamel = material('enamel', (0.72, 0.66, 0.5), 0.2, Coat_Weight=0.7)
    greenish, iron = material('green enamel', (0.05, 0.13, 0.075), 0.2, Coat_Weight=0.7), material('iron', (0.02, 0.02, 0.022), 0.5, 0.6)
    white = material('porcelain', (0.78, 0.77, 0.7), 0.12, Coat_Weight=0.8)
    paint = scanned('beige_wall_001', 0.8, tint=(0.62, 0.5, 0.3), sat=0.6, val=1.1, bump=0.5, rough_add=-0.25)
    gap = scanned('beige_wall_001', 0.8, tint=(0.2, 0.15, 0.085), sat=0.6, bump=0.5)
    def coatof(spots, foot, v):  # each door has its own marks
        return handled(scanned('beige_wall_001', 0.8, tint=(0.62, 0.5, 0.3), sat=0.6, val=v, bump=0.7, rough_add=-0.25), spots, foot)
    box('unit', (w, 0.46, 0.78), (cx, y, 0.08), gap, 0.004)
    for q in (-1, 1):
        box('unit side', (0.012, 0.462, 0.78), (cx + q * (w / 2 + 0.003), y, 0.08), paint, 0.003)
    box('unit kick', (w - 0.04, 0.4, 0.08), (cx, y + 0.02, 0), iron, 0)
    for i in range(3):
        dx = x0 + w * (i + 0.5) / 3
        box('unit door', (w / 3 - 0.022, 0.018, 0.56), (dx, y - 0.238, 0.11), coatof([(0.13 if i < 2 else -0.13, 0.5)], True, 1.12), 0.005)
        box('unit field', (w / 3 - 0.12, 0.012, 0.44), (dx, y - 0.25, 0.17), coatof([(0.13 if i < 2 else -0.13, 0.44)], True, 0.88), 0.009)
        box('unit drawer', (w / 3 - 0.022, 0.018, 0.14), (dx, y - 0.238, 0.695), coatof([(0, 0.05)], False, (1.05, 1.12, 1.0)[i]), 0.005)
        for z in (0.63, 0.765)[:1 if i == 0 else 2]:
            lathe('unit knob', [(0, 0), (0.007, 0.0), (0.007, 0.012), (0.014, 0.02), (0.012, 0.028), (0, 0.03)], (dx if z > 0.7 else dx + (0.13 if i < 2 else -0.13), y - 0.245, z), brass, 20).rotation_euler = (math.pi / 2, 0, 0)
    top = wood(tint=(0.85, 0.6, 0.4), gloss=0.1)
    box('worktop', (w + 0.03, 0.5, 0.032), (cx, y - 0.005, 0.86), top, 0.006)
    z = 0.892
    # tiles, laid by someone with a spirit level
    n = 12
    boxes('tile grout', [((w + 0.02, 0.01, 0.42), (cx, D - 0.034, z))], material('grout', (0.35, 0.3, 0.22), 0.9))
    for i in range(n):
        for j in range(4):
            box('tile', (w / n - 0.004, 0.012, 0.098), (x0 + w * (i + 0.5) / n, D - 0.042, z + 0.004 + j * 0.103), greenish if j == 3 else white, 0.003)
    # basin
    box('basin', (0.4, 0.36, 0.13), (x0 + 0.24, y - 0.05, z - 0.085), white, 0.02)
    box('basin well', (0.33, 0.29, 0.004), (x0 + 0.24, y - 0.05, z + 0.044), material('well', (0.12, 0.115, 0.1), 0.3), 0.001)
    tube('tap', [(x0 + 0.24, D - 0.05, z + 0.17), (x0 + 0.24, D - 0.12, z + 0.18), (x0 + 0.24, D - 0.2, z + 0.175), (x0 + 0.24, D - 0.21, z + 0.13)], 0.009, brass)
    box('tap handle', (0.05, 0.012, 0.012), (x0 + 0.24, D - 0.1, z + 0.195), brass, 0.004)
    # the two rings
    hx = x1 - 0.34
    box('hob', (0.56, 0.34, 0.075), (hx, y - 0.04, z + 0.014), enamel, 0.012)
    box('hob band', (0.562, 0.342, 0.012), (hx, y - 0.04, z + 0.022), greenish, 0.004)
    for s in (-1, 1):
        r = 0.095
        lathe('ring', [(0.02, 0.0), (0.02, 0.012), (r * 0.5, 0.014), (r * 0.52, 0.008), (r * 0.7, 0.008), (r * 0.72, 0.014), (r, 0.013), (r, 0)], (hx + s * 0.135, y - 0.02, z + 0.088), iron, 48)
        lathe('hob knob', [(0, 0), (0.02, 0), (0.018, 0.016), (0, 0.018)], (hx + s * 0.135, y - 0.212, z + 0.052), iron, 24).rotation_euler = (math.pi / 2, 0, 0)
        for q in range(3):
            box('hob foot', (0.02, 0.02, 0.014), (hx + s * 0.25, y - 0.18, z), iron, 0)
    place('pot_enamel_01', (hx - 0.135, y - 0.02, z + 0.102), 0.2, 0.8)
    with at((hx + 0.135, y - 0.02, z + 0.102)):  # whistling kettle
        k = material('kettle', (0.08, 0.17, 0.1), 0.18, Coat_Weight=0.8)
        lathe('kettle', [(0, 0), (0.088, 0), (0.096, 0.012), (0.092, 0.05), (0.07, 0.095), (0.042, 0.115), (0.04, 0.12), (0.02, 0.13), (0.006, 0.132), (0.006, 0.14), (0.013, 0.148), (0, 0.158)], (0, 0, 0), k, 48)
        tube('kettle spout', [(0.075, 0, 0.055), (0.115, 0, 0.09), (0.13, 0, 0.115)], 0.012, k)
        tube('kettle handle', [(-0.065, 0, 0.1), (-0.06, 0, 0.18), (0, 0, 0.21), (0.05, 0, 0.18), (0.055, 0, 0.105)], 0.007, iron)
    # one plate, one bowl, one cup, draining
    for dx, r, a in ((0.47, 0.1, -0.2), (0.5, 0.075, -0.2)):
        with at((x0 + dx, y + 0.06, z + r + 0.004), 0, (0, math.pi / 2 + a)):
            lathe('plate', [(0, 0.004), (r * 0.6, 0.004), (r, 0.016), (r, 0.019), (r * 0.6, 0.0), (0, 0.0)], (0, 0, 0), white, 48)
    lathe('cup', [(0.028, 0.0), (0.04, 0.0), (0.042, 0.004), (0.036, 0.05), (0.025, 0.075), (0, 0.077)], (x0 + 0.54, y - 0.12, z), white, 36)
    # tea towel over the drawer rail
    def towel(x, y, np):
        c = np.ones(x.shape + (3,)) * (0.7, 0.66, 0.55)
        c[(np.abs(x - 0.12) < 0.03) | (np.abs(x - 0.88) < 0.03) | (np.abs(y - 0.12) < 0.02) | (np.abs(x - 0.2) < 0.008) | (np.abs(x - 0.8) < 0.008)] = (0.32, 0.03, 0.025)
        return [c[..., i] for i in range(3)]
    tm, mp = painted('towel', 0.26, 0.4, towel, 0.9, 300)
    mp.inputs['Rotation'].default_value = (-math.pi / 2, 0, 0)
    ry, rz = y - 0.292, 0.79
    tube('towel rail', [(x0 + 0.045, y - 0.24, rz), (x0 + 0.05, ry, rz), (x0 + 0.2, ry, rz), (x0 + 0.35, ry, rz), (x0 + 0.355, y - 0.24, rz)], 0.005, brass)
    draped('towel', 0.235, [(ry - 0.012, 0.43), (ry - 0.008, rz - 0.01), (ry - 0.005, rz + 0.006), (ry, rz + 0.009), (ry + 0.005, rz + 0.006), (ry + 0.006, 0.46)], tm, 0.006, 2.2, 0.018).location.x = x0 + 0.185
    # shelf of tins, labels to the front, tallest at the left
    sh = wood(tint=(0.55, 0.36, 0.22))
    box('shelf', (w, 0.16, 0.024), (cx, D - 0.1, 1.62), sh, 0.004)
    for s in (-1, 1):
        box('bracket', (0.02, 0.12, 0.09), (cx + s * (w / 2 - 0.12), D - 0.08, 1.53), sh, 0.004)
    cols = ((0.42, 0.045, 0.03), (0.62, 0.42, 0.1), (0.05, 0.16, 0.14), (0.42, 0.045, 0.03), (0.55, 0.5, 0.38), (0.05, 0.16, 0.14), (0.62, 0.42, 0.1), (0.42, 0.045, 0.03), (0.42, 0.045, 0.03), (0.42, 0.045, 0.03))
    for i, c in enumerate(cols):
        r, hh = 0.046 - 0.0012 * i, 0.19 - 0.0115 * i
        px = x0 + 0.09 + i * 0.115
        lathe('tin', [(0, 0), (r, 0), (r, 0.004), (r * 0.97, 0.006), (r * 0.97, hh - 0.006), (r, hh - 0.004), (r, hh), (r * 0.94, hh - 0.003), (0, hh - 0.003)], (px, D - 0.1, 1.644), steel, 36)
        lathe('label', [(r * 0.985, 0.014), (r * 0.985, hh - 0.014)], (px, D - 0.1, 1.644), material('label', c, 0.55), 36)
        lathe('label', [(r * 0.995, hh * 0.36), (r * 0.995, hh * 0.62)], (px, D - 0.1, 1.644), material('label', (0.72, 0.62, 0.42), 0.6), 36)


def index_cabinet(brass):
    """Bank of small drawers for parts, each one labelled."""
    x, y, w, d, h = 2.0, D - 0.24, 0.98, 0.42, 1.2
    m, front = wood(grain='zs', tint=(0.5, 0.31, 0.18)), wood(tint=(0.62, 0.4, 0.23))
    box('case', (w, d, h), (x, y, 0.06), m, 0.006)
    box('case foot', (w + 0.03, d + 0.02, 0.08), (x, y, 0), front, 0.012)
    box('case top', (w + 0.05, d + 0.03, 0.03), (x, y, h + 0.06), front, 0.009)
    label = material('card', (0.72, 0.62, 0.42), 0.8)
    cols, rows = 5, 8
    cw, rh = (w - 0.05) / cols, (h - 0.06) / rows
    pulls, tags = [], []
    for i in range(cols):
        for j in range(rows):
            cx, z = x - w / 2 + 0.025 + (i + 0.5) * cw, 0.09 + j * rh
            box('drawer', (cw - 0.012, 0.018, rh - 0.012), (cx, y - d / 2 - 0.004, z + 0.006), front, 0.004)
            tags.append(((0.066, 0.003, 0.03), (cx, y - d / 2 - 0.0145, z + rh * 0.55)))
            pulls += [((0.074, 0.004, 0.003), (cx, y - d / 2 - 0.0155, z + rh * 0.55 + dz)) for dz in (-0.003, 0.03)]
            tube('pull', [(cx - 0.018, y - d / 2 - 0.013, z + rh * 0.35), (cx, y - d / 2 - 0.03, z + rh * 0.31), (cx + 0.018, y - d / 2 - 0.013, z + rh * 0.35)], 0.0035, brass)
    boxes('tags', tags, label); boxes('tag frames', pulls, brass)
    top = h + 0.09
    place('marble_bust_01', (x + 0.27, y, top), -0.35, 0.86)
    for k, c in enumerate(((0.5, 0.06, 0.04), (0.08, 0.2, 0.17), (0.7, 0.6, 0.42))):  # three cards, a hand's width apart
        for s in (-1, 1):
            box('greeting card', (0.075, 0.0015, 0.105), (x - 0.42 + k * 0.1, y - 0.06 + s * 0.016, top), material('greeting', c, 0.7), 0, (-s * 0.15, 0, 0))
    # the whole of his Christmas: one small tree, dead centre
    needles, snow = material('needles', (0.03, 0.12, 0.05), 0.9), material('frost', (0.75, 0.75, 0.68), 0.8)
    lathe('tree foot', [(0, 0), (0.035, 0), (0.035, 0.02), (0.006, 0.022), (0.006, 0.05)], (x - 0.06, y - 0.03, top), front, 24)
    for k in range(420):
        t = k / 420; a = k * 2.39996; r = 0.085 * (1 - t) + 0.006; z = top + 0.045 + 0.23 * t
        o = tube('needle', [(x - 0.06, y - 0.03, z), (x - 0.06 + r * math.cos(a), y - 0.03 + r * math.sin(a), z - 0.012)], 0.0022, snow if k % 5 == 0 else needles)
        o.data.bevel_resolution, o.data.resolution_u = 0, 1
    # box files, one a year
    sh = wood(tint=(0.55, 0.36, 0.22))
    box('shelf', (1.06, 0.3, 0.028), (x, D - 0.16, 1.95), sh, 0.005)
    for s in (-1, 1):
        box('bracket', (0.025, 0.24, 0.12), (x + s * 0.42, D - 0.14, 1.83), sh, 0.005)
    card = material('spine label', (0.75, 0.66, 0.48), 0.8)
    for k in range(12):
        fx = x - 0.475 + k * 0.0865
        c = ((0.22, 0.11, 0.06), (0.09, 0.16, 0.1), (0.3, 0.07, 0.05))[k // 4]
        box('file', (0.08, 0.24, 0.31), (fx, D - 0.15, 1.978), scanned('brown_leather', 0.4, tint=tuple(v * 5 for v in c), sat=0.3, bump=0.5), 0.004)
        box('spine label', (0.052, 0.002, 0.085), (fx, D - 0.271, 2.15), card, 0)
        lathe('finger hole', [(0.012, 0), (0.012, 0.003), (0.008, 0.003)], (fx, D - 0.27, 2.045), brass, 20).rotation_euler = (math.pi / 2, 0, 0)
        q = bpy.data.curves.new('year', 'FONT'); q.body, q.size, q.align_x = str(2013 + k), 0.024, 'CENTER'
        q.materials.append(material('ink', (0.02, 0.015, 0.02), 0.6))
        o = link(bpy.data.objects.new('year', q)); o.location, o.rotation_euler = (fx, D - 0.2735, 2.185), (math.pi / 2, 0, 0)


def coat(brass):
    """His one overcoat, hat and umbrella, by the door."""
    x, y, z1, z0 = 1.375, D - 0.1, 1.78, 0.72
    cloth = scanned('poly_wool_herringbone', 0.35, tint=(0.36, 0.22, 0.12), sat=0.4, val=0.9, bump=1.4)
    box('peg rail', (0.2, 0.02, 0.08), (x, D - 0.03, 1.82), wood(tint=(0.6, 0.38, 0.22)), 0.006)
    for dx in (-0.06, 0.05):
        tube('peg', [(x + dx, D - 0.04, 1.86), (x + dx, D - 0.09, 1.85), (x + dx, D - 0.1, 1.89)], 0.006, brass)
    v, f, nz, na = [], [], 60, 72
    for j in range(nz + 1):
        t = j / nz; z = z1 + (z0 - z1) * t
        w = 0.035 + 0.085 * min(1, t / 0.16) ** 0.6 + 0.035 * t
        dd = 0.028 + 0.045 * min(1, t / 0.2) + 0.015 * t
        for i in range(na):
            a = 2 * math.pi * i / na
            k = 1 + (0.04 + 0.13 * t) * math.sin(a * 7 + 1.4 * math.sin(t * 3)) * min(1, t * 4) + 0.04 * math.sin(a * 3 + 2)
            v.append((x - 0.04 + w * k * math.cos(a), y - 0.01 + dd * k * math.sin(a), z))
    for j in range(nz):
        f += [(j * na + i, (j + 1) * na + i, (j + 1) * na + (i + 1) % na, j * na + (i + 1) % na) for i in range(na)]
    mesh('overcoat', v, f, cloth, True)
    for s in (-1, 1):  # sleeves and collar
        pts = [(x - 0.04 + s * 0.085, y - 0.035, 1.66), (x - 0.04 + s * 0.125, y - 0.06, 1.45), (x - 0.04 + s * 0.12, y - 0.075, 1.2), (x - 0.04 + s * 0.112, y - 0.07, 1.04)]
        tube('sleeve', pts, 0.042, cloth)
        tube('collar', [(x - 0.04 + s * 0.012, y - 0.06, 1.6), (x - 0.04 + s * 0.05, y - 0.055, 1.7), (x - 0.04 + s * 0.03, y - 0.0, 1.78)], 0.018, cloth)
    felt = scanned('cotton_jersey', 0.3, tint=(0.2, 0.11, 0.06), bump=0.4)
    with at((x + 0.0, D - 0.12, 1.93), 0.0, (0.75, 0)):
        lathe('hat', [(0.15, 0.012), (0.148, 0.004), (0.12, 0.0), (0.088, 0.006), (0.086, 0.05), (0.076, 0.105), (0.05, 0.12), (0.02, 0.105), (0, 0.1)], (0, 0, 0), felt, 48).scale = (0.9, 1.08, 1)
        lathe('hat band', [(0.0885, 0.008), (0.0875, 0.034)], (0, 0, 0), material('band', (0.02, 0.012, 0.01), 0.5), 48).scale = (0.9, 1.08, 1)


def floor_things(lac, raw, brass, steel):
    # the piano's front panel, set down on its long edge against the wall
    with at((-2.452, 1.01, 0.012), math.pi / 2, (-0.2, 0)):
        box('front panel', (1.36, 0.024, 0.46), (0, 0, 0), lac, 0.007)
        box('front field', (1.22, 0.014, 0.31), (0, -0.018, 0.075), lac, 0.01)
        box('ledge', (0.9, 0.034, 0.02), (0, -0.036, 0.15), lac, 0.006)
        box('ledge lip', (0.9, 0.006, 0.012), (0, -0.05, 0.168), brass, 0.002)
        for q in (-1, 1):
            sx = q * 0.52
            lathe('sconce plate', [(0, 0), (0.032, 0), (0.03, 0.006), (0.012, 0.012), (0, 0.014)], (sx, -0.026, 0.28), brass, 24).rotation_euler = (math.pi / 2, 0, 0)
            tube('sconce arm', [(sx, -0.035, 0.28), (sx - q * 0.03, -0.075, 0.27), (sx - q * 0.08, -0.08, 0.285), (sx - q * 0.1, -0.08, 0.31)], 0.0055, brass)
            lathe('sconce cup', [(0, 0), (0.012, 0), (0.034, 0.008), (0.036, 0.012), (0.014, 0.012), (0.014, 0.035), (0.011, 0.035), (0.011, 0.014)], (sx - q * 0.1, -0.08, 0.308), brass, 28)
        draped('dust cloth', 0.24, [(-0.064, 0.1), (-0.062, 0.19), (-0.046, 0.24), (-0.032, 0.44), (-0.018, 0.466), (0, 0.469), (0.016, 0.465), (0.02, 0.3)], scanned('cotton_jersey', 0.35, tint=(0.62, 0.52, 0.36), bump=0.8), 0.003, 1.3, 0.035).location.x = 0.17
    # tools on a cloth, by length
    hide = scanned('brown_leather', 0.5, tint=(0.42, 0.24, 0.13), bump=1.2)
    grip = material('grip', (0.2, 0.07, 0.025), 0.3)
    with at((-0.52, 1.28, 0.006), 0.0):
        box('tool cloth', (0.74, 0.4, 0.008), (0, 0, 0), scanned('cotton_jersey', 0.4, tint=(0.5, 0.42, 0.3), bump=0.8), 0.003)
        for k in range(11):
            L, tx = 0.31 - 0.019 * k, -0.31 + k * 0.062
            tube('tool', [(tx, 0.15, 0.02), (tx, 0.15 - L * 0.62, 0.02)], (0.005, 0.0035, 0.006)[k % 3], steel)
            with at((tx, 0.15 - L * 0.6, 0.02), 0, (math.pi / 2, 0)):
                lathe('tool grip', [(0, 0), (0.008, 0), (0.0125, 0.015), (0.013, L * 0.25), (0.009, L * 0.36), (0, L * 0.4)], (0, 0, 0), (grip, material('ebony', (0.02, 0.016, 0.014), 0.3), grip)[k % 3], 20)
    with at((-0.46, 1.66, 0), 0.0):  # gladstone bag
        v, f, nz, na = [], [], 14, 48
        for j in range(nz + 1):
            t = j / nz
            w, dd = 0.21 - 0.012 * t, 0.105 * (1 - t ** 3 * 0.75) + 0.008 * math.sin(t * math.pi)
            for i in range(na):
                a = 2 * math.pi * i / na
                c, s = math.cos(a), math.sin(a)
                v.append((w * abs(c) ** 0.45 * (1 if c > 0 else -1), dd * abs(s) ** 0.6 * (1 if s > 0 else -1), 0.012 + 0.23 * t))
        for j in range(nz):
            f += [(j * na + i, j * na + (i + 1) % na, (j + 1) * na + (i + 1) % na, (j + 1) * na + i) for i in range(na)]
        f += [tuple(range(na - 1, -1, -1)), tuple(nz * na + i for i in range(na))]
        mesh('bag', v, f, hide, True)
        box('bag frame', (0.41, 0.05, 0.02), (0, 0, 0.238), brass, 0.006)
        for s in (-1, 1):
            box('bag strap', (0.03, 0.222, 0.2), (s * 0.12, 0, 0.012), hide, 0.012)
        tube('bag handle', [(-0.075, 0, 0.25), (-0.06, 0, 0.31), (0, 0, 0.325), (0.06, 0, 0.31), (0.075, 0, 0.25)], 0.011, hide)
    # the long clock, long stopped
    cx, cy = -2.14, D - 0.27
    place('vintage_grandfather_clock_01', (cx, cy, 0), 0.0, 1.0, pick=0)
    def dial(x, y, np):
        X, Y = x - 0.5, (y - 0.42)
        rr, a = np.hypot(X, Y * 1.0), np.arctan2(X, Y)
        c = np.ones(x.shape + (3,)) * (0.2, 0.1, 0.035)
        c[rr < 0.4] = (0.74, 0.64, 0.42)
        h, m = np.abs((a / (2 * np.pi) * 12 + 0.5) % 1 - 0.5), np.abs((a / (2 * np.pi) * 60 + 0.5) % 1 - 0.5)
        k = (0.03, 0.022, 0.018)
        c[(rr > 0.27) & (rr < 0.35) & (h < 0.085)] = k; c[(rr > 0.365) & (rr < 0.385) & (m < 0.12)] = k
        c[(np.abs(rr - 0.39) < 0.004) | (np.abs(rr - 0.355) < 0.003)] = k
        for turn, long, wide in ((145, 0.2, 0.014), (300, 0.33, 0.009)):
            t = math.radians(turn)
            along, across = X * math.sin(t) + Y * math.cos(t), X * math.cos(t) - Y * math.sin(t)
            c[(np.abs(across) < wide + 0.01 * (np.abs(along - long * 0.6) < 0.025)) & (along > -0.05) & (along < long)] = k
        c[rr < 0.025] = k
        return [c[..., i] for i in range(3)]
    picture('dial', 0.31, 0.31, dial, (cx, cy - 0.204, 1.765), (math.pi / 2, 0, 0), 0.35)

    # The broom, in its place past the end of the piano
    pole = material('beech', (0.7, 0.5, 0.26), 0.5)
    a, b = Vector((-1.4, 3.96, 0.215)), Vector((-1.43, 4.33, 1.64))
    d = (b - a).normalized()
    turn = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    turn.translation = a
    L = (b - a).length
    old = set(bpy.context.scene.objects)
    lathe('broom pole', [(0, 0), (0.015, 0), (0.015, L - 0.008), (0.011, L), (0, L + 0.002)], (0, 0, 0), pole, 20)
    chalk = material('scuffed', (0.82, 0.8, 0.74), 0.95)
    lathe('broom tip', [(0.0152, L - 0.22), (0.0156, L - 0.21), (0.016, L - 0.006), (0.0115, L + 0.002), (0, L + 0.004)], (0, 0, 0), chalk, 20)
    boxes('scuffs', [((0.004, 0.004, 0.03 + 0.007 * (q % 3)), (0.0143 * math.cos(q * 1.7), 0.0143 * math.sin(q * 1.7), L - 0.26 - 0.021 * (q % 6))) for q in range(17)], chalk)
    box('broom head', (0.28, 0.06, 0.05), (0, 0, -0.045), material('beech', (0.6, 0.4, 0.19), 0.5), 0.014)
    hair = []
    for i in range(46):
        for j in range(6):
            hair.append(((0.0035, 0.0035, 0.17), (-0.13 + i * 0.26 / 45 + rnd.uniform(-0.002, 0.002), -0.021 + j * 0.0084 + rnd.uniform(-0.002, 0.002), -0.21 + rnd.uniform(0, 0.012))))
    boxes('bristles', hair, material('bristle', (0.4, 0.25, 0.1), 0.8))
    for o in set(bpy.context.scene.objects) - old:
        o.matrix_world = turn @ o.matrix_basis


def build(cast=True):
    walls()
    dented_ceiling()
    trim = wood(grain='z', tint=(0.5, 0.32, 0.18))
    before = set(bpy.context.scene.objects)
    door(trim, tint=(0.16, 0.06, 0.025))
    leaf = wood(grain='z', tint=(0.8, 0.46, 0.25), size=0.7)
    for o in set(bpy.context.scene.objects) - before:
        if o.name.split('.')[0] in ('door', 'stile', 'rail', 'field'):
            o.data.materials.clear(); o.data.materials.append(leaf)
    lac, raw, brass, steel = piano()
    box('door mat', (0.72, 0.4, 0.014), (0.68, 4.02, 0.004), scanned('caban', 0.3, tint=(0.13, 0.085, 0.045), sat=0.3), 0.004)
    for z in (1.18, 1.3):  # bolt and chain as well as the lock
        box('bolt', (0.09, 0.016, 0.028), (0.36, D - 0.075, z), brass, 0.004)
    tube('door chain', [(0.33, D - 0.09, 1.31), (0.38, D - 0.1, 1.23), (0.45, D - 0.09, 1.3)], 0.004, brass)
    desk(brass)
    kitchenette(brass, steel)
    index_cabinet(brass)
    coat(brass)
    floor_things(lac, raw, brass, steel)

    # Pictures over the kitchen shelf, hung with a level; metronomes on the right-hand wall by size
    for i, x in enumerate((-1.02, -0.66, -0.3)):
        place('hanging_picture_frame_03', (x, D - 0.02, 1.98), 0, 0.92)
        def profile(x, y, np):  # cut-paper portraits
            X, Y = (x - 0.5) * 0.25, (y - 0.5) * 0.34
            e = lambda a, b, c, d, t=0.0: (((X - a) * math.cos(t) + (Y - b) * math.sin(t)) / c) ** 2 + ((-(X - a) * math.sin(t) + (Y - b) * math.cos(t)) / d) ** 2 < 1
            p = e(0.0, 0.035, 0.036, 0.05) | e(0.03, 0.022, 0.017, 0.0095, -0.35) | e(0.026, 0.0, 0.013, 0.012) | e(0.006, -0.04, 0.02, 0.045) | (e(-0.005, -0.125, 0.075, 0.06) & (Y > -0.12 - X * 0.2))
            if i == 0: p |= e(-0.03, 0.035, 0.03, 0.055) | e(-0.044, -0.012, 0.014, 0.034, 0.2) | e(-0.05, -0.02, 0.024, 0.009)
            if i == 1: p |= e(-0.018, 0.055, 0.044, 0.045) | e(-0.04, 0.02, 0.03, 0.04) | e(-0.045, -0.015, 0.02, 0.03)
            if i == 2: p |= e(-0.012, 0.06, 0.036, 0.032) | e(0.026, -0.018, 0.02, 0.03, 0.4) | e(-0.008, 0.095, 0.034, 0.028)
            c = np.ones(x.shape + (3,)) * (0.68, 0.56, 0.36)
            c[p] = (0.012, 0.01, 0.009)
            return [c[..., k] for k in range(3)]
        m, _ = painted('profile', 0.25, 0.34, profile, 0.5)
        o = mesh('profile', [(0.125 * math.cos(k * math.pi / 32), 0.17 * math.sin(k * math.pi / 32), 0) for k in range(64)], [tuple(range(64))], m)
        o.location, o.rotation_euler = (x, D - 0.039, 2.21), (math.pi / 2, 0, 0)
    sh = wood(tint=(0.55, 0.36, 0.22), grain='y')
    box('shelf', (0.2, 1.5, 0.026), (2.49, 2.75, 1.6), sh, 0.004)
    for k in range(6):
        with at((2.47, 2.12 + k * 0.25, 1.626), -0.8):
            metronome((0, 0, 0), 0.31 - 0.03 * k, 0.0, ((0.8, 0.45, 0.24), (0.5, 0.26, 0.15))[k % 2])

    # The ceiling light he does not use
    tube('flex', [(0.32, 2.35, H), (0.32, 2.35, 2.55)], 0.004, material('flex', (0.09, 0.05, 0.03), 0.8))
    lathe('rose', [(0, 0), (0.045, 0), (0.05, 0.02), (0.03, 0.03)], (0.32, 2.35, H - 0.03), raw, 32)
    dull = material('brown enamel', (0.2, 0.13, 0.07), 0.5)
    lathe('bulb holder', [(0, 0.1), (0.022, 0.1), (0.022, 0.035), (0.017, 0.03), (0.017, 0.0), (0.013, 0.0), (0.013, 0.05), (0, 0.05)], (0.32, 2.35, 2.45), material('bakelite', (0.02, 0.014, 0.01), 0.4), 24)
    lathe('pendant', [(0.03, 0.11), (0.04, 0.09), (0.12, 0.055), (0.2, 0.0), (0.203, 0.0), (0.123, 0.06), (0.043, 0.096), (0.03, 0.115)], (0.32, 2.35, 2.45), dull, 64).visible_shadow = False

    # Curtains in straight pleats under a boxed pelmet
    velvet = scanned('cotton_jersey', 0.6, tint=(0.5, 0.21, 0.05), sat=1.1, val=1.3, bump=0.6, sheen=0.2)
    for x, seed in ((-2.6, 4), (2.6, 9)):
        curtain('curtain', x, 0.5, 0.13, 2.72, 0.012, velvet, 9, None, seed)
    pel = wood(tint=(0.5, 0.31, 0.18))
    box('pelmet', (5.18, 0.02, 0.2), (0, 0.035, 2.69), pel, 0.004)
    box('pelmet', (5.18, 0.2, 0.02), (0, 0.12, 2.87), pel, 0.003)
    box('pelmet lip', (5.18, 0.034, 0.024), (0, 0.032, 2.68), pel, 0.007)

    outside()
    camera(**CAMERA)
