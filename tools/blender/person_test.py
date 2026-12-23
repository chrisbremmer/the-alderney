"""Blender -b -P tools/blender/person_test.py -- out_prefix build|full|face [pose]
build dresses the person and saves them; full and face only take pictures."""
import os, sys, time, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib, bpy
from lib import *
import people
t = time.time()
out, what = sys.argv[sys.argv.index('--') + 1:][:2]
try:
    if what != 'build':
        import bpy
        bpy.ops.wm.open_mainfile(filepath=out + '.blend')
        s = bpy.context.scene
        lib.use_gpu()
        if what == 'full':
            camera((0.9, -4.0, 1.25), (0, -0.05, 0.83), 70)
        else:
            s.render.resolution_x, s.render.resolution_y = 700, 700
            head = Vector(next(o for o in s.objects if o.name.startswith('rig')).pose.bones['head'].center)
            camera(head + Vector((0.32, -1.45, 0.02)), head, 85)
        lib.render(f'{out}-{what}.png')
        os._exit(0)
    s = lib.reset(64, (620, 900))
    look = people.wren()
    how = sys.argv[-1]
    rig, parts = people.person(look, how)
    lib.print('PERSON', f'{time.time() - t:.1f}s', {o.name: len(o.data.polygons) for o in parts})
    box('floor', (6, 6, 0.1), (0, 0, -0.1), scanned('herringbone_parquet', 1.5, val=0.8), 0)
    if how == 'read':
        box('seat', (1.4, 0.7, 0.42), (0, 0.24, 0), scanned('cotton_jersey', 0.5), 0.04)
    box('wall', (6, 0.1, 3), (0, 1.4, 0), scanned('beige_wall_001', 1.6, tint=(0.15, 0.33, 0.27), sat=0.35), 0)
    lamp('key', (-1.7, -1.6, 1.75), 110, kelvin(3400), 0.16); lamp('fill', (1.8, -2.4, 1.9), 26, (0.45, 0.62, 1.0), 0.5); lamp('rim', (1.3, 1.0, 2.2), 45, kelvin(3000), 0.12)
    bpy.ops.wm.save_as_mainfile(filepath=out + '.blend')
    lib.print('SAVED')
except Exception:
    lib.print('FAILED\n' + traceback.format_exc()); os._exit(1)
