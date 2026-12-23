"""Blender -b -P tools/blender/room.py -- 3B draft|close|final|check|layers|layers-final [out]"""
import importlib, os, sys, time
here = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [here, os.path.join(here, 'rooms')]
import lib
apt, mode = sys.argv[sys.argv.index('--') + 1:][:2]
out = (sys.argv[sys.argv.index('--') + 3:] or [os.path.join(lib.ROOT, f'shots/tmp/{apt}-{mode}.png')])[0]
t = time.time()
try:
    lib.reset(*{'draft': (64, (1280, 800)), 'close': (64, (1000, 800)), 'final': (256, (1920, 1200)), 'check': (1, (960, 600)), 'lamps': (1, (960, 600)), 'spots': (1, (960, 600)), 'layers': (48, (1280, 800)), 'layers-final': (256, (1920, 1200)), 'street-layers': (96, (2560, 1600)), 'street-tall': (96, (1200, 2400))}[mode])
    room = importlib.import_module(f'r{apt}')
    # Stills include the people; layers are the empty set they move around in
    room.build(**({'cast': False} if mode in ('lamps', 'spots', 'layers', 'layers-final', 'street-layers', 'street-tall') else {}))
    s = lib.bpy.context.scene
    dg = lib.bpy.context.evaluated_depsgraph_get()
    tris = sum(len(i.object.data.polygons) for i in dg.object_instances if i.object.type == 'MESH')
    lib.print('BUILT', apt, len(s.objects), 'objects', tris, 'faces', 'lights:', lib.GROUPS, f'{time.time() - t:.1f}s')
    folder = os.path.join(lib.ROOT, 'rooms', apt)
    if mode == 'spots':
        import walk
        bad = walk.check(apt)
        lib.print('\n'.join(['SPOTS FAILED'] + bad) if bad else 'SPOTS OK')
        os._exit(1 if bad else 0)
    if mode.startswith('street-'):
        if mode == 'street-tall':
            s.camera.data.sensor_fit, s.camera.data.lens = 'HORIZONTAL', room.CAMERA['lens'] * 1.92
        lib.layers(folder + ('-tall' if mode == 'street-tall' else ''), *room.DEPTH)
    if mode == 'lamps' or mode.startswith('layers'):
        lib.lamps(folder)
    if mode.startswith('layers'):
        lib.layers(folder)
    elif mode == 'close':
        lib.camera((-0.55, 0.6, 1.35), (-0.95, 3.5, 0.78), 48, 2.8)
        lib.render(out)
    elif mode not in ('check', 'lamps') and not mode.startswith('street-'):
        lib.render(out)
except Exception:
    import traceback
    lib.print('FAILED\n' + traceback.format_exc()); os._exit(1)
