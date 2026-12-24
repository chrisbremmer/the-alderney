"""The Alderney from the window opposite: facade, stairwell, lobby, shops, street and snow.
x runs along the street, y goes into the building (facade at 0), z is up. Lit rooms are left
as real holes, so the rooms themselves show through in the browser."""
import json, math, os
import numpy as np
from mathutils import Vector, noise
from lib import *
import lib

DEPTH = (15.0, 170.0)
CAMERA = dict(at=(0, -74, 18.5), look=(0, 0, 16.6), lens=38.5)
W, STAIR, GAP, FH, LOBBY = 5.2, 3.4, 0.3, 3.3, 4.2
COLS = ['A', 'B', 'stairs', 'C', 'D', 'E']
WIDTH = 5 * W + STAIR + GAP * 7
X, _c = {}, -WIDTH / 2 + GAP
for c in COLS:
    w = STAIR if c == 'stairs' else W
    X[c] = _c + w / 2
    _c += w + GAP
TOP = LOBBY + 8 * FH
WALL = 0.5
OPEN = (2.2, 0.28, 2.68)  # half width, sill, head
fz = lambda f: 0 if f == 0 else LOBBY + (f - 1) * FH


def lit_rooms():
    p = os.path.join(ROOT, 'rooms/lit.json')
    return json.load(open(p)) if os.path.exists(p) else ['1D', '2A', '2E', '3B', '3D', '4C', '5A', '5E', '6C', '7B', '7D', '8E']


def snowcap(x0, x1, y0, y1, z, h, mat, seed=0.0):
    """Settled snow on a ledge: rounded edges and a slightly uneven top."""
    nx, ny = max(4, int((x1 - x0) * 9)), 7
    v = []
    for i in range(nx + 1):
        for j in range(ny + 1):
            u, t = i / nx, j / ny
            ex, ey = min(u, 1 - u) * (x1 - x0) / 0.07, min(t, 1.35 - t) * (y1 - y0) / 0.07
            round_ = math.sqrt(min(1, max(0, ex))) * math.sqrt(min(1, max(0, ey)))
            x, y = x0 + (x1 - x0) * u, y0 + (y1 - y0) * t
            n = noise.noise((x * 1.7 + seed, y * 3, z)) * 0.35 + noise.noise((x * 7, y * 9 + seed, z)) * 0.12
            v.append((x, y - 0.015 * round_ * (1 - t), z + h * round_ * (1 + n)))
    f = [(i * (ny + 1) + j, (i + 1) * (ny + 1) + j, (i + 1) * (ny + 1) + j + 1, i * (ny + 1) + j + 1) for i in range(nx) for j in range(ny)]
    return mesh('snow', v, f, mat, True)


def drape(x0, x1, z0, z1, y, mat, folds, depth=0.05, seed=0):
    n = max(12, int((x1 - x0) * 40)); v = []
    for i in range(n + 1):
        u = i / n; a = u * folds * 6.283 + 0.7 * math.sin(u * 9 + seed)
        for z, k in ((z1, 0.6), ((z0 + z1) / 2, 0.9), (z0, 1.15)):
            v.append((x0 + (x1 - x0) * u, y + depth * k * math.sin(a), z))
    return mesh('drape', v, [(i * 3 + j, i * 3 + 3 + j, i * 3 + 4 + j, i * 3 + 1 + j) for i in range(n) for j in range(2)], mat, True)


def glass():
    m = bpy.data.materials.new('pane'); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    fr, tr, gl, mx = n.new('ShaderNodeFresnel'), n.new('ShaderNodeBsdfTransparent'), n.new('ShaderNodeBsdfGlossy'), n.new('ShaderNodeMixShader')
    fr.inputs[0].default_value = 1.9; tr.inputs[0].default_value = (0.8, 0.86, 0.86, 1); gl.inputs['Roughness'].default_value = 0.04
    l.new(fr.outputs[0], mx.inputs[0]); l.new(tr.outputs[0], mx.inputs[1]); l.new(gl.outputs[0], mx.inputs[2]); l.new(mx.outputs[0], n['Material Output'].inputs[0])
    return m


def text(words, size, at, mat, depth=0.03, font='/System/Library/Fonts/Supplemental/Copperplate.ttc', spacing=1.15):
    c = bpy.data.curves.new(words, 'FONT'); c.body, c.size, c.extrude, c.align_x, c.space_character = words, size, depth, 'CENTER', spacing
    c.bevel_depth = 0.004
    if os.path.exists(font):
        c.font = bpy.data.fonts.load(font, check_existing=True)
    c.materials.append(mat)
    o = link(bpy.data.objects.new(words, c)); o.location, o.rotation_euler = at, (math.pi / 2, 0, 0)
    return o


def bulbs(pts, r, mat, name='bulb'):
    """Many small bulbs as one object."""
    v, f = [], []
    for p in pts:
        k = len(v)
        for a in range(6):
            v.append((p[0] + r * math.cos(a * 1.0472), p[1] - r * 0.4, p[2] + r * math.sin(a * 1.0472)))
        v.append((p[0], p[1] - r, p[2]))
        f += [(k + a, k + (a + 1) % 6, k + 6) for a in range(6)]
    return mesh(name, v, f, mat)


def build(cast=True):
    s = bpy.context.scene
    rng = np.random.default_rng(12)
    lit = lit_rooms()
    brick = scanned('red_brick_03', 1.9, sat=0.85, val=0.8, bump=1.3)
    stone = scanned('white_sandstone_blocks_02', 2.4, tint=(0.62, 0.57, 0.5), tint_amount=0.5, sat=0.5, val=0.75)
    trim = material('limestone', (0.36, 0.33, 0.28), 0.8)
    iron, bronze = material('iron', (0.012, 0.014, 0.016), 0.45, 0.6), material('bronze', (0.035, 0.026, 0.018), 0.4, 0.8)
    snow = scanned('snow_02', 2.2, sat=0.25, val=1.25, bump=0.8)
    p = snow.node_tree.nodes['Principled BSDF']; p.inputs['Subsurface Weight'].default_value, p.inputs['Subsurface Scale'].default_value = 0.15, 0.03
    plaster, dark = material('plaster', (0.32, 0.3, 0.25), 0.9), material('dark', (0.012, 0.011, 0.012), 0.9)
    gold = material('gold', (0.75, 0.5, 0.18), 0.3, 1.0)
    pane = glass()
    cloths = [material(f'cloth{i}', c, 0.95) for i, c in enumerate([(0.3, 0.27, 0.22), (0.2, 0.05, 0.05), (0.06, 0.1, 0.13), (0.34, 0.3, 0.24), (0.1, 0.13, 0.08), (0.28, 0.2, 0.1)])]
    warm, cool = kelvin(2900), (0.36, 0.55, 1.0)

    # --- light ---
    group('moon')
    s.world = bpy.data.worlds.new('sky'); s.world.use_nodes = True; s.world.lightgroup = 'moon'
    b = s.world.node_tree.nodes['Background']; b.inputs[0].default_value, b.inputs[1].default_value = (0.1, 0.17, 0.36, 1), 0.34
    sun = lamp('moon', (0, 0, 50), 0.75, cool, kind='SUN', rot=(math.radians(52), 0, math.radians(-38))); sun.data.angle = 0.12
    for g in ('street', 'stairs', 'timers', 'rooms'):
        group(g)

    # --- walls: brick piers and spandrels round every opening ---
    hw, sill, head = OPEN
    for f in range(1, 9):
        z = fz(f)
        for c in COLS:
            if c == 'stairs':
                continue
            x = X[c]
            box('spandrel', (2 * hw, WALL, sill + (FH - head)), (x, -WALL / 2, z - (FH - head)), brick, 0)
            box('lintel', (2 * hw + 0.3, 0.1, 0.24), (x, -WALL - 0.02, z + head), trim, 0.012)
            box('key', (0.3, 0.16, 0.32), (x, -WALL - 0.03, z + head - 0.02), trim, 0.015)
            box('sill', (2 * hw + 0.36, 0.3, 0.11), (x, -WALL - 0.02, z + sill - 0.11), trim, 0.012)
            snowcap(x - hw - 0.17, x + hw + 0.17, -WALL - 0.17, -WALL + 0.2, z + sill, 0.055 + 0.03 * rng.random(), snow, f * 3.1 + x)
    edges = [-WIDTH / 2] + [e for c in COLS for e in ((X[c] - (1.25 if c == 'stairs' else hw)), (X[c] + (1.25 if c == 'stairs' else hw)))] + [WIDTH / 2]
    for a, b_ in zip(edges[::2], edges[1::2]):
        box('pier', (b_ - a, WALL, TOP - LOBBY + 0.6), ((a + b_) / 2, -WALL / 2, LOBBY - 0.6 + 0.0), brick, 0)
        w = min(0.62, (b_ - a) * 0.72)
        box('pilaster', (w, 0.13, TOP - LOBBY - 0.4), ((a + b_) / 2, -WALL - 0.065, LOBBY + 0.35), brick, 0.01)
        for z in (LOBBY + 0.12, TOP - 0.45):
            box('capital', (w + 0.16, 0.24, 0.34), ((a + b_) / 2, -WALL - 0.1, z), trim, 0.02)
    # Cornice, parapet, roof
    box('band', (WIDTH, 0.62, 0.42), (0, -WALL - 0.1, LOBBY - 0.42), trim, 0.03)
    snowcap(-WIDTH / 2, WIDTH / 2, -WALL - 0.4, -WALL + 0.1, LOBBY, 0.1, snow, 4)
    for i, (d, h) in enumerate(((0.5, 0.3), (0.95, 0.22), (1.3, 0.2))):
        box('cornice', (WIDTH + d * 0.8, WALL + d, h), (0, -(WALL + d) / 2 + 0.0, TOP + 0.05 + (0, 0.3, 0.52)[i]), trim, 0.03)
    for i in range(64):
        box('bracket', (0.17, 0.62, 0.34), (-WIDTH / 2 + 0.25 + i * (WIDTH - 0.5) / 63, -WALL - 0.33, TOP + 0.02), trim, 0.02)
    snowcap(-WIDTH / 2 - 0.5, WIDTH / 2 + 0.5, -WALL - 1.28, -0.1, TOP + 0.77, 0.2, snow, 8)
    box('parapet', (WIDTH, 0.35, 0.95), (0, 0.1, TOP + 0.7), brick, 0)
    snowcap(-WIDTH / 2, WIDTH / 2, -0.1, 0.32, TOP + 1.65, 0.16, snow, 11)
    box('roof', (WIDTH, 14, 0.3), (0, 7, TOP + 0.4), dark, 0)
    # Water tower and chimneys
    tx, ty, tz = 8.6, 5.5, TOP + 0.7
    wood = material('barrel', (0.085, 0.05, 0.03), 0.9)
    for dx in (-1, 1):
        for dy in (-1, 1):
            tube('leg', [(tx + dx * 1.15, ty + dy * 1.15, tz), (tx + dx * 0.95, ty + dy * 0.95, tz + 2.6)], 0.07, iron)
    tube('brace', [(tx - 1.1, ty - 1.1, tz + 0.3), (tx + 1, ty - 1, tz + 2.4)], 0.03, iron); tube('brace', [(tx + 1.1, ty - 1.1, tz + 0.3), (tx - 1, ty - 1, tz + 2.4)], 0.03, iron)
    lathe('tank', [(0, 2.6), (1.5, 2.6), (1.5, 5.3), (1.6, 5.3)], (tx, ty, tz), wood, 40)
    for h in (2.9, 3.5, 4.1, 4.8):
        lathe('hoop', [(1.51, h), (1.54, h + 0.02), (1.51, h + 0.05)], (tx, ty, tz), iron, 40)
    lathe('tank roof', [(1.72, 5.25), (1.2, 5.75), (0.06, 6.5), (0, 6.5)], (tx, ty, tz), snow, 40)
    for cx, h in ((-10.5, 2.4), (-3.2, 1.7), (13.4, 2.1)):
        box('chimney', (1.3, 0.8, h), (cx, 3.4, TOP + 0.7), brick, 0.01); snowcap(cx - 0.72, cx + 0.72, 2.95, 3.85, TOP + 0.7 + h, 0.15, snow, cx)

    # --- windows ---
    for f in range(1, 9):
        z = fz(f)
        for c in 'ABCDE':
            x, ident = X[c], f'{f}{c}'
            for mx, w in ((-hw + 0.035, 0.07), (-0.74, 0.045), (0.74, 0.045), (hw - 0.035, 0.07)):
                box('mullion', (w, 0.07, head - sill), (x + mx, -0.3, z + sill), bronze, 0.004)
            for mz, h in ((sill, 0.07), (2.08, 0.045), (head - 0.07, 0.07)):
                box('rail', (2 * hw, 0.07, h), (x, -0.3, z + mz), bronze, 0.004)
            if ident in lit:
                lamp('rooms', (x, 0.02, z + 1.5), 70, warm, kind='AREA', size=(4.0, 2.1), rot=(-math.pi / 2, 0, 0)).visible_camera = False
                if cast:  # stills borrow a finished room, only to judge the street
                    preview(x, z)
                continue
            box('back', (W, 0.05, 2.9), (x, 1.3, z), dark, 0)
            mesh('glass', [(x - hw, -0.29, z + sill), (x + hw, -0.29, z + sill), (x + hw, -0.29, z + head), (x - hw, -0.29, z + head)], [(0, 1, 2, 3)], pane)
            k, cl = rng.random(), cloths[rng.integers(len(cloths))]
            if k < 0.55:
                g = rng.uniform(0.0, 0.5)
                drape(x - hw - 0.1, x - g / 2, z + 0.05, z + 2.8, 0.05, cl, 13, seed=f); drape(x + g / 2, x + hw + 0.1, z + 0.05, z + 2.8, 0.05, cl, 13, seed=f + 3)
            else:
                drop = rng.uniform(0.6, 2.2)
                for i in range(int(drop / 0.05)):
                    box('slat', (2 * hw + 0.1, 0.045, 0.004), (x, -0.1, z + head - i * 0.05), cloths[0], 0, (0.5, 0, 0))
                if k > 0.8:
                    drape(x - hw - 0.1, x - 1.3, z + 0.05, z + 2.8, 0.1, cl, 6); drape(x + 1.3, x + hw + 0.1, z + 0.05, z + 2.8, 0.1, cl, 6)
            if rng.random() < 0.16:  # a lamp left on a timer behind closed curtains
                lamp('timers', (x + rng.uniform(-1, 1), 0.7, z + 1.4), 30, warm, 0.12)
    # Wreaths, and two strings of bulbs that die with the mains
    green, red = material('fir', (0.02, 0.06, 0.025), 0.9), material('ribbon', (0.35, 0.012, 0.012), 0.5)
    for ident in ('2B', '4D', '5B', '7E', '1A'):
        f, c = int(ident[0]), ident[1]; x, z = X[c], fz(f) + 2.0
        v, fa = [], []
        for i in range(900):
            a = rng.uniform(0, 6.283); r = 0.3 + rng.normal(0, 0.045); d = Vector((math.cos(a + 1.2) + rng.normal(0, 0.5), rng.normal(-0.4, 0.5), math.sin(a + 1.2) + rng.normal(0, 0.5))).normalized() * 0.075
            q = Vector((x + r * math.cos(a), -0.42 + rng.normal(0, 0.03), z + r * math.sin(a))); t = d.cross(Vector((0, 1, 0))).normalized() * 0.006
            k = len(v); v += [q - t, q + t, q + d]; fa.append((k, k + 1, k + 2))
        mesh('wreath', v, fa, green); box('bow', (0.2, 0.05, 0.1), (x, -0.48, z - 0.36), red, 0.03)
    fairy = glow('fairy', (1.0, 0.55, 0.22), 26)
    pts = [(-WIDTH / 2 + 0.3 + i * 0.3, -WALL - 0.46, LOBBY - 0.5 - 0.1 * abs(math.sin(i * 0.3 / 1.6 * math.pi / 2))) for i in range(int((WIDTH - 0.6) / 0.3))]
    bulbs(pts, 0.035, fairy).lightgroup = 'street'
    for i in range(0, len(pts), 13):
        lamp('street', (pts[i][0], -WALL - 0.7, LOBBY - 0.65), 7, kelvin(2500), 0.3)

    stairwell(plaster, iron, stone, pane, bronze, trim)
    ground_floor(stone, trim, bronze, pane, gold, iron, snow, dark, rng)
    outside(snow, iron, rng)
    city(rng, snow, iron)
    camera(**CAMERA)


def preview(x, z):
    m = bpy.data.materials.get('preview')
    if not m:
        m = bpy.data.materials.new('preview'); m.use_nodes = True
        n, l = m.node_tree.nodes, m.node_tree.links
        t, e = n.new('ShaderNodeTexImage'), n.new('ShaderNodeEmission'); t.image = bpy.data.images.load(os.path.join(ROOT, 'shots/3B-reader.png'), check_existing=True)
        e.inputs[1].default_value = 0.8; l.new(t.outputs[0], e.inputs[0]); l.new(e.outputs[0], n['Material Output'].inputs[0])
    o = mesh('preview', [(x - 2.6, 0.3, z), (x + 2.6, 0.3, z), (x + 2.6, 0.3, z + 2.9), (x - 2.6, 0.3, z + 2.9)], [(0, 1, 2, 3)], m)
    uv = o.data.uv_layers.new()
    for i, c in enumerate(((0.01, 0.1), (0.99, 0.1), (0.99, 0.98), (0.01, 0.98))):
        uv.data[i].uv = c


def stairwell(plaster, iron, stone, pane, bronze, trim):
    x, hw = X['stairs'], 1.25
    tread = material('tread', (0.2, 0.17, 0.14), 0.7)
    for sx in (-1, 1):
        box('stair wall', (0.1, 6.4, TOP), (x + sx * (STAIR / 2 + 0.02), 3.2, 0), plaster, 0)
    box('stair back', (STAIR, 0.1, TOP), (x, 6.35, 0), plaster, 0)
    box('stair top', (STAIR, 6.4, 0.1), (x, 3.2, TOP - 0.1), plaster, 0)
    box('head', (2 * hw + 0.5, WALL + 0.12, 0.6), (x, -WALL / 2 - 0.06, TOP - 0.6), trim, 0.03)
    box('foot', (2 * hw, WALL, 0.6), (x, -WALL / 2, LOBBY - 0.2), trim, 0.02)
    for bx in (-hw + 0.05, -0.42, 0.42, hw - 0.05):
        box('bar', (0.06, 0.09, TOP - LOBBY - 0.9), (x + bx, -0.25, LOBBY + 0.4), bronze, 0.005)
    for i in range(int((TOP - LOBBY - 1) / 1.1) + 1):
        box('bar', (2 * hw, 0.08, 0.045), (x, -0.25, LOBBY + 0.4 + i * 1.1), bronze, 0.005)
    mesh('stair glass', [(x - hw, -0.24, LOBBY), (x + hw, -0.24, LOBBY), (x + hw, -0.24, TOP), (x - hw, -0.24, TOP)], [(0, 1, 2, 3)], pane)
    dx = STAIR / 2 - 0.55
    for f in range(0, 8):
        z0, z1 = fz(f), fz(f + 1); mid = (z0 + z1) / 2
        for side, a, b_, ya, yb in ((1, z0, mid, 4.5, 0.95), (-1, mid, z1, 0.95, 4.5)):
            n = 11
            for i in range(n):
                y = ya + (yb - ya) * (i + 0.5) / n; z = a + (b_ - a) * (i + 1) / n
                box('step', (1.05, abs(yb - ya) / n + 0.03, 0.16), (x + side * dx, y, z - 0.16), tread, 0.006)
            tube('handrail', [(x + side * (dx - 0.52), ya, a + 0.95), (x + side * (dx - 0.52), yb, b_ + 0.95)], 0.022, iron)
            for i in range(9):
                k = (i + 0.5) / 9; y, z = ya + (yb - ya) * k, a + (b_ - a) * k
                tube('spindle', [(x + side * (dx - 0.52), y, z), (x + side * (dx - 0.52), y, z + 0.95)], 0.009, iron)
        box('half landing', (STAIR - 0.1, 0.9, 0.14), (x, 0.5, mid - 0.14), tread, 0.01)
        box('landing', (STAIR - 0.1, 1.8, 0.14), (x, 5.4, z1 - 0.14), tread, 0.01)
        lathe('globe', [(0, -0.13), (0.09, -0.09), (0.13, 0), (0.09, 0.09), (0, 0.13)], (x, 5.2, z1 + 2.35), glow('globe', (1.0, 0.72, 0.42), 9), 20).lightgroup = 'stairs'
        lamp('stairs', (x, 4.9, z1 + 2.2), 42, kelvin(3300), 0.13)


def ground_floor(stone, trim, bronze, pane, gold, iron, snow, dark, rng):
    warm = kelvin(2800)
    paint = [material('shop green', (0.012, 0.05, 0.038), 0.4), material('shop red', (0.09, 0.012, 0.014), 0.4), material('shop blue', (0.014, 0.028, 0.06), 0.4)]
    wood, back = material('shop wood', (0.1, 0.05, 0.025), 0.6), material('shop back', (0.24, 0.15, 0.08), 0.85)
    shops = {'A': ('MARLOW & DAUGHTER', 'books', paint[0]), 'B': ('BOOKS', 'books', paint[0]), 'C': ('KESTREL CLOCKS', 'clocks', paint[2]), 'D': ('POLLY GREENE', 'plants', paint[1]), 'E': ('FLOWERS', 'plants', paint[1])}
    hw, top = 2.25, 3.1
    edges = [-WIDTH / 2] + [e for c in COLS for e in ((X[c] - (1.45 if c == 'stairs' else hw)), (X[c] + (1.45 if c == 'stairs' else hw)))] + [WIDTH / 2]
    for a, b in zip(edges[::2], edges[1::2]):
        box('base pier', (b - a, WALL + 0.15, LOBBY - 0.4), ((a + b) / 2, -(WALL + 0.15) / 2, 0), stone, 0.02)
        box('plinth', (b - a + 0.1, WALL + 0.27, 0.5), ((a + b) / 2, -(WALL + 0.27) / 2, 0), trim, 0.02)
    for c, (name, kind, col) in shops.items():
        x = X[c]
        box('fascia', (2 * hw, 0.5, 0.62), (x, -0.4, top), col, 0.015); box('fascia cap', (2 * hw + 0.1, 0.66, 0.08), (x, -0.42, top + 0.62), col, 0.01)
        text(name, 0.3, (x, -0.655, top + 0.21), gold, 0.012)
        box('stall', (2 * hw, 0.4, 0.55), (x, -0.35, 0), col, 0.015)
        for mx in (-hw + 0.05, -0.72, 0.72, hw - 0.05):
            box('shop bar', (0.08, 0.1, top - 0.55), (x + mx, -0.42, 0.55), col, 0.008)
        mesh('shop glass', [(x - hw, -0.4, 0.55), (x + hw, -0.4, 0.55), (x + hw, -0.4, top), (x - hw, -0.4, top)], [(0, 1, 2, 3)], pane)
        box('shop back', (2 * hw + 0.3, 0.05, 3.5), (x, 1.9, 0), back, 0); box('shop floor', (2 * hw + 0.3, 2.2, 0.5), (x, 0.85, 0), wood, 0.01)
        box('shop ceiling', (2 * hw + 0.3, 2.2, 0.05), (x, 0.85, 3.45), dark, 0)
        for i in range(3):
            lamp('timers', (x - 1.4 + i * 1.4, 0.5, 2.95), 16, warm, 0.06)
        if kind == 'books':
            for sh in range(4):
                box('shelf', (4.3, 0.3, 0.03), (x, 1.68, 0.75 + sh * 0.6), wood, 0.003)
                for i in range(9):
                    place('book_encyclopedia_set_01', (x - 1.95 + i * 0.48, 1.68, 0.78 + sh * 0.6), 0, height=0.3 + 0.06 * rng.random())
            for i in range(5):
                box('pile', (0.3, 0.22, 0.05 * (2 + i % 3)), (x - 1.7 + i * 0.85, 0.1, 0.5), [paint[1], paint[2], wood][i % 3], 0.01, (0, 0, rng.uniform(-0.4, 0.4)))
        elif kind == 'clocks':
            for i in range(9):
                place('wall_clock', (x - 1.8 + (i % 5) * 0.9, 1.8, 1.1 + (i // 5) * 0.85), 0, height=0.42 + 0.18 * rng.random())
            for i in range(4):
                place('mantel_clock_01', (x - 1.5 + i, 0.3, 0.5), rng.uniform(-0.3, 0.3), height=0.38)
        else:
            for i in range(8):
                a = ['anthurium_botany_01', 'calathea_orbifolia_01', 'potted_plant_01', 'potted_plant_04', 'fern_02'][i % 5]
                place(a, (x - 1.8 + (i % 4) * 1.2, 0.2 + 0.9 * (i // 4), 0.5 + 0.35 * (i // 4)), rng.uniform(0, 6), height=0.75 + 0.35 * rng.random(), pick=0 if a in ('fern_02',) else None)
    # The front door, under a canopy
    x = X['stairs']
    marble, rug = material('lobby floor', (0.42, 0.38, 0.32), 0.25), material('runner', (0.22, 0.02, 0.025), 0.9)
    wallm = material('lobby wall', (0.26, 0.13, 0.06), 0.45)
    box('lobby floor', (3.4, 6.4, 0.06), (x, 3.0, 0), marble, 0); box('runner', (1.3, 6, 0.012), (x, 2.9, 0.06), rug, 0)
    box('lobby back', (3.4, 0.06, 4), (x, 6.2, 0), wallm, 0)
    for sx in (-1, 1):
        box('door jamb', (0.14, 0.2, 3.3), (x + sx * 1.38, -0.3, 0), bronze, 0.01); box('door stile', (0.09, 0.07, 2.45), (x + sx * 0.05, -0.3, 0.05), bronze, 0.006)
        tube('pull', [(x + sx * 0.16, -0.38, 0.95), (x + sx * 0.16, -0.38, 1.45)], 0.018, gold)
    box('door transom', (2.8, 0.12, 0.1), (x, -0.3, 2.5), bronze, 0.01); box('door head', (2.9, WALL + 0.15, 0.7), (x, -0.33, 3.3), stone, 0.02)
    lamp('stairs', (x, 2.2, 3.3), 60, warm, 0.2)
    lathe('lobby lamp', [(0, 0), (0.2, 0.04), (0.26, 0.18), (0.2, 0.3), (0, 0.32)], (x, 2.4, 3.2), glow('lobby', (1.0, 0.68, 0.36), 7), 24).lightgroup = 'stairs'
    box('canopy', (3.7, 2.3, 0.34), (x, -1.75, 3.0), paint[0], 0.03); box('canopy trim', (3.78, 2.34, 0.05), (x, -1.77, 3.0), gold, 0.008)
    snowcap(x - 1.88, x + 1.88, -2.93, -0.6, 3.34, 0.17, snow, 2)
    text('THE ALDERNEY', 0.3, (x, -2.915, 3.07), gold, 0.012)
    bulb = glow('canopy bulb', (1.0, 0.62, 0.28), 30)
    bulbs([(x - 1.6 + i * 0.4, -2.6 + j * 0.6, 2.98) for i in range(9) for j in range(4)], 0.04, bulb).lightgroup = 'street'
    lamp('street', (x, -1.8, 2.85), 75, warm, 0.5)
    for sx in (-1, 1):
        tube('post', [(x + sx * 1.72, -2.75, 0), (x + sx * 1.72, -2.75, 3.0)], 0.045, gold)


def outside(snow, iron, rng):
    """Pavement, road, parked cars and lamps, under one continuous blanket of snow."""
    nx, ny = 460, 400
    xs, ys = np.linspace(-46, 46, nx), np.linspace(-45, -0.3, ny)  # far enough towards us to fill a tall phone picture
    v = []
    for y in ys:
        for x in xs:
            road = 1 / (1 + math.exp((y + 6.0) * 9)) * 1 / (1 + math.exp((-16.5 - y) * 9))
            z = 0.1 - 0.16 * road + 0.045 * noise.noise((x * 0.5, y * 0.8, 0)) + 0.018 * noise.noise((x * 2.4, y * 2.4, 3))
            for track in (-9.3, -10.9, -12.6, -14.2):
                d = abs(y - track - 0.12 * math.sin(x * 0.11 + track))
                z -= 0.05 * math.exp(-(d / 0.14) ** 2) - 0.022 * math.exp(-((d - 0.25) / 0.09) ** 2)
            path = math.exp(-((y + 2.9 + 0.25 * math.sin(x * 0.3)) / 0.75) ** 2) + (math.exp(-(x - X['stairs']) ** 2 / 1.5) if y > -5.6 else 0)
            z -= min(1, path) * (0.045 + 0.03 * noise.noise((x * 5, y * 5, 7)))
            z += 0.1 * math.exp(-((y + 5.85) / 0.3) ** 2) + 0.12 * math.exp(-((y + 0.75) / 0.25) ** 2) * (0 if abs(x - X['stairs']) < 1.5 else 1)
            v.append((x, y, z))
    f = [(j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i) for j in range(ny - 1) for i in range(nx - 1)]
    mesh('ground', v, f, snow, True)
    for x, t in ((-13.6, 0.02), (9.4, 3.13), (-24, 0.01), (22, 0.0)):
        car = place('covered_car', (x, -7.4, -0.05), math.pi / 2 + t, scale=1.0)
        L = max((o.matrix_world @ Vector(c)).x for o in car for c in o.bound_box) - x
        H = max((o.matrix_world @ Vector(c)).z for o in car for c in o.bound_box)
        # Snow settles on whatever faces up
        src = [o for o in car if o.type == 'MESH']
        dg = bpy.context.evaluated_depsgraph_get(); n = 44; m_ = 22; vv, ok = [], []
        from mathutils.bvhtree import BVHTree
        verts, faces = [], []
        for o in src:
            k = len(verts); verts += [o.matrix_world @ q.co for q in o.data.vertices]; faces += [tuple(k + i for i in p.vertices) for p in o.data.polygons]
        tree = BVHTree.FromPolygons(verts, faces)
        for i in range(n + 1):
            for j in range(m_ + 1):
                px, py = x - L + 2 * L * i / n, -7.4 - 1.0 + 2.0 * j / m_
                hit = tree.ray_cast(Vector((px, py, 4)), Vector((0, 0, -1)))
                up = hit[1] is not None and abs(hit[1].z) > 0.62
                ok.append(up); vv.append((px, py, (hit[0].z if up else 0.3) + 0.075 + 0.03 * noise.noise((px * 3, py * 3, x))))
        w_ = m_ + 1
        ff = [(i * w_ + j, (i + 1) * w_ + j, (i + 1) * w_ + j + 1, i * w_ + j + 1) for i in range(n) for j in range(m_)]
        mesh('car snow', vv, [q for q in ff if all(ok[t] for t in q)], snow, True).modifiers.new('t', 'SOLIDIFY').thickness = 0.07
    for x in (-19, -8.2, 6.8, 18.5):
        place('street_lamp_01', (x, -5.3, 0.08), 0 if x < 0 else math.pi, height=4.6)
        # Just below the lantern, so its frame doesn't swallow the light
        lamp('street', (x, -5.3, 3.75), 620, kelvin(2350), 0.18)
        lathe('flame', [(0, -0.11), (0.08, -0.05), (0.09, 0.05), (0, 0.13)], (x, -5.3, 4.2), glow('flame', (1.0, 0.58, 0.24), 40), 16).lightgroup = 'street'
    place('fire_hydrant', (3.4, -5.0, 0.05), 0.4, height=0.85, pick=0); lathe('hat', [(0.17, 0), (0.15, 0.07), (0, 0.12)], (3.4, -5.0, 0.86), snow, 20)


def city(rng, snow, iron):
    """Neighbours on both sides, and roofs and faint windows behind."""
    panes = [glow('far window', (1.0, 0.42, 0.12), 0.55), glow('far window dim', (1.0, 0.5, 0.2), 0.16)]
    dark, trim = material('far glass', (0.01, 0.014, 0.02), 0.12), material('far trim', (0.2, 0.18, 0.16), 0.9)
    for x0, x1, h, tex in ((-WIDTH / 2 - 17, -WIDTH / 2 - 0.4, 23.5, 'dark_brick_wall'), (WIDTH / 2 + 0.4, WIDTH / 2 + 17, 26.8, 'brick_wall_006')):
        wall = scanned(tex, 1.25, sat=0.7, val=0.65)
        box('neighbour', (x1 - x0, 12, h), ((x0 + x1) / 2, 6.0, 0), wall, 0)
        box('neighbour cornice', (x1 - x0, 0.8, 0.5), ((x0 + x1) / 2, -0.1, h), trim, 0.04); snowcap(x0, x1, -0.6, 0.4, h + 0.5, 0.2, snow, x0)
        box('neighbour base', (x1 - x0, 0.3, 3.6), ((x0 + x1) / 2, -0.12, 0), trim, 0.03)
        n = 6; step = (x1 - x0) / n
        for r in range(int((h - 5) / 3.2)):
            for i in range(n):
                cx, z = x0 + (i + 0.5) * step, 4.7 + r * 3.2; on = rng.random()
                m = panes[0] if on < 0.09 else panes[1] if on < 0.2 else dark
                o = box('neighbour window', (1.25, 0.06, 1.9), (cx, -0.02, z), m, 0)
                if m is not dark:
                    o.lightgroup = 'street'
                box('neighbour sill', (1.5, 0.22, 0.1), (cx, -0.08, z - 0.1), trim, 0.01); snowcap(cx - 0.75, cx + 0.75, -0.19, 0.0, z, 0.06, snow, cx + z)
                box('neighbour bar', (0.05, 0.04, 1.9), (cx, -0.06, z), trim, 0); box('neighbour bar', (1.25, 0.04, 0.05), (cx, -0.06, z + 0.95), trim, 0)
    # Streets run on past the edges of the picture
    for x0, x1, h, y0 in ((-WIDTH / 2 - 42, -WIDTH / 2 - 17.4, 17.5, 0.0), (WIDTH / 2 + 17.4, WIDTH / 2 + 42, 20.5, 0.0)):
        wall = scanned('brick_wall_006' if x0 < 0 else 'dark_brick_wall', 1.25, sat=0.5, val=0.6)
        box('end house', (x1 - x0, 12, h), ((x0 + x1) / 2, 6.0, 0), wall, 0); box('end cornice', (x1 - x0, 0.7, 0.45), ((x0 + x1) / 2, -0.1, h), trim, 0.03); snowcap(x0, x1, -0.5, 0.4, h + 0.45, 0.2, snow, x0)
        box('end base', (x1 - x0, 0.3, 3.4), ((x0 + x1) / 2, -0.12, 0), trim, 0.03)
        for r in range(int((h - 5) / 3.2)):
            for i in range(9):
                cx, z = x0 + (i + 0.5) * (x1 - x0) / 9, 4.7 + r * 3.2; m = panes[int(rng.random() * 2)] if rng.random() < 0.16 else dark
                o = box('end window', (1.2, 0.06, 1.9), (cx, -0.02, z), m, 0)
                if m is not dark:
                    o.lightgroup = 'street'
                box('end sill', (1.45, 0.22, 0.1), (cx, -0.08, z - 0.1), trim, 0.01); snowcap(cx - 0.72, cx + 0.72, -0.19, 0, z, 0.06, snow, cx + z)
                box('end bar', (0.05, 0.04, 1.9), (cx, -0.06, z), trim, 0); box('end bar', (1.2, 0.04, 0.05), (cx, -0.06, z + 0.95), trim, 0)
    for x0, x1 in ((-WIDTH / 2 - 17, -WIDTH / 2 - 0.4), (WIDTH / 2 + 0.4, WIDTH / 2 + 17)):  # stoops and doors next door
        for i in range(3):
            cx = x0 + (i + 0.5) * (x1 - x0) / 3
            box('next door', (1.1, 0.1, 2.3), (cx, -0.3, 0.6), material('next door', [(0.05, 0.015, 0.012), (0.012, 0.03, 0.05), (0.02, 0.04, 0.02)][i], 0.4), 0.01)
            box('door hood', (1.6, 0.6, 0.16), (cx, -0.5, 3.0), trim, 0.02); snowcap(cx - 0.8, cx + 0.8, -0.8, -0.2, 3.16, 0.12, snow, cx)
            for k in range(3):
                box('stoop', (1.7, 0.95 - k * 0.3, 0.2), (cx, -0.3 - (0.95 - k * 0.3) / 2, k * 0.2), trim, 0.01)
            for sx in (-1.75, 1.75):
                box('low window', (1.0, 0.08, 1.7), (cx + sx, -0.26, 1.1), dark, 0); box('low sill', (1.2, 0.2, 0.1), (cx + sx, -0.33, 1.0), trim, 0.01); snowcap(cx + sx - 0.6, cx + sx + 0.6, -0.42, -0.24, 1.1, 0.06, snow, cx + sx)
    far = material('far wall', (0.1, 0.1, 0.12), 0.95)
    spots = []
    for i in range(26):
        x, y, w, h = -62 + i * 5 + rng.uniform(-1, 1), rng.uniform(34, 62), rng.uniform(5, 9), rng.uniform(26, 50)
        box('far block', (w, 8, h), (x, y, 0), far, 0); snowcap(x - w / 2, x + w / 2, y - 4, y, h, 0.4, snow, i)
        if h > 32:  # stepped tops, as old towers have
            box('far step', (w * 0.62, 6, 4.5), (x, y + 0.5, h), far, 0); snowcap(x - w * 0.31, x + w * 0.31, y - 2.5, y + 1, h + 4.5, 0.35, snow, i + 40)
            tube('mast', [(x, y, h + 4.5), (x, y, h + 9)], 0.09, iron)
        for z in np.arange(20, h - 1.5, 2.6):
            for k in np.arange(-w / 2 + 0.8, w / 2 - 0.4, 1.5):
                if rng.random() < 0.1:
                    spots.append((x + k, y - 4.05, z))
    v = [q for p in spots for q in ((p[0], p[1], p[2]), (p[0] + 0.7, p[1], p[2]), (p[0] + 0.7, p[1], p[2] + 1.1), (p[0], p[1], p[2] + 1.1))]
    city_glow = glow('city', (1.0, 0.45, 0.15), 0.3)
    mesh('far windows', v, [(i, i + 1, i + 2, i + 3) for i in range(0, len(v), 4)], city_glow).lightgroup = 'moon'
    # Low cloud lit from below by the city
    m = bpy.data.materials.new('cloud'); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    co, sep, mr, no, mixc, e = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeSeparateXYZ'), n.new('ShaderNodeMapRange'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeMix'), n.new('ShaderNodeEmission')
    l.new(co.outputs['Object'], sep.inputs[0]); l.new(sep.outputs['Z'], mr.inputs['Value']); mr.inputs['From Min'].default_value, mr.inputs['From Max'].default_value = 20, 75
    mixc.data_type = 'RGBA'; mixc.inputs['A'].default_value, mixc.inputs['B'].default_value = (0.075, 0.06, 0.075, 1), (0.012, 0.02, 0.045, 1)
    no.inputs['Scale'].default_value, no.inputs['Detail'].default_value = 0.035, 6
    ad = n.new('ShaderNodeMath'); ad.operation = 'MULTIPLY_ADD'; l.new(no.outputs[0], ad.inputs[0]); ad.inputs[1].default_value = 0.7; l.new(mr.outputs[0], ad.inputs[2])
    sb = n.new('ShaderNodeMath'); sb.operation = 'SUBTRACT'; l.new(ad.outputs[0], sb.inputs[0]); sb.inputs[1].default_value = 0.35; sb.use_clamp = True
    l.new(co.outputs['Object'], no.inputs['Vector']); l.new(sb.outputs[0], mixc.inputs['Factor']); l.new(mixc.outputs['Result'], e.inputs[0]); e.inputs[1].default_value = 0.26
    l.new(e.outputs[0], n['Material Output'].inputs[0])
    mesh('cloud', [(-140, 78, -5), (140, 78, -5), (140, 78, 110), (-140, 78, 110)], [(0, 1, 2, 3)], m).lightgroup = 'moon'
