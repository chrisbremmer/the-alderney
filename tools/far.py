"""Small copies of each room for the street view: python3 tools/far.py 3B 6C ..."""
import json, os, shutil, sys
from PIL import Image
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../rooms')
for r in sys.argv[1:]:
    d = os.path.join(root, r); out = os.path.join(d, 'far'); os.makedirs(out, exist_ok=True)
    info = json.load(open(os.path.join(d, 'room.json'))); size = (448, 280); info['size'] = size
    for n in [*info['layers'], 'albedo']:
        p = os.path.join(d, n + '.webp')
        if os.path.exists(p):
            Image.open(p).convert('RGB').resize(size, Image.LANCZOS).save(os.path.join(out, n + '.webp'), quality=82, method=6)
    Image.open(os.path.join(d, 'depth.png')).convert('RGB').resize(size, Image.NEAREST).save(os.path.join(out, 'depth.png'), optimize=True)
    json.dump(info, open(os.path.join(out, 'room.json'), 'w'))
    for f in ('lamps.json', 'reach.bin'):
        shutil.copy(os.path.join(d, f), out)
    print(r, sum(os.path.getsize(os.path.join(out, f)) for f in os.listdir(out)) // 1024, 'KB')
