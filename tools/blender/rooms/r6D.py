"""6D: half packed. One cold lamp on a music stand, cardboard, and the marks where the pictures were."""
import contextlib, math, random
from lib import *
from kit import *

CAMERA = dict(at=(0.25, -4.7, 1.62), look=(0.0, 2.2, 1.2), lens=33)
R = random.Random(66)
PI = math.pi
MAIN, SPILL, FAR = 440, 16, 150  # watts


@contextlib.contextmanager
def assembly(at=(0, 0, 0), turn=0.0, tilt=(0, 0)):
    """Everything made inside is built round the origin, then moved into place as one thing."""
    before = set(bpy.data.objects)
    yield
    m = Matrix.Translation(at) @ Euler((tilt[0], tilt[1], turn)).to_matrix().to_4x4()
    for o in bpy.data.objects:
        if o not in before:
            o.matrix_world = m @ o.matrix_basis


# --- surfaces ------------------------------------------------------------------------------------------
def rumple(m, scale, distance, strength=0.5, detail=5, stretch=(1, 1, 1)):
    """Fine relief for a plain material."""
    n, l = m.node_tree.nodes, m.node_tree.links
    co, mp, no, b = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeMapping'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeBump')
    mp.inputs['Scale'].default_value = stretch
    no.inputs['Scale'].default_value, no.inputs['Detail'].default_value = scale, detail
    b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = strength, distance
    l.new(co.outputs['Object'], mp.inputs['Vector']); l.new(mp.outputs['Vector'], no.inputs['Vector'])
    l.new(no.outputs[0], b.inputs['Height']); l.new(b.outputs['Normal'], n['Principled BSDF'].inputs['Normal'])
    return m


def card(name, color):
    """Corrugated cardboard: flecked, faintly ribbed, darker in patches where hands have been."""
    m = rumple(material(name, color, 0.82), 9, 0.004, 0.55, 3)
    n, l = m.node_tree.nodes, m.node_tree.links
    co, no, ramp, wv = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeValToRGB'), n.new('ShaderNodeTexWave')
    no.inputs['Scale'].default_value, no.inputs['Detail'].default_value, no.inputs['Roughness'].default_value = 5, 12, 0.75
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.3, 0.72
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (*(c * 0.62 for c in color), 1), (*(min(1, c * 1.22) for c in color), 1)
    wv.wave_type, wv.bands_direction = 'BANDS', 'DIAGONAL'
    wv.inputs['Scale'].default_value, wv.inputs['Distortion'].default_value = 32, 0.3
    mx = n.new('ShaderNodeMix'); mx.data_type, mx.blend_type = 'RGBA', 'MULTIPLY'; mx.inputs['Factor'].default_value = 0.09
    l.new(co.outputs['Object'], no.inputs['Vector']); l.new(no.outputs[0], ramp.inputs[0]); l.new(co.outputs['Object'], wv.inputs['Vector'])
    l.new(ramp.outputs[0], mx.inputs['A']); l.new(wv.outputs['Color'], mx.inputs['B']); l.new(mx.outputs['Result'], n['Principled BSDF'].inputs['Base Color'])
    return m


def paint(name, w, h, at, turn, ghosts=(), scuffs=(), seed=1):
    """Old teal paint on one stretch of wall, faded except where something hung. ghosts: (x, z, w, h) of each centre."""
    def draw(x, y, np):
        X, Z = x * w, y * h
        r = np.random.default_rng(seed)
        def cloud(n, k):  # smooth blotches, n across
            g = r.random((max(2, int(n * h / w)) + 2, n + 2))
            u, v = x * n, y * max(2, int(n * h / w)); i, j = u.astype(int), v.astype(int); a, b = u - i, v - j
            a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
            return (g[j, i] * (1 - a) * (1 - b) + g[j, i + 1] * a * (1 - b) + g[j + 1, i] * (1 - a) * b + g[j + 1, i + 1] * a * b - 0.5) * k
        tone = 1 + cloud(4, 0.5) + cloud(15, 0.26) + cloud(70, 0.12) + 0.05 * np.sin(X * 26 + 2 * np.sin(Z * 2)) * (0.5 + cloud(4, 1))
        faded, fresh, dirt = np.array((0.034, 0.142, 0.142)), np.array((0.006, 0.084, 0.1)), np.array((0.014, 0.04, 0.038))
        c = faded * tone[..., None]
        c = c * (1 - 0.35 * np.exp(-Z / 0.22))[..., None]
        for gx, gz, gw, gh in ghosts:
            d = np.maximum(np.abs(X - gx) - gw / 2, np.abs(Z - gz) - gh / 2)
            inside = np.clip(0.5 - d / 0.012, 0, 1)[..., None]
            c = c * (1 - inside) + fresh * (0.9 + 0.35 * (tone[..., None] - 0.8)) * inside
            rim = (np.exp(-(d / 0.011) ** 2) * (0.35 + 0.4 * (Z > gz)))[..., None]   # dust settles along the top
            c = c * (1 - rim) + dirt * rim
            smoke = (np.exp(-((X - gx) / (gw * 0.6)) ** 2) * np.clip((Z - gz - gh / 2) / 0.02, 0, 1) * np.exp(-np.clip(Z - gz - gh / 2, 0, 9) / 0.12) * 0.22)[..., None]
            c = c * (1 - smoke) + dirt * smoke
        for sx, sz, L, a in scuffs:
            u, v = (X - sx) * np.cos(a) + (Z - sz) * np.sin(a), -(X - sx) * np.sin(a) + (Z - sz) * np.cos(a)
            v = v + 0.01 * np.sin(u * 25 + sx * 9)
            s = (np.exp(-(v / 0.008) ** 2) * np.exp(-(u / (L / 3)) ** 4) * 0.3)[..., None]
            c = c * (1 - s) + np.array((0.07, 0.2, 0.2)) * s
        return [c[..., i] for i in range(3)]
    m, _ = painted(name, w, h, draw, 0.42)
    rumple(m, 150, 0.0022, 0.5, 3)
    o = mesh('paint', [(0, 0, 0), (w, 0, 0), (w, h, 0), (0, h, 0)], [(0, 1, 2, 3)], m)
    o.location, o.rotation_euler = at, (PI / 2, 0, turn)
    return o


def wear():
    """Years of feet, as a picture laid over the floor plan: red = tone, green = roughness, blue = bare wood."""
    import numpy as np
    nx, ny = 1040, 880
    X, Y = np.meshgrid((np.arange(nx) + 0.5) / nx * W - W / 2, (np.arange(ny) + 0.5) / ny * D)
    r = np.random.default_rng(21)
    def cloud(kx, ky):
        g = r.random((ky + 2, kx + 2)); u, v = (X + W / 2) / W * kx, Y / D * ky
        i, j = u.astype(int), v.astype(int); a, b = u - i, v - j
        a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
        return g[j, i] * (1 - a) * (1 - b) + g[j, i + 1] * a * (1 - b) + g[j + 1, i] * (1 - a) * b + g[j + 1, i + 1] * a * b - 0.5
    def track(pts, w):  # a soft band along a line of points
        d = np.full(X.shape, 9.0)
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            L2 = (x1 - x0) ** 2 + (y1 - y0) ** 2
            k = np.clip(((X - x0) * (x1 - x0) + (Y - y0) * (y1 - y0)) / L2, 0, 1)
            d = np.minimum(d, np.hypot(X - x0 - k * (x1 - x0), Y - y0 - k * (y1 - y0)))
        return np.exp(-(d / w) ** 2)
    board = (Y / (2.8 / 17)).astype(int)  # each board has worn in its own way
    own = (r.random(64) - 0.5)[board % 64]
    broken = np.clip(0.75 + 1.1 * cloud(70, 260) + 0.7 * own + 0.6 * cloud(22, 14), 0, 1.3)
    walk = np.maximum(track([(0.68, 4.4), (0.6, 3.6), (0.45, 2.9), (0.36, 1.5)], 0.3), 0.75 * track([(0.45, 2.9), (1.5, 2.95), (1.85, 3.3)], 0.22))
    walk = np.maximum(walk, 0.65 * track([(-2.0, 0.55), (-0.6, 0.6), (1.4, 0.62)], 0.22)) * broken
    edge = np.minimum(W / 2 - np.abs(X), D - Y)
    tone = 0.96 + 0.36 * cloud(5, 4) + 0.2 * own + 0.14 * cloud(40, 130) + 0.1 * walk - 0.38 * np.exp(-edge / 0.16)
    for _ in range(46):  # fine scratches from chairs and boxes
        x, y, a, L = r.uniform(-2.4, 2.4), r.uniform(0.1, 4.2), r.uniform(0, 3.1), r.uniform(0.06, 0.34)
        u, v = (X - x) * np.cos(a) + (Y - y) * np.sin(a), -(X - x) * np.sin(a) + (Y - y) * np.cos(a)
        tone = tone + 0.2 * np.exp(-(v / 0.004) ** 2) * np.exp(-(u / L * 2) ** 4)
    for x, y, q in ((1.42, 0.5, 0.13), (-0.9, 3.0, 0.045), (1.05, 2.86, 0.05)):  # a pot stood here; cups did there
        tone = tone - 0.3 * np.exp(-((np.hypot(X - x, Y - y) - q) / 0.008) ** 2) * (0.6 + cloud(20, 20))
    rough = 0.5 + 0.3 * walk + 0.3 * cloud(12, 10) + 0.3 * own + 0.3 * cloud(60, 180)
    img = bpy.data.images.new('wear', nx, ny, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(np.dstack([np.clip(tone, 0.3, 1.6) / 2, np.clip(rough, 0, 1), np.clip(walk, 0, 1), np.ones_like(X)]).astype('f4').ravel()); img.pack()
    return img


def worn(m, img, walked=True):
    """Lay the wear over a floor material. The nail stains are eased back so they do not read as a pattern."""
    n, l = m.node_tree.nodes, m.node_tree.links
    p = n['Principled BSDF']; base, rough = p.inputs['Base Color'].links[0].from_socket, p.inputs['Roughness'].links[0].from_socket
    co, mp, t, sep = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeMapping'), n.new('ShaderNodeTexImage'), n.new('ShaderNodeSeparateColor')
    mp.inputs['Location'].default_value, mp.inputs['Scale'].default_value = (0.5, 0.5, 0), (1 / W, 1 / D, 1)
    t.image, t.extension = img, 'EXTEND'
    l.new(co.outputs['Object'], mp.inputs[0]); l.new(mp.outputs[0], t.inputs[0]); l.new(t.outputs['Color'], sep.inputs[0])
    def mix(kind, a, b, f):
        x = n.new('ShaderNodeMix'); x.data_type, x.blend_type = 'RGBA', kind
        for k, v in (('A', a), ('B', b), ('Factor', f)):
            if hasattr(v, 'is_linked'): l.new(v, x.inputs[k])
            else: x.inputs[k].default_value = v
        return x.outputs['Result']
    def calc(op, a, b):
        x = n.new('ShaderNodeMath'); x.operation = op
        for i, v in enumerate((a, b)):
            if hasattr(v, 'is_linked'): l.new(v, x.inputs[i])
            else: x.inputs[i].default_value = v
        return x.outputs[0]
    c = mix('LIGHTEN', base, (0.12, 0.046, 0.012, 1), 0.7)
    if walked: c = mix('MIX', c, (0.36, 0.205, 0.08, 1), calc('MULTIPLY', sep.outputs['Blue'], 0.3))
    g = n.new('ShaderNodeCombineColor')
    for i in range(3): l.new(calc('MULTIPLY', sep.outputs['Red'], 2.0) if walked else calc('ADD', sep.outputs['Red'], 0.32), g.inputs[i])
    l.new(mix('MULTIPLY', c, g.outputs[0], 1.0), p.inputs['Base Color'])
    k = calc('ADD', rough, calc('MULTIPLY', calc('SUBTRACT', sep.outputs['Green'], 0.5), 0.7)); l.new(k, p.inputs['Roughness'])


def chips(where, mat):
    """Knocks in the gloss paint. where = (origin, direction along the wall, facing the room, how many, how far along)."""
    r = random.Random(9)
    for (x, y), (dx, dy), (nx, ny), count, span in where:
        for _ in range(count):
            u, z, a, b = r.uniform(0, span), r.choice((r.uniform(0.02, 0.05), r.uniform(0.13, 0.166))), r.uniform(0.004, 0.018), r.uniform(0.003, 0.008)
            v = [(x + dx * (u + a * q * math.cos(k)) + nx * 0.0006, y + dy * (u + a * q * math.cos(k)) + ny * 0.0006, z + b * q * math.sin(k)) for k, q in ((i * PI / 4.5, r.uniform(0.5, 1.2)) for i in range(9))]
            mesh('chip', v, [tuple(range(9))], mat)


# --- packing -------------------------------------------------------------------------------------------
STROKES = {  # marker-pen capitals on a grid 1 wide and 1.5 high
    'M': [[(0, 0), (0.08, 1.5), (0.5, 0.55), (0.95, 1.5), (1, 0)]], 'U': [[(0, 1.5), (0.05, 0.3), (0.45, 0), (0.9, 0.3), (0.95, 1.5)]],
    'S': [[(0.9, 1.3), (0.5, 1.5), (0.1, 1.2), (0.45, 0.8), (0.9, 0.4), (0.5, 0), (0.05, 0.2)]], 'I': [[(0.45, 0), (0.5, 1.5)]],
    'C': [[(0.95, 1.25), (0.5, 1.5), (0.05, 0.8), (0.4, 0.02), (0.95, 0.25)]], 'B': [[(0.05, 0), (0.05, 1.5)], [(0.05, 1.48), (0.8, 1.2), (0.1, 0.8)], [(0.1, 0.8), (0.95, 0.4), (0.05, 0)]],
    'O': [[(0.5, 1.5), (0.05, 0.8), (0.45, 0), (0.95, 0.7), (0.5, 1.48)]], 'K': [[(0.05, 0), (0.08, 1.5)], [(0.9, 1.5), (0.1, 0.7)], [(0.25, 0.85), (0.95, 0)]],
    'A': [[(0, 0), (0.5, 1.5), (1, 0)], [(0.2, 0.5), (0.85, 0.55)]], 'T': [[(0, 1.45), (1, 1.5)], [(0.5, 1.48), (0.46, 0)]], "'": [[(0.5, 1.6), (0.42, 1.2)]],
    'E': [[(0.05, 0), (0.05, 1.5)], [(0.05, 1.47), (0.9, 1.5)], [(0.05, 0.8), (0.7, 0.82)], [(0.05, 0.02), (0.95, 0.05)]], 'L': [[(0.08, 1.5), (0.05, 0.02), (0.9, 0.05)]],
    'R': [[(0.05, 0), (0.05, 1.5)], [(0.05, 1.48), (0.9, 1.2), (0.1, 0.75)], [(0.35, 0.78), (0.95, 0)]], 'N': [[(0, 0), (0.05, 1.5), (0.9, 0), (0.95, 1.5)]], 'X': [[(0, 1.5), (0.95, 0)], [(0.9, 1.5), (0.02, 0)]],
    'D': [[(0.05, 0), (0.05, 1.5)], [(0.05, 1.48), (0.95, 0.8), (0.05, 0.02)]], 'G': [[(0.95, 1.25), (0.5, 1.5), (0.05, 0.8), (0.4, 0.02), (0.95, 0.3), (0.95, 0.7), (0.6, 0.7)]],
}


def scrawl(text, at, size, ink, lean=0.0):
    """Marker pen on the side of a box that faces the window. at = centre."""
    step = size * 0.92
    for i, ch in enumerate(text):
        for line in STROKES.get(ch, []):
            pts = [(at[0] + (i - len(text) / 2) * step + x * size * 0.68 + R.uniform(-0.002, 0.002), at[1], at[2] + (y - 0.75) * size * 0.68 + lean * (i - len(text) / 2) * step + R.uniform(-0.002, 0.002)) for x, y in line]
            o = tube('marker', pts, 0.0048 * size / 0.09, ink)
            for p in o.data.splines[0].bezier_points:
                p.handle_left_type = p.handle_right_type = 'VECTOR' if ch in 'MAKNX' else 'AUTO'
            o.location.y, o.scale.y = at[1] * 0.9, 0.1


def carton(w, d, h, at, turn, mats, label=None, open_=False, size=0.09, flaps=(0.5, 0.9, -0.3, 1.1)):
    skin, tape, ink, dark = mats
    with assembly(at, turn):
        if open_:
            t = 0.006
            box('carton', (w, d, 0.006), (0, 0, 0), skin, 0)
            for s in (-1, 1):
                box('carton', (w, t, h), (0, s * (d / 2 - t / 2), 0), skin, 0.002)
                box('carton', (t, d, h), (s * (w / 2 - t / 2), 0, 0), skin, 0.002)
            for i, a in enumerate(flaps):  # front, back, left, right; the angle is measured from flat outwards
                side = i < 2; s = -1 if i % 2 == 0 else 1
                L = (d if side else w) * 0.46
                run = (w if side else d) - 0.012
                n = 8
                v = []
                for j in range(n + 1):  # a flap bends a little along its length
                    k = j / n; an = a + 0.25 * k * k
                    q = L * k
                    out_, up = q * math.cos(an), q * math.sin(an)
                    for e in (-1, 1):
                        v.append((e * run / 2 * (1 - 0.02 * k), s * (d / 2 + out_), h + up) if side else (s * (w / 2 + out_), e * run / 2 * (1 - 0.02 * k), h + up))
                o = mesh('carton', v, [(2 * j, 2 * j + 1, 2 * j + 3, 2 * j + 2) for j in range(n)], skin, True)
                o.modifiers.new('t', 'SOLIDIFY').thickness = 0.005
        else:
            o = box('carton', (w, d, h), (0, 0, 0), skin, 0.007)
            box('seam', (w - 0.01, 0.003, 0.001), (0, 0, h - 0.0002), dark, 0)
            box('tape', (w + 0.0016, 0.05, 0.0012), (0, 0.002, h), tape, 0)
            for s in (-1, 1):
                box('tape', (0.0012, 0.05, 0.075), (s * (w / 2 + 0.0006), 0.002, h - 0.075), tape, 0)
        if label:
            scrawl(label, (R.uniform(-0.02, 0.02), -d / 2 - 0.0012, h * 0.56), size, ink, R.uniform(-0.03, 0.05))


def stave(name, bars, seed):
    """Hand-written music paper: ruled lines, then as many lines of notes as have been written."""
    def draw(x, y, np):
        r = np.random.default_rng(seed)
        c = np.ones(x.shape + (3,)) * (0.8, 0.77, 0.68) * (0.96 + 0.04 * r.random(x.shape))[..., None]
        dark = np.zeros(x.shape, bool)
        X, Y = x * 0.23, y * 0.31
        for k in range(9):
            base = 0.278 - k * 0.031
            for q in range(5):
                dark |= (np.abs(Y - base + q * 0.0028) < 0.00032) & (X > 0.014) & (X < 0.216)
            if k < bars:
                px, z = 0.03, base - 0.006
                while px < (0.21 if k < bars - 1 else 0.11):
                    z = min(base + 0.004, max(base - 0.016, z + r.uniform(-0.005, 0.005)))
                    dark |= ((X - px) ** 2 / 1.9 ** 2 + ((Y - z) + 0.25 * (X - px)) ** 2 / 1.3 ** 2 < 1e-6)
                    dark |= (np.abs(X - px - 0.0016) < 0.0003) & (Y > z) & (Y < z + 0.0105)
                    if r.random() < 0.3: dark |= (np.abs(X - px - 0.006) < 0.0003) & (Y < base) & (Y > base - 0.0112)
                    px += r.uniform(0.007, 0.014)
        c[dark] = (0.03, 0.03, 0.05)
        return [c[..., i] for i in range(3)]
    return painted(name, 0.23, 0.31, draw, 0.75)[0]


def page(at, turn, mat, curl=0.012, tilt=(0, 0)):
    v, n = [], 8
    for j in range(n + 1):
        for i in range(n + 1):
            u, w = i / n - 0.5, j / n - 0.5
            v.append((u * 0.23, w * 0.31, curl * (4 * u * u * (0.6 + w) + 2.2 * max(0, w) ** 2)))
    o = mesh('page', v, [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)], mat, True)
    o.modifiers.new('t', 'SOLIDIFY').thickness = 0.0006
    o.location, o.rotation_euler = at, (tilt[0], tilt[1], turn)
    return o


def scores(at, n, turn, tones, paper, string=None):
    """A pile of sheet music, tied or not."""
    z = 0
    with assembly(at, turn):
        for i in range(n):
            t, a = R.uniform(0.004, 0.018), R.uniform(-0.07, 0.07) * (0.4 if string else 1.4)
            dx, dy = R.uniform(-0.008, 0.008), R.uniform(-0.008, 0.008)
            box('score', (0.225, 0.3, t * 0.8), (dx, dy, z + t * 0.1), paper, 0.0008, (0, 0, a))
            for q in (0, t * 0.9): box('score', (0.23, 0.305, t * 0.1), (dx, dy, z + q), R.choice(tones), 0, (0, 0, a))
            z += t + 0.0006
        if string:
            for w, d in ((0.24, 0.005), (0.005, 0.315)):
                box('string', (w, d, z + 0.004), (0, 0, 0), string, 0.002)
            for s in (-1, 1):
                tube('string', [(0, 0, z + 0.004), (s * 0.03, 0.016, z + 0.022), (s * 0.045, -0.004, z + 0.008), (0, 0, z + 0.005)], 0.0022, string)
    return z


def folded(at, turn, w, d, layers, t, mat):
    """Cloth folded in a pile: soft, rounded at the folds, not quite square."""
    with assembly(at, turn):
        for i in range(layers):
            v, f, nx, ny = [], [], 22, 12
            for side in (0, 1):
                for j in range(ny + 1):
                    for k in range(nx + 1):
                        x, y = math.sin((k / nx - 0.5) * PI), math.sin((j / ny - 0.5) * PI)
                        e = max(0.0, 1 - abs(x) ** 16) ** 0.5 * max(0.0, 1 - abs(y) ** 18) ** 0.5
                        sag = 0.12 * math.sin(x * 4 + i * 2.1) + 0.1 * math.sin(y * 5 + i)
                        v.append((x * w / 2 + 0.004 * math.sin(y * 6 + i), y * d / 2 + 0.005 * math.sin(x * 5 + i * 1.7), i * t + t / 2 + (1 if side else -1) * t / 2 * e * (1 + sag * side)))
                q = side * (nx + 1) * (ny + 1)
                f += [(q + j * (nx + 1) + k, q + j * (nx + 1) + k + 1, q + (j + 1) * (nx + 1) + k + 1, q + (j + 1) * (nx + 1) + k) for j in range(ny) for k in range(nx)]
            mesh('folded', v, f, mat, True)


def sleeve(e, x, top, length, r, mat, seed):
    """An empty sleeve: flat, creased at the elbow, wider at the cuff. e = which side."""
    v, f, rows, sides = [], [], 30, 28
    for j in range(rows + 1):
        k = j / rows
        cx, cy, z = x + e * (0.03 * math.sin(k * 2.2) - 0.022 * k), -0.006 - 0.012 * math.sin(k * PI), top - length * k
        w = r * (1.12 - 0.3 * k + 0.22 * max(0, k - 0.75)) * (0.55 + 0.45 * min(1, k / 0.1))
        for i in range(sides):
            a = 2 * PI * i / sides
            crease = 0.006 * math.sin(k * 34 + a * 2 + seed) * math.exp(-((k - 0.5) / 0.2) ** 2) + 0.004 * math.sin(a * 3 + k * 5 + seed)
            v.append((cx + w * math.cos(a), cy + w * 0.35 * math.sin(a) + crease, z + 0.01 * math.cos(a) * e))
    for j in range(rows): f += [(j * sides + i, j * sides + (i + 1) % sides, (j + 1) * sides + (i + 1) % sides, (j + 1) * sides + i) for i in range(sides)]
    mesh('sleeve', v, f, mat, True).modifiers.new('t', 'SOLIDIFY').thickness = 0.0025


def garment(at, turn, length, shoulder, hem, mat, sleeves=0.0, thick=0.06, seed=0, neck=0.05, full=False):
    """Clothes on a wire hanger. at = the hook."""
    wire = bpy.data.materials.get('wire hanger') or material('wire hanger', (0.55, 0.56, 0.58), 0.3, 1.0)
    with assembly(at, turn):
        s = shoulder / 2
        tube('hanger', [(0.02, 0, -0.02), (0.012, 0, 0.012), (-0.012, 0, 0.008), (0, 0, -0.03), (0, 0, -0.07)], 0.0016, wire)
        o = tube('hanger', [(-s * 0.95, 0, -0.17), (0, 0, -0.07), (s * 0.95, 0, -0.17), (-s * 0.95, 0, -0.17)], 0.0016, wire)
        for p in o.data.splines[0].bezier_points: p.handle_left_type = p.handle_right_type = 'VECTOR'
        if not mat: return
        v, f, sides, rows = [], [], 224, 90
        drape = random.Random(seed); pleat = [drape.uniform(0.55, 1.3) for _ in range(9)]
        for j in range(rows + 1):
            k = j / rows
            if k < 0.12: q = 0; c = k / 0.12; wd, z = neck + (s - neck) * c ** 0.8, -0.075 - 0.1 * c ** 1.6
            else:
                q = (k - 0.12) / 0.88; z = -0.175 - (length - 0.175) * q
                waist = 0.2 * math.exp(-((q - 0.33) / 0.16) ** 2)
                wd = (s * (1 - q) + hem / 2 * q) * (1 - waist)
                if full:  # fitted to the waist, then a full skirt
                    wd = s * (0.8 - 0.28 * min(1, q / 0.24) ** 0.8) if q < 0.24 else s * 0.52 + (hem / 2 - s * 0.52) * ((q - 0.24) / 0.76) ** 0.62
            skirt = max(0.0, (q - 0.24) / 0.76) if full else 0.35 * q
            for i in range(sides):
                a = 2 * PI * i / sides
                u = (math.cos(a) + 1) / 2 * 7.0  # where across the front, in pleats
                e = u % 1; h = pleat[int(u)] * (1 - e) + pleat[int(u) + 1] * e
                fold = h * math.sin(2 * PI * (u + 0.1 * math.sin(k * 5 + seed)))
                y = thick / 2 * (0.5 + 0.9 * k) * math.sin(a)
                y -= (0.004 + 0.024 * skirt ** 0.8) * fold * abs(math.sin(a)) ** 0.5 * (1 if k > 0.12 else 0)
                y += 0.004 * math.sin(k * 21 + 5 * math.cos(a) + seed) * math.exp(-((q - 0.2) / 0.1) ** 2)  # pulls at the waist
                if full and k < 0.12 and math.sin(a) < 0: z_ = z - 0.07 * (1 - k / 0.12) * (1 - math.cos(a) ** 2)  # scooped neck
                else: z_ = z
                v.append((wd * math.cos(a) * (1 + 0.03 * skirt * fold), y, z_ + 0.012 * skirt * fold + 0.006 * math.sin(a * 5 + seed) * k))
        for j in range(rows):
            f += [(j * sides + i, j * sides + (i + 1) % sides, (j + 1) * sides + (i + 1) % sides, (j + 1) * sides + i) for i in range(sides)]
        mesh('garment', v, f, mat, True).modifiers.new('t', 'SOLIDIFY').thickness = 0.003
        if full:  # the seam at the waist
            z = -0.175 - (length - 0.175) * 0.24
            t = thick / 2 * (0.5 + 0.9 * 0.33) + 0.005
            tube('garment', [((s * 0.525) * math.cos(2 * PI * i / 24), t * math.sin(2 * PI * i / 24), z) for i in range(25)], 0.0045, mat)
        for e in (-1, 1) if sleeves else ():
            sleeve(e, e * (s * 0.76 if full else s - 0.03), -0.165, sleeves, 0.052, mat, seed + e)


# --- music -----------------------------------------------------------------------------------------------
def outline(k):
    """Half width of a violin's body, k = 0 at the bottom and 1 at the neck."""
    pts = ((0, 0), (0.02, 0.045), (0.07, 0.078), (0.15, 0.099), (0.24, 0.104), (0.33, 0.096), (0.395, 0.083), (0.42, 0.081), (0.435, 0.068), (0.49, 0.057), (0.56, 0.055), (0.62, 0.061), (0.665, 0.074), (0.685, 0.0735), (0.75, 0.082), (0.82, 0.084), (0.9, 0.073), (0.95, 0.054), (0.985, 0.028), (1, 0))
    for (a, u), (b, w) in zip(pts, pts[1:]):
        if k <= b: return u + (w - u) * (k - a) / (b - a)
    return 0


def violin(at, turn, lean=0.1):
    """Upright, strings to the front. at = the bottom of the body."""
    varnish = material('varnish', (0.34, 0.085, 0.014), 0.24, Coat_Weight=0.8, Coat_Roughness=0.06)
    n, l = varnish.node_tree.nodes, varnish.node_tree.links
    co, mp, wv, ramp = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeMapping'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeValToRGB')
    mp.inputs['Scale'].default_value = (90, 1, 3); wv.inputs['Scale'].default_value = 3
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (0.3, 0.05, 0.002, 1), (0.72, 0.22, 0.012, 1)
    l.new(co.outputs['Object'], mp.inputs[0]); l.new(mp.outputs[0], wv.inputs['Vector']); l.new(wv.outputs[0], ramp.inputs[0]); l.new(ramp.outputs[0], n['Principled BSDF'].inputs['Base Color'])
    ebony, steel, pale = material('ebony', (0.012, 0.01, 0.009), 0.28), material('string', (0.7, 0.68, 0.6), 0.25, 1.0), material('bridge', (0.62, 0.42, 0.2), 0.5)
    with assembly(at, turn, (-lean, 0)):
        L, nz, nx, v, f = 0.355, 70, 16, [], []
        for face in (-1, 1):  # front and back, both arched
            for j in range(nz + 1):
                k = j / nz; w = outline(k)
                for i in range(nx + 1):
                    u = i / nx * 2 - 1
                    v.append((u * w, face * (0.016 + 0.013 * (1 - u * u) ** 1.4 * math.sin(PI * min(1, max(0, k))) ** 0.5), k * L))
        S = nx + 1
        for q in (0, (nz + 1) * S):
            f += [(q + j * S + i, q + j * S + i + 1, q + (j + 1) * S + i + 1, q + (j + 1) * S + i) for j in range(nz) for i in range(nx)]
        o = (nz + 1) * S
        for i in (0, nx):
            f += [(j * S + i, (j + 1) * S + i, o + (j + 1) * S + i, o + j * S + i) for j in range(nz)]
        mesh('violin', v, f, varnish, True)
        edge = [(outline(j / 60) * 1.01, j / 60 * L) for j in range(61)]
        for y in (-0.0165, 0.0165):
            o = tube('violin edge', [(x, y, z) for x, z in edge] + [(-x, y, z) for x, z in edge[::-1]], 0.0021, varnish)
            for p in o.data.splines[0].bezier_points: p.handle_left_type = p.handle_right_type = 'VECTOR'
        for s in (-1, 1):  # sound holes
            tube('violin hole', [(s * 0.02, -0.0285, 0.222), (s * 0.026, -0.0285, 0.229), (s * 0.031, -0.0275, 0.217), (s * 0.035, -0.0268, 0.19), (s * 0.04, -0.0255, 0.163), (s * 0.047, -0.024, 0.152), (s * 0.052, -0.0225, 0.161)], 0.0024, ebony)
        box('violin neck', (0.026, 0.02, 0.15), (0, -0.012, L - 0.01), varnish, 0.008)
        box('violin board', (0.036, 0.007, 0.27), (0, -0.036, 0.225), ebony, 0.003, (0.03, 0, 0))
        box('violin tail', (0.04, 0.007, 0.11), (0, -0.036, 0.018), ebony, 0.003, (0.05, 0, 0))
        box('violin bridge', (0.042, 0.004, 0.034), (0, -0.046, 0.168), pale, 0.0015, (PI / 2 * 0, 0, 0))
        lathe('violin rest', [(0, 0), (0.032, 0.001), (0.036, 0.006), (0.03, 0.009), (0, 0.004)], (-0.04, -0.034, 0.035), ebony, 32).rotation_euler = (PI / 2, 0, 0)
        for i in range(4):
            x = (i - 1.5) * 0.0085
            tube('violin string', [(x, -0.045, 0.125), (x, -0.0535, 0.185), (x * 0.55, -0.043, 0.5)], 0.0007, steel)
        box('violin pegbox', (0.025, 0.024, 0.075), (0, -0.018, 0.492), varnish, 0.006, (-0.14, 0, 0))
        tube('violin scroll', [(0, 0.017 * (1 - q / 15) * math.cos(q * 0.75 + 2.6) - 0.014, 0.582 + 0.017 * (1 - q / 15) * math.sin(q * 0.75 + 2.6)) for q in range(14)], 0.0095, varnish)
        for i, s in enumerate((-1, 1, -1, 1)):
            box('violin peg', (0.042, 0.005, 0.005), (s * 0.02, -0.02, 0.508 + i * 0.014), ebony, 0.002)
            box('violin peg', (0.016, 0.005, 0.014), (s * 0.044, -0.02, 0.504 + i * 0.014), ebony, 0.0025)
        for e in (-1, 1): lathe('violin scroll', [(0, 0), (0.0135, 0), (0.0135, 0.005), (0.008, 0.007), (0.007, 0.011), (0, 0.011)], (e * 0.007, -0.014, 0.582), varnish, 28).rotation_euler = (0, e * PI / 2, 0)
        box('clip', (0.026, 0.012, 0.02), (0.012, -0.037, 0.556), ebony, 0.004)
        o = lathe('led', [(0.0075 * math.sin(PI * q / 10), -0.0075 * math.cos(PI * q / 10)) for q in range(11)], (0.012, -0.044, 0.568), glow('led', (0.0, 1.0, 0.03), 2.4), 16)
        o.lightgroup, o.visible_diffuse = group('tuner'), False


def violin_stand(at, turn):
    beech = scanned('plywood', 0.5, tint=(0.95, 0.72, 0.46), val=1.3, sat=0.9, rough_add=-0.2)
    felt = material('felt', (0.03, 0.09, 0.05), 0.95)
    with assembly(at, turn):
        for i in range(4):
            a = PI / 4 + i * PI / 2
            c, s = math.cos(a), math.sin(a)
            tube('stand foot', [(0, 0, 0.13), (c * 0.07, s * 0.07, 0.115), (c * 0.14, s * 0.14, 0.03), (c * 0.185, s * 0.185, 0.014)], 0.013, beech)
        lathe('stand post', [(0, 0.07), (0.022, 0.075), (0.03, 0.1), (0.03, 0.17), (0.02, 0.19), (0.026, 0.205), (0.019, 0.225), (0.016, 0.33), (0.021, 0.42), (0.016, 0.52), (0.024, 0.545), (0.019, 0.56), (0.019, 0.6), (0, 0.6)], (0, 0.05, 0), beech, 40)
        box('stand back', (0.045, 0.014, 0.55), (0, 0.062, 0.56), beech, 0.005)
        for s in (-1, 1):  # two arms the instrument sits in
            tube('stand arm', [(0, 0.055, 0.6), (s * 0.055, 0.045, 0.592), (s * 0.075, 0.0, 0.588), (s * 0.075, -0.05, 0.592), (s * 0.075, -0.062, 0.625)], 0.0095, beech)
            tube('stand felt', [(s * 0.075, 0.01, 0.589), (s * 0.075, -0.045, 0.592)], 0.0125, felt)
            tube('stand yoke', [(0, 0.062, 1.09), (s * 0.03, 0.05, 1.092), (s * 0.034, 0.01, 1.096), (s * 0.03, -0.018, 1.105)], 0.0075, beech)
        tube('stand hook', [(0.022, 0.06, 1.07), (0.13, 0.05, 1.07), (0.14, 0.02, 1.072), (0.14, 0.01, 1.092)], 0.005, beech)


def bow(at, turn):
    """Hangs from its tip end by the hook."""
    stick, hair, ebony = material('stick', (0.24, 0.06, 0.018), 0.25, Coat_Weight=0.6), material('hair', (0.82, 0.78, 0.66), 0.5), material('frog', (0.012, 0.01, 0.009), 0.3)
    with assembly(at, turn, (0, 0.03)):
        tube('bow', [(0, 0, 0), (0.004, 0, -0.2), (0.006, 0, -0.42), (0, 0, -0.68)], 0.0042, stick)
        box('bow', (0.026, 0.006, 0.012), (-0.011, 0, -0.012), stick, 0.002); box('bow', (0.026, 0.01, 0.045), (-0.013, 0, -0.655), ebony, 0.003)
        box('bow', (0.0035, 0.008, 0.64), (-0.023, 0, -0.645), hair, 0)


def music_stand(at, turn, sheets):
    """The player stands on the +x side."""
    black, chrome = material('stand black', (0.018, 0.019, 0.021), 0.38, 0.5), material('chrome', (0.6, 0.62, 0.65), 0.18, 1.0)
    enamel, inside = material('lamp enamel', (0.72, 0.74, 0.74), 0.22, Coat_Weight=0.5), material('lamp inside', (0.92, 0.94, 0.95), 0.35)
    before = set(bpy.data.objects)
    with assembly(at, turn):
        for i in range(3):
            a = 0.5 + i * 2 * PI / 3
            c, s = math.cos(a), math.sin(a)
            tube('music stand', [(c * 0.02, s * 0.02, 0.3), (c * 0.13, s * 0.13, 0.19), (c * 0.25, s * 0.25, 0.012)], 0.0075, black)
            tube('music stand', [(c * 0.014, s * 0.014, 0.11), (c * 0.13, s * 0.13, 0.185)], 0.004, chrome)
        lathe('music stand', [(0, 0.09), (0.013, 0.09), (0.013, 0.72), (0.02, 0.725), (0.02, 0.765), (0.009, 0.77), (0.009, 1.1), (0, 1.1)], (0, 0, 0), black, 32)
        with assembly((0.0, 0, 1.0), 0, (0, -0.42)):  # the desk leans away from the player
            box('music desk', (0.004, 0.52, 0.34), (0, 0, 0), black, 0.0015)
            box('music desk', (0.055, 0.52, 0.004), (0.026, 0, 0), black, 0.0015); box('music desk', (0.004, 0.52, 0.018), (0.052, 0, 0), black, 0.001)
            for y, m, r in ((-0.125, 0, 0.02), (0.115, 1, -0.03), (0.02, 2, 0.05)):
                o = page((0, 0, 0), 0, sheets[m], 0.008)
                o.matrix_world = Matrix.Translation((0.008 + 0.003 * m, y, 0.165)) @ Euler((r, 0, 0)).to_matrix().to_4x4() @ Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
        # Clamp, bent neck and shade
        box('lamp clamp', (0.05, 0.04, 0.05), (-0.13, 0.17, 1.27), enamel, 0.006); box('lamp clamp', (0.03, 0.03, 0.012), (-0.1, 0.17, 1.255), black, 0.004)
        # A jointed arm, tall enough to keep the lamp out of the player's face
        tube('lamp neck', [(-0.13, 0.17, 1.3), (-0.13, 0.17, 1.36)], 0.009, chrome)
        for y in (-0.011, 0.011):
            tube('lamp arm', [(-0.13, 0.17 + y, 1.355), (-0.47, 0.15 + y, 1.7)], 0.0048, enamel); tube('lamp arm', [(-0.47, 0.15 + y, 1.7), (-0.3, 0.09 + y, 1.93)], 0.0048, enamel)
        for c in ((-0.13, 0.17, 1.36), (-0.47, 0.15, 1.7), (-0.3, 0.09, 1.93)):
            lathe('lamp joint', [(0, -0.02), (0.016, -0.018), (0.018, 0), (0.016, 0.018), (0, 0.02)], c, black, 24).rotation_euler = (PI / 2, 0, 0)
        tube('lamp cable', [(-0.14, 0.18, 1.27), (-0.12, 0.13, 1.1), (-0.02, 0.02, 0.88), (0.018, 0.012, 0.6), (-0.018, 0.014, 0.35), (0.02, 0.06, 0.1), (0.05, 0.22, 0.008)], 0.0032, black)
        with assembly((-0.275, 0.08, 1.9), 0, (0.0, -0.3)):  # opens downwards and towards the player
            o = lathe('lamp cup', [(0, 0.03), (0.022, 0.028), (0.028, 0.0), (0.05, -0.035), (0.088, -0.075)], (0, 0, 0), enamel, 56); o.modifiers.new('t', 'SOLIDIFY').thickness = 0.002
            lathe('lamp lining', [(0.0, -0.004), (0.026, -0.006), (0.047, -0.037), (0.084, -0.0745)], (0, 0, 0), inside, 56)
            o = lathe('lamp bulb', [(0.034 * math.sin(PI * q / 14), -0.055 - 0.034 * math.cos(PI * q / 14)) for q in range(15)], (0, 0, 0), glow('clamp bulb', (0.78, 0.9, 1.0), 26), 32)
            o.lightgroup, o.visible_diffuse, o.visible_shadow = group('clamp'), False, False
            cold = (0.80, 0.91, 1.0)
            main = lamp('clamp', (0, 0, -0.052), MAIN, cold, 0.022, kind='SPOT', spot=(math.radians(160), 0.9))  # the rim of the shade trims it
            spill = lamp('clamp:spill', (0, 0, 0.1), SPILL, cold, 0.05)  # out through the vents
            far = lamp('clamp:far', (0, 0, -0.06), FAR, cold, 0.02, kind='SPOT', spot=(math.radians(16), 0.6))  # aimed in build()
            near = lamp('clamp:near', (0, 0, -0.09), 9, cold, 0.035)  # what is right under the bulb, held back so the notes can be read
            near_things = [o for o in bpy.data.objects if o.name.startswith(('page', 'music desk', 'lamp ')) and o not in before]
            for l, state in ((main, 'EXCLUDE'), (spill, 'EXCLUDE'), (far, 'EXCLUDE'), (near, 'INCLUDE')):
                c = bpy.data.collections.new('under ' + state)
                for o in near_things: c.objects.link(o)
                for q in c.collection_objects: q.light_linking.link_state = state
                l.light_linking.receiver_collection = c


# --- the room ---------------------------------------------------------------------------------------------
def build(cast=True):
    trim = shell(wall=(0.46, 0.55, 0.66), trim=(0.84, 0.78, 0.62), ceiling=(0.5, 0.62, 0.78), floor='plank_flooring_02', floor_tint=(0.82, 0.76, 0.7), wainscot=False, floor_size=2.8)
    gloss = trim.node_tree.nodes['Principled BSDF'].inputs
    gloss['Coat Weight'].default_value, gloss['Coat Roughness'].default_value = 0.4, 0.18
    feet = wear(); worn(bpy.data.objects['floor'].data.materials[0], feet)
    RAIL = 2.3
    paint('wall back', W, RAIL, (-W / 2, D - 0.003, 0), 0, [(0.62, 1.62, 0.5, 0.66), (1.27, 1.84, 0.42, 0.32), (1.24, 1.38, 0.32, 0.42), (1.86, 1.62, 0.5, 0.7), (2.42, 1.66, 0.28, 0.38)],
          [(1.52, 0.96, 0.16, 0.12), (1.64, 0.93, 0.1, -0.2), (2.2, 0.72, 0.14, 0.5)], 3)
    paint('wall left', D, RAIL, (-W / 2 + 0.003, 0, 0), PI / 2, [(1.5, 1.6, 0.8, 0.55)], [(2.62, 0.9, 0.18, 0.1), (3.5, 0.86, 0.14, -0.4)], 5)
    paint('wall right', D, RAIL, (W / 2 - 0.003, D, 0), -PI / 2, [(3.75, 1.62, 0.36, 0.5)], [(2.9, 0.74, 0.12, 0.3)], 8)
    # Chimney breast, long since boarded up, on the right
    bx, b0, b1 = 2.32, 1.55, 2.95
    plain = scanned('beige_wall_001', 1.6, tint=(0.46, 0.55, 0.66), sat=0.35, val=1.25)
    box('breast', (W / 2 - bx, b1 - b0, H), ((bx + W / 2) / 2, (b0 + b1) / 2, 0), plain, 0.004)
    paint('breast face', b1 - b0, RAIL, (bx - 0.003, b1, 0), -PI / 2, [(0.72, 1.62, 0.78, 0.62)], [(0.5, 0.62, 0.18, 0.1), (0.66, 0.7, 0.1, -0.4)], 13)
    paint('breast near', W / 2 - bx, RAIL, (bx, b0 - 0.003, 0), 0, seed=14)
    paint('breast far', W / 2 - bx, RAIL, (W / 2, b1 + 0.003, 0), PI, seed=15)
    def rail(z, h, t):
        box('trim', (W, t, h), (0, D - t / 2, z), trim, 0.005)
        box('trim', (t, D, h), (-W / 2 + t / 2, D / 2, z), trim, 0.005)
        box('trim', (t, D, h), (W / 2 - t / 2, D / 2, z), trim, 0.005)
        box('trim', (t, b1 - b0 + 2 * t, h), (bx - t / 2, (b0 + b1) / 2, z), trim, 0.005)
        for y in (b0 - t / 2, b1 + t / 2): box('trim', (W / 2 - bx, t, h), ((bx + W / 2) / 2, y, z), trim, 0.005)
    rail(RAIL - 0.01, 0.035, 0.022); rail(RAIL + 0.025, 0.014, 0.034)
    for z, h, t in ((0, 0.17, 0.026), (0.17, 0.02, 0.018), (H - 0.05, 0.05, 0.13), (H - 0.1, 0.05, 0.08), (H - 0.15, 0.05, 0.035)):
        box('trim', (t, b1 - b0 + 2 * t, h), (bx - t / 2, (b0 + b1) / 2, z), trim, 0.008)
        for y in (b0 - t / 2, b1 + t / 2): box('trim', (W / 2 - bx, t, h), ((bx + W / 2) / 2, y, z), trim, 0.008)
    door(trim, tint=(0.8, 0.41, 0.045))
    chips((((-1.3, D - 0.026), (1, 0), (0, -1), 16, 1.4), ((1.18, D - 0.026), (1, 0), (0, -1), 5, 0.25), ((-W / 2 + 0.026, 0.4), (0, 1), (1, 0), 14, 3.2),
           ((bx - 0.026, b0), (0, 1), (-1, 0), 13, b1 - b0), ((W / 2 - 0.026, 0.2), (0, 1), (-1, 0), 9, 1.3)), material('bare', (0.1, 0.06, 0.03), 0.8))
    black, brass, steel, white = material('black', (0.02, 0.02, 0.022), 0.4), material('brass', (0.6, 0.4, 0.15), 0.3, 1.0), material('steel', (0.5, 0.5, 0.52), 0.35, 1.0), material('plastic', (0.78, 0.77, 0.72), 0.35)
    # The latch, the letter flap, the switch and a double socket
    box('latch', (0.09, 0.034, 0.075), (0.31, D - 0.07, 1.27), brass, 0.006); box('latch', (0.05, 0.03, 0.09), (0.225, D - 0.08, 1.2625), brass, 0.005)
    lathe('latch', [(0, 0), (0.014, 0), (0.017, 0.012), (0.012, 0.02), (0, 0.021)], (0.325, D - 0.087, 1.307), brass, 24).rotation_euler = (PI / 2, 0, 0)
    box('flap', (0.24, 0.012, 0.055), (0.68, D - 0.064, 0.815), brass, 0.004)
    box('switch', (0.085, 0.012, 0.085), (0.02, D - 0.008, 1.2), white, 0.004); box('switch', (0.02, 0.012, 0.035), (0.02, D - 0.014, 1.225), white, 0.003, (0.15, 0, 0))
    box('socket', (0.145, 0.014, 0.085), (-0.62, D - 0.008, 0.28), white, 0.004)
    # Nails, one or two left behind, and the holes the others left
    for x, z, nail in ((-1.98, 1.92, 0), (-1.33, 1.96, 1), (-1.36, 1.56, 0), (-0.74, 1.94, 1), (-0.18, 1.82, 0), (-0.6, 2.05, 0), (-1.62, 1.7, 0)):
        lathe('hole', [(0, 0), (0.0055, 0), (0.008, 0.001), (0, 0.0012)], (x, D - 0.0032, z), black if not nail else white, 16).rotation_euler = (PI / 2, 0, 0)
        if nail: tube('nail', [(x, D, z), (x, D - 0.03, z + 0.008)], 0.0018, steel); lathe('nail', [(0, 0), (0.0045, 0), (0, 0.001)], (x, D - 0.03, z + 0.008), steel, 12).rotation_euler = (PI / 2, 0, 0)

    # Where the rug was, the boards kept their colour. The rug itself is rolled up in the corner
    fresh = scanned('plank_flooring_02', 2.8, tint=(0.56, 0.44, 0.35), val=0.85, bump=0.8, rough_add=0.03); worn(fresh, feet, False)
    o = mesh('rug mark', [(x, y - D / 2, 0.0008) for x, y in ((-1.06, 0.86), (1.32, 0.93), (1.28, 2.62), (-1.09, 2.55))], [(0, 1, 2, 3)], fresh); o.location.y = D / 2
    rust = scanned('poly_wool_herringbone', 0.5, tint=(0.8, 0.2, 0.06), sat=0.5, val=1.2, sheen=0.2)
    cream, twine = scanned('knitted_fleece', 0.4, tint=(0.9, 0.8, 0.62), sat=0.4), material('twine', (0.5, 0.36, 0.18), 0.9)
    with assembly((-2.3, 4.24, 0), 0, (-0.01, 0.045)):
        v, f, n = [], [], 220
        for k in range(n + 1):
            a = k * 2 * PI * 6 / n; r = 0.018 + 0.075 * k / n + 0.0018 * math.sin(a * 3)
            v += [(r * math.cos(a), r * math.sin(a), 0.01 + 0.012 * math.sin(a * 0.7)), (r * math.cos(a), r * math.sin(a), 1.72 + 0.014 * math.sin(a * 0.5))]
        f = [(2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1) for k in range(n)]
        mesh('rug', v, f, rust, True).modifiers.new('t', 'SOLIDIFY').thickness = 0.008
        for z in (0.1, 0.14, 1.6, 1.64):
            lathe('rug band', [(0.0945, 0), (0.0985, 0.004), (0.0985, 0.018), (0.0945, 0.022)], (0, 0, z), cream, 48)
        for z in (0.45, 1.25): lathe('twine', [(0.095, 0), (0.1, 0.003), (0.095, 0.006)], (0, 0, z), twine, 40)

    # Boxes along the left wall
    kraft, kraft2, pale = card('card', (0.4, 0.205, 0.08)), card('card dark', (0.29, 0.14, 0.05)), card('card pale', (0.5, 0.32, 0.16))
    tape, ink = material('parcel tape', (0.36, 0.17, 0.05), 0.16, Coat_Weight=0.6), material('ink', (0.012, 0.012, 0.03), 0.5)
    mats = lambda m: (m, tape, ink, black)
    carton(0.62, 0.5, 0.46, (-2.13, 3.1, 0), 0.03, mats(kraft2)); carton(0.52, 0.42, 0.4, (-2.16, 3.08, 0.461), -0.08, mats(kraft))
    carton(0.6, 0.46, 0.44, (-2.2, 2.28, 0), -0.05, mats(kraft), 'BOOKS')
    carton(0.5, 0.4, 0.34, (-2.2, 2.3, 0.441), 0.1, mats(kraft2), 'MORE MUSIC', size=0.045)
    carton(0.56, 0.44, 0.36, (-1.86, 1.55, 0), 0.12, mats(pale), 'MUSIC', open_=True, flaps=(-1.25, 0.55, 0.35, -0.75))
    carton(0.5, 0.46, 0.5, (-2.3, 0.86, 0), 0.06, mats(kraft), 'COATS', size=0.085)
    place('cardboard_box_01', (-2.3, 0.86, 0.501), 1.45, 0.86)
    # Not made up yet
    for i, (h, y, m) in enumerate(((1.42, 1.5, kraft2), (1.3, 1.62, kraft), (1.36, 1.44, pale))):
        with assembly((-2.47 + 0.035 * i, y, 0.0), 0, (0, -0.075 - 0.02 * i)):
            box('flat card', (0.009, 0.9, h), (0, 0, 0), m, 0.001)
            for q in (-0.24, 0.22): box('crease', (0.0098, 0.004, h - 0.01), (0, q, 0.005), black if 0 else kraft2, 0)
            for z in (0.26, h - 0.26): box('crease', (0.0098, 0.89, 0.004), (0, 0, z), kraft2, 0)
    # Tape on top, tail loose; a marker beside it
    lathe('tape roll', [(0.038, 0), (0.066, 0), (0.066, 0.05), (0.038, 0.05), (0.038, 0)], (-2.12, 2.2, 0.782), tape, 48).rotation_euler = (0, 0, 0.3)
    lathe('tape core', [(0.0375, -0.001), (0.0385, 0.051), (0.0345, 0.051), (0.0345, -0.001)], (-2.12, 2.2, 0.782), pale, 40)
    tube('marker pen', [(-2.02, 2.22, 0.79), (-1.99, 2.33, 0.79)], 0.008, ink)
    # Music going into the open box
    tones = [material('cover', c, 0.6) for c in ((0.55, 0.5, 0.36), (0.09, 0.16, 0.3), (0.5, 0.1, 0.06), (0.62, 0.56, 0.44), (0.12, 0.28, 0.22), (0.7, 0.45, 0.12), (0.45, 0.52, 0.58))]
    paper = material('paper', (0.74, 0.69, 0.58), 0.8)
    with assembly((-1.86, 1.55, 0), 0.12):
        x = -0.24
        while x < 0.2:  # on their spines
            t = R.uniform(0.006, 0.028)
            box('score', (t, 0.3, R.uniform(0.3, 0.41)), (x + t / 2, R.uniform(-0.03, 0.02), 0.02), R.choice(tones), 0.0015, (R.uniform(-0.03, 0.03), R.uniform(-0.05, 0.12), 0))
            x += t + 0.002
    scores((-1.6, 1.02, 0), 13, 0.35, tones, paper, twine)
    scores((-1.66, 2.02, 0), 7, -0.5, tones, paper)
    place('vintage_suitcase', (-1.86, 0.48, 0), 0.16, 0.86, pick=[4, 5, 6, 7])
    grey, mustard = scanned('knitted_fleece', 0.35, tint=(0.5, 0.52, 0.56), sat=0.2), scanned('caban', 0.3, tint=(0.62, 0.36, 0.08), sat=0.55, val=1.1, bump=1.4)

    # Table, back left, and the one chair
    place('wooden_table_02', (-1.86, 3.88, 0), 0, 0.92)
    top = 0.735
    chair = place('painted_wooden_chair_01', (-0.98, 3.74, 0), -0.35, 0.94)[0]
    carton(0.46, 0.36, 0.33, (-1.78, 4.01, top), 0.1, mats(pale), "MUM'S", size=0.08)
    place('vintage_electric_kettle', (-0.7, 4.2, 0), 0.6, 0.7)
    mug = [(0, 0.004), (0.034, 0.004), (0.037, 0.01), (0.039, 0.088), (0.0415, 0.09), (0.043, 0.086), (0.0415, 0.006), (0.036, 0), (0, 0)]
    for x, y, c, a in ((-1.4, 3.93, (0.6, 0.24, 0.04), -0.5), (-1.44, 4.1, (0.75, 0.73, 0.68), -0.9)):  # the front of the table is kept clear
        g = material('mug', c, 0.2, Coat_Weight=0.5)
        with assembly((x, y, top), a):
            lathe('mug', mug, (0, 0, 0), g, 40); tube('mug', [(0.04, 0, 0.072), (0.066, 0, 0.066), (0.066, 0, 0.034), (0.04, 0, 0.022)], 0.0052, g)
            lathe('tea', [(0, 0.062), (0.0385, 0.062)], (0, 0, 0), material('tea', (0.12, 0.045, 0.015), 0.1), 32)
    place('alarm_clock_01', (-1.68, 3.99, top + 0.332), 0.15, 0.9)
    with assembly((-1.87, 4.02, top + 0.332), 0.22, (-0.16, 0)):
        place('postcard_set_01', (0, 0, 0), 0, 0.95, pick=6)
    sheets = [stave('music a', 9, 1), stave('music b', 6, 2), stave('music c', 3, 3), stave('music d', 0, 4)]

    # Steps, under the marks on the wall
    place('wooden_ladder', (-0.3, 3.98, 0), 0.12, 0.94)
    place('cross_pein_hammer', (-0.36, 3.96, 1.255), 0.3, 0.9, tilt=(PI / 2, 0))

    # Wardrobe, back right: mostly empty hangers now
    ply = scanned('plywood', 1.1, tint=(0.9, 0.7, 0.5), val=1.25, rough_add=-0.15); inner = scanned('plywood', 1.1, tint=(0.55, 0.42, 0.3))
    wx, wy, ww, wd, wh = 1.94, 4.1, 1.02, 0.5, 1.98
    with assembly((wx, wy, 0)):
        for s in (-1, 1): box('wardrobe', (0.022, wd, wh), (s * (ww / 2 - 0.011), 0, 0), ply, 0.003)
        box('wardrobe', (ww - 0.04, 0.008, wh), (0, wd / 2 - 0.01, 0), inner, 0)
        for z, t in ((0.0, 0.08), (0.08, 0.02), (1.72, 0.018), (wh - 0.022, 0.022)): box('wardrobe', (ww - 0.044, wd - 0.03, t), (0, 0, z), ply if z > 1.9 or z == 0 else inner, 0.002)
        box('cornice', (ww + 0.06, wd + 0.04, 0.03), (0, -0.01, wh), ply, 0.008)
        tube('hanging rail', [(-0.49, 0, 1.6), (0, 0, 1.595), (0.49, 0, 1.6)], 0.012, steel)
        with assembly((-ww / 2, -wd / 2, 0.09), -2.35):  # left door, wide open
            box('wardrobe door', (0.5, 0.02, 1.86), (0.25, 0, 0), ply, 0.004)
            for x, w in ((0.045, 0.07), (0.455, 0.07)): box('wardrobe door', (w, 0.03, 1.82), (x, 0, 0.02), ply, 0.004)
            lathe('pull', [(0, 0), (0.008, 0), (0.008, 0.012), (0.015, 0.02), (0.012, 0.03), (0, 0.032)], (0.46, -0.012, 0.95), brass, 24).rotation_euler = (PI / 2, 0, 0)
        with assembly((ww / 2, -wd / 2, 0.09), PI + 0.14):
            box('wardrobe door', (0.5, 0.02, 1.86), (0.25, 0, 0), ply, 0.004)
            for x, w in ((0.045, 0.07), (0.455, 0.07)): box('wardrobe door', (w, 0.03, 1.82), (x, 0, 0.02), ply, 0.004)
        wool, blackcloth, green = scanned('poly_wool_herringbone', 0.4, tint=(0.42, 0.4, 0.38), sat=0.3), scanned('cotton_jersey', 0.5, tint=(0.05, 0.05, 0.065), sat=0.1, rough_add=-0.3, sheen=0.4), scanned('cotton_jersey', 0.5, tint=(0.1, 0.28, 0.14))
        garment((-0.4, 0, 1.63), PI / 2 + 0.05, 1.05, 0.42, 0.5, wool, 0.62, 0.09, 1)
        garment((-0.3, 0, 1.63), PI / 2 - 0.1, 0.72, 0.4, 0.42, green, 0.5, 0.06, 2)
        for x, a in ((-0.2, 0.25), (-0.15, -0.1), (-0.06, 0.4), (0.02, 0.05)): garment((x, 0, 1.63), PI / 2 + a, 0, 0.4, 0, None)
        garment((0.27, -0.36, 1.93), 0.14, 1.38, 0.38, 0.6, blackcloth, 0.42, 0.085, 5, 0.1, True)   # the good dress, on the closed door
        folded((-0.12, 0, 1.74), 0.05, 0.42, 0.3, 3, 0.055, grey)
        folded((-0.2, 0.0, 0.1), -0.1, 0.4, 0.3, 2, 0.06, green)
    place('vintage_suitcase', (wx + 0.05, wy + 0.02, 2.012), 0.06, 0.86, pick=[0, 1, 2, 3], tilt=(PI / 2, 0))
    place('trashbag', (2.4, 3.36, 0), 0.6, 0.72)
    folded((2.12, 2.45, 0.0), PI / 2 + 0.06, 0.62, 0.36, 3, 0.022, scanned('caban', 0.3, tint=(0.36, 0.42, 0.46), sat=0.35, val=1.2, bump=1.4))  # somewhere to sit

    # Front right
    violin_stand((2.0, 0.88, 0), -0.42)
    lamp('tuner', (1.98, 0.78, 1.2), 0.12, (0.03, 1.0, 0.16), 0.006)
    if cast:  # like people, things that get carried about are only in the still
        violin((1.99, 0.865, 0.605), -0.42)
        bow((2.0 + 0.14 * math.cos(-0.42) + 0.004, 0.88 - 0.14 * math.sin(0.42) + 0.02, 1.075), -0.42)
    music_stand((-0.34, 1.62, 0), -0.42, sheets)
    # Pages on the floor, and the flex across the boards
    for i, (x, y, a, m, curl) in enumerate(((-0.62, 1.3, 0.5, 0, 0.006), (-0.5, 1.22, 0.78, 1, 0.02), (-0.44, 1.36, 0.32, None, 0.012), (-0.3, 1.18, 0.62, 2, 0.028),  # slid off the desk
                                            (-0.58, 1.74, 1.9, 0, 0.004), (0.95, 2.35, -0.6, None, 0.03), (-1.46, 1.28, 0.25, 3, 0.024))):
        page((x, y, 0.003 + 0.0035 * i), a, sheets[m] if m is not None else paper, curl)
    with assembly((-0.06, 1.37, 0), 0.95):  # one folded over, standing on its edges
        for e in (-1, 1):
            o = page((0, 0, 0), 0, sheets[1] if e < 0 else paper, 0.004); o.scale = (1, 0.5, 1)
            o.location, o.rotation_euler = (0, e * 0.043, 0.066), (-e * 1.0, 0, 0)
    tube('flex', [(-0.205, 1.81, 0.008), (-0.1, 2.2, 0.006), (-0.3, 2.7, 0.006), (-0.75, 3.1, 0.006), (-0.6, 3.7, 0.006), (-0.56, 4.25, 0.006), (-0.585, D - 0.03, 0.12), (-0.585, D - 0.03, 0.29)], 0.0036, black)
    box('plug', (0.045, 0.036, 0.045), (-0.585, D - 0.034, 0.295), black, 0.006)
    # A scarf over the chair, a duster and rosin by the stand, a star folded from old parts
    wool = scanned('caban', 0.22, tint=(0.62, 0.27, 0.035), sat=0.5, val=0.9, bump=1.6)
    with assembly((-0.98, 3.74, 0), -0.35):
        v, f, n, across = [], [], 80, 14
        for j in range(n + 1):
            u = (j / n - 0.36) * 1.15  # length either side of the top rail; the front end hangs shorter
            y = 0.215 + 0.045 * math.tanh(u / 0.03) - 0.1 * min(0.6, abs(u)) * (1 if u < 0 else 0.3)
            for i in range(across + 1):
                x = (i / across - 0.5) * 0.15 * (1 + 0.25 * math.tanh(abs(u) * 6))
                v.append((-0.055 + x + 0.018 * math.sin(u * 7), y + 0.011 * math.sin(i * 1.35 + 1.2 * math.sin(j * 0.09)), 0.94 - abs(u) + 0.012 * math.cos(i * 0.9)))
        S_ = across + 1
        f = [(j * S_ + i, j * S_ + i + 1, (j + 1) * S_ + i + 1, (j + 1) * S_ + i) for j in range(n) for i in range(across)]
        o = mesh('scarf', v, f, wool, True)
        w = o.modifiers.new('rest on chair', 'SHRINKWRAP'); w.target, w.wrap_mode, w.offset = chair, 'OUTSIDE', 0.01
        o.modifiers.new('soften', 'SMOOTH').iterations = 4
        o.modifiers.new('t', 'SOLIDIFY').thickness = 0.009
        for q in range(0, across + 1):  # tassels
            for row in (0, n):
                c = v[row * S_ + q]
                tube('tassel', [c, (c[0] + R.uniform(-0.004, 0.004), c[1], c[2] - 0.03), (c[0] + R.uniform(-0.01, 0.01), c[1] + R.uniform(-0.006, 0.006), c[2] - 0.06)], 0.0032, wool)
    # Cold tea and a plate where she last sat down
    lathe('plate', [(0, 0.004), (0.055, 0.004), (0.09, 0.016), (0.092, 0.018), (0.09, 0.012), (0.05, 0), (0, 0)], (1.98, 1.98, 0.001), material('china', (0.7, 0.72, 0.7), 0.2, Coat_Weight=0.5), 48)
    g = material('mug', (0.08, 0.16, 0.3), 0.2, Coat_Weight=0.5)
    with assembly((2.16, 1.93, 0), 2.4): lathe('mug', mug, (0, 0, 0), g, 40); tube('mug', [(0.04, 0, 0.072), (0.066, 0, 0.066), (0.066, 0, 0.034), (0.04, 0, 0.022)], 0.0052, g)
    folded((1.8, 0.56, 0.0), 0.5, 0.17, 0.13, 2, 0.012, mustard)
    lathe('rosin', [(0, 0), (0.028, 0), (0.028, 0.016), (0.022, 0.018), (0, 0.018)], (1.84, 0.58, 0.024), brass, 32)
    v = [(0, -0.03, 0), (0, 0.03, 0)] + [((0.125 if i % 2 == 0 else 0.05) * math.sin(i * PI / 5), 0, (0.125 if i % 2 == 0 else 0.05) * math.cos(i * PI / 5)) for i in range(10)]
    o = mesh('star', v, [q for i in range(10) for q in ((0, 2 + i, 2 + (i + 1) % 10), (1, 2 + (i + 1) % 10, 2 + i))], sheets[0]); o.location, o.rotation_euler = (0.45, 2.005, H - 0.74), (0, 0.06, 0.35)
    tube('thread', [(0.45, 2.005, H - 0.47), (0.45, 2.005, H - 0.615)], 0.0009, white)
    # Post by the door, not picked up
    for x, y, a, c in ((0.98, 4.12, 0.4, (0.72, 0.7, 0.66)), (1.05, 4.02, -0.5, (0.45, 0.3, 0.16)), (0.92, 4.2, 1.4, (0.7, 0.7, 0.7)), (1.1, 4.16, 0.1, (0.66, 0.62, 0.5))):
        box('letter', (0.22, 0.11, 0.0015), (x, y, 0.001 + 0.0016 * R.randint(0, 3)), material('letter', c, 0.7), 0, (0, 0, a))

    # The old ceiling light: a rose, a flex and an empty holder
    lathe('rose', [(0, 0), (0.05, 0), (0.048, -0.014), (0.02, -0.026), (0, -0.027)], (0.45, 2.0, H), white, 40)
    tube('flex', [(0.45, 2.0, H - 0.02), (0.455, 2.0, H - 0.2), (0.45, 2.005, H - 0.42)], 0.0034, white)
    lathe('holder', [(0, 0.055), (0.012, 0.05), (0.02, 0.03), (0.021, 0), (0.016, 0), (0.015, 0.025)], (0.45, 2.005, H - 0.47), white, 32)

    # One curtain still up. The other half of the rail is bare
    linen = scanned('cotton_jersey', 0.5, tint=(0.34, 0.075, 0.12), sat=1.0, val=1.0, bump=0.7, sheen=0.1)
    curtain('curtain', -2.6, 0.46, 0.13, 2.76, 0.02, linen, 5, 0.9, 11)
    rod = material('rod', (0.03, 0.028, 0.026), 0.35, 0.8)
    tube('rod', [(-2.58, 0.13, 2.8), (0, 0.13, 2.796), (2.58, 0.13, 2.8)], 0.013, rod)
    for x in (2.52, 2.47, 2.44, 2.33, 2.30, 2.12, 1.86, 1.83):
        o = lathe('ring', [(0.021 + 0.0028 * math.cos(q * PI / 4), 0.0028 * math.sin(q * PI / 4)) for q in range(9)], (x, 0.13, 2.784), brass, 28); o.rotation_euler = (0, PI / 2 + R.uniform(-0.1, 0.1), R.uniform(-0.5, 0.5))
    folded((-2.16, 3.08, 0.863), 0.2, 0.42, 0.3, 4, 0.03, linen)
    # Pictures off the walls, faces in
    pine, gilt, brown = scanned('plywood', 0.6, tint=(0.5, 0.36, 0.22), val=1.1), material('gilt', (0.42, 0.26, 0.08), 0.35, 0.8), card('brown paper', (0.34, 0.19, 0.085))
    for y, w, h, back, m, lean in ((1.24, 0.5, 0.66, 2.44, gilt, 0.19), (1.1, 0.42, 0.42, 2.395, pine, 0.2), (1.32, 0.32, 0.46, 2.35, pine, 0.24)):
        with assembly((back, y, 0.0), -PI / 2 + R.uniform(-0.05, 0.05), (-lean, 0)):  # local -y looks into the room
            for q in (-1, 1): box('frame', (0.032, 0.026, h), (q * (w / 2 - 0.016), 0, 0), m, 0.004); box('frame', (w - 0.06, 0.026, 0.032), (0, 0, 0 if q < 0 else h - 0.032), m, 0.004)
            box('frame back', (w - 0.03, 0.004, h - 0.03), (0, -0.0125, 0.015), brown, 0)
            for q in (0.02, h - 0.045): box('frame tape', (w - 0.03, 0.001, 0.025), (0, -0.0152, q), tape, 0)
            tube('frame wire', [(-w / 2 + 0.03, -0.017, h * 0.72), (0, -0.021, h * 0.8 - 0.05), (w / 2 - 0.03, -0.017, h * 0.72)], 0.0014, steel)
            for q in (-1, 1): lathe('frame eye', [(0.003, 0), (0.007, 0.002), (0.003, 0.004)], (q * (w / 2 - 0.03), -0.015, h * 0.72), brass, 16).rotation_euler = (PI / 2, 0, 0)
            box('frame label', (0.09, 0.001, 0.055), (w * 0.18, -0.0152, h * 0.4), paper, 0)

    # The narrow beam finds the instrument, wherever the shade ended up
    far = bpy.data.objects['clamp:far']; here = far.matrix_world.translation.copy()
    far.matrix_world = Matrix.Translation(here) @ (Vector((1.99, 0.86, 0.92)) - here).to_track_quat('-Z', 'Y').to_matrix().to_4x4()
    # What leaks from the vents is for the walls: the ceiling and the plaster over the rail belong to the night
    under = bpy.data.objects['clamp:spill'].light_linking.receiver_collection
    held = [o for o in bpy.data.objects if o.name.split('.')[0] in ('ceiling', 'back', 'side', 'breast') or (o.name.startswith('trim') and o.location.z > RAIL)]
    for o in held: under.objects.link(o)
    for q in under.collection_objects: q.light_linking.link_state = 'EXCLUDE'
    outside()
    camera(**CAMERA)
