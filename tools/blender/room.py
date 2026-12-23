"""Blender -b -P tools/blender/room.py -- 3B draft|final|check|layers|layers-final [out]"""
import importlib, os, sys, time
here = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [here, os.path.join(here, 'rooms')]
import lib
apt, mode = sys.argv[sys.argv.index('--') + 1:][:2]
out = (sys.argv[sys.argv.index('--') + 3:] or [os.path.join(lib.ROOT, f'shots/tmp/{apt}-{mode}.png')])[0]
t = time.time()
try:
    lib.reset(*{'draft': (64, (1280, 800)), 'final': (256, (1920, 1200)), 'check': (1, (960, 600)), 'layers': (48, (1280, 800)), 'layers-final': (256, (1920, 1200))}[mode])
    importlib.import_module(f'r{apt}').build()
    s = lib.bpy.context.scene
    dg = lib.bpy.context.evaluated_depsgraph_get()
    tris = sum(len(i.object.data.polygons) for i in dg.object_instances if i.object.type == 'MESH')
    lib.print('BUILT', apt, len(s.objects), 'objects', tris, 'faces', 'lights:', lib.GROUPS, f'{time.time() - t:.1f}s')
    if mode.startswith('layers'):
        lib.layers(os.path.join(lib.ROOT, 'rooms', apt))
    elif mode != 'check':
        lib.render(out)
except Exception:
    import traceback
    lib.print('FAILED\n' + traceback.format_exc()); os._exit(1)
