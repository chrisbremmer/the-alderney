import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { listen, rms, small } from '../tools/listen.mjs';
import { ROOMS, STREET, roomSound } from '../src/audio/beds.js';
import { DOINGS, footfall, soleHeight } from '../src/audio/doings.js';
import { finish } from '../src/audio/dsp.js';
import { EVENTS, eventSound, making, partsOf, timetable } from '../src/audio/events.js';
import * as F from '../src/audio/foley.js';
import { murmur, pitchOf, syllables } from '../src/audio/murmur.js';
import { createSound } from '../src/audio/index.js';
import { Library } from '../src/audio/library.js';
import { gust, hear, listener, settle, thin } from '../src/audio/place.js';
import { PLAYERS, SILENT, lengthOf, notesOf, playScore, readSound } from '../src/audio/score.js';
import { hearing } from '../src/audio/story.js';
import { Tape } from '../src/audio/tape.js';
import { hz, midi, perform, phrase } from '../src/audio/violin.js';
import { stepsAt } from '../src/engine/actor.js';
import { BLACKOUT } from '../src/engine/clock.js';
import { createSim } from '../src/engine/sim.js';
import { rateAt } from '../src/game/pace.js';

const SR = 48000, first = (x) => (Array.isArray(x) ? x[0] : x), peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const dB = (v) => 20 * Math.log10(v + 1e-9);
const TUNE = [['G3', 2], ['D4', 1], ['Bb4', 3], ['A4', 1], ['F#5', 2], [null, 1], ['E5', 1.5], ['D5', 0.5], ['G4', 4]].map(([note, beats]) => ({ note, beats }));

// Pitch in cents from `near`, every so often: how far the wave slides before it matches itself.
function pitches(x, from, to, near, sr = SR, reach = 0.06) {
  const T = sr / near, n = Math.round(sr * 0.05), heard = [];
  for (let at = Math.round(from); at + n + T * 1.1 < to; at += Math.round(sr * 0.02)) {
    const match = (lag) => {
      let a = 0, b = 0, c = 0;
      for (let i = 0; i < n; i++) {
        const p = x[at + i], q = x[at + i + lag];
        a += p * q;
        b += p * p;
        c += q * q;
      }
      return a / Math.sqrt(b * c);
    };
    let best = 0, lag = 0;
    for (let l = Math.floor(T * (1 - reach)); l <= T * (1 + reach) + 1; l++) {
      const m = match(l);
      if (m > best) [best, lag] = [m, l];
    }
    const l = match(lag - 1), r = match(lag + 1);
    heard.push(1200 * Math.log2(sr / (lag + (0.5 * (l - r)) / (l - 2 * best + r)) / near));
  }
  return heard;
}
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;

test('note names, flats, sharps and rests', () => {
  assert.deepEqual(['A4', 'C#5', 'Bb3', 60, null, 'rest'].map(midi), [69, 73, 58, 60, null, null]);
  assert.equal(hz(69), 440);
});

test('the violin is in tune, sings, and is the same every time for the same player', () => {
  const x = finish(perform(TUNE, SR, 1)), { notes, seconds } = phrase(TUNE, '1 1');
  assert.ok(x.length >= Math.round(seconds * SR) * 2 - 2 && peak(x) <= 0.501);
  for (const n of notes) {
    const off = pitches(x, (n.at + n.dur * 0.35) * SR, (n.at + n.dur * 0.75) * SR, hz(n.m));
    assert.ok(Math.abs(mean(off)) < 15, `${n.m} is ${mean(off).toFixed(1)} cents out`);
    // Wide enough to be felt, not so wide that it wobbles
    const width = Math.max(...off) - Math.min(...off);
    if (n.beats >= 3) assert.ok(width > 35 && width < 110, `${n.m} has ${width.toFixed(0)} cents of vibrato`);
  }
  const again = finish(perform(TUNE, SR, 1)), other = finish(perform(TUNE, SR, 0)), half = x.length / 2;
  assert.deepEqual(again.slice(40000, 40100), x.slice(40000, 40100));
  assert.notDeepEqual(other.slice(40000, 40100), x.slice(40000, 40100), 'another player');
  assert.notDeepEqual(x.slice(half + 40000, half + 40100), x.slice(40000, 40100), 'the second time round');
});

test('an empty tune, or one of rests, is only silence', () => {
  for (const m of [[], [{ note: null, beats: 2 }]]) assert.equal(peak(finish(perform(m, SR))), 0);
});

test('every room and street loop joins up with itself, and together they are not too big to keep', () => {
  let bytes = 0;
  for (const [name, def] of [...Object.entries(ROOMS), ...Object.entries(STREET)]) {
    const made = finish(def.make(def.rate ?? SR)), x = first(made);
    let most = 0;
    for (let i = 1; i < x.length; i++) most = Math.max(most, Math.abs(x[i] - x[i - 1]));
    assert.ok(x.every(Number.isFinite), name);
    assert.ok(Math.abs(x[0] - x.at(-1)) <= most * 1.01, `${name} jumps at the seam`);
    bytes += x.length * 4 * (Array.isArray(made) ? made.length : 1);
  }
  assert.ok(bytes < 60e6, `${(bytes / 1e6).toFixed(0)} MB`);
});

test('single sounds begin and end at nothing', () => {
  const steps = ['wood', 'stair', 'tile', 'carpet', 'snow'].map((f) => [f, F.step(f, 1, SR)]), cues = Object.entries(F.CUES).map(([n, f]) => [n, f(SR)]);
  const events = Object.entries(EVENTS).map(([n, e]) => [n, e.make(e.rate ?? SR)]);
  for (const [name, x] of [...steps, ...cues, ...events, ...['death', 'birth', 'drop', 'lift', 'page'].map((n) => [n, F[n](SR)])]) {
    const y = first(finish(x));
    assert.ok(y.every(Number.isFinite) && peak(y) < 0.56 && peak(y) > 0.1 && Math.abs(y[0]) < 1e-3 && Math.abs(y.at(-1)) < 1e-3, name);
  }
});

test('shoes and the power failing can be heard on a small speaker', () => {
  for (const [name, x] of [['wood', F.step('wood', 1, SR)], ['carpet', F.step('carpet', 1, SR)], ['tile', F.step('tile', 1, SR)], ['stair', F.step('stair', 1, SR)], ['death', F.death(SR)], ['drop', F.drop(SR)]]) {
    const y = first(finish(x));
    assert.ok(peak(small(y, SR)) > peak(y) * 0.4, `${name} is all below 200 Hz`);
  }
});

test('stories may name their sounds loosely', () => {
  assert.deepEqual(['rain on glass', 'old radio', 'Television', 'record player', 'kettle', 'fridge'].map(roomSound), ['rain', 'radio', 'tv', 'record', 'kettle', 'fridge']);
  assert.equal(roomSound(undefined), null);
  assert.equal(roomSound('none'), null);
  const heard = ['A door closes somewhere below.', 'Three knocks.', 'Glass breaks', 'Footsteps on the stairs', 'A phone rings', 'Something heavy falls', 'Nothing at all'].map((caption) => eventSound({ caption }));
  assert.deepEqual(heard, ['door', 'knock', 'smash', 'steps', 'phone', 'thud', null]);
  const list = [{ t: '6:01', where: '3B', what: 'knock' }, { t: 90, where: '3B', caption: '???' }];
  assert.deepEqual(timetable(list), [{ key: 'event 0', when: 60, where: '3B', name: 'knock' }]);
});

test('a sound named outright is the one that is made', () => {
  assert.equal(eventSound({ sound: 'plate', what: 'knock', caption: 'A door.' }), 'plate');
  for (const sound of SILENT) assert.equal(eventSound({ sound, what: 'knock' }), null);
  const [a, b] = readSound('door + after 2.5 violin 1-2, -*2, E5*1.5 at 60 soft in 3A');
  assert.deepEqual([a.name, a.after, b.after, b.zone, b.score], ['door', 0, 2.5, '3A', { name: 'violin', notes: '1-2, -*2, E5*1.5', bpm: 60, touch: 'soft' }]);
  assert.deepEqual(['door in 3A', 'from 3A', 'nonsense', 'violin', 'door 1-2', ''].map((s) => partsOf(s)?.length ?? null), [1, 1, null, null, null, null]);
  const list = timetable([{ t: 10, where: '3B', sound: 'door in 3A', level: 0.5 }, { t: 20, where: '3B', sound: 'knock + after 3 knock', seconds: 9 }, { t: 30, where: '3B', sound: 'none' }]);
  assert.deepEqual(list, [{ key: 'event 0', when: 10, where: '3A', name: 'door', level: 0.5 }, { key: 'event 1', when: 20, where: '3B', name: 'knock', seconds: 9 }, { key: 'event 1.1', when: 23, where: '3B', name: 'knock', seconds: 6, nth: 1 }]);
});

test('two playings of one sound are alike but never the same', () => {
  for (const name of ['pencil', 'door', 'drawers', 'plug', 'knock']) {
    const [a, b] = [0, 1].map((nth) => finish(making({ name, nth })(SR))), [p, q] = [a, b].map((x) => dB(rms(small(x, SR))));
    assert.notDeepEqual(a.slice(2000, 2400), b.slice(2000, 2400), name);
    assert.ok(Math.abs(a.length - b.length) < SR * 0.3 && Math.abs(p - q) < 6, `${name}: ${p.toFixed(1)} and ${q.toFixed(1)} dB`);
  }
});

test('knocks and bumps can be heard on a small speaker too', () => {
  for (const name of ['broom', 'stamp', 'carton', 'door', 'breaker', 'drawers', 'opens', 'nudge', 'dial']) {
    const y = finish(EVENTS[name].make(SR));
    assert.ok(peak(small(y, SR)) > peak(y) * 0.4, `${name} is all below 200 Hz`);
  }
});

test('whoever plays it, the tune is in tune and in time', () => {
  const score = (name) => ({ name, notes: '1-2, -*1, D5*3', bpm: 60 }), notes = notesOf(score('piano'), TUNE);
  assert.deepEqual(notes.map((n) => n.note), ['G3', 'D4', 'Bb4', 'A4', 'F#5', null, 'D5']);
  for (const [name, octave] of [['piano', 0], ['ukulele', 0], ['violin', 0], ['hum', -12]]) {
    const sr = PLAYERS[name].rate, x = finish(playScore(score(name), TUNE, 1, false)(sr));
    assert.ok(peak(x) < 0.56 && peak(x) > 0.25 && Math.abs(x.length / sr - lengthOf(score(name), TUNE)) < 0.01, name);
    let at = 0;
    for (const [i, { note, beats }] of notes.entries()) {
      const long = beats / 1.12, from = at;
      at += long;
      if (note === null || long < 0.8) continue;
      // The violin leans on the beat a little, so only the first and last notes are where the clock says
      if (name === 'violin' && i && i < notes.length - 1) continue;
      const off = pitches(x, (from + long * 0.35) * sr, (from + long * 0.75) * sr, hz(midi(note) + octave), sr, 0.04);
      assert.ok(Math.abs(mean(off)) < 15, `${name}: ${note} is ${mean(off).toFixed(1)} cents out`);
    }
  }
  const round = finish(playScore(score('ukulele'), TUNE, 1, true)(32000));
  assert.ok(Math.abs(round.length / 32000 - notes.reduce((s, n) => s + n.beats / 1.12, 0)) < 0.001, 'goes round without a gap');
});

const story = new URL('../private/play.json', import.meta.url);
test('everything the story captions is heard, or is silent on purpose', { skip: !fs.existsSync(story) && 'no story here' }, () => {
  const { sounds } = JSON.parse(fs.readFileSync(story, 'utf8'));
  for (const [i, e] of sounds.entries()) assert.ok(SILENT.includes(e.sound) || partsOf(eventSound(e)), `entry ${i} makes no sound and does not say why`);
});

// An audio context with nothing behind it, as strict about its numbers as a real one. played: every buffer started, by name.
function desk(played) {
  const sane = (...v) => { for (const x of v) assert.ok(Number.isFinite(x), `a dial was set to ${x}`); };
  const param = (v = 0) => ({ get value() { return v; }, set value(x) { sane(x); v = x; }, setTargetAtTime(x, at, tau) { sane(x, at, tau); v = x; }, setValueCurveAtTime(c, at, long) { sane(at, long); }, cancelScheduledValues: sane });
  const node = (more) => ({ connect() {}, disconnect() {}, gain: param(1), frequency: param(), Q: param(), pan: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), ...more });
  const ctx = { currentTime: 0, state: 'running', destination: {} };
  for (const n of ['Gain', 'Convolver', 'BiquadFilter', 'StereoPanner', 'DynamicsCompressor', 'WaveShaper']) ctx[`create${n}`] = () => node();
  ctx.createBufferSource = () => node({ playbackRate: param(1), start(at = 0, from = 0) { sane(at, from); played.add(this.buffer.name); }, stop(at = 0) { sane(at); } });
  return ctx;
}

test('the whole list plays through the real desk, forwards, backwards and in a hurry', { skip: !fs.existsSync(story) && 'no story here' }, (t) => {
  // Every sound is there the moment it is asked for, so nothing can hide by not being ready yet
  t.mock.method(Library.prototype, 'get', function (name) {
    if (!this.ready.has(name)) { const buffer = { name, duration: 40, length: 40 * SR }; this.ready.set(name, { buffer, back: buffer }); }
    return this.ready.get(name);
  });
  const play = JSON.parse(fs.readFileSync(story, 'utf8')), sim = createSim(play), rooms = hearing(play, sim, () => 1), listed = timetable(play.sounds);
  assert.ok(listed.some((e) => e.seconds && !e.score && !e.from), 'some of them go on for a while');
  for (const rate of [1, -1, 24, -24, 400, -400]) for (const e of listed) {
    const played = new Set(), ctx = desk(played), sound = createSound({ context: ctx }), near = rooms(e.when).rooms.some((r) => r.id === e.where);
    sound.start();
    for (let u = -0.6; u < 0.6; u += 1 / 30) {
      ctx.currentTime += 1 / 30;
      const now = Math.max(0, e.when + 0.3 + u * rate);
      const people = sim.everyone(now).map((p) => (p.moving ? { ...p, steps: (dt) => stepsAt(sim, p.who, now + dt) } : p));
      sound.update({ t: now, rate, focus: near ? e.where : null, k: near ? 1 : 0, people, lines: sim.speaking(now), ...rooms(now) });
    }
    if (Math.abs(rate) > 1 || e.from) continue;
    const name = e.score ? `music ${JSON.stringify(e.score)}` : `event ${e.name} `;
    assert.ok([...played].some((n) => n.startsWith(name)), `${e.key} is not heard at ${rate}`);
  }
});

test('a story says enough on its own for its rooms to be heard', () => {
  const sim = { states: { '3B.radio': [{ t: 100, v: true }] }, value: (k, t, d) => (k === '3B.radio' && t >= 100 ? true : d) };
  const at = hearing({ apartments: [{ id: '3B', lights: [{ id: 'lamp' }, { id: 'tv', on: false }] }, { id: '4C', hum: 'old clock' }] }, sim, () => 0.5), [a, b] = at(200).rooms;
  assert.ok(a.hum.includes('radio') && a.hum.includes('tv') && b.hum[0] === 'old clock');
  assert.deepEqual([at(50).rooms[0].levels.radio, a.levels.radio, a.levels.tv, a.levels.lamp, at(0).power], [0, 1, 0, 1, 0.5]);
});

test('each speaker keeps one quiet, human pitch and no two beats of speech are alike', () => {
  for (const who of ['wren', 'max', 'ada', 'theo', 'mrs-kline']) {
    const f = pitchOf(who);
    assert.ok(f >= 95 && f <= 215);
    assert.equal(f, pitchOf(who));
  }
  const x = finish(murmur('Are you still up?', 120, 2.5, 24000, 'max'));
  assert.equal(x.length, 60000);
  assert.ok(peak(x) > 0.4);
  assert.equal(peak(finish(murmur('...', 120, 1, 24000))), 0);
  const lens = syllables('Did you hear that? I could have sworn it came from upstairs.', 'wren').map((s) => s.len);
  assert.ok(Math.max(...lens) > Math.min(...lens) * 2.5 && new Set(lens.map((l) => l.toFixed(3))).size > lens.length * 0.7);
  const slow = syllables('It is an old building.', 'max', 'low'), quick = syllables('It is an old building.', 'max', 'hurried'), sum = (l) => l.reduce((a, s) => a + s.len, 0);
  assert.ok(sum(slow) > sum(quick) * 1.15);
});

test('feet are heard when they land', () => {
  for (const o of [{}, { seed: 7 }, { mood: 'hurried', seed: 3 }, { age: 'old', seed: 5 }, { mood: 'sneaking' }, { mood: 'low' }]) {
    const lands = [], sole = (t, n) => soleHeight(t, o, ['pelvis', `thigh.${n}`, `shin.${n}`, `foot.${n}`]);
    for (const n of ['L', 'R']) for (let t = 0.05; t < 6; t += 0.01) if (sole(t - 0.01, n) > 0.012 && sole(t, n) <= 0.012) lands.push(t);
    let heard = 0;
    for (let t = 0.25; t < 5.7; t += 0.005) {
      if (footfall(t, o) === footfall(t - 0.005, o)) continue;
      const near = Math.min(...lands.map((l) => Math.abs(l - t)));
      heard++;
      assert.ok(near < 0.04, `a step at ${t.toFixed(2)} is ${near.toFixed(2)}s from any foot landing`);
    }
    assert.ok(heard >= 7);
  }
});

test('what people do makes sound at the same moments in both directions', () => {
  for (const [pose, d] of Object.entries(DOINGS)) {
    const there = [], back = [];
    for (let i = 0; i < 9000; i++) there.push(d.count(i / 50, 4));
    for (let i = 8999; i >= 0; i--) back.push(d.count(i / 50, 4));
    back.reverse();
    assert.deepEqual(there, back);
    const n = there.filter((c) => c !== null);
    for (let i = 1; i < n.length; i++) assert.ok(n[i] >= n[i - 1], pose);
  }
});

test('leaning in opens a room up and quiets the rest', () => {
  const o = -6.15, far = hear(listener('3B', 0), '3B', o, 11), near = hear(listener('3B', 1), '3B', o, 11), next = hear(listener('3B', 1), '3A', -11.65, 11), away = hear(listener('3B', 1), '8E', 14, 27);
  assert.ok(near.gain > far.gain * 4 && near.cut > 10000 && far.cut < 700 && next.gain < 0.1 && next.gain > 0.02 && away.gain < 0.001);
  assert.ok(hear(listener(null, 0), '3E', 14, 11).pan > 0.2 && hear(listener(null, 0), '3A', -12, 11).pan < -0.2);
  assert.ok(hear(listener('3B', 1), '3B', o + 1.5, 11).pan > 0.5, 'a room has a left and a right');
  for (let k = 0.01; k <= 1; k += 0.01) assert.ok(Math.abs(hear(listener('3B', k), '3B', o, 11).gain - hear(listener('3B', k - 0.01), '3B', o, 11).gain) < 0.05);
});

test('steps thin out as time speeds up, and gusts stay slow', () => {
  assert.deepEqual([1, -1, 1.5, 3, 45, -4000].map(thin), [1, 1, 1, 2, 32, 4096]);
  for (const rate of [1, 45]) for (let t = 0; t < 9000; t += rate / 60) {
    const step = Math.abs(gust(t + rate / 60, rate) - gust(t, rate));
    assert.ok(step < 0.035, `${rate}: ${step}`);
  }
});

// Runs a tape against a clock without a browser. path(u) is [position, rate]; returns what was played.
function wind(kind, seconds, path, length = 40) {
  const param = (value) => ({ value, setTargetAtTime(v) { this.value = v; }, cancelScheduledValues() {}, setValueCurveAtTime() {} }), started = [];
  const ctx = {
    currentTime: 0,
    createGain: () => ({ gain: param(1), connect() {}, disconnect() {} }),
    createBufferSource() {
      const n = { playbackRate: param(1), connect() {}, start(at, from) { Object.assign(n, { at, from, speeds: [1] }); started.push(n); }, stop() {} };
      return n;
    },
  };
  const tape = new Tape(ctx, { backwards: (s) => s.back }, { buffer: { duration: length }, back: { duration: length } }, {}, kind);
  for (let u = 0; u < seconds; u += 1 / 60) {
    ctx.currentTime = u;
    tape.sync(...path(u));
    if (tape.run) tape.run.node.speeds.push(tape.run.node.playbackRate.value);
  }
  return { started, tape };
}

test('music never changes pitch, whatever the pace of the night', () => {
  // In and out of a moment as pace.js does it, then a scrub that slows to a stop and turns round
  let t = 0;
  const ts = Array.from({ length: 60 * 20 }, () => (t += rateAt([[60, 66]], t) / 60)), rate = (i) => (ts[i + 1] - ts[i]) * 60;
  const scenes = [[19, (u) => { const i = Math.round(u * 60); return [ts[i], rate(i)]; }], [12, (u) => [20 + 60 * u - 10 * u * u / 2, 60 - 10 * u]], [12, (u) => [100 - 60 * u + 5 * u * u, -60 + 10 * u]]];
  for (const [seconds, path] of scenes) {
    const { started } = wind('loop', seconds, path), long = started.filter((n) => n.speeds.length > 1);
    assert.ok(long.length >= 1 && long.length < 12, `${long.length} starts`);
    for (const n of long) for (const s of n.speeds) assert.ok(Math.abs(1200 * Math.log2(s)) < 4, `played at ${s}`);
  }
});

test('at life speed music is where the story says it is, even after a jump', () => {
  const { started, tape } = wind('loop', 6, (u) => [(u < 3 ? u : u + 17), 1]);
  assert.equal(started.length, 2);
  assert.ok(Math.abs(tape.run.pos - 23) < 0.25);
});

test('speech is heard at life speed or not at all', () => {
  assert.equal(wind('line', 2, (u) => [u * 6, 6]).started.length, 0);
  assert.equal(wind('line', 2, (u) => [u, 1]).started.length, 1);
});

test('a jerky clock settles to a steady pace', () => {
  let flow = Math.asinh(1.5), least = 9;
  for (let i = 0; i < 240; i++) {
    flow = settle(flow, i % 2 ? 3 : 0, 1 / 60);
    if (i > 60) least = Math.min(least, Math.sinh(flow));
  }
  assert.ok(least > 0.5);
  for (let i = 0; i < 60; i++) flow = settle(flow, i ? 1 : 4000, 1 / 60);
  assert.ok(Math.abs(Math.sinh(flow) - 1) < 0.05, 'and forgets a wild moment quickly');
});

const heard = (names) => listen(names).then(({ done, errors }) => {
  assert.deepEqual(errors, []);
  for (const r of done) {
    assert.ok(r.peak > 0.02 && r.peak < 0.708, `${r.name} peaks at ${dB(r.peak).toFixed(1)} dB`);
    assert.deepEqual(r.clicks, [], r.name);
    assert.ok(r.frameMs < 1.5);
  }
  return Object.fromEntries(done.map((r) => [r.name, r]));
});
const over = (x, a, b) => dB(rms(x, a * SR, b * SR));

test('the real thing: hushed but audible, and loud when it should be', { timeout: 900000 }, async () => {
  const { street, blackout, passing } = await heard(['street', 'blackout', 'passing']);
  const hush = over(street.left, 5, 10);
  assert.ok(hush < -24 && hush > -34, `the street is at ${hush.toFixed(1)} dB`);
  assert.ok(over(blackout.left, 5, 6) > over(blackout.left, 9, 13) + 15, 'the silence after is a silence');
  const dark = small(blackout.left, SR);
  assert.ok(over(dark, 5, 5.3) > over(dark, 2, 4.5) + 3, 'the power fails even on a phone');
  // From the street the cut lasts two seconds, and its sounds have to land on the picture
  const x = passing.left, out = 180 / 45, back = out + (BLACKOUT.to - BLACKOUT.from) / 45;
  for (const at of [out, back]) assert.ok(peak(x.slice((at - 0.03) * SR, (at + 0.12) * SR)) > 3 * peak(x.slice((at - 0.4) * SR, (at - 0.06) * SR)), `nothing at ${at}`);
  assert.ok(Math.abs(over(x, back + 1.2, back + 3) - over(x, 2, out - 0.1)) < 4, 'and then the evening goes on as before');
});

test('the real thing: steps and speech stand clear of the room', { timeout: 900000 }, async () => {
  const { steps, talk } = await heard(['steps', 'talk']), feet = small(steps.left, SR), voices = small(talk.left, SR);
  assert.ok(dB(peak(feet.slice(2.2 * SR, 6 * SR))) > over(feet, 7, 8) + 15, 'steps');
  assert.ok(over(voices, 1.2, 4) > over(voices, 8.6, 9.3) + 4, 'speech');
});
