"""1C: moved in, never unpacked. Cartons for furniture, one bare bulb, and a wall somebody began to paint."""
import math, random
import bmesh
from mathutils import noise
from lib import *
from kit import *

CAMERA = dict(at=(0.25, -4.7, 1.62), look=(-0.02, 2.2, 1.2), lens=33)
DOOR = 1.6
Q = random.Random(11)
TOP = 0.91  # worktop height


# --- cardboard -------------------------------------------------------------------
def cardboard(color, seed):
    """Kraft board: fibres, faint flutes, scuffs and the odd damp stain."""
    m = material('board', color, 0.86)
    n, l = m.node_tree.nodes, m.node_tree.links
    p, co = n['Principled BSDF'], n.new('ShaderNodeTexCoord')
    def tex(scale, detail, stretch=(1, 1, 1)):
        mp, t = n.new('ShaderNodeMapping'), n.new('ShaderNodeTexNoise')
        mp.inputs['Scale'].default_value, mp.inputs['Location'].default_value = stretch, (seed * 3.1, seed, 0)
        t.inputs['Scale'].default_value, t.inputs['Detail'].default_value = scale, detail
        l.new(co.outputs['Object'], mp.inputs[0]); l.new(mp.outputs[0], t.inputs['Vector'])
        return t.outputs[0]
    def mult(a, src, lo, hi, f0=0.3, f1=0.7):
        r, x = n.new('ShaderNodeMapRange'), n.new('ShaderNodeMix')
        for i, v in enumerate((f0, f1, lo, hi)): r.inputs[i + 1].default_value = v
        x.data_type, x.blend_type = 'RGBA', 'MULTIPLY'; x.inputs['Factor'].default_value = 1
        l.new(src, r.inputs[0]); l.new(a, x.inputs['A']); l.new(r.outputs[0], x.inputs['B'])
        return x.outputs['Result']
    c = n.new('ShaderNodeRGB'); c.outputs[0].default_value = (*color, 1)
    flutes = tex(9, 1, (18, 18, 0.05))
    out = mult(c.outputs[0], tex(3.2, 5), 0.72, 1.18)
    out = mult(out, tex(260, 3, (1, 1, 0.6)), 0.93, 1.05)
    out = mult(out, flutes, 0.965, 1.02)
    l.new(out, p.inputs['Base Color'])
    b = n.new('ShaderNodeBump'); b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = 0.35, 0.002
    l.new(flutes, b.inputs['Height']); l.new(b.outputs[0], p.inputs['Normal'])
    return m


def _arc(cx, cy, rx, ry, a0, a1, n=12):
    return [(cx + rx * math.cos(a0 + (a1 - a0) * i / n), cy + ry * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]


# One person's capitals: a leaning K, an E like a backward 3, an N whose last stroke flies up
HAND = {
    'K': (0.66, [[(0.02, 1.02), (0.0, 0.5), (0.03, -0.03)], [(0.64, 1.0), (0.3, 0.62), (0.04, 0.44)], [(0.2, 0.54), (0.44, 0.24), (0.72, -0.06)]]),
    'I': (0.14, [[(0.05, 0.98), (0.07, 0.5), (0.04, 0.0)]]),
    'T': (0.68, [[(-0.02, 0.93), (0.35, 0.98), (0.76, 1.03)], [(0.36, 0.98), (0.34, 0.5), (0.36, -0.02)]]),
    'C': (0.58, [_arc(0.38, 0.5, 0.36, 0.5, 0.9, 5.5)]),
    'H': (0.6, [[(0.02, 1.0), (0.03, 0.0)], [(0.58, 1.04), (0.55, 0.5), (0.57, -0.04)], [(0.02, 0.47), (0.58, 0.54)]]),
    'E': (0.5, [_arc(0.32, 0.75, 0.29, 0.25, 0.9, 4.6) + _arc(0.32, 0.25, 0.32, 0.26, 1.7, 5.4)]),
    'N': (0.66, [[(0.02, -0.02), (0.03, 0.97), (0.32, 0.5), (0.58, 0.0), (0.6, 0.55), (0.66, 1.24)]]),
}


def carton(at, size, turn=0.0, seed=0, color=0, write=('front',), tall=0.11, tape=True, open_=False, sag=0.004, arrows=None, tilt=(0, 0), low=0.52, underline=False, over=False, strap=None, torn=False):
    """A removal box standing on `at`. write = faces with the word on, each a name or a dict(f, tall, at, lean, pen, word);
    low = how far up the face it sits; over = the box is upside down; strap = (face, points) of extra tape; torn = ragged left end."""
    r, (w, d, h) = random.Random(seed), size
    board = BOARDS[color]
    bulge = {f: r.uniform(0.003, 0.011) for f in ('front', 'back', 'left', 'right')}
    bulge['top'] = -sag
    frame = {'front': (Vector((-w / 2, -d / 2, 0)), Vector((w, 0, 0)), Vector((0, 0, h)), Vector((0, -1, 0))),
             'back': (Vector((w / 2, d / 2, 0)), Vector((-w, 0, 0)), Vector((0, 0, h)), Vector((0, 1, 0))),
             'left': (Vector((-w / 2, d / 2, 0)), Vector((0, -d, 0)), Vector((0, 0, h)), Vector((-1, 0, 0))),
             'right': (Vector((w / 2, -d / 2, 0)), Vector((0, d, 0)), Vector((0, 0, h)), Vector((1, 0, 0))),
             'top': (Vector((-w / 2, -d / 2, h)), Vector((w, 0, 0)), Vector((0, d, 0)), Vector((0, 0, 1)))}

    def rip(y):
        return max(0, 0.035 + 0.05 * noise.noise(Vector((y * 7, seed, 0))) + 0.022 * noise.noise(Vector((y * 31, seed, 3))) + 0.008 * noise.noise(Vector((y * 90, seed, 5))))

    def P(face, u, v, off=0.0):
        o, a, b, n = frame[face]
        p = o + a * u + b * v + n * (bulge[face] * math.sin(math.pi * min(1, max(0, u))) * math.sin(math.pi * min(1, max(0, v))))
        j = noise.noise_vector(p * 4.5 + Vector((seed * 7.3, 0, 0))) * 0.0065 * (0.25 + 0.75 * min(1, p.z / h))
        if torn and not off: j.x += rip(p.y + d / 2) * max(0, 1 - (p.x + w / 2) / 0.1)
        return p + j + n * off

    made, verts, faces = [], [], []
    nu, nv = (60, 90) if torn else (14, 12)
    for f in ('front', 'back', 'left', 'right') + (() if open_ else ('top',)):
        s = len(verts)
        verts += [P(f, i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
        faces += [(s + j * (nu + 1) + i, s + j * (nu + 1) + i + 1, s + (j + 1) * (nu + 1) + i + 1, s + (j + 1) * (nu + 1) + i) for j in range(nv) for i in range(nu)]
    if open_:
        s = len(verts); verts += [(-w / 2, -d / 2, 0.01), (w / 2, -d / 2, 0.01), (w / 2, d / 2, 0.01), (-w / 2, d / 2, 0.01)]; faces.append((s, s + 1, s + 2, s + 3))
    o = mesh('carton', verts, faces, board, True)
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0015); bm.to_mesh(o.data); bm.free()
    if open_:
        o.modifiers.new('t', 'SOLIDIFY').thickness = 0.005
    else:
        b = o.modifiers.new('b', 'BEVEL'); b.width, b.segments, b.limit_method, b.angle_limit, b.harden_normals = 0.005, 2, 'ANGLE', 0.8, True
    made.append(o)

    def ribbon(name, face, pts, width, mat, off=0.0012, rough_ends=0.0):
        """A flat stroke lying on a face. pts are metres from its lower left corner."""
        L = (frame[face][1].length, frame[face][2].length)
        path = []
        for a, b in zip(pts, pts[1:]):
            k = max(1, int(math.dist(a, b) / 0.007))
            path += [(a[0] + (b[0] - a[0]) * i / k, a[1] + (b[1] - a[1]) * i / k) for i in range(k)]
        path.append(pts[-1])
        if torn:  # ink stops where the board does
            path = [q for q in path if q[0] > rip(q[1]) + 0.006]
            if len(path) < 3: return
        v = []
        for i, (x, y) in enumerate(path):
            a, b = path[max(0, i - 1)], path[min(len(path) - 1, i + 1)]
            dx, dy = b[0] - a[0], b[1] - a[1]; q = math.hypot(dx, dy) or 1
            e = min(i, len(path) - 1 - i)
            ww = width / 2 * (1 + (0.16 * math.sin(i * 0.31 + seed) if rough_ends else 0)) * (0.62 if e == 0 and rough_ends else 1)
            for s in (-1, 1):
                v.append(P(face, (x - s * dy / q * ww) / L[0], (y + s * dx / q * ww) / L[1], off))
        made.append(mesh(name, v, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(path) - 1)], mat, True))

    for spec in write:
        spec = dict(f=spec) if isinstance(spec, str) else spec
        f, word, pen = spec['f'], spec.get('word', 'KITCHEN'), spec.get('pen', 1.0) * r.uniform(0.88, 1.16)
        L, F = frame[f][1].length, frame[f][2].length
        gap = spec.get('gap', 0.2) * r.uniform(0.75, 1.3)
        total = sum(HAND[c][0] for c in word) + gap * (len(word) - 1)
        s = min(spec.get('tall', tall), L * 0.86 / total) if word == 'KITCHEN' else spec['tall']
        x, base, lean = (L - s * total) * r.uniform(0.2, 0.75), F * low - s / 2, spec.get('lean', r.uniform(-0.05, 0.07))
        if 'at' in spec: x, base = spec['at'][0] * (L - s * total), spec['at'][1] * F
        if word != 'KITCHEN': x = spec['at'][0]
        x0, slant = x, r.uniform(0.04, 0.2)
        put = (lambda q: (L - q[0], F - q[1])) if over else (lambda q: q)
        for c in word:
            cw, strokes = HAND[c]
            k = s * r.uniform(0.9, 1.1)
            for st in strokes:
                pts = [put((x + (px + slant * py) * k + r.uniform(-1, 1) * 0.0024, base + lean * (x - x0) + py * k + r.uniform(-1, 1) * 0.0024)) for px, py in smooth(st)]
                ribbon('marker', f, pts, 0.0125 * (s / 0.11) ** 0.6 * pen, INK, rough_ends=1)
            x += (cw + gap) * k
        if underline:
            u1 = lean * (x - x0)
            ribbon('marker', f, [put(q) for q in ((x0 - 0.01, base - 0.028), (x0 + 0.5 * (x - x0), base + 0.5 * u1 - 0.022), (x - 0.02, base + u1 - 0.034))], 0.011 * pen, INK, rough_ends=1)
    if arrows:
        L = frame[arrows][1].length
        put = (lambda q: (L - q[0], h - q[1])) if over else (lambda q: q)
        for dx in (0, 0.052):
            x, y = L - 0.13 + dx, h * 0.12
            ribbon('print', arrows, [put(q) for q in ((x, y), (x, y + 0.05))], 0.011, STAMP); ribbon('print', arrows, [put(q) for q in ((x - 0.017, y + 0.036), (x, y + 0.062), (x + 0.017, y + 0.036))], 0.009, STAMP, 0.0014)
        ribbon('print', arrows, [put(q) for q in ((L - 0.15, y - 0.012), (L - 0.055, y - 0.012))], 0.006, STAMP)
    if strap:
        ribbon('tape', strap[0], strap[1], 0.05, TAPE, 0.0026)
    if torn:  # the plies part along the tear
        ribbon('ply', 'top', [(rip(y) + 0.013 + 0.004 * math.sin(y * 70), y) for y in [d * i / 60 for i in range(1, 60)]], 0.016, material('ply', (0.56, 0.42, 0.26), 0.95), 0.0008)
    if not open_ and tape:
        x = w / 2 + r.uniform(-0.004, 0.004)
        ribbon('seam', 'top', [(w / 2, 0.001), (w / 2, d - 0.001)], 0.004, INK, 0.001)
        for f, pts in (('top', [(x, 0), (x + 0.004, d)]), ('front', [(x, h * r.uniform(0.76, 0.86)), (x, h)]), ('back', [(w - x, h * 0.8), (w - x, h)])):
            ribbon('tape', f, pts, 0.05, TAPE, 0.0022)
    if open_:
        for f, reach in (('front', d * 0.46), ('back', d * 0.46), ('left', w * 0.4), ('right', w * 0.4)):
            a = open_.get(f, 0.5)  # 0 = straight up, 1.57 = flat out, more = hanging down
            n = frame[f][3]
            v = []
            for j in range(7):
                k = j / 6 * reach
                bend = a + 0.18 * (j / 6) ** 2
                for i in range(11):
                    u = 0.015 + 0.97 * i / 10
                    v.append(P(f, u, 1.0) + n * (math.sin(bend) * k + 0.003) + Vector((0, 0, math.cos(bend) * k)) + noise.noise_vector(Vector((u * 2, j * 0.3, seed))) * 0.012 * j / 6)
            q = mesh('flap', v, [(j * 11 + i, j * 11 + i + 1, (j + 1) * 11 + i + 1, (j + 1) * 11 + i) for j in range(6) for i in range(10)], board, True)
            q.modifiers.new('t', 'SOLIDIFY').thickness = 0.005
            made.append(q)
    M = Matrix.Translation(at) @ Euler((tilt[0], tilt[1], turn)).to_matrix().to_4x4()
    for q in made:
        q.matrix_world = M
    return M


def smooth(pts, n=5):
    """Catmull-Rom through a few points"""
    if len(pts) < 3 or len(pts) > 8:
        return pts
    e, out = [pts[0], *pts, pts[-1]], []
    for i in range(1, len(e) - 2):
        a, b, c, d = e[i - 1:i + 3]
        for k in range(n):
            t = k / n
            out.append(tuple(0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3) for j in (0, 1)))
    return out + [pts[-1]]


# --- paper, cloth and small things ------------------------------------------------
def crumple(at, r, seed, mat, squash=0.86, fine=2):
    """A sheet screwed into a ball: hard facets, dents, and a flat side where it settled"""
    q, bm = random.Random(seed * 13 + 5), bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=fine, radius=1)
    for v in bm.verts:
        n = v.co.normalized()
        v.co = n * q.uniform(0.6, 1.08) * (1 + 0.24 * noise.noise(n * 1.4 + Vector((seed, 0, 0)))) + Vector([q.uniform(-0.13, 0.13) for _ in range(3)])
    for loose in (0.05, 0.02, 0.008):
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
        for v in bm.verts:
            n = v.co.normalized()
            v.co += Vector([q.uniform(-loose, loose) for _ in range(3)]) - n * loose * 1.6 * abs(noise.noise(v.co * 6 + Vector((0, seed, 0))))
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    turn = Euler((seed * 1.7, seed * 0.9, seed)).to_matrix()
    for v in bm.verts:
        v.co = turn @ v.co; v.co.z = max(v.co.z * squash, -0.62 - 0.05 * q.random())
        v.co *= r
    me = bpy.data.meshes.new('paper'); bm.to_mesh(me); bm.free(); me.materials.append(mat)
    o = link(bpy.data.objects.new('paper', me)); o.location, o.rotation_euler = (at[0], at[1], at[2] + r * 0.66), (0, 0, seed)
    return o


def half_open(at, w, h, seed, mat, turn):
    """A page that was screwed up and then thought better of"""
    n, m, q, v = 34, 26, Vector((seed, 0, 0)), []
    ridge = lambda p: 1 - 2 * abs(noise.noise(p))
    for j in range(m + 1):
        for i in range(n + 1):
            x, y = (i / n - 0.5) * w, (j / m - 0.5) * h
            p = Vector((x, y, 0)) + q
            e = max(abs(2 * i / n - 1), abs(2 * j / m - 1))
            z = 0.028 * ridge(p * 6) + 0.014 * ridge(p * 14 + q) + 0.075 * e ** 3 * (0.5 + 0.8 * noise.noise(p * 5))
            v.append((x * (0.84 - 0.12 * e * e) + 0.012 * noise.noise(p * 9), y * (0.84 - 0.12 * e * e) + 0.012 * noise.noise(p * 9 + q), max(0.003, z)))
    o = mesh('page', v, [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(m) for i in range(n)], mat)
    o.location, o.rotation_euler = at, (0, 0, turn)
    return o


def moved(make, at, rot):
    """Build something round the origin, then put it where it goes"""
    before = set(bpy.data.objects); make(); bpy.context.view_layer.update()
    M = Matrix.Translation(at) @ Euler(rot).to_matrix().to_4x4()
    for o in set(bpy.data.objects) - before: o.matrix_world = M @ o.matrix_world


def flat(name, w, h, at, mat, rot=(math.pi / 2, 0, 0), curl=0.0):
    """A sheet w by h, base centre at `at`, standing up unless rot says otherwise"""
    n = 10
    v = [((i / n - 0.5) * w, j / n * h, curl * (2 * i / n - 1) ** 2 + curl * 0.8 * (j / n) ** 3) for j in range(n + 1) for i in range(n + 1)]
    o = mesh(name, v, [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)], mat, True)
    o.location, o.rotation_euler = at, rot
    return o


def blob(name, at, rx, ry, seed, mat, lift=0.0006, plane='xy', ragged=0.35):
    """A ragged patch: spilt flour, a dab of paint"""
    v, n = [(0, 0, 0)], 46
    for i in range(n):
        a = math.tau * i / n
        k = 1 + ragged * noise.noise(Vector((math.cos(a) * 1.7, math.sin(a) * 1.7, seed))) + ragged * 0.5 * noise.noise(Vector((math.cos(a) * 7, math.sin(a) * 7, seed)))
        v.append((rx * k * math.cos(a), ry * k * math.sin(a), 0) if plane == 'xy' else (rx * k * math.cos(a), 0, ry * k * math.sin(a)))
    o = mesh(name, v, [(0, i + 1, (i + 1) % n + 1) for i in range(n)], mat)
    o.location = (at[0], at[1], at[2] + lift) if plane == 'xy' else (at[0], at[1] - lift, at[2])
    return o


def cloth_mix(name, color, through=0.5):
    """Thin cotton that lets some lamplight through"""
    m = bpy.data.materials.new(name); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    p, tr, mx = n['Principled BSDF'], n.new('ShaderNodeBsdfTranslucent'), n.new('ShaderNodeMixShader')
    p.inputs['Base Color'].default_value = tr.inputs[0].default_value = (*color, 1)
    p.inputs['Roughness'].default_value, mx.inputs[0].default_value = 0.95, through
    co, no, b = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeBump')  # soft rumples from the airing cupboard
    no.inputs['Scale'].default_value, no.inputs['Detail'].default_value, b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = 11, 6, 0.6, 0.012
    l.new(co.outputs['Object'], no.inputs['Vector']); l.new(no.outputs[0], b.inputs['Height']); l.new(b.outputs[0], p.inputs['Normal']); l.new(b.outputs[0], tr.inputs['Normal'])
    l.new(p.outputs[0], mx.inputs[1]); l.new(tr.outputs[0], mx.inputs[2]); l.new(mx.outputs[0], n['Material Output'].inputs['Surface'])
    return m


def clear_glass(name, tint, shine):
    """Thin glass. The name must start with "pane" so depth looks through it."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    tr, gl, mx = n.new('ShaderNodeBsdfTransparent'), n.new('ShaderNodeBsdfGlossy'), n.new('ShaderNodeMixShader')
    tr.inputs[0].default_value, gl.inputs['Roughness'].default_value, mx.inputs[0].default_value = (*tint, 1), 0.05, shine
    l.new(tr.outputs[0], mx.inputs[1]); l.new(gl.outputs[0], mx.inputs[2]); l.new(mx.outputs[0], n['Material Output'].inputs['Surface'])
    return m


def words(text, size, at, mat, rot=(math.pi / 2, 0, 0), align='CENTER'):
    c = bpy.data.curves.new('type', 'FONT'); c.body, c.size, c.align_x = text, size, align; c.materials.append(mat)
    o = link(bpy.data.objects.new('type', c)); o.location, o.rotation_euler = at, rot
    return o


def loft(name, rings, mat, close=True):
    n = len(rings[0]); v = [p for r in rings for p in r]
    f = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(len(rings) - 1) for i in range(n if close else n - 1)]
    return mesh(name, v, f, mat, True)


# --- the wall somebody began ---------------------------------------------------------
def half_painted(wall):
    """White primer rolled over the old violet: columns, a dry roller, then nothing"""
    import numpy as np
    nx, ny = 2080, 1160
    x, z = np.meshgrid((np.arange(nx) + 0.5) / nx * W - W / 2, (np.arange(ny) + 0.5) / ny * H)
    rng = np.random.default_rng(5)
    def streaks(sx, sz):  # smooth noise, long in one direction
        a = rng.random((int(H / sz) + 3, int(W / sx) + 3))
        u, v = (x + W / 2) / sx, z / sz
        i, j, fu, fv = u.astype(int), v.astype(int), u % 1, v % 1
        return (a[j, i] * (1 - fu) + a[j, i + 1] * fu) * (1 - fv) + (a[j + 1, i] * (1 - fu) + a[j + 1, i + 1] * fu) * fv
    fine, broad, edge = streaks(0.006, 0.5), streaks(0.09, 0.22), streaks(0.05, 0.02)
    cover = np.zeros_like(x)
    def roll(x0, z0, x1, z1, wide, load):
        d = np.array((x1 - x0, z1 - z0)); L = np.hypot(*d); d = d / L
        s, t = (x - x0) * d[0] + (z - z0) * d[1], -(x - x0) * d[1] + (z - z0) * d[0]
        inside = np.clip((wide / 2 - np.abs(t)) / 0.004 + 0.5, 0, 1) * np.clip(s / 0.012 + edge, 0, 1) * np.clip((L - s) / 0.05 + edge - 0.4, 0, 1)
        dry = load - 0.55 * np.clip(s / L, 0, 1) ** 2
        c = inside * np.clip((dry - 0.55 * fine - 0.35 * broad) * 3 + 0.4, 0, 1)
        np.maximum(cover, c * 0.97, out=cover)
    for i in range(9):  # two coats low down, one above
        cx = -2.56 + i * 0.2
        roll(cx, 0.3, cx + rng.uniform(-0.02, 0.02), 2.02 + rng.uniform(0.12, 0.5) - 0.02 * i, 0.225, 1.45)
        roll(cx + 0.09, 0.3, cx + 0.09, 1.75 + rng.uniform(-0.1, 0.1), 0.225, 1.6)
    for a in ((-0.78, 1.45, -0.77, 2.46, 1.5), (-0.6, 1.45, -0.57, 2.3, 1.45), (-0.69, 1.45, -0.7, 2.1, 1.5), (-0.41, 1.45, -0.37, 2.37, 1.12), (-0.5, 1.45, -0.5, 1.95, 1.3), (-0.2, 1.45, -0.15, 2.05, 0.98), (-0.34, 1.45, -0.3, 1.8, 1.1)):
        roll(*a[:4], 0.225, a[4])
    img = bpy.data.images.new('cover', nx, ny, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(np.dstack([cover, cover, cover, np.ones_like(cover)]).astype('f4').ravel()); img.pack()
    m = wall.copy(); n, l = m.node_tree.nodes, m.node_tree.links
    co, sx, cb, t, mx, bp = (n.new('ShaderNode' + k) for k in ('TexCoord', 'SeparateXYZ', 'CombineXYZ', 'TexImage', 'Mix', 'Bump'))
    t.image, t.extension, mx.data_type = img, 'EXTEND', 'RGBA'
    a, b = n.new('ShaderNodeMapRange'), n.new('ShaderNodeMapRange')
    a.inputs[1].default_value, a.inputs[2].default_value, b.inputs[1].default_value, b.inputs[2].default_value = -W / 2, W / 2, 0, H
    l.new(co.outputs['Object'], sx.inputs[0]); l.new(sx.outputs[0], a.inputs[0]); l.new(sx.outputs[2], b.inputs[0])
    l.new(a.outputs[0], cb.inputs[0]); l.new(b.outputs[0], cb.inputs[1]); l.new(cb.outputs[0], t.inputs[0])
    p = n['Principled BSDF']
    l.new(t.outputs[0], mx.inputs['Factor']); l.new(p.inputs['Base Color'].links[0].from_socket, mx.inputs['A'])
    mx.inputs['B'].default_value = (0.74, 0.71, 0.66, 1)
    l.new(mx.outputs['Result'], p.inputs['Base Color'])
    return m


def lived_in(wall, shapes, seed):
    """A side wall with its history: faded paint, hand marks, and dark places where pictures kept the light off.
    shapes = (y, z, w, h, crooked), base centre."""
    import numpy as np
    nx, ny = 2200, 1450
    y, z = np.meshgrid((np.arange(nx) + 0.5) / nx * D, (np.arange(ny) + 0.5) / ny * H)
    rng = np.random.default_rng(seed)
    def cloud(s, sy=None):
        sy = sy or s
        a = rng.random((int(H / sy) + 3, int(D / s) + 3)); u, v = y / s, z / sy
        i, j, fu, fv = u.astype(int), v.astype(int), u % 1, v % 1
        fu, fv = fu * fu * (3 - 2 * fu), fv * fv * (3 - 2 * fv)
        return (a[j, i] * (1 - fu) + a[j, i + 1] * fu) * (1 - fv) + (a[j + 1, i] * (1 - fu) + a[j + 1, i + 1] * fu) * fv
    k = 0.86 + 0.2 * cloud(0.7) + 0.1 * cloud(0.16)
    k *= 1 - 0.2 * np.clip((cloud(0.05, 0.9) - 0.55) * 2, 0, 1) * np.clip((z - 1.6) / 1.2, 0, 1)  # damp runs from the cornice
    k *= 1 - 0.3 * np.exp(-((z - 0.95) / 0.22) ** 2) * np.clip(cloud(0.3, 0.12) * 2 - 0.9, 0, 1)  # chair backs and hands
    c = np.dstack([k, k, k])
    for y0, z0, w, h, lean in shapes:
        dy, dz = y - y0, z - z0 - h / 2
        a, b = dy * np.cos(lean) + dz * np.sin(lean), dz * np.cos(lean) - dy * np.sin(lean)
        out = np.maximum(np.abs(a) - w / 2, np.abs(b) - h / 2) + 0.0015 * (cloud(0.05) - 0.5)
        soot = np.exp(-np.clip(out, 0, 9) / 0.045) * (0.7 + 0.6 * cloud(0.08))
        c = c * (1 + 0.62 * soot[..., None] * np.array((1.2, 1.0, 0.62)))
        c = c * (1 - 0.3 * (np.exp(-(out / 0.006) ** 2) * (0.3 + cloud(0.06)))[..., None])  # the line of dust a frame leaves
        inside = np.clip(0.5 - out / 0.009, 0, 1)[..., None]
        c = c * (1 - inside) + inside * np.array((0.52, 0.36, 0.56)) * (0.8 + 0.34 * cloud(0.25))[..., None]
    img = bpy.data.images.new('years', nx, ny, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(np.dstack([c, np.ones_like(k)]).astype('f4').ravel()); img.pack()
    m = wall.copy(); n, l = m.node_tree.nodes, m.node_tree.links
    co, sx, cb, t, mx = (n.new('ShaderNode' + q) for q in ('TexCoord', 'SeparateXYZ', 'CombineXYZ', 'TexImage', 'Mix'))
    t.image, t.extension, mx.data_type, mx.blend_type = img, 'EXTEND', 'RGBA', 'MULTIPLY'; mx.inputs['Factor'].default_value = 1
    a, b = n.new('ShaderNodeMapRange'), n.new('ShaderNodeMapRange')
    a.inputs[1].default_value, a.inputs[2].default_value, b.inputs[1].default_value, b.inputs[2].default_value = -D / 2, D / 2, 0, H
    l.new(co.outputs['Object'], sx.inputs[0]); l.new(sx.outputs[1], a.inputs[0]); l.new(sx.outputs[2], b.inputs[0])
    l.new(a.outputs[0], cb.inputs[0]); l.new(b.outputs[0], cb.inputs[1]); l.new(cb.outputs[0], t.inputs[0])
    p = n['Principled BSDF']
    l.new(p.inputs['Base Color'].links[0].from_socket, mx.inputs['A']); l.new(t.outputs[0], mx.inputs['B']); l.new(mx.outputs['Result'], p.inputs['Base Color'])
    return m


def old_gloss(x):
    """Gloss paint brushed over older gloss: drawn-out bristle marks, a kicked foot, a grubby patch round the knob"""
    m = scanned('beige_wall_001', 0.7, tint=(0.66, 0.55, 0.2), sat=0.8, val=1.25, bump=0.9)
    n, l = m.node_tree.nodes, m.node_tree.links; p = n['Principled BSDF']
    geo, sep = n.new('ShaderNodeNewGeometry'), n.new('ShaderNodeSeparateXYZ'); l.new(geo.outputs['Position'], sep.inputs[0])
    def tex(scale, detail, stretch):
        mp, t = n.new('ShaderNodeMapping'), n.new('ShaderNodeTexNoise'); mp.inputs['Scale'].default_value = stretch
        t.inputs['Scale'].default_value, t.inputs['Detail'].default_value = scale, detail
        l.new(geo.outputs['Position'], mp.inputs[0]); l.new(mp.outputs[0], t.inputs['Vector']); return t.outputs[0]
    def ramp(src, f0, f1, lo, hi):
        r = n.new('ShaderNodeMapRange')
        for i, v in enumerate((f0, f1, lo, hi)): r.inputs[i + 1].default_value = v
        l.new(src, r.inputs[0]); return r.outputs[0]
    def do(op, a, b):
        q = n.new('ShaderNodeMath'); q.operation = op
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)): q.inputs[i].default_value = v
            else: l.new(v, q.inputs[i])
        return q.outputs[0]
    def tint(a, b, fac, blend='MIX'):
        q = n.new('ShaderNodeMix'); q.data_type, q.blend_type = 'RGBA', blend
        l.new(a, q.inputs['A']); l.new(fac, q.inputs['Factor']); q.inputs['B'].default_value = (*b, 1); return q.outputs['Result']
    grain, cloud, spots = tex(38, 4, (1, 1, 0.045)), tex(3.5, 5, (1, 1, 0.6)), tex(26, 3, (1, 1, 0.45))
    d = n.new('ShaderNodeVectorMath'); d.operation = 'DISTANCE'; d.inputs[1].default_value = (x - 0.33, D - 0.05, 1.05); l.new(geo.outputs['Position'], d.inputs[0])
    hand = do('MULTIPLY', ramp(d.outputs['Value'], 0.05, 0.26, 1, 0), ramp(cloud, 0.35, 0.6, 0.45, 1))
    kick = do('MULTIPLY', ramp(sep.outputs[2], 0.08, 0.4, 1, 0), ramp(spots, 0.3, 0.62, 0.35, 1))
    c = p.inputs['Base Color'].links[0].from_socket
    c = tint(c, (0.72, 0.7, 0.62), ramp(grain, 0.35, 0.7, 0, 0.7), 'MULTIPLY')
    c = tint(c, (0.68, 0.68, 0.64), ramp(cloud, 0.4, 0.66, 0, 0.7), 'MULTIPLY')
    c = tint(c, (0.03, 0.024, 0.014), do('MULTIPLY', do('MAXIMUM', hand, kick), 0.72))
    chips = do('MULTIPLY', ramp(spots, 0.7, 0.715, 0, 1), ramp(sep.outputs[2], 0.15, 1.3, 1, 0.25))
    c = tint(c, (0.55, 0.42, 0.26), chips)
    l.new(c, p.inputs['Base Color'])
    l.new(do('ADD', ramp(grain, 0.3, 0.7, 0.2, 0.42), do('MULTIPLY', kick, 0.3)), p.inputs['Roughness'])
    b = n.new('ShaderNodeBump'); b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = 0.5, 0.004
    l.new(do('SUBTRACT', grain, do('MULTIPLY', chips, 0.5)), b.inputs['Height']); l.new(p.inputs['Normal'].links[0].from_socket, b.inputs['Normal']); l.new(b.outputs[0], p.inputs['Normal'])
    return m


def ironing_board(steel):
    """Folded flat, legs behind, the cover scorched years ago. Built upright, facing the window."""
    wide, tall_, v = 0.18, 1.24, []
    hw = lambda q: wide * (1 - max(0, (q - 0.52) / 0.48) ** 2.3) ** 0.55 * min(1, 0.86 + q * 6)
    n, m = 12, 60
    for j in range(m + 1):
        for i in range(n + 1): v.append((hw(j / m) * (2 * i / n - 1), tall_ * j / m, 0.006 * (1 - (2 * i / n - 1) ** 6)))
    def cover(x, y, np):
        X, Y = (x - 0.5) * 0.36, y * tall_
        c = np.ones(x.shape + (3,)) * (0.08, 0.27, 0.27)
        rng = np.random.default_rng(12)
        for a in range(9):
            for b in range(4):
                fx, fy, s = -0.17 + b * 0.115 + (a % 2) * 0.057 + rng.normal(0, 0.006), 0.05 + a * 0.145 + rng.normal(0, 0.012), rng.uniform(0.034, 0.05)
                d, t = np.hypot(X - fx, Y - fy), np.arctan2(Y - fy, X - fx) + rng.uniform(0, 6)
                c[d < s * (0.62 + 0.38 * np.abs(np.cos(t * 3)))] = ((0.75, 0.62, 0.4), (0.66, 0.24, 0.05))[(a + b) % 2]
                c[d < s * 0.27] = (0.55, 0.32, 0.04)
        iy = Y - 0.62; iron = np.maximum(np.abs(X + 0.02) - 0.058 * np.clip((0.2 - iy) / 0.13, 0, 1) ** 0.6, np.maximum(-iy, iy - 0.2))
        burn = np.clip(0.5 - iron / 0.02, 0, 1)[..., None]; c = c * (1 - 0.8 * burn) + 0.8 * burn * np.array((0.13, 0.05, 0.015))
        c *= (0.75 + 0.3 * rng.random(x.shape))[..., None]
        return [c[..., k] for k in range(3)]
    o = mesh('board cover', v, [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(m) for i in range(n)], painted('cover', 0.36, tall_, cover, 0.9)[0], True)
    o.location, o.rotation_euler = (0, 0, 0.13), (math.pi / 2, 0, 0)
    t = o.modifiers.new('t', 'SOLIDIFY'); t.thickness, t.offset = 0.026, -1
    for s in (-1, 1):
        tube('board leg', [(s * 0.1, 0.05, 1.05), (s * 0.12, 0.05, 0.3), (s * 0.15, 0.045, 0.0)], 0.0095, steel)
        lathe('foot', [(0, 0), (0.015, 0), (0.015, 0.045), (0.011, 0.05)], (s * 0.15, 0.045, 0), material('rubber', (0.02, 0.02, 0.02), 0.7), 16)
    for z in (0.06, 0.9): tube('board leg', [(-0.142 if z < 0.5 else -0.1, 0.047, z), (0.142 if z < 0.5 else 0.1, 0.047, z)], 0.008, steel)


def turned_frame(w, h, steel):
    """The back of a big framed picture: stretcher, brown paper, wire, a framer's label"""
    wood = scanned('kitchen_wood', 0.6, tint=(0.62, 0.42, 0.25)); brown = cardboard((0.42, 0.27, 0.13), 9)
    v = [((i / 20 - 0.5) * (w - 0.05), -0.006 - 0.005 * noise.noise(Vector((i * 0.31, j * 0.27, 2))), 0.02 + j / 20 * (h - 0.05)) for j in range(21) for i in range(21)]
    mesh('back paper', v, [(j * 21 + i, j * 21 + i + 1, j * 21 + i + 22, j * 21 + i + 21) for j in range(20) for i in range(20)], brown, True)
    for z in (0, h - 0.045): box('stretcher', (w, 0.03, 0.045), (0, 0, z), wood, 0.004)
    for x in (-1, 1): box('stretcher', (0.045, 0.03, h - 0.09), (x * (w / 2 - 0.0225), 0, 0.045), wood, 0.004)
    tube('picture wire', [(-w / 2 + 0.03, -0.022, h * 0.72), (-w * 0.2, -0.026, h * 0.755), (w * 0.05, -0.03, h * 0.79), (w * 0.25, -0.026, h * 0.75), (w / 2 - 0.03, -0.022, h * 0.71)], 0.0022, steel)
    for x in (-1, 1): lathe('eye', [(0.004, 0), (0.009, 0.002), (0.004, 0.004)], (x * (w / 2 - 0.028), -0.02, h * 0.715), steel, 12).rotation_euler = (math.pi / 2, 0, 0)
    box('framer', (0.12, 0.001, 0.075), (0.08, -0.0135, h * 0.3), material('framer', (0.68, 0.6, 0.44), 0.8), 0, (0, 0.05, 0))
    for z, t in ((h * 0.52, 0.04), (h * 0.1, -0.02)): box('patch', (w * 0.7, 0.001, 0.045), (0, -0.013, z), TAPE, 0, (0, t, 0))


def slipper(wool, lining, sole):
    """A felt mule, heel at the origin, toe towards -y"""
    def rim(t, grow=0.0):  # outline of a foot, t round from the heel
        c, s = math.cos(t), math.sin(t)
        y = -0.125 * (1 - c); w = 0.038 + 0.012 * min(1, -y / 0.16)
        return (w + grow) * s * (1 if s > 0 else 0.93), y - 0.002 + (grow if c > 0 else -grow) * abs(c)
    n = 40; ts = [math.tau * i / n for i in range(n)]
    loft('sole', [[(*rim(t, g), z) for t in ts] for z, g in ((0, 0), (0.002, 0.003), (0.013, 0.003), (0.015, 0))], sole)
    mesh('insole', [(rim(t)[0], rim(t)[1], 0.0155) for t in ts], [tuple(range(n))], lining)
    rows, m, v = 12, 20, []
    for j in range(rows + 1):
        y = -0.115 - 0.134 * (j / rows) ** 0.8
        t = math.acos(max(-1, min(1, 1 + y / 0.125))); hw = rim(t, 0.002)[0]
        top = 0.062 * (1 - (j / rows) ** 2.4) ** 0.6 + 0.012
        for i in range(m + 1):
            a = math.pi * i / m
            v.append((hw * math.cos(a) * (1 + 0.1 * math.sin(a)), y + (0.02 * math.cos(a) ** 2 if j == 0 else 0), 0.012 + top * math.sin(a) ** 0.75))
    o = mesh('upper', v, [(j * (m + 1) + i, j * (m + 1) + i + 1, (j + 1) * (m + 1) + i + 1, (j + 1) * (m + 1) + i) for j in range(rows) for i in range(m)], wool, True); o.modifiers.new('t', 'SOLIDIFY').thickness = 0.005
    tube('cuff', [v[i] for i in range(0, m + 1, 2)], 0.0085, lining)


def tape_gun(red, steel, black):
    """Lying on its side where it was put down"""
    lathe('gun roll', [(0.036, 0.008), (0.053, 0.008), (0.053, 0.056), (0.036, 0.056), (0.036, 0.008)], (0, 0, 0), TAPE, 48)
    lathe('gun hub', [(0, 0), (0.034, 0), (0.034, 0.06), (0.012, 0.062), (0, 0.062)], (0, 0, 0), red, 32)
    box('gun plate', (0.15, 0.034, 0.005), (0.055, 0, 0.0), red, 0.002)
    box('gun head', (0.018, 0.05, 0.062), (0.128, 0.012, 0.0), red, 0.003); box('gun blade', (0.003, 0.028, 0.056), (0.139, 0.035, 0.003), steel, 0)
    lathe('gun roller', [(0, 0), (0.011, 0), (0.011, 0.056), (0, 0.056)], (0.128, -0.028, 0.003), black, 20)
    tube('gun grip', [(0.03, -0.03, 0.028), (0.0, -0.075, 0.028), (-0.022, -0.125, 0.027), (-0.03, -0.165, 0.026)], 0.0165, red)
    mesh('gun tail', [(0.05, 0.02, 0.008), (0.135, 0.05, 0.008), (0.05, 0.02, 0.056), (0.135, 0.05, 0.056), (0.165, 0.052, 0.012), (0.167, 0.054, 0.054)], [(0, 1, 3, 2), (1, 4, 5, 3)], TAPE)


def lino():
    """Checked lino, older than the tenancy. The pale square is where a table stood for years."""
    def draw(x, y, np):
        X, Y, s = x * W, y * D, 0.305
        i, j = np.floor(X / s).astype(int), np.floor((Y + 0.1) / s).astype(int)
        rng = np.random.default_rng(8); tone = rng.random((40, 40))[j % 40, i % 40]
        cream, slate = np.array((0.43, 0.35, 0.235)), np.array((0.05, 0.075, 0.07))
        c = np.where(((i + j) % 2 == 0)[..., None], cream, slate) * (0.82 + 0.32 * tone)[..., None]
        ex, ey = np.abs((X / s) % 1 - 0.5), np.abs(((Y + 0.1) / s) % 1 - 0.5)
        c[np.maximum(ex, ey) > 0.4945] *= 0.35
        grain = rng.random(x.shape); marble = np.sin(X * 31 + 3 * np.sin(Y * 17 + i) + j * 2) * np.sin(Y * 23 + 2 * np.sin(X * 13 + j))
        c *= (0.94 + 0.1 * grain + 0.07 * marble)[..., None]
        worn = np.exp(-((X - 4.2 - 0.25 * np.sin(Y * 2)) / 0.42) ** 2) + np.exp(-((Y - 3.1) / 0.3) ** 2) * (X < 4.5) * (X > 1.6)
        worn = np.clip(worn, 0, 1)[..., None] * (0.5 + 0.5 * rng.random(x.shape))[..., None]
        c = c * (1 - 0.3 * worn) + np.array((0.2, 0.17, 0.125)) * 0.3 * worn
        old = (np.abs(X - 3.75) < 0.5) & (np.abs(Y - 1.0) < 0.36)
        c[old] = c[old] * 0.86 + 0.045
        return [c[..., k] for k in range(3)]
    m, _ = painted('lino', W, D, draw, 0.36)
    n, l = m.node_tree.nodes, m.node_tree.links
    co, t, r = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeMapRange')
    t.inputs['Scale'].default_value, t.inputs['Detail'].default_value = 5, 7
    for i, v in enumerate((0.35, 0.65, 0.24, 0.58)): r.inputs[i + 1].default_value = v
    l.new(co.outputs['Object'], t.inputs['Vector']); l.new(t.outputs[0], r.inputs[0]); l.new(r.outputs[0], n['Principled BSDF'].inputs['Roughness'])
    o = mesh('lino', [(-W / 2, 0, 0.002), (W / 2, 0, 0.002), (W / 2, D, 0.002), (-W / 2, D, 0.002)], [(0, 1, 2, 3)], m)
    return o


def tiles(x0, x1, z0, rows, s=0.1):
    """Hand-set wall tiles, each a hair out of true so they catch the light differently"""
    white = material('tile', (0.66, 0.63, 0.55), 0.09, Coat_Weight=0.4)
    odd = material('tile odd', (0.5, 0.29, 0.06), 0.1, Coat_Weight=0.4)
    box('grout', (x1 - x0, 0.004, rows * s), ((x0 + x1) / 2, D - 0.002, z0), material('grout', (0.23, 0.2, 0.16), 0.95), 0)
    r = random.Random(9)
    for mat, want in ((white, False), (odd, True)):
        v, f = [], []
        for j in range(rows):
            for i in range(round((x1 - x0) / s)):
                if ((i, j) in {(3, 1), (12, 3), (17, 0), (21, 2), (7, 4)}) != want or (i, j) == (15, 4): continue
                cx, cz, a, b, k = x0 + (i + 0.5) * s, z0 + (j + 0.5) * s, r.gauss(0, 0.012), r.gauss(0, 0.012), len(v)
                for q, y in ((s / 2 - 0.0016, 0.004), (s / 2 - 0.0036, 0.0085)):
                    for dx, dz in ((-q, -q), (q, -q), (q, q), (-q, q)):
                        v.append((cx + dx, D - y - (a * dx + b * dz if y > 0.005 else 0), cz + dz))
                f += [(k + 4, k + 5, k + 6, k + 7)] + [(k + e, k + (e + 1) % 4, k + 4 + (e + 1) % 4, k + 4 + e) for e in range(4)]
        mesh('tiles', v, f, mat)


# --- kitchen ---------------------------------------------------------------------------
def kitchen():
    front, y0 = 3.8, 3.8
    door_m = scanned('beige_wall_001', 0.8, tint=(0.86, 0.62, 0.27), sat=0.6, val=1.15, bump=0.3, rough_add=-0.3)
    inside = material('carcass', (0.2, 0.15, 0.09), 0.8)
    kick = material('kick', (0.03, 0.022, 0.018), 0.6)
    chrome = material('chrome', (0.72, 0.72, 0.7), 0.16, 1.0)
    steel = material('steel', (0.55, 0.55, 0.54), 0.32, 1.0)
    enamel = material('enamel', (0.74, 0.72, 0.66), 0.2, Coat_Weight=0.5)
    black = material('iron', (0.012, 0.012, 0.013), 0.55)
    dark = material('oven in', (0.05, 0.045, 0.045), 0.5)

    def carcass(x0, x1):
        w, c = x1 - x0, (x0 + x1) / 2
        for x in (x0 + 0.009, x1 - 0.009): box('unit', (0.018, 0.56, 0.77), (x, y0 + 0.31, 0.1), inside, 0.001)
        for z in (0.1, 0.46): box('unit', (w - 0.036, 0.54, 0.018), (c, y0 + 0.31, z), inside, 0.001)
        box('unit', (w, 0.01, 0.77), (c, D - 0.006, 0.1), inside, 0)
        box('kick', (w, 0.02, 0.1), (c, y0 + 0.07, 0), kick, 0.001)

    def panel(x0, x1, z0, z1, pull='h', swing=0.0, out=0.0):
        w = x1 - x0 - 0.006
        o = box('door', (w, 0.018, z1 - z0 - 0.006), ((x0 + x1) / 2, front - 0.004 - out, z0 + 0.003), door_m, 0.003, (0, 0, swing))
        if swing: o.location.x, o.location.y = x0 + w / 2 * math.cos(swing), front - 0.004 + w / 2 * math.sin(swing)
        z = z1 - 0.06 if z1 - z0 > 0.3 else (z0 + z1) / 2
        cx = (x0 + x1) / 2 if pull == 'h' else (x1 - 0.05 if pull == 'r' else x0 + 0.05)
        L = 0.05 if pull == 'h' else 0.0
        if pull == 'h': tube('pull', [(cx - L, front - 0.012 - out, z), (cx - L, front - 0.04 - out, z), (cx + L, front - 0.04 - out, z), (cx + L, front - 0.012 - out, z)], 0.0045, chrome)
        elif pull: tube('pull', [(cx, front - 0.012, z - 0.09), (cx, front - 0.04, z - 0.085), (cx, front - 0.04, z + 0.005), (cx, front - 0.012, z + 0.01)], 0.0045, chrome)

    carcass(-1.6, -0.8); carcass(-0.8, 0.0); carcass(0.0, 0.3)
    panel(-1.2, -0.8, 0.1, 0.87, 'l')  # its partner on the left came off and never went back
    for z0, z1, o in ((0.1, 0.36, 0), (0.36, 0.55, 0.0), (0.55, 0.71, 0.035), (0.71, 0.87, 0)):
        panel(-0.8, -0.4, z0, z1, 'h', out=o)
    panel(-0.4, 0.0, 0.1, 0.87, 'r'); panel(0.0, 0.3, 0.1, 0.87, None)
    for z in (0.62, 0.2): box('hinge', (0.03, 0.012, 0.045), (-1.575, front + 0.02, z), chrome, 0.002)
    tube('waste', [(-1.35, 4.1, 0.86), (-1.35, 4.1, 0.6), (-1.32, 4.08, 0.53), (-1.26, 4.08, 0.56), (-1.24, 4.1, 0.64), (-1.2, 4.3, 0.66)], 0.02, material('waste', (0.6, 0.58, 0.54), 0.4))
    lathe('bucket', [(0, 0), (0.1, 0), (0.135, 0.22), (0.14, 0.225), (0.13, 0.222), (0.095, 0.01)], (-1.4, 3.98, 0.118), material('bucket', (0.02, 0.09, 0.32), 0.35), 32)
    # Worktop in two runs, either side of the cooker
    wood = scanned('kitchen_wood', 1.2, tint=(0.5, 0.3, 0.17), val=0.9, rough_add=-0.15)
    for a, b in ((-1.62, 0.298),):
        box('worktop', (b - a, 0.63, 0.036), ((a + b) / 2, D - 0.315, TOP - 0.036), wood, 0.004)
    tiles(-1.59, 0.91, TOP + 0.004, 6)
    # Sink, tap, rack
    box('sink', (0.5, 0.42, 0.006), (-1.3, 4.06, TOP), steel, 0.003); box('bowl', (0.4, 0.32, 0.002), (-1.3, 4.04, TOP + 0.0055), black, 0)
    tube('tap', [(-1.3, 4.3, TOP), (-1.3, 4.3, TOP + 0.2), (-1.3, 4.25, TOP + 0.27), (-1.3, 4.15, TOP + 0.26), (-1.3, 4.13, TOP + 0.2)], 0.011, chrome)
    for s, c in ((-1, (0.5, 0.02, 0.02)), (1, (0.02, 0.06, 0.4))):
        lathe('tap top', [(0, 0), (0.016, 0), (0.014, 0.04), (0.026, 0.045), (0.024, 0.065), (0, 0.068)], (-1.3 + s * 0.09, 4.3, TOP), chrome, 20)
        lathe('tap dot', [(0, 0), (0.01, 0), (0, 0.002)], (-1.3 + s * 0.09, 4.3, TOP + 0.068), material('dot', c, 0.3), 16)

    # Cooker, built round a real cavity so the oven lamp has somewhere to be
    cx, w = 0.6, 0.592
    for s in (-1, 1): box('cooker', (0.05, 0.56, 0.86), (cx + s * (w / 2 - 0.025), y0 + 0.3, 0.03), enamel, 0.004)
    box('cooker', (w, 0.02, 0.86), (cx, D - 0.03, 0.03), dark, 0)
    box('oven floor', (0.5, 0.52, 0.02), (cx, y0 + 0.29, 0.24), dark, 0); box('oven top', (0.5, 0.52, 0.02), (cx, y0 + 0.29, 0.63), dark, 0)
    for s in (-1, 1): box('oven side', (0.006, 0.5, 0.4), (cx + s * 0.243, y0 + 0.29, 0.24), dark, 0)
    box('drawer', (w, 0.03, 0.17), (cx, front - 0.005, 0.04), enamel, 0.006)
    box('panel', (w, 0.05, 0.165), (cx, front + 0.005, 0.7), enamel, 0.006)
    box('hob', (w, 0.6, 0.03), (cx, D - 0.32, 0.865), enamel, 0.008)
    for z, h in ((0.225, 0.085), (0.585, 0.1)): box('oven door', (w, 0.04, h), (cx, front - 0.015, z), enamel, 0.005)
    for s in (-1, 1): box('oven door', (0.09, 0.04, 0.29), (cx + s * (w / 2 - 0.045), front - 0.015, 0.302), enamel, 0.003)
    glass = clear_glass('pane oven', (0.86, 0.8, 0.7), 0.07)
    box('shade oven glass', (0.42, 0.004, 0.3), (cx, front - 0.014, 0.298), glass, 0)
    tube('oven handle', [(cx - 0.23, front - 0.03, 0.655), (cx - 0.23, front - 0.07, 0.66), (cx, front - 0.074, 0.66), (cx + 0.23, front - 0.07, 0.66), (cx + 0.23, front - 0.03, 0.655)], 0.009, chrome)
    for i in range(5):
        x = cx - 0.2 + i * 0.1
        k = lathe('knob', [(0, 0), (0.021, 0), (0.021, 0.006), (0.016, 0.009), (0.0145, 0.026), (0, 0.028)], (x, front - 0.02, 0.785), black, 28); k.rotation_euler = (math.pi / 2, 0, 0)
        t = box('knob mark', (0.003, 0.004, 0.012), (x, front - 0.0475, 0.785), enamel, 0); t.rotation_euler = (0, (0.0, 1.3, 0.0, 0.0, 2.2)[i], 0)
    for z in (0.36, 0.49):  # racks
        for i in range(13): tube('rack', [(cx - 0.23 + i * 0.0383, y0 + 0.07, z), (cx - 0.23 + i * 0.0383, y0 + 0.5, z)], 0.002, chrome)
        tube('rack', [(cx - 0.24, y0 + 0.07, z), (cx + 0.24, y0 + 0.07, z)], 0.003, chrome)
    pastry((cx, y0 + 0.25, 0.366), 0.19, (0.26, 0.125, 0.022), steel)
    lamp('oven', (cx + 0.1, y0 + 0.17, 0.585), 24, kelvin(2300), 0.02)
    lathe('oven bulb', [(0, 0), (0.014, 0.004), (0.016, 0.016), (0, 0.03)], (cx + 0.17, D - 0.075, 0.56), glow('oven bulb', kelvin(2300), 25), 16).lightgroup = group('oven')

    # Hob
    hob = 0.895
    for i, (x, y, r) in enumerate(((0.46, 3.94, 0.052), (0.74, 3.94, 0.04), (0.46, 4.2, 0.036), (0.74, 4.2, 0.05))):
        lathe('burner', [(0, 0), (r * 1.5, 0), (r * 1.45, 0.005), (r, 0.006), (r, 0.018), (r * 0.9, 0.024), (0, 0.025)], (x, y, hob), black, 40)
        for a in range(4):
            c, s = math.cos(a * math.pi / 2 + 0.785), math.sin(a * math.pi / 2 + 0.785)
            tube('grate', [(x + c * 0.125, y + s * 0.125, hob), (x + c * 0.12, y + s * 0.12, hob + 0.045), (x + c * 0.03, y + s * 0.03, hob + 0.047)], 0.0045, black)
    blue = glow('gas flame', (0.03, 0.15, 1.0), 7)
    for i in range(26):
        a = math.tau * i / 26
        o = lathe('gas flame', [(0, 0), (0.0055, 0.006), (0.005, 0.016), (0, 0.036 + 0.006 * Q.random())], (0.46 + 0.053 * math.cos(a), 3.94 + 0.053 * math.sin(a), hob + 0.014), blue, 8)
        o.rotation_euler = (-0.95 * math.sin(a), 0.95 * math.cos(a), 0); o.lightgroup = group('gas'); o.visible_shadow = o.visible_diffuse = False
    lamp('gas', (0.46, 3.68, hob + 0.10), 12, (0.12, 0.3, 1.0), 0.04)
    place('brass_pot_02', (0.46, 3.94, hob + 0.052), 0.15, 0.82)
    lathe('simmer', [(0, 0), (0.105, 0)], (0.46, 3.94, hob + 0.052 + 0.06), material('butter', (0.6, 0.3, 0.05), 0.12, Coat_Weight=0.8), 32)
    # Double teapot on the back ring
    def pot(z, r, h, spout=True):
        lathe('teapot', [(0, 0), (r * 0.96, 0), (r, 0.008), (r * 1.02, h * 0.35), (r * 0.9, h * 0.75), (r * 0.68, h), (r * 0.7, h + 0.004), (r * 0.5, h + 0.004)], (0.74, 4.2, z), chrome, 48)
        a = -2.2
        c, s = math.cos(a), math.sin(a)
        tube('spout', [(0.74 + c * r * 0.9, 4.2 + s * r * 0.9, z + h * 0.35), (0.74 + c * r * 1.35, 4.2 + s * r * 1.35, z + h * 0.6), (0.74 + c * r * 1.6, 4.2 + s * r * 1.6, z + h * 0.98)], 0.0095, chrome)
        tube('grip', [(0.74 + r * 0.85, 4.18, z + h * 0.85), (0.74 + r * 1.5, 4.16, z + h * 0.85), (0.74 + r * 1.62, 4.16, z + h * 0.5), (0.74 + r * 1.3, 4.16, z + h * 0.15)], 0.009, black)
    pot(hob + 0.05, 0.095, 0.14); pot(hob + 0.196, 0.07, 0.1)
    lathe('lid', [(0.05, 0), (0.045, 0.012), (0.012, 0.022), (0.008, 0.032), (0.014, 0.042), (0, 0.05)], (0.74, 4.2, hob + 0.299), chrome, 32)
    # Gas pipe, painted over by every landlord
    pipe = material('pipe', (0.5, 0.43, 0.33), 0.45)
    tube('pipe', [(0.965, D - 0.03, 0.1), (0.965, D - 0.03, 1.5), (0.965, D - 0.03, 2.9)], 0.011, pipe)
    for z in (0.5, 1.4, 2.3): box('clip', (0.05, 0.03, 0.014), (0.965, D - 0.018, z), pipe, 0.003)

    # Wall cupboard with its door open on almost nothing
    x0, x1, z0, z1 = -1.56, -0.86, 1.62, 2.24
    c, dep = (x0 + x1) / 2, 0.3
    for x in (x0, x1): box('cupboard', (0.018, dep, z1 - z0), (x, D - dep / 2, z0), door_m, 0.002)
    for z in (z0, 1.93, z1 - 0.018): box('cupboard', (x1 - x0, dep, 0.018), (c, D - dep / 2, z), door_m if z != 1.93 else inside, 0.002)
    box('cupboard', (x1 - x0, 0.006, z1 - z0), (c, D - 0.004, z0), inside, 0)
    a = -1.95
    box('cupboard door', (x1 - x0, 0.018, z1 - z0), (x1 + (x1 - x0) / 2 * -math.cos(a), D - dep + (x1 - x0) / 2 * math.sin(a) * 0.98, z0), door_m, 0.003, (0, 0, -a))
    place('tea_set_01', (-1.36, 4.22, z0 + 0.019), 2.4, 1.0, pick=0); place('long_life_food', (-1.12, 4.22, z0 + 0.019), 0.3, 0.95, pick=3)
    place('jug_01', (-1.28, 4.24, 1.949), 0.4, 0.8)
    return dict(chrome=chrome, steel=steel, enamel=enamel, black=black)


def pastry(at, r, crust, steel):
    """A coil of rolled pastry in a round tin"""
    lathe('tin', [(0, 0), (r, 0), (r + 0.014, 0.032), (r + 0.019, 0.032), (r + 0.004, -0.003), (0, -0.003)], at, steel, 56)
    turns, n = 4.2, 150
    pitch = (r - 0.02) / turns
    pts = [((0.012 + pitch * t) * math.cos(math.tau * t), (0.012 + pitch * t) * math.sin(math.tau * t)) for t in [turns * i / n for i in range(n + 1)]]
    rings = []
    for i, (x, y) in enumerate(pts):
        a, b = pts[max(0, i - 1)], pts[min(n, i + 1)]
        t = Vector((b[0] - a[0], b[1] - a[1], 0)).normalized(); s = Vector((-t.y, t.x, 0))
        k = pitch * 0.53 * (1 + 0.1 * noise.noise(Vector((x * 40, y * 40, 1)))) * (0.4 if i in (0, n) else 1)
        rings.append([Vector((x, y, 0.004 + k * 0.85)) + (s * math.cos(q * math.tau / 10) + Vector((0, 0, 0.85 * math.sin(q * math.tau / 10)))) * k for q in range(10)])
    m = material('crust', crust, 0.55); nt = m.node_tree; t, x = nt.nodes.new('ShaderNodeTexNoise'), nt.nodes.new('ShaderNodeMix')
    t.inputs['Scale'].default_value = 34; x.data_type = 'RGBA'
    x.inputs['A'].default_value, x.inputs['B'].default_value = (*[v * 0.5 for v in crust], 1), (*[min(1, v * 1.5) for v in crust], 1)
    nt.links.new(t.outputs[0], x.inputs['Factor']); nt.links.new(x.outputs['Result'], nt.nodes['Principled BSDF'].inputs['Base Color'])
    loft('coil', rings, m).location = at


def coat(x, y, z):
    """A duffel coat hung by its loop, one sleeve caught in front, and a scarf pushed over the top"""
    wool = scanned('poly_wool_herringbone', 0.35, tint=(0.09, 0.14, 0.26), sat=0.5, val=1.2, bump=1.2, sheen=0.3)
    n, rings = 72, []
    for j in range(30):
        k = j / 29
        half = 0.05 + 0.185 * min(1, (k / 0.2)) ** 0.6 + 0.055 * k
        deep = 0.03 + 0.07 * min(1, k / 0.16) ** 0.7 + 0.02 * k
        ring = []
        for i in range(n):
            a = math.tau * i / n
            c, s = math.cos(a), math.sin(a)
            fold = (0.016 * math.sin(a * 7 + 1.2 + k) + 0.011 * math.sin(a * 11 + 3 * k)) * min(1, k * 1.8)
            px, py = (half + fold) * c, -deep * 0.5 + (deep * 0.5 + fold * 0.9) * s
            ring.append((x + px + 0.014 * math.sin(k * 4), min(y - 0.004, y + py - 0.01), z - 1.02 * k + 0.012 * math.sin(a * 3 + 1) * k))
        rings.append(ring)
    o = loft('coat', rings, wool); o.modifiers.new('s', 'SUBSURF').render_levels = 1
    for s, swing in ((-1, 0.0), (1, 0.1)):  # sleeves
        rr = []
        for j in range(22):
            k = j / 21
            cx, cy = x + s * (0.155 + 0.1 * math.sin(k * 2.0) - swing * k), y - 0.06 - 0.055 * math.sin(k * 1.7) - (0.05 * k if s > 0 else 0)
            r = (0.074 - 0.018 * k) * min(1, (k + 0.012) / 0.14) ** 0.5
            rr.append([(cx + (r + 0.007 * math.sin(k * 26 + q)) * math.cos(q * math.tau / 20), cy + 0.72 * (r + 0.006 * math.sin(k * 22 + q * 0.7)) * math.sin(q * math.tau / 20), z - 0.085 - 0.635 * k) for q in range(20)])
        rr.append([(cx, cy, z - 0.7)] * 20)
        loft('sleeve', rr, wool)
    edge = material('placket', (0.012, 0.018, 0.035), 0.9)
    tube('placket', [(x + 0.01, y - 0.112, z - 0.2), (x + 0.02, y - 0.13, z - 0.55), (x + 0.0, y - 0.14, z - 0.99)], 0.0045, edge)
    horn, cord = material('horn', (0.5, 0.33, 0.15), 0.3), material('cord', (0.42, 0.3, 0.16), 0.9)
    for i in range(3):
        zz = z - 0.33 - i * 0.17
        tube('toggle', [(x - 0.03, y - 0.14, zz), (x + 0.045, y - 0.142, zz + 0.004)], 0.009, horn)
        tube('loop', [(x - 0.09, y - 0.125, zz), (x - 0.02, y - 0.142, zz + 0.006), (x + 0.07, y - 0.135, zz)], 0.003, cord)
    for s in (-1, 1): box('pocket', (0.13, 0.012, 0.14), (x + s * 0.13, y - 0.118, z - 0.86), wool, 0.005, (0.06, 0, -s * 0.12))
    # Hood, slumped behind the loop
    loft('hood', [[(x + (0.13 * math.sin(math.pi * (0.12 + 0.86 * k)) + 0.01 * math.sin(q)) * math.cos(q * math.tau / 24), y - 0.07 + 0.055 * math.sin(math.pi * (0.12 + 0.86 * k)) * math.sin(q * math.tau / 24), z + 0.04 - 0.25 * k) for q in range(24)] for k in [i / 12 for i in range(13)]], wool)
    # Scarf in broad stripes
    knit = [scanned('caban', 0.3, tint=t, sat=0.6) for t in ((0.85, 0.36, 0.05), (0.8, 0.7, 0.5))]
    for s, L in ((-1, 0.62), (1, 0.44)):
        rows, across, rr = 60, 14, []
        for j in range(rows + 1):
            k = j / rows
            cx, cy = x + s * (0.03 + 0.075 * math.sin(min(1, k * 1.6) * 1.5)), y - 0.1 - 0.075 * math.sin(min(1, k * 3) * 1.57)
            rr.append([(cx + (i / across - 0.5) * (0.13 - 0.02 * k) + 0.005 * math.sin(k * 9 + s), cy - 0.011 * math.sin(i * 0.9 + s + k * 2), z + 0.045 - k * L) for i in range(across + 1)])
        o = loft('scarf', rr, knit[0], False); o.data.materials.append(knit[1])
        o.data.polygons.foreach_set('material_index', [int(j * L / rows / 0.075) % 2 for j in range(rows) for i in range(across)])
        o.modifiers.new('t', 'SOLIDIFY').thickness = 0.011
        for i in range(0, across + 1): tube('fringe', [rr[-1][i], (rr[-1][i][0] + 0.004 * math.sin(i * 2), rr[-1][i][1], rr[-1][i][2] - 0.045)], 0.0028, knit[int(L / 0.0751) % 2])


def television(at, turn):
    s = 1.12
    place('Television_01', at, turn, s)
    dg = bpy.context.evaluated_depsgraph_get()
    f, side = Vector((math.sin(turn), -math.cos(turn), 0)), Vector((math.cos(turn), math.sin(turn), 0))
    def show(x, y, np):
        X, Y = x * 1.33, y
        ice = np.clip((0.42 - Y) * 14, 0, 1)
        c = np.zeros(x.shape + (3,)) + np.array((0.015, 0.03, 0.12))
        rng = np.random.default_rng(3)
        for _ in range(26):  # lights beyond the rink
            bx, by, r = rng.uniform(0, 1.33), rng.uniform(0.55, 0.98), rng.uniform(0.015, 0.045)
            c += np.clip((r - np.hypot(X - bx, Y - by)) / 0.018 + 0.5, 0, 1)[..., None] * np.array(((0.3, 0.45, 0.9), (0.9, 0.55, 0.25), (0.5, 0.7, 1.0))[rng.integers(3)]) * 0.55
        spot = np.exp(-(((X - 0.68) / 0.42) ** 2 + ((Y - 0.22) / 0.13) ** 2))
        c = c * (1 - ice[..., None]) + ice[..., None] * (np.array((0.2, 0.36, 0.75)) + spot[..., None] * np.array((0.75, 0.7, 0.5)))
        def limb(x0, y0, x1, y1, r0, r1, col):
            t = np.clip(((X - x0) * (x1 - x0) + (Y - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2), 0, 1)
            c[np.hypot(X - x0 - t * (x1 - x0), Y - y0 - t * (y1 - y0)) < r0 + t * (r1 - r0)] = col
        red, pale, ink = (0.95, 0.1, 0.16), (0.95, 0.7, 0.55), (0.02, 0.025, 0.05)
        limb(0.86, 0.5, 0.88, 0.18, 0.035, 0.018, ink); limb(0.86, 0.5, 0.98, 0.2, 0.035, 0.018, ink); limb(0.85, 0.68, 0.86, 0.5, 0.05, 0.04, ink); limb(0.85, 0.66, 0.66, 0.6, 0.02, 0.014, ink); limb(0.85, 0.78, 0.85, 0.79, 0.035, 0.035, pale)
        limb(0.6, 0.46, 0.66, 0.16, 0.026, 0.013, pale); limb(0.6, 0.46, 0.3, 0.5, 0.026, 0.012, pale); limb(0.58, 0.62, 0.6, 0.47, 0.036, 0.085, red); limb(0.57, 0.64, 0.42, 0.76, 0.016, 0.01, pale); limb(0.57, 0.73, 0.57, 0.735, 0.032, 0.032, pale)
        c *= (0.86 + 0.14 * np.sin(Y * 720))[..., None] * (1 - 0.45 * (np.hypot(X - 0.66, Y - 0.5) / 0.8) ** 3)[..., None]
        return [c[..., i] for i in range(3)]
    m, _ = painted('broadcast', 0.4, 0.3, show, 0.3)
    n, l = m.node_tree.nodes, m.node_tree.links; p = n['Principled BSDF']
    img = p.inputs['Base Color'].links[0].from_socket
    l.remove(p.inputs['Base Color'].links[0]); p.inputs['Base Color'].default_value = (0, 0, 0, 1)
    l.new(img, p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value = 1.9
    x0, x1, z0, z1, nx, nz, v = -0.247 * s, 0.098 * s, 0.098 * s, 0.37 * s, 16, 12, []
    for j in range(nz + 1):
        for i in range(nx + 1):
            x, z = x0 + (x1 - x0) * i / nx, z0 + (z1 - z0) * j / nz
            o = Vector(at) + side * x + Vector((0, 0, z)) + f * 0.6
            hit, q, *_ = bpy.context.scene.ray_cast(dg, o, -f, distance=1.0)
            v.append((x, z, (q - Vector(at)).dot(f) + 0.005 if hit else 0.26))
    o = mesh('picture', v, [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(nz) for i in range(nx)], m, True)
    o.location, o.rotation_euler, o.lightgroup = at, (math.pi / 2, 0, turn), group('tv')
    o.visible_diffuse = False  # the lamp in front of it lights the room, with far less noise
    a = lamp('tv', Vector(at) + side * -0.09 + f * 0.4 + Vector((0, 0, 0.26)), 90, (0.33, 0.55, 1.0), kind='AREA', size=(0.4, 0.3), rot=(math.pi / 2 - 0.25, 0, turn - 0.32 + math.pi))
    a.visible_camera = False
    chrome = material('aerial', (0.7, 0.7, 0.7), 0.2, 1.0)
    c = Vector(at) + Vector((0, 0, 0.5)) - f * 0.1
    lathe('aerial foot', [(0, 0), (0.05, 0), (0.045, 0.02), (0.015, 0.035), (0, 0.036)], c - Vector((0, 0, 0.012)), material('aerial foot', (0.02, 0.02, 0.02), 0.4), 28)
    for d, L in ((-0.62, 0.52), (0.4, 0.62)):
        tube('aerial', [c + Vector((0, 0, 0.02)), c + side * math.sin(d) * L + Vector((0, 0, math.cos(d) * L))], 0.0024, chrome)
    lathe('foil', [(0, -0.02), (0.02, -0.012), (0.023, 0.01), (0, 0.022)], c + side * math.sin(0.4) * 0.62 + Vector((0, 0, math.cos(0.4) * 0.62)), material('foil', (0.8, 0.8, 0.8), 0.25, 1.0), 7)


def build(cast=True):
    global BOARDS, INK, STAMP, TAPE
    BOARDS = [cardboard(c, i) for i, c in enumerate(((0.43, 0.27, 0.14), (0.53, 0.345, 0.18), (0.35, 0.205, 0.1)))]
    INK, STAMP = material('ink', (0.012, 0.011, 0.016), 0.5), material('stamp', (0.16, 0.065, 0.03), 0.85)
    TAPE = material('parcel tape', (0.3, 0.165, 0.06), 0.16, Coat_Weight=0.7)

    trim = shell(wall=(0.2, 0.125, 0.46), trim=(0.8, 0.76, 0.69), ceiling=(0.4, 0.355, 0.32), wainscot=False)
    back = next(o for o in bpy.data.objects if o.name == 'back')
    old = back.data.materials[0]
    back.data.materials[0] = half_painted(old)
    ghosts = ((1.74, 1.28, 0.6, 0.8, 0.012), (2.72, 1.88, 0.3, 0.38, -0.03))
    for o in [o for o in bpy.data.objects if o.name.startswith('side')]:
        o.data.materials[0] = lived_in(old, ghosts if o.location.x > 0 else (), 21 if o.location.x > 0 else 22)
    lino()
    before = set(bpy.data.objects); door(trim, DOOR); gloss = old_gloss(DOOR)
    for o in set(bpy.data.objects) - before:
        if o.name.split('.')[0] in ('door', 'stile', 'rail', 'field'): o.data.materials[0] = gloss
    m = kitchen()
    chrome, steel, black = m['chrome'], m['steel'], m['black']
    before = set(bpy.data.objects)
    coat(DOOR + 0.02, D - 0.075, 1.74)
    bpy.context.view_layer.update()
    flatten = Matrix.Translation((0, D - 0.075, 0)) @ Matrix.Diagonal((1, 0.6, 1, 1)) @ Matrix.Translation((0, 0.075 - D, 0))  # it hangs flat to the door
    for o in set(bpy.data.objects) - before: o.matrix_world = flatten @ o.matrix_world
    tube('hook', [(DOOR + 0.02, D - 0.05, 1.8), (DOOR + 0.02, D - 0.1, 1.76), (DOOR + 0.02, D - 0.12, 1.8)], 0.006, chrome)

    # Paint tests on the violet: nobody chose
    for i, (x, z, c) in enumerate(((0.05, 1.68, (0.82, 0.45, 0.1)), (0.29, 1.695, (0.8, 0.25, 0.13)), (0.3, 1.94, (0.28, 0.42, 0.24)))):
        paint = scanned('beige_wall_001', 1.0, tint=c, sat=0.4, val=1.3)
        for k in range(4):  # four strokes of a two-inch brush each
            e, tilt_ = [Q.uniform(0.097, 0.102) for _ in range(2)], Q.uniform(-0.05, 0.05)
            v = [(x + sg * (e[sg > 0] + Q.uniform(-0.002, 0.002)), D - 0.0012 - k * 0.0002, z + 0.075 - k * 0.047 - 0.027 + 0.054 * q / 9 + sg * tilt_ * 0.1) for sg in (-1, 1) for q in range(10)]
            mesh('test', v, [(q, q + 10, q + 11, q + 1) for q in range(9)], paint)
    # A calendar nobody has turned
    paper = material('paper', (0.72, 0.67, 0.56), 0.8); ink2 = material('ink blue', (0.03, 0.05, 0.2), 0.6)
    def scene(x, y, np):
        sky = np.array((0.75, 0.42, 0.18)) * (0.5 + y[..., None]) ; hill = 0.4 + 0.12 * np.sin(x * 7) + 0.03 * np.sin(x * 23)
        c = np.where((y < hill)[..., None], np.array((0.33, 0.1, 0.025)), sky); c[y < hill - 0.2] = (0.12, 0.06, 0.03)
        c[np.hypot((x - 0.7) * 1.4, y - 0.68) < 0.1] = (0.95, 0.75, 0.35)
        return [c[..., i] for i in range(3)]
    cx, cz, cy = 0.68, 1.64, D - 0.008
    flat('calendar', 0.27, 0.4, (cx, cy, cz), paper, (math.pi / 2 - 0.01, 0.02, 0), 0.004)
    flat('calendar', 0.25, 0.17, (cx, cy - 0.005, cz + 0.215), painted('october', 0.25, 0.17, scene, 0.4)[0])
    words('OCTOBER', 0.034, (cx, cy - 0.007, cz + 0.17), INK)
    for r_ in range(5):
        for k in range(7):
            if (r_ == 0 and k < 3) or (r_ == 4 and k > 5): continue
            words(str(r_ * 7 + k - 2), 0.018, (cx - 0.105 + k * 0.035, cy - 0.007, cz + 0.142 - r_ * 0.031), INK)
    lathe('nail', [(0, 0), (0.004, 0), (0, 0.003)], (cx, cy - 0.006, cz + 0.39), chrome, 10).rotation_euler = (math.pi / 2, 0, 0)
    # Blue glass eye over the door
    z = 2.36
    for r_, c, off in ((0.058, (0.008, 0.03, 0.4), 0.012), (0.036, (0.75, 0.75, 0.72), 0.016), (0.024, (0.05, 0.3, 0.6), 0.019), (0.012, (0.005, 0.005, 0.01), 0.022)):
        e = lathe('glass bead', [(0, 0.004), (r_ * 0.7, 0.003), (r_, 0)], (DOOR, D - off, z), material('bead', c, 0.06, Coat_Weight=1.0), 40); e.rotation_euler = (math.pi / 2, 0, 0)
    tube('bead thread', [(DOOR, D - 0.012, z + 0.05), (DOOR, D - 0.006, z + 0.13)], 0.0018, ink2)

    # On the worktop
    def card(x, y, np):
        c = np.ones(x.shape + (3,)) * (0.74, 0.56, 0.30); rng = np.random.default_rng(6)
        X, Y = x * 0.17, y * 0.125
        c *= (0.95 + 0.07 * rng.random(x.shape))[..., None]
        c[np.abs(Y - 0.103) < 0.0006] = (0.5, 0.08, 0.06)
        for i in range(5):
            y0, end = 0.087 - i * 0.0168, 0.158 - 0.05 * rng.random()
            c[np.abs(Y - y0 + 0.0035) < 0.0002] = (0.45, 0.5, 0.55)
            w_ = 0.003 * np.sin(X * 620 + 4 * np.sin(X * 130 + i)) + 0.001 * np.sin(X * 1700 + i * 2)
            gap = np.sin(X * 210 + 5 * np.sin(X * 60 + i * 3)) > -0.72
            c[(np.abs(Y - y0 - w_) < 0.0017) & gap & (X > 0.012) & (X < end)] = (0.03, 0.05, 0.2)
        w_ = 0.0028 * np.sin(X * 520 + 2 * np.sin(X * 90)); c[(np.abs(Y - 0.112 - w_) < 0.0022) & (X > 0.012) & (X < 0.1)] = (0.03, 0.05, 0.2)
        ring = np.abs(np.hypot(X - 0.13, Y - 0.03) - 0.022); c[ring < 0.0018] *= (0.72, 0.6, 0.45)
        c[np.hypot(X - 0.05, (Y - 0.05) * 1.3) < 0.013] *= (0.86, 0.78, 0.62)
        return [c[..., i] for i in range(3)]
    for x, t in ((-0.785, 0.4), (-0.665, -0.5)): place('long_life_food', (x, 4.262, TOP), t, 0.92, pick=3)
    flat('card', 0.23, 0.17, (-0.72, D - 0.088, TOP + 0.111), painted('card', 0.23, 0.17, card, 0.7)[0], (math.pi / 2 - 0.40, 0, 0.05), 0.003)
    flour = material('flour', (0.86, 0.82, 0.74), 1.0)
    fn, fl = flour.node_tree.nodes, flour.node_tree.links
    fc, fm, fd, fz, fa, fr = (fn.new('ShaderNode' + k_) for k_ in ('TexCoord', 'VectorMath', 'VectorMath', 'TexNoise', 'Math', 'MapRange'))
    fm.operation, fm.inputs[1].default_value, fd.operation = 'MULTIPLY_ADD', (2, 2, 0), 'LENGTH'; fm.inputs[2].default_value = (-1, -1, 0)
    fz.inputs['Scale'].default_value, fz.inputs['Detail'].default_value, fa.operation, fa.inputs[1].default_value = 45, 8, 'MULTIPLY_ADD', 1.5
    for i_, v_ in enumerate((1.25, 0.75, 0, 0.9)): fr.inputs[i_ + 1].default_value = v_
    fl.new(fc.outputs['Generated'], fm.inputs[0]); fl.new(fm.outputs[0], fd.inputs[0]); fl.new(fc.outputs['Object'], fz.inputs['Vector']); fl.new(fz.outputs[0], fa.inputs[0]); fl.new(fd.outputs['Value'], fa.inputs[2])
    fl.new(fa.outputs[0], fr.inputs[0]); fl.new(fr.outputs[0], fn['Principled BSDF'].inputs['Alpha'])
    for i in range(6): blob('flour', (-0.3 + Q.uniform(-0.3, 0.26), 4.02 + Q.uniform(-0.12, 0.12), TOP), Q.uniform(0.09, 0.2), Q.uniform(0.06, 0.12), i, flour, 0.0005 + i * 0.0002, ragged=0.2)
    place('wooden_cutting_board', (-0.22, 4.13, TOP + 0.002), 0.06, 0.95)
    dough = material('dough', (0.8, 0.66, 0.42), 0.6, Subsurface_Weight=0.2)
    lathe('dough', [(0, 0.05), (0.03, 0.048), (0.055, 0.03), (0.06, 0.012), (0.05, 0)], (-0.32, 4.13, TOP + 0.036), dough, 32)
    pin = scanned('kitchen_wood', 0.5, tint=(0.8, 0.55, 0.32))
    tube('rolling pin', [(-0.27, 4.2, TOP + 0.054), (-0.15, 4.13, TOP + 0.054), (-0.03, 4.06, TOP + 0.05)], 0.013, pin)
    place('wooden_bowl_01', (-0.92, 3.97, TOP), 0.5, 0.85)
    for x, y, zz, t in ((-0.96, 3.95, 0.03, 0.4), (-0.87, 3.99, 0.028, 2.0), (-0.92, 3.91, 0.05, 1.0)): place('yellow_onion', (x, y, TOP + zz), t, 0.95, tilt=(0.3 * t, 0.2))
    place('food_pomegranate_01', (-0.7, 3.9, TOP), 0.8, 0.8)
    place('lemon', (-0.6, 3.86, TOP), 0.8, 0.9, tilt=(1.5, 0)); place('long_life_food', (0.06, 4.24, TOP), 0.2, 1.0, pick=1); place('long_life_food', (0.2, 4.2, TOP), 0.5, 1.0, pick=0)
    def bag(x, y):  # flour in its paper bag, top rolled down
        o = [[(x + (0.062 + 0.006 * math.sin(k * 9)) * (1 - 0.1 * k) * max(-0.92, min(0.92, 1.35 * math.cos(q * math.tau / 32))) / 0.92, y + 0.042 * (1 - 0.72 * max(0, k - 0.6) / 0.4) * max(-0.92, min(0.92, 1.35 * math.sin(q * math.tau / 32))) / 0.92, TOP + 0.21 * k) for q in range(32)] for k in [i / 10 for i in range(11)]]
        loft('flour bag', o, scanned('beige_wall_001', 0.3, tint=(1.0, 0.94, 0.8), sat=0.3, val=1.6))
        box('flour bag fold', (0.115, 0.02, 0.022), (x, y, TOP + 0.2), scanned('beige_wall_001', 0.3, tint=(1.0, 0.94, 0.8), sat=0.3, val=1.6), 0.004)
        blob('label', (x, y - 0.0425, TOP + 0.1), 0.036, 0.036, 1.0, material('label', (0.6, 0.05, 0.04), 0.7), 0.001, 'xz', 0.0); words('UN', 0.036, (x, y - 0.045, TOP + 0.088), paper)
    bag(-0.515, 4.31)
    green = material('oil', (0.16, 0.2, 0.02), 0.08, Transmission_Weight=0.75, IOR=1.45)
    lathe('oil bottle', [(0, 0), (0.036, 0), (0.038, 0.01), (0.038, 0.17), (0.016, 0.215), (0.014, 0.27), (0, 0.27)], (0.13, 4.28, TOP), green, 32); lathe('cap', [(0.016, 0), (0.016, 0.024), (0, 0.025)], (0.13, 4.28, TOP + 0.262), material('cap', (0.5, 0.35, 0.05), 0.35), 20)
    for i in range(5): place('tea_set_01', (-1.05 + i * 0.026, 4.24, TOP + 0.02), 0.0, 1.0, pick=2 if i % 2 else 4, tilt=(0, 1.35))  # rack
    for x in (-1.11, -0.89): tube('rack', [(x, 4.14, TOP + 0.01), (x, 4.14, TOP + 0.09), (x, 4.35, TOP + 0.09), (x, 4.35, TOP + 0.01)], 0.003, chrome)
    for y in (4.16, 4.33): tube('rack', [(-1.11, y, TOP + 0.02), (-0.89, y, TOP + 0.02)], 0.003, chrome)
    towel = scanned('fabric_pattern_07', 0.3, sat=1.1)
    v = [(0.06 + 0.18 * i / 16 + 0.004 * math.sin(j * 0.7), 3.748 - 0.008 * math.sin(i * 1.3) * (j / 20), 0.775 - 0.36 * j / 20 + 0.012 * math.sin(i * 0.4)) for j in range(21) for i in range(17)]
    mesh('towel', v, [(j * 17 + i, j * 17 + i + 1, j * 17 + i + 18, j * 17 + i + 17) for j in range(20) for i in range(16)], towel, True).modifiers.new('t', 'SOLIDIFY').thickness = 0.004
    tube('towel rail', [(0.03, 3.79, 0.78), (0.03, 3.755, 0.78), (0.27, 3.755, 0.78), (0.27, 3.79, 0.78)], 0.005, chrome)

    # Cartons. The tower holds the television, one is the table, two are chairs
    tx, ty, ta = -2.03, 2.78, 0.6
    z = 0.0
    marks = (dict(write=(dict(f='front', tall=0.1, at=(0.7, 0.24), lean=-0.05),), strap=('front', [(0.12, 0.0), (0.16, 0.33)])),
             dict(write=('right', 'left'), arrows='front'),
             dict(write=(dict(f='front', tall=0.105, at=(0.25, 0.4), lean=0.06, pen=1.25),), over=True, arrows='front'),
             dict(write=('top', 'back')))
    for i, (w, d, h, c, a) in enumerate(((0.56, 0.44, 0.33, 0, 0.0), (0.54, 0.43, 0.3, 1, 0.1), (0.56, 0.44, 0.31, 0, -0.09), (0.5, 0.42, 0.28, 2, 0.05))):
        carton((tx + Q.uniform(-0.015, 0.015), ty + Q.uniform(-0.01, 0.01), z), (w, d, h), ta - 0.3 + a, 20 + i, c, **marks[i]); z += h
    television((tx, ty, z), ta)
    TX, TY, TH = -0.08, 1.88, 0.66
    carton((TX, TY, 0), (0.84, 0.54, TH), 0.05, 31, 1, (dict(f='front', lean=0.0, at=(0.42, 0.26), pen=1.1),), 0.15, sag=0.002, arrows='left', underline=True)
    carton((-1.24, 2.3, 0), (0.48, 0.42, 0.42), 0.4, 41, 0, (dict(f='top', tall=0.085, at=(0.4, 0.5)), 'right'), 0.1, sag=0.011, arrows='front')
    M = carton((1.2, 1.52, 0), (0.46, 0.42, 0.42), -0.42, 42, 2, (dict(f='front', tall=0.085, at=(0.75, 0.3), lean=0.09),), sag=0.012, strap=('front', [(0.0, 0.335), (0.46, 0.215)]))
    # against the right wall, still where the movers left them
    a = -0.1
    carton((2.24, 2.75, 0), (0.6, 0.5, 0.42), a - 1.35, 51, 0, ('left', 'back'), 0.12); carton((2.25, 2.74, 0.42), (0.54, 0.46, 0.36), a - 1.0, 52, 2, (dict(f='right', tall=0.055, at=(0.9, 0.76), pen=0.8), 'left'), 0.11)
    carton((2.27, 2.72, 0.78), (0.5, 0.44, 0.34), a - 1.42, 53, 1, (dict(f='front', at=(0.3, 0.4), lean=-0.06),), 0.1, underline=True); carton((2.26, 2.76, 1.12), (0.42, 0.36, 0.28), a - 0.72, 54, 0, ('left', 'back'), 0.09, arrows='front')
    carton((2.2, 1.95, 0), (0.62, 0.52, 0.46), a - 1.0, 55, 1, ('left', 'back'), 0.13)
    open1 = carton((2.17, 1.98, 0.46), (0.5, 0.42, 0.34), a - 0.75, 56, 0, ('front',), 0.1, open_=dict(front=2.3, back=0.35, left=1.9, right=0.8), low=0.42)
    # by the window
    carton((-2.02, 1.08, 0), (0.62, 0.48, 0.44), 0.28, 61, 2, (dict(f='front', tall=0.115, at=(0.8, 0.42), lean=0.05), 'right'), arrows='front')
    carton((-2.08, 1.1, 0.44), (0.5, 0.42, 0.32), 0.1, 62, 1, (dict(f='front', tall=0.055, at=(0.93, 0.72), pen=0.85), 'back'))
    open2 = carton((1.72, 0.82, 0), (0.54, 0.42, 0.34), -0.3, 63, 0, (dict(f='right', tall=0.07, at=(0.5, 0.35)), 'back'), 0.11, open_=dict(front=2.5, back=0.5, left=1.2, right=1.75), low=0.42)

    def news(x, y, np):
        c = np.ones(x.shape + (3,)) * (0.7, 0.66, 0.58); rng = np.random.default_rng(2)
        col, u = np.floor(x * 5).astype(int), (x * 5) % 1
        line = np.floor(y * 78).astype(int)
        short = rng.random((80, 6))[line % 80, col % 6]
        on = ((y * 78) % 1 < 0.42) & (u > 0.07) & (u < 0.93 - 0.35 * (short > 0.86)) & (y < 0.8)
        c[on & (rng.random(x.shape) > 0.3)] = (0.25, 0.23, 0.2)
        c[(y > 0.84) & (y < 0.93) & (x > 0.1) & (x < 0.9) & (np.sin(x * 90) + np.sin(x * 57) > -0.5)] = (0.05, 0.05, 0.05)
        c[(x > 0.42) & (x < 0.78) & (y > 0.42) & (y < 0.72)] = (0.27, 0.26, 0.25)
        return [c[..., i] for i in range(3)]
    news_m = painted('newsprint', 0.6, 0.4, news, 0.9)[0]
    ball_m, bmap = painted('newsprint', 0.6, 0.4, news, 0.9); bmap.inputs['Scale'].default_value = (0.42, 0.4, 1); bmap.inputs['Location'].default_value = (0.0, 0.0, 0)
    tissue, kraft = material('tissue', (0.7, 0.66, 0.58), 0.95), material('kraft', (0.4, 0.26, 0.13), 0.95)
    for M_, h, seed in ((open1, 0.23, 1), (open2, 0.2, 40)):
        for i in range(8):
            p = M_ @ Vector((Q.uniform(-0.17, 0.17), Q.uniform(-0.13, 0.13), h + Q.uniform(-0.04, 0.05)))
            crumple(p, Q.uniform(0.07, 0.1), seed + i, (tissue, kraft, ball_m)[i % 3])
    for x, y, r_, s in ((1.27, 0.7, 0.108, 70), (1.02, 0.4, 0.09, 73), (-1.36, 0.92, 0.1, 74)): crumple((x, y, 0.002), r_, s, ball_m)
    half_open((-0.92, 0.5, 0.003), 0.46, 0.34, 6, ball_m, 0.5)
    red = material('gun red', (0.5, 0.03, 0.02), 0.3, Coat_Weight=0.4)
    moved(lambda: tape_gun(red, steel, black), (0.8, 0.5, 0.004), (0, 0, 2.2))
    felt, fleece, sole = scanned('caban', 0.25, tint=(0.4, 0.12, 0.16), sat=0.6, sheen=0.3), scanned('curly_teddy_natural', 0.12, tint=(0.9, 0.82, 0.68), sat=0.3), material('sole', (0.04, 0.03, 0.025), 0.8)
    for at_, t_ in (((0.84, 1.14, 0.003), 2.75), ((0.62, 1.22, 0.003), 3.75)): moved(lambda: slipper(felt, fleece, sole), at_, (0, 0, t_))
    # something got out of the open one: a colander, a whisk, a pan still in its paper
    p = open1 @ Vector((0.02, -0.02, 0.33))
    place('pot_enamel_01', p, 0.5, 1.0, tilt=(0.25, 0.3))
    whisk = open1 @ Vector((-0.12, 0.05, 0.3))
    for i in range(6):
        a_ = i * math.pi / 6; c, s = math.cos(a_) * 0.034, math.sin(a_) * 0.034
        tube('whisk', [whisk + Vector((0.02, 0, 0.12)), whisk + Vector((0.03 + c, s, 0.22)), whisk + Vector((0.045, 0, 0.29)), whisk + Vector((0.03 - c, -s, 0.22)), whisk + Vector((0.02, 0, 0.12))], 0.0014, chrome)
    tube('whisk grip', [whisk, whisk + Vector((0.02, 0, 0.12))], 0.0075, chrome)
    q = open2 @ Vector((0.05, 0.02, 0.33))
    lathe('colander', [(0.05, 0), (0.09, 0.02), (0.125, 0.075), (0.135, 0.11), (0.147, 0.112), (0.13, 0.112), (0.12, 0.075), (0.086, 0.024)], q, material('colander', (0.62, 0.09, 0.03), 0.22, Coat_Weight=0.5), 48).rotation_euler = (0.7, 0.35, 0)

    fold = carton((0.2, 0.86, 0.006), (0.8, 0.46, 0.012), 0.22, 81, 1, (dict(f='top', word='TCHEN', tall=0.12, at=(-0.03, 0.36), lean=0.03),), tape=False, sag=-0.004, torn=True)
    for x_ in (-0.02, 0.24): tube('crease', [fold @ Vector((x_, -0.228, 0.0165)), fold @ Vector((x_, 0.0, 0.019)), fold @ Vector((x_, 0.228, 0.0165))], 0.0018, BOARDS[2])
    for i_, (y_, z_, w_, h_, _) in enumerate(ghosts):  # where the last tenant's pictures were
        lathe('nail', [(0, 0), (0.006, 0), (0.0045, 0.018), (0.008, 0.02), (0, 0.022)], (W / 2 - 0.001, y_ + 0.015, z_ + h_ - 0.06), chrome, 10).rotation_euler = (0, -math.pi / 2, 0)
        if i_ == 0: tube('wire stub', [(W / 2 - 0.012, y_ + 0.015, z_ + h_ - 0.055), (W / 2 - 0.02, y_ - 0.015, z_ + h_ - 0.1), (W / 2 - 0.012, y_ - 0.05, z_ + h_ - 0.17), (W / 2 - 0.03, y_ - 0.045, z_ + h_ - 0.2)], 0.0022, chrome)

    # Tablecloth: a tea towel laid cornerwise, sliding forward
    n, L, v = 44, 0.7, []
    for j in range(n + 1):
        for i in range(n + 1):
            x, y = (i / n - 0.5) * L, (j / n - 0.5) * L
            c, s = math.cos(0.5), math.sin(0.5)
            X, Y = x * c - y * s + 0.08, x * s + y * c - 0.045
            hw, hd = 0.42 + 0.012, 0.27 + 0.014
            ox, oy = max(0, abs(X) - hw), max(0, abs(Y) - hd)
            wave = 0.008 * math.sin(X * 26 + 1) * min(1, oy * 9)
            ruck = math.exp(-((X - 0.2 - 0.25 * (Y + hd)) / 0.035) ** 2) * min(1, max(0, (-Y - 0.13) / 0.1)) if Y < 0 else 0  # pushed up where an elbow leaned
            if Y < 0: oy *= 1 - 0.45 * math.exp(-((X - 0.2) / 0.11) ** 2)
            v.append((max(-hw, min(hw, X)), max(-hd, min(hd, Y)) - (wave + 0.006 if oy and Y < 0 else 0), TH + 0.009 + 0.0018 * math.sin(X * 19) * math.sin(Y * 23) + 0.026 * ruck - ox - oy))
    cl = mesh('cloth', v, [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)], scanned('fabric_pattern_07', 0.42, sat=1.25, val=1.1), True)
    cl.location, cl.rotation_euler = (TX, TY, 0), (0, 0, 0.05); cl.modifiers.new('s', 'SMOOTH').iterations = 2; cl.modifiers.new('t', 'SOLIDIFY').thickness = 0.003
    T = TH + 0.014
    clear, tea = clear_glass('pane tea', (0.93, 0.95, 0.94), 0.1), material('tea', (0.3, 0.05, 0.006), 0.05)
    for x, y, a_, full in ((TX - 0.17, TY - 0.1, 0.3, 0.6), (TX + 0.12, TY + 0.02, 1.0, 0.28)):
        place('tea_set_01', (x, y, T), a_, 0.8, pick=5)
        body = [(0, 0.004), (0.02, 0.004), (0.024, 0.012), (0.0205, 0.036), (0.026, 0.066), (0.0285, 0.082)]
        lathe('tea glass', [(0.024, 0), *[(r_ + 0.0012, z_) for r_, z_ in body[2:]], *[(r_, z_) for r_, z_ in body[::-1]]], (x, y, T + 0.012), clear, 32)
        lathe('tea', [(0, 0.006), (0.0195, 0.006), (0.0232, 0.013), (0.0198, 0.036), (0.02 + 0.006 * full, 0.036 + 0.035 * full), (0, 0.036 + 0.035 * full)], (x, y, T + 0.012), tea, 32)
        tube('tea spoon', [(x + 0.03, y - 0.045, T + 0.016), (x - 0.02, y - 0.052, T + 0.018), (x - 0.055, y - 0.05, T + 0.02)], 0.002, chrome)
    place('tea_set_01', (TX + 0.29, TY - 0.1, T), 0.2, 1.05, pick=2)
    crust = material('crumbs', (0.55, 0.3, 0.1), 0.8)
    for i in range(16): lathe('crumb', [(0, 0), (0.004, 0.001), (0.003, 0.004), (0, 0.005)], (TX + 0.29 + Q.gauss(0, 0.045), TY - 0.1 + Q.gauss(0, 0.04), T + 0.012), crust, 5).scale = [Q.uniform(0.5, 1.6)] * 3
    tube('fork', [(TX + 0.2, TY - 0.15, T + 0.004), (TX + 0.27, TY - 0.11, T + 0.024), (TX + 0.33, TY - 0.06, T + 0.018)], 0.0026, chrome)
    lathe('tape roll', [(0.038, 0), (0.056, 0), (0.056, 0.048), (0.038, 0.048), (0.038, 0)], (TX - 0.32, TY + 0.1, TH + 0.004), material('tape edge', (0.3, 0.16, 0.06), 0.4), 40)
    for i, a_ in enumerate((0.3, -0.12, 0.1)): box('post', (0.21, 0.11, 0.003), (TX + 0.27, TY + 0.16, TH + 0.004 + i * 0.0035), (paper, material('post brown', (0.5, 0.35, 0.18), 0.8), paper)[i], 0.0005, (0, 0, a_))
    # The second chair has a cushion; it is the one that gets used
    v, k = [], 24
    for sgn in (1, -1):
        for j in range(k + 1):
            for i in range(k + 1):
                x, y = 2 * i / k - 1, 2 * j / k - 1
                puff = 0.05 * ((1 - x ** 4) * (1 - y ** 4)) ** 0.5
                pinch = 1 - 0.07 * (abs(x * y)) ** 2 - 0.04 * (1 - abs(x)) * abs(y) - 0.04 * (1 - abs(y)) * abs(x)
                v.append((x * 0.2 * pinch, y * 0.19 * pinch, sgn * puff + 0.045 - (0.02 * math.exp(-(x * x + y * y) * 3) if sgn > 0 else 0)))
    f = [(s * (k + 1) ** 2 + j * (k + 1) + i, s * (k + 1) ** 2 + j * (k + 1) + i + 1, s * (k + 1) ** 2 + (j + 1) * (k + 1) + i + 1, s * (k + 1) ** 2 + (j + 1) * (k + 1) + i) for s in (0, 1) for j in range(k) for i in range(k)]
    cu = mesh('cushion', v, f, scanned('caban', 0.3, tint=(0.1, 0.32, 0.36), sat=0.5, sheen=0.3), True)
    cu.matrix_world = M @ Matrix.Translation((0, 0, 0.416)) @ Euler((0, 0, 0.2)).to_matrix().to_4x4()

    # Decorating, abandoned: steps, tray, roller, tin, newspaper on the floor
    place('wooden_ladder_02', (-1.98, 3.9, 0), math.pi / 2 + 0.12, 1.3)
    white = material('primer', (0.74, 0.71, 0.66), 0.45)
    lathe('tin', [(0, 0), (0.085, 0), (0.085, 0.19), (0.09, 0.195), (0.08, 0.195), (0.078, 0.15), (0, 0.15)], (-1.72, 3.55, 0.002), material('tin', (0.5, 0.5, 0.49), 0.3, 1.0), 48)
    lathe('tin band', [(0.0858, 0.03), (0.0858, 0.15)], (-1.72, 3.55, 0.002), material('tin band', (0.75, 0.72, 0.62), 0.5), 48); lathe('paint', [(0, 0.151), (0.078, 0.151)], (-1.72, 3.55, 0.002), white, 32)
    for i, a_ in enumerate((0.5, 1.6, 2.9)): tube('run', [(-1.72 + 0.088 * math.cos(-a_), 3.55 + 0.088 * math.sin(-a_), 0.194), (-1.72 + 0.0875 * math.cos(-a_), 3.55 + 0.0875 * math.sin(-a_), 0.14 - 0.03 * i)], 0.0035, white)
    # roller propped on the boxes by the window
    rx, ry, rz = -2.05, 1.04, 0.765
    box('tray', (0.27, 0.34, 0.012), (rx, ry, rz), black, 0.004, (0.0, 0, 0.35)); blob('tray paint', (rx, ry, rz + 0.012), 0.1, 0.13, 4, white, 0.001)
    nap = scanned('curly_teddy_natural', 0.15, tint=(0.95, 0.92, 0.85), sat=0.2, val=1.2)
    ro = lathe('roller', [(0, 0), (0.026, 0), (0.028, 0.01), (0.028, 0.22), (0.026, 0.23), (0, 0.23)], (rx - 0.1, ry - 0.05, rz + 0.042), nap, 32); ro.rotation_euler = (0, math.pi / 2, 0.35)
    tube('roller arm', [(rx + 0.12, ry + 0.03, rz + 0.042), (rx + 0.165, ry + 0.045, rz + 0.045), (rx + 0.15, ry - 0.04, rz + 0.05), (rx + 0.08, ry - 0.1, rz + 0.06), (rx + 0.1, ry - 0.2, rz + 0.055)], 0.0035, chrome)
    tube('roller grip', [(rx + 0.1, ry - 0.2, rz + 0.055), (rx + 0.13, ry - 0.31, rz + 0.05)], 0.0125, material('grip', (0.6, 0.12, 0.03), 0.35))
    for x, y, a_ in ((-1.95, 3.6, 0.3), (-1.55, 3.42, -0.2)): flat('newspaper', 0.56, 0.42, (x, y - 0.2, 0.005), news_m, (0, 0, a_), 0.004)

    # Right-hand side: rolled rug, boots, broom, a frame turned to the wall
    def roll(cx, cy, h, r0):  # a rug on its end
        pts = [((0.012 + (r0 - 0.012) * k) * math.cos(k * 30), (0.012 + (r0 - 0.012) * k) * math.sin(k * 30)) for k in [i / 220 for i in range(221)]]
        o = loft('rug', [[(x, y, z_) for x, y in pts] for z_ in [h * i / 20 for i in range(21)]], None, False)
        for c_ in ((0.42, 0.05, 0.05), (0.7, 0.5, 0.25), (0.06, 0.12, 0.2)): o.data.materials.append(scanned('caban', 0.3, tint=c_, sat=0.6))
        o.data.polygons.foreach_set('material_index', [(0, 1, 2, 0, 1, 0, 2, 1, 0, 0, 0, 0, 0, 1, 2, 1, 0, 2, 1, 0)[i // 220 % 20] for i in range(len(o.data.polygons))]); md = o.modifiers.new('t', 'SOLIDIFY'); md.thickness = 0.007
        o.location, o.rotation_euler = (cx, cy, 0), (-0.035, 0.03, 0.8)
        for z_ in (h * 0.24, h * 0.74):
            tube('string', [((r0 + 0.004) * math.cos(a_ * 0.63), (r0 + 0.004) * math.sin(a_ * 0.63), z_ + 0.002 * a_) for a_ in range(11)], 0.004, material('string', (0.65, 0.5, 0.3), 0.9)).matrix_world = Matrix.Translation((cx, cy, 0)) @ Euler((-0.035, 0.03, 0.8)).to_matrix().to_4x4()
    roll(2.4, 4.1, 1.95, 0.095)
    place('rubber_boots', (2.3, 3.72, 0), -0.5, 0.95, pick=0); place('rubber_boots', (2.42, 3.62, 0), -0.9, 0.95, pick=1, tilt=(0, 0))
    place('potted_plant_04', (2.28, 2.72, 1.40), 0.4, 0.9)
    moved(lambda: turned_frame(0.6, 0.88, chrome), (2.475, 1.4, 0.002), (-0.115, 0, -math.pi / 2 + 0.05))
    moved(lambda: ironing_board(steel), (-2.3, 2.02, 0.002), (-0.13, 0.03, 0.62))
    place('vintage_suitcase', (2.34, 0.86, 0), -1.35, 0.95, pick=[4, 5, 6, 7])
    place('measuring_tape_01', (-1.9, 1.27, 0.762), 0.5, 1.0)
    # Lead for the television: across the floor to the only free socket
    tube('lead', [(tx - 0.1, ty + 0.25, 0.9), (tx + 0.05, ty + 0.38, 0.02), (-1.62, 3.3, 0.006), (-1.3, 3.18, 0.006), (-0.9, 3.36, 0.006), (-0.85, 3.7, 0.006)], 0.004, material('flex', (0.6, 0.57, 0.5), 0.5))
    box('switch', (0.085, 0.01, 0.085), (2.36, D - 0.005, 1.2), m['enamel'], 0.003); box('switch', (0.03, 0.012, 0.05), (2.36, D - 0.011, 1.218), m['enamel'], 0.003, (0.1, 0, 0))

    # No curtains yet: a bedsheet pinned over one side and tied back with string
    a_, b_ = cloth_mix('sheet', (0.72, 0.64, 0.5)), cloth_mix('sheet stripe', (0.6, 0.31, 0.12))
    nx, nz, v = 176, 130, []
    pins = (0.0, 0.13, 0.36, 0.52, 0.79, 0.97)  # whoever put it up did not measure
    folds = ((0.09, 0.03, 0.4), (0.2, 0.045, 1.0), (0.37, 0.035, 0.34), (0.5, 0.05, 0.55), (0.71, 0.06, 1.25), (0.9, 0.032, 0.5))  # where, how wide, how deep
    smoothstep = lambda q: (lambda t: t * t * (3 - 2 * t))(max(0, min(1, q)))
    for j in range(nz + 1):
        k = j / nz; hang = 2.74 - 2.42 * k
        pinch = math.exp(-((hang - 1.2) / 0.7) ** 2) if hang > 1.2 else 0.62 + 0.38 * math.exp(-((hang - 1.2) / 0.3) ** 2)
        for i in range(nx + 1):
            u = i / nx
            g = next(q for q in range(len(pins) - 1) if u <= pins[q + 1] or q == len(pins) - 2); span = pins[g + 1] - pins[g]
            t = max(0, min(1, (u - pins[g]) / span))
            drop = -0.42 * span * math.sin(math.pi * t) ** 0.8 * max(0, 1 - k * 4.5) - (0.5 * (u - pins[-1]) * 4 * max(0, 1 - k * 5) if u > pins[-1] else 0)
            deep = sum(a * math.exp(-((u + 0.025 * math.sin(k * 3 + c * 40) - c) / w_) ** 2) for c, w_, a in folds) - 0.42
            slack = 0.35 * noise.noise(Vector((u * 5, k * 2.2, 3))) + 0.16 * noise.noise(Vector((u * 13, k * 5, 7)))
            out = (0.012 + 0.05 * smoothstep(k * 4)) * (1 - 0.35 * pinch) if hang > 1.2 else 0.0415 - 0.012 * smoothstep((1.2 - hang) * 2)
            press = sum(0.007 * max(0, 1 - abs(k - c) / 0.012) for c in (0.27, 0.52, 0.77)) + 0.006 * max(0, 1 - abs(u - 0.49) / 0.012)  # still creased from the packet
            hem = (0.05 * noise.noise(Vector((u * 3.1, 9, 0))) - 0.045 * u + 0.012 * deep) * smoothstep((k - 0.75) * 4)
            v.append((-2.6 + 0.8 * u * (1 - 0.6 * pinch) + 0.014 * deep * k, 0.14 - out * 1.5 * (deep + slack) - press, hang + drop + hem))
    f = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(nz) for i in range(nx)]
    o = mesh('sheet', v, f, a_, True); o.data.materials.append(b_)
    bands = ((0.035, 0.09), (0.115, 0.128), (0.2, 0.31), (0.335, 0.35), (0.42, 0.455), (0.53, 0.65), (0.675, 0.688), (0.76, 0.81), (0.87, 0.94))
    o.data.polygons.foreach_set('material_index', [int(any(lo <= i / nx < hi for lo, hi in bands)) for j in range(nz) for i in range(nx)])
    tube('tie', [(-2.6, 0.2, 1.27), (-2.42, 0.05, 1.22), (-2.26, 0.08, 1.2), (-2.24, 0.2, 1.2), (-2.42, 0.25, 1.22), (-2.6, 0.2, 1.27)], 0.005, material('tie', (0.6, 0.45, 0.25), 0.9))
    for u in pins: lathe('pin', [(0, 0), (0.009, 0), (0.007, 0.006), (0, 0.008)], (-2.6 + 0.8 * u + 0.004, 0.1, 2.73), chrome, 14).rotation_euler = (math.pi / 2, 0, 0)

    # Lights
    bx, by, bz = 0.1, 1.1, 1.9
    flex = material('bulb flex', (0.62, 0.55, 0.42), 0.6)
    lathe('rose', [(0, 0), (0.05, 0), (0.045, -0.025), (0.012, -0.035), (0, -0.036)], (-0.35, 2.3, H), m['enamel'], 32)
    tube('bulb flex', [(-0.35, 2.3, H - 0.03), (-0.25, 2.02, H - 0.24), (-0.06, 1.5, H - 0.27), (bx, by, H - 0.035), (bx + 0.006, by, H - 0.12), (bx, by, bz + 0.13)], 0.0035, flex)
    tube('ceiling hook', [(bx, by, H), (bx + 0.012, by, H - 0.03), (bx, by, H - 0.045), (bx - 0.014, by, H - 0.03)], 0.0025, chrome)
    lathe('bulb cap', [(0, 0.075), (0.012, 0.075), (0.0185, 0.06), (0.0185, 0.0), (0.0145, -0.004)], (bx, by, bz + 0.055), black, 28)
    o = lathe('bare bulb', [(0.0135, 0.058), (0.015, 0.04), (0.028, 0.012), (0.031, -0.008), (0.026, -0.027), (0.014, -0.038), (0, -0.041)], (bx, by, bz), glow('bare bulb', kelvin(2850), 36), 40)
    o.lightgroup = group('bulb'); o.visible_diffuse = o.visible_shadow = False
    lamp('bulb', (bx, by, bz), 56, kelvin(2850), 0.03)
    outside()
    camera(**CAMERA)
