import test from 'node:test';
import assert from 'node:assert/strict';
import { at, clockText, isBlackout, NIGHT } from '../src/engine/clock.js';
import { APARTMENTS, WIDTH, columnX, APT } from '../src/engine/layout.js';
import { createSim } from '../src/engine/sim.js';

const story = () => ({
  spots: { '3B': { sofa: [-1, -2, 0.5], sink: [1.5, -3.5] }, '6C': { chair: [0, -1.5] } },
  people: { ida: { name: 'Ida' } },
  tracks: { ida: [
    { t: '6:00', at: '3B.sofa', do: 'sit' },
    { t: '8:14', at: '6C.chair', do: 'sit' },
    { t: '9:30', at: '3B.sink', do: 'wash' },
    { t: '10:30', at: 'street' },
    { t: '11:00', at: '3B.sofa', do: 'sleep' },
  ] },
  lines: [{ t: '8:20', who: 'ida', text: 'You kept the tree up.' }],
  states: { '3B.tv': [{ t: '6:00', v: true }, { t: '8:13', v: false }] },
});

test('clock round trips', () => {
  assert.equal(at('9:47'), 13620);
  assert.equal(clockText(at('9:47')), '9:47 PM');
  assert.equal(clockText(NIGHT), '12:00 AM');
  assert.ok(isBlackout(at('9:48')) && !isBlackout(at('9:48:30')));
});

test('building has 40 apartments that fit inside its walls', () => {
  assert.equal(APARTMENTS.length, 40);
  assert.ok(columnX('E') + APT.w / 2 < WIDTH / 2);
  assert.ok(columnX('A') - APT.w / 2 > -WIDTH / 2);
});

test('valid story has no problems', () => assert.deepEqual(createSim(story()).problems, []));

test('state depends only on time, in any order', () => {
  const a = createSim(story()), b = createSim(story());
  const times = Array.from({ length: 721 }, (_, i) => i * 30);
  const forward = times.map((t) => JSON.stringify(a.person('ida', t)));
  const backward = [...times].reverse().map((t) => JSON.stringify(b.person('ida', t))).reverse();
  assert.deepEqual(forward, backward);
});

test('nobody teleports', () => {
  const s = createSim(story());
  let p = s.person('ida', 0).pos;
  for (let t = 0.5; t <= NIGHT; t += 0.5) {
    const q = s.person('ida', t).pos;
    assert.ok(Math.hypot(...q.map((v, i) => v - p[i])) <= 0.7, `jump at ${clockText(t, true)}`);
    p = q;
  }
});

test('changing floors uses the visible stairwell', () => {
  const s = createSim(story()), zones = new Set();
  for (let t = at('8:14'); t < at('8:18'); t++) zones.add(s.person('ida', t).zone);
  assert.deepEqual([...zones].sort(), ['3B', '6C', 'corridor', 'stairs']);
  assert.equal(s.person('ida', at('8:20')).zone, '6C');
});

test('impossible schedules are reported', () => {
  const bad = story();
  bad.tracks.ida[2] = { t: '8:14:20', at: '3B.sink' };
  assert.match(createSim(bad).problems.join('\n'), /still walking/);
  const lost = story();
  lost.tracks.ida[1].at = '6C.piano';
  assert.match(createSim(lost).problems.join('\n'), /Unknown spot "6C.piano"/);
});

test('states and captions follow the clock', () => {
  const s = createSim(story());
  assert.equal(s.value('3B.tv', at('7:00')), true);
  assert.equal(s.value('3B.tv', at('9:00')), false);
  assert.equal(s.speaking(at('8:20') + 1)[0].who, 'ida');
  assert.equal(s.speaking(at('8:25')).length, 0);
});
