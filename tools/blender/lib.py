"""Shared Blender helpers for building one apartment.

Units are metres. x runs along the street, y goes INTO the building (the window
wall is y = 0), z is up. `at` is always the base centre of whatever is placed.
"""
import functools, glob, math, os, random
import bpy
from mathutils import Euler, Matrix, Vector

print = functools.partial(print, flush=True)
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
STORE = os.path.join(ROOT, '.local/assets')
W, D, H = 5.2, 4.4, 2.9
GROUPS = []


def use_gpu():
    """GPU choice is a preference, not part of a saved scene, so set it in every session."""
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'METAL'
    if not any(d.use for d in prefs.devices):
        raise RuntimeError('No GPU found; a CPU render here would take many minutes')


def reset(samples=160, size=(1600, 1000)):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    use_gpu()
    s.render.engine = 'CYCLES'
    s.cycles.device = 'GPU'
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = True
    s.cycles.adaptive_threshold = 0.02
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 10
    s.cycles.diffuse_bounces = 5
    s.cycles.transparent_max_bounces = 24
    s.cycles.sample_clamp_indirect = 6
    s.render.resolution_x, s.render.resolution_y = size
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = 'AgX - Medium High Contrast'
    s.view_settings.exposure = 0.9
    GROUPS.clear()
    return s


def link(o):
    bpy.context.scene.collection.objects.link(o)
    return o


# --- materials ---------------------------------------------------------------
def material(name, color=(0.5, 0.5, 0.5), rough=0.5, metal=0.0, **more):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    for k, v in more.items():
        p.inputs[k.replace('_', ' ')].default_value = v
    return m


def scanned(tex, size=1.0, tint=None, tint_amount=1.0, sat=1.0, val=1.0, bump=1.0, rough_add=0.0, turn=0.0, sheen=0.0):
    """A scanned surface, box-projected so any mesh can wear it. size = metres per repeat."""
    d = os.path.join(STORE, 'textures', tex, 'textures')

    def find(*keys):
        for k in keys:
            hit = [f for f in sorted(glob.glob(d + '/*')) if k in os.path.basename(f).lower()]
            if hit:
                return hit[0]

    m = bpy.data.materials.new(tex)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    p = n['Principled BSDF']
    co, mp = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (1 / size,) * 3
    mp.inputs['Rotation'].default_value = (0, 0, turn)
    l.new(co.outputs['Object'], mp.inputs['Vector'])

    def image(path, data):
        t = n.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(path, check_existing=True)
        if data:
            t.image.colorspace_settings.name = 'Non-Color'
        t.projection, t.projection_blend = 'BOX', 0.15
        l.new(mp.outputs['Vector'], t.inputs['Vector'])
        return t

    diff = find('_diff', '_col', '_albedo')
    if not diff:
        raise FileNotFoundError(f'{tex}: no colour map in {d}')
    hsv = n.new('ShaderNodeHueSaturation')
    hsv.inputs['Saturation'].default_value, hsv.inputs['Value'].default_value = sat, val
    l.new(image(diff, False).outputs['Color'], hsv.inputs['Color'])
    out = hsv.outputs['Color']
    if tint:
        mix = n.new('ShaderNodeMix')
        mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
        mix.inputs['Factor'].default_value = tint_amount
        l.new(out, mix.inputs['A'])
        mix.inputs['B'].default_value = (*tint, 1)
        out = mix.outputs['Result']
    l.new(out, p.inputs['Base Color'])
    arm, rough = find('_arm'), find('_rough')
    if arm or rough:
        t = image(arm or rough, True)
        src = t.outputs['Color']
        if arm:
            sep = n.new('ShaderNodeSeparateColor')
            l.new(src, sep.inputs['Color'])
            src = sep.outputs['Green']
        add = n.new('ShaderNodeMath')
        add.use_clamp = True
        add.inputs[1].default_value = rough_add
        l.new(src, add.inputs[0])
        l.new(add.outputs['Value'], p.inputs['Roughness'])
    nor = find('_nor_gl', '_nor')
    if nor:
        # Box projection has no tangents, so use the normal map's detail as height.
        t, b = image(nor, True), n.new('ShaderNodeBump')
        b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = 0.35 * bump, 0.004
        l.new(t.outputs['Color'], b.inputs['Height'])
        l.new(b.outputs['Normal'], p.inputs['Normal'])
    if sheen:
        p.inputs['Sheen Weight'].default_value = sheen
    return m


# --- meshes ------------------------------------------------------------------
def mesh(name, verts, faces, mat, smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    o = link(bpy.data.objects.new(name, me))
    if mat:
        me.materials.append(mat)
    if smooth:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    return o


def box(name, size, at, mat, bevel=0.004, rot=(0, 0, 0)):
    w, d, h = (v / 2 for v in size)
    v = [(x * w, y * d, z * h + h) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
    o = mesh(name, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat)
    o.location, o.rotation_euler = at, rot
    if bevel:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width, b.segments, b.harden_normals = bevel, 3, True
    return o


def lathe(name, profile, at, mat, sides=64):
    v, f, n = [], [], len(profile)
    for i in range(sides):
        a = 2 * math.pi * i / sides
        v += [(r * math.cos(a), r * math.sin(a), z) for r, z in profile]
    for i in range(sides):
        j = (i + 1) % sides
        f += [(i * n + k, j * n + k, j * n + k + 1, i * n + k + 1) for k in range(n - 1)]
    o = mesh(name, v, f, mat, True)
    o.location = at
    return o


def tube(name, pts, r, mat):
    c = bpy.data.curves.new(name, 'CURVE')
    c.dimensions, c.bevel_depth, c.bevel_resolution, c.resolution_u = '3D', r, 4, 12
    s = c.splines.new('BEZIER')
    s.bezier_points.add(len(pts) - 1)
    for p, q in zip(s.bezier_points, pts):
        p.co, p.handle_left_type, p.handle_right_type = q, 'AUTO', 'AUTO'
    c.materials.append(mat)
    return link(bpy.data.objects.new(name, c))


def curtain(name, wall_x, width, y, top, bottom, mat, folds=8, tie=None, seed=1):
    """Hangs from the wall at wall_x towards the room. tie = height where a tie-back gathers it."""
    r, side = random.Random(seed), -1 if wall_x > 0 else 1
    nx, nz, v, f = folds * 16, 90, [], []
    amp = [r.uniform(0.65, 1.25) for _ in range(folds + 2)]
    for j in range(nz + 1):
        z = top + (bottom - top) * j / nz
        k = j / nz
        pinch = math.exp(-((z - tie) / (0.5 if z > tie else 0.34)) ** 2) if tie else 0
        w = width * (1 - 0.66 * pinch)
        for i in range(nx + 1):
            u = i / nx
            q = u * folds
            a = amp[int(q)] * (1 - q % 1) + amp[int(q) + 1] * (q % 1)
            wave = math.sin(2 * math.pi * (q + 0.12 * math.sin(k * 5 + seed + u * 3)))
            sag = 0.05 * math.sin(math.pi * u) * (1 - pinch) * k
            v.append((wall_x + side * (w * u + 0.012 * wave * k), y + a * (0.038 + 0.016 * k) * (1 - 0.35 * pinch) * wave + sag, z))
    for j in range(nz):
        for i in range(nx):
            q = j * (nx + 1) + i
            f.append((q, q + 1, q + nx + 2, q + nx + 1))
    o = mesh(name, v, f, mat, True)
    o.modifiers.new('thick', 'SOLIDIFY').thickness = 0.004
    return o


def painted(name, w, h, draw, rough=0.9, weave=None):
    """A flat surface with its own picture. draw(x, y, np) takes 0-1 grids and returns r, g, b (linear)."""
    import numpy as np
    nx, ny = 1200, max(8, int(1200 * h / w))
    x, y = np.meshgrid((np.arange(nx) + 0.5) / nx, (np.arange(ny) + 0.5) / ny)
    img = bpy.data.images.new(name, nx, ny, float_buffer=True)
    img.colorspace_settings.name = 'Linear Rec.709'
    img.pixels.foreach_set(np.dstack([*draw(x, y, np), np.ones_like(x)]).astype('f4').ravel())
    img.pack()
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    p, t, co, mp = n['Principled BSDF'], n.new('ShaderNodeTexImage'), n.new('ShaderNodeTexCoord'), n.new('ShaderNodeMapping')
    t.image, t.extension = img, 'EXTEND'
    l.new(co.outputs['Generated'], mp.inputs['Vector']); l.new(mp.outputs['Vector'], t.inputs['Vector'])
    l.new(t.outputs['Color'], p.inputs['Base Color'])
    p.inputs['Roughness'].default_value = rough
    if weave:
        no, b = n.new('ShaderNodeTexNoise'), n.new('ShaderNodeBump')
        no.inputs['Scale'].default_value, no.inputs['Detail'].default_value = weave, 4
        b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = 0.9, 0.006
        l.new(co.outputs['Object'], no.inputs['Vector']); l.new(no.outputs[0], b.inputs['Height']); l.new(b.outputs['Normal'], p.inputs['Normal'])
        p.inputs['Sheen Weight'].default_value = 0.4
    return m, mp


# --- downloaded models ---------------------------------------------------------
_library = {}


def _load(asset):
    if asset in _library:
        return _library[asset]
    path = glob.glob(os.path.join(STORE, 'models', asset, '*.gltf'))
    if not path:
        raise FileNotFoundError(f'{asset} is not in {STORE}; add it to the manifest and run tools/assets.mjs')
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path[0])
    bpy.context.view_layer.update()
    objs = [o for o in bpy.data.objects if o not in before]
    parts = [(o.name.split('.')[0], o.data, o.matrix_world.copy()) for o in objs if o.type == 'MESH']
    for o in objs:
        bpy.data.objects.remove(o)
    _library[asset] = parts
    return parts


def place(asset, at=(0, 0, 0), turn=0.0, scale=1.0, height=None, pick=None, tilt=(0, 0), drop=0.0):
    """Stand a model at `at`. pick = index or list of indexes into its parts (plants come as several specimens)."""
    parts = _load(asset)
    if pick is not None:
        parts = [parts[i] for i in ([pick] if isinstance(pick, int) else pick)]
    pts = [m @ Vector(c) for _, me, m in parts for c in _corners(me)]
    lo = Vector([min(p[i] for p in pts) for i in range(3)])
    hi = Vector([max(p[i] for p in pts) for i in range(3)])
    if height:
        scale = height / (hi.z - lo.z)
    base = Matrix.Translation((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))
    world = Matrix.Translation((at[0], at[1], at[2] - drop)) @ Euler((tilt[0], tilt[1], turn)).to_matrix().to_4x4() @ Matrix.Scale(scale, 4) @ base
    out = []
    for name, me, m in parts:
        o = link(bpy.data.objects.new(f'{asset}:{name}', me))
        o.matrix_world = world @ m
        out.append(o)
    return out


def _corners(me):
    xs = [v.co for v in me.vertices]
    lo = [min(c[i] for c in xs) for i in range(3)]
    hi = [max(c[i] for c in xs) for i in range(3)]
    return [(x, y, z) for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]


def describe(asset):
    for i, (name, me, m) in enumerate(_load(asset)):
        pts = [m @ Vector(c) for c in _corners(me)]
        print('PART', asset, i, name, [round(max(p[k] for p in pts) - min(p[k] for p in pts), 2) for k in range(3)], [x.name for x in me.materials])


# --- light ---------------------------------------------------------------------
def group(name):
    if name not in GROUPS:
        bpy.context.view_layer.lightgroups.add(name=name)
        GROUPS.append(name)
    return name


def kelvin(k):
    t = k / 100
    r = 255 if t <= 66 else 329.7 * (t - 60) ** -0.1332
    g = 99.47 * math.log(t) - 161.12 if t <= 66 else 288.12 * (t - 60) ** -0.0755
    b = 255 if t >= 66 else (0 if t <= 19 else 138.52 * math.log(t - 10) - 305.04)
    return tuple((max(0, min(255, c)) / 255) ** 2.2 for c in (r, g, b))


def lamp(name, at, watts, color, radius=0.04, kind='POINT', size=None, rot=(0, 0, 0), spot=None):
    d = bpy.data.lights.new(name, kind)
    d.energy, d.color = watts, color
    if kind == 'AREA':
        d.shape, d.size, d.size_y = 'RECTANGLE', size[0], size[1]
    else:
        d.shadow_soft_size = radius
    if spot:
        d.spot_size, d.spot_blend = spot
    o = link(bpy.data.objects.new(name, d))
    o.location, o.rotation_euler, o.lightgroup = at, rot, group(name.split(':')[0])
    return o


def glow(name, color, strength):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (0, 0, 0, 1)
    p.inputs['Emission Color'].default_value = (*color, 1)
    p.inputs['Emission Strength'].default_value = strength
    return m


def camera(at, look, lens=35, fstop=None, focus=None):
    c = bpy.data.cameras.new('cam')
    c.lens = lens
    o = link(bpy.data.objects.new('cam', c))
    o.location = at
    o.rotation_euler = (Vector(look) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    if fstop:
        c.dof.use_dof, c.dof.aperture_fstop = True, fstop
        c.dof.focus_distance = focus or (Vector(look) - Vector(at)).length
    bpy.context.scene.camera = o
    return o


def render(path):
    import time
    s = bpy.context.scene
    s.render.filepath = path
    t = time.time()
    bpy.ops.render.render(write_still=True)
    print('RENDERED', path, f'{time.time() - t:.1f}s')


def layers(folder, near=0.5, far=12.0):
    """Render every light group on its own, plus depth, for relighting in the browser.
    A pixel is (value ** 2) * scale in linear light, which keeps shadow detail in 8 bits."""
    import json, time
    import numpy as np
    os.makedirs(folder, exist_ok=True)
    s, scale = bpy.context.scene, {}
    w, h = s.render.resolution_x, s.render.resolution_y
    s.render.image_settings.file_format, s.render.image_settings.color_mode, s.render.image_settings.color_depth = 'OPEN_EXR', 'RGB', '16'
    s.render.use_persistent_data = True
    lights = [o for o in s.objects if o.type == 'LIGHT']
    glows = {}
    for o in s.objects:
        if o.type == 'MESH' and o.lightgroup:
            for m in o.data.materials:
                e = m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength']
                # The same bulb material may serve two groups only if they share a switch.
                assert glows.setdefault(m.name, (o.lightgroup, e, e.default_value))[0] == o.lightgroup, m.name
    sky = s.world.node_tree.nodes['Background'].inputs[1]
    sky_on = sky.default_value

    def shoot(name):
        tmp = os.path.join(folder, name + '.exr')
        s.render.filepath = tmp
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(tmp)
        a = np.empty(w * h * img.channels, 'f4')
        img.pixels.foreach_get(a)
        bpy.data.images.remove(img)
        os.remove(tmp)
        return a.reshape(h, w, -1)[..., :3]

    def save(name, rgb, quality):
        img = bpy.data.images.new(name, w, h)
        img.colorspace_settings.name = 'Non-Color'
        img.pixels.foreach_set(np.dstack([rgb, np.ones((h, w))]).astype('f4').ravel())
        img.filepath_raw = os.path.join(folder, name + ('.webp' if quality else '.png'))
        img.file_format = 'WEBP' if quality else 'PNG'
        img.save(quality=quality or 90)
        bpy.data.images.remove(img)

    for g in GROUPS:
        t = time.time()
        for o in lights:
            o.hide_render = o.lightgroup != g
        for owner, e, on in glows.values():
            e.default_value = on if owner == g else 0
        sky.default_value = sky_on if s.world.lightgroup == g else 0
        a = np.maximum(shoot(g), 0)
        scale[g] = float(max(np.percentile(a, 99.9), 0.05)) * 1.5
        save(g, np.sqrt(np.minimum(a / scale[g], 1)), 92)
        print('LAYER', g, f'{time.time() - t:.1f}s', 'scale', round(scale[g], 2), os.path.getsize(os.path.join(folder, g + '.webp')) // 1024, 'KB')

    # Plain surface colours, lit by nothing, so a torch or candle can light the room live
    for o in lights:
        o.hide_render = True
    sky.default_value = 0
    for mt in bpy.data.materials:
        if not mt.use_nodes:
            continue
        n, l = mt.node_tree.nodes, mt.node_tree.links
        out = next((x for x in n if x.type == 'OUTPUT_MATERIAL'), None)
        if not out or mt.name.startswith('pane'):
            continue
        em, pr = n.new('ShaderNodeEmission'), next((x for x in n if x.type == 'BSDF_PRINCIPLED'), None)
        em.inputs[0].default_value = (0.5, 0.5, 0.5, 1)
        if pr:
            b = pr.inputs['Base Color']
            if b.is_linked:
                l.new(b.links[0].from_socket, em.inputs[0])
            else:
                em.inputs[0].default_value = b.default_value
            a = pr.inputs['Alpha']
            if a.is_linked:  # cut-out leaves stay cut out
                tr, mx = n.new('ShaderNodeBsdfTransparent'), n.new('ShaderNodeMixShader')
                l.new(a.links[0].from_socket, mx.inputs[0]); l.new(tr.outputs[0], mx.inputs[1]); l.new(em.outputs[0], mx.inputs[2]); l.new(mx.outputs[0], out.inputs['Surface'])
                continue
        l.new(em.outputs[0], out.inputs['Surface'])
    keep = s.cycles.samples; s.cycles.samples = 16
    save('albedo', np.sqrt(np.clip(shoot('albedo'), 0, 1)), 90)
    s.cycles.samples = keep

    # Depth: distance along the view axis, 16 bits split over red and green
    m = bpy.data.materials.new('depth')
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    cd, em = n.new('ShaderNodeCameraData'), n.new('ShaderNodeEmission')
    l.new(cd.outputs['View Z Depth'], em.inputs['Color'])
    l.new(em.outputs[0], n['Material Output'].inputs['Surface'])
    bpy.context.view_layer.material_override = m
    s.cycles.samples, s.cycles.use_denoising, s.cycles.use_adaptive_sampling, s.cycles.filter_width = 1, False, False, 0.01
    for o in s.objects:  # people stand behind glass, so glass has no depth of its own
        if o.type == 'MESH' and any(m and m.name.startswith('pane') for m in o.data.materials):
            o.hide_render = True
    d = shoot('depth')[..., 0]
    q = np.round(np.clip((d - near) / (far - near), 0, 1) * 65535)
    q[d <= 0] = 65535
    save('depth', np.dstack([np.floor(q / 256) / 255, (q % 256) / 255, np.zeros_like(q)]), None)
    cam = s.camera
    f = cam.data.lens / cam.data.sensor_width * 2
    json.dump({'size': [w, h], 'albedo': True, 'layers': scale, 'depth': [near, far], 'camera': {'at': list(cam.location), 'matrix': [list(r) for r in cam.matrix_world], 'fx': f, 'fy': f * w / h}},
              open(os.path.join(folder, 'room.json'), 'w'), indent=1)
    print('LAYERS DONE', folder)


def lamps(folder):
    """Where each light is, so people in the browser are lit by the same lamps as the room."""
    import json
    out = {}
    for o in bpy.context.scene.objects:
        if o.type == 'LIGHT':
            out.setdefault(o.lightgroup, []).append((list(o.matrix_world.translation), o.data.energy, list(o.data.color), o.data.type))
    merged = []
    for g, ls in out.items():
        ls.sort(key=lambda l: l[0][0])
        n = min(2, len(ls)) if len(ls) > 2 else len(ls)  # strings of tiny bulbs become two soft lights
        for k in range(n):
            c = ls[k * len(ls) // n:(k + 1) * len(ls) // n]
            w = sum(l[1] for l in c)
            merged.append({'group': g, 'at': [round(sum(l[0][i] * l[1] for l in c) / w, 3) for i in range(3)], 'watts': round(w, 2), 'color': [round(v, 3) for v in c[0][2]], 'kind': c[0][3]})
    os.makedirs(folder, exist_ok=True)
    reach(folder, merged, out)
    json.dump(merged, open(os.path.join(folder, 'lamps.json'), 'w'), indent=1)
    print('LAMPS', len(merged))


REACH = dict(low=(-2.6, 0.0, 0.0), high=(2.6, 4.4, 2.9), cells=(20, 16, 10))


def reach(folder, merged, sources):
    """How much of each lamp gets to every part of the room, past shades and furniture.
    One byte per lamp per cell, x fastest, so moving people pick up the right light."""
    import numpy as np
    from mathutils import Vector
    s, dg = bpy.context.scene, bpy.context.evaluated_depsgraph_get()
    lo, hi, (nx, ny, nz) = REACH['low'], REACH['high'], REACH['cells']
    rng = np.random.default_rng(4)
    data = np.zeros((len(merged), nz, ny, nx), 'f4')
    for k, m in enumerate(merged):
        near = sorted(sources[m['group']], key=lambda l: (Vector(l[0]) - Vector(m['at'])).length)[:max(1, len(sources[m['group']]) // 2)]
        for c in np.ndindex(nz, ny, nx):
            got, rays = 0.0, 10
            for r in range(rays):
                src = Vector(near[r % len(near)][0]) + Vector(rng.normal(0, 0.035, 3))
                p = Vector([lo[i] + (hi[i] - lo[i]) * (c[2 - i] + rng.random()) / (nx, ny, nz)[i] for i in range(3)])
                d = p - src; left = d.length; d.normalize(); lit = 1.0
                for _ in range(7):
                    hit, at, _, _, o, _ = s.ray_cast(dg, src, d, distance=max(left - 0.02, 0.001))
                    if not hit:
                        break
                    if o.name.startswith('shade'):
                        lit *= 0.55  # cloth shades glow through, and are two layers thick
                    elif not o.lightgroup:
                        lit = 0.0
                        break
                    left -= (at - src).length + 0.002; src = at + d * 0.002
                got += lit / rays
            data[k][c] = got
    # Soften, as real lamps have size and light spills round edges
    for ax in (1, 2, 3):
        a = np.pad(data, [(1, 1) if i == ax else (0, 0) for i in range(4)], 'edge')
        cut = lambda i: tuple(slice(i, i + data.shape[ax]) if j == ax else slice(None) for j in range(4))
        data = (a[cut(0)] + 2 * a[cut(1)] + a[cut(2)]) / 4
    open(os.path.join(folder, 'reach.bin'), 'wb').write(np.round(data * 255).astype('u1').tobytes())
    print('REACH', [round(float(d.mean()), 2) for d in data], flush=True)
