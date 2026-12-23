# The Alderney

Christmas Eve. The power fails for a moment, and when the lights come back a
violin is gone.

A living apartment building that you watch from across the street, in the
browser. Run the night backwards and forwards, lean into any lit window, pin
what you see, and work out who took it.

**Status:** in progress. The street, the power cut, the rewind and the first
apartment run in the browser. The other apartments, the sound and the final
story are being built.

**Spoilers:** the written solution is not kept in this repository, and the
ending ships locked with its own answer. The rest of the night is in the
story data, so to play it fair, don't read the source or the commit diffs.

## How it works

- Rooms and the street are modelled and path traced in Blender, one picture per
  group of lights. The browser mixes those pictures, so each lamp can be
  switched and the power can fail.
- People are real 3D figures, lit by the lamps around them.
- The whole night is a function of the time on the clock, so it plays the same
  in both directions.

## Run it

    npm install
    npm test                       # quick tests
    npm run test:browser           # in a real browser
    node tools/serve.mjs 4173 dev  # play the stand-in story

`docs/ROOMS.md` explains how an apartment is built. Furniture and textures are
CC0 assets from [Poly Haven](https://polyhaven.com).
