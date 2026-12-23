import assert from 'node:assert/strict';
import test from 'node:test';
import { seal, unseal } from '../src/game/lock.js';
import { LULL, momentsOf, rateAt } from '../src/game/pace.js';
import { createSim } from '../src/engine/sim.js';

test('the ending opens only with the right answer', async () => {
  const right = { who: 'a', how: 'b', why: 'c' }, box = await seal(right, { reveal: ['x'] });
  assert.deepEqual(await unseal(right, box), { reveal: ['x'] });
  assert.equal(await unseal({ ...right, why: 'd' }, box), null);
  assert.ok(!JSON.stringify(box).includes('reveal'));
});

test('time slows to life speed for anything worth seeing', () => {
  const sim = createSim({ people: { w: { name: 'W' } }, spots: { '3B': { sofa: [0, -3] } }, tracks: { w: [{ t: '6:00', at: '3B.sofa' }] }, lines: [{ t: '7:00', who: 'w', text: 'Hello there.' }], states: {} });
  const m = momentsOf(sim, '3B');
  assert.equal(m.length, 1); assert.equal(rateAt(m, 3601), 1); assert.equal(rateAt(m, 9000), LULL);
  for (let t = 3500; t < 3700; t += 0.5) assert.ok(Math.abs(rateAt(m, t + 0.5) - rateAt(m, t)) < 0.6, `sudden change at ${t}`);
});
