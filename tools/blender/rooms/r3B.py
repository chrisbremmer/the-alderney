"""3B: too many plants. No space left for a Christmas tree, so the big pachira is wearing the lights."""
import math, random
from lib import *
from kit import *
import people

CAMERA = dict(at=(0.25, -4.7, 1.62), look=(-0.02, 2.2, 1.2), lens=33)


def build(cast=True):
    # People first: their clothes settle by simulation, which is quicker in an empty scene
    if cast:
        people.person(people.wren(), 'read', at=(-1.06, 3.6, 0.045), turn=0.06)
    trim = shell()
    door(trim)
    cream, sage, ink = (material('glaze', c, 0.18, Coat_Weight=0.6) for c in ((0.72, 0.62, 0.44), (0.16, 0.27, 0.2), (0.025, 0.06, 0.09)))

    # Rug, sofa, table, chair
    def kilim(x, y, np):
        X, Y = x * 2.4, y * 1.65
        n = np.random.default_rng(4).random(x.shape)
        yarn = 0.72 + 0.2 * n + 0.13 * np.sin(Y * 900) + 0.1 * np.sin(X * 60 + np.sin(Y * 9) * 2)
        red, cream, teal, gold, dark = (np.array(c) for c in ((0.33, 0.045, 0.025), (0.62, 0.47, 0.29), (0.03, 0.13, 0.12), (0.55, 0.26, 0.05), (0.05, 0.02, 0.02)))
        c = np.ones(x.shape + (3,)) * red
        step = lambda v: np.floor(v * 90) / 90  # stepped edges, as weaving makes them
        dx, dy = np.abs((X + 0.0) % 0.6 - 0.3), np.abs(Y - 0.825)
        d = step(dx) * 1.0 + step(np.abs(dy - 0.0)) * 0.62
        for r, col in ((0.29, dark), (0.265, gold), (0.21, teal), (0.13, cream), (0.07, red)):
            c[d < r] = col
        edge = np.minimum(np.minimum(X, 2.4 - X), np.minimum(Y, 1.65 - Y))
        tri = step(np.abs((X + Y) % 0.12 - 0.06))
        c[edge < 0.24] = dark; c[edge < 0.22] = cream
        c[(edge < 0.2) & (edge > 0.06) & (tri + (edge - 0.06) * 0.42 < 0.062)] = teal
        c[edge < 0.05] = red; c[edge < 0.02] = dark
        return [c[..., i] * yarn for i in range(3)]
    m, _ = painted('kilim', 2.4, 1.65, kilim, 0.95, 260)
    v, f, nx, ny = [], [], 120, 84
    for j in range(ny + 1):
        for i in range(nx + 1):
            x, y = (i / nx - 0.5) * 2.4, (j / ny - 0.5) * 1.65
            v.append((x + 0.006 * math.sin(y * 9), y + 0.007 * math.sin(x * 7), 0.012 + 0.004 * math.sin(x * 5 + y * 3) * math.sin(y * 6) + 0.0015 * R.random()))
    for j in range(ny):
        f += [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for i in range(nx)]
    o = mesh('rug', v, f, m, True)
    o.location, o.rotation_euler = (-0.72, 2.1, 0), (0, 0, 0.035)
    wool = material('fringe', (0.6, 0.47, 0.3), 0.95)
    for s in (-1, 1):
        for i in range(95):
            y = (i / 94 - 0.5) * 1.62
            q = tube('fringe', [(s * 1.2, y, 0.011), (s * 1.235, y + R.uniform(-0.008, 0.008), 0.008), (s * (1.27 + R.uniform(-0.01, 0.01)), y + R.uniform(-0.014, 0.014), 0.004)], 0.0024, wool)
            q.location, q.rotation_euler = (-0.72, 2.1, 0), (0, 0, 0.035)
    sofa = place('Sofa_01', (-1.0, 3.72, 0), 0.0, 1.13)[0]
    place('throw_pillows_01', (-1.52, 3.62, 0.47), 0.25, 0.72, pick=1)
    place('modern_coffee_table_01', (-0.85, 2.2, 0.015), math.pi / 2, 0.86)
    place('mid_century_lounge_chair', (1.6, 2.27, 0), -1.0, 0.84)
    knit = scanned('caban', 0.35, tint=(0.62, 0.36, 0.12), sat=0.75)
    v, f, nx, ny = [], [], 40, 60
    for j in range(ny + 1):  # a throw over the arm of the sofa
        s = j / ny * 1.25
        for i in range(nx + 1):
            x = i / nx * 0.46
            y, z = (0.0, 0.0)
            if s < 0.45: y, z = -0.36 + 0.0 * s, 0.24 + s
            else: y, z = -0.36 + (s - 0.45), 0.69 - 0.12 * (s - 0.45)
            v.append((x + 0.008 * math.sin(j * 0.5), y + 0.012 * math.sin(i * 0.9) * (1 if s < 0.45 else 0.2), z + 0.006 * math.sin(i * 0.7 + j * 0.2)))
    for j in range(ny):
        f += [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for i in range(nx)]
    t = mesh('throw', v, f, knit, True)
    t.location = (-0.66, 3.69, -0.15)
    w = t.modifiers.new('rest on sofa', 'SHRINKWRAP')
    w.target, w.wrap_mode, w.offset = sofa, 'OUTSIDE', 0.012
    t.modifiers.new('soften', 'SMOOTH').iterations = 6
    t.modifiers.new('t', 'SOLIDIFY').thickness = 0.01

    # A reading corner, and pots along the sill
    floor_lamp('lamp', 1.98, 2.64, 70, 2900, 1.52, (0.8, 0.5, 0.26))
    box('sill board', (1.15, 0.2, 0.028), (1.12, 0.16, 0.27), scanned('herringbone_parquet', 3.0, tint=(0.5, 0.32, 0.2)), 0.004)
    for x in (0.6, 1.64):
        box('sill leg', (0.03, 0.19, 0.27), (x, 0.16, 0), scanned('herringbone_parquet', 3.0, tint=(0.5, 0.32, 0.2)), 0.004)
    for i, (x, pot) in enumerate(((0.68, cream), (0.98, None), (1.3, sage), (1.56, None))):
        potted(('fern_02', 'calathea_orbifolia_01', 'anthurium_botany_01', 'fern_02')[i], (0, 3, 5, 3)[i], (x, 0.16, 0.285), (0.2, 0.17, 0.2, 0.16)[i], 0.14, i * 1.7, pot)
    # Whose plants are whose, in felt pen, taped to the door
    sheet = box('chart', (0.36, 0.003, 0.5), (0.68, D - 0.085, 1.27), material('sheet', (0.8, 0.74, 0.6), 0.85), 0.0005, (0, 0.025, 0))
    pen = bpy.data.fonts.load('/System/Library/Fonts/Supplemental/Bradley Hand Bold.ttf')
    felt = material('felt pen', (0.03, 0.09, 0.06), 0.7)
    for text, size, x, z in (('PLANT HOTEL', 0.05, 0.525, 1.69), ('away till Jan', 0.034, 0.57, 1.645), *((t, 0.036, 0.545 + 0.145 * (i % 2) + R.uniform(-0.006, 0.006), 1.585 - 0.046 * (i // 2)) for i, t in enumerate(('5A  x2', '5B  x1', '5C  x4', '5E  x1', '6B  x3', '6C  x2', '7A  x1', '7C  x5', '7D  x2', '7E  x1')))):
        c = bpy.data.curves.new('writing', 'FONT'); c.body, c.size, c.font, c.extrude = text, size, pen, 0.0004
        o = bpy.data.objects.new('writing', c); bpy.context.scene.collection.objects.link(o)
        o.location, o.rotation_euler = (x, D - 0.089, z), (math.pi / 2, 0.025, 0); c.materials.append(felt)

    # On the table
    top = 0.015 + 0.39 * 0.86
    place('book_encyclopedia_set_01', (-1.18, 2.2, top + 0.075), 0.4, pick=0, tilt=(0, math.pi / 2), drop=0.06)
    place('tea_set_01', (-0.72, 2.12, top), 0.5, pick=[4]); place('tea_set_01', (-0.72, 2.12, top + 0.012), 0.5, pick=[0])
    place('tea_set_01', (-0.48, 2.28, top), 2.3, pick=[8, 9])
    place('potted_plant_04', (-0.98, 2.33, top), 0.4, 0.62)
    candle('candles', (-0.86, 2.05, top), 0.1); candle('candles', (-0.79, 2.09, top), 0.07)

    # Shelves of plants on the left, under the grow light
    place('wooden_display_shelves_01', (-2.36, 1.75, 0), math.pi, 1.08)
    for i, (y, z, a, p, h) in enumerate(((1.33, 1.69, 'fern_02', 0, 0.3), (1.76, 1.69, 'calathea_orbifolia_01', 1, 0.34), (2.16, 1.69, 'fern_02', 3, 0.26),
                                         (1.38, 1.285, 'calathea_orbifolia_01', 3, 0.15), (1.75, 1.285, 'anthurium_botany_01', 5, 0.17), (2.11, 1.285, 'calathea_orbifolia_01', 4, 0.16),
                                         (1.38, 0.865, 'anthurium_botany_01', 4, 0.17), (1.75, 0.865, 'calathea_orbifolia_01', 3, 0.15), (2.11, 0.865, 'anthurium_botany_01', 5, 0.16), (1.38, 0.445, 'fern_02', 3, 0.15), (2.11, 0.445, 'anthurium_botany_01', 4, 0.16))):
        potted(a, p, (-2.3, y, z), h, 0.15, i * 1.3, (None, cream, sage)[i % 3])

    # The pachira stands in for a Christmas tree
    potted('pachira_aquatica_01', [3, 7], (1.78, 3.3, 0), 1.95, 0.46, 0.6)
    red, gold = (material('bauble', c, 0.12, 1.0) for c in ((0.62, 0.03, 0.02), (0.85, 0.5, 0.13)))
    spiral = [(1.78 + (0.4 - 0.22 * k) * math.cos(k * 17 + 2), 3.3 + (0.4 - 0.24 * k) * math.sin(k * 17 + 2), 0.98 + 1.08 * k) for k in [i / 34 for i in range(35)]]
    fairy_lights('tree lights', spiral, kelvin(2700), watts=0.3, group_='tree')
    for i in range(15):
        k, a = i / 15, i * 2.4
        r = 0.46 - 0.24 * k
        z = 0.92 + k * 1.05
        c = (1.78 + r * math.cos(a), 3.3 + r * math.sin(a), z)
        lathe('bauble', [(0.034 * math.sin(math.pi * q / 14), -0.034 * math.cos(math.pi * q / 14)) for q in range(15)], c, (red, gold)[i % 2], 32)
        tube('thread', [(c[0], c[1], z + 0.033), (c[0], c[1], z + 0.085)], 0.0007, gold)
    paper = [scanned('cotton_jersey', 0.4, tint=t, bump=0.2) for t in ((0.55, 0.05, 0.035), (0.1, 0.24, 0.17), (0.9, 0.74, 0.5))]
    ribbon = material('ribbon', (0.85, 0.55, 0.2), 0.25, 0.3)
    for (x, y, w, d, h, a, m) in ((1.38, 2.86, 0.34, 0.26, 0.17, 0.3, 0), (1.72, 2.72, 0.24, 0.24, 0.24, -0.2, 1), (1.42, 2.84, 0.2, 0.16, 0.1, 0.7, 2)):
        z = 0.17 if m == 2 else 0
        box('gift', (w, d, h), (x, y, z), paper[m], 0.005, (0, 0, a))
        box('ribbon', (0.022, d + 0.003, h + 0.003), (x, y, z), ribbon, 0.001, (0, 0, a))
        box('ribbon', (w + 0.003, 0.022, h + 0.003), (x, y, z), ribbon, 0.001, (0, 0, a))

    # Kitchen corner on the right
    place('painted_wooden_cabinet', (2.26, 1.75, 0), -math.pi / 2, 0.8)
    place('electric_stove', (2.29, 0.92, 0), -math.pi / 2, 1.0)
    place('vintage_electric_kettle', (2.24, 0.98, 0.88), 0.7, 0.72)
    place('wooden_cutting_board', (2.42, 1.62, 0.945), math.pi / 2, 0.8, tilt=(0, -1.25))
    place('wooden_bowl_01', (2.2, 1.92, 0.945), 0.3, 0.75)
    potted('fern_02', 0, (2.24, 1.5, 0.945), 0.24, 0.15, 1.0, sage)
    shelf = scanned('herringbone_parquet', 3.0, tint=(0.5, 0.32, 0.2))
    box('wall shelf', (0.24, 1.25, 0.03), (2.47, 1.5, 1.62), shelf, 0.004)
    for i, y in enumerate((1.05, 1.42, 1.88)):
        potted(('calathea_orbifolia_01', 'anthurium_botany_01', 'fern_02')[i], (4, 4, 3)[i], (2.46, y, 1.65), 0.2, 0.15, i * 2.0, (cream, None, ink)[i])

    # Floor plants, pictures
    potted('anthurium_botany_01', 0, (-2.0, 3.05, 0), 0.62, 0.34, 0.8, cream)
    place('potted_plant_02', (-2.12, 0.72, 0), 1.0, 0.82)
    place('potted_plant_01', (2.12, 0.28, 0), 2.0, 0.72)
    potted('calathea_orbifolia_01', 0, (0.05, 3.98, 0), 0.5, 0.26, 2.2, ink)
    place('Ukulele_01', (0.02, 3.55, 0.0), 0.3, 1.0, tilt=(-0.22, 0))
    place('fancy_picture_frame_01', (-1.55, D - 0.03, 1.5), 0, 1.05)
    def print_(x, y, np):
        c = np.ones(x.shape + (3,)) * (0.62, 0.52, 0.36)
        X, Y = x - 0.5, y * 1.32
        for k in range(11):
            t = k / 10; a = (1 if k % 2 else -1) * (1.15 - 0.75 * t); L = 0.3 - 0.13 * t
            ox, oy = X - 0.02 * np.sin(t * 5), Y - (0.32 + 0.62 * t)
            u, w = ox * np.sin(a) + oy * np.cos(a), ox * np.cos(a) - oy * np.sin(a)
            q = np.clip(u / L, 0, 1)
            leaf = (u > 0) & (u < L) & (np.abs(w) < 0.052 * np.sin(np.pi * q ** 0.8))
            c[leaf] = np.array((0.045, 0.13, 0.07)) * (1 + 0.5 * (k % 3)); c[leaf & (np.abs(w) < 0.003)] = (0.4, 0.42, 0.22)
        c[(np.abs(X - 0.02 * np.sin((Y - 0.32) * 8)) < 0.005) & (Y > 0.14) & (Y < 0.98)] = (0.09, 0.1, 0.05)
        return [c[..., i] for i in range(3)]
    m, mp = painted('print', 0.4, 0.53, print_, 0.6)
    frame = material('frame', (0.03, 0.018, 0.01), 0.35)
    for dx in (-0.225, 0.225): box('frame', (0.03, 0.03, 0.61), (-0.72 + dx, D - 0.015, 1.47), frame, 0.004)
    for z in (1.47, 2.05): box('frame', (0.48, 0.03, 0.03), (-0.72, D - 0.015, z), frame, 0.004)
    q = mesh('print', [(-0.21, 0, 0), (0.21, 0, 0), (0.21, 0.555, 0), (-0.21, 0.555, 0)], [(0, 1, 2, 3)], m)
    q.location, q.rotation_euler = (-0.72, D - 0.012, 1.498), (math.pi / 2, 0, 0)
    place('wall_clock', (1.52, D - 0.03, 2.02), 0, 0.9)
    for (x, y, z, a, p, h) in ((-1.55, 2.75, 2.02, 'fern_02', 1, 0.42), (-0.3, 3.3, 2.1, 'fern_02', 2, 0.36)):  # hanging pots
        potted(a, p, (x, y, z), h, 0.23, x)
        for q in range(3):
            c = (math.cos(q * 2.1) * 0.115, math.sin(q * 2.1) * 0.115)
            tube('cord', [(x + c[0], y + c[1], z + 0.18), (x, y, H - 0.32), (x, y, H)], 0.0022, material('cord', (0.6, 0.45, 0.28), 0.9))
    velvet = scanned('cotton_jersey', 0.6, tint=(0.62, 0.17, 0.035), sat=1.1, val=1.25, bump=0.6, sheen=0.15)
    for x, seed in ((-2.6, 2), (2.6, 7)):
        curtain('curtain', x, 0.62, 0.13, 2.78, 0.015, velvet, 7, 1.02, seed)
    rod = material('rod', (0.35, 0.2, 0.07), 0.3, 1.0)
    tube('rod', [(-2.58, 0.13, 2.8), (0, 0.13, 2.8), (2.58, 0.13, 2.8)], 0.014, rod)

    # Lights. Each group is one switch in the story.
    warm = kelvin(3300)
    brass = material('stand', (0.6, 0.38, 0.13), 0.28, 1.0)
    lx, ly = -2.18, 3.98
    lathe('base', [(0, 0), (0.15, 0), (0.15, 0.012), (0.03, 0.03), (0.012, 0.05), (0.011, 1.5)], (lx, ly, 0), brass, 48)
    shade = bpy.data.materials.new('shade'); shade.use_nodes = True
    n, l = shade.node_tree.nodes, shade.node_tree.links
    dif, tr, mx = n.new('ShaderNodeBsdfDiffuse'), n.new('ShaderNodeBsdfTranslucent'), n.new('ShaderNodeMixShader')
    dif.inputs[0].default_value = tr.inputs[0].default_value = (0.86, 0.68, 0.42, 1)
    mx.inputs[0].default_value = 0.55
    l.new(dif.outputs[0], mx.inputs[1]); l.new(tr.outputs[0], mx.inputs[2]); l.new(mx.outputs[0], n['Material Output'].inputs['Surface'])
    lathe('shade', [(0.235, 1.4), (0.15, 1.7)], (lx, ly, 0), shade, 64).modifiers.new('t', 'SOLIDIFY').thickness = 0.002
    lamp('kitchen', (lx, ly, 1.54), 120, warm, 0.05)
    place('modern_ceiling_lamp_01', (1.35, 1.7, H - 0.95), 0, 1.0)
    lamp('kitchen', (1.35, 1.7, H - 0.98), 95, kelvin(3500), 0.09)
    lamp('grow', (-2.2, 1.75, 2.44), 30, (1.0, 0.2, 0.68), kind='AREA', size=(0.12, 1.1))
    box('grow tube', (0.05, 1.12, 0.03), (-2.32, 1.75, 2.47), glow('grow', (1.0, 0.22, 0.7), 9), 0.012).lightgroup = group('grow')
    for z in (1.57, 1.04):
        box('grow strip', (0.03, 1.0, 0.012), (-2.2, 1.75, z), glow('grow', (1.0, 0.22, 0.7), 6), 0.004).lightgroup = group('grow')
        lamp('grow', (-2.22, 1.75, z - 0.01), 5, (1.0, 0.2, 0.68), kind='AREA', size=(0.1, 0.95))
    fairy_lights('wall lights', [(-2.5, D - 0.05, 2.62), (-1.9, D - 0.05, 2.44), (-1.2, D - 0.05, 2.6), (-0.4, D - 0.05, 2.42), (0.4, D - 0.05, 2.58), (1.2, D - 0.05, 2.42), (2.0, D - 0.05, 2.6), (2.52, D - 0.05, 2.5)], kelvin(2700), watts=0.3, group_='tree')
    outside()
    camera(**CAMERA)
