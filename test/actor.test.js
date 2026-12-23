import assert from 'node:assert/strict';
import test from 'node:test';
import { act } from '../src/engine/actor.js';
import { createSim } from '../src/engine/sim.js';

const story = {
  people: { wren: { name: 'Wren', home: '3B' } },
  spots: { '3B': { sofa: [-1.06, -3.6, 0.06, 'seat', [[0.45, -2.95]]], plants: [-1.7, -1.6, -1.9], aisle: -1.9 } },
  tracks: { wren: [{ t: '6:00', at: '3B.sofa', do: 'read' }, { t: '6:01', at: '3B.plants', do: 'water' }, { t: '6:02', at: '3B.sofa', do: 'read' }] },
};
const sim = createSim(story);

test('the test story is sound', () => assert.deepEqual(sim.problems, []));

test('nobody jumps: position and every joint change smoothly', () => {
  let was = act(sim, 'wren', 0);
  for (let t = 1 / 30; t < 150; t += 1 / 30) {
    const now = act(sim, 'wren', t);
    const step = Math.hypot(...now.pos.map((v, i) => v - was.pos[i]));
    assert.ok(step < 0.07, `moved ${step.toFixed(3)} m in a frame at ${t.toFixed(2)}`);
    for (const b of new Set([...Object.keys(now.angles), ...Object.keys(was.angles)])) {
      if (b === 'root') continue;
      for (let i = 0; i < 3; i++) {
        const d = Math.abs((now.angles[b]?.[i] ?? 0) - (was.angles[b]?.[i] ?? 0));
        assert.ok(d < 14, `${b} turned ${d.toFixed(1)} degrees in a frame at ${t.toFixed(2)}`);
      }
    }
    was = now;
  }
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
