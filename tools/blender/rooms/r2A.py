"""2A: a living room that lost to a kitchen. The sofa has been shoved against the wall to make room for the table."""
import math, random
import numpy as np
from lib import *
from kit import *

CAMERA = dict(at=(0.25, -4.7, 1.62), look=(-0.02, 2.2, 1.2), lens=33)
Q = random.Random(21)
PI = math.pi


# --- small tools for this room ---------------------------------------------------
def surf(name, nx, ny, fn, mat, at=(0, 0, 0), rot=(0, 0, 0), thick=0.0, smooth=True):
    """A sheet from fn(u, v) -> x, y, z, with u and v kept as picture coordinates."""
    v = [fn(i / nx, j / ny) for j in range(ny + 1) for i in range(nx + 1)]
    f = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(ny) for i in range(nx)]
    o = mesh(name, v, f, mat, smooth)
    uv = o.data.uv_layers.new(name='uv')
    for l in o.data.loops:
        i = l.vertex_index
        uv.data[l.index].uv = ((i % (nx + 1)) / nx, (i // (nx + 1)) / ny)
    o.location, o.rotation_euler = at, rot
    if thick:
        o.modifiers.new('t', 'SOLIDIFY').thickness = thick
    return o


def again(o, at, rot=(0, 0, 0), scale=1.0, mat=None):
    """Another copy of something already made, sharing its mesh."""
    c = link(bpy.data.objects.new(o.name.split('.')[0], o.data))
    c.location, c.rotation_euler, c.scale = at, rot, (scale,) * 3 if isinstance(scale, (int, float)) else scale
    for m in o.modifiers:
        k = c.modifiers.new(m.name, m.type)
        if m.type == 'SOLIDIFY': k.thickness = m.thickness
        if m.type == 'BEVEL': k.width, k.segments, k.harden_normals = m.width, m.segments, m.harden_normals
    if mat:
        c.material_slots[0].link, c.material_slots[0].material = 'OBJECT', mat
    return c


def art(name, px, py, draw, rough=0.8, alpha=False, through=0.0, bump=0.0, **more):
    """A picture drawn with numpy, laid on by u and v. draw(x, y) returns r, g, b and maybe alpha."""
    x, y = np.meshgrid((np.arange(px) + 0.5) / px, (np.arange(py) + 0.5) / py)
    ch = [np.broadcast_to(np.asarray(c, 'f4'), x.shape) for c in draw(x, y)]
    if len(ch) == 3: ch.append(np.ones_like(x))
    img = bpy.data.images.new(name, px, py, float_buffer=True, alpha=True)
    img.colorspace_settings.name, img.alpha_mode = 'Linear Rec.709', 'CHANNEL_PACKED'
    img.pixels.foreach_set(np.dstack(ch).astype('f4').ravel()); img.pack()
    m = material(name, rough=rough, **more)
    n, l = m.node_tree.nodes, m.node_tree.links
    p, t, uv = n['Principled BSDF'], n.new('ShaderNodeTexImage'), n.new('ShaderNodeUVMap')
    t.image, t.extension = img, 'EXTEND'
    l.new(uv.outputs[0], t.inputs[0]); l.new(t.outputs[0], p.inputs['Base Color'])
    if bump:
        b = n.new('ShaderNodeBump'); b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = 0.6, bump
        l.new(t.outputs[0], b.inputs['Height']); l.new(b.outputs[0], p.inputs['Normal'])
    if alpha: l.new(t.outputs[1], p.inputs['Alpha'])
    if through:  # light comes through from behind
        tr, a, b, cl, out = n.new('ShaderNodeBsdfTranslucent'), n.new('ShaderNodeMixShader'), n.new('ShaderNodeMixShader'), n.new('ShaderNodeBsdfTransparent'), n['Material Output']
        l.new(t.outputs[0], tr.inputs[0]); a.inputs[0].default_value = through
        l.new(p.outputs[0], a.inputs[1]); l.new(tr.outputs[0], a.inputs[2])
        if alpha:
            l.new(t.outputs[1], b.inputs[0]); l.new(cl.outputs[0], b.inputs[1]); l.new(a.outputs[0], b.inputs[2]); l.new(b.outputs[0], out.inputs[0])
        else: l.new(a.outputs[0], out.inputs[0])
    return m


def cloud(x, y, seed, cells=4, octaves=4):
    """Soft noise from 0 to 1"""
    out, amp, tot = np.zeros_like(x), 1.0, 0.0
    for o in range(octaves):
        g = np.random.default_rng(seed + o).random((64, 64)); n = cells * 2 ** o
        X, Y = (x * n) % 64, (y * n) % 64
        i, j = np.floor(X).astype(int), np.floor(Y).astype(int); a, b = X - i, Y - j
        a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b); i2, j2 = (i + 1) % 64, (j + 1) % 64
        out += amp * ((g[j % 64, i % 64] * (1 - a) + g[j % 64, i2] * a) * (1 - b) + (g[j2, i % 64] * (1 - a) + g[j2, i2] * a) * b); tot += amp; amp *= 0.5
    return out / tot


def ease(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def words(body, size, at, mat, rot=(PI / 2, 0, 0), align='LEFT', font='/System/Library/Fonts/MarkerFelt.ttc'):
    c = bpy.data.curves.new('words', 'FONT'); c.body, c.size, c.align_x, c.extrude = body, size, align, 0.0004
    try: c.font = bpy.data.fonts.load(font, check_existing=True)
    except RuntimeError: pass
    c.materials.append(mat)
    o = link(bpy.data.objects.new('words', c)); o.location, o.rotation_euler = at, rot
    return o


def rest(x, y, z):
    """The height of whatever is below this point"""
    bpy.context.view_layer.update()
    hit, at, *_ = bpy.context.scene.ray_cast(bpy.context.evaluated_depsgraph_get(), Vector((x, y, z)), Vector((0, 0, -1)))
    return at.z if hit else 0.0


def build(cast=True):
    cream = (0.88, 0.8, 0.6)
    trim = shell(wall=(0.95, 0.09, 0.23), trim=cream, ceiling=(0.6, 0.5, 0.36), floor='beige_wall_001', floor_tint=(1, 1, 1), wainscot=False, floor_size=2.1)
    door(trim, tint=(0.02, 0.34, 0.33))
    # Lino in two colours, cut in squares
    m = bpy.data.objects['floor'].data.materials[0]; n, l = m.node_tree.nodes, m.node_tree.links
    p = n['Principled BSDF']; src = p.inputs['Base Color'].links[0].from_socket
    co, ck, mx = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeTexChecker'), n.new('ShaderNodeMix')
    mx.data_type, mx.blend_type = 'RGBA', 'MULTIPLY'; mx.inputs['Factor'].default_value = 1
    ck.inputs['Scale'].default_value = 1 / 0.325
    ck.inputs['Color1'].default_value, ck.inputs['Color2'].default_value = (1.05, 0.86, 0.55, 1), (0.36, 0.055, 0.035, 1)
    l.new(co.outputs['Object'], ck.inputs['Vector']); l.new(src, mx.inputs['A'])
    def vec(op, a, b=None):
        q = n.new('ShaderNodeVectorMath'); q.operation = op; l.new(a, q.inputs[0])
        if b is not None: q.inputs[1].default_value = b
        return q.outputs[0]
    cell = vec('MULTIPLY', co.outputs['Object'], (1 / 0.325, 1 / 0.325, 0)); each, tone = n.new('ShaderNodeTexWhiteNoise'), n.new('ShaderNodeMapRange')
    tone.inputs['To Min'].default_value, tone.inputs['To Max'].default_value = 0.74, 1.12; l.new(vec('FLOOR', cell), each.inputs['Vector']); l.new(each.outputs['Value'], tone.inputs['Value'])
    sep, far, gap, joint = n.new('ShaderNodeSeparateXYZ'), n.new('ShaderNodeMath'), n.new('ShaderNodeMapRange'), n.new('ShaderNodeMath')
    l.new(vec('ABSOLUTE', vec('SUBTRACT', vec('FRACTION', cell), (0.5, 0.5, 0))), sep.inputs[0]); far.operation = 'MAXIMUM'; l.new(sep.outputs[0], far.inputs[0]); l.new(sep.outputs[1], far.inputs[1])
    gap.inputs['From Min'].default_value, gap.inputs['From Max'].default_value, gap.inputs['To Min'].default_value, gap.inputs['To Max'].default_value = 0.484, 0.492, 1, 0.16; l.new(far.outputs[0], gap.inputs['Value'])
    joint.operation = 'MULTIPLY'; l.new(tone.outputs[0], joint.inputs[0]); l.new(gap.outputs[0], joint.inputs[1])
    laid = n.new('ShaderNodeVectorMath'); laid.operation = 'SCALE'; l.new(ck.outputs[0], laid.inputs[0]); l.new(joint.outputs[0], laid.inputs['Scale']); l.new(laid.outputs[0], mx.inputs['B'])
    dirt, ramp = n.new('ShaderNodeTexNoise'), n.new('ShaderNodeMapRange'); dirt.inputs['Scale'].default_value, dirt.inputs['Detail'].default_value = 3.2, 7
    ramp.inputs['From Min'].default_value, ramp.inputs['From Max'].default_value, ramp.inputs['To Min'].default_value, ramp.inputs['To Max'].default_value = 0.35, 0.7, 0.16, 0.5
    l.new(co.outputs['Object'], dirt.inputs['Vector']); l.new(dirt.outputs[0], ramp.inputs['Value']); l.new(ramp.outputs[0], p.inputs['Roughness'])
    grime, wear = n.new('ShaderNodeMix'), n.new('ShaderNodeMapRange'); grime.data_type, grime.blend_type = 'RGBA', 'MULTIPLY'; grime.inputs['B'].default_value = (0.5, 0.42, 0.33, 1)
    wear.inputs['From Min'].default_value, wear.inputs['From Max'].default_value, wear.inputs['To Max'].default_value = 0.5, 0.75, 0.8
    l.new(dirt.outputs[0], wear.inputs['Value']); l.new(wear.outputs[0], grime.inputs['Factor']); l.new(mx.outputs['Result'], grime.inputs['A']); l.new(grime.outputs['Result'], p.inputs['Base Color'])
    # Where the shine has been walked off it, and flour carried about
    def worn(x, y):
        X, Y = x * 5.2 - 2.6, y * 4.4; k = cloud(x * 2, y * 2, 51, 6, 5)
        a = 0.5 * np.exp(-((Y - 3.2) / 0.24) ** 2) * ease(-1.9, -1.2, X) * ease(2.0, 1.2, X) + 0.42 * np.exp(-((Y - 1.42) / 0.3) ** 2) * ease(-1.9, -1.3, X) * ease(1.1, 0.4, X) + 0.4 * np.exp(-((X - 0.82) / 0.22) ** 2) * ease(0.3, 0.9, Y)
        a = a * ease(0.28, 0.72, k); c = [np.full_like(x, v) for v in (0.17, 0.13, 0.09)]
        def dust(w, much):
            nonlocal a
            m = np.clip(w * much, 0, 1); a = a * (1 - m) + m
            for i, v in enumerate((0.62, 0.55, 0.4)): c[i] = c[i] * (1 - m) + v * m
        speck = ease(0.45, 0.7, cloud(x * 4, y * 4, 77, 14, 3))
        for px, py, pr in ((-0.35, 1.5, 0.26), (-1.45, 1.55, 0.2), (0.5, 1.75, 0.2), (0.75, 2.5, 0.2)): dust(ease(pr, 0.03, np.hypot(X - px, (Y - py) * 1.6)) * speck, 0.5)
        scuff = ease(0.3, 0.6, cloud(x * 5, y * 5, 90, 14, 3))
        for i in range(9):  # out to the hall and back
            t = i / 8; fx_, fy_ = 0.66 + 0.1 * math.sin(i * 1.3) + (0.075 if i % 2 else -0.075), 1.55 + 2.5 * t
            sole = np.hypot((X - fx_) / 0.046, (Y - fy_ - 0.03) / 0.078) < 1; heel = np.hypot((X - fx_) / 0.034, (Y - fy_ + 0.09) / 0.04) < 1
            dust((sole | heel) * scuff, 0.55 * (1 - 0.6 * t))
        return [*c, np.clip(a, 0, 0.85)]
    surf('wear', 1, 1, lambda u, v: (u * 5.2 - 2.6, v * 4.4, 0.0005), art('wear', 1040, 880, worn, 0.85, alpha=True))
    # Gloss paint to waist height, with a line where the brush stopped
    blue = scanned('beige_wall_001', 1.6, tint=(0.02, 0.09, 0.4), sat=0.2, val=1.4, bump=0.8, rough_add=-0.4)
    line = material('line', (0.9, 0.55, 0.08), 0.4)
    for z, h, t, q in ((0.18, 0.86, 0.006, blue), (1.04, 0.022, 0.008, line)):
        box('dado', (0.19 + 2.6 - 0.02, t, h), (-1.2, D - t / 2, z), q, 0); box('dado', (1.36, t, h), (1.92, D - t / 2, z), q, 0)
        for s in (-1, 1): box('dado', (t, D, h), (s * (W / 2 - t / 2), D / 2, z), q, 0)

    steel = material('steel', (0.62, 0.63, 0.62), 0.24, 1.0)
    alu = material('aluminium', (0.72, 0.72, 0.7), 0.36, 1.0)
    dark = material('dark', (0.02, 0.02, 0.022), 0.45)
    white = material('white plastic', (0.74, 0.72, 0.64), 0.4)
    old = material('old plastic', (0.5, 0.33, 0.13), 0.42)
    lead = material('lead', (0.03, 0.03, 0.035), 0.5); pale_lead = material('pale lead', (0.6, 0.57, 0.48), 0.5)
    card = material('card', (0.5, 0.48, 0.42), 0.7)
    twine = material('twine', (0.42, 0.3, 0.14), 0.9)
    ink = material('marker', (0.012, 0.012, 0.03), 0.6); red = material('red marker', (0.55, 0.012, 0.015), 0.6)
    ply, wood = scanned('plywood', 1.2, tint=(0.9, 0.74, 0.55)), scanned('kitchen_wood', 1.0, tint=(0.75, 0.52, 0.34))
    foil = material('foil', (0.56, 0.57, 0.58), 0.2, 1.0)
    n, l = foil.node_tree.nodes, foil.node_tree.links
    no, b = n.new('ShaderNodeTexNoise'), n.new('ShaderNodeBump')
    no.inputs['Scale'].default_value, no.inputs['Detail'].default_value = 55, 3; b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = 0.8, 0.004
    l.new(no.outputs[0], b.inputs['Height']); l.new(b.outputs[0], n['Principled BSDF'].inputs['Normal'])

    # --- husks and what goes in them ---------------------------------------------
    def husk_art(seed, tone):
        def draw(x, y):
            s = 0.6 * cloud(x * 0.06, y * 6, seed, 4, 3) + 0.4 * cloud(x * 0.3, y * 14, seed + 9, 4, 2)
            k = 0.35 + 1.1 * s; spot = 1 - 0.35 * ease(0.62, 0.8, cloud(x, y, seed + 4, 5, 3))
            return [c * k * spot for c in tone]
        return art('husk', 256, 256, draw, 0.5, through=0.25, bump=0.0015)
    husks = [husk_art(5, (0.56, 0.37, 0.13)), husk_art(15, (0.42, 0.27, 0.09)), husk_art(25, (0.62, 0.46, 0.2))]

    def leaf(k):
        r = random.Random(k); curl, twist, cup = r.uniform(0.01, 0.05), r.uniform(-0.03, 0.03), r.uniform(0.012, 0.03)
        def fn(u, v):
            w = 0.062 * (0.62 + 0.5 * math.sin(PI * u ** 0.75)) * (1 - 0.86 * u ** 5); s = v * 2 - 1
            return ((u - 0.5) * 0.2, s * w + twist * u * u, cup * s * s + curl * (2 * u - 1) ** 2 + 0.003 * math.sin(v * 21 + k) + 0.006 * math.sin(u * 7 + k) * s)
        return surf('husk', 14, 12, fn, husks[k % 3], (0, 0, -5))
    leaves = [leaf(k) for k in range(5)]

    def pile(x, y, z, r, h, count, flat=0.25):
        for i in range(count):
            a, d, t = Q.random() * 6.28, r * math.sqrt(Q.random()), i / count
            d *= 1 - 0.45 * t
            again(Q.choice(leaves), (x + d * math.cos(a), y + d * math.sin(a), z + 0.004 + h * t), (Q.uniform(-flat, flat), Q.uniform(-flat, flat), Q.random() * 6.28), Q.uniform(0.85, 1.15))

    def wrapped(k):
        r = random.Random(k + 40)
        def fn(u, v):
            a = v * 2 * PI
            q = min(1, (u / 0.13)) ** 0.5 if u < 0.13 else 1 if u < 0.62 else 1 - 0.72 * math.sin(min(1, (u - 0.62) / 0.14) * PI / 2) if u < 0.76 else 0.28 + 1.0 * ((u - 0.76) / 0.24) ** 0.8
            f = 1 + 0.07 * math.sin(a * 5 + k) + 0.03 * math.sin(a * 13 + u * 9) + (0.3 * math.sin(a * 6 + k) if u > 0.8 else 0)
            fl = 0.45 if u > 0.8 else 0.78
            return ((u - 0.45) * 0.15, 0.027 * q * f * math.cos(a), 0.027 * q * f * fl * math.sin(a) + 0.004 * math.sin(u * 5 + k))
        o = surf('wrapped', 26, 26, fn, husks[k % 3], (0, 0, -5)); return o
    parcels = [wrapped(k) for k in range(4)]
    band = lathe('band', [(0.0085, -0.003), (0.0105, 0), (0.0085, 0.003)], (0, 0, -5), twine, 14)

    def parcel(x, y, z, turn, tilt=0.0):
        again(Q.choice(parcels), (x, y, z + 0.022), (Q.uniform(-0.5, 0.5), tilt, turn), Q.uniform(0.94, 1.06))
        d = 0.15 * 0.31
        again(band, (x + d * math.cos(turn), y + d * math.sin(turn), z + 0.023), (0, PI / 2, turn))

    def bundle(x, y, z, turn, rows=(4, 3, 2)):
        c, s = math.cos(turn), math.sin(turn)
        for k, count in enumerate(rows):
            for i in range(count):
                e = (i - (count - 1) / 2) * 0.052 + Q.uniform(-0.003, 0.003); a = Q.uniform(-0.01, 0.01)
                parcel(x - s * e + c * a, y + c * e + s * a, z + k * 0.037, turn + (PI if (i + k) % 5 == 4 else 0))
        w, h = rows[0] * 0.027 + 0.002, len(rows) * 0.039 + 0.008
        for q in (-0.035, 0.012):
            pts = [(-w, 0.012), (-w * 0.92, 0.04), (-0.03, h), (0.03, h), (w * 0.92, 0.04), (w, 0.012)]
            tube('string', [(x + c * q - s * e, y + s * q + c * e, z + g) for e, g in pts], 0.0016, twine)
        for e in (-1, 1): tube('string', [(x, y, z + h), (x + 0.02 * e, y - 0.02, z + h + 0.008), (x + 0.045 * e, y - 0.035, z + h - 0.02)], 0.0014, twine)

    # --- the long table ------------------------------------------------------------
    x0, x1, y0, y1, top = -1.95, 0.58, 1.86, 2.54, 0.895
    def cloth_art(x, y):
        X, Y = x * 3.2, y * 1.32
        c = np.ones(x.shape + (3,)) * (0.95, 0.62, 0.06); r = np.random.default_rng(8)
        for gx in range(14):
            for gy in range(6):
                cx, cy = gx * 0.245 + (gy % 2) * 0.12 + r.uniform(-0.015, 0.015), gy * 0.235 + 0.08; big = (gx + gy) % 2 == 0
                dx, dy = X - cx, Y - cy; near = (np.abs(dx) < 0.13) & (np.abs(dy) < 0.13)
                d, a = np.hypot(dx, dy), np.arctan2(dy, dx) + r.random() * 6
                for s in (0.6, 2.7):  # leaves
                    u, w = dx * math.cos(s + gx) + dy * math.sin(s + gx), -dx * math.sin(s + gx) + dy * math.cos(s + gx)
                    c[near & (u > 0.03) & (u < 0.12) & (np.abs(w) < 0.024 * np.sin(PI * np.clip((u - 0.02) / 0.1, 0, 1)))] = (0.03, 0.24, 0.07)
                R = (0.078 if big else 0.045) * (0.8 + 0.2 * np.cos(5 * a))
                f = near & (d < R); t = np.clip(d / R, 0, 1)[..., None]
                col = np.array((0.75, 0.03, 0.03) if big else (0.9, 0.87, 0.78))
                c[f] = (col * (0.55 + 0.45 * t))[f]; c[near & (d < 0.014)] = (0.95, 0.75, 0.12)
        return [c[..., i] for i in range(3)]
    oilcloth = art('oilcloth', 1500, 620, cloth_art, 0.2, Coat_Weight=0.4)
    def lay(u, v):
        ex, ey = 0.17, 0.3
        x, y = x0 - ex + u * (x1 - x0 + 2 * ex), y0 - ey + v * (y1 - y0 + ey + 0.09)
        cx, cy = min(max(x, x0), x1), min(max(y, y0), y1); ox, oy = x - cx, y - cy; d = math.hypot(ox, oy)
        if d < 1e-5: return (x, y, top + 0.0015 * math.sin(x * 23) * math.sin(y * 17))
        g = 0.012 + 0.045 * d / 0.3 * (0.5 + 0.5 * math.sin(x * 9 + 1.4 * math.sin(x * 4) + y * 10)) + 0.05 * (d if ox and oy else 0)
        return (cx + ox / d * g, cy + oy / d * g, top - max(0, d - 0.004))
    surf('oilcloth', 190, 80, lay, oilcloth, thick=0.0015)
    box('table top', (x1 - x0 - 0.01, y1 - y0 - 0.01, 0.028), ((x0 + x1) / 2, (y0 + y1) / 2, top - 0.031), ply, 0.003)
    for x in (-1.72, 0.34):  # trestles
        for dx in (-0.13, 0.13):
            for y in (y0 + 0.08, y1 - 0.08):
                o = tube('leg', [(x + dx * 1.3, y, 0), (x + dx * 0.1, y, top - 0.04)], 0.017, wood)
        box('stretcher', (0.03, y1 - y0 - 0.12, 0.05), (x - 0.1, (y0 + y1) / 2, 0.24), wood); box('stretcher', (0.03, y1 - y0 - 0.12, 0.05), (x + 0.1, (y0 + y1) / 2, 0.24), wood)
    z = top + 0.003

    masa = art('masa', 256, 256, lambda x, y: [c * (0.86 + 0.25 * cloud(x, y, 3, 8, 4)) for c in (0.62, 0.4, 0.13)], 0.72, bump=0.004, Subsurface_Weight=0.15)
    def basin(x, y, z, r, h, m, sides=72):
        return lathe('basin', [(0, 0), (r * 0.72, 0), (r * 0.8, 0.012), (r * 0.97, h - 0.012), (r * 1.07, h), (r * 1.08, h - 0.006), (r * 1.065, h - 0.004), (r * 0.955, h - 0.016), (r * 0.78, 0.02), (0, 0.014)], (x, y, z), m, sides)
    enamel = material('blue enamel', (0.015, 0.06, 0.3), 0.14, Coat_Weight=0.8)
    basin(-0.72, 2.16, z, 0.27, 0.165, steel)
    def dough(u, v):
        r, a = v ** 0.8 * 0.262, u * 2 * PI; x, y = r * math.cos(a), r * math.sin(a)
        g = 0.115 + 0.1 * (1 - (r / 0.262) ** 2.4) + 0.012 * math.sin(x * 40 + 2 * math.sin(y * 21)) * math.cos(y * 33)
        for sx, sy, sr, sd in ((0.1, 0.09, 0.075, 0.07), (-0.02, 0.15, 0.05, 0.05), (0.15, -0.03, 0.045, 0.03)):  # scooped by hand
            g -= sd * math.exp(-(((x - sx) ** 2 + (y - sy) ** 2) / sr ** 2) ** 1.6)
        return (x, y, g)
    surf('masa', 80, 34, dough, masa, (-0.72, 2.16, z))
    place('wooden_spoon', (-0.53, 2.24, z + 0.225), -1.1, 1.25, tilt=(0.3, 0.0))

    pile(-1.76, 2.12, z, 0.13, 0.13, 46, 0.22); pile(-1.52, 2.0, z, 0.08, 0.05, 14, 0.16)
    for i, (x, y) in enumerate(((-1.42, 2.32), (-1.2, 2.3), (-1.3, 2.05), (-1.12, 2.02))):  # laid open, some with their spoonful
        again(leaves[i], (x, y, z + 0.004), (0, 0, 1.3 + i * 0.5), 1.15)
        if i != 2: surf('masa', 20, 10, lambda u, v: (0.045 * v * math.cos(u * 6.283), 0.026 * v * math.sin(u * 6.283), 0.013 * (1 - v ** 3) + 0.002 * math.sin(u * 31)), masa, (x, y, z + 0.01), (0, 0, 1.3 + i * 0.5))
    for row, y in enumerate((1.96, 2.1, 2.24)):  # tied and lined up, more or less
        for i in range(7 - row * 2):
            parcel(-0.36 + i * 0.066 + Q.uniform(-0.006, 0.006), y + Q.uniform(-0.008, 0.008), z, PI / 2 + Q.uniform(-0.16, 0.16))
    bundle(0.26, 1.98, z, 1.35); bundle(0.44, 2.2, z, 1.75); bundle(0.2, 2.26, z, 1.62, (4, 3)); bundle(-0.02, 2.4, z, 0.1, (3,))
    lathe('twine ball', [(0.045 * math.sin(PI * i / 16) * (1 + 0.03 * (i % 2)), 0.043 - 0.043 * math.cos(PI * i / 16)) for i in range(17)], (-0.97, 1.93, z), twine, 28)
    tube('string', [(-0.94, 1.92, z + 0.02), (-0.8, 1.88, z + 0.002), (-0.6, 1.9, z + 0.002), (-0.45, 1.87, z + 0.002), (-0.4, 1.93, z + 0.003)], 0.0014, twine)
    salsa = material('salsa', (0.36, 0.03, 0.012), 0.22)
    place('brass_pan_01', (0.02, 2.02, z), 2.2, 0.85)

    # Under it: sacks, crates, oil
    def sack(x, y, z, turn, seed, tilt=0.0, flat=False):
        def draw(u, v):
            c = np.ones(u.shape + (3,)) * (0.78, 0.68, 0.48) * (0.85 + 0.2 * cloud(u, v, seed, 4, 4))[..., None]
            c[(v > 0.12) & (v < 0.17) | (v > 0.83) & (v < 0.88)] *= (0.85, 0.08, 0.06)
            d = np.hypot((u - 0.5) * 1.5, v - 0.52); k = (d < 0.17) & (np.abs(np.mod((u - 0.5) * 15 + (v - 0.52) * 9, 1) - 0.5) > 0.12) & (np.abs(np.mod((u - 0.5) * 15 - (v - 0.52) * 9, 1) - 0.5) > 0.12)
            c[k] = (0.85, 0.5, 0.05); c[(np.abs(d - 0.2) < 0.012)] = (0.05, 0.22, 0.1)
            return [c[..., i] for i in range(3)]
        m = art('sack', 300, 400, draw, 0.8)
        def fn(u, v):
            a, s = u * 2 * PI - PI / 2, 2 * v - 1; e = (1 - abs(s) ** 5) ** 0.5; cs, sn = math.cos(a), math.sin(a)
            sq = lambda t: math.copysign(abs(t) ** 0.6, t); lump = 1 + 0.05 * math.sin(a * 3 + s * 5 + seed) + 0.03 * math.sin(a * 7 - s * 9)
            return (0.19 * sq(-cs) * (0.8 + 0.2 * e) * lump, 0.085 * sq(-sn) * (0.1 + 0.9 * e) * lump, 0.27 * s * (1 - 0.05 * abs(cs)))
        return surf('sack', 60, 34, fn, m, (x, y, z + (0.09 if flat else 0.27)), ((-PI / 2 + tilt) if flat else tilt, 0, turn))
    sack(-1.32, 2.2, 0, 0.1, 3, 0, True); sack(-1.3, 2.18, 0.165, -0.12, 11, 0.0, True); sack(-0.86, 2.24, 0, 0.12, 7, -0.16)
    place('plastic_crate_02', (-0.32, 2.14, 0), 0.1, 0.95); place('plastic_crate_02', (0.02, 1.4, 0), -0.22, 0.95)
    for i in range(75):
        a = Q.random() * 6.28; r = Q.random() ** 0.5
        place('food_lime_01', (0.02 + 0.19 * r * math.cos(a), 1.4 + 0.14 * r * math.sin(a), 0.13 + 0.026 * (i % 5)), a, 0.95, tilt=(Q.random() * 3, Q.random() * 3))
    place('plastic_bottle_gallon', (-0.02, 2.4, 0), 0.4, 1.0); place('plastic_bottle_gallon', (0.24, 2.12, 0), 1.4, 1.0)

    # --- back wall: counter, steamers, stove ----------------------------------------
    def tiles(x, y):
        nx, ny = 19, 4; i, j = np.floor(x * nx).astype(int), np.floor(y * ny).astype(int); u, v = x * nx - i - 0.5, y * ny - j - 0.5
        kk = np.random.default_rng(6).integers(0, 5, (ny, nx)); kk[:, 10:14] = 4; k = kk[np.clip(j, 0, ny - 1), np.clip(i, 0, nx - 1)]
        tone = np.random.default_rng(7).uniform(0.86, 1.05, (ny, nx))[np.clip(j, 0, ny - 1), np.clip(i, 0, nx - 1)]
        c = np.ones(x.shape + (3,)) * (0.8, 0.76, 0.64); d, a = np.hypot(u, v), np.arctan2(v, u); q = np.hypot(np.abs(u) - 0.5, np.abs(v) - 0.5)
        cob, yel, ora, gre = (0.012, 0.055, 0.38), (0.9, 0.5, 0.04), (0.75, 0.14, 0.02), (0.02, 0.24, 0.13)
        def put(w, col): c[w] = col
        A = (k == 0) | (k == 3); put(A & (q < 0.3), cob); put(A & (q < 0.22), yel); put(A & (q < 0.12), cob); put(A & (d < 0.2 * (1 + 0.45 * np.cos(4 * a))), cob); put(A & (d < 0.06), ora)
        B = k == 1; put(B & (d < 0.42 * np.abs(np.cos(4 * a)) ** 0.4), cob); put(B & (d < 0.2), (0.8, 0.76, 0.64)); put(B & (d < 0.13), yel); put(B & (q < 0.13), gre)
        C = k == 2; e = np.abs(u) + np.abs(v); put(C & (e < 0.46), yel); put(C & (e < 0.37), (0.8, 0.76, 0.64)); put(C & (e < 0.27), gre); put(C & (d < 0.08), ora); put(C & (e > 0.8), cob)
        c *= tone[..., None]; c[np.maximum(np.abs(u), np.abs(v)) > 0.478] = (0.42, 0.38, 0.3)
        return [c[..., i] for i in range(3)]
    tile = art('tiles', 1900, 400, tiles, 0.13, bump=0.0015, Coat_Weight=0.5)
    tw, th = 2.72, 0.572
    surf('tiles', 1, 1, lambda u, v: (-2.6 + u * tw, D - 0.013, 0.9 + v * th), tile)
    box('tile edge', (tw, 0.02, 0.018), (-2.6 + tw / 2, D - 0.01, 0.9 + th), material('blue edge', (0.012, 0.055, 0.38), 0.15), 0.006)
    front = scanned('beige_wall_001', 1.0, tint=(0.05, 0.36, 0.34), sat=0.3, val=1.2, bump=0.4, rough_add=-0.3)
    box('counter', (1.96, 0.55, 0.86), (-1.61, 4.12, 0), front, 0.004); box('worktop', (1.98, 0.62, 0.04), (-1.61, 4.09, 0.86), wood, 0.006)
    for i in range(4):
        box('cupboard door', (0.45, 0.02, 0.68), (-2.35 + i * 0.49, 3.838, 0.12), front, 0.006); box('handle', (0.09, 0.02, 0.014), (-2.2 + i * 0.49, 3.82, 0.72), steel, 0.004)
    # Stove: two rings lit, two pots too big for it
    sx, sy = -0.28, 4.08
    hob = scanned('beige_wall_001', 0.7, tint=(0.4, 0.34, 0.22), sat=0.6, val=1.1, bump=0.4, rough_add=-0.15); iron = material('iron', (0.02, 0.02, 0.022), 0.6)
    box('stove', (0.62, 0.6, 0.885), (sx, sy, 0), hob, 0.012); box('stove back', (0.62, 0.03, 0.1), (sx, 4.36, 0.88), hob, 0.008)
    box('oven door', (0.58, 0.03, 0.56), (sx, 3.775, 0.17), hob, 0.012); box('oven frame', (0.49, 0.016, 0.37), (sx, 3.758, 0.215), scanned('beige_wall_001', 0.7, tint=(0.62, 0.52, 0.34), val=1.1, bump=0.3, rough_add=-0.2), 0.006)
    box('oven glass', (0.43, 0.03, 0.31), (sx, 3.757, 0.245), material('oven glass', (0.012, 0.009, 0.007), 0.12, Coat_Weight=1.0), 0.004); box('plinth', (0.6, 0.02, 0.09), (sx, 3.79, 0.0), dark, 0.002)
    for q in (0.36, 0.45): tube('oven shelf', [(sx - 0.2, 3.7415, q), (sx + 0.2, 3.7415, q)], 0.0022, steel)
    tube('oven rail', [(sx - 0.25, 3.77, 0.68), (sx - 0.24, 3.73, 0.68), (sx + 0.24, 3.73, 0.68), (sx + 0.25, 3.77, 0.68)], 0.008, steel)
    def towel_art(x, y):
        c = np.ones(x.shape + (3,)) * (0.74, 0.68, 0.54); q = np.mod(x * 5, 1); c[(q > 0.3) & (q < 0.52)] = (0.7, 0.05, 0.04); c[(q > 0.6) & (q < 0.66)] = (0.04, 0.12, 0.36); c[(y < 0.12) & (y > 0.07)] = (0.7, 0.05, 0.04)
        k = 0.7 + 0.45 * cloud(x, y, 61, 5, 4); return [c[..., i] * k for i in range(3)]
    surf('tea towel', 40, 30, lambda u, v: (sx - 0.02 + (u - 0.5) * (0.27 - 0.03 * v) + 0.006 * math.sin(v * 9), 3.72 - 0.004 - 0.012 * (1 - v) * (1 + math.sin(u * 19 + v * 2)) , 0.235 + 0.02 * math.sin(u * 5) + v * (0.455 - 0.02 * math.sin(u * 5))), art('tea towel', 260, 380, towel_art, 0.95, bump=0.001), thick=0.004)
    surf('tea towel', 20, 4, lambda u, v: (sx - 0.02 + (u - 0.5) * 0.24, 3.714 + 0.03 * v, 0.69 - 0.004 * math.cos(v * 6.283)), material('towel top', (0.6, 0.5, 0.4), 0.95), thick=0.003)
    for i in range(5):
        lathe('knob', [(0, 0), (0.02, 0), (0.018, 0.022), (0, 0.024)], (sx - 0.22 + i * 0.11, 3.78, 0.81), dark, 20).rotation_euler = (PI / 2, 0, 0)
    flame, tip = glow('gas flame', (0.03, 0.16, 1.0), 38), glow('gas tip', (0.12, 0.42, 1.0), 14)
    for bx, by, on in ((-0.15, -0.13, 1), (0.15, -0.13, 1), (-0.14, 0.15, 0), (0.15, 0.15, 0)):
        c = (sx + bx, sy + by)
        lathe('burner', [(0, 0.014), (0.03, 0.016), (0.042, 0.01), (0.045, 0)], (*c, 0.886), iron, 32)
        for k in range(4):
            a = k * PI / 2 + PI / 4
            tube('grate', [(c[0] + 0.035 * math.cos(a), c[1] + 0.035 * math.sin(a), 0.95), (c[0] + 0.11 * math.cos(a), c[1] + 0.11 * math.sin(a), 0.95), (c[0] + 0.125 * math.cos(a), c[1] + 0.125 * math.sin(a), 0.89)], 0.0045, iron)
        if on:
            for k in range(26):
                a, h = k / 26 * 6.283, Q.uniform(0.85, 1.2)
                f = lathe('flame', [(0.0035, 0), (0.0052, 0.012 * h), (0.0036, 0.03 * h), (0, 0.045 * h)], (c[0] + 0.05 * math.cos(a), c[1] + 0.05 * math.sin(a), 0.899), flame if k % 3 else tip, 8)
                f.rotation_euler = (0, 0.85, a); f.lightgroup = group('gas')
            lamp('gas', (c[0], c[1] - 0.115, 0.925), 22, (0.05, 0.22, 1.0), 0.03)
    def stockpot(x, y, z, r, h, m, lid=True, tilt=0.0):
        lathe('pot', [(0, 0), (r - 0.01, 0), (r, 0.01), (r, h * 0.3), (r * 1.006, h * 0.31), (r, h * 0.32), (r, h - 0.004), (r + 0.008, h), (r - 0.004, h - 0.003), (r - 0.005, 0.02), (0, 0.02)], (x, y, z), m, 72)
        for s in (-1, 1):
            tube('pot handle', [(x + s * r, y - 0.04, z + h * 0.78), (x + s * (r + 0.035), y - 0.03, z + h * 0.79), (x + s * (r + 0.035), y + 0.03, z + h * 0.79), (x + s * r, y + 0.04, z + h * 0.78)], 0.006, m)
        if lid:
            o = lathe('pot lid', [(r + 0.012, 0), (r + 0.01, 0.01), (r * 0.7, 0.03), (0, 0.038)], (x, y, z + h + 0.002), m, 64); o.rotation_euler = (0, tilt, 0)
            k = lathe('pot knob', [(0.01, 0.034), (0.01, 0.05), (0.022, 0.056), (0.02, 0.07), (0, 0.072)], (x, y, z + h + 0.002), dark, 24); k.rotation_euler = (0, tilt, 0)
    speckle = material('speckled enamel', (0.02, 0.09, 0.36), 0.16, Coat_Weight=0.8)
    stockpot(sx - 0.15, sy - 0.12, 0.956, 0.143, 0.27, alu); stockpot(sx + 0.152, sy - 0.12, 0.956, 0.14, 0.31, speckle, True, 0.09)

    # Three steamers. The spare is an older make.
    cloudy = [material('steamer tier', c, 0.32, Alpha=0.62) for c in ((0.7, 0.76, 0.72), (0.6, 0.2, 0.045))]
    cloudy[1].node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value = 0.86; burnt = material('burnt orange', (0.4, 0.085, 0.02), 0.35)
    amber = glow('pilot', (1.0, 0.28, 0.04), 9)
    def steamer(x, y, z, k, turn, lid=True):
        body, tier, r = (white, white, burnt)[k], cloudy[k == 2], 0.142
        lathe('steamer base', [(0, 0), (r * 1.02, 0), (r * 1.1, 0.02), (r * 1.08, 0.09), (r * 0.98, 0.115), (0, 0.115)], (x, y, z), body, 64)
        d = Vector((math.sin(turn), -math.cos(turn), 0))
        o = lathe('dial', [(0, 0), (0.026, 0), (0.023, 0.018), (0, 0.02)], Vector((x, y, z + 0.055)) + d * (r * 1.085), dark if k < 2 else steel, 28); o.rotation_euler = (PI / 2, 0, turn)
        if k < 2:
            g = lathe('pilot', [(0, 0), (0.0065, 0), (0.005, 0.005), (0, 0.006)], Vector((x + 0.055, y, z + 0.06)) + d * (r * 1.02), amber, 12); g.rotation_euler = (PI / 2, 0, turn); g.lightgroup = group('tube')
        for i in range(3 if k < 2 else 2):
            q, rr = z + 0.115 + i * 0.105, r * (1 - 0.012 * i)
            lathe('steamer tier', [(rr * 0.93, 0), (rr * 0.95, 0.012), (rr, 0.094), (rr * 1.05, 0.099), (rr * 1.05, 0.107), (rr * 0.985, 0.105), (rr * 0.93, 0.014)], (x, y, q), tier, 64)
            lathe('steamer floor', [(0, 0), (rr * 0.93, 0)], (x, y, q + 0.01), body, 32)
            for j in range(9):  # packed in on end
                a = j * 0.7 + i; again(parcels[j % 4], (x + rr * 0.68 * math.cos(a), y + rr * 0.68 * math.sin(a), q + 0.058), (0, -PI / 2 + 0.1, a), 0.62)
        e = z + 0.115 + (3 if k < 2 else 2) * 0.105
        if lid:
            lathe('steamer lid', [(r * 1.04, 0), (r * 1.02, 0.014), (r * 0.8, 0.045), (r * 0.3, 0.058), (0, 0.06)], (x, y, e), tier, 64)
            lathe('lid knob', [(0.02, 0.055), (0.018, 0.072), (0.028, 0.08), (0.022, 0.09), (0, 0.092)], (x, y, e), body, 24)
        return e
    steamer(-2.17, 4.08, 0.9, 0, 0.1); steamer(-1.8, 4.1, 0.9, 1, -0.05); e = steamer(-1.43, 4.05, 0.9, 2, 0.3, False)
    for q, prof in ((cloudy[1], [(0.148, 0), (0.145, 0.014), (0.114, 0.045), (0.043, 0.058), (0, 0.06)]), (burnt, [(0.02, 0.055), (0.018, 0.072), (0.028, 0.08), (0.022, 0.09), (0, 0.092)])):
        lathe('steamer lid', prof, (-1.115, 4.31, 1.046), q, 64).rotation_euler = (1.33, 0, 0.12)
    # Its flex, slung over the rim out of the way
    ivory = material('ivory', (0.85, 0.78, 0.6), 0.4)
    tube('flex', [(-1.3, 4.1, 0.94), (-1.21, 4.06, 0.908), (-1.15, 3.96, 0.907), (-1.22, 3.87, 0.907), (-1.3, 3.86, 0.908), (-1.245, 3.93, 0.915), (-1.235, 4.03, 1.05), (-1.27, 4.03, e + 0.012), (-1.33, 3.96, e + 0.016), (-1.375, 3.888, e - 0.01), (-1.385, 3.876, e - 0.1)], 0.0058, ivory)
    box('loose plug', (0.05, 0.036, 0.05), (-1.385, 3.875, e - 0.155), ivory, 0.01, (0, 0.12, 0)); box('loose plug', (0.026, 0.026, 0.03), (-1.387, 3.875, e - 0.112), ivory, 0.008, (0, 0.12, 0))
    for q in (-0.012, 0.012): tube('pin', [(-1.391 + q, 3.875, e - 0.15), (-1.394 + q, 3.875, e - 0.185)], 0.0042, material('pin', (0.75, 0.5, 0.18), 0.25, 1.0))
    # One socket, and everything that hangs off it
    def soot(x, y):
        d = np.hypot((x - 0.5) * 1.1, (y - 0.42) * 0.8 - 0.06 * np.sin(x * 9)); return [0.03, 0.017, 0.008, np.clip(1.05 * ease(0.5, 0.08, d) * (0.6 + 0.6 * cloud(x, y, 4, 5, 4)), 0, 0.85)]
    qx, qz, big = -0.84, 1.05, 1.25
    surf('mark', 1, 1, lambda u, v: (qx - 0.21 + u * 0.42, D - 0.0155, qz - 0.1 + v * 0.58), art('mark', 200, 260, soot, 0.8, alpha=True, through=0.05))
    box('socket', (0.088, 0.012, 0.088), (qx, D - 0.02, qz), white, 0.004)
    stack = [(0, 0.0, 0.092, old), (0.016, 0.078, 0.086, dark), (-0.014, 0.154, 0.092, old), (0.02, 0.232, 0.082, red), (-0.006, 0.306, 0.088, old)]
    ends = []
    for i, (dx, dz, s, q) in enumerate(stack):
        dx, dz, s = dx * big, dz * big, s * big; yy = D - 0.066 - i * 0.014
        box('adaptor', (s, 0.076 * big, 0.071 * big), (qx + dx, yy, qz + 0.014 + dz), q, 0.007, (0.0, (0.05, -0.07, 0.04, -0.09, 0.12)[i], 0))
        for side in ((-1,), (1, 0), (-1, 1), (1, 0), (-1, 1))[i]:
            px, py = (qx + dx + side * (s / 2 + 0.022), yy) if side else (qx + dx, yy - 0.066)
            box('plug', (0.05, 0.05, 0.044) if side else (0.05, 0.04, 0.046), (px, py, qz + 0.026 + dz), (lead, pale_lead)[(i + side) % 2], 0.007); ends.append((px + side * 0.016, py - (0 if side else 0.014), qz + 0.04 + dz, side))
    box('strip light', (0.036, 0.004, 0.012), (qx + 0.01, D - 0.17, qz + 0.445), glow('strip lamp', (1.0, 0.04, 0.015), 34), 0.001).lightgroup = group('tube')
    goals = [(-2.03, 4.22, 0.94), (-1.67, 4.22, 0.94), (-0.95, 4.33, 0.905), (-0.93, 4.12, 0.905), (-0.62, 4.33, 0.905), (-1.15, 4.31, 1.72), (-0.7, 4.32, 0.905), (-0.5, 4.36, 1.62), (-0.58, 4.36, 1.0)]
    for i, ((ex, ey, ez, side), g) in enumerate(zip(ends, goals)):
        out = side or (-1 if g[0] < ex else 1)
        low = min(ez, g[2]) - (0.0 if g[2] > 1.2 else -0.012)
        tube('lead', [(ex, ey, ez), (ex + out * 0.05, ey - 0.02, ez - 0.02), (ex * 0.6 + g[0] * 0.4 + out * 0.03, (ey + g[1]) / 2, max(0.908, low * 0.55 + ez * 0.35)), ((ex + g[0] * 3) / 4, g[1], max(0.908, g[2] - 0.04)), g], 0.0055, (lead, pale_lead, lead, old)[i % 4])
    place('plastic_thermos', (-2.46, 4.0, 0.9), 0.5, 0.95)

    # Shelf, holy picture, calendar
    box('shelf', (1.5, 0.23, 0.028), (-1.86, D - 0.115, 1.66), wood, 0.004)
    for x in (-2.45, -1.86, -1.26): box('bracket', (0.02, 0.18, 0.11), (x, D - 0.09, 1.55), dark, 0.004)
    z = 1.688
    place('brass_pot_01', (-2.36, 4.27, z), 0.4, 0.72); place('long_life_food', (-2.12, 4.24, z), 0.2, 1.0, pick=0); place('long_life_food', (-2.02, 4.26, z), -0.4, 1.0, pick=3); place('long_life_food', (-2.11, 4.25, z + 0.151), 1.0, 1.0, pick=3)
    glass = [material('jar', c, 0.12, Coat_Weight=1.0) for c in ((0.3, 0.02, 0.01), (0.03, 0.02, 0.018), (0.62, 0.32, 0.06), (0.14, 0.2, 0.04), (0.6, 0.5, 0.34))]
    for i, (x, h) in enumerate(((-1.88, 0.2), (-1.76, 0.17), (-1.65, 0.21), (-1.54, 0.16), (-1.44, 0.13))):
        lathe('jar', [(0, 0), (0.045, 0), (0.049, 0.01), (0.049, h * 0.72), (0.036, h * 0.84), (0.036, h * 0.86)], (x, 4.27 + 0.015 * (i % 2), z), glass[i], 36); lathe('jar lid', [(0.04, h * 0.85), (0.04, h), (0, h)], (x, 4.27 + 0.015 * (i % 2), z), (red, steel, line, steel, white)[i], 36)
    place('wicker_basket_01', (-1.27, 4.26, z), 0.1, 0.6)
    for i in range(6): place('yellow_onion', (-1.33 + 0.06 * (i % 3), 4.23 + 0.06 * (i // 3), z + 0.045), i * 1.1, 0.85)
    def lady(x, y):
        X, Y = (x - 0.5) * 0.76, y - 0.5; c = np.ones(x.shape + (3,)) * (0.035, 0.1, 0.22); a, d = np.arctan2(X * 1.7, Y), np.hypot(X * 1.7, Y)
        ray = d < 0.4 + 0.05 * np.cos(a * 34); c[ray] = (0.95, 0.5, 0.06); c[d < 0.33] = (0.95, 0.72, 0.25)
        w = 0.055 + 0.13 * np.clip((0.27 - Y) / 0.55, 0, 1) ** 0.8; body = (np.abs(X) < w) & (Y > -0.31) & (Y < 0.2) | (np.hypot(X, Y - 0.2) < 0.07); c[body] = (0.02, 0.3, 0.27)
        c[body & (np.mod(X * 26 + np.floor(Y * 26) * 0.5, 1) < 0.16) & (np.mod(Y * 26, 1) < 0.16)] = (0.95, 0.65, 0.15)
        c[(np.abs(X) < w * 0.52) & (Y > -0.31) & (Y < 0.12)] = (0.72, 0.17, 0.16); c[np.hypot(X * 1.15, Y - 0.19) < 0.04] = (0.5, 0.26, 0.14); c[np.hypot(X * 0.8, Y - 0.03) < 0.025] = (0.5, 0.26, 0.14)
        c[(np.abs(np.hypot(X, (Y + 0.25) * 1.5) - 0.17) < 0.022) & (Y < -0.27)] = (0.07, 0.05, 0.06)
        e = np.minimum(np.minimum(x, 1 - x) * 0.76, np.minimum(y, 1 - y)); c[e < 0.03] = (0.75, 0.05, 0.12)
        return [c[..., i] for i in range(3)]
    def framed(name, x, z, w, h, draw, col, lean=0.0, px=400):
        f = material('frame ' + name, col, 0.3, 0.6)
        g = surf(name, 1, 1, lambda u, v: ((u - 0.5) * w, 0, v * h), art(name, px, int(px * h / w), draw, 0.35), (x, D - 0.014, z), (0, lean, 0))
        for dx in (-w / 2, w / 2): box('frame', (0.024, 0.026, h + 0.024), (x + dx, D - 0.014, z - 0.012), f, 0.005)
        for dz in (0, h): box('frame', (w + 0.024, 0.026, 0.024), (x, D - 0.014, z + dz - 0.012), f, 0.005)
    framed('print', -0.82, 1.61, 0.34, 0.45, lady, (0.8, 0.5, 0.12))
    petals = [material('paper flower', c, 0.8) for c in ((0.95, 0.35, 0.02), (0.9, 0.62, 0.05), (0.75, 0.04, 0.16))]
    for i in range(17):  # paper marigolds round the frame
        t = i / 16; a = PI * (1.12 - 1.24 * t); x, zz = -0.82 + 0.235 * math.cos(a), 1.83 + 0.3 * math.sin(a)
        for ring, (r, q) in enumerate(((0.034, 0.0), (0.024, 0.009), (0.012, 0.016))):
            o = surf('flower', 28, 1, lambda u, v: (v * r * (1 + 0.16 * math.sin(u * 6.283 * 7)) * math.cos(u * 6.283), v * r * (1 + 0.16 * math.sin(u * 6.283 * 7)) * math.sin(u * 6.283), 0.006 * v), petals[(i * 2 + i // 3) % 3], (x, D - 0.03 - q, zz), (PI / 2, 0, i + ring))
    def month(x, y):
        c = np.ones(x.shape + (3,)) * (0.82, 0.78, 0.66); Y = y * 1.45
        s = (Y > 0.72) & (Y < 1.4) & (x > 0.05) & (x < 0.95); c[s] = (0.95, 0.42, 0.1); c[s & (np.hypot(x - 0.66, Y - 1.1) < 0.16)] = (0.95, 0.8, 0.3)
        m = 0.92 + 0.26 * np.exp(-((x - 0.36) / 0.13) ** 2) + 0.03 * np.sin(x * 22); c[s & (Y < m)] = (0.1, 0.1, 0.28); c[s & (Y < 0.86 + 0.02 * np.sin(x * 30))] = (0.04, 0.2, 0.1); c[s & (np.abs(x - 0.36) < 0.09) & (Y < m) & (Y > 1.08)] = (0.9, 0.9, 0.9)
        g = (Y > 0.06) & (Y < 0.6) & (x > 0.07) & (x < 0.93); u, v = np.mod((x - 0.07) / 0.86 * 7, 1), np.mod((Y - 0.06) / 0.54 * 5, 1); c[g & ((u < 0.06) | (v < 0.06))] = (0.3, 0.3, 0.33); c[g & (np.abs(u - 0.4) < 0.13) & (np.abs(v - 0.55) < 0.2)] = (0.16, 0.16, 0.2)
        i, j = np.floor((x - 0.07) / 0.86 * 7), np.floor((Y - 0.06) / 0.54 * 5); k = g & (j == 1) & (i == 4); c[k & (np.abs(np.hypot(u - 0.5, v - 0.5) - 0.38) < 0.09)] = (0.8, 0.02, 0.02)
        c[(Y > 0.63) & (Y < 0.69)] = (0.7, 0.05, 0.05); return [c[..., i] for i in range(3)]
    surf('calendar', 6, 10, lambda u, v: ((u - 0.5) * 0.33, -0.008 - 0.012 * (1 - v) ** 2, v * 0.48), art('calendar', 420, 610, month, 0.55), (-0.26, D, 1.62), (0, 0.025, 0), 0.001)

    # --- packing station by the door --------------------------------------------------
    px0, px1, py0, py1, pt = 1.17, 2.2, 2.85, 3.33, 0.875
    box('packing top', (px1 - px0, py1 - py0, 0.03), ((px0 + px1) / 2, (py0 + py1) / 2, pt - 0.03), material('laminate', (0.1, 0.045, 0.022), 0.3), 0.006)
    for x in (px0 + 0.06, px1 - 0.06):
        for y in (py0 + 0.05, py1 - 0.05): tube('leg', [(x, y, 0), (x, y, pt - 0.03)], 0.013, steel)
        tube('leg', [(x, py0 + 0.05, 0.2), (x, py1 - 0.05, 0.2)], 0.009, steel)
    def tray(x, y, z, turn, full=0, w=0.26, d=0.18, h=0.045):
        def fn(u, v):
            a = u * 2 * PI; q = max(abs(math.cos(a)), abs(math.sin(a))); cx, cy = math.cos(a) / q, math.sin(a) / q; k = 0.9 if abs(cx) > 0.93 and abs(cy) > 0.93 else 1
            r, zz = ((v / 0.45 * 0.84, 0) if v < 0.45 else (0.84 + 0.1 * (v - 0.45) / 0.45, h * (v - 0.45) / 0.45) if v < 0.9 else (0.94 + 0.06 * (v - 0.9) / 0.1, h + 0.001))
            return (cx * k * r * w / 2, cy * k * r * d / 2, zz + (0.0012 * math.sin(u * 200) if 0.45 < v < 0.95 else 0))
        surf('tray', 72, 20, fn, foil, (x, y, z), (0, 0, turn), 0.0006)
        if full == 1: box('tray lid', (w * 0.95, d * 0.95, 0.003), (x, y, z + h + 0.001), card, 0.001, (0, 0, turn))
        if full == 2:
            for i in range(4): parcel(x + math.cos(turn) * (i - 1.5) * 0.055, y + math.sin(turn) * (i - 1.5) * 0.055, z + 0.01, turn + PI / 2)
    for i in range(6): tray(1.64 + Q.uniform(-0.008, 0.008), 3.0 + Q.uniform(-0.006, 0.006), pt + i * 0.0475, 0.1 + Q.uniform(-0.05, 0.05), 1)
    for i in range(9): tray(1.5 + 0.002 * i, 3.2, pt + i * 0.011, -0.12)
    tray(1.34, 3.24, pt, 0.1, 2); tray(1.75, 3.23, pt, -0.06, 2)
    words('12', 0.1, (1.6, 2.96, pt + 5 * 0.0475 + 0.0495), ink, (0, 0, 0.1))
    o = lathe('foil roll', [(0, 0), (0.03, 0), (0.03, 0.3), (0, 0.3)], (1.225, 3.175, pt + 0.031), foil, 32); o.rotation_euler = (PI / 2, 0, 0.12)
    # A phone, face down
    fx, fy = 1.33, 2.92
    surf('slip', 1, 1, lambda u, v: ((u - 0.5) * 0.3, (v - 0.5) * 0.15, 0), card, (fx, fy + 0.012, pt + 0.001), (0, 0, -0.08))
    lathe('tape roll', [(0.02, 0), (0.034, 0), (0.034, 0.04), (0.02, 0.04), (0.02, 0)], (fx + 0.04, fy - 0.026, pt + 0.001), material('tape roll', (0.05, 0.3, 0.6), 0.4), 32)
    box('phone', (0.156, 0.076, 0.009), (fx, fy, pt + 0.027), material('phone', (0.015, 0.015, 0.02), 0.25), 0.004, (-0.62, 0, 0.12))
    box('phone screen', (0.146, 0.068, 0.0015), (fx, fy - 0.001, pt + 0.0252), glow('phone screen', (0.45, 0.72, 1.0), 16), 0.0004, (-0.62, 0, 0.12)).lightgroup = group('phone')
    lamp('phone', (fx - 0.03, fy - 0.045, pt + 0.03), 6, (0.5, 0.74, 1.0), 0.012)
    # Delivery bags
    nylon = [scanned('cotton_jersey', 0.12, tint=t, bump=1.6, sat=0.2, val=1.2, rough_add=-0.12) for t in ((0.85, 0.17, 0.015), (0.02, 0.27, 0.23))]
    shine = material('reflective strip', (0.42, 0.42, 0.38), 0.45, 0.35); black = scanned('cotton_jersey', 0.2, tint=(0.03, 0.03, 0.034)); sleeve = material('clear pocket', (0.5, 0.52, 0.5), 0.12, Coat_Weight=1.0)
    def bag(x, y, z, turn, k=0, open_=False, s=1.0, side=False, seed=1):
        w, d, h, rr = 0.42 * s, 0.33 * s, 0.36 * s, 0.05 * s; made = []
        root = Matrix.Translation((x, y, z + (w / 2 if side else 0))) @ Matrix.Rotation(turn, 4, 'Z') @ (Matrix.Rotation(-PI / 2, 4, 'Y') if side else Matrix.Identity(4))
        def skin_at(px, py, pz):  # how far the padding bulges here
            m = min(abs(2 * px / w), abs(2 * py / d), 1); up = math.sin(PI * min(1, max(0, pz / h))) ** 0.7
            return s * (0.024 * (1 - m * m) * up + 0.004 * math.sin(px * 31 + pz * 27 + seed) * math.cos(pz * 38 - py * 29 + seed * 2) + 0.0035 * math.sin((px + py) * 57 - pz * 44 + seed) * up)
        def wall(u, pz, off=0.0):
            c, q = math.cos(u * 2 * PI), math.sin(u * 2 * PI); m = max(abs(c), abs(q)); c, q = c / m, q / m
            hw, hd = w / 2 - rr, d / 2 - rr; ix, iy = c * w / 2, q * d / 2; ax, ay = max(-hw, min(hw, ix)), max(-hd, min(hd, iy)); ex, ey = ix - ax, iy - ay; L = math.hypot(ex, ey) or 1
            nx, ny = ex / L, ey / L; g = rr + skin_at(ix, iy, pz) + off
            return Vector((ax + nx * g, ay + ny * g, pz))
        def shell_(u, v):
            if open_:
                if v < 0.06: b = wall(u, 0.0); return (b.x * v / 0.06, b.y * v / 0.06, 0)
                pz = h * (v - 0.06) / 0.94; b = wall(u, pz); return (b.x, b.y, pz + 0.006 * math.sin(u * 25 + seed) * (v > 0.97))
            if v < 0.05: b = wall(u, 0.0); return (b.x * v / 0.05 * 0.96, b.y * v / 0.05 * 0.96, 0)
            if v < 0.72: t = (v - 0.05) / 0.67; pz = h * 0.95 * t; b = wall(u, pz); q = 1 - 0.04 * max(0, 1 - t * 14); return (b.x * q, b.y * q, pz)
            t = (v - 0.72) / 0.28; b = wall(u, h * 0.95); q = math.cos(min(1, t * 3) * PI / 2) * 0.07 + 0.93 if t < 0.333 else 0.93 * (1 - (t - 0.333) / 0.667); px, py = b.x * q, b.y * q
            return (px, py, h * (0.95 + 0.05 * math.sin(min(1, t * 3) * PI / 2)) - s * 0.028 * (1 - (q / 0.93) ** 2 if t > 0.333 else 0) + s * 0.004 * math.sin(px * 40 + seed) * math.sin(py * 50))
        made.append(surf('bag', 96, 60, shell_, nylon[k], thick=0.0 if not open_ else 0.006))
        ring = lambda pz, off: [wall((i % 40) / 40, pz, off) for i in range(41)]
        made.append(tube('piping', ring(h * (0.985 if open_ else 0.945), 0.002), 0.0052 * s, black)); made.append(tube('piping', ring(0.012, 0.0), 0.0052 * s, black))
        if not open_: made.append(tube('bag zip', ring(h - 0.062 * s, 0.001), 0.0042 * s, black)); made.append(box('zip pull', (0.012, 0.006, 0.035), wall(0.79, h - 0.1 * s, 0.006), steel, 0.002))
        else:
            made.append(surf('lining', 72, 24, lambda u, v: (lambda b: (b.x * min(1, v / 0.3) * 0.955, b.y * min(1, v / 0.3) * 0.945, 0.1 * h if v < 0.3 else h * (0.1 + 0.89 * (v - 0.3) / 0.7)))(wall(u, h * (0.1 if v < 0.3 else 0.1 + 0.89 * (v - 0.3) / 0.7))), foil))
            def flap(u, v, off=0.0):  # thrown back, foil to the front
                t = v * d * 1.02; b = 0.025 * math.sin(u * PI) + 0.006 * math.sin(u * 14 + v * 9 + seed); return ((u - 0.5) * w * (1 - 0.06 * v ** 6), d / 2 + 0.016 + 0.34 * t - b * v + off, h * 0.985 + 0.93 * t - 0.03 * (2 * u - 1) ** 2 * v)
            made.append(surf('flap', 30, 20, flap, foil)); made.append(surf('flap', 30, 20, lambda u, v: flap(u, v, 0.014), nylon[k], thick=0.004))
            made.append(tube('piping', [Vector(flap(*p, 0.006)) for p in [(0, i / 6) for i in range(6)] + [(0.02, 1)] + [(i / 6, 1) for i in range(1, 6)] + [(0.98, 1)] + [(1, 1 - i / 6) for i in range(1, 7)]], 0.0055 * s, black))
        def strip(x0_, x1_, z0_, z1_, m, off, name='webbing'):
            def fn(u, v):
                px, pz = x0_ + (x1_ - x0_) * u, z0_ + (z1_ - z0_) * v; return (px, -d / 2 - skin_at(px, -d / 2, pz) - off, pz)
            made.append(surf(name, 12, 12, fn, m, thick=0.0015))
        strip(-w * 0.42, w * 0.42, h * 0.3, h * 0.3 + 0.02 * s, shine, 0.003)
        for q in (-0.3, 0.3): strip(q * w - 0.013 * s, q * w + 0.013 * s, 0.01, h * 0.8, black, 0.004)
        strip(-0.075 * s, 0.075 * s, h * 0.42, h * 0.72, sleeve, 0.004, 'slip pocket'); strip(-0.06 * s, 0.06 * s, h * 0.45, h * 0.68, card, 0.0065, 'slip')
        for j in range(3): strip(-0.045 * s, (0.02 + 0.015 * j) * s, h * (0.62 - 0.05 * j), h * (0.632 - 0.05 * j), ink, 0.0085, 'slip')
        f0 = -d / 2 - 0.02 * s
        made.append(tube('strap', [(-0.3 * w, f0, h * 0.78), (-0.25 * w, f0 - 0.028, h * 0.9), (-0.1 * w, f0 - 0.04, h * (0.98 if not open_ else 0.62)), (0.1 * w, f0 - 0.04, h * (0.96 if not open_ else 0.6)), (0.25 * w, f0 - 0.03, h * 0.88), (0.3 * w, f0, h * 0.78)] if not open_ else [(-0.3 * w, f0, h * 0.8), (-0.27 * w, f0 - 0.03, h * 0.74), (-0.12 * w, f0 - 0.035, h * 0.36), (0.12 * w, f0 - 0.035, h * 0.34), (0.27 * w, f0 - 0.03, h * 0.72), (0.3 * w, f0, h * 0.8)], 0.008 * s, black))
        bpy.context.view_layer.update()
        for o in made: o.matrix_world = root @ o.matrix_basis
    bag(1.96, 3.08, pt, -0.12, 0, True, 0.7, seed=2); bag(1.47, 3.02, 0, 0.1, 1, seed=3); bag(1.95, 3.05, 0, -0.08, 0, seed=4); bag(1.62, 2.42, 0, 0.42, 0, side=True, seed=6); bag(2.28, 3.98, 0, 0.05, 1, seed=5)

    # The order sheet
    lx, lz, lw, lh = 1.7, 1.35, 0.76, 1.06
    surf('order sheet', 12, 12, lambda u, v: (lx + u * lw, D - 0.006 - 0.003 * (1 - v) ** 4 * u, lz + v * lh), art('order sheet', 380, 530, lambda x, y: [c * (0.9 + 0.14 * cloud(x, y, 12, 3, 4)) for c in (0.84, 0.78, 0.62)], 0.85), thick=0.0006)
    tape = material('tape', (0.05, 0.3, 0.6), 0.5)
    for x, zz, a in ((lx + 0.01, lz + lh - 0.02, 0.7), (lx + lw - 0.01, lz + lh - 0.02, -0.75), (lx + 0.02, lz + 0.03, -0.6)): box('tape', (0.13, 0.002, 0.034), (x, D - 0.012, zz), tape, 0, (0, a, 0))
    yy = D - 0.011
    words('ORDERS', 0.13, (lx + 0.06, yy, lz + 0.92), ink, (PI / 2, -0.03, 0)); words('200!', 0.13, (lx + 0.51, yy, lz + 0.925), red, (PI / 2, -0.09, 0))
    for i, (name, count, done) in enumerate((('CHELO', 24, 1), ('TÍO RAFA', 12, 1), ('PANADERÍA', 36, 1), ('COACH', 12, 1), ('LUPITA', 18, 0), ('TAXIS', 44, 1), ('NURSES', 30, 1), ('MATEO', 24, 0))):
        zz, j = lz + 0.8 - i * 0.103, 0.012 * math.sin(i * 2.3)
        words(name, 0.092, (lx + 0.05 + j, yy, zz), ink, (PI / 2, 0.02 * math.sin(i * 1.7), 0)); words(str(count), 0.098, (lx + 0.6 + j, yy, zz), ink)
        if done: tube('strike', [(lx + 0.03, yy - 0.002, zz + 0.02 + j), (lx + 0.35, yy - 0.003, zz + 0.04), (lx + 0.725, yy - 0.002, zz + 0.03 - j)], 0.0042, red)
    # Coat hooks beside it
    box('hook rail', (0.3, 0.02, 0.05), (1.45, D - 0.012, 1.72), wood, 0.004)
    shellc = scanned('cotton_jersey', 0.16, tint=(0.8, 0.4, 0.035), bump=0.9, sat=0.3, val=1.15, rough_add=-0.2)
    dim = material('jacket lining', (0.03, 0.012, 0.012), 0.8)
    jx, jt = 1.44, 1.73
    def girth(v): return 0.07 + 0.35 * ease(0, 0.13, v) - 0.11 * ease(0.2, 1, v)
    def coat(u, v, k=1.0):
        a = -PI / 2 + (0.05 + 0.055 * ease(0.15, 1, v)) * PI + u * (2 - 0.1 - 0.11 * ease(0.15, 1, v)) * PI; w = girth(v) * k
        fold = 1 + (0.05 * math.sin(a * 4 + 1) + 0.03 * math.sin(a * 9 + v * 7)) * (0.3 + 0.9 * v)
        return (jx + 0.035 * v * v + 0.008 * math.sin(v * 8) + w / 2 * fold * math.cos(a), D - 0.05 + 0.036 * k * fold * math.sin(a), jt - 0.62 * v * (1 + 0.05 * math.sin(a * 2 + 0.6)) - 0.05 * abs(math.cos(a)) * ease(0, 0.12, v) * (1 - v))
    surf('jacket', 90, 60, coat, shellc, thick=0.004); surf('jacket lining', 40, 30, lambda u, v: coat(u, v * 0.96, 0.9), dim)
    for q in (0.0, 1.0): tube('jacket edge', [Vector(coat(q, i / 10)) + Vector((0, -0.003, 0)) for i in range(1, 11)], 0.005, dim)
    for sd, ln, bend in ((-1, 0.6, 0.05), (1, 0.63, -0.015)):
        def arm(u, v):
            a = u * 2 * PI; r = 0.052 - 0.017 * v + 0.006 * math.sin(v * 34 + a) * ease(0.3, 0.55, v) - (0.008 if v > 0.94 else 0); cx = jx + sd * (0.165 + 0.075 * ease(0, 0.4, v)) + bend * ease(0.45, 1, v) * sd + 0.02 * v
            return (cx + r * math.cos(a), D - 0.055 - 0.02 * math.sin(v * PI) + r * 0.75 * math.sin(a), jt - 0.1 - ln * v + 0.035 * math.cos(a) * -sd * (1 - v))
        surf('sleeve', 28, 44, arm, shellc)
    def hood(u, v):
        a = PI * (0.02 + 0.96 * u); r = 0.115 * math.sin(PI * (0.16 + 0.84 * v) / 1.12); return (jx + r * math.cos(a) * 1.05, D - 0.03 - 0.075 * math.sin(a) * math.sin(PI * (0.1 + 0.8 * v)), jt + 0.02 - 0.17 * v + 0.012 * math.sin(a * 5))
    surf('hood', 36, 18, hood, shellc, thick=0.005); tube('hook', [(jx, D - 0.02, 1.76), (jx, D - 0.07, 1.75), (jx, D - 0.08, 1.785)], 0.006, steel)

    # --- the living room, wherever it would go ------------------------------------------
    sofa = place('sofa_02', (-2.17, 0.98, 0), PI / 2, 0.9)
    n, l = sofa[0].data.materials[0].node_tree.nodes, sofa[0].data.materials[0].node_tree.links; p = n['Principled BSDF']  # oxblood leather, not black
    src, mx = p.inputs['Base Color'].links[0].from_socket, n.new('ShaderNodeMix'); mx.data_type, mx.blend_type = 'RGBA', 'MULTIPLY'; mx.inputs['Factor'].default_value = 1; mx.inputs['B'].default_value = (11, 2.6, 1.2, 1)
    l.new(src, mx.inputs['A']); l.new(mx.outputs['Result'], p.inputs['Base Color'])
    def serape(x, y):
        k = np.array([0, 0, 1, 2, 3, 3, 4, 0, 6, 6, 1, 2, 5, 3, 4, 4, 0, 1, 1, 2, 6, 3, 0, 0, 5, 1, 4, 3, 3, 2, 0, 6, 1])[np.floor(x * 32).astype(int)]; cols = np.array(((0.8, 0.03, 0.05), (0.95, 0.4, 0.02), (0.95, 0.68, 0.08), (0.03, 0.35, 0.3), (0.02, 0.08, 0.4), (0.85, 0.8, 0.65), (0.6, 0.02, 0.25), (0.03, 0.03, 0.04)))
        c = cols[k] * (0.75 + 0.3 * np.random.default_rng(3).random(x.shape))[..., None]; m = np.abs(np.mod(y * 4, 1) - 0.5) < 0.1; z = np.mod(x * 9 + 0.5 * np.floor(y * 90) * 0.12, 1) < 0.5; c[m & z] = (0.88, 0.82, 0.68)
        return [c[..., i] for i in range(3)]
    def thrown(u, v):  # over the back, down the back rest, across the seat and off the front
        t = u * 1.42; y = 1.06 + (v - 0.5) * 0.62 + 0.03 * math.sin(t * 4); e = 0.01 * math.sin(v * 23 + t * 5)
        if t < 0.16: return (-2.55 + e * 0.4, y, 0.52 + t)
        if t < 0.38: return (-2.55 + (t - 0.16), y, 0.69 + e * 0.5)
        if t < 0.66: return (-2.33 + 0.1 * (t - 0.38), y, 0.69 - (t - 0.38))
        if t < 1.12: return (-2.3 + (t - 0.66), y, 0.41 + e * 0.5)
        return (-1.83 + 0.03 * math.sin((t - 1.12) * 9) + e, y, 0.41 - (t - 1.12))
    o = surf('blanket', 110, 60, thrown, art('blanket', 400, 700, serape, 0.95, Sheen_Weight=0.4))
    w = o.modifiers.new('rest on sofa', 'SHRINKWRAP'); w.target, w.wrap_mode, w.offset = sofa[0], 'OUTSIDE', 0.01
    o.modifiers.new('soften', 'SMOOTH').iterations = 8; o.modifiers.new('t', 'SOLIDIFY').thickness = 0.008
    # What the sofa is for now
    place('cardboard_box_01', (-2.1, 0.55, 0.38), 1.5, 0.85); place('cardboard_box_01', (-2.13, 0.57, 0.67), 1.75, 0.72)
    for i in range(4): tray(-2.08, 0.55, 0.915 + i * 0.012, 1.7 + 0.05 * i)
    sack(-2.1, 1.5, 0.37, PI / 2 + 0.2, 17, 0.0, True)
    # On the wall over it: a framed shirt, some family
    def shirt(x, y):
        c = np.ones(x.shape + (3,)) * (0.1, 0.12, 0.1) * (0.8 + 0.4 * cloud(x, y, 71, 6, 4))[..., None]; x_ = x + 0.006 * np.sin(y * 13); X, Y = np.abs(x_ - 0.5), y
        k = (X < 0.24) & (Y > 0.13) & (Y < 0.86) | (X < 0.42 - 0.1 * (0.86 - Y)) & (Y > 0.6 + (0.43 - X) * 0.25) & (Y < 0.9 - X * 0.32); k &= ~((X < 0.09) & (Y > 0.79 + X * 0.8))
        body = np.ones_like(x) * ease(0.24, 0.2, X * (Y < 0.62)); fold = 0.52 + 0.75 * cloud(x * 1.6 + 0.12 * y, y * 0.45, 73, 5, 4)
        st = ease(0.2, 0.26, np.abs(np.mod(x_ * 9 + 0.25, 1) - 0.5)); cl = np.array((0.6, 0.55, 0.42)) * (1 - st)[..., None] + np.array((0.035, 0.2, 0.09)) * st[..., None]
        one, nil = (np.abs(x_ - 0.4) < 0.028) & (np.abs(y - 0.45) < 0.13), (np.abs(np.hypot((x_ - 0.57) * 1.6, y - 0.45) - 0.105) < 0.032); cl[one | nil] = (0.5, 0.035, 0.03)
        c[k] = (cl * (fold * (0.7 + 0.3 * body))[..., None])[k]; e = np.minimum(np.minimum(x, 1 - x) * 0.62, np.minimum(y, 1 - y) * 0.7); c[e < 0.05] = (0.6, 0.54, 0.4); c[(e > 0.05) & (e < 0.055)] = (0.2, 0.17, 0.12)
        return [c[..., i] for i in range(3)]
    def on_left(y, z, w, h, m, col, lean=0.0):
        f, c, s_ = material('left frame', col, 0.35, 0.3), math.cos(lean), math.sin(lean); at = lambda a, b, x=-2.587: (x, y + a * c - b * s_, z + h / 2 + a * s_ + b * c)
        surf('picture', 1, 1, lambda u, v: at((0.5 - u) * -w, (v - 0.5) * h, -2.578), m)
        for q in (-w / 2, w / 2): o = box('frame', (0.03, 0.022, h + 0.022), at(q, -h / 2 - 0.011), f, 0.004, (lean, 0, 0))
        for q in (-h / 2, h / 2): box('frame', (0.03, w + 0.022, 0.022), at(0, q - 0.011), f, 0.004, (lean, 0, 0))
    on_left(1.2, 1.36, 0.62, 0.7, art('shirt', 620, 700, shirt, 0.35, bump=0.003, Coat_Weight=1.0), (0.03, 0.02, 0.015), 0.022)
    def people_(k):
        def d(x, y):
            old_ = np.array(((0.4, 0.3, 0.19), (0.42, 0.26, 0.13), (0.3, 0.31, 0.22))[k]); g = 0.55 + 0.5 * cloud(x, y, 81 + k, 3, 5) + 0.25 * y; c = old_ * g[..., None]; r = np.random.default_rng(k + 3)
            g2 = ease(0.36, 0.24, y + 0.05 * cloud(x, y, 85, 4, 3))[..., None]; c = c * (1 - 0.45 * g2)
            for i in range(2 + k):
                cx, cy, big_ = (i + 0.85) / (2.7 + k), r.uniform(0.5, 0.64), r.uniform(0.85, 1.1) / (1 + 0.16 * k); lx, ly = (x - cx) / big_, (y - cy) / big_
                sho = ease(0.16, 0.11, np.abs(lx) - 0.05 * ease(-0.12, -0.3, ly)) * ease(-0.08, -0.13, ly + 2.2 * lx * lx); hair = ease(0.1, 0.07, np.hypot(lx, (ly - 0.015) * 0.9)); face = ease(0.07, 0.045, np.hypot(lx * 1.15, (ly + 0.02) * 0.85))
                for m, col in ((sho, old_ * r.uniform(0.25, 1.5) * (1, r.uniform(0.75, 1.05), r.uniform(0.7, 1.2))), (hair, old_ * 0.12), (face, old_ * 0.95)): c = c * (1 - m[..., None]) + col * m[..., None] * (0.8 + 0.3 * cloud(x, y, 90 + i, 9, 3))[..., None]
            c *= (1 - 0.75 * np.clip(np.hypot(x - 0.5, y - 0.5) - 0.3, 0, 1) * 1.6)[..., None]; e = np.minimum(np.minimum(x, 1 - x), np.minimum(y, 1 - y)); c[e < 0.075] = (0.56, 0.5, 0.37)
            return [c[..., i] for i in range(3)]
        return art('family', 300, 300, d, 0.35, Coat_Weight=0.8)
    for k, (y, z, w, h, a) in enumerate(((1.76, 1.72, 0.24, 0.3, -0.045), (1.78, 1.34, 0.28, 0.24, 0.05), (0.68, 1.5, 0.26, 0.34, 0.035))): on_left(y, z, w, h, people_(k), ((0.6, 0.4, 0.12), (0.7, 0.66, 0.55), (0.25, 0.1, 0.04))[k], a)
    # Metal shelves behind
    place('steel_frame_shelves_02', (-2.33, 2.16, 0), PI / 2, 1.0)
    def shelf_item(dx, dy, zt, fn): fn(-2.3 + dx, 2.16 + dy, rest(-2.3 + dx, 2.16 + dy, zt) + 0.002)
    shelf_item(0, 0.0, 2.6, lambda x, y, z: stockpot(x, y, z, 0.16, 0.24, alu)); lev = [1.95, 1.5, 1.0, 0.5]
    shelf_item(0.02, -0.12, lev[0], lambda x, y, z: stockpot(x, y, z, 0.11, 0.17, speckle)); shelf_item(0.02, 0.14, lev[0], lambda x, y, z: place('brass_pot_01', (x, y, z), 1, 0.7))
    shelf_item(0.05, -0.18, lev[1], lambda x, y, z: place('long_life_food', (x, y, z), PI / 2, 1.05, pick=0)); shelf_item(0.05, -0.06, lev[1], lambda x, y, z: place('long_life_food', (x, y, z), PI / 2, 1.05, pick=3)); shelf_item(0.05, 0.1, lev[1], lambda x, y, z: place('plastic_bottle_gallon', (x, y, z), PI / 2, 1.0))
    shelf_item(0, 0, lev[2], lambda x, y, z: place('cardboard_box_01', (x, y, z), 0.1, 0.85)); shelf_item(0, 0, lev[3], lambda x, y, z: place('plastic_crate_01', (x, y, z), PI / 2, 0.95))

    # Husks soaking in a tub on the floor
    tub = material('tub', (0.8, 0.09, 0.02), 0.32)
    basin(-0.98, 1.16, 0, 0.27, 0.26, tub)
    lathe('water', [(0, 0), (0.255, 0)], (-0.98, 1.16, 0.2), material('water', (0.2, 0.15, 0.07), 0.04, Coat_Weight=1.0), 48)
    for i in range(34):
        a, r = Q.random() * 6.28, 0.2 * math.sqrt(Q.random()); again(Q.choice(leaves), (-0.98 + r * math.cos(a), 1.16 + r * math.sin(a), 0.205 + Q.random() * 0.05), (Q.uniform(-0.7, 0.7), Q.uniform(-0.9, 0.3), a), 1.1)
    for x, y, a in ((-0.72, 1.32, 0.5), (-0.55, 0.92, 2.2), (-0.86, 0.72, 4.0), (0.42, 1.1, 1.0)): again(leaves[int(a) % 5], (x, y, 0.004), (0.05, 0, a), 1.0)
    puddle = material('puddle', (0.1, 0.05, 0.035), 0.03, Coat_Weight=1.0)
    for x, y, r, s in ((-0.74, 1.02, 0.2, 1), (-0.52, 1.2, 0.08, 4), (-1.45, 0.82, 0.1, 7)):
        surf('puddle', 48, 2, lambda u, v: (v * r * (1 + 0.28 * math.sin(u * 6.283 * 2 + s) + 0.14 * math.sin(u * 6.283 * 5 + s)) * math.cos(u * 6.283), v * 0.6 * r * (1 + 0.28 * math.sin(u * 6.283 * 2 + s) + 0.14 * math.sin(u * 6.283 * 5 + s)) * math.sin(u * 6.283), 0.0015 * (1 - v ** 6)), puddle, (x, y, 0.0006))

    # Fridge on the right, covered
    fr = scanned('beige_wall_001', 1.4, tint=(0.62, 0.58, 0.42), sat=0.5, val=1.1, bump=0.25, rough_add=-0.3); fx, fy = 2.29, 1.95; rubber = material('gasket', (0.025, 0.023, 0.02), 0.7)
    box('fridge', (0.62, 0.62, 1.5), (fx, fy, 0.03), fr, 0.02); box('fridge foot', (0.56, 0.56, 0.03), (fx, fy, 0), rubber, 0.0)
    for zz, h in ((0.1, 0.94), (1.06, 0.45)):
        box('gasket', (0.02, 0.585, h - 0.015), (fx - 0.314, fy, zz + 0.007), rubber, 0.002); box('fridge door', (0.045, 0.61, h), (fx - 0.343, fy, zz), fr, 0.014)
        tube('fridge handle', [(fx - 0.36, fy - 0.24, zz + h * 0.3), (fx - 0.4, fy - 0.24, zz + h * 0.35), (fx - 0.4, fy - 0.24, zz + h * 0.65), (fx - 0.36, fy - 0.24, zz + h * 0.7)], 0.009, steel)
    box('badge', (0.006, 0.15, 0.03), (fx - 0.367, fy + 0.1, 1.42), steel, 0.003)
    def foot(x, y):
        k = cloud(x * 1.5, y, 44, 5, 5); return [0.17 * (0.6 + 0.8 * k), 0.06 * (0.6 + 0.8 * k), 0.018 * np.ones_like(x), np.clip(ease(0.75, 0.0, y + 0.9 * (k - 0.5)) * 0.9 + 0.5 * ease(0.08, 0.0, np.minimum(x, 1 - x)) * ease(0.35, 0.7, k), 0, 0.92)]
    rust = art('rust', 300, 240, foot, 0.85, alpha=True)
    surf('rust', 1, 1, lambda u, v: (fx - 0.29 + u * 0.58, fy - 0.3112, 0.045 + v * 0.42), rust); surf('rust', 1, 1, lambda u, v: (fx - 0.3665, fy + 0.29 - u * 0.58, 0.112 + v * 0.3), rust)
    def drawing(k):
        def d(x, y):
            c = np.ones(x.shape + (3,)) * (0.85, 0.82, 0.74); r = np.random.default_rng(k); cols = ((0.75, 0.05, 0.05), (0.03, 0.2, 0.55), (0.05, 0.35, 0.1), (0.95, 0.55, 0.05), (0.6, 0.05, 0.35))
            if k == 0:
                a, q = np.arctan2(y - 0.5, x - 0.5), np.hypot(x - 0.5, y - 0.5); c[q < 0.28 + 0.13 * np.cos(7 * a)] = cols[3]; c[q < 0.16] = cols[4]
            elif k == 1:
                c[y < 0.3] = cols[2]; c[(np.abs(x - 0.5) < 0.2) & (y > 0.2) & (y < 0.55)] = cols[0]; c[(np.abs(x - 0.5) < (0.8 - y)) & (y > 0.55) & (y < 0.8)] = cols[1]; c[np.hypot(x - 0.85, y - 0.85) < 0.1] = cols[3]
            else:
                c[:] = np.array(cols[k % 5]) * 0.6
                for _ in range(5): c[np.hypot(x - r.random(), (y - r.random())) < 0.14] = r.uniform(0.2, 0.8, 3)
                c[np.minimum(np.minimum(x, 1 - x), np.minimum(y, 1 - y)) < 0.07] = (0.85, 0.82, 0.74)
            return [c[..., i] for i in range(3)]
        return art('drawing', 160, 200, d, 0.6)
    for k, (x, zz, w, h, a) in enumerate(((2.16, 1.12, 0.17, 0.22, 0.06), (2.4, 1.08, 0.2, 0.25, -0.05), (2.15, 0.84, 0.11, 0.15, -0.1), (2.31, 0.8, 0.13, 0.17, 0.04), (2.46, 0.82, 0.1, 0.13, 0.12))):
        surf('drawing', 4, 4, lambda u, v: ((u - 0.5) * w, -0.012 * (1 - v) ** 3, v * h), drawing(k), (x, fy - 0.312, zz), (0, a, 0)); lathe('magnet', [(0, 0), (0.011, 0), (0.01, 0.007), (0, 0.008)], (x, fy - 0.311, zz + h - 0.012), (red, line, tape, ink, line)[k], 16).rotation_euler = (PI / 2, 0, 0)
    for k, (y, zz) in enumerate(((1.8, 1.15), (2.06, 1.2), (1.8, 0.62), (2.02, 0.7))):
        surf('drawing', 1, 1, lambda u, v: (0, (0.5 - u) * 0.14, v * 0.18), drawing(k + 5), (fx - 0.367, y, zz), (0.05 * k, 0, 0))
    place('boombox', (2.24, 1.9, 1.53), -0.42, 0.78)
    for i in range(3): tray(2.42, 2.12, 1.53 + i * 0.047, 0.3, 1)

    # A garden chair with trays waiting on it, another bag
    place('plastic_monobloc_chair_01', (1.72, 0.98, 0), -0.55, 0.95)
    for i in range(5): tray(1.71 + Q.uniform(-0.01, 0.01), 0.95 + Q.uniform(-0.01, 0.01), 0.425 + i * 0.0475, -0.5 + Q.uniform(-0.08, 0.08), 1)
    bag(2.06, 0.6, 0, -0.28, 0, True, 1.0, seed=8)
    for i in range(5): tray(2.06 + 0.006 * (i % 2), 0.6, 0.075 + i * 0.0475, -0.28 + 0.03 * (i % 3), 1)
    place('plastic_broom', (2.42, 1.42, 0), PI, 1.0, tilt=(0.1, 0.0))

    # --- hung up for the season -----------------------------------------------------------
    tissue = ((0.95, 0.04, 0.2), (0.02, 0.45, 0.5), (0.95, 0.5, 0.02), (0.2, 0.05, 0.42), (0.1, 0.42, 0.06), (0.95, 0.16, 0.02))
    def cut(k):
        def d(x, y):
            a = np.ones_like(x); r, t = np.hypot(x - 0.5, (y - 0.52) * 0.85), np.arctan2(y - 0.52, x - 0.5)
            a[y < 0.12 - 0.1 * np.abs(np.cos(x * PI * 5))] = 0
            a[(np.hypot(np.mod(x * 10, 1) - 0.5, np.mod(y * 8.5, 1) - 0.5) < 0.27) & ((y < 0.24) & (y > 0.12) | (x < 0.1) | (x > 0.9)) & (y < 0.94) & (y > 0.12)] = 0
            e = 0.27 * (1 + 0.24 * np.cos((5, 8, 6)[k % 3] * t)); ring = (r < e) & (r > e * 0.7); a[ring & (np.mod(t * (15, 16, 18)[k % 3] / 6.283, 1) > 0.22)] = 0
            a[(r < 0.15) & (r > 0.05) & (np.mod(t * (5, 8, 6)[k % 3] / 6.283, 1) > 0.3)] = 0
            q = (np.abs(np.mod(x * 9, 1) - 0.5) + np.abs(np.mod(y * 8, 1) - 0.5) < 0.3) & (r > 0.36) & (y > 0.27) & (y < 0.88) & (x > 0.12) & (x < 0.88); a[q] = 0
            return [*tissue[k], a]
        return art('tissue', 260, 220, d, 0.7, alpha=True, through=0.55)
    papers = [cut(k) for k in range(6)]
    def bunting(ya, za, yb, zb, sag, count, off):
        hang = lambda t: (-2.58 + 5.16 * t, ya + (yb - ya) * t, za + (zb - za) * t - sag * 4 * t * (1 - t))
        tube('bunting string', [hang(i / 24) for i in range(25)], 0.0014, twine)
        w = 0.205 / 5.16
        for i in range(count):
            t0, ph = (i + 0.5) / count - w / 2, Q.random() * 6
            def fn(u, v):
                x, y, zz = hang(t0 + u * w); return (x, y + (1 - v) * (0.02 * math.sin(ph) + 0.014 * math.sin(u * 6 + ph)), zz - (1 - v) * 0.18)
            surf('bunting', 6, 5, fn, papers[(i + off) % 6])
    bunting(0.95, 2.78, 0.95, 2.76, 0.24, 21, 0); bunting(3.45, 2.72, 3.45, 2.7, 0.2, 21, 3)

    # Star
    star, frill = Vector((1.62, 0.72, 2.42)), [art('frill', 8, 8, lambda x, y: c, 0.75, through=0.2) for c in tissue]
    def fringe(at, q, r0, r1, h, col, teeth):
        o = surf('fringe', teeth * 2, 2, lambda u, v: ((r0 + (r1 - r0) * v) * (1 + (0.05 * v if round(u * teeth * 2) % 2 else -0.02 * v)) * math.cos(u * 6.283), (r0 + (r1 - r0) * v) * (1 + (0.05 * v if round(u * teeth * 2) % 2 else -0.02 * v)) * math.sin(u * 6.283), -h * v), col, at, smooth=False)
        o.rotation_mode, o.rotation_quaternion = 'QUATERNION', q
    for j in range(9):
        a = PI * (j + 0.3) / 9; fringe(star + Vector((0, 0, 0.13 * math.cos(a))), Vector((0, 0, 1)).to_track_quat('Z', 'Y'), 0.13 * math.sin(a), 0.13 * math.sin(a) + 0.016, 0.034, frill[0 if j % 2 else 2], 40)
    lathe('star core', [(0.125 * math.sin(PI * i / 12), -0.125 * math.cos(PI * i / 12)) for i in range(13)], star, frill[0], 24)
    for k in range(8):
        a = k / 7 * 2 * PI + 0.1; d = Vector((math.sin(a), 0.12 * math.sin(k * 2), math.cos(a))).normalized() if k < 7 else Vector((-0.25, -1, -0.1)).normalized(); q = d.to_track_quat('Z', 'Y'); L = 0.26 if k < 7 else 0.18
        for j in range(11):
            t = j / 10; r = 0.068 * (1 - t) + 0.006; fringe(star + d * (0.1 + 0.02 + L * t), q, r, r + 0.012, 0.03, frill[(j // 2 + k) % 6 if j < 9 else 2], 26)
        for j in range(5 if k < 7 else 0):  # streamers from each point
            e, s = star + d * (0.13 + L), Q.uniform(0.09, 0.19); bx = Q.uniform(-0.03, 0.03)
            surf('streamer', 1, 10, lambda u, v: (e.x + d.x * 0.03 * math.sin(v * 3) + bx * v * 1.6 + (u - 0.5) * 0.006, e.y + 0.012 * math.sin(v * 9 + j), e.z + d.z * 0.03 * math.sin(v * 3) - s * v ** 1.3), frill[(j + k) % 6])
    tube('star cord', [star + Vector((0, 0, 0.12)), (star.x, star.y, H)], 0.002, twine)

    # Dried chillies and garlic by the glass
    skin = [material('chilli', c, 0.2, Coat_Weight=0.6) for c in ((0.28, 0.008, 0.006), (0.42, 0.02, 0.008), (0.16, 0.006, 0.006))]
    def pod(u, v):
        t, a = v, u * 2 * PI; r = 0.017 * (math.sin(PI * min(1, t * 1.6 + 0.12) / 2) if t < 0.55 else (1 - ((t - 0.55) / 0.45) ** 1.6)) + 0.0006
        return (r * math.cos(a) * (1 + 0.16 * math.sin(a * 3 + t * 6)) + 0.03 * t * t, r * math.sin(a), -0.12 * t)
    pods = [surf('chilli', 12, 14, pod, m, (0, 0, -5)) for m in skin]
    for i in range(170):
        t = i / 170; a = i * 2.4; r = 0.012 + 0.006 * math.sin(i); again(Q.choice(pods), (1.98 + r * math.cos(a), 0.27 + r * math.sin(a), 2.62 - 1.02 * t), (0, -Q.uniform(0.2, 0.6), a), Q.uniform(0.85, 1.2))
    tube('ristra cord', [(1.98, 0.27, 1.62), (1.98, 0.27, H)], 0.003, twine)
    bulb, husky = material('garlic', (0.5, 0.42, 0.31), 0.85, Subsurface_Weight=0.15), material('garlic stalk', (0.36, 0.27, 0.14), 0.9)
    for i in range(24):  # plaited, two or three to a knot
        a, zz = i * 2.4 + 0.3 * math.sin(i), 2.5 - i * 0.0235; k = Q.uniform(0.82, 1.12); hx, hy = 1.8 + 0.027 * math.cos(a), 0.3 + 0.027 * math.sin(a)
        def clove(u, v):
            t = u * 6.283; q = 0.0225 * math.sin(PI * min(1, v * 1.12 + 0.02)) ** 0.7 * (1 + 0.1 * math.cos(6 * t) * (1 - v)) if v < 0.72 else 0.0225 * (0.55 - 1.55 * (v - 0.72)); q = max(q, 0.0022); return (q * math.cos(t), q * math.sin(t), 0.055 * v)
        o = surf('garlic', 24, 16, clove, bulb, (hx, hy, zz)); o.rotation_euler = (Q.uniform(0.7, 1.2) * math.sin(a), -Q.uniform(0.7, 1.2) * math.cos(a), Q.random()); o.scale = (k,) * 3
        if i % 2: tube('stalk', [(hx, hy, zz + 0.03), (1.8, 0.3, zz + 0.05), (1.8 - 0.012 * math.cos(a), 0.3, zz + 0.1)], 0.004, husky)
    for q in range(3): tube('garlic plait', [(1.8 + 0.009 * math.sin(i * 1.1 + q * 2.09), 0.3 + 0.008 * math.cos(i * 1.1 + q * 2.09), 1.95 + i * 0.03) for i in range(24)], 0.0055, husky)
    for q in range(7): tube('garlic tuft', [(1.8, 0.3, 2.62), (1.8 + 0.012 * math.cos(q), 0.3 + 0.01 * math.sin(q), 2.67), (1.8 + 0.045 * math.cos(q * 0.9), 0.3 + 0.03 * math.sin(q * 0.9), 2.72 + 0.01 * (q % 3))], 0.0028, husky)
    tube('garlic cord', [(1.8, 0.3, 2.6), (1.8, 0.29, H)], 0.003, twine)

    # --- steam, and the glass it has settled on ---------------------------------------------
    def vapour(name, px, py, draw, tone=(0.95, 0.98, 0.95)):
        """Lit from both sides, casts next to no shadow, and hides nothing."""
        def rgba(x, y): return [*tone, np.clip(draw(x, y), 0, 1)]
        return art('pane ' + name, px, py, rgba, 1.0, alpha=True, through=0.5)
    def plume(seed, thick):
        def d(x, y):
            s = (x - 0.5) * 1.5 + 0.24 * (cloud(x * 0.3 + 0.2, y * 1.3, seed, 3, 3) - 0.5) * 2 * y; w = 0.08 + 0.5 * y
            return thick * np.exp(-(s / w) ** 2 * 2.6) * ease(0, 0.05, y) * ease(1, 0.25, y) * ease(0.24, 0.72, cloud(x * 1.2 + 0.5 * y, y * 1.1, seed + 7, 3, 5)) * ease(0, 0.3, x) * ease(1, 0.7, x)
        return vapour(f'steam {seed}', 300, 420, d)
    outside()
    for i, (x, y, zz, w, h, drift, thick) in enumerate(((-2.17, 4.02, 1.37, 0.8, 1.05, 0.16, 0.6), (-1.8, 3.92, 1.37, 0.7, 0.72, 0.1, 0.5), (-1.98, 3.75, 1.42, 1.3, 1.3, 0.3, 0.42), (-0.43, 3.9, 1.26, 0.85, 1.25, 0.34, 0.62), (-0.12, 3.8, 1.3, 0.7, 0.8, 0.2, 0.55), (-0.3, 3.6, 1.4, 1.5, 1.4, 0.45, 0.42))):
        surf('steam', 4, 14, lambda u, v: ((u - 0.5) * w * (1 if i % 2 else -1) + drift * v ** 1.4, 0, v * h), plume(3 + 11 * i, thick), (x, y, zz)).lightgroup = group('night')
    def haze(seed, much):
        def d(x, y): return much * ease(0, 0.3, x) * ease(1, 0.7, x) * ease(0, 0.45, y) * ease(1, 0.7, y) * (0.35 + 1.2 * ease(0.25, 0.75, cloud(x * 2.2, y * 0.9, seed, 3, 5)))
        return vapour(f'haze {seed}', 640, 160, d)
    for x, y, zz, w, h, seed, much in ((-0.5, 3.0, 1.95, 3.6, 0.85, 63, 0.24), (-0.75, 1.6, 1.8, 3.2, 0.8, 67, 0.16)):
        surf('haze', 1, 1, lambda u, v: ((u - 0.5) * w, 0, v * h), haze(seed, much), (x, y, zz)).lightgroup = group('night')
    def fogged(x, y):
        X, Z = x * 5.2 - 2.6, y * 2.9; n1 = cloud(x * 1.8, y, 31, 4, 5)
        side, over = ease(1.55, 2.3, np.abs(X) + 0.18 * (n1 - 0.5)), ease(2.15, 2.72, Z + 0.14 * (n1 - 0.5)); e = np.maximum(np.maximum(side, over), 0.6 * ease(0.55, 0.28, Z))
        a = (0.085 + 0.05 * n1) * (1 - e) + e * (0.5 + 0.36 * n1)
        px, pz = X - 0.9, (Z - 1.56) * 0.92; r, t = np.hypot(px, pz), np.arctan2(pz, px); R = 0.33 + 0.02 * np.sin(3 * t + 1) + 0.012 * np.sin(7 * t)
        a = np.maximum(a, 0.27 * ease(0.62, 0.34, r) * (0.7 + 0.6 * n1))
        rng = np.random.default_rng(5)  # runs of water, where it is thick enough to run
        def run(rx, zt, ln, rw, much):
            nonlocal a
            path = rx + 0.011 * np.sin(Z * 5 + rx * 40) + 0.005 * np.sin(Z * 17 + rx); on = ease(zt, zt - 0.05, Z) * ease(zt - ln, zt - ln + 0.02, Z); d_ = np.abs(X - path)
            a = a * (1 - much * on * ease(rw, rw * 0.6, d_)) + 0.07 * on * ease(rw * 0.8, rw, d_) * ease(rw * 1.7, rw, d_); bead = np.hypot(X - path, (Z - zt + ln) * 0.6); a = a + 0.22 * ease(rw * 1.6, rw * 0.8, bead)
        for i in range(20):
            rx = rng.uniform(1.62, 2.22) * (-1 if i % 2 else 1); run(rx, rng.uniform(1.0, 2.7), rng.uniform(0.3, 1.4), rng.uniform(0.006, 0.012), 0.75)
        # Wiped with a sleeve, twice round
        clear = ease(R + 0.012, R - 0.02, r); a = a * (1 - clear * (1.0 - 0.05 * (np.sin(r * 110 + 2.2 * np.sin(t)) > 0.8)))
        a += 0.4 * np.exp(-((r - R - 0.02) / 0.022) ** 2) * (0.62 + 0.38 * np.sin(t * 2 + 4)) * (0.6 + 0.8 * cloud(x * 6, y * 6, 35, 5, 3))
        for rx, ln, rw in ((0.72, 0.62, 0.009), (0.84, 0.95, 0.011), (0.93, 0.4, 0.008), (1.05, 0.75, 0.01)): run(rx, 1.56 - math.sqrt(0.36 ** 2 - (rx - 0.9) ** 2) / 0.92 + 0.02, ln, rw, 0.9)
        return a
    o = surf('fogged glass', 1, 1, lambda u, v: (u * 5.2 - 2.6, 0.03, v * 2.9), vapour('fog', 2080, 1160, fogged, (0.9, 0.96, 0.9))); o.lightgroup = group('night')

    # --- light ----------------------------------------------------------------------------
    green, tx, ty, tz = (0.5, 1.0, 0.42), -0.62, 2.18, 2.03
    case = scanned('beige_wall_001', 0.6, tint=(0.5, 0.48, 0.36), sat=0.4, bump=0.3, rough_add=-0.2)
    box('batten', (1.6, 0.075, 0.05), (tx, ty, tz + 0.035), case, 0.008)
    for s in (-1, 1):  # folded tin either side, so it all goes down on the work
        surf('reflector', 1, 1, lambda u, v: (tx + (u - 0.5) * 1.6, ty + s * (0.036 + 0.098 * v), tz + 0.052 - 0.047 * v), case, thick=0.002, smooth=False)
        box('batten end', (0.03, 0.13, 0.05), (tx + s * 0.77, ty, tz - 0.012), white, 0.006); tube('chain', [(tx + s * 0.6, ty, tz + 0.08), (tx + s * 0.6, ty, H)], 0.0025, steel)
    tube('flex', [(tx + 0.7, ty, tz + 0.08), (tx + 0.9, ty + 0.1, 2.5), (tx + 0.75, ty + 0.3, 2.75), (tx + 0.8, ty + 0.4, H)], 0.004, pale_lead)
    lit = glow('fluorescent', green, 4.5)
    for dy in (-0.045, 0.045):
        o = lathe('fluorescent', [(0.013, -0.74), (0.013, 0.74)], (tx, ty + dy, tz), lit, 20); o.rotation_euler = (0, PI / 2, 0); o.lightgroup = group('tube'); o.visible_shadow = False
    lamp('tube', (tx, ty, tz - 0.05), 10, green, 0.04).visible_camera = False  # what the bare tubes throw sideways
    o = lamp('tube', (tx, ty, tz - 0.03), 90, green, kind='AREA', size=(1.45, 0.1), rot=(0.3, 0, 0)); o.visible_camera = False; o.data.spread = 2.55
    camera(**CAMERA)
