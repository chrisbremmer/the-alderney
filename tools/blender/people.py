"""A wardrobe of people, described in cast.json and cut from Blender Studio's CC0 bodies.

The woman and the man in the bundle share one mesh, point for point, so any blend of
the two is a body. Every point keeps its place on the first body as its address ("c"):
hairlines, hems and collars are drawn once, there, and fit everybody.
"""
import json, math, os, time
import numpy as np
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from lib import ROOT, link, material, mesh, scanned

SRC = os.path.join(ROOT, '.local/humans/human-base-meshes-bundle-v1.4.1/human_base_meshes_bundle.blend')
CAST = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cast.json')
# Joints for the left side, measured from the meshes: x, y, z in metres
JOINTS = {
    'Female': dict(hip=(.09, 0, .86), knee=(.112, -.012, .47), ankle=(.125, .045, .09), toe=(.145, -.09, .03), shoulder=(.155, .005, 1.315), elbow=(.24, .03, 1.075), wrist=(.335, -.035, .87), tip=(.40, -.09, .7), pelvis=.9, waist=1.03, chest=1.18, neck=1.375, skull=1.45, top=1.639),
    'Male': dict(hip=(.095, 0, .88), knee=(.135, -.005, .49), ankle=(.17, .055, .09), toe=(.21, -.08, .03), shoulder=(.19, .015, 1.36), elbow=(.305, .005, 1.1), wrist=(.375, -.055, .9), tip=(.425, -.12, .72), pelvis=.92, waist=1.05, chest=1.2, neck=1.42, skull=1.49, top=1.69),
}
EYE = np.array((.033, -.1215, 1.532)), 0.0121  # on the first body: centre and radius
# What each surface is, as src/engine/person.js reads it. Anything past socks is plain cloth.
PARTS = ['skin', 'eye', 'hair', 'top', 'bottom', 'socks', 'cloth']
KNIT, DENIM, CLOTH, LEATHER = 3, 4, 6, 0  # polished leather shines much as skin does
_t = [time.time()]


def step(what):
    print(f'STEP {what}: {time.time() - _t[0]:.1f}s', flush=True)
    _t[0] = time.time()


def smooth(a, b, x):
    k = np.clip((np.asarray(x, 'f8') - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


def bump(x, at, wide):
    return np.exp(-(((x - at) / wide) ** 2))


def wobble(p, scale, seed=0.0):
    """Smooth noise, about -1 to 1, at each point."""
    return np.array([noise.noise(q) for q in (np.asarray(p, 'f8') * scale + seed * 7.31).tolist()])


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


# --- meshes as plain arrays ------------------------------------------------------
# A piece is a dict: P points, T triangles, W bone weights, c addresses on the first body,
# C colours, kind, and any other array with one row per point.
def rows(m):
    return [k for k, v in m.items() if isinstance(v, np.ndarray) and k != 'T' and len(v) == len(m['P'])]


def pick(m, keep):
    """Only the triangles asked for, and the points they use."""
    T = m['T'][keep]
    used = np.unique(T)
    at = np.zeros(len(m['P']), 'i8'); at[used] = np.arange(len(used))
    return {**m, **{k: m[k][used] for k in rows(m)}, 'T': at[T]}


def join(*pieces):
    n = np.cumsum([0] + [len(m['P']) for m in pieces])
    both = set(rows(pieces[0])).intersection(*(rows(m) for m in pieces[1:]))
    return {**pieces[0], **{k: np.concatenate([m[k] for m in pieces]) for k in both}, 'T': np.concatenate([m['T'] + a for m, a in zip(pieces, n)])}


def between(m, i, j, t):
    """New points part of the way along the edges i-j."""
    return {k: m[k][i] + (m[k][j] - m[k][i]) * t.reshape(-1, *[1] * (m[k].ndim - 1)) for k in rows(m)}


def clip(m, f):
    """Cut a piece cleanly along the line where f crosses zero, keeping where it is positive."""
    f = np.where(np.abs(f) < 1e-7, 1e-7, f)
    T, inside = m['T'], f > 0
    n = inside[T].sum(1)
    out, i, j = [T[n == 3]], [], []
    for want in (1, 2):
        t = T[n == want]
        lone = inside[t] if want == 1 else ~inside[t]
        t = np.take_along_axis(t, (lone.argmax(1)[:, None] + np.arange(3)) % 3, 1)
        a, b, c = t.T; k = len(m['P']) + sum(map(len, i)); q = np.arange(len(t))
        i += [a, a]; j += [b, c]
        ab, ac = k + q, k + len(t) + q
        out += [np.c_[a, ab, ac]] if want == 1 else [np.c_[ab, b, c], np.c_[ab, c, ac]]
    i, j = np.concatenate(i), np.concatenate(j)
    lo, hi = np.minimum(i, j), np.maximum(i, j)
    key, first, back = np.unique(lo * len(f) + hi, return_index=True, return_inverse=True)
    lo, hi = lo[first], hi[first]
    new = between(m, lo, hi, f[lo] / (f[lo] - f[hi]))
    T = np.concatenate(out); late = T >= len(f)
    T[late] = len(f) + back.ravel()[T[late] - len(f)]
    return pick({**m, **{k: np.concatenate([m[k], v]) for k, v in new.items()}, 'T': T}, np.ones(len(T), bool))


def refine(m, longest):
    """Halve every edge longer than this, once."""
    T, n = m['T'], len(m['P'])
    E = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1)
    E, back = np.unique(E, axis=0, return_inverse=True); back = back.ravel().reshape(3, -1).T
    cut = np.linalg.norm(m['P'][E[:, 0]] - m['P'][E[:, 1]], axis=1) > longest
    mid = np.full(len(E), -1); mid[cut] = n + np.arange(cut.sum())
    new = between(m, E[cut, 0], E[cut, 1], np.full(cut.sum(), 0.5))
    out = []
    for t, h in zip(T.tolist(), mid[back].tolist()):
        for _ in range(3):  # turn until the pattern below fits
            k = sum(x >= 0 for x in h)
            if k in (0, 3) or (k == 1 and h[0] >= 0) or (k == 2 and h[2] < 0):
                break
            t, h = t[1:] + t[:1], h[1:] + h[:1]
        a, b, c = t; ab, bc, ca = h
        out += {0: [(a, b, c)], 1: [(a, ab, c), (ab, b, c)], 2: [(a, ab, c), (ab, bc, c), (ab, b, bc)], 3: [(a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)]}[k]
    return {**m, **{k: np.concatenate([m[k], v]) for k, v in new.items()}, 'T': np.array(out)}


def edges(T):
    """Every edge once, and which of them lie on the rim."""
    E = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    _, first, n = np.unique(np.sort(E, 1), axis=0, return_index=True, return_counts=True)
    return E[first], n == 1


def relax(m, x, times, k=0.5, hold=None):
    """Even out x over the surface. Rims only follow their own line."""
    E, rim = edges(m['T']); on = np.zeros(len(x), bool); on[E[rim].ravel()] = True
    E = E[rim | ~(on[E[:, 0]] | on[E[:, 1]])] if hold is None else E
    inner = E[~(on[E[:, 0]] & on[E[:, 1]])]
    half = edges(m['T'])[0]; half = half[on[half[:, 0]] ^ on[half[:, 1]]]
    a = np.concatenate([E[:, 0], E[:, 1], np.where(on[half[:, 0]], half[:, 1], half[:, 0])])
    b = np.concatenate([E[:, 1], E[:, 0], np.where(on[half[:, 0]], half[:, 0], half[:, 1])])
    n = np.maximum(np.bincount(a, minlength=len(x)), 1); still = np.bincount(a, minlength=len(x)) == 0
    x = x.reshape(len(x), -1).astype('f8')
    for _ in range(times):
        s = np.stack([np.bincount(a, x[b, i], len(x)) for i in range(x.shape[1])], 1) / n[:, None]
        s[still] = x[still]
        x = x + (s - x) * (k if hold is None else (k * (1 - hold))[:, None])
    return x


def normals(P, T):
    f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    return unit(np.stack([sum(np.bincount(T[:, k], f[:, i], len(P)) for k in range(3)) for i in range(3)], 1))


def chains(m):
    """The rims of a piece as ordered loops of points, garment on the left."""
    E, rim = edges(m['T']); nxt = {}
    for a, b in E[rim].tolist():
        nxt.setdefault(a, []).append(b)
    out = []
    while nxt:
        a = next(iter(nxt)); loop = []
        while a in nxt:
            loop.append(a); b = nxt[a].pop()
            if not nxt[a]:
                del nxt[a]
            a = b
        if len(loop) > 7:
            out.append(np.array(loop))
    return out


def grid(P, W, wrap=False, cap=False, flip=False, **more):
    """A sheet from rows of points: P is (rows, columns, 3). wrap joins the last column to the first."""
    r, n = P.shape[:2]
    a = np.arange(r * n).reshape(r, n)
    b = np.roll(a, -1, 1) if wrap else a[:, 1:]
    a = a if wrap else a[:, :-1]
    q = np.stack([a[:-1], b[:-1], b[1:], a[1:]], -1).reshape(-1, 4)
    T = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    P = P.reshape(-1, 3)
    if cap:
        for k, turn in ((0, -1), (r - 1, 1)):
            ring = np.arange(n) + k * n
            T = np.concatenate([T, np.c_[np.full(n, len(P)), ring, np.roll(ring, -1)][:, ::turn]])
            P = np.concatenate([P, P[ring].mean(0)[None]])
    if flip:
        T = T[:, ::-1]
    W = np.asarray(W, 'f8')
    if W.ndim == 1:
        W = np.tile(W, (len(P), 1))
    return dict(P=P, T=T, W=W, **more)


def tube(path, r, W, sides=6, flat=1.0, **more):
    """A tapered tube along a path; flat squashes it across its own up direction."""
    path = np.asarray(path, 'f8'); n = len(path); r = np.broadcast_to(r, n)
    d = unit(np.gradient(path, axis=0)); up = np.array((0, 0, 1.)) if abs(d[:, 2]).mean() < 0.8 else np.array((0, 1., 0))
    s = unit(np.cross(d, up)); u = np.cross(s, d)
    a = np.arange(sides) / sides * 2 * np.pi
    P = path[:, None] + (s[:, None] * np.cos(a)[:, None] + u[:, None] * np.sin(a)[:, None] * flat) * r[:, None, None]
    return grid(P, W, wrap=True, cap=True, flip=True, **more)


# --- the body --------------------------------------------------------------------
def _base(sex):
    """One body from the bundle, standing on the ground at the origin."""
    with bpy.data.libraries.load(SRC, link=False) as (a, b):
        b.collections = [f'Body {sex} - Realistic']
    objs = [o for o in b.collections[0].objects if o.type == 'MESH']
    body = next(o for o in objs if '.eye' not in o.name)
    v = np.empty(len(body.data.vertices) * 3, 'f4'); body.data.vertices.foreach_get('co', v); v = v.reshape(-1, 3).astype('f8')
    o = link(body.copy()); o.data = body.data.copy(); o.parent = None; o.matrix_world = Matrix()
    v -= ((v[:, 0].min() + v[:, 0].max()) / 2, 0, v[:, 2].min())
    return o, v


def _joints(male):
    f, m = JOINTS['Female'], JOINTS['Male']
    J = {k: np.array(v) * (1 - male) + np.array(m[k]) * male for k, v in f.items()}
    mid = lambda k, y=0.01: np.array((0, y, J[k]))
    out = [('pelvis', None, mid('pelvis'), mid('waist')), ('spine', 'pelvis', mid('waist'), mid('chest')), ('chest', 'spine', mid('chest'), mid('neck', 0.02)),
           ('neck', 'chest', mid('neck', 0.02), mid('skull', -0.01)), ('head', 'neck', mid('skull', -0.01), np.array((0, -0.02, J['top'])))]
    for s, n in ((1, 'L'), (-1, 'R')):
        p = {k: v * (s, 1, 1) for k, v in J.items() if np.ndim(v)}
        out += [('clav.' + n, 'chest', np.array((0.02 * s, 0, J['neck'] - 0.03)), p['shoulder']), ('arm.' + n, 'clav.' + n, p['shoulder'], p['elbow']),
                ('fore.' + n, 'arm.' + n, p['elbow'], p['wrist']), ('hand.' + n, 'fore.' + n, p['wrist'], p['tip'])]
    for s, n in ((1, 'L'), (-1, 'R')):
        p = {k: v * (s, 1, 1) for k, v in J.items() if np.ndim(v)}
        out += [('thigh.' + n, 'pelvis', p['hip'], p['knee']), ('shin.' + n, 'thigh.' + n, p['knee'], p['ankle']), ('foot.' + n, 'shin.' + n, p['ankle'], p['toe'])]
    return J, out


def _bind(body, bones):
    """Blender's heat weights: how far each point follows each bone."""
    arm = bpy.data.armatures.new('rig'); rig = link(bpy.data.objects.new('rig', arm))
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for name, parent, a, b in bones:
        e = arm.edit_bones.new(name); e.head, e.tail = a, b
        if parent:
            e.parent = arm.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    for k in body.modifiers:
        k.levels = 0
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True); rig.select_set(True)
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    body.parent = None
    body.modifiers.remove(next(m for m in body.modifiers if m.type == 'ARMATURE'))
    bpy.data.objects.remove(rig)
    at = {g.index: [b[0] for b in bones].index(g.name) for g in body.vertex_groups}; W = np.zeros((len(body.data.vertices), len(bones)))
    for v in body.data.vertices:
        for g in v.groups:
            W[v.index, at[g.group]] = g.weight
    return W / np.maximum(W.sum(1, keepdims=True), 1e-6)


# Faces are changed relative to the eyes, in metres: X out from the middle, Z up.
FACE = dict(nose=0, bridge=0, nose_w=0, nose_up=0, jaw=0, chin=0, cheeks=0, bones=0, brow=0, lips=0, mouth=0, long=0, wide=0, ears=0, smile=0.3, eyes=0, tilt=0, forehead=0, lids=0)


def _face(p, f, age, ez):
    """Push the features about. Everything fades out before the eyelids, which must keep fitting the eyes."""
    f = {**FACE, **f}; q = p.copy(); s = np.sign(p[:, 0])
    head = smooth(ez - 0.16, ez - 0.11, p[:, 2])
    X, Y, Z = np.abs(p[:, 0]), p[:, 1], p[:, 2] - ez
    front = smooth(-0.06, -0.1, Y)
    lid = 1 - np.exp(-((np.hypot((X - EYE[0][0]) / 0.021, Z / 0.0135)) ** 4))
    b = lambda x, z, sx, sz, m=front: bump(X, x, sx) * bump(Z, z, sz) * m * lid
    old = smooth(45, 85, age)
    dx, dy, dz = (np.zeros(len(p)) for _ in range(3))
    tip = b(0, -0.036, 0.016, 0.014)
    dy -= 0.0065 * f['nose'] * tip + 0.0045 * f['bridge'] * b(0, -0.012, 0.009, 0.014); dz += (0.005 * f['nose_up'] - 0.004 * old) * tip
    dx += X * 0.34 * f['nose_w'] * b(0, -0.04, 0.026, 0.012)
    side = smooth(0.02, -0.03, Y) * head
    dx += X * (0.13 * f['jaw'] * bump(Z, -0.085, 0.032) + 0.05 * f['wide']) * side * lid
    dy -= 0.007 * f['chin'] * b(0, -0.1, 0.022, 0.016); dz -= 0.004 * f['chin'] * b(0, -0.105, 0.03, 0.018)
    full = f['cheeks'] - 0.35 * old
    c = b(0.047, -0.05, 0.022, 0.024, smooth(-0.02, -0.08, Y)); dx += 0.0085 * full * c; dy -= 0.005 * full * c
    c = b(0.056, -0.018, 0.018, 0.012, smooth(-0.02, -0.07, Y)); dx += 0.005 * f['bones'] * c; dy -= 0.004 * f['bones'] * c
    dy -= 0.0055 * f['brow'] * b(0.02, 0.021, 0.024, 0.008)
    dy -= 0.008 * f['forehead'] * b(0, 0.06, 0.05, 0.025)
    lips = b(0, -0.066, 0.023, 0.012); m = f['lips'] - 0.7 * old
    dy -= 0.0032 * m * lips; dz += (Z + 0.066) * 0.36 * m * lips
    dx += X * 0.17 * f['mouth'] * b(0, -0.066, 0.034, 0.014)
    c = b(0.025, -0.066, 0.009, 0.009); dz += 0.0045 * f['smile'] * c; dx += 0.0022 * f['smile'] * c
    dz += 0.002 * f['smile'] * b(0.04, -0.04, 0.016, 0.012)
    # Age: hollow temples and cheeks, jowls, bags, folds from the nose to the mouth
    dx -= 0.004 * old * bump(Z, 0.02, 0.02) * bump(X, 0.068, 0.014) * smooth(0, -0.05, Y)
    c = b(0.036, -0.098, 0.014, 0.014, smooth(-0.02, -0.07, Y)); dz -= 0.006 * old * c; dx += 0.004 * old * c
    dy -= 0.0022 * old * bump(X, 0.031, 0.013) * bump(Z, -0.0155, 0.004) * front
    fold = np.abs(X - (0.017 + 0.55 * np.clip(-0.036 - Z, 0, 1)))
    dy += 0.0026 * (0.15 + old) * bump(fold, 0, 0.0035) * smooth(-0.034, -0.042, Z) * smooth(-0.082, -0.07, Z) * front
    ear = smooth(0.074, 0.082, X) * bump(Y, 0.01, 0.035) * bump(Z, -0.005, 0.045); grow = f['ears'] + 0.5 * old
    dx += 0.12 * grow * (X - 0.072) * ear; dz += 0.16 * grow * (Z + 0.005) * ear
    dz += np.minimum(Z + 0.016, 0) * 0.09 * f['long'] * head
    dz -= (0.0013 + 0.0007 * old + 0.0012 * f['lids']) * bump(X, EYE[0][0], 0.013) * bump(Z, 0.0062, 0.0036) * front  # resting lids, not staring ones
    # Eyes turn and grow as one piece with their lids
    e = np.exp(-((np.hypot((X - EYE[0][0]) / 0.026, Z / 0.018)) ** 6)) * front
    dz += (0.12 * f['tilt'] * (X - EYE[0][0]) + 0.1 * f['eyes'] * Z) * e; dx += 0.1 * f['eyes'] * (X - EYE[0][0]) * e
    q[:, 0] += s * dx; q[:, 1] += dy; q[:, 2] += dz
    return q


def _proportions(who, J, p, arm):
    """Height, limbs, weight and stoop. The same rule moves the skin, the joints and the eyes."""
    p = p.copy(); s = np.sign(p[:, 0])
    g = lambda k, d=0.0: who.get(k, d)
    hip, waist, chest, neck = J['hip'][2], J['waist'], J['chest'], J['neck']
    # Weight goes on around the trunk and along each limb, in different amounts
    X, Y, Z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    fat, belly = g('weight'), g('belly')
    trunk = (1 - arm) * smooth(hip - 0.1, hip + 0.02, Z) * (1 - smooth(neck - 0.05, neck + 0.02, Z))
    r = unit(np.c_[X, Y + 0.01, np.zeros(len(p))])
    amount = 0.018 + 0.022 * bump(Z, waist - 0.02, 0.13) + 0.012 * bump(Z, hip + 0.04, 0.08)
    out = fat * amount * (0.75 + 0.35 * smooth(0.0, -0.08, Y)) * trunk
    p[:, 0] += s * r[:, 0] * out; p[:, 1] += r[:, 1] * out
    p[:, 1] -= (0.075 * belly + 0.02 * max(fat, 0)) * np.exp(-((Z - (waist - 0.035)) / np.where(Z > waist - 0.035, 0.12, 0.075)) ** 2) * bump(X, 0, 0.13) * smooth(0.03, -0.07, Y) * trunk
    if g('bust'):
        p[:, 1] -= 0.03 * g('bust') * bump(X, 0.075, 0.055) * bump(Z, chest + 0.03, 0.06) * smooth(-0.02, -0.08, Y) * trunk
    for a, b, gain in (('hip', 'knee', 0.02), ('knee', 'ankle', 0.008), ('shoulder', 'elbow', 0.013), ('elbow', 'wrist', 0.007)):
        A, B = J[a], J[b]; q = np.c_[X, Y, Z]; t = np.clip((q - A) @ (B - A) / ((B - A) @ (B - A)), 0, 1)
        limb = arm if a in ('shoulder', 'elbow') else (1 - arm) * (1 - smooth(hip - 0.06, hip + 0.03, Z))
        d = q - A - t[:, None] * (B - A); n = unit(d)
        k = fat * gain * limb * ((t > 0) & (t < 1)) * np.sin(np.clip(t * 1.15 + 0.12, 0, 1) * np.pi) ** 0.5
        inside = np.where((n[:, 0] < 0) & (limb is not arm), 0.45, 1)
        p[:, 0] += s * n[:, 0] * k * inside; p[:, 1] += n[:, 1] * k
    p[:, 0] += s * 0.006 * max(fat, 0) * smooth(neck - 0.02, neck + 0.02, Z) * (1 - smooth(neck + 0.03, neck + 0.09, Z)) * (1 - arm)
    wide = g('shoulders', 1.0) - 1
    p[:, 0] += wide * (X * (1 - arm) * smooth(waist, chest + 0.05, Z) * (1 - smooth(neck - 0.03, neck + 0.03, Z)) + J['shoulder'][0] * arm) * s
    legs = g('legs', 1.0) - 1
    p[:, 2] += legs * (np.minimum(p[:, 2], hip) * (1 - arm) + hip * arm)
    hip += legs * hip; waist, chest, neck, skull = (J[k] + hip - J['hip'][2] for k in ('waist', 'chest', 'neck', 'skull'))
    h = 1 + (g('head', 1.0) - 1) * smooth(neck - 0.01, skull - 0.005, p[:, 2]) * (1 - arm)
    root = np.array((0, -0.01, neck + 0.03)); p = root + (p - root) * h[:, None]
    # A stoop rounds the back and carries the head forward
    at = p[:, 2] * (1 - arm) + J['shoulder'][2] * arm + legs * J['hip'][2] * arm; t = np.clip((at - waist) / (neck - waist), 0, None)
    lean = np.where(t < 1, t * t, 1 + (t - 1) * 1.3) * 0.13 * g('stoop')
    p[:, 1] -= lean; p[:, 2] -= 0.35 * lean
    p[:, 1] += 0.02 * g('stoop') * (1 - smooth(waist - 0.2, neck, p[:, 2]))
    return p * who['scale']


def _cavity(m):
    """How deep in a crease each point sits, 0 to 1."""
    d = relax(m, m['P'], 2, 0.6) - m['P']
    return np.clip((d * m['N']).sum(1) / 0.0007, -1, 1)


def _address(c, W, bones):
    """Where a point is along its arm: 0 at the shoulder, 1 at the wrist, more on the hand."""
    J = {k: np.array(v) for k, v in JOINTS['Female'].items()}
    q = np.c_[np.abs(c[:, 0]), c[:, 1:]]; al = np.zeros(len(c)); best = np.full(len(c), 9.0)
    for a, b, t0, t1 in (('shoulder', 'elbow', 0, 0.52), ('elbow', 'wrist', 0.52, 1), ('wrist', 'tip', 1, 1.4)):
        A, B = J[a], J[b]; t = (q - A) @ (B - A) / ((B - A) @ (B - A)); k = np.clip(t, 0, 1)
        d = np.linalg.norm(q - A - k[:, None] * (B - A), axis=1); near = d < best
        al[near] = (t0 + np.clip(t, 0 if a != 'shoulder' else -0.5, 1) * (t1 - t0))[near]; best = np.minimum(best, d)
    arm = W[:, [i for i, b in enumerate(bones) if b.split('.')[0] in ('arm', 'fore', 'hand')]].sum(1)
    return arm, al


def _finish(me, cage_c, who, bones):
    """The subdivided, sculpted skin with everything known about each point."""
    dg = bpy.context.evaluated_depsgraph_get(); e = me.evaluated_get(dg); q = e.to_mesh(); n = len(q.vertices)
    P, c = np.empty(n * 3, 'f4'), np.empty(n * 3, 'f4')
    q.vertices.foreach_get('co', P); q.attributes['address'].data.foreach_get('vector', c)
    q.calc_loop_triangles(); T = np.empty(len(q.loop_triangles) * 3, 'i4'); q.loop_triangles.foreach_get('vertices', T)
    names = {g.index: g.name for g in me.vertex_groups}; at = {b[0]: i for i, b in enumerate(bones)}
    W = np.zeros((n, len(bones)))
    for v in q.vertices:
        for g in v.groups:
            if names[g.group] in at:
                W[v.index, at[names[g.group]]] = g.weight
    e.to_mesh_clear()
    W /= np.maximum(W.sum(1, keepdims=True), 1e-6)
    m = dict(P=P.reshape(-1, 3).astype('f8'), T=T.reshape(-1, 3).astype('i8'), W=W, c=c.reshape(-1, 3).astype('f8'))
    m['arm'], m['al'] = _address(m['c'], W, [b[0] for b in bones]); m['N'] = normals(m['P'], m['T'])
    return m


def body_of(who):
    """Skin, joints and eyes for one person."""
    male = who.get('male', 0)
    (a, fa), (b, fb) = _base('Female'), _base('Male')
    J, bones = _joints(male)
    me, cage = (b if male > 0.5 else a), fa * (1 - male) + fb * male
    W = _bind(a, _joints(0)[1])  # one set of weights: points and bones correspond on every body
    limb = lambda n: n.split('.')[0] in ('arm', 'fore', 'hand')
    arm = W[:, [i for i, q in enumerate(bones) if limb(q[0])]].sum(1)
    me.data.attributes.new('address', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', fa.astype('f4').ravel())
    me.vertex_groups.clear()
    for i, q in enumerate(bones):
        g = me.vertex_groups.new(name=q[0])
        for v in np.where(W[:, i] > 0)[0].tolist():
            g.add([v], W[v, i], 'REPLACE')
    ez = EYE[0][2] + 0.047 * male
    who['scale'] = 1.0
    who['scale'] = who['height'] / _proportions(who, J, np.array([(0, -0.02, J['top'])]), np.zeros(1))[0, 2]
    move = lambda p, on=0.0: _proportions(who, J, np.atleast_2d(np.asarray(p, 'f8')), np.full(len(np.atleast_2d(p)), float(on)))
    low, high = ([0, .86, .9, 1.03, 1.18, 1.375, 1.45, 1.532, 1.639], [0, .88, .92, 1.05, 1.2, 1.42, 1.49, 1.579, 1.69])

    def place(p):
        """Where an address on the first body's middle line ends up on this one."""
        p = np.atleast_2d(np.asarray(p, 'f8')).copy(); p[:, 2] += (np.interp(p[:, 2], low, high) - p[:, 2]) * male
        return move(p)
    shaped = _proportions(who, J, _face(cage, who.get('face', {}), who['age'], ez), arm)
    me.data.vertices.foreach_set('co', shaped.astype('f4').ravel()); me.data.update()
    for k in me.modifiers:
        k.levels = 1
    skin = _finish(me, fa, who, bones)
    heads = [(n, p, move(h, limb(n))[0], move(t, limb(n) or n.startswith('clav'))[0]) for n, p, h, t in bones]
    hs = who['scale'] * who.get('head', 1.0); big = 1 + 0.1 * who.get('face', {}).get('eyes', 0)
    eyes = [(move((s * EYE[0][0], EYE[0][1] + 0.0012 * (big - 1) * 10, ez))[0], EYE[1] * hs * big) for s in (1, -1)]
    bpy.data.objects.remove(a); bpy.data.objects.remove(b)
    return dict(who=who, J=J, bones=heads, skin=skin, eyes=eyes, hs=hs, ez=ez, move=move, place=place, mid=(eyes[0][0] + eyes[1][0]) / 2, rng=np.random.default_rng(who.get('seed', 1)))


# --- faces -----------------------------------------------------------------------
def _hairline(c, hair):
    """How far inside the hair each address lies, in metres. Turn 0 is the forehead, 180 the nape."""
    z = c[:, 2] - EYE[0][2]; turn = np.degrees(np.arctan2(np.abs(c[:, 0]), -(c[:, 1] + 0.045)))
    low = np.interp(turn, [0, 25, 42, 58, 70, 80, 92, 106, 120, 135, 180], [.060, .059, .053, .031, .006, -.014, .012, .012, -.026, -.058, -.068]) - hair.get('low', 0) * smooth(75, 45, turn)
    thin = hair.get('recede', 0)
    low = low + thin * (0.034 * bump(turn, 36, 20) + 0.014 * bump(turn, 0, 16))
    f = z - low
    ear = (np.abs(c[:, 0]) - 0.0775) + 0.02 * smooth(0.028, 0.045, z) * -1
    f = np.where((np.abs(c[:, 0]) > 0.072) & (z < 0.034) & (z > -0.05) & (c[:, 1] > -0.025) & (c[:, 1] < 0.04), np.minimum(f, -ear), f)
    if hair.get('bald'):
        f = np.minimum(f, 0.036 + 0.022 * smooth(90, 150, turn) - 0.05 * (1 - smooth(55, 75, turn)) + 0.05 * (1 - hair['bald']) - z)
    return np.where(c[:, 2] > 1.4, f, -1)


def _beardline(c, kind):
    """The same for a beard ('full', 'short', 'goatee') or moustache."""
    X, Z = np.abs(c[:, 0]), c[:, 2] - EYE[0][2]
    lips = np.hypot(X / 0.0255, (Z + 0.066) / np.where(Z > -0.066, 0.0098, 0.0135)) - 1
    tache = np.minimum(0.026 - X, np.minimum(-0.0495 - 0.09 * X - Z, Z + 0.0665 + 0.1 * np.maximum(X - 0.02, 0)))
    tache = np.minimum(tache, lips * 0.012)
    if kind == 'moustache':
        return np.where(c[:, 1] < -0.09, tache, -1)
    cheek = np.interp(X, [0, 0.022, 0.04, 0.062, 0.075, 0.09], [-.05, -.051, -.052, -.026, .005, .01]) - Z
    low = Z + 0.118 + 0.02 * smooth(-0.1, -0.04, c[:, 1])
    f = np.minimum(np.minimum(cheek, low), np.minimum(lips * 0.012, -0.028 - c[:, 1] + 0.3 * np.clip(Z, -.05, 0)))
    if kind == 'goatee':
        f = np.minimum(f, 0.03 - X)
    return np.where(c[:, 2] > 1.38, f, -1)


def _tone(b):
    """Skin with blood in it: every colour is a place on the face, blended by eye."""
    who, m = b['who'], b['skin']; c, age = m['c'], who['age']
    base = np.array(who['skin']); pale = smooth(0.1, 0.45, base[0])
    X, Z = np.abs(c[:, 0]), c[:, 2] - EYE[0][2]; front = smooth(-0.055, -0.1, c[:, 1])
    s = lambda x, z, sx, sz: bump(X, x, sx) * bump(Z, z, sz) * front
    col = np.ones((len(c), 3)) * base
    col *= (1 + 0.07 * wobble(c, 45, 1) + 0.05 * wobble(c, 170, 2))[:, None]
    red = 0.6 * s(0.046, -0.04, 0.022, 0.02) + 0.75 * s(0, -0.036, 0.016, 0.014) + 0.3 * s(0, -0.1, 0.02, 0.012) + 0.5 * smooth(0.076, 0.084, X) * bump(Z, -0.005, 0.04) * (c[:, 2] > 1.45)
    hand = smooth(1.02, 1.12, m['al']) * (m['arm'] > 0.5); knuckle = hand * (0.4 + 0.6 * bump(m['al'], 1.22, 0.05))
    red = (red * who.get('ruddy', 1.0) + 0.35 * knuckle)
    col *= 1 + red[:, None] * (np.array((0.2, -0.16, -0.2)) * (0.5 + 0.5 * pale))
    tired = s(0.031, -0.0125, 0.016, 0.0045) * (0.3 + 0.5 * smooth(30, 80, age)) + 0.35 * s(0.033, 0.009, 0.018, 0.005)
    col *= 1 - tired[:, None] * np.array((0.3, 0.42, 0.36))
    if who.get('freckles'):
        k = smooth(0.32, 0.55, wobble(c, 330, 3)) * np.clip(s(0.03, -0.03, 0.035, 0.024) + s(0, -0.022, 0.02, 0.02), 0, 1) * who['freckles']
        col *= 1 - k[:, None] * np.array((0.3, 0.48, 0.55))
    spots = smooth(0.42, 0.6, wobble(c, 95, 4)) * smooth(58, 85, age) * (front * 0.7 + hand)
    col *= 1 - spots[:, None] * np.array((0.2, 0.32, 0.36))
    # A soft shadow under the brows' hairs
    w = who.get('brows', {}); t = np.clip((X - 0.013 - w.get('gap', 0)) / 0.041, 0, 1)
    line = 0.0185 + w.get('up', 0) + 0.0065 * w.get('arch', 1) * np.sin(np.pi * np.minimum(1, t * 1.2)) - 0.0035 * t
    k = bump(Z, line, 0.0021 * w.get('thick', 1) ** 0.5) * smooth(0.009, 0.015, X) * smooth(0.058, 0.05, X) * front
    hc = np.array(w.get('color', np.array(who['hair'].get('color', (0.02, 0.012, 0.008))) * 0.8))
    col += (hc - col) * (0.6 * k)[:, None]
    # Lips, a touch darker where they meet
    mouth = np.clip(1.6 * bump(X, 0, 0.0195) ** 0.6 * np.where(Z > -0.0665, bump(Z, -0.0655, 0.0062), bump(Z, -0.068, 0.0078)) * front, 0, 1)
    col += (np.array(who['lips']) - col) * (mouth * 0.85)[:, None]
    # Shadow of a shave, and scalp darkened under whatever hair is worn
    hc = np.array(who['hair'].get('color', (0.02, 0.012, 0.008)))
    if who.get('stubble'):
        k = smooth(-0.002, 0.012, np.maximum(_beardline(c, 'full'), _beardline(c, 'moustache'))) * who['stubble'] * (0.8 + 0.2 * wobble(c, 400, 5))
        col += (hc * 0.6 + base * np.array((0.3, 0.34, 0.42)) - col) * (0.6 * k)[:, None]
    if who.get('beard'):
        k = smooth(-0.003, 0.006, _beardline(c, who['beard']))
        col += (np.array(who.get('beard_color', hc)) * 0.7 - col) * (0.85 * k)[:, None]
    if who['hair']['style'] not in ('none', 'scarf'):
        k = smooth(-0.002, 0.009, _hairline(c, who['hair']) + 0.004 * wobble(c, 300, 6)) * who['hair'].get('cover', 0.9)
        col += (hc * 0.75 - col) * k[:, None]
    # Creases hold shade; lids meet the eye in a dark line of lashes
    col *= 1 - 0.34 * np.clip(_cavity(m), 0, 1)[:, None] * (c[:, 2] > 1.4)[:, None] + 0.05 * np.clip(-_cavity(m), 0, 1)[:, None]
    for e, r in b['eyes']:
        d = m['P'] - e; k = smooth(1.17, 1.07, np.linalg.norm(d, axis=1) / r) * (d[:, 1] < 0.35 * r)
        col *= 1 - k[:, None] * np.where(d[:, 2] > -0.1 * r, 0.8, 0.35)[:, None]
    m['C'] = np.clip(col, 0.002, 1); m['kind'] = 0
    return m


def _wrinkle(b):
    """Lines a face has earned: across the forehead, between the brows, beside the eyes, round the neck."""
    m, age = b['skin'], b['who']['age']; old = smooth(38, 85, age)
    if not old:
        return
    c = m['c']; X, Z = np.abs(c[:, 0]), c[:, 2] - EYE[0][2]; front = smooth(-0.06, -0.09, c[:, 1])
    n = wobble(c, 60, 9)
    d = 0.5 * np.sin((Z + 0.02 * X * X / 0.05 + 0.0016 * n) / 0.0075 * 6.283) ** 2 * bump(Z, 0.046, 0.016) * smooth(0.055, 0.035, X) * front
    fan = np.arctan2(Z - 0.0, X - 0.045)
    d += 0.55 * np.sin(fan * 9 + n) ** 2 * bump(np.hypot(X - 0.058, Z), 0, 0.011) * smooth(0.05, 0.054, X) * smooth(-0.02, -0.06, c[:, 1])
    d += 0.7 * bump(X, 0.006 + 0.002 * n, 0.0022) * bump(Z, 0.018, 0.009) * front
    neck = bump(c[:, 2], 1.41, 0.03) * smooth(0.03, -0.03, c[:, 1])
    d += 0.6 * np.sin(c[:, 2] / 0.014 * 6.283 + n * 2) ** 2 * neck * (Z < -0.1)
    m['P'] = m['P'] - m['N'] * (0.0016 * old * d * b['hs'])[:, None]; m['N'] = normals(m['P'], m['T'])


def _eyes(b):
    """Two wet eyes with a dark ring round the iris, a highlight, and lashes along the real edge of each lid."""
    who, out = b['who'], []
    head = np.eye(len(b['bones']))[4]; iris = np.array(who['eyes']); white = np.array(who.get('whites', (0.52, 0.47, 0.44)))
    ring = [(0, 0), (.17, 0), (.2, iris * 1.7 + .004), (.3, iris * 1.35), (.41, iris * 0.8), (.47, iris * 0.22), (.51, iris * 0.3), (.56, white * 0.8), (.75, white), (.93, white * (0.85, 0.7, 0.66)), (1.0, white * (0.7, 0.5, 0.45))]
    a = np.arange(22) / 22 * 2 * np.pi; tree = BVHTree.FromPolygons(b['skin']['P'].tolist(), b['skin']['T'].tolist())
    look = np.array((who.get('glance', 0.03), 0, -0.035))
    for (e, r), side in zip(b['eyes'], (1, -1)):
        f = unit(np.array((0, -1., 0)) + look); u = unit(np.cross(f, (0, 0, 1.))); v = np.cross(u, f); P, C = [], []
        for rho, col in ring:
            rho = max(rho, 1e-3); lift = 1 + 0.045 * max(0, 1 - (rho / 0.5) ** 2)
            P.append(e + r * lift * (f * math.sqrt(1 - rho * rho) + rho * (np.cos(a)[:, None] * u + np.sin(a)[:, None] * v)))
            C += [np.ones(3) * col] * len(a)
        m = grid(np.array(P), head, wrap=True, flip=True, C=np.array(C), kind=1)
        m['N'] = unit(m['P'] - e); out.append(m)
        k = e + r * 1.06 * unit(f - 0.2 * u * np.sign(u[0]) + 0.24 * v); t = np.arange(7) / 7 * 6.283
        out.append(dict(P=np.concatenate([[k + f * 0.0002], k + 0.085 * r * (np.cos(t)[:, None] * u + np.sin(t)[:, None] * v)]), T=np.array([(0, i + 1, (i + 1) % 7 + 1) for i in range(7)]), W=np.tile(head, (8, 1)), C=np.ones((8, 3)) * 0.95, kind=1))
        # Lashes: walk up from the pupil until the skin is in front of the eye
        rim, low = [], []
        for x in np.linspace(-0.98, 1.08, 15):
            for up, keep in ((1, rim), (-1, low)):
                for z in np.arange(0, 1.1, 0.03):
                    o = e + (side * x * r, 0, up * z * r); hit = tree.ray_cast(Vector(o + (0, -0.05, 0)), Vector((0, 1, 0)), 0.09)[0]
                    if hit and hit[1] < e[1] - math.sqrt(max(0, 1 - x * x - z * z)) * r * 0.98 + 0.0008:
                        keep.append((np.array(hit), x)); break
        for line, long, up in ((rim, 0.0052, 0.6), (low, 0.0016, -0.7)):
            if len(line) > 4:
                p = np.array([q for q, _ in line]); x = np.array([k for _, k in line])
                p[1:-1] = (p[:-2] + p[1:-1] * 2 + p[2:]) / 4
                reach = long * b['hs'] * (0.45 + 0.55 * smooth(-1, 0.6, x)) * who.get('lashes', 1.0)
                tip = p + reach[:, None] * unit(np.c_[side * 0.55 * x, np.full(len(x), -1.0), np.full(len(x), up)])
                m = grid(np.array([p + (0, -0.0003, 0), (p + tip) / 2 + (0, 0, -0.0004 * up), tip]), head, C=np.ones((len(x) * 3, 3)) * np.array(who.get('lash', (0.012, 0.008, 0.006))), kind=2)
                out.append(m)
    return out


def _brows(b, far):
    """Short hairs lying outwards along the ridge."""
    who, rng, m = b['who'], b['rng'], b['skin']; f = who.get('brows', {}); X, Z = np.abs(m['c'][:, 0]), m['c'][:, 2] - EYE[0][2]
    near = np.where((m['c'][:, 1] < -0.06) & (np.abs(Z - 0.02) < 0.022) & (X < 0.07))[0]
    head = np.eye(len(b['bones']))[4]; n = 45 if far else 150; P, T, Ns = [], [], []
    col = np.array(f.get('color', np.array(who['hair'].get('color', (0.02, 0.012, 0.008))) * 0.8))
    for s in (1, -1):
        t = np.sort(rng.random(n)); arch = f.get('arch', 1.0)
        x = 0.013 + f.get('gap', 0) + 0.041 * t
        z = 0.0175 + f.get('up', 0) + 0.0065 * arch * np.sin(np.pi * np.minimum(1, t * 1.2)) - 0.003 * t + rng.normal(0, 0.0014 * f.get('thick', 1), n) * (1.2 - 0.8 * t)
        c = m['c'][near]; i = near[np.argmin((c[:, None, 0] - s * x) ** 2 + (c[:, None, 2] - EYE[0][2] - z) ** 2, 0)]
        at = m['P'][i] + m['N'][i] * 0.0006 + np.c_[s * x - m['c'][i, 0], np.zeros(n), z - Z[i]] * b['hs']
        d = unit(np.c_[s * np.ones(n), np.full(n, 0.12), 0.5 - 0.85 * t + rng.normal(0, 0.1, n)]) * (0.0075 * (1.6 if far else 1) * b['hs'])
        w = 0.0006 * f.get('thick', 1) * (3 if far else 1) * b['hs']
        Ns.append(m['N'][i]); k = len(P) * 3 * n
        P.append(np.stack([at - (0, 0, w), at + (0, 0, w), at + d], 1).reshape(-1, 3))
        T.append(np.arange(3 * n).reshape(-1, 3) + k)
    P = np.concatenate(P); N = np.repeat(np.concatenate(Ns), 3, 0)
    return dict(P=P, T=np.concatenate(T), W=np.tile(head, (len(P), 1)), C=np.tile(col, (len(P), 1)), N=N, kind=2)


# --- hair ------------------------------------------------------------------------
def _scatter(m, f, n, rng, gap=0.0):
    """n roots spread evenly over the triangles where f is positive, optionally at least gap apart."""
    T = m['T'][(f[m['T']] > 0).all(1)]
    area = np.linalg.norm(np.cross(m['P'][T[:, 1]] - m['P'][T[:, 0]], m['P'][T[:, 2]] - m['P'][T[:, 0]]), axis=1)
    t = T[rng.choice(len(T), n * (12 if gap else 1), p=area / area.sum())]
    u = rng.random((len(t), 2)); u = np.where(u.sum(1, keepdims=True) > 1, 1 - u, u); k = np.c_[1 - u.sum(1), u]
    P, N = ((m[a][t] * k[:, :, None]).sum(1) for a in ('P', 'N'))
    if gap:
        keep = []
        for i, p in enumerate(P):
            if all(np.linalg.norm(p - P[j]) > gap for j in keep):
                keep.append(i)
            if len(keep) == n:
                break
        P, N = P[keep], N[keep]
    return P, unit(N)


def _comb(b, P, d, length, segs, pull, shell, tree, face=True, fall=None):
    """Walk every strand out from its root: bend it by pull(p, d, t), then keep it off the skin and out of the eyes."""
    n, hs = len(P), b['hs']; up = [unit(P - b['skull'])]; P = P + up[0] * (0.7 * np.broadcast_to(shell(1), n))[:, None]
    path = [P]; step_ = (np.broadcast_to(length, n) / segs)[:, None]
    p = P
    for i in range(segs):
        t = (i + 1) / segs
        d = unit(d + pull(p, d, t)); q = p + d * step_; s = shell(t); N = np.empty_like(q)
        for j in range(n):
            at, nor, _, gap = tree.find_nearest(q[j]); nor = np.array(nor)
            off = q[j] - at; side = off @ nor; N[j] = nor
            if side < s[j]:
                q[j] = np.array(at) + nor * s[j]
        if fall is not None:  # over the shoulders, hair lies down the chest or the back, never out along the arm
            low = np.where((q[:, 2] - b['mid'][2]) / hs < -0.085)[0]
            for j in low:
                x = np.clip(q[j, 0], -0.088 * hs, 0.088 * hs)
                hit = tree.ray_cast(Vector((x, fall[j] * 0.6, q[j, 2])), Vector((0, -fall[j], 0)), 0.75)[0]
                if hit:
                    y = hit[1] + fall[j] * (s[j] + 0.009)
                    q[j] = (q[j, 0] + (x - q[j, 0]) * 0.6, y if (q[j, 1] - y) * fall[j] < 0 else y + (q[j, 1] - y) * 0.6, q[j, 2])
        if face:
            z = (q[:, 2] - b['mid'][2]) / hs; y = (q[:, 1] - b['skull'][1]) / hs
            inside = (z < 0.052) & (z > -0.15) & (y < -0.03) & (np.abs(q[:, 0]) < 0.067 * hs)
            q[inside, 0] = np.where(q[inside, 0] >= 0, 1, -1) * 0.067 * hs
        d = unit(q - p); path.append(q); up.append(N); p = q
    return np.stack(path, 1), np.stack(up, 1)


def _ribbons(b, path, up, width, color, dark=0.5, tip=0.25, sheen=0.35):
    """Flat ribbons lying on the head, each slightly tilted and slightly its own colour."""
    rng = b['rng']; n, k = path.shape[:2]; d = unit(np.gradient(path, axis=1))
    side = unit(np.cross(d, up)); tilt = rng.normal(0, 0.35, (n, 1, 1)); side = unit(side * np.cos(tilt) + up * np.sin(tilt))
    t = np.linspace(0, 1, k)[None, :, None]
    w = np.broadcast_to(width, n)[:, None, None] * (1 - (1 - tip) * t ** 2.2) / 2
    P = np.stack([path - side * w, path + side * w], 2)
    N = unit(up + side * rng.normal(0, sheen, (n, 1, 1)) + d * rng.normal(0, 0.15, (n, 1, 1))); N = np.stack([N, N], 2)
    C = np.array(color)[None, None] * (dark + (1.12 - dark) * smooth(0, 0.7, t)) * np.exp(rng.normal(0, 0.16, (n, 1, 1)))
    C = np.stack([C, C], 2)
    a = np.arange(n * k * 2).reshape(n, k, 2)
    q = np.stack([a[:, :-1, 0], a[:, :-1, 1], a[:, 1:, 1], a[:, 1:, 0]], -1).reshape(-1, 4)
    head = np.eye(len(b['bones']))[4]
    return dict(P=P.reshape(-1, 3), N=N.reshape(-1, 3), C=np.clip(C.reshape(-1, 3), 0, 1), T=np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]), W=np.tile(head, (n * k * 2, 1)), kind=2)


def _cap(b, thick, color, f=None):
    """A dark, soft body of hair under the strands, so no scalp shows between them."""
    m = b['skin']; f = (_hairline(m['c'], b['who']['hair']) if f is None else f) - 0.004 - 0.004 * wobble(m['c'], 110, 15)
    m = clip({**m, 'f': f}, f - 0.001); lift = thick * smooth(0, 0.02 + thick * 0.8, m['f']) * (1 + 0.25 * wobble(m['c'], 60, 8)) + 0.0006
    m['P'] = relax(m, m['P'], 6) + unit(m['P'] - b['skull']) * lift[:, None]
    n = len(m['P']); m['C'] = np.tile(np.array(color) * 0.4, (n, 1)); m['W'] = np.tile(np.eye(len(b['bones']))[4], (n, 1)); m['kind'] = 2
    m['N'] = normals(m['P'], m['T'])
    return _thin(m, 420) if b['far'] else m


def _plait(b, path, r, color, turns, far):
    """Three strands crossing over along a path."""
    path = np.asarray(path); n = len(path); d = unit(np.gradient(path, axis=0)); x = unit(np.cross(d, (0, 1., 0.2)))
    y = np.cross(d, x); t = np.linspace(0, 1, n); head = np.eye(len(b['bones']))[4]; out = []
    for i in range(3):
        a = t * turns * 2 * np.pi + i * 2.0944; taper = r * (1 - 0.45 * t ** 2)
        m = tube(path + (x * (np.sin(a) * taper * 0.75)[:, None] + y * (np.sin(2 * a) * taper * 0.42)[:, None]), taper * 0.62, head, 4 if far else 7, kind=2)
        m['C'] = np.tile(np.array(color) * (0.85 + 0.15 * i), (len(m['P']), 1)) * (0.75 + 0.35 * wobble(m['P'], 260, i))[:, None]
        out.append(m)
    return out


def _down(b, p, d, length, n, tree, shell):
    """One heavy tress falling from p."""
    path, _ = _comb(b, np.array([p]), unit(np.array([d], 'f8')), length, n, lambda p, d, t: np.array((0, 0, -0.55)), lambda t: np.array([shell]), tree, False)
    return path[0]


def _hair(b, clothes, far):
    """Every style is the same strands, told to fall differently."""
    who = b['who']; h = who['hair']; style, col, hs, rng = h['style'], np.array(h.get('color', (.02, .012, .008))), b['hs'], b['rng']
    out = []
    tree, solid = _tree(b['skin'], *clothes)
    m = b['skin']; f = _hairline(m['c'], h); mid, C = b['mid'], b['skull']
    hat = who.get('hat')
    if hat:  # only what shows below the brim
        f = np.minimum(f, np.interp(m['c'][:, 1], [-0.12, 0.05], [0.03, 0.012] if hat['is'] == 'beanie' else [0.055, 0.045]) + EYE[0][2] - m['c'][:, 2])
    much = (0.12 if far else 1) * h.get('count', 1); wide = (3.6 if far else 1) * hs
    grow = lambda n, gap=0.0: _scatter(m, f, max(8, int(n)), rng, gap)
    flat = lambda d, N: unit(d - N * (d * N).sum(1, keepdims=True))
    rel = lambda p: (p - C) / hs
    grey = h.get('grey')

    def paint(r):
        """Some whole locks go white before the others."""
        if grey:
            n = len(r['P']); block = n // max(1, r.get('strands', 1)); k = rng.random(max(1, r.get('strands', 1))) < grey
            r['C'][:len(k) * block] += (np.array((0.42, 0.4, 0.37)) - r['C'][:len(k) * block]) * (np.repeat(k, block) * 0.45)[:, None]
        return r

    if style in ('none', 'scarf'):
        return out
    if style in ('curls', 'afro'):
        L = h['length'] * hs; out.append(_cap(b, L * 0.42, col))
        P, N = grow(h.get('strands', 1250) * much * (1.25 if far else 1)); n, k = len(P), 5 if far else 9
        ln, ph, tight, R = L * rng.uniform(0.75, 1.15, n), rng.random(n) * 6.28, h['curl'] * rng.uniform(0.75, 1.25, n), h['radius'] * hs
        d = unit(unit(P - C) * 0.8 + N + rng.normal(0, 0.3, (n, 3))); side = unit(np.cross(d, (0, 0.2, 1.)))
        up = np.cross(d, side); t = np.linspace(0, 1, k + 1)
        path = P[:, None] + d[:, None] * (ln[:, None] * t)[..., None] + np.array((0, 0, -1.0)) * (h.get('weight', 0.3) * ln[:, None] * t ** 2)[..., None]
        a = ph[:, None] + t * tight[:, None] * 6.283; grown = (R * np.minimum(1, t * 3))[None, :, None]
        path = path + (side[:, None] * np.cos(a)[..., None] + up[:, None] * np.sin(a)[..., None]) * grown
        # one soft outline
        reach = np.linalg.norm(path - C, axis=2, keepdims=True)
        path = C + (path - C) * np.minimum(1, (hs * 0.094 + L * 0.9 * (1 + 0.10 * wobble(P, 32, 3)))[:, None, None] / reach)
        q = rel(path); r = np.linalg.norm(q / (0.083, 0.102, 0.093), axis=2, keepdims=True)
        path = np.where((r < 1.03) & (q[..., 2:] > -0.03), C + q * (1.03 / np.maximum(r, 1e-3)) * hs, path)
        path = path[_clear(b, path, np.zeros(n, bool))]; n = len(path)
        r = _ribbons(b, path, unit(path - C), 0.0044 * wide * h.get('width', 1), col, 0.45, 0.75, 0.6); r['strands'] = n
        out.append(paint(r))
        return out
    if style in ('crop', 'balding', 'thin'):
        L = h.get('length', 0.03) * hs; out.append(_cap(b, 0.0022 * hs, col * 1.8, f)) if h.get('cover', 1) > 0.5 else None
        P, N = grow(h.get('strands', 1500) * much); n = len(P); q = rel(P); top = smooth(0.35, 0.8, N[:, 2])[:, None]
        part = h.get('part', 0.03)
        d = np.c_[np.sign(q[:, 0] - part) * 0.7, np.full(n, h.get('sweep', -0.5)), np.zeros(n)] * top + np.c_[np.zeros(n), 0.35 * np.ones(n), -np.ones(n)] * (1 - top)
        d = unit(flat(d, N) + N * (h.get('lift', 0.35) * (0.35 + 0.65 * top)) + rng.normal(0, h.get('mess', 0.16), (n, 3)))
        ln = L * rng.uniform(0.6, 1.1, n) * (0.45 + 0.55 * top[:, 0]) * (0.6 + 0.4 * smooth(0, 0.03, _hairline(P * 0 + (P - mid) / hs + (0, EYE[0][1], EYE[0][2]), h)))
        sh = rng.uniform(0.002, 0.004 + h.get('volume', 0.006), n) * hs * (0.4 + 0.6 * top[:, 0])
        path, up = _comb(b, P, d, ln, 2 if far else 4, lambda p, d, t: -0.25 * unit(p - C) + (0, 0, -0.1), lambda t: sh * min(1, t * 1.6), tree, False)
        r = _ribbons(b, path, up, 0.0042 * wide, col, 0.6, 0.35); r['strands'] = n; out.append(paint(r))
        return out
    if style in ('bob', 'long'):
        out.append(_cap(b, 0.003 * hs, col * 1.6, f)); part = h.get('part', 0.02); end = mid[2] - h['length'] * hs
        P, N = grow(h.get('strands', 950) * much); n = len(P); q = rel(P); way = np.where(q[:, 0] > part, 1.0, -1.0)
        back = smooth(-0.02, 0.05, q[:, 1]); top = smooth(0.3, 0.8, N[:, 2])
        d = flat(np.c_[way * (0.4 + 0.9 * top * (1 - 0.6 * back)) * (1 - 0.75 * back), 0.1 + 0.6 * back + 0.35 * h.get('swept', 0.5) * (1 - back), -0.4 * np.ones(n)], N)
        fringe = np.zeros(n, bool)
        if h.get('fringe'):
            fringe = (q[:, 1] < -0.045) & (np.abs(q[:, 0]) < 0.055) & (q[:, 2] > 0.03)
            d[fringe] = unit(np.c_[q[fringe, 0] * 3, np.full(fringe.sum(), -1.0), np.full(fringe.sum(), -0.3)])
        ln = np.maximum(0.03, (P[:, 2] - end) * 1.18 + 0.03 * top) * rng.uniform(0.9, 1.04, n)
        ln[fringe] = (np.hypot(P[fringe, 2] - mid[2] - 0.026 * hs, 0.02) + 0.035) * rng.uniform(0.92, 1.05, fringe.sum())
        full = h.get('volume', 0.014); sh = rng.uniform(0.004, full, n) * hs
        wave, phase = h.get('wave', 0) * hs, rng.normal(0, 0.7, n)
        pull = lambda p, d, t: np.c_[0.10 * way * (~fringe) * (t < 0.3), 0.06 * back, -0.7 * np.ones(n)]
        path, up = _comb(b, P, d, ln, 6 if far else 11, pull, lambda t: sh * min(1, t * 4) * (1 - 0.35 * h.get('tuck', 0.3) * t), tree, False, np.where(q[:, 1] < h.get('front', -0.02), -1, 1))
        path = _close(b, path, 0.086 + full * 0.7); keep = _clear(b, path, fringe)
        if wave:
            t = np.linspace(0, 1, path.shape[1]); s = np.cross(unit(np.gradient(path, axis=1)), up)
            path = path + (s + 0.5 * up) * (wave * smooth(0.1, 0.5, t) * np.sin(t * h.get('waves', 3.5) * 6.283 + phase[:, None]))[..., None]
        # Strands gather into locks towards their ends
        g = P[rng.choice(n, max(6, n // 9), False)]; which = np.argmin(((P[:, None] - g[None]) ** 2).sum(2), 1)
        t = np.linspace(0, 1, path.shape[1])
        for k in np.unique(which[~fringe]):
            i = np.where((which == k) & ~fringe)[0]; path[i] += (path[i].mean(0) - path[i]) * (0.45 * t ** 1.5)[None, :, None]
        r = _ribbons(b, path[keep], up[keep], h.get('ribbon', 0.0062) * wide, col, 0.55, 0.45)
        r['strands'] = int(keep.sum()); out.append(paint(r))
        return out
    if style in ('bun', 'tail', 'plaits'):
        out.append(_cap(b, 0.002 * hs, col * 1.6, f)); P, N = grow(h.get('strands', 700) * much); n = len(P); q = rel(P)
        if style == 'plaits':
            goal = np.c_[np.where(q[:, 0] > h.get('part', 0), 0.077, -0.077), np.full(n, 0.03), np.full(n, -0.075)]
        else:
            goal = np.tile(np.array(h.get('at', (0, 0.105, 0.03))), (n, 1))
        aim = C + goal * hs; far_ = np.linalg.norm(aim - P, axis=1); sh = rng.uniform(0.004, h.get('volume', 0.009), n) * hs
        path, up = _comb(b, P, flat(aim - P, N), far_ * 1.16, 4 if far else 7, lambda p, d, t: 0.9 * unit(aim - p), lambda t: sh * (0.5 + 0.5 * min(1, t * 3)), tree, False)
        path += (aim[:, None] - path) * (smooth(0.7, 1, np.linspace(0, 1, path.shape[1])) * 0.8)[None, :, None]
        r = _ribbons(b, path, up, 0.0058 * wide, col, 0.62, 0.6); r['strands'] = n; out.append(paint(r))
        loose = grow(40 * (0.5 if far else 1)); d = unit(loose[1] * 0.4 + rng.normal(0, 0.4, loose[0].shape) + (0, 0, -0.5))  # flyaways
        path, up = _comb(b, *[loose[0], d], 0.05 * hs, 4, lambda p, d, t: rng.normal(0, 0.12, p.shape) + (0, 0, -0.25), lambda t: np.full(len(p_ := loose[0]), 0.004 * hs), tree)
        out.append(_ribbons(b, path, up, 0.0011 * wide, col, 1, 0.2))
        if style == 'bun':
            K = C + np.array(h.get('at', (0, 0.105, 0.03))) * hs; axis = unit(K - C); R = h.get('size', 0.034) * hs; K = K + axis * R * 0.35
            u = unit(np.cross(axis, (1, 0.1, 0.0))); v = np.cross(axis, u); n = int(150 * (0.3 if far else 1))
            a = np.linspace(0, 1, 5 if far else 9)
            th = rng.random(n) * 6.283; lat = rng.uniform(-0.75, 1.1, n); arc = rng.uniform(1.6, 2.8, n)
            ang = th[:, None] + a * arc[:, None]; la = lat[:, None] + 0.35 * np.sin(a * 3.14 + th[:, None])
            r_ = R * (1 + 0.1 * np.sin(ang * 3 + lat[:, None] * 5)) * rng.uniform(0.94, 1.05, (n, 1))
            path = K + (np.cos(la) * np.cos(ang) * r_)[..., None] * u + (np.cos(la) * np.sin(ang) * r_)[..., None] * v + (np.sin(la) * r_ * 0.8)[..., None] * axis
            r = _ribbons(b, path, unit(path - K), 0.0085 * wide, col, 0.7, 0.8, 0.3); r['strands'] = n; out.append(paint(r))
            s = np.linspace(-1, 1, 7)
            ring = [tube([K + axis * R * 0.8 * z for z in s], R * 0.93 * np.sqrt(np.maximum(0.02, 1 - s * s)), np.eye(len(b['bones']))[4], 10, kind=2)]
            ring[0]['C'] = np.tile(col * 0.4, (len(ring[0]['P']), 1)); out += ring
        else:
            for s in ((1, -1) if style == 'plaits' else (0,)):
                p = C + (np.array((0.077 * s, 0.03, -0.075)) if s else np.array(h.get('at', (0, 0.105, 0.03)))) * hs
                path = _down(b, p, (0.5 * s, -0.25 if s else 0.8, -0.6), h['length'] * hs, 10 if far else 26, tree, 0.016 * hs)
                out += _plait(b, path, 0.0165 * hs, col, h['length'] / 0.055 * 0.5, far)
                i = min(len(path) - 2, int(len(path) * 0.93))
                tie = tube(path[i:i + 2], 0.011 * hs, np.eye(len(b['bones']))[4], 8, kind=CLOTH)
                tie['C'] = np.tile(np.array(h.get('tie', (0.5, 0.04, 0.05))), (len(tie['P']), 1)); out.append(tie)
        return out
    if style in ('braids', 'locs'):
        thick = h.get('thick', 0.0052 if style == 'braids' else 0.0075) * hs; out.append(_cap(b, 0.005 * hs, col, f))
        n = int(h.get('strands', 95 if style == 'braids' else 62) * (0.45 if far else 1))
        P, N = grow(n, 0.0125 * hs if style == 'braids' else 0.016 * hs); n = len(P); q = rel(P); k = 7 if far else 15
        back = smooth(-0.03, 0.05, q[:, 1]); way = np.where(q[:, 0] > h.get('part', 0.0), 1.0, -1.0)
        d = flat(np.c_[way * (1 - 0.85 * back), 0.55 + 0.4 * back, np.full(n, -0.2)], N) + N * 0.25
        sh = (thick + rng.uniform(0, h.get('volume', 0.02), n) * hs)
        ln = np.maximum(0.06 * hs, (P[:, 2] - (mid[2] - h['length'] * hs)) * 1.12) * rng.uniform(0.88, 1.05, n)
        path, _ = _comb(b, P, unit(d), ln, k, lambda p, d, t: np.c_[0.1 * way * (t < 0.4), 0.1 * np.ones(n), -0.42 * np.ones(n)], lambda t: sh * min(1, 0.4 + t * 2), tree, True, np.where(q[:, 1] < h.get('front', -0.03), -1, 1))
        path = _close(b, path, 0.089 + h.get('volume', 0.02) * 0.6)
        for i in range(n):
            fine = path[i]
            r = thick * (1 - 0.25 * np.linspace(0, 1, k + 1) ** 3) * ((1 + 0.22 * np.sin(np.arange(k + 1) * 2.4 + i)) if style == 'braids' else 1 + 0.18 * wobble(fine, 60, i))
            m_ = tube(fine, r * (1.6 if far else 1), np.eye(len(b['bones']))[4], 3 if far else 5, kind=2)
            tone = np.repeat(1 + 0.3 * np.sin(np.arange(k + 1) * 3.1 + i), 3 if far else 5) * rng.uniform(0.75, 1.3)
            m_['C'] = np.tile(col, (len(m_['P']), 1)); m_['C'][:len(tone)] *= tone[:, None]
            if h.get('tips'):
                m_['C'][-len(tone) // 4:] = h['tips']
            out.append(m_)
        return out
    raise KeyError(style)


def _close(b, path, wide):
    """Hair hangs from the widest part of the head: it does not stand out like a tent."""
    q = (path - b['skull']) / b['hs']; x, y = np.abs(q[..., 0]), q[..., 1]; low = smooth(-0.02, -0.07, q[..., 2])
    q[..., 0] = np.sign(q[..., 0]) * np.minimum(x, wide - 0.010 * low + 0.12 * np.maximum(0, x - wide))
    q[..., 1] = np.minimum(y, wide + 0.026 + 0.12 * np.maximum(0, y - wide))
    return b['skull'] + q * b['hs']


def _clear(b, path, fringe):
    """Which strands stay off the face."""
    q = (path - b['mid']) / b['hs']; on = (np.abs(q[..., 0]) < 0.05) & (q[..., 2] < 0.035) & (q[..., 2] > -0.12) & (q[..., 1] < 0.02)
    return ~on.any(1) | fringe


def _beard(b, far):
    who = b['who']; kind, m, rng, hs = who.get('beard'), b['skin'], b['rng'], b['hs']
    if not kind:
        return []
    f = _beardline(m['c'], kind); col = np.array(who.get('beard_color', who['hair'].get('color', (0.1, 0.1, 0.1))))
    L = who.get('beard_length', 0.014) * hs
    P, N = _scatter(m, f, int((110 if far else 800) * (0.3 if kind == 'moustache' else 1)), rng); n = len(P)
    z = (P[:, 2] - b['mid'][2]) / hs; x = P[:, 0] / hs; lip = z > -0.064
    d = unit(np.c_[np.where(lip, np.sign(x) * 0.8, x * 6), np.full(n, -0.25), -np.ones(n)] + N * 0.45 + rng.normal(0, 0.22, (n, 3)))
    ln = L * rng.uniform(0.6, 1.15, n) * np.where(lip, 0.7, 0.55 + 0.6 * smooth(-0.05, -0.11, z))
    t = np.linspace(0, 1, 3 if far else 4)
    path = P[:, None] + d[:, None] * (ln[:, None] * t)[..., None] + np.array((0, 0, -1)) * (ln[:, None] * 0.35 * t ** 2)[..., None]
    return [_ribbons(b, path, np.repeat(N[:, None], len(t), 1), 0.0026 * (2.6 if far else 1) * hs, col, 0.75, 0.4, 0.5)]


# --- clothes ---------------------------------------------------------------------
# hem and rise are heights on the first body. ease is the air between cloth and skin; loose lets it hang.
KINDS = dict(
    sweater=dict(cut='top', kind=KNIT, ease=0.013, hem=0.80, sleeve=0.97, neck='crew', loose=0.55, fold=1.0, rib=0.021, thick=0.006),
    cardigan=dict(cut='top', kind=KNIT, ease=0.017, hem=0.77, sleeve=0.97, neck='v', vee=1.13, open=0.035, loose=0.6, fold=1.0, rib=0.016, thick=0.006, buttons=0),
    shirt=dict(cut='top', kind=CLOTH, ease=0.008, hem=0.79, sleeve=0.97, neck='collar', loose=0.6, fold=1.3, thick=0.0015, collar=0.036, placket=True, cuff=True),
    tee=dict(cut='top', kind=CLOTH, ease=0.007, hem=0.80, sleeve=0.33, neck='crew', loose=0.5, fold=1.0, thick=0.002),
    waistcoat=dict(cut='top', kind=CLOTH, ease=0.015, hem=0.86, sleeve=-1, neck='v', vee=1.17, loose=0.2, fold=0.4, thick=0.004, buttons=5, placket=True),
    dress=dict(cut='top', kind=CLOTH, ease=0.007, hem=0.45, sleeve=0.5, neck='crew', loose=0.25, fold=0.8, thick=0.0015, flare=0.22, pleat=9),
    gown=dict(cut='top', kind=CLOTH, ease=0.021, hem=0.36, sleeve=0.93, neck='v', vee=1.05, wrap=True, loose=0.7, fold=1.4, thick=0.007, flare=0.10, pleat=6, facing=0.05, belt=True, pockets=True),
    coat=dict(cut='top', kind=CLOTH, ease=0.024, hem=0.42, sleeve=1.0, neck='v', vee=1.17, wrap=True, loose=0.6, fold=0.8, thick=0.008, flare=0.12, pleat=4, facing=0.075, lapel=True, buttons=4, pockets=True),
    jacket=dict(cut='top', kind=CLOTH, ease=0.017, hem=0.78, sleeve=1.0, neck='v', vee=1.16, wrap=True, loose=0.45, fold=0.7, thick=0.005, facing=0.06, lapel=True, buttons=3, pockets=True),
    uniform=dict(cut='top', kind=CLOTH, ease=0.015, hem=0.74, sleeve=1.0, neck='crew', up=0.01, loose=0.4, fold=0.5, thick=0.004, collar=0.03, placket=True, buttons=6, button=(0.55, 0.38, 0.13), belt='buckle', pockets=True),
    trousers=dict(cut='legs', kind=CLOTH, ease=0.007, hem=0.075, rise=1.0, loose=0.75, fold=1.0, thick=0.002),
    jeans=dict(cut='legs', kind=DENIM, ease=0.006, hem=0.085, rise=0.985, loose=0.35, fold=1.0, thick=0.0025),
    leggings=dict(cut='legs', kind=CLOTH, ease=0.0025, hem=0.09, rise=1.0, loose=0, fold=0.25, thick=0.001),
    skirt=dict(cut='legs', kind=CLOTH, ease=0.006, hem=0.47, rise=1.02, loose=0.3, fold=0.8, thick=0.002, flare=0.2, pleat=10, skirt=True),
)
HIPS = 0.876  # skirts and coat tails are hung from a clean ring here, above where the legs part


def _fields(g, m):
    """Signed distances, in metres on the first body, to each edge of a garment: hem, neck, cuffs, front."""
    c, arm, al = m['c'], m['arm'], m['al']; x, y, z = c.T; X = np.abs(x); far = np.full(len(c), 9.0)
    if g['cut'] == 'legs':
        return np.stack([z - g['hem'], np.where(y < 0, 0.0, 0.012) + g['rise'] - z, far, far], 1) - (arm > 0.35)[:, None] * 9.0

    hem = np.where(arm > 0.5, 9.0, z - g['hem'])
    up = dict(crew=0.012, collar=0.028, v=0.022, scoop=-0.03, high=0.045)[g['neck']] + g.get('up', 0)
    neck = 1.375 + up + 0.25 * y - z
    front, slope = y < 0.0, 0.0
    if g['neck'] == 'scoop':
        neck = np.minimum(neck, np.where(front, np.hypot(X / 0.095, (z - 1.40) / 0.13) * 0.1 - 0.1, 9))
    shut = far
    if 'vee' in g:
        wide = np.interp(z, [g['vee'], g['vee'] + 0.05, 1.30, 1.40], [0, 0.014, 0.052, 0.072]) if not g.get('open') else g['open'] + np.interp(z, [g['vee'], 1.30, 1.4], [0, 0.03, 0.045])
        shut = np.where(front & ((z > g['vee']) | bool(g.get('open'))), X - wide, 9)
        if g.get('slit') and not g.get('open'):
            shut = np.where(front & (z < g['slit']), X - 0.004 - 0.05 * (g['slit'] - z), shut)
    cuff = np.where((X > 0.12) & ((arm > 0.3) | (z > 1.2)), (g['sleeve'] - al) * 0.49, 9)
    if g['sleeve'] < 0:
        cuff = np.where(z > 1.08, 0.146 + 0.02 * smooth(1.30, 1.2, z) - X, 9) - (arm > 0.6) * 18.0
    return np.stack([hem, neck, cuff, shut], 1)


def _covers(g, m, margin):
    """Where the garment hides what is under it."""
    f = _fields(g, m)
    if g.get('flare', 0) > 0.05:
        f[:, 0] -= margin * 1.2  # a skirt swings
    return f.min(1) > margin


def _hang(m, axis, amount, slope):
    """Cloth falls straight from the widest thing above it."""
    P = m['P']; d = P[:, :2] - axis(P[:, 2]); r = np.linalg.norm(d, axis=1); a = (np.arctan2(d[:, 1], d[:, 0]) / (2 * np.pi)) % 1
    z0, h, n = P[:, 2].min(), 0.02, 36; rows_ = int((P[:, 2].max() - z0) / h) + 2; R = np.zeros((rows_, n))
    np.maximum.at(R, (((P[:, 2] - z0) / h).astype(int), (a * n).astype(int) % n), r)
    for i in range(rows_ - 2, -1, -1):
        R[i] = np.maximum(R[i], R[i + 1] - slope * h)
    for _ in range(3):
        R = (np.roll(R, 1, 1) + 2 * R + np.roll(R, -1, 1)) / 4
    zi, ai = np.clip((P[:, 2] - z0) / h, 0, rows_ - 1.001), a * n - 0.5; i, j = zi.astype(int), np.floor(ai).astype(int)
    u, v = zi - i, ai - j
    want = (R[i, j % n] * (1 - v) + R[i, (j + 1) % n] * v) * (1 - u) + (R[i + 1, j % n] * (1 - v) + R[i + 1, (j + 1) % n] * v) * u
    P[:, :2] += unit(d) * (np.maximum(0, want - r) * amount)[:, None]


def _folds(b, g, m, seed):
    """Creases where cloth really gathers: elbows, cuffs, knees, ankles, waist, and long falls from the chest."""
    c, al, arm, k = m['c'], m['al'], m['arm'], b['who']['scale']; x, y, z = c.T
    n1, n2 = wobble(c * (1, 1, 0.55), 13, seed), wobble(c, 28, seed + 3)
    drag = (1 - np.abs(wobble(c * (1, 1, 0.8) + np.c_[z, z, x] * 0.5, 17, seed + 5))) ** 3 - 0.35
    if g['cut'] == 'legs':
        s = np.abs(x) - 0.11; t = np.arctan2(y, s)
        d = 0.0055 * smooth(0.34, 0.1, z) * np.sin(z / 0.052 * 6.283 + 2.4 * n1 + 1.3 * np.cos(t)) + 0.004 * bump(z, 0.47, 0.07) * np.sin(z / 0.05 * 6.283 + 2.2 * n1 + 1.4 * np.sin(t))
        d += 0.0035 * bump(z, 0.82, 0.06) * np.sin((z - 0.5 * np.abs(x)) / 0.045 * 6.283 + 2 * n1) * smooth(0.02, -0.03, y) + 0.005 * drag * smooth(1.0, 0.85, z)
    else:
        t = np.arctan2(y, x); ring = np.arctan2(c[:, 1], np.abs(x) - 0.24)
        d = arm * (0.005 * bump(al, 0.5, 0.15) + 0.0045 * smooth(0.72, 0.98, al)) * np.sin(al * 0.49 / 0.048 * 6.283 + 2.4 * n1 + 1.4 * np.cos(ring))
        # A jumper bunches softly above its hem; anything thinner falls in long folds from the chest
        low = smooth(1.22, 0.95, z) * (1 - arm); knit = g['kind'] == KNIT
        d += low * ((0.0022 if knit else 0.005) * np.sin(t * 7 + 3.2 * n1 + 1.5 * z / 0.2) + 0.0015 * n2)
        d += (1 - arm) * (0.0045 * bump(z, g['hem'] + 0.085, 0.04) * np.sin(z / 0.07 * 6.283 + 2.2 * np.sin(t * 1.5 + seed) + 2 * n1) if knit else 0.002 * bump(z, 1.0, 0.05) * np.sin(z / 0.055 * 6.283 + 3 * n1 + 2.2 * np.sin(t * 2)))
        d += (0.003 if knit else 0.0045) * drag * smooth(1.36, 1.28, z)
    if g.get('flare', 0) > 0.03 and g['hem'] < 0.7:  # below the hips a skirt has its pleats
        d *= smooth(HIPS - 0.09, HIPS + 0.02, z)
    m['P'] = m['P'] + m['N'] * (d * g['fold'] * k)[:, None]


def _tail(b, g, m, wrapped):
    """Hang the rest of a skirt, coat or long top from the ring at the hips."""
    who, skin, k = b['who'], b['skin'], b['who']['scale']; legs = skin['arm'] < 0.3
    B = skin['P'][legs & (skin['P'][:, 2] < 1.1 * k)]
    low = b['place']((0.1, 0, g['hem']))[0, 2] + who.get('hem_up', 0)
    loop = np.concatenate([l[np.abs(m['c'][l, 2] - HIPS) < 1e-4] if (np.abs(m['c'][l, 2] - HIPS) < 1e-4).sum() > 20 else l[:0] for l in chains(m)])
    P0 = m['P'][loop]; o = np.array((0, P0[:, 1].mean())); d = P0[:, :2] - o; a = np.arctan2(d[:, 1], d[:, 0])
    r = np.linalg.norm(d, axis=1)
    order = np.argsort((a + np.pi / 2) % (2 * np.pi)); loop, P0, a, r = loop[order], P0[order], a[order], r[order]  # starts at the front
    top = P0[:, 2]; drop = top.mean() - low; n = max(2, int(math.ceil(drop / 0.026))); u = np.c_[np.cos(a), np.sin(a)]
    rng = np.random.default_rng(int(g['hem'] * 1000)); pleat = g.get('pleat', 0); flare = g.get('flare', 0.04); ph = rng.random(3) * 6.283
    P, C = [P0], [m['c'][loop]]; close = not (g.get('open') or g.get('slit'))
    for i in range(1, n + 1):
        t = i / n; z = top + (low - top) * t
        near = B[np.abs(B[:, 2] - z.mean()) < 0.02 * k]
        hull = ((near[:, :2] - o) @ u.T).max(0) * 0.985 + g['ease'] if len(near) else r * 0
        r = np.maximum(r - (0 if flare > 0.03 else 0.06) * drop / n, hull) + flare * drop / n * (0.8 + 0.2 * np.cos(2 * a))
        q = r + smooth(0, 1, t) * 0.0
        if pleat:
            q = r + (0.004 + 0.016 * t) * min(1, drop / 0.3) * (np.sin(pleat * a + ph[0] + 0.9 * np.sin(2 * a + ph[1])) + 0.35 * np.sin(pleat * 1.9 * a + ph[2])) * smooth(0, 0.4, t)
        P.append(np.c_[o + u * q[:, None], z]); C.append(np.c_[m['c'][loop][:, :2], np.full(len(a), HIPS + (g['hem'] - HIPS) * t)])
    P = np.array(P)
    for _ in range(4):  # ease the join and the round
        P[1:-1] = (P[:-2] + 2 * P[1:-1] + P[2:]) / 4
        if close:
            P[1:] = (np.roll(P[1:], 1, 1) + 2 * P[1:] + np.roll(P[1:], -1, 1)) / 4
    t = grid(P, np.zeros(m['W'].shape[1]), wrap=close, flip=True); near = KDTree(int(legs.sum())); idx = np.where(legs)[0]
    for j, i in enumerate(idx):
        near.insert(skin['P'][i], j)
    near.balance()
    W = np.array([np.mean([skin['W'][idx[j]] for _, j, _ in near.find_n(q, 10)], 0) for q in t['P']]).reshape(*P.shape[:2], -1)
    W[0] = m['W'][loop]
    for _ in range(14):  # so a skirt spans the legs rather than wrapping each one
        W[1:-1] = (W[:-2] + 2 * W[1:-1] + W[2:]) / 4
        s = np.concatenate([W[:, -1:], W, W[:, :1]], 1) if close else np.concatenate([W[:, :1], W, W[:, -1:]], 1)
        W[1:] = ((s[:, :-2] + 2 * W + s[:, 2:]) / 4)[1:]
    t.update(W=W.reshape(-1, W.shape[2]), c=np.array(C).reshape(-1, 3), arm=np.zeros(len(t['P'])), al=np.zeros(len(t['P'])), N=np.zeros_like(t['P']), tail=1)
    a_ = len(m['P']); t['T'] = t['T'] + a_; same = np.arange(len(loop)); T = np.concatenate([m['T'], t['T']])
    fix = np.arange(a_ + len(t['P'])); fix[a_ + same] = loop
    out = {**m, **{q: np.concatenate([m[q], t[q]]) for q in rows(m) if q in t}, 'T': fix[T]}
    return pick(out, np.ones(len(out['T']), bool))


def _rim(m, thick, deep=0.008):
    """Turn every raw edge under, so cloth has a thickness."""
    m = {**m, 'P': m['P'].copy()}; out = [m]
    for l in chains(m):
        real = m['edge'][l] > 0.5 if 'edge' in m else np.ones(len(l), bool)  # not where it was cut away under a coat
        if real.sum() < 8:
            continue
        m['P'][l] = P = _even(m['P'][l], 5, True) if 'run' in m else m['P'][l]; N = unit(_even(m['N'][l], 8, True))
        e = _even(P, 6, True); d = unit(np.roll(e, -1, 0) - np.roll(e, 1, 0)); s = np.cross(N, d)
        under = max(thick * 1.2, 0.004)
        q = np.stack([P, P - N * under * 0.5 - s * thick * 0.35, P - N * under + s * deep * 0.3, P - N * under + s * deep])
        r = grid(q, m['W'][l][None].repeat(4, 0).reshape(-1, m['W'].shape[1]), wrap=True)
        r['T'] = r['T'][real[r['T'] % len(l)].all(1)]
        for k in ('c', 'arm', 'al', 'run', 'C'):
            if k in m:
                r[k] = np.concatenate([m[k][l]] * 4)
        r['N'] = np.concatenate([N, unit(-s), -N, -N])
        r['C'] = r['C'] * np.repeat([1, 0.95, 0.9, 0.85], len(l))[:, None]
        out.append(pick(r, np.ones(len(r['T']), bool)))
    return join(*out)


def _along(path, step_, wrap, **arrays):
    """Even steps along a line, carrying anything that goes with it."""
    p = np.concatenate([path, path[:1]]) if wrap else path; s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    n = max(6, int(s[-1] / step_)); t = np.linspace(0, s[-1], n, endpoint=not wrap)
    f = lambda v: np.stack([np.interp(t, s, q) for q in (np.concatenate([v, v[:1]]) if wrap else v).T], 1)
    return f(path), {k: f(v) for k, v in arrays.items()}


def _even(p, times, wrap):
    for _ in range(times):
        q = (np.roll(p, 1, 0) + 2 * p + np.roll(p, -1, 0)) / 4
        if not wrap:
            q[0], q[-1] = p[0], p[-1]
        p = q
    return p


def _band(m, line, wide, thick, color, kind, wrap=True, lift=0.0, ribbed=True, far=False, up=0.0):
    """A rolled band along a line on the cloth: ribbing, waistbands, belts, scarves of a hat."""
    P, more = _along(_even(m['P'][line], 6, wrap), 0.012 if far else 0.0055, wrap, N=_even(m['N'][line], 6, wrap), W=m['W'][line])
    N = unit(more['N'])
    d = unit(np.roll(P, -1, 0) - np.roll(P, 1, 0)) if wrap else unit(np.gradient(P, axis=0)); s = np.cross(N, d); n = 6 if far else 9
    a = np.arange(n) / n * 2 * np.pi; ca, sa = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** 0.7, np.sin(a)
    P = P + s * up
    q = P[None] + s[None] * (ca * wide)[:, None, None] + N[None] * (sa * thick + lift)[:, None, None]; q = q.transpose(1, 0, 2)
    r = grid(np.concatenate([q, q[:1]]) if wrap else q, np.zeros(1), wrap=True, cap=False)
    k = (len(q) + wrap); r['W'] = np.repeat(np.concatenate([more['W'], more['W'][:1]]) if wrap else more['W'], n, 0)
    C = np.tile(np.array(color, 'f8'), (k, 1))
    if ribbed:
        C *= np.where(np.arange(k) % 2, 0.72, 1.0)[:, None]
    r['C'] = np.repeat(C, n, 0); r['kind'] = kind; r['N'] = normals(r['P'], r['T'])
    if (r['N'] * np.repeat(np.concatenate([N, N[:1]]) if wrap else N, n, 0) * np.tile(np.maximum(sa, 0), k)[:, None]).sum() < 0:
        r['T'] = r['T'][:, ::-1]; r['N'] = -r['N']
    return r


def _tree(*pieces):
    m = join(*pieces); return BVHTree.FromPolygons(m['P'].tolist(), m['T'].tolist()), m


def _drop(tree, m, q, side=-1.0, lift=0.004):
    """Lay points onto the clothes from the front (or back): positions, normals and weights there."""
    P, N, W = [], [], []
    for x in q:
        hit = tree.ray_cast(Vector((x[0], side * 1.0, x[2])), Vector((0, -side, 0)), 2)
        if not hit[0]:
            at, nor, i, _ = tree.find_nearest(Vector(x))
        else:
            at, nor, i, _ = hit
        t = m['T'][i]; nor = np.array(nor); nor = -nor if nor[1] * side < 0 else nor
        P.append(np.array(at) + nor * lift); N.append(nor); W.append(m['W'][t].mean(0))
    return np.array(P), np.array(N), np.array(W)


def _patch(tree, m, X, Z, color, kind, lift=0.004, edge=0.006, side=-1.0, span=0):
    """A sheet of cloth lying on the front of someone: pockets, aprons, ties, scarf ends. X and Z are (rows, columns)."""
    sh = X.shape; q = np.c_[X.ravel(), np.zeros(X.size), Z.ravel()]; P, N, W = _drop(tree, m, q, side, lift)
    P = P.reshape(*sh, 3); W = W.reshape(*sh, -1)
    P[..., 0], P[..., 2] = X, Z
    for _ in range(span):  # stretch across hollows instead of sinking into them
        y = P[..., 1].copy(); s = np.pad(y, 1, 'edge')
        y2 = (s[1:-1, :-2] + s[1:-1, 2:] + s[:-2, 1:-1] + s[2:, 1:-1]) / 4
        P[..., 1] = np.minimum(y, y2) if side < 0 else np.maximum(y, y2)
        s = np.pad(W, ((1, 1), (1, 1), (0, 0)), 'edge'); W = (s[1:-1, :-2] + s[1:-1, 2:] + s[:-2, 1:-1] + s[2:, 1:-1] + 2 * W) / 6
    # The edge folds back towards the body, so it reads as cloth, not paper
    k = np.zeros(sh, bool); k[0] = k[-1] = True; k[:, 0] = k[:, -1] = True
    r = grid(P, W.reshape(-1, W.shape[-1]), flip=side < 0); N = normals(r['P'], r['T']); N = -N if (N[:, 1] * side).mean() < 0 else N
    if (normals(r['P'], r['T'])[:, 1] * side).mean() < 0:
        r['T'] = r['T'][:, ::-1]
    r['N'] = N; r['C'] = np.tile(np.array(color, 'f8'), (len(N), 1)); r['kind'] = kind
    base = dict(r); base['c'] = r['P'] * 0; base['arm'] = base['al'] = np.zeros(len(N)); r = _rim(base, edge * 0.5, edge)
    return {k_: v for k_, v in r.items() if k_ not in ('c', 'arm', 'al')}


def _button(tree, m, x, z, r, color, side=-1.0, kind=LEATHER):
    P, N, W = _drop(tree, m, np.array([(x, 0, z)]), side, 0.001); n = N[0]; u = unit(np.cross(n, (0, 0, 1.)))
    v = np.cross(u, n); a = np.arange(8) / 8 * 6.283
    ring = lambda q, h: P[0] + n * h + q * (np.cos(a)[:, None] * u + np.sin(a)[:, None] * v)
    g = grid(np.array([ring(r, 0), ring(r, 0.0022), ring(r * 0.7, 0.003), ring(r * 0.05, 0.0022)]), W[0], wrap=True, kind=kind)
    g['N'] = normals(g['P'], g['T'])
    if (g['N'] @ n).mean() < 0:
        g['T'] = g['T'][:, ::-1]; g['N'] = -g['N']
    g['C'] = np.tile(np.array(color, 'f8'), (len(g['P']), 1)); g['C'][16:] *= 0.6
    return g


def _pattern(g, m):
    """Colour for each point of a garment."""
    base = np.array(g['color'], 'f8'); c, arm, al = m['c'], m['arm'], m['al']; x, y, z = c.T; run = np.where(arm > 0.5, 1.31 - al * 0.49, z)
    col = base * np.exp(0.05 * wobble(c, 9, 11) + 0.05 * wobble(c, 70, 12))[:, None]; p = g.get('pattern')
    two = np.array(g.get('second', (0.7, 0.66, 0.58)), 'f8')
    if p in ('plaid', 'check'):
        w = g.get('every', 0.075); legs = g.get('cut') == 'legs' and not g.get('skirt')
        around = np.where(legs, np.arctan2(y, np.abs(x) - 0.11), np.arctan2(y + 0.02, x)) / 6.283
        t = np.where(arm > 0.5, np.arctan2(y, np.abs(x) - 0.2) / 6.283 * round(0.32 / w), around * round((0.5 if legs else 0.85) / w)) * w
        s = lambda v, a, q: smooth(a, a + 0.25, np.abs(((v / w) % 1) * 2 - 1)) * q
        k = np.clip(s(t, 0.55, 0.55) + s(run, 0.55, 0.55), 0, 1)[:, None]; col = col * (1 - k * 0.8) + two * k * 0.8
        if 'third' in g:
            k = (np.maximum(bump((t / w) % 1, 0.0, 0.07), bump((run / w) % 1, 0.0, 0.07)) * 0.7)[:, None]
            col = col * (1 - k) + np.array(g['third']) * k
    elif p in ('dots', 'floral'):
        k = smooth(0.22, 0.38, wobble(c * (1, 1, 1), g.get('every', 62), 21))[:, None]; col = col * (1 - k) + two * k
        if 'third' in g:
            k = smooth(0.3, 0.42, wobble(c, 55, 33))[:, None]; col = col * (1 - k) + np.array(g['third']) * k
    elif p == 'marl':
        col = col * np.exp(0.3 * wobble(c, 190, 14))[:, None]
    return {**m, 'C': col}


def _stripes(g, m, near):
    """Stripes, cut cleanly along every line when they will be seen close to."""
    if g.get('pattern') != 'stripes':
        return m
    every, k = g.get('every', 0.045), smooth(0.35, 0.65, m['arm']); run = m['P'][:, 2] * (1 - k) + m['run'] * k
    paint = np.array(g['second'], 'f8') / np.array(g['color'], 'f8')
    if near:  # one straight cut at a time: a wave cannot be cut between points as far apart as its crests
        half, out, rest = math.acos(g.get('gap', 0.25)) / 6.283, [], {**m, 'along': run / every - 0.25}
        for i in range(math.floor(rest['along'].min()), math.ceil(rest['along'].max()) + 1):
            for end, tone in ((i - half, 1.0), (i + half, paint)):
                if (rest['along'] < end).any():
                    a = clip(rest, end - rest['along']); a['C'] = a['C'] * tone; out.append(a)
                    if not (rest['along'] > end).any():
                        return join(*out)
                    rest = clip(rest, rest['along'] - end)
        return join(*out, rest)
    k = smooth(-0.3, 0.3, np.sin(run / every * 6.283) - g.get('gap', 0.25))[:, None]; m['C'] = m['C'] * (1 - k + paint * k); return m


def _garment(b, spec, under, near):
    """Cut, loosen, crease and finish one garment. under is everything already on."""
    g = {**KINDS[spec['is']], **spec}; k = b['who']['scale']; seed = len(under) + b['who'].get('seed', 1); far = not near
    long = g['cut'] == 'top' and g['hem'] < HIPS or g.get('skirt'); cut = {**g, 'hem': HIPS} if long else g
    m = {**b['skin']}; m.pop('C', None); f = _fields(cut, m); m = clip(m, f.min(1))
    bone = m['P'].copy(); ease = g['ease'] * k; n0 = m['N']
    # Pull the cloth taut over hollows, then keep it off the body
    for _ in range(26):
        m['P'] = relax(m, m['P'], 1, 0.55); gap = ((m['P'] - bone) * n0).sum(1); m['P'] += n0 * np.maximum(0, ease - gap)[:, None]
    m['P'] = relax(m, m['P'], 3, 0.4)
    if g['loose']:
        body = m['arm'] < 0.5
        if g['cut'] == 'legs' and not g.get('skirt'):
            h, kn, an = (b['move'](b['J'][q])[0] for q in ('hip', 'knee', 'ankle'))
            for s in (1, -1):

                on = (m['P'][:, 0] * s > 0) & (m['P'][:, 2] < h[2] - 0.08 * k); q = dict(P=m['P'][on].copy())
                _hang(q, lambda z: np.c_[np.interp(z, [an[2], kn[2], h[2]], [an[0], kn[0], h[0]]) * s, np.interp(z, [an[2], kn[2], h[2]], [an[1], kn[1], h[1]])], g['loose'], 0.05)
                w = smooth(h[2] - 0.08 * k, h[2] - 0.2 * k, q['P'][:, 2])[:, None]
                m['P'][on] = m['P'][on] * (1 - w) + q['P'] * w
        elif g['cut'] == 'top':
            on = body & (m['P'][:, 2] < b['place']((0, 0, 1.2))[0, 2]); q = dict(P=m['P'][on].copy())
            _hang(q, lambda z: np.tile((0, 0.0), (len(z), 1)), g['loose'], 0.12)
            w = smooth(1.2, 1.12, m['c'][on, 2])[:, None]; m['P'][on] = m['P'][on] * (1 - w) + q['P'] * w
            sag = (m['arm'] * smooth(0.12, 0.4, m['al']) * g['loose'] * 0.011 * k)
            down = np.maximum(0, -m['N'][:, 2] + 0.35 * m['N'][:, 1]); m['P'] += m['N'] * (sag * (0.35 + down))[:, None]
        m['P'] = relax(m, m['P'], 4, 0.5)
    if long:
        m = _tail(b, g, m, under)
    if near:
        m = refine(m, 0.0135 * k)
    m['N'] = normals(m['P'], m['T'])
    if g['fold']:
        _folds(b, g, m, seed); m['P'] = relax(m, m['P'], 1, 0.4); m['N'] = normals(m['P'], m['T'])
    # Never let what is underneath come through: push this out, then tuck that in
    if under:
        tree, _ = _tree(*under)
        for last in (0, 1):
            _press(m, tree, 0.008, 1, only=m['c'][:, 2] > HIPS - 0.03 if g.get('flare') else None)
            m['P'] = m['P'] if last else relax(m, m['P'], 1, 0.3)
        m['N'] = normals(m['P'], m['T']); tree, _ = _tree(m)
        for old in under:
            hem = _fields(g, old)[:, 0]; ease_ = bump(hem, -0.02, 0.05)[:, None]
            old['P'] = old['P'] + (relax(old, old['P'], 40, 0.6) - old['P']) * ease_ * (old['arm'] < 0.4)[:, None]  # no ledge of folds just below the hem on top
            _press(old, tree, -0.008, -1, 0.14, _covers(g, old, -0.02)); old['N'] = normals(old['P'], old['T'])
    m['edge'] = np.zeros(len(m['P'])); m['edge'][np.concatenate(chains(m))] = 1; m['kind'] = g['kind']
    J = [b['move'](b['J'][q], 1)[0] for q in ('shoulder', 'elbow', 'wrist')]
    q = np.c_[np.abs(m['P'][:, 0]), m['P'][:, 1:]]; along = lambda a, e: (q - a) @ unit(e - a)
    m['run'] = J[0][2] - np.where(along(J[1], J[2]) > 0, np.linalg.norm(J[1] - J[0]) + along(J[1], J[2]), along(J[0], J[1]))
    m = _pattern(g, m); m['C'] = m['C'] * (1 - 0.22 * np.clip(_cavity(m), 0, 1))[:, None]
    return g, m


def _press(m, tree, gap, way, reach=0.05, only=None):
    """Move points to at least this far outside (way 1) or inside (way -1) a surface close by."""
    for i in range(len(m['P'])) if only is None else np.where(only)[0]:
        p = m['P'][i]; at, nor, _, _ = tree.find_nearest(p, reach)
        if at is not None:
            nor = np.array(nor); off = (p - at) @ nor
            if (off - gap) * way < 0 and np.linalg.norm(p - at) < abs(off) + 0.012:
                m['P'][i] = p + nor * (gap - off)


def _lines(m):
    """The rims of a finished garment by name: neck, hem and cuffs, each starting at the front."""
    out = dict(neck=[], hem=[], cuff=[])
    for l in chains(m):
        c = m['c'][l]; kind = 'cuff' if m['arm'][l].mean() > 0.4 and c[:, 2].mean() < 1.29 else 'neck' if c[:, 2].max() > 1.33 else 'hem'
        start = np.argmin(c[:, 2] + 5 * (c[:, 1] > 0) + 0.2 * np.abs(c[:, 0])) if kind == 'neck' else np.argmin(np.abs(c[:, 0]) + 5 * (c[:, 1] > 0))
        out[kind].append(np.roll(l, -start))
    return out


def _facing(m, tree, solid, line, width, color, kind, lift, lapel=False, rows_=5):
    """Collar and lapels: a strip turned back from the neckline onto the chest. width(z, u) in metres."""
    P, more = _along(_even(m['P'][line], 5, True), 0.012, True, N=m['N'][line], W=m['W'][line], c=m['c'][line])
    N = unit(_even(more['N'], 8, True)); d = unit(np.roll(P, -1, 0) - np.roll(P, 1, 0)); s = np.cross(N, d)
    s = _even(s, 3, True); s = unit(s); w = width(more['c'])[:, None]; out, nor = [], []
    for j in range(rows_):
        t = j / (rows_ - 1); q = P - s * 0.003 + s * w * t
        on = [tree.find_nearest(Vector(x)) for x in q]; at = np.array([np.array(o[0]) for o in on])
        n = np.array([np.array(o[1]) for o in on]); n = unit(n * 0.5 + N * 0.5)
        out.append(at * smooth(0, 0.3, t) + q * (1 - smooth(0, 0.3, t)) + n * lift * (0.6 + 0.8 * math.sin(math.pi * min(1, t * 1.15))))
        nor.append(n)
    out.append(out[-1] - nor[-1] * lift * 0.9 - s * 0.002); q = np.array(out)
    r = grid(q, np.zeros(1), wrap=True); r['W'] = np.tile(more['W'], (len(q), 1)); r['N'] = normals(r['P'], r['T'])
    if (r['N'][:len(P) * rows_] * np.concatenate(nor)).sum() < 0:
        r['T'] = r['T'][:, ::-1]; r['N'] = -r['N']
    r['C'] = np.tile(np.array(color, 'f8'), (len(r['P']), 1)); r['C'][-len(P):] *= 0.5; r['kind'] = kind
    return r


def _collar(b, m, line, high, color, kind):
    """A shirt collar: up the neck, over, and down to two points."""
    k = b['who']['scale']; P, more = _along(_even(m['P'][line], 6, True), 0.009, True, N=m['N'][line], W=m['W'][line])
    n = len(P); N = unit(_even(more['N'], 10, True)); d = unit(np.roll(P, -1, 0) - np.roll(P, 1, 0))
    up = -np.cross(N, d)
    out_ = unit((P - P.mean(0)) * (1, 1, 0)); up = unit(up + np.array((0, 0, 1.2))); u = np.arange(n) / n
    tip = np.maximum(smooth(0.13, 0.03, u), smooth(0.87, 0.97, u))[:, None]; h = high * k
    prof = [(-0.1, 0), (0.5, -.04), (0.78, -.02), (0.86, .06), (0.6, .15), (0.12, .23), (-0.26, .27)]
    q = np.array([P + up * h * a * (1 + (0.55 * tip if a < 0 else 0)) + out_ * h * o * (1 + 0.5 * tip) + np.where(a < 0, 1, 0) * (1 if a < -0.2 else 0) * tip * np.c_[np.sign(P[:, 0]) * 0.007, 0 * u, 0 * u] - (0, 0, 0.0) for a, o in prof])
    q[:, :, 2] -= 0.006 * k * tip[:, 0]
    q = np.concatenate([q[:, 1:], q[:, :1] * np.nan], 1)[:, :-1]  # open at the throat
    r = grid(q, np.zeros(1)); r['W'] = np.tile(more['W'][1:], (len(prof), 1)); r['N'] = normals(r['P'], r['T'])
    if (r['N'][-2 * (n - 1):] * np.tile(out_[1:], (2, 1))).sum() < 0:
        r['T'] = r['T'][:, ::-1]; r['N'] = -r['N']
    r['C'] = np.tile(np.array(color, 'f8'), (len(r['P']), 1)) * np.repeat([.55, .6, .8, 1, 1.05, 1.05, .95], n - 1)[:, None]
    r['kind'] = kind
    return r


def _waistline(m, z):
    """The line a belt would lie on."""
    q = clip(m, np.where(m['arm'] > 0.4, -1, m['P'][:, 2] - z)); l = max((l[np.abs(q['P'][l, 2] - z) < 1e-5] for l in chains(q)), key=len)
    a = np.arctan2(q['P'][l, 1], q['P'][l, 0]); return q, l[np.argsort((a + np.pi / 2) % (2 * np.pi))]


def _trim(b, g, m, near):
    """Everything sewn on afterwards."""
    k, out = b['who']['scale'], []; col = np.array(g['color'], 'f8'); trim = np.array(g.get('trim', col * 0.88), 'f8')
    L = _lines(m); far = not near
    tree, solid = _tree(m); zc = lambda z, x=0.0: b['place']((x, 0, z))[0, 2]
    if g.get('rib'):
        r = g['rib'] * k
        for l in L['neck']:
            out.append(_band(m, l, r * (0.62 if not g.get('high') else 1.5), 0.0062 * k, trim, g['kind'], far=far, up=0.004 * k if not g.get('high') else -0.022 * k, lift=0.002))
        for l in L['cuff']:
            out.append(_band(m, l, r, 0.006 * k, trim, g['kind'], far=far, up=r * 0.4, lift=0.001))
        for l in L['hem']:
            out.append(_band(m, l, r * 1.15, 0.0065 * k, trim, g['kind'], far=far, up=r * 0.5, lift=0.001))
    if g.get('cuff'):
        for l in L['cuff']:
            out.append(_band(m, l, 0.024 * k, 0.0035 * k, trim, g['kind'], ribbed=False, far=far, up=0.017 * k, lift=0.001))
    for l in L['neck'][:1]:
        if g.get('collar'):
            out.append(_collar(b, m, l, g['collar'], g.get('trim', col * 1.03), g['kind']))
        if g.get('facing'):
            w, v = g['facing'] * k, g['vee']
            if g.get('lapel'):
                width = lambda c: w * np.where(c[:, 1] > 0.01, 0.72, np.interp(c[:, 2], [v, v + 0.015, 1.275, 1.283, 1.30, 1.34], [0.12, 0.35, 1.12, 0.62, 0.95, 0.8]))
            else:
                width = lambda c: w * np.interp(c[:, 2], [v, v + 0.03, 1.3], [0.35, 0.8, 1])
            out.append(_facing(m, tree, solid, l, width, trim, g['kind'], 0.0055 * k))
    y0, y1 = zc(g['hem']) + 0.01, zc(1.368 if g.get('collar') and 'vee' not in g else min(1.33, g.get('vee', 1.345)))
    if g.get('placket') or g.get('wrap'):
        a, b_ = (-0.014, 0.014) if g.get('placket') else (-0.05, 0.045); n = 3 if g.get('placket') else 4
        X, Z = np.meshgrid(np.linspace(a, b_, n) * k, np.linspace(y1, y0, 8 if far else 40))
        out.append(_patch(tree, solid, X, Z, col * 1.02, g['kind'], 0.0025 * k, 0.004))
    if g.get('buttons') or g.get('placket'):
        n = g.get('buttons') or 7; low = y0 + 0.03 if g['hem'] > 0.7 else zc(0.78)
        t2, s2 = _tree(m, {**out[-1], 'c': out[-1]['P'] * 0, 'arm': out[-1]['P'][:, 0] * 0, 'al': out[-1]['P'][:, 0] * 0})
        for z in np.linspace(y1 - 0.018, low, n):
            out.append(_button(t2, s2, 0.0 if g.get('placket') else 0.022 * k, z, (0.0052 if n > 5 else 0.0105) * k, g.get('button', col * 0.35)))
    if g.get('pockets') and near:
        for s in (1, -1):
            x0, z0 = 0.105 * s * k, zc(0.86)
            X, Z = np.meshgrid((np.linspace(-0.055, 0.055, 9) * k + x0) * 1.0, z0 + np.linspace(0.0, -0.022 if g.get('lapel') else -0.13, 4 if g.get('lapel') else 10) * k)
            out.append(_patch(tree, solid, X, Z, col * 1.03, g['kind'], 0.004 * k, 0.006))
    if g.get('belt'):
        q, l = _waistline(m, zc(1.02)); belt = np.array(g.get('belt_color', trim), 'f8')
        kind = g['kind'] if g['belt'] is True else LEATHER
        out.append(_band(q, l, 0.017 * k, 0.005 * k, belt, kind, ribbed=False, far=far, lift=0.004 * k))
        if g['belt'] is True:  # tied at the front with the ends hanging
            t2, s2 = _tree(*[{q_: p[q_] for q_ in ('P', 'T', 'W')} for p in (m, out[-1])]); z = zc(1.02)
            for s in (1, -1):
                Z = np.linspace(z + 0.01, z - (0.23 + 0.03 * s) * k, 14)
                X = 0.02 * s * k + s * 0.018 * k * np.linspace(0, 1, 14) ** 0.7; w = np.linspace(-0.012, 0.012, 3) * k
                out.append(_patch(t2, s2, X[:, None] + w, np.repeat(Z[:, None], 3, 1), belt, kind, 0.005 * k, 0.005))
            out.append(tube([(-0.024 * k, 0, 0), (0, -0.007, 0), (0.024 * k, 0, 0)] + _drop(t2, s2, np.array([(0, 0, z)]), lift=0.012 * k)[0], np.array((0.011, 0.017, 0.011)) * k, _drop(t2, s2, np.array([(0, 0, z)]))[2][0], 8, kind=kind))
            out[-1]['C'] = np.tile(belt * 0.9, (len(out[-1]['P']), 1))
        else:
            z = zc(1.02); t2, s2 = _tree(*[{q_: p[q_] for q_ in ('P', 'T', 'W')} for p in (m, out[-1])])
            X, Z = np.meshgrid(np.linspace(-0.018, 0.018, 3) * k, z + np.linspace(0.014, -0.014, 3) * k)
            out.append(_patch(t2, s2, X, Z, (0.5, 0.36, 0.14), LEATHER, 0.002, 0.004))
    return out


# --- feet ------------------------------------------------------------------------
def _shoes(b, spec, near):
    """Shoes built on a last: sections from heel to toe, a sole under them, and a shaft for boots."""
    out, P0, c = [], b['skin']['P'], b['skin']['c']; style = spec['is']
    col, sole = np.array(spec['color'], 'f8'), np.array(spec.get('sole', (0.02, 0.016, 0.013)), 'f8')
    names = [n for n, *_ in b['bones']]; at = {n: h for n, _, h, _ in b['bones']}
    kind = spec.get('kind', {'socks': 5, 'slippers': CLOTH}.get(style, LEATHER))
    t = np.array([0, .04, .12, .24, .36, .48, .6, .72, .84, .93, .98, 1.0])
    wide = np.array([.35, .62, .72, .70, .68, .74, .92, 1.0, .97, .82, .60, .30]) * spec.get('wide', 1.0)
    tall = {'shoes': [.62, .74, .80, .84, .82, .70, .55, .45, .38, .31, .24, .16], 'boots': [.7, .85, .98, 1.05, 1.0, .82, .62, .5, .42, .35, .27, .17], 'slippers': [.18, .22, .24, .3, .5, .62, .58, .52, .45, .37, .28, .17], 'socks': [.66, .8, .86, .9, .86, .68, .5, .41, .35, .3, .24, .15], 'heels': [.55, .62, .60, .42, .2, .17, .2, .28, .3, .25, .2, .13]}[style]
    tall = np.array(tall) * 0.093 * b['who']['scale']
    fine = np.linspace(0, 1, 22 if near else 9); wide, tall, t = np.interp(fine, t, wide), np.interp(fine, t, tall), fine
    for s, n in ((1, 'L'), (-1, 'R')):
        on = (P0[:, 0] * s > 0) & (c[:, 2] < 0.06) & (b['skin']['arm'] < 0.3); q = P0[on]
        d = unit((at['foot.' + n] - (0, 0, 0)) * 0 + (q[q[:, 1].argmin()] - q[q[:, 1].argmax()]) * (1, 1, 0))
        side = np.cross(d, (0, 0, 1.)); mid = q.mean(0) * (1, 1, 0)
        along, across = (q - mid) @ d, (q - mid) @ side; a0, a1 = along.min() - 0.006, along.max() + 0.012
        half = (across.max() - across.min()) / 2 + 0.004; mid = mid + side * (across.max() + across.min()) / 2
        W = np.zeros(len(names)); W[names.index('foot.' + n)] = 1; k = 14 if near else 8; a = np.linspace(0, np.pi, k)
        lift = {'slippers': 0.008, 'socks': 0.0}.get(style, 0.014)
        t = np.r_[t[0], t, t[-1]] if len(t) == len(fine) else t
        wide, tall = (np.r_[0.02, v, 0.02] if len(v) == len(fine) else v for v in (wide, tall))
        ring = lambda i, grow, z0, z1: mid + d * (a0 + (a1 - a0) * t[i]) + side[None] * (np.sign(np.cos(a)) * np.abs(np.cos(a)) ** 0.72 * half * (wide[i] + grow))[:, None] + np.array((0, 0, 1.))[None] * (z0 + (z1 - z0) * np.sin(a) ** 0.8)[:, None]
        up = grid(np.array([ring(i, 0, lift, max(lift + 0.008, tall[i])) for i in range(len(t))]), W, kind=kind)
        up['N'] = normals(up['P'], up['T'])
        if up['N'][:, 2].mean() < 0:
            up['T'] = up['T'][:, ::-1]; up['N'] = -up['N']
        up['C'] = np.tile(col, (len(up['P']), 1)); r = np.repeat(t, k)
        up['C'] *= (1 - 0.35 * bump(r, 0.76, 0.03) * (style not in ('slippers', 'socks')))[:, None]
        out.append(up)
        # Sole: a flat slab a little wider than the shoe
        if style != 'socks':
            edge = np.concatenate([[mid + d * (a0 + (a1 - a0) * x) + side * half * (w + 0.09) for x, w in zip(t, wide)], [mid + d * (a0 + (a1 - a0) * x) - side * half * (w + 0.09) for x, w in zip(t[::-1], wide[::-1])]])
            q = np.stack([edge + (0, 0, 0.0005), edge + (0, 0, lift * 1.1), mid + (edge - mid) * 0.8 + (0, 0, lift * 1.1)])
            so = grid(q, W, wrap=True, kind=CLOTH)
            so['N'] = np.concatenate([unit((edge - mid) * (1, 1, 0))] * 2 + [np.tile((0, 0, 1.), (len(edge), 1))])
            so['C'] = np.tile(sole, (len(so['P']), 1)); out.append(so)
        if style in ('boots', 'socks'):
            an, kn = at['foot.' + n], at['shin.' + n]; high = spec.get('high', 0.5); rows_ = []
            r0 = (0.043 if style == 'boots' else 0.036) * b['who']['scale']; W2 = []
            legs = P0[(P0[:, 0] * s > 0) & (b['skin']['arm'] < 0.3)]; m_ = 20 if near else 9; a2 = np.arange(m_) / m_ * 6.283
            for u in np.linspace(-0.08, high, 9 if near else 4):
                o = an + (kn - an) * u; near_ = legs[np.abs(legs[:, 2] - o[2]) < 0.012]; e = np.c_[np.cos(a2), np.sin(a2)]
                r = np.maximum(((near_[:, :2] - o[:2]) @ e.T).max(0) + (0.008 if style == 'boots' else 0.004), r0) if u > 0.12 else np.full(m_, r0 + 0.004)
                rows_.append(np.c_[o[:2] + e * r[:, None], np.full(m_, o[2])]); w = np.zeros(len(names))
                f = smooth(-0.05, 0.12, u); w[names.index('shin.' + n)] = f; w[names.index('foot.' + n)] = 1 - f
                W2 += [w] * m_
            q = np.array(rows_)
            q = np.concatenate([q, [q[-1] * 1.0 - (q[-1] - q[-1].mean(0)) * 0.12, q[-3] - (q[-3] - q[-3].mean(0)) * 0.12]])
            W2 += W2[-m_:] + W2[-3 * m_:-2 * m_]
            sh = grid(q, np.zeros(1), wrap=True, kind=kind); sh['W'] = np.array(W2); sh['N'] = normals(sh['P'], sh['T'])
            sh['C'] = np.tile(col, (len(sh['P']), 1)); sh['C'][-2 * m_:] *= 0.4
            if (sh['N'][:m_] * (q[0] - q[0].mean(0))).sum() < 0:
                sh['T'] = sh['T'][:, ::-1]; sh['N'] = -sh['N']
            out.append(sh)
        if style == 'slippers' and spec.get('fluff'):
            i = int(len(t) * 0.36); e = ring(i, 0.02, lift, tall[i] + 0.004); tu = tube(e, 0.009, W, 6, kind=KNIT)
            tu['C'] = np.tile(np.array(spec['fluff']), (len(tu['P']), 1)); out.append(tu)
    return out


# --- everything else people wear ---------------------------------------------------
def _painted_tube(b, path, r, color, kind=LEATHER, sides=6, bone='head'):
    m = tube(path, r, np.eye(len(b['bones']))[[n for n, *_ in b['bones']].index(bone)], sides, kind=kind)
    m['C'] = np.tile(np.array(color, 'f8'), (len(m['P']), 1)); return m


def _glasses(b, g, near):
    hs, out = b['hs'], []; col = g.get('color', (0.02, 0.015, 0.012)); r = g.get('size', 0.0215) * hs
    thick = g.get('thick', 0.0013) * hs * (1 if near else 1.6); n = 24 if near else 10; a = np.arange(n + 1) / n * 6.283
    q = g.get('square', 0.0)
    C = b['skull']; ear = C + np.array((0.079, 0.052, 0.0)) * hs; mids = []
    for (e, _), s in zip(b['eyes'], (1, -1)):
        o = e + (0.0015 * s, -0.0235 * hs, -0.004 * hs); mids.append(o)
        f = (np.abs(np.cos(a)) ** 4 + np.abs(np.sin(a)) ** 4) ** (-0.25 * q)
        out.append(_painted_tube(b, np.c_[o[0] + np.cos(a) * r * 1.08 * f, o[1] + np.abs(np.cos(a)) * 0 + (np.cos(a) * s > 0) * np.cos(a) * s * 0.004, o[2] + np.sin(a) * r * 0.9 * f], thick, col, 1 if g.get('metal') else LEATHER, 5))
        h = o + np.array((s * r * 1.1, 0.004, r * 0.45)); en = np.array((ear[0] * s, ear[1], ear[2]))
        out.append(_painted_tube(b, np.array([h, h + (0.004 * s, 0.006, 0), en + (0.003 * s, -0.02, 0.012 * hs), en]), thick, col, 1 if g.get('metal') else LEATHER, 5))
    l, r_ = mids
    out.append(_painted_tube(b, np.array([l - (r * 1.02, 0, -0.004), (0, l[1] - 0.003, l[2] + 0.007), r_ + (r * 1.02, 0, 0.004)]), thick, col, 1 if g.get('metal') else LEATHER, 5))
    return out


def _scarf(b, g, clothes, near):
    """A length of cloth wound loosely round the neck, with two ends down the front if it has them."""
    k = b['who']['scale']; col, two = np.array(g['color'], 'f8'), g.get('second'); m = b['skin']
    tree, solid = _tree(m, *clothes); neck = b['place']((0, 0.0, 1.385))[0]; names = [n for n, *_ in b['bones']]
    out = []; big = g.get('wide', 1)
    n, v = (72, 26) if near else (16, 8); a = np.arange(n) / n * 6.283; t = np.linspace(0, 1, v)
    ring = m['P'][(np.abs(m['P'][:, 2] - neck[2]) < 0.012 * k) & (m['arm'] < 0.1) & (np.hypot(m['P'][:, 0], m['P'][:, 1] - neck[1]) < 0.12 * k)]
    o = np.r_[0, ring[:, 1].mean(), neck[2]]; e = np.c_[np.sin(a), -np.cos(a)]
    base = ((ring[:, :2] - o[:2]) @ e.T).max(0)
    # From inside the top edge, over it, round the outside and back under at the bottom
    s = [0, .1, .2, .35, .55, .75, .9, 1]
    out_ = np.interp(t, s, [.003, .006, .016, .030, .040, .043, .034, .018]) * k * big
    up = np.interp(t, s, [.005, .034, .038, .024, -.004, -.034, -.054, -.05]) * k * big
    front = np.maximum(0, np.cos(a)); rows_ = []
    for i in range(v):
        wind = np.sin(t[i] * 19 + 1.6 * np.sin(a + 0.6) + 0.9 * np.sin(2 * a + 1)) * np.sin(np.pi * min(1, t[i] * 1.1)) * 0.0065 * k
        rows_.append(np.c_[o[:2] + e * (base + out_[i] + wind + 0.016 * k * big * front * t[i])[:, None], o[2] + up[i] + 0.004 * k * np.sin(2 * a + 5 * t[i]) - 0.040 * k * big * front ** 1.5 * t[i]])
    r = grid(np.array(rows_), np.zeros(1), wrap=True, kind=g.get('kind', KNIT)); W = np.zeros((v, len(names)))
    low = smooth(0.2, 0.9, t); W[:, names.index('chest')] = 0.35 + 0.6 * low
    W[:, names.index('neck')] = 0.65 - 0.6 * low; r['W'] = np.repeat(W, n, 0)
    r['N'] = normals(r['P'], r['T'])
    if (r['N'][n * (v // 2):n * (v // 2 + 1), :2] * e).sum() < 0:
        r['T'] = r['T'][:, ::-1]; r['N'] = -r['N']
    r['C'] = np.tile(col, (len(r['P']), 1)) * (1 - 0.3 * np.clip(_cavity(r), 0, 1))[:, None]
    if g.get('ends', True):
        for s_, long in ((1, 0.36), (-1, 0.29)):
            Z = o[2] - 0.045 * k - np.linspace(0, long, 26 if near else 7) * k
            X = (0.042 * s_ + 0.018 * s_ * np.linspace(0, 1, len(Z))) * k
            w = np.linspace(-0.036, 0.036, 9 if near else 4) * k
            q = _patch(tree, solid, X[:, None] + w * (1 + 0.15 * np.linspace(0, 1, len(Z))[:, None]), np.repeat(Z[:, None], len(w), 1), col, g.get('kind', KNIT), 0.012 * k, 0.012, span=4)
            q['P'][:, 1] -= 0.004 * k * np.sin(q['P'][:, 0] / (0.03 * k) * 6.283)
            if two:
                f = np.abs(((Z[0] - q['P'][:, 2]) / (0.075 * k)) % 1 - 0.5) < 0.2; q['C'][f] = two
            out.append(q)
    return [r, *out]


def _head_ring(b, z, n, pad):
    """The outline of the skull at a height above the eyes, ears left out."""
    c = b['skin']['c']; h = b['skin']['P'][(np.abs(c[:, 2] - EYE[0][2] - z) < 0.006) & (np.abs(c[:, 0]) < 0.0775)]
    a = np.arange(n) / n * 6.283; e = np.c_[np.sin(a), -np.cos(a)]
    o = np.r_[0, (h[:, 1].min() + h[:, 1].max()) / 2, h[:, 2].mean()]
    return o, e, ((h[:, :2] - o[:2]) @ e.T).max(0) + pad


def _hat(b, g, near):
    hs, kind = b['hs'], g.get('kind', CLOTH); col = np.array(g['color'], 'f8'); n = 40 if near else 16
    head = np.eye(len(b['bones']))[4]; band = np.array(g.get('band', col * 0.4), 'f8'); a = np.arange(n) / n * 6.283
    fwd = np.cos(a)
    o, e, r = _head_ring(b, 0.058, n, 0.007 * hs + b['who']['hair'].get('volume', 0.006) * hs * 0.5)
    at = lambda f, z, y=0.0: np.c_[o[:2] + e * (r * f)[:, None] + (0, y * hs), np.broadcast_to(o[2] + np.asarray(z) * hs, n)]
    ones = np.ones(n); tilt = 0.012 * -fwd  # lower at the back
    if g['is'] == 'beanie':
        rows_ = [at(ones * 0.99, -0.028 + 0.0 * a - 0.014 * (1 - fwd) / 2), at(ones * 1.07, -0.03 - 0.014 * (1 - fwd) / 2), at(ones * 1.09, 0.0 - 0.01 * (1 - fwd) / 2), at(ones * 1.06, 0.012 - 0.01 * (1 - fwd) / 2), at(ones * 1.01, 0.013 - 0.008 * (1 - fwd) / 2)] + [at(ones * f, z, y) for f, z, y in ((1.05, .03, .004), (1.0, .055, .008), (.82, .078, .012), (.52, .093, .016), (.2, .099, .02), (.02, .1, .02))]
        tone = [.5, .85, .9, .85, .6, 1, 1, 1, 1, 1, 1]
        kind = g.get('kind', KNIT)
    elif g['is'] == 'cap':  # flat cap
        rows_ = [at(ones * 1.0, -0.012 + tilt), at(ones * 1.05, 0.0 + tilt)] + [at(ones * f + 0.10 * np.maximum(fwd, 0) * q, z + 0.014 * fwd * -q + tilt, y) for f, z, y, q in ((1.12, .022, -.004, 1), (1.08, .044, -.006, .9), (.88, .062, -.006, .6), (.5, .073, -.004, .3), (.01, .076, -.002, 0))]
        tone = [.5, .8, 1, 1, 1, 1, 1]
    elif g['is'] == 'peaked':  # a uniform cap
        rows_ = [at(ones * 1.0, -0.014 + tilt), at(ones * 1.03, -0.012 + tilt), at(ones * 1.035, 0.022 + tilt), at(ones * 1.05, 0.024 + tilt)] + [at(ones * f, z + 0.016 * fwd * q + tilt * (1 - q), y) for f, z, y, q in ((1.24, .050, -.002, .8), (1.26, .057, -.002, .9), (1.2, .064, -.002, 1), (.6, .074, 0, 1), (.01, .075, 0, 1))]
        tone = [.4, None, None, 1, 1, .7, 1, 1, 1]
    else:  # a brimmed felt hat
        brim = 0.42 + 0.10 * np.abs(fwd); dip = -0.008 * fwd - 0.006 * np.abs(np.sin(a)) * -1
        pinch = 1 - 0.22 * np.abs(np.sin(a)) * np.maximum(fwd, 0)
        rows_ = [at(ones * 0.99, tilt - 0.006), at(1 + brim, dip + tilt - 0.008), at(1 + brim, dip + tilt - 0.004), at(ones * 1.045, tilt + 0.0), at(ones * 1.03, tilt + 0.004), at(ones * 1.025, tilt + 0.03), at(ones * 1.02, tilt + 0.031), at(0.98 * pinch, 0.07 + tilt), at(0.90 * pinch, 0.098 - 0.008 * np.abs(np.sin(a))), at(0.6 * pinch, 0.092 - 0.0 * a), at(ones * 0.05, 0.084)]
        tone = [.4, .55, 1, 1, None, None, 1, 1, 1, .9, .8]
    q = np.array(rows_); m = grid(q, head, wrap=True, kind=kind); m['N'] = normals(m['P'], m['T'])
    m['C'] = np.concatenate([np.tile(band if t is None else col * t, (n, 1)) for t in tone])
    if (m['N'][n * 3:n * 5] * np.tile(np.c_[e, np.zeros(n)], (2, 1))).sum() < 0:
        m['T'] = m['T'][:, ::-1]; m['N'] = -m['N']
    if g['is'] == 'beanie' and near:
        m['C'][n:4 * n] *= np.tile(np.where(np.arange(n) % 2, 0.8, 1.05), 3)[:, None]
    out = [m]
    if g['is'] == 'beanie' and g.get('bobble'):
        o2 = m['P'][-n:].mean(0) + (0, 0, 0.016 * hs); N = unit(b['rng'].normal(size=(60 if not near else 260, 3)))
        p = o2 + N * 0.006 * hs; path = p[:, None] + N[:, None] * (np.linspace(0, 1, 3) * 0.022 * hs)[None, :, None]
        r_ = _ribbons(b, path, np.repeat(unit(np.cross(N, (0.3, 0.5, 0.8)))[:, None], 3, 1), 0.006 * hs * (1 if near else 2), g['bobble'], 0.6, 0.7)
        r_['kind'] = 2; out.append(r_)
    if g['is'] in ('cap', 'peaked'):  # its peak
        f = np.linspace(-1.0, 1.0, 15 if near else 7); i = (np.round(f / 6.283 * n).astype(int)) % n
        inner = at(ones * 1.03, tilt)[i]
        out_ = inner + np.c_[np.sin(f) * 0.012, -np.cos(f) * 0.044 * np.cos(f * 1.2) ** 0.5, -0.013 * np.cos(f * 1.3)] * hs
        q = np.array([inner, (inner + out_) / 2 + (0, 0, 0.004 * hs), out_, out_ - (0, 0, 0.004 * hs), inner - (0, 0, 0.004 * hs)])
        p = grid(q, head, kind=kind); p['N'] = normals(p['P'], p['T'])
        p['C'] = np.tile(np.array(g.get('peak', col * 0.8), 'f8'), (len(p['P']), 1))
        if p['N'][:len(f), 2].mean() < 0:
            p['T'] = p['T'][:, ::-1]; p['N'] = -p['N']
        out.append(p)
    return out


def _headscarf(b, g, near):
    """Cloth wrapped close round the head, from the oval of the face to the nape, as one smooth sheet."""
    hs, m, O = b['hs'], b['skin'], b['skull'] - np.array((0, 0, 0.02)) * b['hs']; tree, _ = _tree(m); n, v = (120, 40) if near else (22, 9)
    a = np.arange(n) / n * 6.283; x, z = np.sin(a) * 0.0605, np.cos(a)
    E = b['mid'] + np.c_[x, 0 * x, -0.028 + z * np.where(z > 0, 0.080, 0.096)] * hs
    for i in range(n):
        hit = tree.ray_cast(Vector((E[i, 0], -1, E[i, 2])), Vector((0, 1, 0)), 2)[0]; E[i, 1] = hit[1] if hit else 0
    E[:, 1] = _even(np.minimum(E[:, 1], b['mid'][1] + 0.055 * hs)[:, None], 6, True)[:, 0]
    d0 = E - O; r0 = np.linalg.norm(d0, axis=1); front = np.array((0, -1.0, 0)); out = unit(d0 * (1, 0, 1))
    start = np.arccos(np.clip(d0[:, 1] / -r0, -1, 1))
    th = start + (3.1 - start) * np.linspace(0, 1, v)[:, None]
    D = np.cos(th)[..., None] * front + np.sin(th)[..., None] * out; R = np.zeros((v, n))
    for i in range(v):
        for j in range(n):
            p, r = O, 0.0
            while p is not None and r < 0.14 * hs:  # the last way out, not the inside of an ear
                p = tree.ray_cast(Vector(O + D[i, j] * (r + 1e-4)), Vector(D[i, j]), 0.3)[0]
                r = np.linalg.norm(np.array(p) - O) if p is not None else r
            R[i, j] = min(max(r, 0.07 * hs), 0.135 * hs)
    R[0] = r0
    for _ in range(4 if not near else 24):
        q = (np.roll(R, 1, 1) + 2 * R + np.roll(R, -1, 1)) / 4; q[1:-1] = (q[:-2] + 2 * q[1:-1] + q[2:]) / 4
        q[-1] = q[-2].mean(); q[0] = r0; R = q
    t = np.linspace(0, 1, v)[:, None]; lift = 0.004 + 0.012 * smooth(0, 0.15, t)
    wrap = np.sin(t * 34 + 2.2 * np.cos(a) + 1.3 * np.sin(2 * a)) * 0.0022 * smooth(0.02, 0.2, t) * smooth(1.0, 0.6, t)
    P = O + D * (R + (lift + wrap) * hs)[..., None]; r = grid(P, np.zeros(1), wrap=True, kind=CLOTH); near_ = KDTree(len(m['P']))
    for i, p in enumerate(m['P']):
        near_.insert(p, i)
    near_.balance(); r['W'] = np.array([np.mean([m['W'][i] for _, i, _ in near_.find_n(p, 12)], 0) for p in r['P']])
    r['N'] = normals(r['P'], r['T'])
    if ((r['P'] - O) * r['N']).sum() < 0:
        r['T'] = r['T'][:, ::-1]; r['N'] = -r['N']
    r['C'] = np.tile(np.array(g['color'], 'f8'), (len(r['P']), 1)) * (1 - 0.3 * np.clip(_cavity(r), 0, 1))[:, None]
    return _rim(r, 0.003)


def _apron(b, g, clothes, near):
    k = b['who']['scale']; tree, solid = _tree(*clothes); z = lambda q: b['place']((0, 0, q))[0, 2]
    col = np.array(g['color'], 'f8'); u, v = (27, 44) if near else (8, 12)
    t = np.linspace(0, 1, v)[:, None]; Z = z(1.235) + (z(g.get('hem', 0.5)) - z(1.235)) * t
    half = np.where(Z > z(1.03), 0.088 + 0.05 * smooth(z(1.10), z(1.03), Z), 0.15 + 0.03 * smooth(z(1.03), z(0.8), Z)) * k * g.get('wide', 1.0)
    X = np.linspace(-1, 1, u)[None] * half
    p = _patch(tree, solid, X, np.repeat(Z, u, 1), col, CLOTH, 0.011 * k, 0.006, span=26)
    p['P'][:, 1] -= 0.005 * k * np.sin(p['P'][:, 0] / (0.052 * k) * 6.283 + 2 * wobble(p['P'], 5, 2)) * smooth(z(1.0), z(0.6), p['P'][:, 2])
    p['N'] = normals(p['P'], p['T']); p['N'] = np.where(p['N'][:, 1:2] > 0.3, -p['N'], p['N'])
    if g.get('pattern'):
        s = np.sin(p['P'][:, 0] / (g.get('every', 0.03) * k) * 6.283) > 0; p['C'][s] = g['second']
    out = [p]; m = max(clothes, key=lambda q: len(q['P']) * (q['c'][:, 2].max() > 1.2 if 'c' in q else 0))
    q, l = _waistline(m, z(1.03))
    out.append(_band(q, l, 0.011 * k, 0.003 * k, col * 0.95, CLOTH, ribbed=False, far=not near, lift=0.006 * k))
    X, Z = np.meshgrid(np.linspace(-0.07, 0.07, 9) * k, np.linspace(z(0.90), z(0.80), 7))
    t2, s2 = _tree(*[{a: x[a] for a in ('P', 'T', 'W')} for x in (solid, p)])
    out.append(_patch(t2, s2, X, Z, col * 0.93, CLOTH, 0.004 * k, 0.005))
    for s in (1, -1):  # straps over the shoulders
        way = [(0.08 * s, -0.09, 1.235), (0.079 * s, -0.09, 1.29), (0.072 * s, -0.05, 1.345), (0.064 * s, 0.0, 1.39), (0.05 * s, 0.05, 1.385), (0.03 * s, 0.075, 1.33)]
        path = np.array([b['place'](w)[0] for w in way])
        path[0] = p['P'][u - 1 if p['P'][u - 1, 0] * s > 0 else 0] * (0.9, 1, 1) - (0, 0, 0.012)
        path = np.array([np.interp(np.linspace(0, 5, 16), range(6), path[:, i]) for i in range(3)]).T
        P, N, W = [], [], []
        for x in path:
            a_, n_, i, _ = tree.find_nearest(Vector(x)); P.append(np.array(a_)); N.append(np.array(n_))
            W.append(solid['W'][solid['T'][i]].mean(0))
        strap = dict(P=np.array(P), N=np.array(N), W=np.array(W))
        out.append(_band(strap, np.arange(16), 0.011 * k, 0.0025 * k, col * 0.95, CLOTH, wrap=False, ribbed=False, far=not near, lift=0.005 * k))
    return out


def _tie(b, g, clothes, near):
    k = b['who']['scale']; tree, solid = _tree(*clothes)
    top, low = b['place']((0, 0, 1.335))[0, 2], b['place']((0, 0, 1.03))[0, 2]; t = np.linspace(0, 1, 22)[:, None]
    col = np.array(g['color'], 'f8')
    half = np.interp(t, [0, .05, .09, .12, .9, 1], [.017, .015, .010, .012, .036, .002]) * k
    out = _patch(tree, solid, np.linspace(-1, 1, 5)[None] * half, np.repeat(top + (low - top) * t, 5, 1), col, LEATHER, 0.007 * k, 0.005, span=2)
    if g.get('second'):
        out['C'][np.sin((out['P'][:, 2] + out['P'][:, 0]) / 0.03 * 6.283) > 0.5] = g['second']
    return [out]


def _extras(b, clothes, sewn, near):
    who, out, hs = b['who'], [], b['hs']
    if who.get('earrings'):
        for s in (1, -1):
            o = np.array(_tree(b['skin'])[0].find_nearest(Vector(b['skull'] + np.array((0.0815 * s, 0.046, -0.062)) * hs))[0]) + np.array((0.0015 * s, 0, -0.003)) * hs
            out.append(_painted_tube(b, [o + (0, 0, z * 0.0045 * hs) for z in (-1, -.5, .5, 1)], np.array((.002, .0042, .0042, .002)) * hs, who['earrings'], 1, 6))
    for g in who.get('extras', []):
        out += {'glasses': lambda: _glasses(b, g, near), 'scarf': lambda: _scarf(b, g, [{k: m[k] for k in 'PTW'} for m in clothes] + sewn, near), 'apron': lambda: _apron(b, g, clothes, near), 'tie': lambda: _tie(b, g, clothes, near)}[g['is']]()

    return out


# --- putting someone together -------------------------------------------------------
def dress(look, seed=1):
    """Everyone's arrays at full detail: skin, eyes, hair, and each layer of clothes, inside out."""
    who = dict(look); who.setdefault('seed', seed); b = body_of(who); names = [n for n, *_ in b['bones']]
    b['skull'] = b['mid'] + np.array((0, 0.0765, 0.02)) * b['hs']; step('body')
    _wrinkle(b); skin = _tone(b); step('skin')
    layers, whole, trims, specs = [], [], [], []
    for spec in who['wear']:
        if spec['is'] in ('shoes', 'boots', 'slippers', 'heels', 'socks'):
            trims.append((_shoes, spec)); continue
        g, m = _garment(b, spec, layers, True)
        for i, old in enumerate(layers):  # the parts of older layers that this one hides
            keep = ~_covers(g, old, 0.032)[old['T']].all(1); layers[i] = pick(old, keep) if keep.any() else old
        layers.append(m); whole.append(m); specs.append(g); step(spec['is'])
    b.update(layers=layers, whole=whole, specs=specs, feet=[s for f, s in trims])
    show = np.ones(len(skin['T']), bool)
    for g in specs:
        show &= ~_covers(g, skin, 0.03)[skin['T']].all(1)
    if b['feet']:
        show &= ~(skin['c'][skin['T'], 2] < (0.075 if b['feet'][0]['is'] not in ('slippers', 'heels') else 0.03)).all(1)
    if specs:
        tree, _ = _tree(*layers); _press(skin, tree, -0.007, -1, 0.03, np.any([_covers(g, skin, 0.004) for g in specs], 0))
    seen = pick(skin, show); c = seen['c']; face = smooth(-0.02, -0.06, c[:, 1]) * (c[:, 2] > 1.4)
    b['seen'] = _thin(seen, int(len(seen['T']) * 0.6), 1 - 0.95 * face)
    return b


def pieces(b, near=True):
    """Every finished surface. Far ones are thinned to about a tenth."""
    who = b['who']; b['rng'] = np.random.default_rng(who['seed']); b['far'] = not near; trims = []
    for i, (g, m) in enumerate(zip(b['specs'], b['whole'])):
        near_ = KDTree(len(m['P']))
        for j, p in enumerate(m['P']):
            near_.insert(p, j)
        near_.balance()
        for t in _trim(b, g, m, near):  # a trimming is hidden wherever the cloth it is sewn to is
            at = [near_.find(p)[1] for p in t['P']]; on = {**t, **{k: m[k][at] for k in ('c', 'arm', 'al')}}
            keep = np.ones(len(t['T']), bool)
            for over in b['specs'][i + 1:]:
                keep &= ~_covers(over, on, 0.004)[t['T']].all(1)
            if keep.any():
                trims.append(pick(t, keep))
    clothes = [dict(m) for m in b['layers']]; b['neck_z'] = b['place']((0, 0, 1.34))[0, 2]
    for spec in b['feet']:
        legs = [m for g, m in zip(b['specs'], b['layers']) if g['is'] in ('trousers', 'jeans')]; made = _shoes(b, spec, near); trims += made
        for t in made if legs else []:  # trouser legs go over boots and socks
            _press(t, _tree(*legs)[0], -0.004, -1)

    trims += _extras(b, [{k: m[k] for k in ('P', 'T', 'W', 'N', 'c', 'arm', 'al')} for m in clothes], [{k: t[k] for k in 'PTW'} for t in trims if t['kind'] != LEATHER], near)
    if who.get('hat'):
        trims += _hat(b, who['hat'], near)
    scarf = [_headscarf(b, who['headscarf'], near)] if who.get('headscarf') else []
    if scarf:  # and a loose fold of the same cloth over the shoulders
        trims += _scarf(b, {'kind': CLOTH, 'ends': False, 'wide': 1.35, **who['headscarf']}, clothes, near)
    seen = b['seen']
    if scarf:
        z = seen['c'][:, 2] - EYE[0][2]
        hid = (seen['c'][:, 2] > 1.37) & ((np.hypot(seen['c'][:, 0] / 0.0585, (z + 0.028) / np.where(z > -0.028, 0.078, 0.098)) > 1.2) | (seen['c'][:, 1] > -0.02))
        seen = pick(seen, ~hid[seen['T']].all(1))
    over = [{k: t[k] for k in 'PTW'} for t in trims if t['kind'] in (KNIT, CLOTH) and t['P'][:, 2].max() > b['neck_z']]
    seen['N'] = unit(seen['N'] + np.random.default_rng(3).normal(0, 0.022, seen['N'].shape))  # pores, so skin does not shine like plastic
    hair = _hair(b, clothes + over, not near) + _beard(b, not near) + [_brows(b, not near)]; eyes = _eyes(b); step('hair and trimmings')
    weigh = lambda ms: sum(len(m['P']) * 24 + len(m['T']) * 12 for m in ms); cloth, specs = b['layers'], b['specs']
    if near:  # whatever is left of three megabytes goes to the cloth
        room = max(12000, int((2.8e6 - weigh([seen, *eyes, *hair, *scarf, *trims])) / 28))
        cloth = [_stripes(g, _rim(_thin(m, n if g.get('pattern') != 'stripes' else int(n * 0.55), 1 - 0.9 * m['edge']), g['thick'] * who['scale']), True) for g, m, n in zip(specs, cloth, _share(cloth, room))]
        return [seen, *eyes, *hair, *cloth, *scarf, *trims]
    out = [_stripes(g, m, False) for g, m in zip(specs, cloth)]
    lids = [e for e in eyes if e['kind'] != 2 or len(e['P']) > 40]
    rest = [_thin(seen, 2100), *[_thin(e, 60) if e['kind'] == 1 and len(e['P']) > 60 else e for e in lids], *hair, *trims]
    room = max(2200, int((3.25e5 - weigh(rest)) / 26))
    return rest + [_thin(m, n) for m, n in zip(out + scarf, _share(out + scarf, min(room, 6000)))]


def _share(ms, total):
    size = np.array([np.linalg.norm(np.cross(m['P'][m['T'][:, 1]] - m['P'][m['T'][:, 0]], m['P'][m['T'][:, 2]] - m['P'][m['T'][:, 0]]), axis=1).sum() for m in ms]) if ms else np.zeros(0)
    return (size / max(size.sum(), 1e-9) * total).astype(int) + 60


def _thin(m, count, first=None):
    """The same shape in fewer triangles, taken first from where `first` is high. Colours and weights come from the nearest old point."""
    if len(m['T']) <= count:
        return m
    o = mesh('thin', m['P'].tolist(), m['T'].tolist(), None); d = o.modifiers.new('d', 'DECIMATE'); d.ratio = count / len(m['T'])
    if first is not None:
        g = o.vertex_groups.new(name='first'); d.vertex_group, d.vertex_group_factor = 'first', 1.0
        for i, w in enumerate(first.tolist()):
            g.add([i], w, 'REPLACE')
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); q = e.to_mesh(); q.calc_loop_triangles()
    P = np.empty(len(q.vertices) * 3, 'f4'); q.vertices.foreach_get('co', P); P = P.reshape(-1, 3).astype('f8')
    T = np.empty(len(q.loop_triangles) * 3, 'i4'); q.loop_triangles.foreach_get('vertices', T); e.to_mesh_clear()
    bpy.data.objects.remove(o)
    t = KDTree(len(m['P']))
    for i, p in enumerate(m['P']):
        t.insert(p, i)
    t.balance(); i = np.array([t.find(p)[1] for p in P])
    r = {**m, **{k: m[k][i] for k in rows(m)}, 'P': P, 'T': T.reshape(-1, 3).astype('i8')}
    r['N'] = normals(r['P'], r['T'])
    return r


def read_cast():
    with open(CAST) as f:
        return json.load(f)


def wren():
    """3B's reader."""
    return read_cast()['wren']


# Degrees about the world axes from the rest pose; root moves the whole body.
POSES = {
    'rest': dict(bones={}),
    'stand': dict(bones={'arm.L': (4, 14, 0), 'arm.R': (-3, -15, 0), 'fore.L': (-16, 0, 0), 'fore.R': (-24, 0, 6), 'hand.L': (-6, 0, 0), 'thigh.L': (0, -3, 0), 'thigh.R': (-5, 4, 0), 'shin.R': (9, 0, 0), 'spine': (2, 0, 3), 'head': (3, 0, 13)}),
    'read': dict(root=(0, 0, -0.42), bones={'pelvis': (-12, 0, 0), 'spine': (9, 0, 0), 'chest': (9, 0, 0), 'neck': (9, 0, 0), 'head': (9, 0, 5),
                 'thigh.L': (-74, -4, 0), 'thigh.R': (-77, 3, 0), 'shin.L': (84, 0, 0), 'shin.R': (80, 0, 0), 'foot.L': (3, 0, 0),
                 'arm.L': (-24, 17, 0), 'arm.R': (-26, -17, 0), 'fore.L': (-58, 0, -41), 'fore.R': (-58, 0, 41), 'hand.L': (6, 0, 0), 'hand.R': (6, 0, 0)}, hold='book'),
}


def _bend(bones, p):
    """Bone matrices for a pose, exactly as src/engine/person.js makes them."""
    out = {}
    for name, parent, h, _ in bones:
        h = Vector(h); R = Matrix()
        for axis, deg in zip('XYZ', p['bones'].get(name, (0, 0, 0))):
            R = Matrix.Rotation(math.radians(deg), 4, axis) @ R
        T = Matrix.Translation(h + (Vector(p.get('root', (0, 0, 0))) if parent is None else Vector())) @ R @ Matrix.Translation(-h)
        out[name] = out[parent] @ T if parent else T
    return out


def _book(hands, eyes, cover, pages):
    """An open book resting across both palms, tilted towards the reader."""
    mid = (hands[0] + hands[1]) / 2 + Vector((0, -0.012, 0.035))
    tilt = (eyes - mid).normalized()
    side = Vector((1, 0, 0)); up = tilt.cross(side).normalized()
    if up.z < 0:
        up = -up
    M = Matrix((side, up, tilt)).transposed().to_4x4(); M.translation = mid
    out = []
    for s in (-1, 1):
        for name, w, h, rise, thick, z0, m in (('cover', 0.142, 0.212, 0.012, 0.0025, -0.012, cover), ('pages', 0.134, 0.2, 0.026, 0.009, -0.006, pages)):
            v, f, n = [], [], 14
            for i in range(n + 1):
                t = i / n
                z = z0 + rise * math.sin(math.pi * min(1, t * 1.1) * 0.62) + 0.022 * t
                for y in (-h / 2, h / 2):
                    v += [(s * w * t, y, z), (s * w * t, y, z - thick)]
            for i in range(n):
                k = i * 4
                f += [(k, k + 4, k + 6, k + 2), (k + 1, k + 3, k + 7, k + 5), (k, k + 1, k + 5, k + 4), (k + 2, k + 6, k + 7, k + 3)]
            f.append((n * 4, n * 4 + 1, n * 4 + 3, n * 4 + 2))
            o = mesh(name, v, f, m, True); o.matrix_world = M
            out.append(o)
    return out


def _surface(kind):
    """The Blender look of each kind of surface, coloured point by point."""
    rough, more = {0: (0.5, dict(Subsurface_Weight=0.2, Subsurface_Scale=0.01, Specular_IOR_Level=0.38)), 1: (0.06, dict(Coat_Weight=1.0)), 2: (0.45, dict(Specular_IOR_Level=0.4))}.get(kind, (0.92, dict(Sheen_Weight=0.25)))
    m = material(PARTS[kind], (1, 1, 1), rough, **more); n, l = m.node_tree.nodes, m.node_tree.links
    a = n.new('ShaderNodeVertexColor'); a.layer_name = 'tone'; l.new(a.outputs[0], n['Principled BSDF'].inputs['Base Color'])
    return m


def person(look, how='stand', seed=1, at=(0, 0, 0), turn=0.0):
    """One posed person for a still. Returns their bones' matrices and the objects."""
    b = dress(look, seed); p = POSES[how]; M = _bend(b['bones'], p); names = [n for n, *_ in b['bones']]
    place = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Z'); out, surfaces = [], {}
    mats = np.array([M[n] for n in names])
    for m in pieces(b):
        A = np.einsum('ij,jkl->ikl', m['W'] / np.maximum(m['W'].sum(1, keepdims=True), 1e-9), mats)
        P = np.einsum('ikl,il->ik', A, np.c_[m['P'], np.ones(len(m['P']))])[:, :3]
        mat = surfaces.setdefault(m['kind'], None) or _surface(m['kind']); surfaces[m['kind']] = mat
        o = mesh(PARTS[m['kind']], P.tolist(), m['T'].tolist(), mat, True); out.append(o)
        o.data.color_attributes.new('tone', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', np.c_[m['C'], np.ones(len(P))].astype('f4').ravel())
    if p.get('hold') == 'book':
        ends = {n: M[n] @ Vector((np.array(h) + t) / 2) for n, _, h, t in b['bones']}; paint = lambda n, c, r: material(n, c, r)
        out += _book([ends['hand.L'], ends['hand.R']], ends['head'], paint('cover', (0.03, 0.09, 0.1), 0.5), paint('pages', (0.74, 0.67, 0.53), 0.85))
    bpy.context.view_layer.update()
    for o in out:
        o.matrix_world = place @ o.matrix_world
    return M, out


# --- for the browser -----------------------------------------------------------
def _tucked(P, N, T, kind, skull, hs):
    """Ambient light reaching each point, 0 to 1: dark under the chin, arms and hair."""
    solid = kind != 2; tri = T[solid[T].all(1)]; tree = BVHTree.FromPolygons(P.tolist(), tri.tolist())
    rng, out = np.random.default_rng(2), np.ones(len(P)); dirs = unit(rng.normal(size=(16, 3)))
    for i in np.where(solid)[0]:
        n = N[i]; p = Vector(P[i] + n * 0.004); lost = 0.0
        for d in dirs:
            d = d + n * 1.02; hit = tree.ray_cast(p, Vector(d / np.linalg.norm(d)), 0.3)
            if hit[0]:
                lost += 1 - (hit[3] / 0.3) ** 0.7
        out[i] = 1 - lost / len(dirs)
    # Hair is darkest near the head, and brows and lashes are not hair in that sense
    E = edges(T)[0]
    for _ in range(3):  # sixteen rays are few, so share what neighbours found
        n = np.bincount(E.ravel(), minlength=len(P)) + 1.0
        out = (out + np.bincount(E[:, 0], out[E[:, 1]], len(P)) + np.bincount(E[:, 1], out[E[:, 0]], len(P))) / n
    r = np.linalg.norm((P - skull) / hs / (0.082, 0.1, 0.095), axis=1); front = (P[:, 1] - skull[1]) / hs < -0.05
    out[~solid] = np.where(front[~solid] & ((P[~solid, 2] - skull[2]) / hs < 0.03), 0.9, np.clip(0.42 + (r[~solid] - 1.0) / 0.45, 0.35, 1))
    return np.clip(out, 0, 1)


def export(b, name, far=False):
    """One merged mesh in the rest pose, with bone weights, for posing in the browser.
    Per vertex, 24 bytes: position 3 x int16 (over 2 m), part and open air, normal 3 x int8 + pad,
    colour 3 x uint8 (square root) + pad, 4 bone indexes, 4 weights."""
    ms = pieces(b, not far); n = [len(m['P']) for m in ms]; at = np.cumsum([0] + n)
    for m in ms:
        if len(m['W']) != len(m['P']) or (m['W'].sum(1) < 0.5).any():
            raise RuntimeError(f"{PARTS[m['kind']]}: points that follow no bone")
    P, N, C, W = (np.concatenate([m[k] if k in m else normals(m['P'], m['T']) for m in ms]) for k in 'PNCW')
    T = np.concatenate([m['T'] + a for m, a in zip(ms, at)]); kind = np.repeat([m['kind'] for m in ms], n)
    v = np.zeros(len(P), [('p', '<i2', 3), ('part', 'u1'), ('x', 'u1'), ('n', 'i1', 3), ('y', 'i1'), ('c', 'u1', 3), ('z', 'u1'), ('i', 'u1', 4), ('w', 'u1', 4)])
    v['p'] = np.round(np.clip(P / 2, -1, 1) * 32767); v['part'] = kind; v['n'] = np.round(unit(N) * 127)
    v['c'] = np.round(np.sqrt(np.clip(C, 0, 1)) * 255)
    i = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, i, 1); w = np.round(w / w.sum(1, keepdims=True) * 255)
    w[:, 0] += 255 - w.sum(1); v['i'], v['w'] = i, w
    v['x'] = np.round(_tucked(P, N, T, kind, b['skull'], b['hs']) * 255); step('light')
    out = os.path.join(ROOT, 'people'); os.makedirs(out, exist_ok=True); name += '-far' if far else ''
    with open(os.path.join(out, name + '.bin'), 'wb') as h:
        h.write(v.tobytes()); h.write(T.astype('<u4').tobytes())
    names = [q[0] for q in b['bones']]
    with open(os.path.join(out, name + '.json'), 'w') as h:
        json.dump({'vertices': len(v), 'indices': T.size, 'parts': PARTS, 'height': round(b['who']['height'], 3),
                   'bones': [{'name': q, 'parent': names.index(p) if p else -1, 'head': [round(float(x), 4) for x in a]} for q, p, a, _ in b['bones']]}, h)
    count = {}
    for m in ms:
        count[PARTS[m['kind']]] = count.get(PARTS[m['kind']], 0) + (len(m['P']) * 24 + len(m['T']) * 12) // 1024
    print('EXPORTED', name, len(v), 'vertices', len(T), 'triangles', os.path.getsize(os.path.join(out, name + '.bin')) // 1024, 'KB', count, flush=True)
