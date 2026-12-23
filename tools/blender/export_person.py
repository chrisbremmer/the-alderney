"""node tools/blender.mjs tools/blender/export_person.py wren"""
import os, sys, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib, people
try:
    for name in sys.argv[sys.argv.index('--') + 1:]:
        lib.reset(1)
        people.export(getattr(people, name)(), name)
except Exception:
    print('FAILED\n' + traceback.format_exc(), flush=True); os._exit(1)
