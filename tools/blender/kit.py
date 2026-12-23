"""Shared parts for the rooms: the shell, front door, lamps, plants and the light from outside."""
import math, random
from lib import *

R = random.Random(3)


def shell(wall=(0.15, 0.33, 0.27), panel=(0.085, 0.2, 0.165), trim=(0.86, 0.78, 0.62), ceiling=(0.93, 0.88, 0.78), floor='herringbone_parquet', floor_tint=(0.78, 0.6, 0.45), wainscot=True, floor_size=1.5):
    """Walls, floor, ceiling and mouldings, exactly filling the opening. wainscot=False leaves plain walls. Returns the trim material."""
    wall = scanned('beige_wall_001', 1.6, tint=wall, sat=0.35, val=1.25, bump=1.2)
    panel = scanned('beige_wall_001', 1.6, tint=panel, sat=0.35, bump=0.6, rough_add=-0.25)
    trim = scanned('beige_wall_001', 1.2, tint=trim, sat=0.6, val=1.1, bump=0.5, rough_add=-0.2)
    ceil = scanned('beige_wall_001', 2.2, tint=ceiling, sat=0.4, val=1.15, bump=0.8)
    floor = scanned(floor, floor_size, tint=floor_tint, val=0.85, rough_add=0.05, bump=0.8)
    box('floor', (W, D, 0.1), (0, D / 2, -0.1), floor, 0)
    box('ceiling', (W, D, 0.1), (0, D / 2, H), ceil, 0)
    box('back', (W, 0.1, H), (0, D + 0.05, 0), wall, 0)
    for s in (-1, 1):
        box('side', (0.1, D, H), (s * (W / 2 + 0.05), D / 2, 0), wall, 0)

    def run(z, h, t, m, b=0.006):  # trim along the back and both sides
        box('trim', (W, t, h), (0, D - t / 2, z), m, b)
        for s in (-1, 1):
            box('trim', (t, D, h), (s * (W / 2 - t / 2), D / 2, z), m, b)
    if wainscot:
        run(0, 0.92, 0.012, panel, 0)
    run(0, 0.17, 0.026, trim); run(0.17, 0.02, 0.018, trim)
    if wainscot:
        run(0.9, 0.05, 0.034, trim); run(0.95, 0.018, 0.05, trim)
    run(H - 0.05, 0.05, 0.13, trim, 0.02); run(H - 0.1, 0.05, 0.08, trim, 0.02); run(H - 0.15, 0.05, 0.035, trim, 0.01)
    # Raised panels below the rail
    for x in (-2.12, -1.3, -0.48, 1.62, 2.3) if wainscot else ():
        w, z0, z1, t = (0.7 if x < 1.6 else 0.56), 0.26, 0.82, 0.022
        for dx in (-w / 2, w / 2):
            box('mould', (t, 0.014, z1 - z0), (x + dx, D - 0.018, z0), panel, 0.005)
        for z in (z0, z1 - t):
            box('mould', (w, 0.014, t), (x, D - 0.018, z), panel, 0.005)
    return trim


def door(trim, x=0.68, tint=(0.42, 0.115, 0.045)):
    """The front door, in the back wall. Everyone comes and goes by it: keep a clear path to it."""
    paint = scanned('beige_wall_001', 0.9, tint=tint, sat=0.7, val=1.1, bump=0.4, rough_add=-0.35)
    brass = material('brass', (0.72, 0.47, 0.16), 0.24, 1.0)
    for s in (-1, 1):
        box('jamb', (0.1, 0.07, 2.12), (x + s * 0.48, D - 0.035, 0), trim, 0.012)
    box('lintel', (1.16, 0.085, 0.13), (x, D - 0.042, 2.08), trim, 0.014)
    box('door', (0.86, 0.045, 2.08), (x, D - 0.03, 0), paint, 0.004)
    for z, h in ((0.16, 0.62), (0.9, 0.42), (1.42, 0.54)):
        for s in (-1, 1):
            cx = x + s * 0.2
            for dx in (-0.145, 0.145):
                box('stile', (0.02, 0.018, h), (cx + dx, D - 0.058, z), paint, 0.006)
            for dz in (0, h - 0.02):
                box('rail', (0.31, 0.018, 0.02), (cx, D - 0.058, z + dz), paint, 0.006)
            box('field', (0.23, 0.012, h - 0.09), (cx, D - 0.056, z + 0.045), paint, 0.008)
    lathe('knob', [(0, 0), (0.028, 0), (0.028, 0.006), (0.011, 0.012), (0.011, 0.035), (0.027, 0.05), (0.03, 0.065), (0.02, 0.08), (0, 0.083)], (x - 0.35, D - 0.055, 1.0), brass, 32).rotation_euler = (math.pi / 2, 0, 0)


def soil(at, r):
    lathe('soil', [(0, 0.008), (r * 0.6, 0.012), (r, 0)], at, material('soil', (0.022, 0.013, 0.008), 0.95), 24)


def potted(asset, pick, at, height, pot=0.24, turn=0.0, glaze=None):
    """A specimen in a clay pot. pot = pot diameter."""
    s = pot / 0.27
    for o in place('planter_pot_clay', at, turn, s):
        if glaze:
            o.data = o.data.copy(); o.data.materials.clear(); o.data.materials.append(glaze)
    top = 0.215 * s * 0.86
    soil((at[0], at[1], at[2] + top), pot * 0.4)
    place(asset, (at[0], at[1], at[2] + top - 0.005), turn, height=height, pick=pick)


def fairy_lights(name, pts, color, bulb=0.0075, every=0.085, strength=60, watts=0.16, group_='string'):
    wire = material('wire', (0.012, 0.03, 0.016), 0.5)
    tube(name, pts, 0.0016, wire)
    g, m = group(group_), glow('bulb ' + group_, color, strength)
    out, run = [], 0.0
    for a, b in zip(pts, pts[1:]):
        a, b = Vector(a), Vector(b)
        L = (b - a).length
        while run < L:
            out.append(a.lerp(b, run / L)); run += every
        run -= L
    for i, p in enumerate(out):
        o = lathe('bulb', [(0, -bulb * 1.7), (bulb * 0.8, -bulb), (bulb, 0), (bulb * 0.5, bulb * 1.3), (0, bulb * 1.5)], p + Vector((0, 0, -0.012)), m, 10)
        o.lightgroup = g
        o.visible_diffuse = False  # the small lamps below light the room, with far less noise
        if i % 6 == 3:
            lamp(group_ + ':pt', p + Vector((0, -0.03, -0.03)), watts * 6, color, 0.03)


def shade_material(name='shade', color=(0.86, 0.68, 0.42)):
    """Cloth that glows when lit from inside. Objects using it must have names starting with "shade"."""
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    dif, tr, mx = n.new('ShaderNodeBsdfDiffuse'), n.new('ShaderNodeBsdfTranslucent'), n.new('ShaderNodeMixShader')
    dif.inputs[0].default_value = tr.inputs[0].default_value = (*color, 1)
    mx.inputs[0].default_value = 0.55
    l.new(dif.outputs[0], mx.inputs[1]); l.new(tr.outputs[0], mx.inputs[2]); l.new(mx.outputs[0], n['Material Output'].inputs['Surface'])
    return m


def floor_lamp(group_, x, y, watts=120, k=3300, height=1.7, color=(0.86, 0.68, 0.42)):
    brass = material('stand', (0.6, 0.38, 0.13), 0.28, 1.0)
    lathe('base', [(0, 0), (0.15, 0), (0.15, 0.012), (0.03, 0.03), (0.012, 0.05), (0.011, height - 0.2)], (x, y, 0), brass, 48)
    lathe('shade', [(0.235, height - 0.3), (0.15, height)], (x, y, 0), shade_material('shade ' + group_, color), 64).modifiers.new('t', 'SOLIDIFY').thickness = 0.002
    return lamp(group_, (x, y, height - 0.16), watts, kelvin(k), 0.05)


def table_lamp(group_, at, watts=45, k=3000, height=0.46, color=(0.86, 0.68, 0.42), base=(0.1, 0.16, 0.15)):
    h = height
    lathe('lamp foot', [(0, 0), (0.06, 0), (0.075, 0.03), (0.07, h * 0.3), (0.02, h * 0.48), (0.01, h * 0.7)], at, material('lamp foot ' + group_, base, 0.25), 40)
    lathe('shade', [(0.15, h * 0.55), (0.09, h)], at, shade_material('shade ' + group_, color), 48).modifiers.new('t', 'SOLIDIFY').thickness = 0.002
    return lamp(group_, (at[0], at[1], at[2] + h * 0.76), watts, kelvin(k), 0.035)


def candle(group_, at, height=0.12, watts=2.6):
    """Not on the mains: candles stay lit in the power cut. Give each story candle its own group."""
    lathe('wax', [(0, 0), (0.011, 0), (0.011, height), (0.004, height - 0.003), (0, height - 0.004)], at, material('wax', (0.8, 0.72, 0.56), 0.4, Subsurface_Weight=0.4), 24)
    top = (at[0], at[1], at[2] + height)
    lathe('flame', [(0, 0.004), (0.005, 0.012), (0.004, 0.022), (0, 0.036)], top, glow('flame ' + group_, (1.0, 0.45, 0.12), 60), 16).lightgroup = group(group_)
    return lamp(group_, (at[0], at[1], at[2] + height + 0.035), watts, kelvin(1900), 0.012)


def outside():
    """Blue light from the street, the sky, and the group the browser keeps on in the power cut."""
    lamp('night', (0, -0.9, 1.9), 17, (0.36, 0.56, 1.0), kind='AREA', size=(5.0, 2.4), rot=(math.pi / 2 - 0.12, 0, 0)).visible_camera = False
    w = bpy.data.worlds.new('w'); bpy.context.scene.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.012, 0.02, 0.045, 1)
    w.lightgroup = group('night')
