"""A still of some of the cast, side by side:
node tools/blender.mjs --limit 300 tools/blender/person_test.py out.png stand|read|rest full|face wren grandmother ..."""
import os, sys, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib, people
from lib import *
out, how, frame, *names = sys.argv[sys.argv.index('--') + 1:]
try:
    close = frame == 'face'; gap = 0.5 if close else 0.85
    lib.reset(48, (420 * len(names), 520 if close else 900))
    cast = people.read_cast()
    for i, name in enumerate(names):
        x = (i - (len(names) - 1) / 2) * gap
        _, parts = people.person(cast[name], how, at=(x, 0, 0 if not close else 1.62 - cast[name]['height']))
        if how == 'read':
            box('seat', (0.8, 0.7, 0.42), (x, 0.24, 0), scanned('cotton_jersey', 0.5), 0.04)
        lib.print('PERSON', name, sum(len(o.data.polygons) for o in parts), 'faces')
    wide = gap * len(names)
    box('floor', (wide + 6, 6, 0.1), (0, 0, -0.1), scanned('herringbone_parquet', 1.5, val=0.8), 0)
    box('wall', (wide + 6, 0.1, 3), (0, 1.4, 0), scanned('beige_wall_001', 1.6, tint=(0.15, 0.33, 0.27), sat=0.35), 0)
    for x in range(0, len(names), 3):
        x = (x - (len(names) - 1) / 2) * gap
        lamp('key', (x - 1, -1.9, 2.0), 90, kelvin(3400), 0.16); lamp('rim', (x + 1.3, 1.0, 2.2), 40, kelvin(3000), 0.12)
    lamp('fill', (wide / 2 + 1, -3.4, 1.9), 60, (0.45, 0.62, 1.0), 0.6)
    look = 1.5 if close else 0.86
    camera((0, -7, look + 0.1), (0, 0, look), 36 * 7 / wide)
    lib.render(out)
except Exception:
    lib.print('FAILED\n' + traceback.format_exc()); os._exit(1)
