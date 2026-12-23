# Building a room

Each lit apartment is one file, `tools/blender/rooms/r<ID>.py`, with `CAMERA` and `build(cast=True)`.
`r3B.py` is the standard to beat. Look at `shots/3B-reader.png` before you start.

**Space.** x runs left to right (-2.6 to 2.6), y goes away from the viewer (0 is the window, 4.4 the back
wall), z is up (0 to 2.9). The viewer stands outside at about `(0.25, -4.7, 1.62)`. Keep `CAMERA` there or
within 0.4 m, lens 33, so every room fits its window. The window opening shows x ±2.2 and z 0.28 to 2.68
from the street, so nothing that matters may hide in the outer 0.4 m or behind the curtains.

**Shared parts** are in `tools/blender/kit.py` (shell, door, potted, fairy_lights, floor_lamp, table_lamp,
candle, outside) and `tools/blender/lib.py` (box, lathe, tube, mesh, curtain, painted, scanned, material,
place, lamp, glow). `place(asset, at, turn, scale)` stands a downloaded model in the room.

**Assets** must be CC0 models or textures from Poly Haven only. List them in `assets/<ID>.json` in the
format of `assets/3B.json`, then run `node tools/assets.mjs assets/<ID>.json`. Get nothing from anywhere else.

**Light.** Every switchable light is one group, and its name is the light's id in the story. At most five
groups besides `night`, at most eight lamps in all (strings of bulbs count as two). Rooms are lit by what is in
them: each needs its own mix of colour, height and brightness, with real darkness somewhere. Candles use
`candle()` and stay lit in the power cut. Always call `outside()`.

**People** are added live, never baked in. Keep every spot in the story clear, leave an `aisle` (a line of
constant y where someone can walk across the room) and a clear way to the front door at `x = 0.68`, or set
`doorX`. Return the spots in `rooms/<ID>/spots.json`, in the room's own coordinates with **z = -y**:
`{ "doorX": 0.68, "aisle": -1.9, "sofa": [x, -y, facing, "seat", [[x, -y]]] }`. Facing 0 looks at the window,
pi/2 looks right (+x), pi looks at the back wall. Seats are 0.42 m high and the point is where the hips rest.
The last list holds points to walk through between the spot and the aisle.

**Commands**

    node tools/blender.mjs --limit 60 tools/blender/room.py <ID> check     # does it build?
    node tools/blender.mjs --limit 90 tools/blender/room.py <ID> spots     # can people walk to every spot?
    node tools/blender.mjs --limit 100 tools/blender/room.py <ID> draft    # shots/tmp/<ID>-draft.png
    node tools/blender.mjs --limit 900 tools/blender/room.py <ID> layers   # the browser's version

**What good looks like.** You can tell who lives here with nobody in it. Things are used, stacked, half
finished, repaired. Nothing is centred or evenly spaced unless its owner would do that. Materials differ:
wool, enamel, brass, paper, worn wood. From across the street the room still reads as one clear picture.
