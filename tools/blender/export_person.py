"""node tools/blender.mjs tools/blender/export_person.py wren [near|far]"""
import os, sys, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib, people
try:
    args = sys.argv[sys.argv.index('--') + 1:]
    only = [a for a in args if a in ('near', 'far')]
    for name in [a for a in args if a not in only]:
        for far in [f == 'far' for f in only or ('near', 'far')]:
            lib.reset(1)
            people.export(getattr(people, name)(), name, far=far)
except Exception:
    print('FAILED\n' + traceback.format_exc(), flush=True); os._exit(1)
