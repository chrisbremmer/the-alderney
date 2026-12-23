"""Dressed, posed people from Blender Studio's CC0 realistic base bodies."""
import math, os, random, time
import numpy as np
import bpy
from mathutils import Matrix, Quaternion, Vector
from lib import ROOT, link, material, mesh, scanned

SRC = os.path.join(ROOT, '.local/humans/human-base-meshes-bundle-v1.4.1/human_base_meshes_bundle.blend')
# Joints for the left side, measured from the meshes: x, y, z in metres
JOINTS = {
    'Female': dict(hip=(.09, 0, .86), knee=(.112, -.012, .47), ankle=(.125, .045, .09), toe=(.145, -.09, .03), shoulder=(.155, .005, 1.315), elbow=(.24, .03, 1.075), wrist=(.335, -.035, .87), tip=(.40, -.09, .7), pelvis=.9, waist=1.03, chest=1.18, neck=1.375, skull=1.45, top=1.639),
    'Male': dict(hip=(.095, 0, .88), knee=(.135, -.005, .49), ankle=(.17, .055, .09), toe=(.21, -.08, .03), shoulder=(.19, .015, 1.36), elbow=(.305, .005, 1.1), wrist=(.375, -.055, .9), tip=(.425, -.12, .72), pelvis=.92, waist=1.05, chest=1.2, neck=1.42, skull=1.49, top=1.69),
}


FRAMES = 32
_t = [time.time()]


def step(what):
    print(f'STEP {what}: {time.time() - _t[0]:.1f}s', flush=True)
    _t[0] = time.time()


def _body(sex):
    with bpy.data.libraries.load(SRC, link=False) as (a, b):
        b.collections = [f'Body {sex} - Realistic']
    objs = [o for o in b.collections[0].objects if o.type == 'MESH']
    body = next(o for o in objs if '.eye' not in o.name)
    v = np.empty(len(body.data.vertices) * 3, 'f4')
    body.data.vertices.foreach_get('co', v)
    v = v.reshape(-1, 3)
    shift = Matrix.Translation((-(v[:, 0].min() + v[:, 0].max()) / 2, 0, -v[:, 2].min()))
    for o in objs:
        link(o)
    bpy.context.view_layer.update()
    base = body.matrix_world.inverted()
    where = {o.name: base @ o.matrix_world for o in objs}
    for o in objs:
        m = shift @ where[o.name]
        o.parent = None
        o.data = o.data.copy()
        o.data.transform(m)
        o.matrix_world = Matrix()
        o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    return body, [o for o in objs if o is not body]


def _rig(sex):
    J, arm = JOINTS[sex], bpy.data.armatures.new('rig')
    rig = link(bpy.data.objects.new('rig', arm))
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')

    def bone(name, a, b, parent=None):
        e = arm.edit_bones.new(name)
        e.head, e.tail, e.roll = a, b, 0
        if parent:
            e.parent = arm.edit_bones[parent]
    z = lambda k, y=0.01: (0, y, J[k])
    bone('pelvis', z('pelvis'), z('waist')); bone('spine', z('waist'), z('chest'), 'pelvis')
    bone('chest', z('chest'), z('neck', 0.02), 'spine'); bone('neck', z('neck', 0.02), z('skull', -0.01), 'chest')
    bone('head', z('skull', -0.01), (0, -0.02, J['top']), 'neck')
    for s, n in ((1, 'L'), (-1, 'R')):
        p = {k: Vector((v[0] * s, v[1], v[2])) for k, v in J.items() if isinstance(v, tuple)}
        bone('clav.' + n, (0.02 * s, 0, J['neck'] - 0.03), p['shoulder'], 'chest')
        bone('arm.' + n, p['shoulder'], p['elbow'], 'clav.' + n); bone('fore.' + n, p['elbow'], p['wrist'], 'arm.' + n); bone('hand.' + n, p['wrist'], p['tip'], 'fore.' + n)
        bone('thigh.' + n, p['hip'], p['knee'], 'pelvis'); bone('shin.' + n, p['knee'], p['ankle'], 'thigh.' + n); bone('foot.' + n, p['ankle'], p['toe'], 'shin.' + n)
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig


def _skin(rig, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')


def pose(rig, angles, frame=None, root=(0, 0, 0)):
    """angles: bone -> (x, y, z) degrees about the world axes, seen from the rest pose."""
    for b in rig.pose.bones:
        b.rotation_mode = 'QUATERNION'
        q = Quaternion()
        for axis, deg in zip(((1, 0, 0), (0, 1, 0), (0, 0, 1)), angles.get(b.name, (0, 0, 0))):
            q = Quaternion(axis, math.radians(deg)) @ q
        r = b.bone.matrix_local.to_quaternion()
        b.rotation_quaternion = r.inverted() @ q @ r
        if b.name == 'pelvis':
            b.location = r.inverted() @ Vector(root)
        if frame is not None:
            b.keyframe_insert('rotation_quaternion', frame=frame)
            b.keyframe_insert('location', frame=frame)


def _garment(name, body, keep, offset, mat):
    """Cut a garment from the body's own surface, so it always fits, then loosen it."""
    src = body.data
    v = np.empty(len(src.vertices) * 3, 'f4'); src.vertices.foreach_get('co', v); v = v.reshape(-1, 3)
    n = np.empty(len(src.vertices) * 3, 'f4'); src.vertices.foreach_get('normal', n); n = n.reshape(-1, 3)
    inside = keep(v[:, 0], v[:, 1], v[:, 2])
    faces = [tuple(p.vertices) for p in src.polygons if all(inside[i] for i in p.vertices)]
    used = sorted({i for f in faces for i in f}); at = {j: i for i, j in enumerate(used)}
    off = np.array([offset(*v[i]) for i in used])[:, None]
    o = mesh(name, (v[used] + n[used] * off).tolist(), [tuple(at[i] for i in f) for f in faces], mat, True)
    for g in body.vertex_groups:
        o.vertex_groups.new(name=g.name)
    for i, j in enumerate(used):
        for g in src.vertices[j].groups:
            o.vertex_groups[g.group].add([i], g.weight, 'REPLACE')
    r = o.modifiers.new('even out', 'SMOOTH'); r.iterations, r.factor = 8, 0.5
    return o


def _bands(o, rig, r, mat):
    """Roll a ribbed band around each open edge: collar, cuffs and hem."""
    import bmesh
    b = bmesh.new(); b.from_mesh(o.data)
    link_ = {}
    for e in b.edges:
        if e.is_boundary:
            i, j = (v.index for v in e.verts)
            link_.setdefault(i, []).append(j); link_.setdefault(j, []).append(i)
    b.verts.ensure_lookup_table()
    co = [v.co.copy() for v in b.verts]; b.free()
    seen, out = set(), []
    for start in link_:
        if start in seen:
            continue
        loop, prev, cur = [], None, start
        while cur not in seen:
            seen.add(cur); loop.append(cur)
            nxt = [k for k in link_[cur] if k != prev and k not in seen]
            if not nxt:
                break
            prev, cur = cur, nxt[0]
        if len(loop) < 10:
            continue
        pts = [co[i] for i in loop]
        for _ in range(14):
            pts = [(pts[i - 1] + pts[i] * 2 + pts[(i + 1) % len(pts)]) / 4 for i in range(len(pts))]
        # Resample evenly, then sweep a flattened, ribbed section around it
        seg = [(pts[i] - pts[i - 1]).length for i in range(len(pts))]; total = sum(seg)
        n, ring, i, run = int(total / 0.0022), [], 0, 0.0
        for k in range(n):
            want = total * k / n
            while run + seg[(i + 1) % len(pts)] < want:
                i = (i + 1) % len(pts); run += seg[i]
            q = seg[(i + 1) % len(pts)] or 1
            ring.append(pts[i].lerp(pts[(i + 1) % len(pts)], min(1, (want - run) / q)))
        mid = sum(ring, Vector()) / n
        axis = Vector()
        for k in range(n):
            axis += (ring[k - 1] - mid).cross(ring[k] - mid)
        axis.normalize()
        v, f, m = [], [], 12
        wide = r * (2.1 if total > 0.45 else 1.7)
        for k, p in enumerate(ring):
            out_ = (p - mid); out_ = (out_ - axis * out_.dot(axis)).normalized()
            rib = 1 + 0.16 * math.cos(k * math.pi)
            v += [p + axis * math.cos(6.2832 * a / m) * wide + out_ * (math.sin(6.2832 * a / m) * r * 0.62 * rib) for a in range(m)]
        for k in range(n):
            f += [(k * m + a, k * m + (a + 1) % m, ((k + 1) % n) * m + (a + 1) % m, ((k + 1) % n) * m + a) for a in range(m)]
        out.append(mesh('band', v, f, mat, True))
    return out


def _pin(o, weight):
    g = o.vertex_groups.new(name='pin')
    for v in o.data.vertices:
        w = weight(*v.co)
        if w > 0:
            g.add([v.index], min(1, w), 'REPLACE')


def _drape(o, rig, body, grow, stiff, mass=0.3):
    a = o.modifiers.new('rig', 'ARMATURE'); a.object = rig
    c = o.modifiers.new('cloth', 'CLOTH'); k = c.settings
    k.quality, k.mass, k.vertex_group_mass, k.shrink_min = 5, mass, 'pin', -grow
    k.tension_stiffness = k.compression_stiffness = stiff
    k.shear_stiffness, k.bending_stiffness = stiff * 0.6, 0.6 if stiff > 12 else 0.25
    k.tension_damping = k.compression_damping = 12
    k.air_damping = 2
    c.collision_settings.collision_quality, c.collision_settings.distance_min = 2, 0.004
    c.point_cache.frame_start, c.point_cache.frame_end = 1, FRAMES


def _hair(body, J, look, seed=1):
    """Thousands of curling ribbons grown from the scalp."""
    r = random.Random(seed)
    top, skull = J['top'], J['skull']
    c = Vector((0, 0.0, top - 0.105))
    roots = []
    for p in body.data.polygons:
        q, n = p.center, p.normal
        d = q - c
        # The hairline: high at the forehead, behind the ears, down to the nape
        line = c.z + 0.046 - 0.112 * min(1, max(0, (q.y + 0.085) / 0.13))
        if q.z > line and abs(q.x) < 0.1 and q.z > skull and n.dot(d.normalized()) > 0.3:
            roots.append((q.copy(), n.copy(), p.area))
    total = sum(a for *_, a in roots)
    verts, faces = [], []
    n_total, L, curl, w = look['count'], look['length'], look['curl'], look.get('width', 0.0022)
    for q, n, a in roots:
        for _ in range(max(1, round(n_total * a / total + r.random() - 0.5))):
            p = q + Vector((r.gauss(0, 0.004), r.gauss(0, 0.004), r.gauss(0, 0.004)))
            out = (n + Vector((r.gauss(0, 0.16), r.gauss(0, 0.16), r.gauss(0, 0.16)))).normalized()
            ln, ph, tight = L * r.uniform(0.75, 1.15), r.random() * 6.28, curl * r.uniform(0.8, 1.2)
            side = out.cross(Vector((0, 0, 1))).normalized() if abs(out.z) < 0.98 else Vector((1, 0, 0))
            up, seg, d, first = out.cross(side), 11, out.copy(), len(verts)
            for i in range(seg + 1):
                t = i / seg
                R = look['radius'] * min(1, t * 4)
                off = side * math.cos(ph + t * tight * 6.28) * R + up * math.sin(ph + t * tight * 6.28) * R
                x = p + off
                e = x - c  # stay outside the head
                rad = Vector((e.x / 0.082, (e.y + 0.012) / 0.103, e.z / 0.112)).length
                if rad < 1.02 and e.z > -0.07:
                    x = c + e * (1.02 / max(rad, 1e-3))
                wide = w * (1 - 0.75 * t)
                b = (side * math.sin(ph + t * 5) + up * math.cos(ph + t * 5)).normalized() * wide / 2
                verts += [x - b, x + b]
                if i:
                    k = first + i * 2
                    faces.append((k - 2, k - 1, k + 1, k))
                d = (d + Vector((0, 0, -look['weight'] * (0.4 + t)))).normalized()
                p = p + d * ln / seg
    m = material('hair', look['color'], 0.55, Specular_IOR_Level=0.3)
    return mesh('hair', verts, faces, m, True)


def _face(body, eyes, look, J):
    """Skin with blood in it, lips, brows, and wet eyes."""
    base = np.array(look['skin'])
    v = np.empty(len(body.data.vertices) * 3, 'f4'); body.data.vertices.foreach_get('co', v); v = v.reshape(-1, 3)
    ez, ex = float(np.mean([w.co.z for e in eyes for w in e.data.vertices])), 0.033
    X, Y, Z = np.abs(v[:, 0]), v[:, 1], v[:, 2]
    front = np.clip((-Y - 0.06) / 0.05, 0, 1)
    bump = lambda dx, dz, sx, sz: np.exp(-(((X - dx) / sx) ** 2) - (((Z - ez - dz) / sz) ** 2)) * front
    col = np.ones((len(v), 3)) * base
    blush = 0.55 * bump(0.045, -0.042, 0.022, 0.018) + 0.6 * bump(0, -0.042, 0.014, 0.014)
    col *= 1 + blush[:, None] * np.array((0.28, -0.12, -0.12))
    lips = np.clip(1.5 * bump(0, -0.0735, 0.021, 0.0062), 0, 1)[:, None]
    col = col * (1 - lips) + np.array(look['lips']) * lips
    col *= (1 - 0.22 * bump(ex, 0.002, 0.02, 0.012))[:, None]
    a = body.data.color_attributes.new('tone', 'FLOAT_COLOR', 'POINT')
    a.data.foreach_set('color', np.c_[col, np.ones(len(v))].astype('f4').ravel())
    m = material('skin', tuple(base), 0.58, Subsurface_Weight=0.22, Subsurface_Scale=0.01, Specular_IOR_Level=0.38)
    n, l = m.node_tree.nodes, m.node_tree.links
    p, at, no, b = n['Principled BSDF'], n.new('ShaderNodeVertexColor'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeBump')
    at.layer_name = 'tone'; l.new(at.outputs[0], p.inputs['Base Color'])
    p.inputs['Subsurface Radius'].default_value = (1, 0.35, 0.18)
    no.inputs['Scale'].default_value, no.inputs['Detail'].default_value = 420, 3
    b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = 0.12, 0.001
    l.new(no.outputs[0], b.inputs['Height']); l.new(b.outputs['Normal'], p.inputs['Normal'])
    body.data.materials.clear(); body.data.materials.append(m)
    for e in eyes:
        w = np.empty(len(e.data.vertices) * 3, 'f4'); e.data.vertices.foreach_get('co', w); w = w.reshape(-1, 3)
        mid = (w.max(0) + w.min(0)) / 2; rad = (w.max(0) - w.min(0)).max() / 2
        q = np.hypot(w[:, 0] - mid[0], w[:, 2] - mid[2]) / rad
        c = np.ones((len(w), 3)) * (0.4, 0.35, 0.32)
        f = w[:, 1] < mid[1]
        c[f & (q < 0.5)] = look['eyes']; c[f & (q < 0.24)] = (0.004, 0.003, 0.003)
        a = e.data.color_attributes.new('tone', 'FLOAT_COLOR', 'POINT')
        a.data.foreach_set('color', np.c_[c, np.ones(len(w))].astype('f4').ravel())
        em = material('eye', (1, 1, 1), 0.06, Coat_Weight=1.0)
        k = em.node_tree.nodes.new('ShaderNodeVertexColor'); k.layer_name = 'tone'
        em.node_tree.links.new(k.outputs[0], em.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
        e.data.materials.clear(); e.data.materials.append(em)
    # Brows: short hairs lying outwards along the ridge
    r, vs, fs, pts = random.Random(5), [], [], v[(front > 0.2) & (Z > ez) & (Z < ez + 0.04)]
    for s in (-1, 1):
        for _ in range(170):
            t = r.random()
            x, z = s * (0.014 + 0.04 * t), ez + 0.0195 + 0.007 * math.sin(math.pi * min(1, t * 1.25)) - 0.004 * t + r.gauss(0, 0.0013)
            near = pts[np.argmin((pts[:, 0] - x) ** 2 + (pts[:, 2] - z) ** 2)]
            a0 = Vector((x, near[1] - 0.0015, z)); d = Vector((s * 0.006, 0.0008, 0.0035 * (1 - 1.6 * t)))
            k = len(vs); vs += [a0 - Vector((0, 0, 0.0005)), a0 + Vector((0, 0, 0.0005)), a0 + d]; fs.append((k, k + 1, k + 2))
    return mesh('brows', vs, fs, material('brow', look['hair']['color'], 0.6))


def check_dressed(rig, body, garments):
    """Stop if any garment has slipped off the body it was cut from."""
    b = rig.pose.bones
    legs = (b['pelvis'].head * 2 + b['shin.L'].head + b['shin.R'].head) / 4  # between hips and knees, standing or seated
    chest = rig.pose.bones['chest'].center
    for g, near in zip(garments, (chest, legs)):
        mid = sum((v.co for v in g.data.vertices), Vector()) / len(g.data.vertices)
        if (mid - near).length > 0.36:
            raise RuntimeError(f'{g.name} is {(mid - near).length:.2f} m from the body')


# Degrees about the world axes from the rest pose; root moves the whole body.
POSES = {
    'rest': dict(bones={}),
    'stand': dict(bones={'arm.L': (4, 14, 0), 'arm.R': (-3, -15, 0), 'fore.L': (-16, 0, 0), 'fore.R': (-24, 0, 6), 'hand.L': (-6, 0, 0), 'thigh.L': (0, -3, 0), 'thigh.R': (-5, 4, 0), 'shin.R': (9, 0, 0), 'spine': (2, 0, 3), 'head': (3, 0, 13)}),
    'read': dict(root=(0, 0, -0.42), bones={'pelvis': (-12, 0, 0), 'spine': (9, 0, 0), 'chest': (9, 0, 0), 'neck': (9, 0, 0), 'head': (9, 0, 5),
                 'thigh.L': (-74, -4, 0), 'thigh.R': (-77, 3, 0), 'shin.L': (84, 0, 0), 'shin.R': (80, 0, 0), 'foot.L': (3, 0, 0),
                 'arm.L': (-24, 17, 0), 'arm.R': (-26, -17, 0), 'fore.L': (-58, 0, -41), 'fore.R': (-58, 0, 41), 'hand.L': (6, 0, 0), 'hand.R': (6, 0, 0)}, hold='book'),
}


def _book(rig, cover, pages):
    """An open book resting across both palms, tilted towards the reader."""
    b = rig.pose.bones
    mid = (b['hand.L'].center + b['hand.R'].center) / 2 + Vector((0, -0.012, 0.035))
    tilt = (b['head'].center - mid).normalized()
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


def person(look, how='stand', seed=1, at=(0, 0, 0), turn=0.0):
    sex, J = look['sex'], JOINTS[look['sex']]
    body, eyes = _body(sex)
    step('body')
    brows = _face(body, eyes, look, J)
    step('face')
    hair = _hair(body, J, look['hair'], seed)
    step('hair')
    rig = _rig(sex)
    levels = [m for m in body.modifiers if m.type == 'MULTIRES']
    for m in levels:
        m.levels = m.render_levels = 0
    _skin(rig, [body])
    step('skinning')
    for i, m in enumerate(body.modifiers):
        if m.type == 'ARMATURE':
            body.modifiers.move(i, 0)
    for o in [*eyes, brows, hair]:
        g = o.vertex_groups.new(name='head'); g.add(range(len(o.data.vertices)), 1, 'REPLACE')
        o.modifiers.new('rig', 'ARMATURE').object = rig; o.parent = rig

    wx, wz, hem = J['wrist'][0], J['wrist'][2], J['pelvis'] - 0.045
    ax = J['shoulder'][0]
    arm = lambda x, z: (np.abs(x) > ax + 0.012 + 0.1 * np.clip((J['shoulder'][2] - z) / 0.5, 0, 1)) & (z < J['shoulder'][2] - 0.06)
    top = _garment('sweater', body, lambda x, y, z: ((z > hem) & (z < J['neck'] + 0.015 + 0.25 * y) & ~(arm(x, z) & (z < wz + 0.015)) & (np.abs(x) < wx + 0.02)), lambda x, y, z: 0.013, look['top'])
    legs = _garment('trousers', body, lambda x, y, z: (z > 0.085) & (z < J['waist'] - 0.02) & (np.abs(x) < 0.225), lambda x, y, z: 0.009 + 0.012 * max(0, 1 - z / 0.75), look['bottom'])
    socks = _garment('socks', body, lambda x, y, z: z < 0.21, lambda x, y, z: 0.0035, look['socks'])
    socks.modifiers.new('rig', 'ARMATURE').object = rig
    socks.modifiers.new('round', 'SUBSURF').render_levels = 1
    _pin(top, lambda x, y, z: max(1.0 if z > J['neck'] - 0.03 else 0, 1 - abs(z - hem) / 0.03, 1 - math.hypot(abs(x) - wx, z - wz) / 0.05))
    _pin(legs, lambda x, y, z: max(1.0 if z > J['waist'] - 0.07 else 0, 0.35 if z < 0.13 else 0))
    body.modifiers.new('solid', 'COLLISION')
    body.collision.thickness_outer, body.collision.cloth_friction = 0.006, 12
    _drape(legs, rig, body, 0.05, 14); _drape(top, rig, body, 0.055, 9, 0.35)

    s = bpy.context.scene
    s.frame_start, s.frame_end = 1, FRAMES
    p = POSES[how]
    pose(rig, {}, 1); pose(rig, p['bones'], 16, p.get('root', (0, 0, 0)))
    # Hair and brows only follow the head, so leave them out while the cloth settles
    for o in (hair, brows, *eyes):
        o.hide_viewport = True
    step('dressing')
    for f in range(1, FRAMES + 1):
        s.frame_set(f)
        if f in (2, 16, FRAMES):
            step(f'cloth to frame {f}')
    # Keep the settled shape and drop the simulation
    dg = bpy.context.evaluated_depsgraph_get()
    for o in (top, legs):
        still = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        o.modifiers.clear(); o.data = still
        still.polygons.foreach_set('use_smooth', [True] * len(still.polygons))
    for o in (hair, brows, *eyes):
        o.hide_viewport = False
    for o, thick in ((top, 0.007), (legs, 0.0025)):
        t = o.modifiers.new('thick', 'SOLIDIFY'); t.thickness, t.offset = thick, 1
        o.modifiers.new('round', 'SUBSURF').render_levels = 1
    bands = _bands(top, rig, 0.0105, look['top'])
    body.modifiers.remove(body.modifiers['solid'])
    x, z = (np.array([getattr(v.co, a) for v in body.data.vertices]) for a in 'xz')
    under = (z < 0.19) | ((np.abs(x) > 0.085) & (np.abs(x) < 0.26) & (z > 1.0) & (z < J['neck'] + 0.02)) | ((z > hem + 0.05) & (z < J['neck'] - 0.03) & ~((np.abs(x) > 0.2) & (z < wz + 0.05))) | ((z > 0.13) & (z < J['waist'] - 0.05) & (np.abs(x) < 0.215))
    shown = body.vertex_groups.new(name='shown')
    shown.add([int(i) for i in np.where(~under)[0]], 1, 'REPLACE')
    k = body.modifiers.new('under clothes', 'MASK'); k.vertex_group, k.threshold = 'shown', 0.5
    check_dressed(rig, body, (top, legs))
    for m in levels:
        m.render_levels = 2
    held = _book(rig, look['cover'], look['pages']) if p.get('hold') == 'book' else []
    parts = [body, *eyes, brows, hair, top, legs, socks, *bands, *held]
    bpy.context.view_layer.update()
    M = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Z')
    for o in [rig, *parts]:
        if not o.parent:
            o.matrix_world = M @ o.matrix_world
    return rig, parts


def wren():
    """3B's reader."""
    return dict(sex='Female', skin=(0.36, 0.185, 0.115), lips=(0.3, 0.075, 0.065), eyes=(0.09, 0.04, 0.015),
                hair=dict(color=(0.022, 0.011, 0.006), length=0.095, curl=4.2, radius=0.0075, weight=0.13, count=9000, width=0.0026),
                top=scanned('knitted_fleece', 0.3, tint=(1.0, 0.6, 0.13), sat=0.3, val=2.6, bump=2.2, sheen=0.3),
                bottom=scanned('denim_fabric', 0.35, val=0.75), socks=scanned('knitted_fleece', 0.2, tint=(0.62, 0.12, 0.1), sat=0.3, val=2.0, bump=1.5),
                flat=dict(top=(0.5, 0.235, 0.04), bottom=(0.075, 0.125, 0.2), socks=(0.2, 0.035, 0.03)),
                cover=material('cover', (0.03, 0.09, 0.1), 0.5), pages=material('pages', (0.74, 0.67, 0.53), 0.85))


# --- for the browser -----------------------------------------------------------
PARTS = ['skin', 'eye', 'hair', 'top', 'bottom', 'socks']


def _tucked(v, f):
    """Ambient light reaching each vertex, 0 to 1: dark under the chin, arms and hair."""
    from mathutils.bvhtree import BVHTree
    co, no = v['p'].astype('f4') / 32767 * 2, v['n'].astype('f4') / 127
    solid = v['part'] != PARTS.index('hair')
    tri = f.reshape(-1, 3); tri = tri[solid[tri].all(1)]
    tree = BVHTree.FromPolygons(co.tolist(), tri.tolist())
    rng, out = np.random.default_rng(2), np.ones(len(v), 'f4')
    head = np.array([0, 0.0, 1.55])
    dirs = rng.normal(size=(16, 3)); dirs /= np.linalg.norm(dirs, axis=1)[:, None]
    for i in np.where(solid)[0]:
        n = no[i]; p = Vector(co[i] + n * 0.004); lost = 0.0
        for d in dirs:
            d = d + n * 1.02
            hit = tree.ray_cast(p, Vector(d / np.linalg.norm(d)), 0.3)
            if hit[0]:
                lost += 1 - (hit[3] / 0.3) ** 0.7
        out[i] = 1 - lost / len(dirs)
    r = np.linalg.norm(co - head, axis=1)
    out[~solid] = np.clip(0.18 + (r[~solid] - 0.09) / 0.12, 0.18, 1)
    # Skin under the hairline sits in the hair's shade
    under = solid & (co[:, 2] > 1.585)
    out[under] *= 0.6
    return np.clip(out, 0, 1)


def export(look, name, seed=1, far=False):
    """One merged mesh in the rest pose, with bone weights, for posing in the browser.
    Per vertex, 24 bytes: position 3 x int16 (over 2 m), part and padding, normal 3 x int8 + pad,
    colour 3 x uint8 (square root) + pad, 4 bone indexes, 4 weights."""
    import json
    from mathutils import kdtree
    look = {**look, 'hair': {**look['hair'], 'count': int(look['hair']['count'] * (0.045 if far else 0.3)), 'width': look['hair']['width'] * (5 if far else 1.9)}}
    rig, parts = person(look, 'rest', seed)
    bones = [b.name for b in rig.data.bones]
    body = parts[0]
    kind = {}
    for o in parts:
        n = o.name.split('.')[0]
        kind[o] = 'eye' if '.eye' in o.name else {'sweater': 'top', 'band': 'top', 'trousers': 'bottom', 'socks': 'socks', 'hair': 'hair', 'brows': 'hair'}.get(n, 'skin')
        for m in o.modifiers:
            if m.type == 'ARMATURE':
                m.show_viewport = False
            if m.type == 'MULTIRES':
                m.levels = 0 if far else 1
            if m.type == 'SUBSURF':
                m.levels = 1 if not far and n in ('sweater', 'trousers') else 0
            if m.type == 'SOLIDIFY':
                m.show_viewport = False
    # Simulated cloth settles into tiny crumples that flash as she moves: relax them
    for o in parts:
        if kind[o] in ('top', 'bottom') and not o.name.startswith('band'):
            m = o.modifiers.new('relax', 'SMOOTH'); m.iterations, m.factor = (14, 0.5) if kind[o] == 'top' else (4, 0.5)
            o.modifiers.move(len(o.modifiers) - 1, 0)
    dg = bpy.context.evaluated_depsgraph_get()
    V, F, at, trees = [], [], 0, None
    for o in parts:
        e = o.evaluated_get(dg); me = e.to_mesh(); me.calc_loop_triangles()
        n = len(me.vertices)
        co, no = np.empty(n * 3, 'f4'), np.empty(n * 3, 'f4')
        me.vertices.foreach_get('co', co); me.vertices.foreach_get('normal', no)
        co, no = co.reshape(-1, 3), no.reshape(-1, 3)
        idx, wt = np.zeros((n, 4), 'u1'), np.zeros((n, 4), 'f4')
        if kind[o] in ('hair', 'eye'):
            idx[:, 0], wt[:, 0] = bones.index('head'), 1
        elif o.name.startswith('band'):
            for i, c in enumerate(co):
                k = trees[0].find(c)[1]; idx[i], wt[i] = trees[1][k], trees[2][k]
        else:
            names = {g.index: bones.index(g.name) for g in o.vertex_groups if g.name in bones}
            for i, v in enumerate(me.vertices):
                g = sorted(((g.weight, names[g.group]) for g in v.groups if g.group in names), reverse=True)[:4]
                for j, (w, b) in enumerate(g):
                    idx[i, j], wt[i, j] = b, w
            if kind[o] == 'top':
                t = kdtree.KDTree(n)
                for i, c in enumerate(co):
                    t.insert(c, i)
                t.balance(); trees = (t, idx, wt)
        wt /= np.maximum(wt.sum(1, keepdims=True), 1e-6)
        if (wt.sum(1) < 0.5).any():
            raise RuntimeError(f'{o.name}: {(wt.sum(1) < 0.5).sum()} vertices follow no bone')
        tone = me.color_attributes.get('tone')
        if tone and len(tone.data) == n:
            c = np.empty(n * 4, 'f4'); tone.data.foreach_get('color', c); c = c.reshape(-1, 4)[:, :3]
        else:
            c = np.tile(look['hair']['color'] if kind[o] == 'hair' else look['flat'].get(kind[o], look['skin']), (n, 1))
        if kind[o] == 'hair' and n > 5000:  # darker towards the roots
            c = c * np.tile(np.repeat(0.45 + 0.75 * np.linspace(0, 1, 12), 2), n // 24)[:, None]
        r = np.zeros(n, [('p', '<i2', 3), ('part', 'u1'), ('x', 'u1'), ('n', 'i1', 3), ('y', 'i1'), ('c', 'u1', 3), ('z', 'u1'), ('i', 'u1', 4), ('w', 'u1', 4)])
        r['p'] = np.round(np.clip(co / 2, -1, 1) * 32767); r['part'] = PARTS.index(kind[o])
        r['n'] = np.round(no * 127); r['c'] = np.round(np.sqrt(np.clip(c, 0, 1)) * 255); r['i'] = idx; r['w'] = np.round(wt * 255)
        tri = np.empty(len(me.loop_triangles) * 3, 'i4'); me.loop_triangles.foreach_get('vertices', tri)
        V.append(r); F.append((tri + at).astype('<u4')); at += n
        e.to_mesh_clear()
    out = os.path.join(ROOT, 'people'); os.makedirs(out, exist_ok=True)
    name += '-far' if far else ''
    v, f = np.concatenate(V), np.concatenate(F)
    v['x'] = np.round(_tucked(v, f) * 255)
    with open(os.path.join(out, name + '.bin'), 'wb') as h:
        h.write(v.tobytes()); h.write(f.tobytes())
    json.dump({'vertices': len(v), 'indices': len(f), 'parts': PARTS,
               'bones': [{'name': b.name, 'parent': bones.index(b.parent.name) if b.parent else -1, 'head': [round(x, 4) for x in b.head_local]} for b in rig.data.bones]},
              open(os.path.join(out, name + '.json'), 'w'))
    print('EXPORTED', name, len(v), 'vertices', len(f) // 3, 'triangles', os.path.getsize(os.path.join(out, name + '.bin')) // 1024, 'KB', flush=True)
