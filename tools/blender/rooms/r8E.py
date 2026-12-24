"""8E: one man, one bulb, a turquoise kitchen and every pan he owns."""
import math, random
from lib import *
from kit import door, outside
from mathutils import noise
from mathutils.bvhtree import BVHTree

CAMERA = dict(at=(0.25, -4.7, 1.62), look=(-0.02, 2.2, 1.2), lens=33)
DOOR = 1.35
Q = random.Random(8)
pi = math.pi


# --- this room's own tools -------------------------------------------------------
def cloud(np, ny, nx, cells, seed, octaves=4):
    """Soft noise, 0 to 1"""
    rng, out, amp, tot = np.random.default_rng(seed), np.zeros((ny, nx)), 1.0, 0.0
    for _ in range(octaves):
        cy = max(1, round(cells * ny / nx))
        g = rng.random((cy + 2, cells + 2))
        x, y = np.linspace(0, cells, nx, endpoint=False), np.linspace(0, cy, ny, endpoint=False)
        i, j = x.astype(int), y.astype(int)
        u, v = x - i, (y - j)[:, None]
        u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
        a, b = g[j][:, i], g[j][:, i + 1]
        c, d = g[j + 1][:, i], g[j + 1][:, i + 1]
        out += amp * ((a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v)
        tot += amp; amp *= 0.5; cells *= 2
    return out / tot


def step(np, a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def picture(name, w, h, px, draw, coat=0.0, bump=1.0, upright=False, clear=None):
    """A flat material drawn in numpy. draw(X, Y, np) in metres returns colour, roughness and height (or None)."""
    import numpy as np
    nx, ny = int(px), max(8, int(px * h / w))
    X, Y = np.meshgrid((np.arange(nx) + 0.5) / nx * w, (np.arange(ny) + 0.5) / ny * h)
    rgb, rough, high = draw(X, Y, np)

    def image(tag, a, linear):
        img = bpy.data.images.new(name + tag, nx, ny, float_buffer=True)
        img.colorspace_settings.name = 'Linear Rec.709' if linear else 'Non-Color'
        img.pixels.foreach_set(np.dstack([a, np.ones((ny, nx))]).astype('f4').ravel()); img.pack()
        return img
    m = bpy.data.materials.new(name); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    p, co = n['Principled BSDF'], n.new('ShaderNodeTexCoord')
    where = co.outputs['Generated']
    if upright:  # for things that hang: across and up
        a, b = n.new('ShaderNodeSeparateXYZ'), n.new('ShaderNodeCombineXYZ')
        l.new(where, a.inputs[0]); l.new(a.outputs[0], b.inputs[0]); l.new(a.outputs[2], b.inputs[1]); where = b.outputs[0]

    def tex(img):
        t = n.new('ShaderNodeTexImage'); t.image, t.extension = img, 'EXTEND'
        l.new(where, t.inputs['Vector'])
        return t.outputs['Color']
    col = tex(image('', rgb, True))
    l.new(col, p.inputs['Base Color'])
    if hasattr(rough, 'shape'):
        l.new(tex(image(' r', np.repeat(rough[..., None], 3, 2), False)), p.inputs['Roughness'])
    else:
        p.inputs['Roughness'].default_value = rough
    p.inputs['Coat Weight'].default_value = coat
    if clear is not None:  # a mark on something else: drawn only where clear > 0
        l.new(tex(image(' a', np.repeat(clear(X, Y, np)[..., None], 3, 2), False)), p.inputs['Alpha'])
    if high is not None:
        b = n.new('ShaderNodeBump'); b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = 0.6 * bump, 0.004
        l.new(tex(image(' h', np.repeat(high[..., None], 3, 2), False)), b.inputs['Height']); l.new(b.outputs['Normal'], p.inputs['Normal'])
    return m


def panel(name, w, h, at, mat, rot=(0, 0, 0)):
    """A flat sheet, centred on `at`. rot (90, 0, 0) degrees faces the window."""
    o = mesh(name, [(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], [(0, 1, 2, 3)], mat)
    o.location, o.rotation_euler = at, rot
    return o


UP, LEFTWALL, RIGHTWALL = (pi / 2, 0, 0), (pi / 2, 0, pi / 2), (pi / 2, 0, -pi / 2)


def worn(name, color, rough=0.3, metal=0.0, scale=14, spread=0.25, bump=0.15, dust=None, **more):
    """Paint or metal with uneven shine. dust = (z from, z to): flour clinging, thicker towards the top."""
    m = material(name, color, rough, metal, **more)
    n, l = m.node_tree.nodes, m.node_tree.links
    p, co, no = n['Principled BSDF'], n.new('ShaderNodeTexCoord'), n.new('ShaderNodeTexNoise')
    no.inputs['Scale'].default_value, no.inputs['Detail'].default_value = scale, 6
    l.new(co.outputs['Object'], no.inputs['Vector'])
    r = n.new('ShaderNodeMapRange')
    r.inputs['From Min'].default_value, r.inputs['From Max'].default_value = 0.3, 0.7
    r.inputs['To Min'].default_value, r.inputs['To Max'].default_value = max(0.04, rough - spread / 2), rough + spread / 2
    l.new(no.outputs[0], r.inputs['Value']); l.new(r.outputs[0], p.inputs['Roughness'])
    b = n.new('ShaderNodeBump'); b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = bump, 0.004
    l.new(no.outputs[0], b.inputs['Height']); l.new(b.outputs[0], p.inputs['Normal'])
    if dust:
        ge, sp, mr, ad, mx = n.new('ShaderNodeNewGeometry'), n.new('ShaderNodeSeparateXYZ'), n.new('ShaderNodeMapRange'), n.new('ShaderNodeMath'), n.new('ShaderNodeMix')
        l.new(ge.outputs['Position'], sp.inputs[0]); l.new(sp.outputs[2], mr.inputs['Value'])
        mr.inputs['From Min'].default_value, mr.inputs['From Max'].default_value = dust
        mr.inputs['To Min'].default_value, mr.inputs['To Max'].default_value = -0.25, 0.62
        ad.operation, ad.use_clamp = 'MULTIPLY_ADD', True
        l.new(no.outputs[0], ad.inputs[0]); ad.inputs[1].default_value = 1.0; l.new(mr.outputs[0], ad.inputs[2])
        cu = n.new('ShaderNodeMapRange'); cu.inputs['From Min'].default_value, cu.inputs['From Max'].default_value = 0.42, 0.85
        l.new(ad.outputs[0], cu.inputs['Value'])
        mx.data_type = 'RGBA'; mx.inputs['A'].default_value = (*color, 1); mx.inputs['B'].default_value = (0.8, 0.77, 0.7, 1)
        l.new(cu.outputs[0], mx.inputs['Factor']); l.new(mx.outputs['Result'], p.inputs['Base Color'])
    return m


def through(name, color, spots=None, rough=0.55, amount=0.5, scale=9):
    """Something thin that glows with a lamp behind it."""
    m = material(name, color, rough); n, l = m.node_tree.nodes, m.node_tree.links
    p, t, mx = n['Principled BSDF'], n.new('ShaderNodeBsdfTranslucent'), n.new('ShaderNodeMixShader')
    t.inputs[0].default_value = (*color, 1)
    if spots:
        co, no, r, c = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeMapRange'), n.new('ShaderNodeMix')
        no.inputs['Scale'].default_value, no.inputs['Detail'].default_value = scale, 3
        l.new(co.outputs['Object'], no.inputs['Vector']); l.new(no.outputs[0], r.inputs['Value'])
        r.inputs['From Min'].default_value, r.inputs['From Max'].default_value = 0.53, 0.7
        c.data_type = 'RGBA'; c.inputs['A'].default_value, c.inputs['B'].default_value = (*color, 1), (*spots, 1)
        l.new(r.outputs[0], c.inputs['Factor']); l.new(c.outputs['Result'], p.inputs['Base Color']); l.new(c.outputs['Result'], t.inputs[0])
    mx.inputs[0].default_value = amount
    l.new(p.outputs[0], mx.inputs[1]); l.new(t.outputs[0], mx.inputs[2]); l.new(mx.outputs[0], n['Material Output'].inputs['Surface'])
    return m


def words(text, at, size, mat, rot=UP, squeeze=1.0):
    c = bpy.data.curves.new('lettering', 'FONT')
    c.body, c.size, c.align_x, c.align_y, c.extrude, c.offset = text, size, 'CENTER', 'CENTER', 0.0004, size * 0.012
    c.materials.append(mat)
    o = link(bpy.data.objects.new('lettering', c)); o.location, o.rotation_euler, o.scale = at, rot, (squeeze, 1, 1)
    return o


def grid(name, nx, ny, fn, mat, thick=0.0):
    v = [fn(i / nx, j / ny) for j in range(ny + 1) for i in range(nx + 1)]
    f = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(ny) for i in range(nx)]
    o = mesh(name, v, f, mat, True)
    if thick:
        o.modifiers.new('t', 'SOLIDIFY').thickness = thick
    return o


def pan(at, r, h, mat, handle=None, ears=None, dents=0, tilt=(0, 0), grip=None, flare=0.0, name='pan'):
    """An open pan. handle = angle of one long handle, ears = angle of a pair of small ones."""
    q = 1 - flare
    o = lathe(name, [(0, 0), (r * 0.9 * q, 0), (r * 0.97 * q, 0.006), (r * q + r * flare * 0.1, 0.02), (r, h), (r + 0.006, h + 0.001), (r + 0.006, h + 0.005), (r - 0.002, h + 0.004), (r * q - 0.004, 0.022), (r * 0.9 * q, 0.008), (0, 0.006)], (0, 0, 0), mat, 72)
    rnd = random.Random(int(r * 1e4 + h * 1e3))
    hits = [(rnd.uniform(0, 2 * pi), rnd.uniform(0.25, 0.9) * h, rnd.uniform(0.02, 0.045)) for _ in range(dents)]
    for v in o.data.vertices:
        a, z = math.atan2(v.co.y, v.co.x), v.co.z
        rr = math.hypot(v.co.x, v.co.y)
        if rr > r * 0.7:
            k = sum(-0.012 * math.exp(-(((math.sin((a - b) / 2) * 2 * r) ** 2 + (z - c) ** 2) / s ** 2)) for b, c, s in hits) + (0.004 * math.sin(2 * a + 1) if dents else 0)
            v.co.x *= 1 + k / rr; v.co.y *= 1 + k / rr
    parts = [o]
    if handle is not None:
        c, s = math.cos(handle), math.sin(handle)
        parts.append(tube('handle', [(c * r, s * r, h * 0.82), (c * (r + 0.05), s * (r + 0.05), h * 0.95), (c * (r + 0.19), s * (r + 0.19), h * 1.02)], 0.0075, grip or mat))
    if ears is not None:
        for a in (ears, ears + pi):
            pts = [((r - 0.003 + d) * math.cos(a + w), (r - 0.003 + d) * math.sin(a + w), h * 0.78 + d * 0.15) for w, d in ((-0.045 / r, 0), (-0.04 / r, 0.032), (0.04 / r, 0.032), (0.045 / r, 0))]
            parts.append(tube('ear', pts, 0.005, grip or mat))
    root = Matrix.Translation(at) @ Euler((tilt[0], tilt[1], 0)).to_matrix().to_4x4()
    for x in parts:
        x.matrix_world = root
    return o


def dough(rail, r, seed, mat, width=1.0, hang=1.0):
    """A thin round sheet hung over a rail that runs along x"""
    x0, y0, z0 = rail; rnd = random.Random(seed)
    ph, off = [rnd.uniform(0, 6) for _ in range(6)], rnd.uniform(-0.05, 0.05)

    def at(u, v):
        s = (v * 2 - 1)
        half = math.sqrt(max(0.0, 1 - (s * 0.985) ** 2)) * (1 + 0.05 * math.sin(s * 9 + ph[0]) + 0.03 * math.sin(s * 21 + ph[1]))
        x = (u * 2 - 1) * r * half * width
        d = s * r * hang + off
        fall = abs(d) * (1 + 0.04 * math.sin(u * 13 + ph[2]))
        side = math.tanh(d * 60) * (0.013 + 0.018 * fall / r * (0.6 + 0.6 * math.sin(x * 26 + ph[3])))
        curl = 0.02 * max(0, fall / r - 0.6) * math.sin(x * 34 + ph[4])
        return (x0 + x * (1 - 0.12 * fall / r), y0 + side + curl, z0 + 0.012 - max(0, fall - 0.01))
    return grid('sheet', 44, 60, at, mat, 0.0016)


def egg(at, mat, tilt=0.0, s=1.0):
    o = lathe('egg', [(0.022 * s * math.sin(pi * q / 12) * (1 - 0.12 * math.cos(pi * q / 12) * -1), -0.029 * s * math.cos(pi * q / 12)) for q in range(13)], (at[0], at[1], at[2] + 0.022), mat, 24)
    o.rotation_euler = (pi / 2 + tilt, 0, tilt * 7)
    return o


def cloth(name, w, h, mat, at, rot=(0, 0, 0), seed=1, fold=0.012, thick=0.003, waves=3.0):
    """A towel hanging from its top edge, facing the window at rot 0"""
    rnd = random.Random(seed); p = [rnd.uniform(0, 6) for _ in range(4)]

    def f(u, v):
        d = 1 - v
        return ((u - 0.5) * w * (1 - 0.1 * d + 0.02 * math.sin(d * 7 + p[0])), fold * (0.4 + d) * math.sin(u * 6.283 * waves + p[1] + d * 1.2) - 0.004, -d * h * (1 + 0.02 * math.sin(u * 8 + p[2])))
    o = grid(name, 48, 40, f, mat, thick)
    o.location, o.rotation_euler = at, rot
    return o


def floury(m, axis, a, b, scale=24, amount=0.95):
    """Flour worked into the middle of something, between a and b along one of its own axes"""
    n, l = m.node_tree.nodes, m.node_tree.links
    p = n['Principled BSDF']; was = p.inputs['Base Color'].links[0].from_socket
    co, sp, no, mx = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeSeparateXYZ'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeMix')
    l.new(co.outputs['Object'], sp.inputs[0]); l.new(co.outputs['Object'], no.inputs['Vector']); no.inputs['Scale'].default_value = scale
    q = []
    for lo, hi in ((a - 0.06, a + 0.06), (b + 0.06, b - 0.06)):
        r = n.new('ShaderNodeMapRange'); r.inputs['From Min'].default_value, r.inputs['From Max'].default_value = lo, hi
        l.new(sp.outputs[axis], r.inputs['Value']); q.append(r.outputs[0])
    r = n.new('ShaderNodeMapRange'); r.inputs['From Min'].default_value, r.inputs['From Max'].default_value = 0.32, 0.52
    l.new(no.outputs[0], r.inputs['Value']); q.append(r.outputs[0])
    out = q[0]
    for x in (*q[1:], None):
        t = n.new('ShaderNodeMath'); t.operation = 'MULTIPLY'; l.new(out, t.inputs[0])
        if x: l.new(x, t.inputs[1])
        else: t.inputs[1].default_value = amount
        out = t.outputs[0]
    mx.data_type = 'RGBA'; l.new(out, mx.inputs['Factor']); l.new(was, mx.inputs['A']); mx.inputs['B'].default_value = (0.86, 0.83, 0.75, 1)
    l.new(mx.outputs['Result'], p.inputs['Base Color'])
    return m


def fall(name, w, h, at, seed, k=1.0, wide=0.3):
    """Flour that has slid off an edge and run down whatever is below, thinning as it goes"""
    def a(X, Y, np):
        n, fine = cloud(np, *X.shape, 12, seed), cloud(np, *X.shape, 70, seed + 1, 2)
        run = np.broadcast_to(cloud(np, 16, X.shape[1], 14, seed + 2, 3)[8], X.shape)
        body = np.exp(-np.abs((X - w / 2) / (wide * w)) ** 2.6)
        return np.clip(step(np, 0.42, 0.8, body * (0.18 + 0.95 * Y / h) + 0.75 * (run - 0.5) + 0.35 * (n - 0.5) + 0.3 * (fine - 0.5)) * step(np, 0.0, 0.1, body - 0.02), 0, 1) * k
    return panel(name, w, h, at, picture(name, w, h, 500, lambda X, Y, np: (np.ones(X.shape + (3,)) * (0.86, 0.83, 0.75), 0.95, None), clear=a), UP)


def gingham(name, square, coord='UV'):
    """Woven check: two colours of thread, crossing"""
    import numpy as np
    N = 512; X, Y = np.meshgrid(np.arange(N) / N, np.arange(N) / N)
    warp, weft = X < 0.5, Y < 0.5
    over = (np.floor(X * 48) + np.floor(Y * 48)) % 2 == 0
    dyed = np.where(over, warp, weft)
    c = np.where(dyed[..., None], np.array((0.018, 0.12, 0.065)), np.array((0.66, 0.54, 0.31))) * (0.82 + 0.3 * np.random.default_rng(4).random((N, N)))[..., None]
    img = bpy.data.images.new(name, N, N, float_buffer=True); img.colorspace_settings.name = 'Linear Rec.709'
    img.pixels.foreach_set(np.dstack([c, np.ones((N, N))]).astype('f4').ravel()); img.pack()
    m = material(name, (1, 1, 1), 0.95, Sheen_Weight=0.25); n, l = m.node_tree.nodes, m.node_tree.links
    co, mp, t = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeMapping'), n.new('ShaderNodeTexImage')
    t.image = img; mp.inputs['Scale'].default_value = (0.5 / square,) * 3
    if coord == 'Object': t.projection, t.projection_blend = 'BOX', 0.1
    l.new(co.outputs[coord], mp.inputs['Vector']); l.new(mp.outputs[0], t.inputs['Vector']); l.new(t.outputs[0], n['Principled BSDF'].inputs['Base Color'])
    tr, mx = n.new('ShaderNodeBsdfTranslucent'), n.new('ShaderNodeMixShader'); mx.inputs[0].default_value = 0.62  # thin enough for the room to show through
    l.new(t.outputs[0], tr.inputs[0]); l.new(n['Principled BSDF'].outputs[0], mx.inputs[1]); l.new(tr.outputs[0], mx.inputs[2]); l.new(mx.outputs[0], n['Material Output'].inputs['Surface'])
    return m


def drape(name, wall_x, width, y, top, bottom, mat, folds, tie=None, seed=1, deep=1.3, full=0.7):
    """A gathered curtain whose pattern runs round the folds with the cloth"""
    r, side = random.Random(seed), -1 if wall_x > 0 else 1
    nx, nz = folds * 24, 110
    amp, lean = [r.uniform(0.6, 1.25) for _ in range(folds + 2)], [r.uniform(-0.16, 0.16) for _ in range(folds + 2)]

    def at(i, j):
        k, u = j / nz, i / nx; z = top + (bottom - top) * k
        pinch = math.exp(-((z - tie) / (0.5 if z > tie else 0.34)) ** 2) if tie else 0
        w = width * (1 - 0.66 * pinch) * (1 + 0.07 * k)
        q = u * folds; e = q % 1; a = amp[int(q)] * (1 - e) + amp[int(q) + 1] * e; b = lean[int(q)] * (1 - e) + lean[int(q) + 1] * e
        wave = math.sin(2 * pi * (q + 0.1 * math.sin(k * 4 + seed + u * 3) + b * k))
        return Vector((wall_x + side * (w * u + 0.014 * wave * k), y + a * deep * (0.03 + 0.024 * k ** 0.7) * (1 - 0.35 * pinch) * wave + 0.03 * math.sin(pi * u) * (1 - pinch) * k, z + 0.012 * wave * a * k ** 6 + 0.01 * math.sin(u * 7) * k))
    v = [at(i, j) for j in range(nz + 1) for i in range(nx + 1)]
    f = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(nz) for i in range(nx)]
    o = mesh(name, v, f, mat, True)
    run, s = [0.0], 0.0
    loose = tie; row = nz // 2 if not loose else 4
    for i in range(nx): s += (at(i + 1, row) - at(i, row)).length * full; run.append(s)
    uv = o.data.uv_layers.new(name='cloth')
    uv.data.foreach_set('uv', [c for lp in o.data.loops for c in (run[lp.vertex_index % (nx + 1)], v[lp.vertex_index].z)])
    o.modifiers.new('thick', 'SOLIDIFY').thickness = 0.004
    return o


def trough(name, w, d, h, at, mat, r=0.05, wall=0.045):
    """A glazed fireclay sink: rounded corners, a rolled rim, a real hollow"""
    loops = [(0.06, 0.0), (0.03, 0.002), (0.014, 0.014), (0.01, 0.04), (0.002, h - 0.05), (-0.008, h - 0.04), (-0.014, h - 0.022), (-0.009, h - 0.006), (0.004, h), (0.024, h), (wall - 0.008, h - 0.008), (wall, h - 0.03), (wall + 0.012, 0.075), (wall + 0.03, 0.048), (wall + 0.07, 0.04)]
    n, v, f = 24, [], []
    for q, z in loops:
        a, b, rr = w / 2 - q, d / 2 - q, max(0.012, r - q * 0.6)
        for c, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
            for i in range(n):
                t = (c + i / (n - 1)) * pi / 2
                v.append((sx * (a - rr) + rr * math.cos(t), sy * (b - rr) + rr * math.sin(t), z))
    m = 4 * n
    f = [(j * m + i, j * m + (i + 1) % m, (j + 1) * m + (i + 1) % m, (j + 1) * m + i) for j in range(len(loops) - 1) for i in range(m)]
    f += [tuple(range(m - 1, -1, -1)), tuple((len(loops) - 1) * m + i for i in range(m))]
    o = mesh(name, v, f, mat, True); o.location = at
    return o


def flour_sack(at, w, d, h, turn, lean, paper_, print_, stripe, thread):
    """Ten kilos in a paper sack: slumped, creased, folded over at the top and stitched"""
    def f(u, v):
        a = u * 2 * pi; c, s = math.cos(a), math.sin(a); k = 1 / max(abs(c), abs(s)) ** 0.78
        t = min(1, max(0, (v - 0.6) / 0.4)); pinch = t * t * (3 - 2 * t)
        belly = (1 + 0.2 * math.sin(pi * min(1, v) ** 0.6) * (1 - 0.4 * v)) * (0.9 + 0.1 * min(1, v / 0.07))
        x, y, z = w / 2 * c * k * belly * (1 + 0.04 * pinch), d / 2 * s * k * belly * (1 - 0.92 * pinch), h * v
        x += 0.012 * math.sin(z * 17 + 1) * v; z -= 0.022 * v * (x / w + 0.5) + 0.006 * math.sin(a * 3 + 1) * v
        for size, by in ((9, 0.016), (21, 0.007)):  # creases, sharper than they are deep
            e = noise.noise(Vector((x * 1.0, y * 1.3, z * 0.8)) * size + Vector((3, 7, 1)))
            q = by * max(0, 1 - abs(e) * 5) ** 1.5 * (0.35 + 0.65 * min(1, v * 3)) * (1 - 0.75 * pinch)
            x -= c * q; y -= s * q
        y += 0.005 * math.sin(x * 70) * pinch
        return Vector((x - lean * z * (z / h) ** 0.4, y, z))
    root = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Z')
    nu, nv = 150, 70
    body = grid('flour sack', nu, nv, f, paper_, 0.0015)
    tree = BVHTree.FromPolygons([v.co.copy() for v in body.data.vertices], [tuple(p.vertices) for p in body.data.polygons])
    parts = [body]
    top = [(0.0, -0.012), (0.0, 0.012), (-0.007, 0.024), (-0.02, 0.025), (-0.033, 0.012), (-0.046, -0.02), (-0.058, -0.058)]

    def ear(u, v):
        q = v * (len(top) - 1); i = min(int(q), len(top) - 2); e = q - i
        y, z = (top[i][n] * (1 - e) + top[i + 1][n] * e for n in (0, 1))
        x = (u - 0.5) * w * (1.08 + 0.05 * v)
        zz = h + z - 0.022 * (x / w + 0.5) + 0.006 * math.sin(x * 23 + 1) * v
        return Vector((x - lean * h + lean * 0.3 * (h - zz), y - 0.009 * math.sin(x * 31 + 2) * v - 0.004 * math.sin(x * 80) * (1 - v), zz))
    parts.append(grid('sack fold', 60, 24, ear, paper_, 0.003))
    for i in range(15):
        u = (i + 0.7) / 15.4
        parts.append(tube('stitch', [ear(u - 0.016, 0.8) + Vector((0, -0.003, 0)), ear(u, 0.8) + Vector((0, -0.0045, 0)), ear(u + 0.016, 0.8) + Vector((0, -0.003, 0))], 0.0021, thread))

    def on(x, z, out=0.0012):
        hit = tree.ray_cast(Vector((x - lean * z, -1, z)), Vector((0, 1, 0)))[0]
        return Vector((x - lean * z, (hit.y if hit else -d / 2) - out, z))
    parts.append(grid('sack print', 40, 16, lambda u, v: on((u - 0.5) * w * 0.6, h * (0.37 + 0.2 * v)), print_))
    for z, t in ((0.2, 0.018), (0.255, 0.007)):
        parts.append(grid('sack stripe', 60, 3, lambda u, v: on((u - 0.5) * w * 0.98, h * z + t * v), stripe))
    for text, size, z, mat, squeeze in (('10 KG', 0.074, 0.47, paper_, 0.92), ('PLAIN FLOUR', 0.036, 0.635, print_, 0.95)):
        c = bpy.data.curves.new('print', 'FONT'); c.body, c.size, c.align_x, c.align_y, c.offset, c.resolution_u = text, size, 'CENTER', 'CENTER', size * 0.014, 4
        t = link(bpy.data.objects.new('print', c)); me = bpy.data.meshes.new_from_object(t.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(t)
        o = mesh('sack letters', [on(p.co.x * squeeze, h * z + p.co.y, 0.0034) for p in me.vertices], [tuple(q.vertices) for q in me.polygons], mat); parts.append(o)
    for o in parts:
        o.matrix_world = root
    return body


def rubbed(name, color, lost=0.42):
    """Cheap printing ink, gone in places"""
    m = material(name, color, 0.85); n, l = m.node_tree.nodes, m.node_tree.links
    co, no, r = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeMapRange')
    no.inputs['Scale'].default_value, no.inputs['Detail'].default_value = 38, 6
    r.inputs['From Min'].default_value, r.inputs['From Max'].default_value = lost - 0.1, lost
    r.inputs['To Min'].default_value = 0.25
    l.new(co.outputs['Object'], no.inputs['Vector']); l.new(no.outputs[0], r.inputs['Value']); l.new(r.outputs[0], n['Principled BSDF'].inputs['Alpha'])
    return m


# --- the shell ---------------------------------------------------------------------
def shell_():
    def plaster(seed, stains, high=0.0):
        def f(X, Y, np):
            ny, nx = X.shape
            a, b = cloud(np, ny, nx, 5, seed), cloud(np, ny, nx, 60, seed + 1, 3)
            c = np.ones((ny, nx, 3)) * (0.6, 0.47, 0.27)
            c *= (0.7 + 0.5 * a + 0.1 * (b - 0.5))[..., None]
            for (sx, sy, rx, ry, k) in stains:
                d = np.exp(-(((X - sx) / rx) ** 2 + ((Y - sy) / ry) ** 2)) * (0.4 + 1.2 * a) * (0.85 + 0.3 * b) * k
                c *= 1 - np.clip(d, 0, 1)[..., None] * np.array((0.62, 0.74, 0.86))
            c *= (1 - high * step(np, 0.25, 1.35, Y + 0.5 * (a - 0.5)))[..., None] * np.array((1, 0.97, 0.9)) ** high
            return c, 0.62 + 0.25 * b, a * 0.3 + b * 0.5
        return f
    back = picture('plaster', W, 1.4, 1800, plaster(3, ((0.68, 0.22, 0.36, 0.42, 1.3), (0.72, 0.8, 0.42, 0.5, 1.1), (0.8, 1.35, 0.8, 0.35, 0.8), (3.0, 1.45, 0.9, 0.22, 0.35), (5.2, 1.4, 0.6, 0.6, 0.65)), 0.52), bump=0.8)
    side = picture('plaster side', D, 1.4, 1200, plaster(7, ((3.9, 1.3, 0.7, 0.5, 0.6), (0.1, 0.1, 0.5, 0.4, 0.4)), 0.52), bump=0.8)
    ceil = picture('plaster ceiling', W, D, 1400, plaster(11, ((0.7, 3.9, 0.9, 0.8, 0.9), (2.7, 2.2, 0.5, 0.5, 0.35), (4.6, 0.4, 0.8, 0.5, 0.4))), bump=0.6)
    board = material('board', (0.3, 0.26, 0.2), 0.8)
    box('floor', (W, D, 0.1), (0, D / 2, -0.1), board, 0)
    box('ceiling', (W, D, 0.1), (0, D / 2, H), board, 0); panel('ceiling skin', W, D, (0, D / 2, H - 0.001), ceil, (0, 0, 0))
    box('back', (W, 0.1, H), (0, D + 0.05, 0), board, 0); panel('back skin', W, 1.4, (0, D - 0.001, 2.2), back, UP)
    for s in (-1, 1):
        box('side', (0.1, D, H), (s * (W / 2 + 0.05), D / 2, 0), board, 0)
        panel('side skin', D, 1.4, (s * (W / 2 - 0.001), D / 2, 2.2), side, (pi / 2, 0, s * -pi / 2))

    # Hand-set tiles, each its own slab, none quite level with the next
    grout = worn('grout', (0.42, 0.4, 0.33), 0.9, scale=30)
    s, z0, rows, v, f, tint = 0.147, 0.1, 9, [], [], []
    top = z0 + s * rows
    box('grout', (W, 0.006, top + 0.16), (0, D - 0.003, 0), grout, 0)
    for k in (-1, 1):
        box('grout', (0.006, D, top + 0.16), (k * (W / 2 - 0.003), D / 2, 0), grout, 0)

    def tile(c, u, n, odd=None):
        g, b, h = 0.0022, 0.004, 0.0075
        hw, hh = s / 2 - g, s / 2 - g
        tu, tv, lift = Q.gauss(0, 0.011), Q.gauss(0, 0.011), Q.uniform(-0.0012, 0.0014)
        base = len(v); up = Vector((0, 0, 1))
        for q, out in ((0.0, 0.0), (b, 1.0)):
            for a, e in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                x, z = a * (hw - q), e * (hh - q)
                v.append(c + u * x + up * z + n * (out * (h + lift + x * tu + z * tv)))
        f.append((base + 4, base + 5, base + 6, base + 7))
        f.extend((base + i, base + (i + 1) % 4, base + 4 + (i + 1) % 4, base + 4 + i) for i in range(4))
        r = Q.random()
        deep, pale, green = Vector((0.004, 0.16, 0.33)), Vector((0.05, 0.42, 0.56)), Vector((0.012, 0.29, 0.34))
        col = deep.lerp(pale, min(1, max(0, Q.gauss(0.45, 0.2)))).lerp(green, Q.random() * 0.6)
        if odd: col = Vector(odd)
        tint.extend([(*col, 1)] * 8)
    odd = {(4, 6): (0.7, 0.66, 0.52), (19, 7): (0.32, 0.5, 0.42), (20, 7): (0.32, 0.5, 0.42), (11, 5): (0.02, 0.06, 0.2), (33, 3): (0.7, 0.66, 0.52)}
    for j in range(rows):
        for i in range(36):
            tile(Vector((-W / 2 + (i + 0.5) * s - 0.04, D - 0.006, z0 + (j + 0.5) * s)), Vector((1, 0, 0)), Vector((0, -1, 0)), odd.get((i, j)))
        for k in (-1, 1):
            for i in range(30):
                tile(Vector((k * (W / 2 - 0.006), D - (i + 0.5) * s, z0 + (j + 0.5) * s)), Vector((0, k, 0)), Vector((-k, 0, 0)), (0.7, 0.66, 0.52) if (i, j, k) in ((9, 6, 1), (12, 4, -1), (13, 4, -1)) else None)
    glaze = worn('glaze', (0.02, 0.3, 0.4), 0.13, scale=11, spread=0.12, bump=0.12, Coat_Weight=0.5, Coat_Roughness=0.06)
    n, l = glaze.node_tree.nodes, glaze.node_tree.links
    at = n.new('ShaderNodeVertexColor'); at.layer_name = 'tint'
    no, co, hs, mr = n.new('ShaderNodeTexNoise'), n.new('ShaderNodeTexCoord'), n.new('ShaderNodeHueSaturation'), n.new('ShaderNodeMapRange')
    no.inputs['Scale'].default_value = 22
    mr.inputs['To Min'].default_value, mr.inputs['To Max'].default_value = 0.65, 1.35
    l.new(co.outputs['Object'], no.inputs['Vector']); l.new(no.outputs[0], mr.inputs['Value']); l.new(mr.outputs[0], hs.inputs['Value'])
    l.new(at.outputs[0], hs.inputs['Color']); l.new(hs.outputs[0], n['Principled BSDF'].inputs['Base Color'])
    o = mesh('tiles', v, f, glaze)
    o.data.color_attributes.new('tint', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', [c for t in tint for c in t])

    # A painted border along the top, and a cobalt bead to finish it
    bh = 0.13

    def border(length, seed):
        def f(X, Y, np):
            i = np.floor(X / bh); x, y = X / bh - i - 0.5, Y / bh - 0.5
            rng = np.random.default_rng(seed); k = rng.random(200)[i.astype(int)]
            c = np.ones(X.shape + (3,)) * (0.74, 0.7, 0.58) * (0.9 + 0.14 * k)[..., None]
            blue, red, sea = (np.array(q) for q in ((0.012, 0.045, 0.24), (0.42, 0.05, 0.02), (0.02, 0.3, 0.36)))
            w = 0.018 * np.sin(k * 40 + x * 9)  # a hand, not a printer
            r, a = np.hypot(x, y) + w, np.arctan2(y, x)
            c[(np.abs(x) + np.abs(y) + w > 0.72)] = sea
            c[np.abs(np.abs(x) + np.abs(y) + w - 0.7) < 0.022] = blue
            petal = 0.3 * np.abs(np.cos(a * 2)) ** 0.6 + 0.1
            c[r < petal] = blue
            c[r < petal - 0.05] = sea
            c[r < 0.27 * np.abs(np.cos(a * 2 + pi / 2)) ** 1.5 + 0.02] = red
            c[r < 0.075] = blue; c[r < 0.04] = (0.74, 0.55, 0.15)
            c[(np.abs(y) > 0.46)] = blue
            seam = (np.abs(x) > 0.487)
            c[seam] = (0.4, 0.37, 0.3)
            return c, np.where(seam, 0.8, 0.14), np.where(seam, 0.0, 1.0)
        return picture('border', length, bh, 5200, f, coat=0.4)
    bead = worn('bead', (0.012, 0.04, 0.2), 0.14, Coat_Weight=0.5)
    panel('border', W, bh, (0, D - 0.013, top + bh / 2), border(W, 2), UP)
    box('bead', (W, 0.024, 0.026), (0, D - 0.012, top + bh), bead, 0.01)
    box('skirting', (W, 0.03, 0.1), (0, D - 0.015, 0), bead, 0.008)
    mb = border(D, 5)
    for k in (-1, 1):
        panel('border', D, bh, (k * (W / 2 - 0.013), D / 2, top + bh / 2), mb, (pi / 2, 0, -k * pi / 2))
        box('bead', (0.024, D, 0.026), (k * (W / 2 - 0.012), D / 2, top + bh), bead, 0.01)
        box('skirting', (0.03, D, 0.1), (k * (W / 2 - 0.015), D / 2, 0), bead, 0.008)
    cream = worn('gloss', (0.6, 0.47, 0.27), 0.35, scale=8, bump=0.1)
    box('cove', (W, 0.05, 0.06), (0, D - 0.025, H - 0.06), cream, 0.02)
    for k in (-1, 1):
        box('cove', (0.05, D, 0.06), (k * (W / 2 - 0.025), D / 2, H - 0.06), cream, 0.02)

    # Lino: worn through by the worktop, patched by the table, and flour trodden everywhere
    def lino(X, Y, np):
        ny, nx = X.shape; t = 0.31
        a, b, grain = cloud(np, ny, nx, 6, 21), cloud(np, ny, nx, 40, 22), cloud(np, ny, nx, 300, 23, 2)
        i, j = np.floor((X + 0.1) / t).astype(int), np.floor((Y + 0.06) / t).astype(int)
        x, y = (X + 0.1) / t - i, (Y + 0.06) / t - j
        dark = (i + j) % 2 == 0
        vary = np.random.default_rng(3).random((40, 40))[j, i]
        streak = cloud(np, ny, nx, 26, 24, 3)
        vein = np.exp(-((streak - 0.5) / 0.03) ** 2)
        c = np.where(dark[..., None], np.array((0.035, 0.06, 0.068)), np.array((0.47, 0.37, 0.21))) * (0.75 + 0.45 * vary)[..., None]
        c += (np.where(dark, 0.05, -0.12) * vein)[..., None] * np.array((1, 0.95, 0.85))
        patch = (X > 3.4) & (X < 4.36) & (Y > 1.9) & (Y < 2.52)
        c[patch] = (np.array((0.2, 0.05, 0.03)) * (0.8 + 0.5 * b[..., None]))[patch]
        c *= (0.8 + 0.4 * a)[..., None]
        rough = 0.2 + 0.24 * b + 0.12 * grain
        # Bare patches where he stands
        wear = sum(np.exp(-(((X - px - 2.6) / rx) ** 2 + ((Y - py) / ry) ** 2)) for px, py, rx, ry in ((-0.8, 3.45, 0.75, 0.22), (-1.9, 3.4, 0.35, 0.25), (1.35, 3.9, 0.35, 0.3), (0.1, 2.7, 1.4, 0.2)))
        w = step(np, 0.62, 0.95, wear * 0.75 + b * 0.55) * 0.75
        c = c * (1 - w[..., None]) + np.array((0.24, 0.16, 0.09)) * w[..., None]; rough += 0.25 * w
        edge = np.minimum(np.minimum(x, 1 - x), np.minimum(y, 1 - y))
        c[edge < 0.008] *= 0.35
        # Flour: a drift under the worktop, thinning out, and the soles of his slippers
        dist = np.hypot((X - 1.85) / 1.25, (Y - 3.72) / 0.62)
        fl = step(np, 0.5, 0.9, 1.3 - 0.55 * dist + 0.75 * (b - 0.5) + 0.35 * (grain - 0.5)) * 0.85
        rng = np.random.default_rng(12)
        for (x0, y0), (x1, y1), fade, drag in (((-0.72, 3.3), (-0.3, 0.6), 1.0, 2), ((-0.35, 3.3), (1.0, 2.75), 0.9, 1), ((-1.35, 3.3), (-2.0, 1.9), 0.85, 9)):
            L = math.dist((x0, y0), (x1, y1)); dx, dy = (x1 - x0) / L, (y1 - y0) / L; s, q = 0.0, 0
            while s < L:
                sgn = 1 if q % 2 else -1; turn = sgn * rng.uniform(0.02, 0.24) + rng.normal(0, 0.05)
                ux, uy = dx * math.cos(turn) - dy * math.sin(turn), dx * math.sin(turn) + dy * math.cos(turn)
                cx, cy = 2.6 + x0 + dx * s - dy * sgn * 0.11 + rng.normal(0, 0.02), y0 + dy * s + dx * sgn * 0.11 + rng.normal(0, 0.02)
                box_ = (np.abs(X - cx) < 0.32) & (np.abs(Y - cy) < 0.32)
                u, vv = (X[box_] - cx) * ux + (Y[box_] - cy) * uy, -(X[box_] - cx) * uy + (Y[box_] - cy) * ux
                if q == drag: u = np.where(u < 0, u * 0.5, u); vv = vv * (1 + 0.8 * np.clip(-u, 0, 1))
                vv = vv + sgn * 0.09 * (u + 0.03) ** 2 * 4  # the inside edge curves in
                sole = np.maximum(np.maximum(1 - np.hypot((u - 0.048) / 0.086, vv / 0.049) ** 3, 1 - np.hypot((u + 0.09) / 0.048, vv / 0.036) ** 3), 1 - np.hypot((u + 0.03) / 0.085, vv / 0.032) ** 3)
                worn_ = 0.35 + 1.1 * grain[box_] * (0.5 + b[box_])
                fl[box_] = np.maximum(fl[box_], step(np, 0, 0.45, sole) * worn_ * fade * (0.55 if q == drag else 1) * (1 - 0.85 * s / L))
                s += 0.58 + rng.uniform(-0.06, 0.06); q += 1
        for px, py, rr in ((-1.5, 0.72, 0.2), (0.75, 1.75, 0.1), (-1.25, 3.1, 0.16)):  # spills
            fl = np.maximum(fl, 0.95 * step(np, 0.45, 0.62, 1.05 - np.hypot(X - px - 2.6, (Y - py) * 1.3) / rr * 0.62 + 0.9 * (b - 0.5)))
        fl = np.clip(fl, 0, 1); c = c * (1 - fl[..., None]) + np.array((0.8, 0.77, 0.69)) * fl[..., None]
        return c, np.clip(rough + 0.6 * fl, 0, 0.95), 0.35 * a + np.where(edge < 0.008, -0.6, 0) + 0.3 * grain * fl
    panel('lino', W, D, (0, D / 2, 0.002), picture('lino', W, D, 3000, lino, bump=0.5))
    return cream


def build(cast=True):
    cream = shell_()
    door(cream, DOOR, tint=(0.85, 0.47, 0.03))
    alu = worn('aluminium', (0.62, 0.6, 0.56), 0.36, 1.0, scale=20, spread=0.3, bump=0.12)
    steel = worn('steel', (0.7, 0.7, 0.7), 0.16, 1.0, scale=9, spread=0.12, bump=0.05)
    iron = worn('iron', (0.02, 0.018, 0.017), 0.55, 0.4, scale=40)
    brass = worn('tap brass', (0.66, 0.42, 0.15), 0.28, 1.0)
    copper = worn('copper', (0.72, 0.28, 0.13), 0.3, 1.0, scale=16, spread=0.3)
    white = worn('white enamel', (0.76, 0.73, 0.64), 0.16, scale=7, spread=0.12, bump=0.05, Coat_Weight=0.5)
    blue = worn('blue enamel', (0.02, 0.06, 0.24), 0.16, scale=9, spread=0.12, bump=0.05, Coat_Weight=0.5)
    red = worn('red enamel', (0.45, 0.025, 0.015), 0.16, scale=9, spread=0.12, bump=0.05, Coat_Weight=0.5)
    green = worn('green enamel', (0.05, 0.2, 0.12), 0.2, scale=9, spread=0.12, bump=0.05, Coat_Weight=0.5)
    black = worn('bakelite', (0.012, 0.01, 0.009), 0.25)
    china = material('china', (0.78, 0.74, 0.65), 0.12, Coat_Weight=0.5)
    paper = material('paper', (0.78, 0.71, 0.55), 0.85)
    flour = scanned('macro_flour', 0.3, tint=(0.95, 0.92, 0.85))
    wood = scanned('kitchen_wood', 0.9, tint=(0.62, 0.42, 0.25), rough_add=0.1)
    old = scanned('kitchen_wood', 0.7, tint=(0.3, 0.17, 0.09), rough_add=0.05)
    pastry = through('pastry', (0.86, 0.72, 0.47), (0.62, 0.36, 0.13), 0.5, 0.45)
    towel = scanned('terry_cloth', 0.25, tint=(0.82, 0.8, 0.72))

    def striped(name, w, h, base, bands, px=500):
        def f(X, Y, np):
            c = np.ones(X.shape + (3,)) * base
            for a, b, col in bands:
                c[(X > a * w) & (X < b * w)] = col
                c[(Y > a * h * 0.6) & (Y < b * h * 0.6)] = np.array(col) * 0.9
            n = cloud(np, *X.shape, 90, 4, 2)
            return c * (0.8 + 0.35 * n)[..., None], 0.95, n
        return picture(name, w, h, px, f, bump=0.7, upright=True)

    # --- Gas cooker, back left ---------------------------------------------------------
    cx, cf = -1.9, D - 0.62  # cf: the line of the fronts
    box('cooker', (0.6, 0.58, 0.8), (cx, D - 0.31, 0.08), white, 0.012)
    box('plinth', (0.54, 0.5, 0.08), (cx, D - 0.3, 0), iron, 0)
    box('oven door', (0.54, 0.03, 0.5), (cx, cf - 0.0, 0.2), white, 0.012)
    box('oven glass', (0.34, 0.006, 0.2), (cx, cf - 0.0165, 0.34), material('oven glass', (0.01, 0.008, 0.007), 0.05, Coat_Weight=1.0), 0.002)
    box('drawer', (0.54, 0.025, 0.1), (cx, cf, 0.09), white, 0.008)
    tube('oven handle', [(cx - 0.21, cf - 0.012, 0.655), (cx - 0.2, cf - 0.045, 0.66), (cx + 0.2, cf - 0.045, 0.66), (cx + 0.21, cf - 0.012, 0.655)], 0.008, steel)
    box('control panel', (0.6, 0.03, 0.11), (cx, cf + 0.002, 0.745), black, 0.008)
    for i in range(5):
        k = lathe('tap', [(0, 0), (0.021, 0), (0.019, 0.02), (0, 0.022)], (cx - 0.22 + i * 0.11, cf - 0.012, 0.8), white, 24); k.rotation_euler = (pi / 2, 0, 0)
        box('tap mark', (0.004, 0.004, 0.018), (cx - 0.22 + i * 0.11, cf - 0.035, 0.791), red, 0, (0, (0.9, 0, 0, 0.0, 0)[i], 0))
    box('hob', (0.6, 0.58, 0.025), (cx, D - 0.31, 0.88), white, 0.01)
    box('splash', (0.6, 0.02, 0.34), (cx, D - 0.045, 0.9), white, 0.008)
    box('splash shelf', (0.6, 0.15, 0.012), (cx, D - 0.11, 1.24), white, 0.004)
    fr = (cx + 0.03, D - 0.43)
    for x, y in ((fr[0], fr[1]), (cx - 0.15, D - 0.18), (cx + 0.17, D - 0.18)):
        lathe('burner', [(0, 0), (0.05, 0), (0.05, 0.01), (0.036, 0.012), (0.034, 0.018), (0, 0.019)], (x, y, 0.905), iron, 32)
        r = 0.13 if y == fr[1] else 0.1
        for a in range(4):
            c, s = math.cos(a * pi / 2 + 0.4), math.sin(a * pi / 2 + 0.4)
            tube('grate', [(x + c * r, y + s * r, 0.906), (x + c * r, y + s * r, 0.95), (x + c * 0.045, y + s * 0.045, 0.95)], 0.0045, iron)
    px, py, pz = fr[0], fr[1], 0.956
    pan((px, py, pz), 0.215, 0.165, alu, ears=0.35, dents=9, name='big pan')
    lathe('water', [(0, 0), (0.205, 0)], (px, py, pz + 0.125), material('water', (0.5, 0.45, 0.3), 0.04, Transmission_Weight=0.0, Coat_Weight=1.0), 48)
    grid('boiling sheet', 30, 20, lambda u, v: (px + (u - 0.5) * 0.3, py + (v - 0.5) * 0.24, pz + 0.13 + 0.016 * math.sin(u * 14) * math.sin(v * 9 + 1) + 0.008), pastry, 0.002)
    o = place('wooden_spoon', (px + 0.17, py - 0.06, pz + 0.165), 1.15, 1.15, tilt=(0.25, 0.1))
    flame = glow('gas flame', (0.012, 0.1, 1.0), 5)
    for i in range(26):
        a = i / 26 * 2 * pi; c, s = math.cos(a), math.sin(a); q = Q.uniform(0.85, 1.15)
        o = lathe('flame', [(0.001, 0), (0.0065, 0.008), (0.006, 0.02), (0.003, 0.034 * q), (0, 0.048 * q)], (px + c * 0.04, py + s * 0.04, 0.917), flame, 10)
        o.rotation_euler = (0, 1.08, a); o.rotation_mode = 'XYZ'; o.lightgroup = group('gas'); o.visible_diffuse = o.visible_shadow = False
    # Two teapots, one on top of the other, keeping warm on the back ring
    tx, ty, tz = cx + 0.17, D - 0.18, 0.956
    for z, r, h in ((tz, 0.085, 0.13), (tz + 0.145, 0.06, 0.1)):
        lathe('teapot', [(0, 0), (r * 0.92, 0), (r, 0.01), (r * 1.03, h * 0.45), (r * 0.8, h), (r * 0.84, h + 0.006), (r * 0.8, h + 0.008), (r * 0.4, h + 0.022), (0, h + 0.026)], (tx, ty, z), steel, 48)
        tube('spout', [(tx - r * 0.9, ty - 0.02, z + h * 0.35), (tx - r * 1.35, ty - 0.03, z + h * 0.6), (tx - r * 1.65, ty - 0.035, z + h * 1.0)], 0.009, steel)
        tube('teapot handle', [(tx + r * 0.85, ty - 0.03, z + h * 0.9), (tx + r * 1.6, ty - 0.06, z + h * 0.85), (tx + r * 1.55, ty - 0.06, z + h * 0.3), (tx + r, ty - 0.03, z + h * 0.2)], 0.008, black)
    lathe('knob', [(0.004, 0), (0.012, 0.008), (0.008, 0.018), (0, 0.02)], (tx, ty, tz + 0.27), black, 16)
    place('pot_enamel_01', (cx - 0.17, D - 0.2, 0.956), 0.5, 0.9, pick=0)
    for i, (m, r) in enumerate(((red, 0.036), (white, 0.03), (steel, 0.028))):  # salt, pepper, matches
        lathe('shaker', [(0, 0), (r, 0), (r * 0.85, 0.07), (r * 0.7, 0.085), (0, 0.095)], (cx - 0.2 + i * 0.1, D - 0.1, 1.252), m, 24)
    box('matches', (0.11, 0.06, 0.03), (cx + 0.18, D - 0.1, 1.252), worn('matchbox', (0.5, 0.2, 0.03), 0.7), 0.001, (0, 0, 0.3))
    cloth('oven towel', 0.3, 0.38, striped('towel red', 0.3, 0.38, (0.78, 0.73, 0.62), ((0.08, 0.14, (0.5, 0.03, 0.02)), (0.2, 0.23, (0.5, 0.03, 0.02)), (0.8, 0.86, (0.5, 0.03, 0.02)))), (cx + 0.06, cf - 0.052, 0.668), seed=3)

    # --- Worktop --------------------------------------------------------------------------
    x0, x1 = -1.58, 0.1
    cup = worn('cupboard', (0.62, 0.55, 0.36), 0.4, scale=16, dust=(0.35, 0.9), bump=0.2)
    odd = worn('cupboard odd', (0.33, 0.46, 0.4), 0.4, scale=16, dust=(0.35, 0.9), bump=0.2)
    box('carcass', (x1 - x0, 0.54, 0.78), ((x0 + x1) / 2, D - 0.29, 0.08), cup, 0.003)
    box('kick', (x1 - x0, 0.46, 0.08), ((x0 + x1) / 2, D - 0.27, 0), iron, 0)
    n = 4; dw = (x1 - x0) / n
    for i in range(n):
        x = x0 + dw * (i + 0.5); m = odd if i == 2 else cup
        pull = 0.09 if i == 1 else 0
        box('drawer front', (dw - 0.012, 0.022, 0.15), (x, cf + 0.045 - pull, 0.695), m, 0.006)
        if pull:
            box('drawer side', (dw - 0.04, pull + 0.02, 0.1), (x, cf + 0.055 - pull / 2 + 0.01, 0.71), wood, 0.002)
        tube('pull', [(x - 0.05, cf + 0.034 - pull, 0.775), (x - 0.04, cf + 0.014 - pull, 0.765), (x + 0.04, cf + 0.014 - pull, 0.765), (x + 0.05, cf + 0.034 - pull, 0.775)], 0.005, steel)
        box('door front', (dw - 0.012, 0.022, 0.56), (x, cf + 0.045, 0.115), m, 0.006)
        for dx in (-1, 1): box('stile', (0.045, 0.01, 0.56), (x + dx * (dw / 2 - 0.03), cf + 0.031, 0.115), m, 0.003)
        for z in (0.115, 0.63): box('rail', (dw - 0.106, 0.01, 0.045), (x, cf + 0.031, z), m, 0.003)
        k = lathe('door knob', [(0, 0), (0.008, 0), (0.006, 0.012), (0.014, 0.02), (0.012, 0.027), (0, 0.029)], (x + (dw / 2 - 0.035) * (1 if i % 2 == 0 else -1), cf + 0.026, 0.5), steel, 20); k.rotation_euler = (pi / 2, 0, 0)
    box('worktop', (x1 - x0 + 0.01, 0.6, 0.036), ((x0 + x1) / 2, D - 0.305, 0.862), wood, 0.006)

    # The flour itself: drifted deep in the middle, swept thin where he rolls
    tw, td = x1 - x0 - 0.02, 0.57

    def heap(u, v):
        x, y = u * tw, v * td
        h = 0.105 * math.exp(-(math.hypot((x - 0.36) / 0.17, (y - 0.15) / 0.105)) ** 1.5) + 0.06 * math.exp(-(math.hypot((x - 1.3) / 0.11, (y - 0.12) / 0.075)) ** 1.6) + 0.05 * math.exp(-(((x - 0.72) / 0.16) ** 2 + ((y - 0.42) / 0.07) ** 2))
        h *= 1 + 0.16 * noise.noise(Vector((x * 16, y * 16, 2))) + 0.08 * noise.noise(Vector((x * 45, y * 45, 5)))
        h += 0.004 * (1 + math.sin(x * 11 + y * 7)) * (0.5 + 0.5 * math.sin(y * 23 + x * 5)) + 0.003 * math.sin(x * 47) * math.sin(y * 39)
        return h * min(1, 30 * v, 12 * u, 12 * (1 - u), 12 * (1 - v))

    def bed(x, y):  # the height of the flour at a place in the room
        return 0.8985 + heap(min(1, max(0, (x - x0 - 0.01) / tw)), min(1, max(0, (y - D + 0.595) / td)))

    def topping(X, Y, np):
        b, g = cloud(np, *X.shape, 14, 31), cloud(np, *X.shape, 160, 32, 2)
        f = step(np, 0.3, 0.55, 0.82 + 0.8 * (b - 0.5) + 0.3 * (g - 0.5) - 0.9 * np.exp(-((X - 1.12) / 0.09) ** 2 - ((Y - 0.05) / 0.12) ** 2))
        for sx in (0.05, 0.62, 0.7, 0.79, 0.86):  # finger drags
            f *= 1 - 0.75 * np.exp(-((X - sx - 0.12 * np.sin(Y * 6)) / 0.008) ** 2) * (Y < 0.3)
        w = np.array((0.36, 0.21, 0.1)) * (0.7 + 0.6 * cloud(np, *X.shape, 4, 33))[..., None]
        return w * (1 - f[..., None]) + np.array((0.88, 0.86, 0.79)) * f[..., None], 0.45 + 0.5 * f, f + 0.4 * g
    m = picture('floured top', tw, td, 1700, topping, bump=0.6)
    grid('flour', 150, 60, lambda u, v: (x0 + 0.01 + u * tw, D - 0.605 + 0.01 + v * td, 0.8985 + heap(u, v)), m)
    raw = through('raw dough', (0.88, 0.82, 0.68), (0.93, 0.91, 0.85), 0.6, 0.25, 12)

    ry = D - 0.44
    # The sheet he is rolling, hanging over the edge, and the long pin across it
    def rolled(u, v):
        a, r = u * 2 * pi, v
        x, y = -0.67 + 0.34 * r * math.cos(a) * (1 + 0.04 * math.sin(3 * a)), ry - 0.05 + 0.235 * r * math.sin(a) * (1 + 0.05 * math.sin(2 * a + 1))
        over = max(0.0, (D - 0.607) - y)
        z = max(0.911, bed(x, max(y, D - 0.59)) + 0.005) + 0.0025 * math.sin(x * 40) * math.sin(y * 31)
        return (x, y + over * 0.93 - (0.007 + 0.006 * math.sin(x * 34 + 1) * min(1, over * 12)) * (over > 0), z - over * 1.15 + 0.004 * math.sin(x * 30) * (over > 0))
    grid('rolled sheet', 120, 40, rolled, raw, 0.0025)
    prof = [(0, 0), (0.007, 0.002), (0.011, 0.02), (0.017, 0.3), (0.0175, 0.45), (0.017, 0.6), (0.011, 0.88), (0.007, 0.898), (0, 0.9)]
    prof = [(a * 1.35, b) for a, b in prof]
    p = lathe('long pin', prof, (-1.32, D - 0.42, 1.022), floury(scanned('kitchen_wood', 0.7, tint=(0.46, 0.27, 0.13)), 2, 0.28, 0.66), 24); p.rotation_euler = (0, pi / 2 + 0.07, -0.12)
    dough((-0.8, D - 0.475, 0.996), 0.17, 9, raw, 1.15, 0.5)
    # Over the edge and down the fronts
    fall('flour on the edge', x1 - x0, 0.05, ((x0 + x1) / 2, D - 0.6065, 0.875), 61, 0.95, 0.42)
    fall('flour fall', 0.4, 0.56, (-1.3, cf + 0.0245, 0.57), 64, 0.95)
    fall('flour fall', 0.36, 0.15, (-1.0, cf - 0.0585, 0.77), 67, 0.95, 0.34)
    fall('flour fall', 0.3, 0.3, (-0.3, cf + 0.0243, 0.7), 71, 0.85)
    # Sheets waiting between tea towels
    for i in range(7):
        r = 0.135 + Q.uniform(-0.008, 0.01); m = towel if i % 3 == 0 else pastry
        ph = Q.uniform(0, 6)
        o = grid('stacked', 40, 6, lambda u, v: (-1.37 + Q.uniform(-0.001, 0.001) + r * v * math.cos(u * 2 * pi) * 1.05, D - 0.25 + r * v * math.sin(u * 2 * pi), 0.914 + i * 0.0135 + 0.004 * math.sin(u * 2 * pi * 4 + ph) * v - (0.012 * v ** 6)), m, 0.004)
    shell_m = material('eggshell', (0.6, 0.34, 0.19), 0.45)
    place('wooden_bowl_01', (-0.2, D - 0.2, 0.905), 0.4, 0.86)
    for i in range(7):
        a = i * 1.05; r = 0.06 if i < 6 else 0
        egg((-0.2 + r * math.cos(a), D - 0.2 + r * math.sin(a), 0.945 + (0.022 if i == 6 else 0)), shell_m, a)
    for i, (x, y) in enumerate(((-0.36, D - 0.42), (-0.33, D - 0.39))):  # broken shells
        o = lathe('shell half', [(0.022 * math.sin(pi * q / 14), -0.027 * math.cos(pi * q / 14)) for q in range(8)], (x, y, bed(x, y) + 0.026), shell_m, 20); o.rotation_euler = (0.5 + i, 0.3, i); o.modifiers.new('t', 'SOLIDIFY').thickness = 0.0008
    # Flour bag, torn open
    def bag(at, w, d, h, mat, band, turn, open_=True, label='UN'):
        rnd = random.Random(int(abs(at[0]) * 1000)); ph = [rnd.uniform(0, 6) for _ in range(5)]
        def f(u, v):
            a = u * 2 * pi; c, s = math.cos(a), math.sin(a)
            k = 1 / max(abs(c), abs(s)) ** 0.85
            belly = 1 + 0.08 * math.sin(pi * v) + 0.012 * math.sin(a * 5 + v * 9 + ph[0]) + 0.012 * math.sin(a * 9 - v * 15 + ph[1]) - (0.1 * max(0, v - 0.8) / 0.2 if not open_ else -0.05 * max(0, v - 0.85) / 0.15)
            return (w / 2 * c * k * belly, d / 2 * s * k * belly * (1 if open_ else 1 - 0.8 * max(0, v - 0.75) / 0.25), h * v + (0.012 * math.sin(a * 3 + ph[2]) * v ** 4))
        o = grid('bag', 72, 24, f, mat, 0.0015); o.location, o.rotation_euler = at, (0, 0, turn)
        lathe('bag fill', [(0, h * 0.08), (w * 0.3, h * 0.02), (w * 0.56, -0.01)], (at[0], at[1], at[2] + h * 0.8), flour, 24) if open_ else None
        mt = Matrix.Translation(at) @ Euler((0, 0, turn)).to_matrix().to_4x4()
        for z, hh, b in ((0.52, 0.2, band),):
            q = panel('bag print', w * 0.82, h * hh, (0, 0, 0), b); q.matrix_world = mt @ Matrix.Translation((0, -d / 2 * 1.115, h * z)) @ Euler(UP).to_matrix().to_4x4()
        q = words(label, (0, 0, 0), h * 0.17, paper); q.matrix_world = mt @ Matrix.Translation((0, -d / 2 * 1.115 - 0.001, h * 0.52)) @ Euler(UP).to_matrix().to_4x4()
    sack = worn('bag paper', (0.72, 0.62, 0.44), 0.85, scale=18, bump=0.5)
    ink, inkr = worn('blue print', (0.02, 0.07, 0.25), 0.8), worn('red print', (0.45, 0.04, 0.02), 0.8)
    bag((-1.12, D - 0.13, 0.905), 0.17, 0.11, 0.25, sack, ink, 0.15)
    bag((-0.93, D - 0.11, 0.905), 0.15, 0.1, 0.22, sack, inkr, -0.2, False)
    # Butter, cheese in its tin, a jug of milk
    box('butter dish', (0.16, 0.1, 0.012), (-0.52, D - 0.3, 0.908), china, 0.004, (0, 0, 0.4))
    box('butter', (0.09, 0.055, 0.035), (-0.525, D - 0.3, 0.92), material('butter', (0.82, 0.56, 0.13), 0.4, Subsurface_Weight=0.3), 0.006, (0, 0, 0.42))
    place('jug_01', (-0.46, D - 0.13, 0.905), 0.7, 0.95)
    # Pans stacked by the fridge
    z, tw_ = 0.902, ((0.17, 0.09, alu, 0.4, None), (0.155, 0.08, blue, None, 1.0), (0.15, 0.1, alu, None, 2.0), (0.125, 0.075, red, 2.7, None), (0.12, 0.07, white, None, 0.3), (0.1, 0.065, alu, 0.9, None))
    for i, (r, h, m, ha, ea) in enumerate(tw_):
        pan((-0.07 + Q.uniform(-0.012, 0.012) - 0.0, D - 0.42 + Q.uniform(-0.012, 0.012), z), r * 0.92, h, m, ha, ea, 3 if m is alu else 0, (Q.uniform(-0.04, 0.04), Q.uniform(-0.05, 0.05)), black if m is red else None)
        z += h * 0.56

    # --- Shelf, hooks, notes ------------------------------------------------------------------
    sz, sx0, sx1 = 1.84, -1.52, 0.02
    box('shelf', (sx1 - sx0, 0.2, 0.026), ((sx0 + sx1) / 2, D - 0.1, sz), old, 0.004, (0, 0.006, 0))
    for x in (-1.36, -0.72, -0.12):
        tube('bracket', [(x, D - 0.004, sz - 0.16), (x, D - 0.06, sz - 0.09), (x, D - 0.17, sz - 0.004)], 0.006, iron)
    glass_l = lambda c: worn('jar', c, 0.35, scale=70, spread=0.3, bump=0.6, Coat_Weight=1.0, Coat_Roughness=0.03)
    jars = [glass_l(c) for c in ((0.5, 0.13, 0.03), (0.66, 0.5, 0.25), (0.05, 0.025, 0.012), (0.75, 0.7, 0.58), (0.45, 0.03, 0.015), (0.2, 0.22, 0.05))]
    x = sx0 + 0.09
    for i, (kind, r, h) in enumerate((('jar', 0.05, 0.17), ('jar', 0.05, 0.14), ('tin', 0.06, 0.13), ('jar', 0.04, 0.12), ('jar', 0.045, 0.19), ('gap', 0.03, 0), ('tin', 0.05, 0.18), ('jar', 0.04, 0.1), ('jar', 0.04, 0.115), ('gap', 0.11, 0), ('jar', 0.055, 0.15), ('tin', 0.045, 0.1), ('jar', 0.038, 0.13))):
        x += r; at = (x, D - 0.1 + Q.uniform(-0.02, 0.02), sz + 0.027)
        if kind == 'jar':
            lathe('jar', [(0, 0), (r, 0), (r, h * 0.8), (r * 0.8, h * 0.9), (r * 0.8, h * 0.93)], at, jars[i % 6], 36)
            lathe('jar lid', [(r * 0.86, h * 0.9), (r * 0.86, h), (0, h + 0.002)], at, (steel, red, brass)[i % 3], 36)
        elif kind == 'tin':
            lathe('tin', [(0, 0), (r, 0), (r, h * 0.86), (r * 1.02, h * 0.87), (r * 1.02, h), (r * 0.4, h + 0.008), (0, h + 0.008)], at, (red, green, blue)[i % 3], 40)
            lathe('tin band', [(r + 0.0006, h * 0.3), (r + 0.0006, h * 0.62)], at, brass, 40)
        x += r + 0.018
    place('alarm_clock_01', (sx0 + 0.88, D - 0.12, sz + 0.027), 0.1, 0.95)
    rod = 1.765
    tube('hook rail', [(sx0 + 0.02, D - 0.05, rod), ((sx0 + sx1) / 2, D - 0.05, rod - 0.004), (sx1 - 0.02, D - 0.05, rod)], 0.006, steel)
    for i in range(11):
        x = sx0 + 0.09 + i * 0.137 + Q.uniform(-0.02, 0.02); y = D - 0.056
        tube('hook', [(x, y + 0.006, rod - 0.004), (x, y - 0.004, rod + 0.012), (x, y - 0.01, rod - 0.01), (x + 0.002, y - 0.004, rod - 0.04), (x, y - 0.016, rod - 0.05), (x, y - 0.024, rod - 0.036)], 0.002, steel)
        if i in (1, 9):  # ladle, skimmer
            tube('ladle handle', [(x, y - 0.018, rod - 0.04), (x, y - 0.02, rod - 0.2), (x, y - 0.024, rod - 0.31)], 0.0045, steel)
            q = lathe('ladle bowl', [(0.045 * math.sin(k * pi / 12), -0.045 * math.cos(k * pi / 12)) for k in range(7)] if i == 1 else [(0, 0), (0.05, 0.004), (0.058, 0.012)], (x, y - 0.045, rod - 0.33), steel, 32)
            q.rotation_euler = (1.2, 0, 0); q.modifiers.new('t', 'SOLIDIFY').thickness = 0.002
        if i == 3:  # colander
            q = lathe('colander', [(0, 0), (0.05, 0.004), (0.095, 0.04), (0.118, 0.09), (0.128, 0.092)], (x, y - 0.008, rod - 0.17), white, 48); q.rotation_euler = (pi / 2, 0, 0); q.modifiers.new('t', 'SOLIDIFY').thickness = 0.002
            for k in range(40):
                a, rr = k * 2.4, 0.013 * math.sqrt(k + 1)
                if rr < 0.09:
                    z_ = 0.004 + 0.036 * max(0, (rr - 0.05) / 0.045)
                    e = lathe('hole', [(0, 0), (0.0042, 0)], (x + rr * math.cos(a), y - 0.0125 - z_, rod - 0.17 + rr * math.sin(a)), iron, 10); e.rotation_euler = (pi / 2, 0, 0)
    def note(seed, lines):
        def f(X, Y, np):
            w, h = X.max(), Y.max(); c = np.ones(X.shape + (3,)) * (0.78, 0.7, 0.5) * (0.85 + 0.25 * cloud(np, *X.shape, 5, seed))[..., None]
            rng = np.random.default_rng(seed)
            for i in range(lines):
                y = h * (0.88 - 0.8 * i / lines); L = rng.uniform(0.5, 0.86) * w
                wob = 0.0022 * np.sin(X * 900 + 3 * np.sin(X * 330 + i)) * (np.sin(X * 240 + i * 2) > -0.75)
                c[(np.abs(Y - y - wob) < 0.0011) & (X > 0.08 * w) & (X < L) & (np.sin(X * 210 + i * 9) > -0.8)] = (0.03, 0.05, 0.2)
            c[np.hypot(X - w * 0.75, Y - h * 0.25) < 0.012] = (0.55, 0.4, 0.16)
            return c, 0.85, None
        return f
    for (x, z, w, h, a, s, k) in ((-0.93, 1.43, 0.15, 0.2, 0.05, 1, 11), (-0.73, 1.4, 0.13, 0.17, -0.07, 2, 8), (-0.56, 1.46, 0.1, 0.13, 0.1, 3, 5)):
        panel('note', w, h, (x, D - 0.017, z), picture('note', w, h, 420, note(s, k)), (pi / 2 - 0.02, a, 0))
        box('tape', (0.045, 0.001, 0.016), (x + a, D - 0.02, z + h / 2 - 0.008), material('tape', (0.7, 0.55, 0.25), 0.3), 0, (0, a * 3, 0))

    # --- Fridge and radio ------------------------------------------------------------------------
    fx, fh = 0.42, 1.46
    f_ = worn('fridge', (0.78, 0.71, 0.54), 0.2, scale=5, spread=0.14, bump=0.04, Coat_Weight=0.4)
    for z, h, nm in ((0.06, fh - 0.06, 'fridge'),):
        o = box(nm, (0.58, 0.5, h), (fx, D - 0.29, z), f_, 0.055); o.modifiers['bevel'].segments = 8
        o = box('fridge door', (0.58, 0.07, h - 0.05), (fx, cf + 0.03, z + 0.03), f_, 0.034); o.modifiers['bevel'].segments = 8
    box('fridge foot', (0.5, 0.42, 0.06), (fx, D - 0.3, 0), iron, 0)
    tube('fridge handle', [(fx - 0.235, cf - 0.004, 1.12), (fx - 0.235, cf - 0.04, 1.1), (fx - 0.235, cf - 0.045, 0.98), (fx - 0.235, cf - 0.04, 0.86), (fx - 0.235, cf - 0.004, 0.84)], 0.011, steel)
    box('badge', (0.13, 0.006, 0.02), (fx + 0.12, cf - 0.007, 1.33), steel, 0.004)
    def bus(X, Y, np):  # a child's felt-tip bus
        c = np.ones(X.shape + (3,)) * (0.8, 0.77, 0.68); x, y = X / 0.21, Y / 0.15
        n = cloud(np, *X.shape, 30, 5); j = 0.02 * np.sin(y * 20)
        body = (x > 0.14 + j) & (x < 0.86 + j) & (y > 0.25) & (y < 0.82 + 0.02 * np.sin(x * 14))
        c[body & (np.sin((x + y * 0.4) * 190) > -0.6)] = (0.6, 0.025, 0.02)
        for yy in (0.4, 0.63):
            for k in range(4):
                c[(np.abs(x - 0.25 - k * 0.165) < 0.055) & (np.abs(y - yy) < 0.065)] = (0.3, 0.5, 0.6)
        for k in (0.3, 0.7):
            c[np.hypot((x - k) * 1.4, y - 0.22) < 0.09] = (0.02, 0.02, 0.025); c[np.hypot((x - k) * 1.4, y - 0.22) < 0.035] = (0.6, 0.6, 0.55)
        c[(np.hypot((x - 0.92) * 1.4, y - 0.93) < 0.13)] = (0.8, 0.5, 0.02); c[(y < 0.13) & (np.sin(x * 120) > -0.4)] = (0.06, 0.3, 0.05)
        return c * (0.85 + 0.25 * n)[..., None], 0.85, None
    def table_(X, Y, np):  # a timetable
        c = np.ones(X.shape + (3,)) * (0.76, 0.74, 0.66); x, y = X / 0.13, Y / 0.2
        c[y > 0.86] = (0.42, 0.03, 0.02)
        rng = np.random.default_rng(3); g = rng.random((40, 24))
        i, j = np.minimum((y * 40).astype(int), 39), np.minimum((x * 24).astype(int), 23)
        c[(g[i, j] > 0.35) & (y < 0.82) & (y > 0.05) & (x > 0.06) & (x < 0.94) & ((y * 40) % 1 < 0.55) & (j % 4 != 3)] = (0.16, 0.16, 0.18)
        return c, 0.8, None
    panel('drawing', 0.21, 0.15, (fx + 0.03, cf - 0.0085, 0.93), picture('drawing', 0.21, 0.15, 600, bus), (pi / 2, 0.05, 0))
    panel('timetable', 0.13, 0.2, (fx + 0.17, cf - 0.0085, 1.14), picture('timetable', 0.13, 0.2, 400, table_), (pi / 2, -0.03, 0))
    for x, z, m in ((fx + 0.02, 1.0, blue), (fx + 0.165, 1.235, red), (fx - 0.05, 1.18, green)):
        k = lathe('magnet', [(0, 0), (0.013, 0), (0.012, 0.007), (0, 0.009)], (x, cf - 0.008, z), m, 24); k.rotation_euler = (pi / 2, 0, 0)
    rx, rzz = fx - 0.07, fh + 0.002
    def face(X, Y, np):
        x, y = X, Y
        c = np.ones(X.shape + (3,)) * (0.09, 0.03, 0.014) * (0.8 + 0.5 * cloud(np, *X.shape, 40, 9))[..., None]
        grill = (x > 0.02) & (x < 0.19) & (y > 0.025) & (y < 0.165)
        dots = np.hypot((x % 0.0075) - 0.00375, (y % 0.0075) - 0.00375) < 0.0022
        c[grill] = (0.62, 0.48, 0.25); c[grill & dots] = (0.02, 0.012, 0.008)
        dial = (x > 0.205) & (x < 0.305) & (y > 0.1) & (y < 0.165)
        c[dial] = (0.72, 0.62, 0.36); c[dial & (np.abs(y - 0.125) < 0.0012)] = (0.05, 0.03, 0.02)
        c[dial & ((x % 0.012) < 0.0016) & (y > 0.125) & (y < 0.143)] = (0.05, 0.03, 0.02); c[dial & (np.abs(x - 0.262) < 0.0014)] = (0.6, 0.03, 0.01)
        return c, 0.4, None
    leather = worn('radio leather', (0.16, 0.055, 0.02), 0.5, scale=60, bump=0.4)
    box('radio', (0.33, 0.1, 0.19), (rx, D - 0.42, rzz), leather, 0.012)
    panel('radio face', 0.325, 0.185, (rx, D - 0.471, rzz + 0.095), picture('radio face', 0.325, 0.185, 900, face, coat=0.3), UP)
    for x in (0.075, 0.125):
        k = lathe('dial knob', [(0, 0), (0.017, 0), (0.015, 0.014), (0, 0.015)], (rx + x, D - 0.471, rzz + 0.055), brass, 28); k.rotation_euler = (pi / 2, 0, 0)
    tube('radio handle', [(rx - 0.13, D - 0.42, rzz + 0.185), (rx - 0.12, D - 0.42, rzz + 0.225), (rx + 0.12, D - 0.42, rzz + 0.225), (rx + 0.13, D - 0.42, rzz + 0.185)], 0.006, leather)
    tube('aerial', [(rx + 0.15, D - 0.4, rzz + 0.17), (rx + 0.22, D - 0.4, rzz + 0.42), (rx + 0.29, D - 0.39, rzz + 0.68)], 0.0022, steel)
    pan((fx + 0.19, D - 0.24, rzz), 0.085, 0.14, green, ears=0.2)

    # --- By the door: a photograph and an old destination blind ----------------------------------
    def portrait(X, Y, np):
        x, y = X / 0.3 - 0.5, Y / 0.4
        x = x * 0.75
        soft = lambda d, s=0.006: 1 / (1 + np.exp(np.clip(d / s, -40, 40)))
        g = 0.5 - 0.35 * np.hypot(x * 1.3, y - 0.6) + 0.08 * cloud(np, *X.shape, 4, 2)
        def put(mask, val):
            nonlocal g
            g = g * (1 - mask) + val * mask
        ell = lambda cx, cy, a, b: np.hypot((x - cx) / a, (y - cy) / b) - 1
        put(soft(np.maximum(np.abs(x) - (0.15 + 0.62 * np.clip(0.33 - y, 0, 0.16) ** 0.8), y - 0.33), 0.008), 0.075 + 0.05 * (x < 0))
        put(soft(np.maximum(np.abs(x) - (y - 0.1) * 0.32, y - 0.32), 0.004), 0.62)
        put(soft(np.maximum(np.abs(x) - 0.013 - (0.3 - y) * 0.05, y - 0.275), 0.003), 0.06)
        put(soft(ell(0, 0.5, 0.155, 0.185), 0.05), 0.06)  # hair
        put(soft(ell(-0.1, 0.42, 0.06, 0.09), 0.08), 0.07); put(soft(ell(0.1, 0.42, 0.06, 0.09), 0.08), 0.05)
        put(soft(np.maximum(np.abs(x) - 0.048, np.abs(y - 0.35) - 0.06), 0.005), 0.4)
        fc = soft(ell(0.004, 0.505, 0.105, 0.148), 0.035)
        put(fc, 0.68 - 0.95 * np.clip(x + 0.02, 0, 1) - 0.25 * np.clip(0.45 - y, 0, 1))
        for s in (-1, 1):
            put(soft(ell(s * 0.043, 0.527, 0.021, 0.0095), 0.2), 0.1); put(soft(np.abs(y - 0.553 + 18 * (x - s * 0.043) ** 2) - 0.0035, 0.002) * (np.abs(x - s * 0.043) < 0.027), 0.12)
            put(soft(ell(s * 0.06, 0.465, 0.022, 0.018), 0.4) * 0.35, 0.75)
        put(soft(ell(0.012, 0.478, 0.012, 0.012), 0.4) * 0.5, 0.35)
        put(soft(np.abs(y - 0.417 - 7 * x ** 2) - 0.008 + 1.6 * x ** 2, 0.002) * (np.abs(x) < 0.05), 0.2)
        put(soft(np.abs(y - 0.4205 - 7 * x ** 2) - 0.003 + x ** 2, 0.001) * (np.abs(x) < 0.036), 0.85)
        put(soft(np.maximum(np.abs(x) - (0.125 + (y - 0.6) * 0.42), np.abs(y - 0.685 + 1.2 * x ** 2) - 0.075), 0.005), 0.1 + 0.08 * (x < -0.02))
        put(soft(np.maximum(np.abs(x) - 0.13, np.abs(y - 0.617 + 1.2 * x ** 2) - 0.02), 0.004), 0.035)
        put(soft(ell(0, 0.592 , 0.125, 0.026), 0.06), 0.03)
        put(soft(ell(0, 0.668, 0.022, 0.03), 0.1), 0.85); put(soft(ell(0, 0.668, 0.011, 0.016), 0.2), 0.3)
        put(soft(ell(-0.12, 0.2, 0.017, 0.017), 0.2), 0.7)
        brd = (np.abs(x) > 0.345) | (np.abs(y - 0.5) > 0.47)
        g = np.where(brd, 0.72, np.clip(g, 0, 1))[..., None]
        return g * np.array((1.0, 0.82, 0.58)) * 0.95, 0.35, None
    hx, hz = 2.22, 1.83
    panel('photograph', 0.3, 0.4, (hx, D - 0.016, hz), picture('photograph', 0.3, 0.4, 700, portrait, coat=0.7), UP)
    gilt = worn('gilt', (0.55, 0.33, 0.1), 0.38, 1.0, scale=40, bump=0.4)
    for s in (-1, 1):
        box('photo frame', (0.035, 0.028, 0.47), (hx + s * 0.165, D - 0.014, hz - 0.235), gilt, 0.008)
        box('photo frame', (0.33, 0.028, 0.035), (hx, D - 0.014, hz + s * 0.217 - 0.0175), gilt, 0.008)
    strands, faces = [], []  # one length of old tinsel over the top corner
    line = [Vector((hx - 0.2 + 0.4 * t, D - 0.045, hz + 0.235 - 0.05 * math.sin(pi * t) * 0 + 0.012 * math.sin(t * 9))) for t in [i / 40 for i in range(41)]]
    line = [Vector((hx - 0.2, D - 0.045, hz - 0.12 + 0.35 * i / 24)) for i in range(24)] + line + [Vector((hx + 0.2, D - 0.045, hz + 0.23 - 0.2 * i / 14)) for i in range(14)]
    for p in line:
        for _ in range(16):
            d = Vector((Q.gauss(0, 1), Q.gauss(0, 0.6), Q.gauss(0, 1))).normalized() * Q.uniform(0.012, 0.026); w_ = d.cross(Vector((Q.random(), Q.random(), Q.random()))).normalized() * 0.0008
            b = len(strands); q = p + Vector((Q.uniform(-0.006, 0.006), 0, Q.uniform(-0.008, 0.008)))
            strands += [q - d - w_, q - d + w_, q + d + w_, q + d - w_]; faces.append((b, b + 1, b + 2, b + 3))
    mesh('tinsel', strands, faces, material('tinsel', (0.85, 0.55, 0.2), 0.2, 1.0))

    bz = 2.4
    case = worn('blind case', (0.03, 0.03, 0.032), 0.45, bump=0.1)
    box('blind', (1.16, 0.05, 0.31), (DOOR, D - 0.03, bz), case, 0.008)
    def cloth_(X, Y, np):
        n = cloud(np, *X.shape, 20, 6)
        c = np.ones(X.shape + (3,)) * (0.014, 0.013, 0.013) * (0.6 + 1.2 * n)[..., None]
        c[np.abs(Y - 0.012 - 0.002 * n) < 0.003] *= 4
        return c, 0.55 + 0.3 * n, n * 0.4
    panel('blind cloth', 1.09, 0.24, (DOOR, D - 0.0565, bz + 0.155), picture('blind cloth', 1.09, 0.24, 900, cloth_), UP)
    letters = material('blind letters', (0.82, 0.68, 0.32), 0.6)
    words('NOT IN SERVICE', (DOOR, D - 0.0572, bz + 0.158), 0.19, letters, UP, 0.72)
    for s in (-1, 1): box('case end', (0.03, 0.062, 0.33), (DOOR + s * 0.575, D - 0.031, bz - 0.01), brass, 0.005)
    # Cards on a sagging string, right wall
    def card(k):
        def f(X, Y, np):
            x, y = X / 0.12, Y / 0.16
            c = np.ones(X.shape + (3,)) * ((0.42, 0.03, 0.02), (0.75, 0.68, 0.5), (0.02, 0.07, 0.2), (0.04, 0.17, 0.09))[k]
            gold, pale, leaf = np.array((0.75, 0.42, 0.06)), np.array((0.8, 0.75, 0.62)), np.array((0.03, 0.16, 0.08))
            if k in (0, 1):  # a tree
                t = (y > 0.22) & (y < 0.85) & (np.abs(x - 0.5) < (0.88 - y) * 0.5 * (0.6 + 0.4 * ((y * 6) % 1 < 0.6)))
                c[t] = pale if k == 0 else leaf; c[(np.abs(x - 0.5) < 0.04) & (y > 0.14) & (y < 0.22)] = gold
            else:  # a star, or a bird
                a, r = np.arctan2(y - 0.55, (x - 0.5) * 0.75), np.hypot((x - 0.5) * 0.75, y - 0.55)
                c[r < 0.1 + 0.2 * np.abs(np.cos(a * 2)) ** 5] = gold if k == 2 else pale
                c[(y < 0.2 + 0.03 * np.sin(x * 9))] = pale
            return c, 0.6, None
        return picture('card', 0.12, 0.16, 260, f)
    kinds = [card(k) for k in range(4)]
    ya, yb, sag = 4.2, 0.85, lambda t: 2.42 - 0.17 * math.sin(pi * t)
    tube('card string', [(W / 2 - 0.02, ya + (yb - ya) * t, sag(t)) for t in [i / 8 for i in range(9)]], 0.0016, paper)
    for i, t in enumerate((0.1, 0.2, 0.33, 0.42, 0.55, 0.72, 0.8)):
        y = ya + (yb - ya) * t
        for q, m in ((0.1, kinds[(i * 3) % 4]), (0.34, paper)):
            o = panel('card', 0.13, 0.17, (0, 0, 0), m)
            o.matrix_world = Matrix.Translation((W / 2 - 0.022, y, sag(t))) @ Euler((0, 0, -pi / 2)).to_matrix().to_4x4() @ Euler((pi / 2 - (q if m is not paper else 0.03), Q.uniform(-0.1, 0.1), 0)).to_matrix().to_4x4() @ Matrix.Translation((0, -0.085, 0))

    # Floury hands: the fridge, the oven, a cupboard
    def hand(name, at, turn, k=0.8, w=0.2):
        def a(X, Y, np):
            x, y = X - w / 2, Y - 0.08; g = cloud(np, *X.shape, 26, 5 + int(k * 10))
            out = np.maximum(0, 1 - np.hypot(x / 0.042, y / 0.045) ** 4)
            for ang, L, x0 in ((0.28, 0.07, -0.032), (0.08, 0.082, -0.012), (-0.08, 0.078, 0.01), (-0.26, 0.062, 0.03), (1.15, 0.055, -0.036)):
                sx, sy = math.sin(-ang), math.cos(ang); y0 = 0.034 if ang < 1 else -0.01
                u = np.clip(((x - x0) * sx + (y - y0) * sy) / L, 0, 1)
                out = np.maximum(out, 1 - (np.hypot(x - x0 - sx * L * u, y - y0 - sy * L * u) / 0.0095) ** 4)
            return np.clip(out, 0, 1) * step(np, 0.3, 0.62, g) * k
        panel(name, w, 0.2, at, picture(name, w, 0.2, 400, lambda X, Y, np: (np.ones(X.shape + (3,)) * (0.85, 0.82, 0.74), 0.9, None), clear=a), (pi / 2, turn, 0))
    hand('smudge', (fx - 0.15, cf - 0.0095, 1.28), 0.35, 0.95); hand('smudge b', (fx - 0.12, cf - 0.0092, 0.72), -0.5, 0.7)
    hand('smudge c', (x0 + dw * 2.5, cf + 0.033, 0.36), 0.2, 0.9)

    # The shopping trolley, parked by the glass
    def tartan(X, Y, np):
        c = np.ones(X.shape + (3,)) * (0.3, 0.03, 0.025)
        for v in (X, Y):
            u = (v / 0.12) % 1
            c[(u > 0.3) & (u < 0.55)] *= np.array((0.25, 0.9, 1.1)); c[np.abs(u - 0.42) < 0.025] = (0.6, 0.42, 0.06); c[np.abs(u - 0.85) < 0.02] = (0.6, 0.55, 0.42)
        n = cloud(np, *X.shape, 120, 3, 2)
        return c * (0.65 + 0.5 * n)[..., None], 0.85, n
    tm, tt = picture('tartan', 0.36, 0.6, 700, tartan, upright=True), Matrix.Translation((2.06, 0.5, 0)) @ Matrix.Rotation(-0.5, 4, 'Z') @ Matrix.Rotation(-0.1, 4, 'X')
    def body(u, v):
        a = u * 2 * pi; c, q = math.cos(a), math.sin(a); k = 1 / max(abs(c), abs(q)) ** 0.8
        puff = 1 + 0.06 * math.sin(pi * v) + 0.02 * math.sin(a * 4 + v * 7) - 0.5 * max(0, v - 0.93) / 0.07
        return (0.155 * c * k * puff, 0.105 * q * k * puff, 0.1 + 0.56 * v + 0.012 * math.sin(a * 2) * v)
    kit_ = [grid('trolley bag', 64, 30, body, tm), box('trolley flap', (0.31, 0.22, 0.012), (0, 0, 0.635), black, 0.005)]
    for q in (-1, 1):
        kit_.append(tube('trolley frame', [(q * 0.12, 0.13, 0.06), (q * 0.12, 0.13, 0.5), (q * 0.12, 0.14, 0.88), (q * 0.09, 0.17, 0.97), (0, 0.18, 0.985)], 0.008, steel))
        w_ = lathe('wheel', [(0, -0.012), (0.03, -0.012), (0.065, -0.015), (0.07, 0), (0.065, 0.015), (0.03, 0.012), (0, 0.012)], (q * 0.18, 0.13, 0.07), black, 36); w_.rotation_euler = (0, pi / 2, 0); kit_.append(w_)
    for o in kit_:
        o.matrix_world = tt @ Matrix.LocRotScale(o.location, o.rotation_euler, None)

    # A radiator with a towel on it, a stockpot under the table
    rad = worn('radiator', (0.55, 0.47, 0.32), 0.35, scale=12, bump=0.1)
    for i in range(11):
        y = 1.2 + i * 0.075
        o = box('radiator', (0.09, 0.05, 0.62), (W / 2 - 0.08, y, 0.12), rad, 0.02); o.modifiers['bevel'].segments = 5
    for z in (0.2, 0.64): tube('radiator pipe', [(W / 2 - 0.08, 1.12, z), (W / 2 - 0.08, 1.6, z), (W / 2 - 0.08, 2.03, z)], 0.022, rad)
    lathe('valve', [(0, 0), (0.022, 0), (0.026, 0.02), (0.02, 0.05), (0, 0.055)], (W / 2 - 0.08, 1.08, 0.2), red, 20); tube('valve pipe', [(W / 2 - 0.08, 1.08, 0), (W / 2 - 0.08, 1.08, 0.1), (W / 2 - 0.08, 1.08, 0.21)], 0.009, copper)
    grid('radiator towel', 40, 40, lambda u, v: (W / 2 - 0.08 + 0.066 * math.tanh((v - 0.35) * 14) * -1 + 0.004 * math.sin(u * 20), 1.36 + 0.36 * u, 0.768 - 0.45 * abs(v - 0.35)), towel, 0.005)
    pan((1.42, 1.2, 0.0), 0.17, 0.24, blue, ears=0.3); pan((1.42, 1.2, 0.15), 0.155, 0.12, alu, handle=3.6, dents=4)

    # --- Airer on its pulley, sheets drying over it ------------------------------------------------
    ax0, ax1, ay, az = -2.05, -0.42, 2.75, 2.5
    rails = [(-0.27, 0.0), (-0.09, 0.03), (0.09, 0.03), (0.27, 0.0)]
    for dy, dz in rails:
        o = lathe('airer rail', [(0, 0), (0.013, 0), (0.013, ax1 - ax0), (0, ax1 - ax0)], (ax0, ay + dy, az + dz), wood, 16); o.rotation_euler = (0, pi / 2, 0)
    for x in (ax0 + 0.14, ax1 - 0.14):
        tube('airer iron', [(x, ay - 0.27, az - 0.016), (x, ay - 0.09, az + 0.014), (x, ay, az + 0.03), (x, ay + 0.09, az + 0.014), (x, ay + 0.27, az - 0.016)], 0.008, iron)
        tube('airer iron', [(x, ay - 0.18, az + 0.0), (x, ay - 0.1, az + 0.12), (x, ay, az + 0.17), (x, ay + 0.1, az + 0.12), (x, ay + 0.18, az)], 0.006, iron)
        tube('airer rope', [(x, ay, az + 0.17), (x, ay, 2.8), (x, ay, H)], 0.004, material('rope', (0.55, 0.42, 0.24), 0.9))
        lathe('pulley', [(0, -0.012), (0.026, -0.012), (0.02, 0), (0.026, 0.012), (0, 0.012)], (x, ay, 2.84), iron, 24).rotation_euler = (0, pi / 2, 0)
    dough((-1.68, ay - 0.27, az), 0.3, 1, pastry, 0.95, 1.05)
    dough((-1.1, ay - 0.27, az), 0.29, 2, pastry, 1.0, 1.1)
    dough((-1.45, ay + 0.09, az + 0.03), 0.31, 3, pastry, 1.0, 1.1)
    dough((-0.78, ay + 0.09, az + 0.03), 0.27, 4, pastry, 0.95, 1.1)
    st = striped('towel blue', 0.42, 0.5, (0.78, 0.74, 0.64), ((0.06, 0.1, (0.03, 0.08, 0.3)), (0.14, 0.24, (0.03, 0.08, 0.3)), (0.76, 0.86, (0.03, 0.08, 0.3)), (0.9, 0.94, (0.03, 0.08, 0.3))))
    cloth('tea towel', 0.26, 0.33, st, (-0.58, ay - 0.285, az + 0.014), seed=5, waves=2)

    # --- Left wall: sink, heater, washing-up --------------------------------------------------------
    lx = -W / 2
    sy, sw = 1.62, 0.72
    glazed = worn('sink glaze', (0.86, 0.84, 0.77), 0.1, scale=6, spread=0.1, bump=0.06, Coat_Weight=1.0, Coat_Roughness=0.04)
    trough('sink', 0.45, sw, 0.245, (lx + 0.235, sy, 0.66), glazed)
    lead = worn('waste pipe', (0.2, 0.2, 0.2), 0.45, 0.7, scale=25, bump=0.3)
    wx, wy = lx + 0.24, sy - 0.16
    tube('waste', [(wx, wy, 0.67), (wx, wy, 0.56), (wx, wy, 0.46), (wx - 0.045, wy, 0.4), (wx - 0.09, wy, 0.46), (wx - 0.13, wy, 0.52), (lx + 0.02, wy, 0.525)], 0.024, lead)
    for z in (0.6, 0.49): lathe('waste nut', [(0.024, -0.016), (0.034, -0.014), (0.034, 0.014), (0.024, 0.016)], (wx, wy, z), lead, 8)
    for y in (sy - 0.3, sy + 0.3):  # cast iron, screwed to the wall
        box('sink bracket', (0.42, 0.03, 0.022), (lx + 0.22, y, 0.637), iron, 0.004); box('sink bracket', (0.02, 0.04, 0.3), (lx + 0.022, y, 0.35), iron, 0.004)
        tube('sink bracket', [(lx + 0.03, y, 0.38), (lx + 0.12, y, 0.42), (lx + 0.27, y, 0.54), (lx + 0.4, y, 0.635)], 0.011, iron)

    def rust(name, w, h, at, rot, k, seed):
        def a(X, Y, np):
            run = np.broadcast_to(cloud(np, 16, X.shape[1], 7, seed, 3)[8], X.shape); n = cloud(np, *X.shape, 14, seed + 1)
            return np.clip(np.exp(-((X - w / 2) / (0.22 * w)) ** 2) * (0.25 + Y / h) * step(np, 0.3, 0.7, run * 0.7 + n * 0.4), 0, 1) * step(np, 0, 0.25, Y / h) * k
        return panel(name, w, h, at, picture(name, w, h, 260, lambda X, Y, np: (np.ones(X.shape + (3,)) * (0.24, 0.085, 0.02), 0.6, None), clear=a), rot)
    rust('rust', 0.09, 0.17, (lx + 0.0155, sy - 0.1, 0.985), LEFTWALL, 0.9, 81); rust('rust', 0.07, 0.15, (lx + 0.0155, sy + 0.12, 0.985), LEFTWALL, 0.8, 84)
    rust('rust', 0.07, 0.19, (lx + 0.13, sy - sw / 2 - 0.0165 + 0.013, 0.79), UP, 0.55, 87)
    box('drainer', (0.46, 0.55, 0.03), (lx + 0.24, sy + sw / 2 + 0.28, 0.875), old, 0.005, (0.02, 0, 0))
    box('sink post', (0.05, 0.05, 0.87), (lx + 0.43, sy + sw / 2 + 0.5, 0), old, 0.004)
    def ticking(X, Y, np):
        u = (X / 0.085) % 1; n = cloud(np, *X.shape, 30, 14); c = np.ones(X.shape + (3,)) * (0.6, 0.53, 0.37)
        c[(u > 0.1) & (u < 0.52)] = (0.17, 0.27, 0.2); c[(u > 0.72) & (u < 0.8)] = (0.36, 0.13, 0.07)
        return c * (0.72 + 0.4 * n)[..., None] * (0.62 + 0.38 * step(np, 0.0, 0.16, Y))[..., None], 0.95, None
    o = grid('sink skirt', 240, 24, lambda u, v: (u * (sw + 0.5) + 0.01 * math.sin(u * 40) * (1 - v), -0.02 * math.sin(u * 75 + 2 * math.sin(u * 9)) * (1.25 - v * 0.75), 0.58 * v), picture('ticking', sw + 0.5, 0.58, 1600, ticking, upright=True), 0.002)
    o.location, o.rotation_euler = (lx + 0.425, sy - sw / 2 + 0.01, 0.07), (0, 0, pi / 2)
    for i, y in enumerate((sy - 0.1, sy + 0.12)):
        tube('tap', [(lx + 0.02, y, 1.08), (lx + 0.1, y, 1.09), (lx + 0.15, y, 1.07), (lx + 0.155, y, 1.02)], 0.011, brass)
        box('tap head', (0.012, 0.055, 0.012), (lx + 0.06, y, 1.13), brass, 0.004, (0, 0, i * 0.7)); tube('tap stem', [(lx + 0.06, y, 1.09), (lx + 0.06, y, 1.13)], 0.008, brass)
    pan((lx + 0.23, sy - 0.13, 0.722), 0.15, 0.16, alu, handle=0.2, dents=4, tilt=(0.12, -0.2))
    pan((lx + 0.23, sy + 0.17, 0.735), 0.13, 0.12, red, handle=0.6, tilt=(-0.35, -0.3), grip=black)
    for i in range(6):  # plates in the drainer
        q = lathe('plate', [(0, 0), (0.07, 0.002), (0.11, 0.014), (0.112, 0.017), (0.07, 0.006), (0, 0.004)], (lx + 0.22, sy + sw / 2 + 0.12 + i * 0.035, 1.015), china if i % 3 else green, 40); q.rotation_euler = (pi / 2 - 0.12, 0, 0)
    pan((lx + 0.24, sy + sw / 2 + 0.44, 1.05), 0.13, 0.14, blue, ears=1.2, tilt=(pi, 0.05))
    place('multi_cleaner_bottle', (lx + 0.09, sy - 0.27, 0.9), 1.4, 0.85)
    hy = sy + 0.05
    o = box('water heater', (0.24, 0.34, 0.62), (lx + 0.14, hy, 1.62), white, 0.05); o.modifiers['bevel'].segments = 8
    box('heater plate', (0.006, 0.2, 0.09), (lx + 0.262, hy, 1.72), black, 0.002)
    k = lathe('heater tap', [(0, 0), (0.025, 0), (0.022, 0.02), (0, 0.022)], (lx + 0.265, hy, 1.765), red, 24); k.rotation_euler = (0, pi / 2, 0)
    for y, r in ((hy - 0.08, 0.011), (hy + 0.08, 0.011)):
        tube('pipe', [(lx + 0.05, y, 1.62), (lx + 0.05, y, 1.4), (lx + 0.045, y, 1.12)], r, copper)
    tube('flue', [(lx + 0.15, hy, 2.22), (lx + 0.15, hy, 2.6), (lx + 0.15, hy, H)], 0.05, alu)
    tube('gas pipe', [(lx + 0.03, 2.5, 0.1), (lx + 0.03, 2.5, 1.3), (lx + 0.03, 2.5, 2.75), (lx + 0.03, 3.4, 2.78), (lx + 0.03, 4.3, 2.78)], 0.009, copper)
    # A plate rack, mugs hooked under it
    ya_, yb_, rz_ = 2.66, 3.42, 1.72
    for y in (ya_, yb_):
        rk = mesh('rack end', [(lx + x, y + e, rz_ + z) for e in (-0.011, 0.011) for x, z in ((0.002, 0), (0.13, 0), (0.15, 0.05), (0.13, 0.12), (0.075, 0.2), (0.07, 0.36), (0.045, 0.42), (0.002, 0.43))], [tuple(range(7, -1, -1)), tuple(range(8, 16))] + [(i, (i + 1) % 8, 8 + (i + 1) % 8, 8 + i) for i in range(8)], old)
    for x, z in ((0.03, 0.02), (0.12, 0.02), (0.135, 0.09), (0.062, 0.33)):
        q = lathe('rack rail', [(0, 0), (0.009, 0), (0.009, yb_ - ya_), (0, yb_ - ya_)], (lx + x, ya_, rz_ + z), old, 12); q.rotation_euler = (-pi / 2, 0, 0)
    for i, (y, r, m, rim) in enumerate(((2.79, 0.105, white, blue), (2.96, 0.125, white, red), (3.13, 0.115, green, black), (3.3, 0.105, white, blue))):
        for prof, mt in (([(0, 0), (r * 0.62, 0.002), (r * 0.72, 0.012), (r * 0.98, 0.02)], m), ([(r * 0.97, 0.0195), (r, 0.022), (r * 0.99, 0.026), (r * 0.96, 0.022)], rim)):
            q = lathe('plate', prof, (lx + 0.075 + i % 2 * 0.012, y, rz_ + 0.032 + r), mt, 48); q.rotation_euler = (0, pi / 2 - 0.2, 0)
            if mt is m: q.modifiers.new('t', 'SOLIDIFY').thickness = 0.002
    for i, (y, m) in enumerate(((2.76, blue), (2.95, white), (3.24, red))):
        tube('mug hook', [(lx + 0.12, y, rz_ + 0.02), (lx + 0.122, y, rz_ - 0.02), (lx + 0.13, y, rz_ - 0.035), (lx + 0.14, y, rz_ - 0.022)], 0.0025, brass)
        root = Matrix.Translation((lx + 0.125, y, rz_ - 0.095)) @ Euler((0.0, 1.2, (0.4, -0.3, 0.2)[i])).to_matrix().to_4x4()
        for q in (lathe('mug', [(0, 0), (0.034, 0), (0.037, 0.006), (0.037, 0.07), (0.039, 0.073), (0.035, 0.072), (0.034, 0.008), (0, 0.006)], (0, 0, -0.035), m, 32), tube('mug ear', [(-0.036, 0, 0.025), (-0.062, 0, 0.018), (-0.062, 0, -0.012), (-0.036, 0, -0.02)], 0.005, m)):
            q.matrix_world = root @ Matrix.Translation(q.location)
    place('wooden_stool_01', (-2.34, 3.0, 0), 0.4, 0.92)
    pan((-2.34, 3.0, 0.41), 0.17, 0.11, alu, ears=0.9, dents=5); pan((-2.33, 3.02, 0.45), 0.14, 0.1, green, handle=-0.6)

    # Onions and flour, front left
    place('wooden_crate_01', (-2.12, 0.86, 0), 0.25, 0.72, pick=0)
    for i in range(16):
        place('yellow_onion', (-2.12 + Q.uniform(-0.2, 0.2), 0.86 + Q.uniform(-0.08, 0.08) + 0.0, 0.13 + Q.uniform(0, 0.05)), Q.uniform(0, 6), Q.uniform(0.9, 1.15), tilt=(Q.uniform(-1, 1), Q.uniform(-1, 1)))
    flour_sack((-1.6, 0.95, 0.003), 0.3, 0.2, 0.43, 0.16, 0.13, worn('sack paper', (0.62, 0.52, 0.36), 0.9, scale=30, spread=0.1, bump=0.5), rubbed('sack ink', (0.03, 0.08, 0.22)), rubbed('sack red', (0.4, 0.05, 0.03), 0.45), material('thread', (0.45, 0.06, 0.04), 0.8))

    # Rag rug along the worktop
    def rag(X, Y, np):
        i = np.floor((X + 0.003 * np.sin(Y * 60)) / 0.022).astype(int); k = np.random.default_rng(5).integers(0, 6, 120)[i]
        pal = np.array(((0.36, 0.04, 0.03), (0.6, 0.5, 0.34), (0.03, 0.12, 0.2), (0.5, 0.26, 0.05), (0.05, 0.05, 0.05), (0.6, 0.5, 0.34)))
        n, h = cloud(np, *X.shape, 60, 8), np.abs(np.sin(X / 0.022 * pi)) * (0.6 + 0.4 * np.sin(Y * 520 + i * 2))
        fl = step(np, 0.55, 0.8, 0.35 * n + 0.75 * np.exp(-((X - 0.7) / 0.5) ** 2) * (0.3 + Y))
        c = pal[k] * (0.55 + 0.5 * n + 0.35 * h)[..., None]
        return c * (1 - 0.7 * fl[..., None]) + 0.56 * fl[..., None] * np.array((1, 0.96, 0.86)), 0.95, h
    m = picture('rag rug', 1.5, 0.55, 1500, rag, bump=1.5)
    o = grid('rag rug', 90, 34, lambda u, v: ((u - 0.5) * 1.5 + 0.012 * math.sin(v * 7), (v - 0.5) * 0.55 + 0.014 * math.sin(u * 9), 0.014 + 0.004 * math.sin(u * 21 + v * 4) * math.sin(v * 6)), m, 0.006)
    o.location, o.rotation_euler = (-0.78, 3.36, 0), (0, 0, -0.025)

    # --- Formica table and two chairs ----------------------------------------------------------------
    t0 = (1.46, 1.16); TW, TD, TH = 1.06, 0.68, 0.75
    def ice(X, Y, np):
        rng = np.random.default_rng(6); c = np.ones(X.shape + (3,)) * (0.46, 0.05, 0.03)
        for _ in range(150):  # the crackle pattern every formica table had
            x, y, a, L, w = rng.random() * TW, rng.random() * TD, rng.random() * pi, rng.uniform(0.08, 0.3), rng.uniform(0.0008, 0.005)
            u, v = (X - x) * math.cos(a) + (Y - y) * math.sin(a), -(X - x) * math.sin(a) + (Y - y) * math.cos(a)
            k = np.exp(-(v / (w * (1 - np.clip(np.abs(u) / L, 0, 1)) + 1e-5)) ** 2) * (np.abs(u) < L)
            c = c * (1 - 0.42 * k[..., None]) + np.array((0.72, 0.36, 0.25)) * 0.42 * k[..., None]
        s = cloud(np, *X.shape, 12, 7); ring = np.exp(-((np.hypot(X - 0.32, Y - 0.2) - 0.035) / 0.0015) ** 2) + np.exp(-((np.hypot(X - 0.45, Y - 0.14) - 0.035) / 0.0015) ** 2)
        c *= (1 - 0.4 * ring)[..., None]
        fl = step(np, 0.62, 0.9, s + 0.5 * np.exp(-((X - 0.25) / 0.2) ** 2 - ((Y - 0.45) / 0.2) ** 2)) * 0.6
        return c * (1 - fl[..., None]) + 0.75 * fl[..., None], 0.14 + 0.2 * s + 0.5 * fl, None
    box('table top', (TW, TD, 0.03), (*t0, TH - 0.032), worn('red board', (0.3, 0.03, 0.02), 0.3), 0.012)
    panel('formica', TW - 0.012, TD - 0.012, (*t0, TH - 0.0008), picture('formica', TW, TD, 1500, ice, coat=0.5))
    for s in (-1, 1):
        for z in (0.0, 0.011, 0.022):
            box('trim band', (TW + 0.004, 0.004, 0.008), (t0[0], t0[1] + s * TD / 2, TH - 0.031 + z), steel, 0.002); box('trim band', (0.004, TD + 0.004, 0.008), (t0[0] + s * TW / 2, t0[1], TH - 0.031 + z), steel, 0.002)
        box('apron', (TW - 0.16, 0.015, 0.07), (t0[0], t0[1] + s * (TD / 2 - 0.07), TH - 0.1), steel, 0.004)
        for r in (-1, 1):
            tube('table leg', [(t0[0] + s * (TW / 2 - 0.09), t0[1] + r * (TD / 2 - 0.08), TH - 0.035), (t0[0] + s * (TW / 2 - 0.07), t0[1] + r * (TD / 2 - 0.065), 0.4), (t0[0] + s * (TW / 2 - 0.03), t0[1] + r * (TD / 2 - 0.035), 0.012)], 0.015, steel)
            lathe('ferrule', [(0, 0), (0.021, 0), (0.019, 0.03), (0.015, 0.032)], (t0[0] + s * (TW / 2 - 0.03), t0[1] + r * (TD / 2 - 0.035), 0), black, 20)
    vinyl = worn('vinyl', (0.33, 0.028, 0.02), 0.34, scale=30, bump=0.35, Coat_Weight=0.2)

    def chair(at, turn, patch):
        parts = []
        o = box('seat', (0.39, 0.38, 0.06), (0, -0.01, 0.375), vinyl, 0.028); o.modifiers['bevel'].segments = 6; parts.append(o)
        o = box('seat back', (0.37, 0.035, 0.2), (0, 0.2, 0.66), vinyl, 0.017, (-0.16, 0, 0)); o.modifiers['bevel'].segments = 5; parts.append(o)
        for s in (-1, 1):
            parts.append(tube('chair frame', [(s * 0.17, -0.2, 0.01), (s * 0.165, -0.17, 0.2), (s * 0.165, -0.13, 0.355), (s * 0.165, 0.0, 0.365), (s * 0.165, 0.13, 0.37), (s * 0.17, 0.18, 0.5), (s * 0.165, 0.225, 0.72), (s * 0.13, 0.25, 0.89), (0, 0.255, 0.905)], 0.0115, steel))
            parts.append(tube('chair leg', [(s * 0.165, 0.1, 0.36), (s * 0.17, 0.16, 0.2), (s * 0.175, 0.23, 0.01)], 0.0115, steel))
            parts.append(box('piping', (0.392, 0.004, 0.008), (0, -0.01 + s * 0.19, 0.4), paper, 0.002))
        if patch:
            parts.append(box('tape', (0.16, 0.05, 0.001), (0.06, -0.12, 0.4355), black, 0, (0, 0, 0.35))); parts.append(box('tape', (0.12, 0.045, 0.001), (0.07, -0.1, 0.436), black, 0, (0, 0, -0.5)))
        root = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Z')
        for o in parts:
            o.matrix_world = root @ Matrix.LocRotScale(o.location, o.rotation_euler, None)
    chair((0.62, 1.32, 0), -0.3, True)
    chair((1.74, 1.86, 0), 0.22, False)
    pan((1.74, 1.83, 0.436), 0.165, 0.06, alu, dents=5, ears=0.4); pan((1.73, 1.84, 0.462), 0.15, 0.12, blue, handle=2.4)
    cloth('apron on chair', 0.3, 0.42, striped('towel green', 0.3, 0.42, (0.55, 0.45, 0.28), ((0.1, 0.12, (0.06, 0.16, 0.1)), (0.3, 0.32, (0.06, 0.16, 0.1)), (0.5, 0.52, (0.06, 0.16, 0.1)), (0.7, 0.72, (0.06, 0.16, 0.1)), (0.9, 0.92, (0.06, 0.16, 0.1)))), (1.69, 2.135, 0.925), (0, 0, 0.22), seed=8)

    # On it: a tray half built, tea going cold, the paper
    tz = TH + 0.0015
    kx, ky = 1.66, 1.2
    pan((kx, ky, tz), 0.225, 0.045, alu, dents=6, name='round tray')
    for i in range(5):
        r = 0.205; ph = i * 1.7
        grid('layer', 60, 8, lambda u, v: (kx + r * v * math.cos(u * 2 * pi) * (1 + 0.05 * math.sin(u * 2 * pi * 3 + ph)), ky + r * v * math.sin(u * 2 * pi) * (1 + 0.05 * math.sin(u * 2 * pi * 2 + ph)), tz + 0.012 + i * 0.0085 + 0.005 * math.sin(u * 2 * pi * 5 + ph) * v ** 2 + 0.004 * math.sin(v * 9 + u * 12)), pastry, 0.003)
    pan((1.3, 1.36, tz), 0.06, 0.05, copper, handle=2.6, grip=wood)
    box('brush', (0.16, 0.022, 0.012), (1.33, 1.22, tz), wood, 0.004, (0, 0, 0.7)); box('bristles', (0.05, 0.026, 0.01), (1.41, 1.287, tz), paper, 0.002, (0, 0, 0.7))
    tea = material('tea', (0.32, 0.035, 0.005), 0.05, Coat_Weight=1.0)
    lathe('saucer', [(0, 0.002), (0.03, 0.002), (0.052, 0.01), (0.053, 0.013), (0.03, 0.006), (0, 0.005)], (1.1, 1.12, tz), china, 40)
    lathe('tea glass', [(0, 0), (0.02, 0), (0.024, 0.012), (0.018, 0.035), (0.024, 0.06), (0.0245, 0.066), (0, 0.066)], (1.1, 1.12, tz + 0.006), tea, 32)
    lathe('tea rim', [(0.0245, 0.066), (0.026, 0.078)], (1.1, 1.12, tz + 0.006), china, 32)
    for i in range(2): box('sugar', (0.013, 0.013, 0.013), (1.135, 1.105 + i * 0.016, tz + 0.01), china, 0.001, (0, 0, i))
    def news(X, Y, np):
        x, y = X / 0.3, Y / 0.38; c = np.ones(X.shape + (3,)) * (0.62, 0.58, 0.48)
        n = cloud(np, *X.shape, 220, 4, 1); col = (x * 4) % 1
        c[(y < 0.8) & ((y * 60) % 1 < 0.55) & (col > 0.06) & (col < 0.94) & (n > 0.33)] = (0.2, 0.19, 0.18)
        c[(y > 0.87) & (y < 0.95) & (x > 0.1) & (x < 0.9) & (np.sin(x * 60) > -0.5)] = (0.05, 0.05, 0.05)
        q = (x > 0.52) & (x < 0.95) & (y > 0.3) & (y < 0.62)
        gx, gy = np.floor((x - 0.52) / 0.043 * 1.0), np.floor((y - 0.3) / 0.032)
        k = np.random.default_rng(2).random((12, 12)) > 0.7; c[q] = (0.7, 0.67, 0.58); c[q & k[np.clip(gy, 0, 11).astype(int), np.clip(gx, 0, 11).astype(int)]] = (0.03, 0.03, 0.03)
        return c, 0.9, None
    m = picture('newspaper', 0.3, 0.38, 900, news)
    o = grid('newspaper', 16, 20, lambda u, v: ((u - 0.5) * 0.3, (v - 0.5) * 0.38, 0.004 + 0.006 * math.sin(u * 5) * v), m, 0.003); o.location, o.rotation_euler = (1.19, 0.99, tz), (0, 0, 0.35)
    place('round_spectacles', (1.24, 0.99, tz + 0.012), 2.6, 0.9)
    lathe('pencil', [(0, 0), (0.0035, 0.01), (0.0035, 0.16), (0, 0.16)], (1.13, 0.9, tz + 0.014), red, 8).rotation_euler = (0, pi / 2, 0.9)
    for (x, y, t) in ((1.86, 0.96, 0), (1.93, 1.03, 2)):
        place('lemon', (x, y, tz), t, 0.95, tilt=(pi / 2, 0))
    place('food_pomegranate_01', (1.8, 0.93, tz), 0.6, 0.85)

    # --- Right wall: larder shelves, coat and cap --------------------------------------------------------
    px_, pyy = 2.36, 3.05
    place('painted_wooden_shelves', (px_, pyy, 0), -pi / 2, 1.0)
    shelf_z = 1.13
    place('wicker_basket_02', (px_ + 0.02, pyy + 0.1, shelf_z), -1.3, 1.0, pick=0)
    place('potted_plant_04', (px_ - 0.02, pyy - 0.14, shelf_z), 0.4, 1.0)
    wool = scanned('poly_wool_herringbone', 0.3, tint=(0.07, 0.11, 0.26), sat=0.4, val=1.6)
    hook_y, hook_z = 2.32, 1.92
    box('coat board', (0.022, 0.75, 0.09), (W / 2 - 0.02, hook_y, hook_z - 0.02), old, 0.006)
    for y in (hook_y - 0.27, hook_y, hook_y + 0.27):
        tube('coat hook', [(W / 2 - 0.03, y, hook_z), (W / 2 - 0.08, y, hook_z - 0.02), (W / 2 - 0.1, y, hook_z + 0.03)], 0.006, brass)
    cxx = W / 2 - 0.12
    def coat(u, v):  # u round the body, v down it
        a = u * 2 * pi; d = v * 0.86
        wide = (0.055 + 0.15 * min(1, (v / 0.1)) ** 0.7) if v < 0.1 else 0.205 + 0.035 * (v - 0.1)
        deep = 0.045 + 0.035 * min(1, v / 0.15) + 0.012 * math.sin(a * 6 + v * 3) * v + 0.008 * math.sin(a * 11 + 1) * v
        return (cxx + deep * math.cos(a), hook_y + (wide + 0.012 * math.sin(a * 5 + 2 * v) * v) * math.sin(a), hook_z - 0.01 - d - (0.05 * math.sin(a) ** 2 * (1 - v) if v < 0.25 else 0.0))
    grid('coat', 90, 60, coat, wool, 0.004)
    for s in (-1, 1):
        def sleeve(u, v):
            a = u * 2 * pi; r = 0.062 - 0.014 * v + 0.004 * math.sin(v * 26 + a * 2)
            return (cxx - 0.02 - 0.03 * math.sin(v * 2.4) + r * 0.8 * math.cos(a), hook_y + s * (0.185 + 0.075 * math.sin(v * 1.8)) + r * math.sin(a), hook_z - 0.085 - 0.6 * v)
        grid('sleeve', 30, 40, sleeve, wool, 0.003)
        box('cuff braid', (0.09, 0.105, 0.008), (cxx - 0.045, hook_y + s * 0.257, hook_z - 0.61), red, 0.003)
        for k in range(4):
            q = lathe('button', [(0, 0), (0.011, 0), (0.008, 0.005), (0, 0.006)], (cxx - 0.093 - 0.004 * k, hook_y + s * 0.045, hook_z - 0.2 - k * 0.13), brass, 16); q.rotation_euler = (0, -pi / 2, 0)
    capy, capz = hook_y - 0.27, hook_z + 0.0
    q = lathe('cap', [(0.088, 0), (0.092, 0.035), (0.125, 0.07), (0.12, 0.085), (0.05, 0.098), (0, 0.1)], (W / 2 - 0.09, capy, capz - 0.05), wool, 48); q.rotation_euler = (0, -1.0, 0); q.modifiers.new('t', 'SOLIDIFY').thickness = 0.003
    tube('cap band', [(W / 2 - 0.09 - 0.02 + 0.1 * math.cos(a) * 0.55, capy + 0.1 * math.sin(a), capz - 0.02 + 0.1 * math.cos(a) * 0.84) for a in [i * pi / 8 for i in range(17)]], 0.004, red)
    q = grid('cap peak', 24, 6, lambda u, v: ((0.088 + 0.055 * v * math.sin(u * pi)) * -math.cos((u - 0.5) * 2.2), (0.088 + 0.055 * v * math.sin(u * pi)) * math.sin((u - 0.5) * 2.2), 0.004 - 0.03 * v), black, 0.003); q.location, q.rotation_euler = (W / 2 - 0.09, capy, capz - 0.05), (0, -1.0, 0)
    place('wooden_broom', (2.5, 3.98, 0.0), -pi / 2 + 0.2, 1.0, tilt=(0.0, 0.06))
    def cal(X, Y, np):
        x, y = X / 0.24, Y / 0.36; c = np.ones(X.shape + (3,)) * (0.76, 0.72, 0.62)
        sky = y > 0.45; hill = 0.62 + 0.06 * np.sin(x * 7) + 0.03 * np.sin(x * 17)
        c[sky] = (0.2, 0.42, 0.55); c[sky & (y < hill)] = (0.05, 0.2, 0.28); c[sky & (y < 0.53)] = (0.02, 0.24, 0.32)
        c[sky & (np.abs(x - 0.6) < 0.012 + (0.72 - y) * 0.1) & (y < 0.72)] = (0.75, 0.7, 0.6)
        g = (x > 0.08) & (x < 0.92) & (y > 0.06) & (y < 0.38); u, v = ((x - 0.08) / 0.12) % 1, ((y - 0.06) / 0.064) % 1
        c[g & (np.hypot(u - 0.4, (v - 0.5) * 0.8) < 0.22)] = (0.12, 0.1, 0.1)
        i, j = np.floor((x - 0.08) / 0.12), np.floor((y - 0.06) / 0.064)
        c[g & (i == 4) & (j == 1) & (np.abs(np.hypot(u - 0.4, (v - 0.5) * 0.8) - 0.4) < 0.07)] = (0.6, 0.03, 0.02)
        return c, 0.6, None
    panel('calendar', 0.24, 0.36, (W / 2 - 0.004, 1.62, 1.86), picture('calendar', 0.24, 0.36, 500, cal, coat=0.3), RIGHTWALL)
    for i, (z, items) in enumerate(((0.88, 3), (0.6, 4), (0.32, 3))):
        for k in range(items):
            y = pyy - 0.15 + k * 0.3 / (items - 1)
            q = (i * 4 + k) % 5
            if q < 3: place('long_life_food', (px_, y, z), Q.uniform(-2, -1), 0.8, pick=(0, 3, 0)[q])
            else: lathe('jar', [(0, 0), (0.035, 0), (0.035, 0.1), (0.028, 0.115), (0.028, 0.13), (0, 0.13)], (px_, y, z), jars[(i + k) % 6], 28)

    # Big pans that fit nowhere else, on the floor by the shelves
    pan((2.12, 2.52, 0.0), 0.2, 0.2, alu, ears=0.5, dents=7); pan((2.13, 2.51, 0.07), 0.17, 0.17, white, ears=1.4)

    # --- Curtains: checked, sill length, the right one knotted out of the flour -----------------------------
    check = gingham('check', 0.033)
    drape('curtain', -2.6, 0.44, 0.16, 2.76, 0.66, check, 5, None, 4, 1.45, 0.62)
    drape('curtain', 2.6, 0.52, 0.16, 2.76, 0.98, check, 6, 1.42, 9, 1.35, 0.62)
    q = lathe('curtain knot', [(0.001, -0.06), (0.05, -0.045), (0.066, 0), (0.05, 0.045), (0.001, 0.06)], (2.5, 0.14, 1.42), gingham('check knot', 0.03, 'Object'), 24)
    tube('curtain wire', [(-2.58, 0.13, 2.78), (0, 0.13, 2.765), (2.58, 0.13, 2.78)], 0.004, steel)

    # --- Steam on the upper panes, running in places --------------------------------------------------------
    import numpy as np
    sw_, sh_ = W, 0.6; nx, ny = 2000, 231
    X, Y = np.meshgrid(np.linspace(0, sw_, nx), np.linspace(0, sh_, ny)); soft = cloud(np, ny, nx, 9, 41); fine = cloud(np, ny, nx, 240, 42, 2)
    clear_ = step(np, 0.75, 1.15, X) * step(np, 1.0, 1.4, sw_ - X)  # never over the curtains
    fog = step(np, 0.3, 0.95, Y / 0.6 + 0.9 * (soft - 0.5) + 0.35 * np.exp(-((X - 1.3) / 0.8) ** 2)) * (0.75 + 0.5 * fine) * step(np, 0.0, 0.5, Y) * clear_
    rng = np.random.default_rng(9)
    for _ in range(8):
        x, y1 = rng.uniform(0.9, sw_ - 1.1), rng.uniform(0.33, 0.5); wd = rng.uniform(0.0025, 0.009)
        fog *= 1 - rng.uniform(0.25, 0.7) * np.exp(-((X - x - 0.006 * np.sin(Y * 25 + x * 9)) / wd) ** 2) * step(np, y1, y1 + 0.03, Y) * step(np, 0, 0.05, y1 + 0.25 - Y)
    img = bpy.data.images.new('steam', nx, ny, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
    a = np.clip(fog * 0.7, 0, 0.4); img.pixels.foreach_set(np.dstack([a, a, a, np.ones_like(a)]).astype('f4').ravel()); img.pack()
    m = bpy.data.materials.new('pane steam'); m.use_nodes = True; n, l = m.node_tree.nodes, m.node_tree.links
    co, tx_, clear, mist, veil, mix, half = (n.new(k) for k in ('ShaderNodeTexCoord', 'ShaderNodeTexImage', 'ShaderNodeBsdfTransparent', 'ShaderNodeBsdfTranslucent', 'ShaderNodeBsdfDiffuse', 'ShaderNodeMixShader', 'ShaderNodeMixShader'))
    tx_.image = img; l.new(co.outputs['Generated'], tx_.inputs['Vector']); mist.inputs[0].default_value = veil.inputs[0].default_value = (0.8, 0.85, 0.88, 1)
    l.new(mist.outputs[0], half.inputs[1]); l.new(veil.outputs[0], half.inputs[2]); half.inputs[0].default_value = 0.0
    l.new(tx_.outputs[0], mix.inputs[0]); l.new(clear.outputs[0], mix.inputs[1]); l.new(half.outputs[0], mix.inputs[2]); l.new(mix.outputs[0], n['Material Output'].inputs['Surface'])
    o = panel('pane', sw_, sh_, (0, 0.03, H - 0.001 - sh_ / 2), m, UP); o.visible_shadow = o.visible_diffuse = o.visible_glossy = False

    # --- Lights -----------------------------------------------------------------------------------------------
    bx, by, bzz = 0.12, 2.2, 1.95
    lathe('ceiling rose', [(0.05, 0), (0.045, -0.02), (0.015, -0.03), (0, -0.03)], (bx + 0.03, by, H), black, 32)
    tube('flex', [(bx + 0.03, by, H - 0.03), (bx + 0.012, by, 2.6), (bx, by, bzz + 0.12)], 0.0035, material('flex', (0.3, 0.17, 0.06), 0.8))
    lathe('bulb holder', [(0, 0.135), (0.012, 0.13), (0.02, 0.11), (0.022, 0.075), (0.026, 0.07), (0.026, 0.045), (0.02, 0.042)], (bx, by, bzz), black, 32)
    yellow = (1.0, 0.66, 0.29)
    o = lathe('bulb', [(0, -0.05), (0.018, -0.046), (0.032, -0.03), (0.036, -0.01), (0.031, 0.013), (0.02, 0.035), (0.016, 0.052)], (bx, by, bzz), glow('bulb glass', yellow, 45), 32)
    o.lightgroup = group('bulb'); o.visible_shadow = o.visible_diffuse = False
    lamp('bulb', (bx, by, bzz - 0.01), 84, yellow, 0.03)
    gas = (0.03, 0.15, 1.0)
    lamp('gas', (px, py - 0.08, 0.932), 2.6, gas, 0.04)
    lamp('gas', (px - 0.03, py - 0.42, 0.95), 10.5, gas, 0.05)
    outside()
    camera(**CAMERA)
