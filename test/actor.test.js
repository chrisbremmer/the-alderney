import assert from 'node:assert/strict';
import test from 'node:test';
import { act, stepsAt } from '../src/engine/actor.js';
import { skeleton } from '../src/engine/poses.js';
import { createSim } from '../src/engine/sim.js';

const story = {
  people: { wren: { name: 'Wren', home: '3B' } },
  spots: { '3B': { sofa: [-1.06, -3.6, 0.06, 'seat', [[0.45, -2.95]]], plants: [-1.7, -1.6, -1.9], aisle: -1.5 } },
  tracks: { wren: [{ t: '6:00', at: '3B.sofa', do: 'read' }, { t: '6:01', at: '3B.plants', do: 'water' }, { t: '6:02', at: '3B.sofa', do: 'read' }] },
};
const sim = createSim(story);

test('the test story is sound', () => assert.deepEqual(sim.problems, []));

test('nobody jumps: position and every joint change smoothly', () => {
  // A walking foot really does swing at up to 500 degrees a second; turning on the spot is a little quicker.
  let was = act(sim, 'wren', 0), bones = skeleton(was.angles).q; const dt = 1 / 60;
  for (let t = dt; t < 150; t += dt) {
    const now = act(sim, 'wren', t), next = skeleton(now.angles).q, step = Math.hypot(...now.pos.map((v, i) => v - was.pos[i]));
    assert.ok(step < 0.035, `moved ${step.toFixed(3)} m in a frame at ${t.toFixed(2)}`);
    for (const b in next) {
      const d = (next[b].angleTo(bones[b]) * 180) / Math.PI, most = /thigh|shin|foot|toes/.test(b) ? 15 : 11;
      assert.ok(d < most, `${b} turned ${d.toFixed(1)} degrees in a frame at ${t.toFixed(2)}`);
    }
    was = now; bones = next;
  }
});

test('getting up, people let go of where they were, not of where they are going', () => {
  // Two tables of different heights: the arms must not jump to the second while still at the first
  const two = createSim({ people: story.people, spots: { '3B': { low: [-1.06, -3.6, 0.06, 'seat', [[0.45, -2.95]]], high: [-1.7, -1.6, -1.9], aisle: -1.5 } },
    tracks: { wren: [{ t: '6:00', at: '3B.low', do: 'eat', top: 0.62, seat: 0.4 }, { t: '6:00:20', at: '3B.high', do: 'busy', top: 1.05 }] } });
  let was = null;
  for (let t = 19.8; t < 20.4; t += 1 / 60) {
    const now = skeleton(act(two, 'wren', t).angles).q;
    if (was) for (const b in now) { const d = (now[b].angleTo(was[b]) * 180) / Math.PI; assert.ok(d < 11, `${b} turned ${d.toFixed(1)} degrees in a frame at ${t.toFixed(2)}`); }
    was = now;
  }
});

test('a footstep is heard when a foot lands, one at a time, and the same number both ways', () => {
  const e = sim.tracks.wren[1], count = (t) => stepsAt(sim, 'wren', t), from = e.t + e.rise, to = e.arrive - e.settle; let last = count(from + 0.01), n = 0;
  for (let t = from + 0.02; t < to - 0.01; t += 0.01) { const now = count(t); assert.ok(now === last || now === last + 1); n += now - last; last = now; }
  assert.ok(n > 4 && n < 20, `${n} steps`); assert.equal(count(from + 1), count(from + 1));
});

test('the same moment looks the same whichever way time runs', () => {
  const there = act(sim, 'wren', 62.4); act(sim, 'wren', 140); act(sim, 'wren', 3);
  assert.deepEqual(act(sim, 'wren', 62.4), there);
});

test('people walk round furniture', () => {
  for (let t = 60; t < 128; t += 0.1) {
    const p = act(sim, 'wren', t).pos; // the coffee table
    assert.ok(!(p[0] > sim.nav.place('3B.sofa').pos[0] - 0.55 && p[0] < sim.nav.place('3B.sofa').pos[0] + 1.2 && p[2] < -2.05 && p[2] > -2.75), `through the table at ${t.toFixed(1)}`);
  }
});
