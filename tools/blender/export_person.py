"""node tools/blender.mjs --limit 600 tools/blender/export_person.py wren grandmother|all [near|far]"""
import os, sys, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib, people
try:
    args = sys.argv[sys.argv.index('--') + 1:]
    cast, only = people.read_cast(), [a for a in args if a in ('near', 'far')]
    for name in cast if 'all' in args else [a for a in args if a not in only]:
        lib.reset(1)
        who = people.dress(cast[name])
        for far in [f == 'far' for f in only or ('near', 'far')]:
            people.export(who, name, far)
except Exception:
    print('FAILED\n' + traceback.format_exc(), flush=True); os._exit(1)
