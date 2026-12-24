// The sound of the night, made from nothing but arithmetic. update() is given the
// moment and works out what can be heard; it plays backwards as happily as forwards.
// Sounds are rendered into buffers a few milliseconds at a time, between frames.
import { BLACKOUT, isBlackout } from '../engine/clock.js';
import { ROOMS, STREET, roomSound } from './beds.js';
import { DOINGS, ONGOING, footfall } from './doings.js';
import { clamp, hash, mix, smooth } from './dsp.js';
import { EVENTS, making, timetable } from './events.js';
import * as F from './foley.js';
import { Library, RATE } from './library.js';
import { murmur, pitchOf } from './murmur.js';
import { afar, curve, gust, hear, isApt, listener, originOf, settle, share, surface, thin } from './place.js';
import { PLAYERS as MUSIC, lengthOf, playScore } from './score.js';
import { Tape } from './tape.js';
import { VIOLIN_RATE, perform } from './violin.js';

const LOUDEST = 7; // rooms playing at once
const VOICES = 28; // short sounds at once
const PLAYERS = 2; // different violinists worth rendering
const LOUD = 2.1; // a quiet night still has to be heard on a laptop
const AHEAD = 6; // pieces of music kept ready, the nearest in time first
const LEAD = 0.17; // seconds of a short sound heard when time runs backwards

// Short sounds are made ahead, since they are wanted the moment something happens
const SHORT = { page: F.page, cushion: F.cushion, tear: F.tear };
for (let v = 0; v < 5; v++) for (const floor of ['wood', 'stair', 'carpet', 'tile', 'snow']) SHORT[`${floor}${v}`] = (sr) => F.step(floor, v, sr);
for (const [name, count] of [['creak', 3], ['relay', 3], ['rap', 2], ['fork', 3], ['rummage', 3], ['crinkle', 2], ['key', 7]])
  for (let v = 0; v < count; v++) SHORT[`${name}${v}`] = (sr) => F[name](v, sr);
for (let v = 0; v < 4; v++) for (const way of ['up', 'down']) SHORT[`strum${v}${way}`] = (sr) => F.strum(v, way === 'up', sr);
const CUE = { pin: 'pin', book: 'notebook', notebook: 'notebook', 'open notebook': 'notebook', wrong: 'wrong', solved: 'solved', dread: 'dread' };

const flat = (gain, cut = 18000, big = 0, wet = 0) => ({ gain, cut, pan: 0, wet, big });
// Things stand somewhere in a room, not all in the middle of it
const aside = (zone, key) => (isApt(zone) ? ((hash(key) % 100) / 100 - 0.5) * 3.2 : 0);
const ALL = new Set(['building', 'basement']); // what happens here is felt on every floor
const PLAYING = new Set(['play', 'ukulele', 'violin']);
const humsOf = (room) => [].concat(room.hum ?? []).map(roomSound).filter(Boolean);

// context and budget are for tests, which render faster than real time.
export function createSound({ context = null, budget = 3 } = {}) {
  const lib = new Library();
  let ctx = null, bus, volume, level = 1, frame = 0, voices = 0, last = null, flow = 0, way = 1;
  let held = new Map(), walks = new Map(), later = [], pieces = [], sought = 0;

  const bed = (name, def, rank) => lib.get(name, def.make, { rate: def.rate, rank });
  const tune = (melody, player, rank) => lib.get(`tune ${player} ${hash(JSON.stringify(melody))}`, (sr) => perform(melody, sr, player), { rate: VIOLIN_RATE, rank });
  lib.get('room', (sr) => F.space(0.6, 4200, 0.006, sr), { rank: 0.05 });
  lib.get('hall', (sr) => F.space(2.4, 3800, 0.019, sr), { rank: 1.5 });
  for (const [i, name] of ['city', 'wind', 'flakes', 'mains', 'air'].entries()) bed(name, STREET[name], 0.1 + i / 10);
  for (const n of ['pin', 'notebook', 'wrong', 'dread']) lib.get(`cue ${n}`, F.CUES[n], { rank: 2 });
  for (const [name, make] of Object.entries(SHORT)) lib.get(name, make, { rank: 2.2 });
  for (const [name, rank] of [['death', 2.1], ['birth', 3], ['drop', 3], ['lift', 3]]) lib.get(name, F[name], { rank });

  // --- the desk ---
  const glide = (param, v, tau) => {
    if (Math.abs(v - (param.goal ?? 1e9)) < 1e-5 + Math.abs(v) * 0.004) return;
    param.goal = v;
    param.setTargetAtTime(v, ctx.currentTime, tau);
  };
  const after = (s, fn) => later.push({ at: ctx.currentTime + s, fn });
  const hush = () => { if (ctx) document.hidden ? ctx.suspend() : ctx.resume(); };

  function start() {
    if (ctx) {
      if (ctx.state === 'suspended' && !context) ctx.resume();
      return;
    }
    ctx = context ?? new AudioContext({ latencyHint: 'interactive', sampleRate: RATE });
    if (ctx.state === 'suspended' && !context) ctx.resume();
    held = new Map();
    walks = new Map();
    later = [];
    sought = 0;
    last = null;
    voices = 0;
    const world = ctx.createGain(), room = ctx.createConvolver(), hall = ctx.createConvolver(), cues = ctx.createGain();
    // The loud moments are held down a little so the quiet ones can be turned up
    const press = ctx.createDynamicsCompressor(), soft = ctx.createWaveShaper();
    press.threshold.value = -16;
    press.knee.value = 12;
    press.ratio.value = 3;
    press.attack.value = 0.004;
    press.release.value = 0.28;
    // The last stage bends anything over half scale, so the peak can never pass -3 dBFS
    soft.curve = Float32Array.from({ length: 4097 }, (_, i) => { const x = i / 2048 - 1, a = Math.abs(x); return Math.sign(x) * (a < 0.5 ? a : 0.5 + 0.2 * Math.tanh((a - 0.5) / 0.2)); });
    volume = ctx.createGain();
    volume.gain.value = level;
    cues.gain.value = 1.3;
    for (const n of [room, hall]) n.connect(world);
    world.connect(press);
    press.connect(soft);
    cues.connect(soft);
    soft.connect(volume);
    volume.connect(ctx.destination);
    world.gain.value = 0;
    world.gain.setTargetAtTime(LOUD, ctx.currentTime, 0.9);
    bus = { world, room, hall, cues };
    if (!context) document.addEventListener('visibilitychange', hush);
  }

  // Everything passes through one of these: two filters for the wall, a level, a place, and the room's answer.
  function strip() {
    const a = ctx.createBiquadFilter(), b = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner(), wet = ctx.createGain(), big = ctx.createGain();
    a.Q.value = b.Q.value = -3;
    gain.gain.value = 0;
    a.connect(b);
    b.connect(gain);
    gain.connect(pan);
    pan.connect(bus.world);
    pan.connect(wet);
    pan.connect(big);
    wet.connect(bus.room);
    big.connect(bus.hall);
    const dials = (h) => [[a.frequency, h.cut], [b.frequency, h.cut * 1.5], [pan.pan, h.pan], [wet.gain, h.wet], [big.gain, h.big], [gain.gain, h.gain]];
    return {
      in: a,
      set(h, tau) { for (const [param, v] of dials(h)) if (tau) glide(param, v, tau); else param.value = v; },
      fade(tau) { glide(gain.gain, 0, tau); },
      off() { for (const n of [a, b, gain, pan, wet, big]) n.disconnect(); },
    };
  }

  // Keep a sound going for as long as each frame asks for it.
  // With pos it follows story time (see tape.js for how each kind does), without it simply runs.
  function hold(key, sound, h, { tau = 0.12, pos = null, rate = 1, kind = 'loop', drag = false } = {}) {
    let s = held.get(key);
    if (!s) {
      if (h.gain < 1e-4) return null;
      s = { strip: strip() };
      s.strip.set({ ...h, gain: 0 });
      held.set(key, s);
      if (pos !== null) s.tape = new Tape(ctx, lib, sound, s.strip.in, kind);
      else {
        s.node = ctx.createBufferSource();
        s.node.buffer = sound.buffer;
        s.node.loop = true;
        s.node.connect(s.strip.in);
        s.node.start(ctx.currentTime, ((hash(key) % 997) / 997) * sound.buffer.duration);
      }
    }
    s.frame = frame;
    s.strip.set(h, tau);
    s.tape?.sync(pos, rate, drag);
    return s;
  }
  function release(key, s, fade) {
    held.delete(key);
    s.strip.fade(fade / 3);
    if (s.tape) s.tape.stop(fade);
    else s.node.stop(ctx.currentTime + fade * 2.5);
    after(fade * 2.5 + 0.1, () => s.strip.off());
  }

  // One short sound. Running backwards it is drawn in, and ends where it would have begun.
  function once(name, h, back, { onset = 0.004, wait = 0 } = {}) {
    const sound = lib.ready.get(name), now = ctx.currentTime;
    if (!sound || h.gain < 0.0015 || voices >= VOICES) return;
    const buffer = back ? lib.backwards(sound) : sound.buffer;
    if (!buffer) return;
    const s = strip(), n = ctx.createBufferSource(), edge = ctx.createGain();
    s.set(h);
    n.buffer = buffer;
    n.connect(edge);
    edge.connect(s.in);
    if (back) {
      edge.gain.value = 0;
      edge.gain.setTargetAtTime(1, now, 0.04);
    }
    n.start(now + wait, back ? Math.max(0, buffer.duration - onset - LEAD) : 0);
    voices++;
    n.onended = () => {
      voices--;
      after(0.05, () => s.off());
    };
  }

  // --- what can be heard: each of these looks at the moment, f, and adds its part ---
  // Outside. With the mains gone the wind has the street to itself.
  function street(f) {
    const { t, rate, a, ear, dead, still, fast, dulled } = f, g = gust(t, rate), out = mix(1, 0.3, ear.open), shut = curve(16000, 700, ear.open);
    const layer = (name, h, rank, tau) => {
      const s = bed(name, STREET[name], rank);
      if (s) hold(name, s, h, { tau });
    };
    layer('city', flat(0.05 * mix(1, 0.6, ear.open) * (dead ? 0.7 : 1) * still * dulled, 1200), 0.1, 0.4);
    layer('wind', flat((0.018 + 0.17 * g ** 1.5) * out * (dead ? 1.3 : 1) * still * dulled, Math.min(shut, 900 + 2600 * g)), 0.2, 0.4);
    layer('flakes', flat(0.045 * out * still * dulled, shut), 0.3, 0.4);
    // Time itself, when it is not simply passing
    if (rate < -0.04) layer('inhale', flat(0.045 + 0.05 * smooth(Math.log2(Math.max(1, a)) / 6) + 0.05 * fast, 2600 + 5000 * fast, 0.35), 1, 0.18);
    if (rate > 60) layer('rush', flat(0.11 * fast, 1500 + 6000 * fast), 1.2, 0.25);
  }

  // The mains: a hum in every lit room, heard most in the one you lean into
  function mains(f) {
    const { ear, power, still, dead } = f, inside = f.rooms.find((r) => r.id === ear.focus), hum = bed('mains', STREET.mains, 0.4);
    const s = hum && hold('mains', hum, flat(power * (0.012 + 0.026 * ear.open * (0.3 + 0.7 * share(inside?.levels))) * still, 1500), { tau: dead ? 0.25 : 0.05 });
    if (s) glide(s.node.playbackRate, 0.45 + 0.55 * power, 0.12);
    const air = ear.open > 0.01 && bed('air', STREET.air, 0.5);
    if (air) hold('air', air, flat(0.032 * ear.open * f.dulled), { tau: 0.2 });
  }

  // Whatever is running in the rooms, loudest first
  function interiors(f) {
    const { t, rate, ear, dead, power, still } = f, heard = [];
    for (const r of f.rooms) for (const name of humsOf(r)) {
      const def = ROOMS[name], o = originOf(r.id), key = `room ${r.id} ${name}`;
      const h = hear(ear, r.id, (r.x ?? o[0]) + aside(r.id, key), o[1]), own = r.levels?.[name], live = def.dies ? (def.tape ? +!dead : power) : 1;
      const on = live * (typeof own === 'number' && !(dead && def.dies) ? clamp(own) : 1);
      h.gain *= def.say * mix(0.5, 0.36, ear.open) * still;
      if (h.gain > 0.004 || r.id === ear.focus) heard.push({ key, name, def, h, on, mine: r.id === ear.focus, full: h.gain });
    }
    heard.sort((x, y) => y.full - x.full).splice(LOUDEST);
    let tunes = 0;
    const tunedTo = new Set(f.listed.filter((e) => e.score?.name === 'broadcast' && t >= e.when && t < e.when + (e.seconds ?? 0)).map((e) => `room ${e.where} radio`));
    for (const { key, name, def, h, on, mine } of heard) {
      if (tunedTo.has(key)) continue; // the programme has changed
      // Several tunes at once is only noise, so the quieter ones give way
      if (def.tape && ++tunes > 2 && !mine) continue;
      const s = bed(name, def, mine ? 0.45 : 6);
      if (!s) continue;
      const drag = !!def.drags && dead;
      h.gain *= on;
      const v = hold(key, s, h, { tau: drag ? 0.55 : dead ? 0.02 : 0.12, pos: def.tape ? t + (hash(key) % 40) : null, rate, drag });
      if (v?.node && def.drags) glide(v.node.playbackRate, dead ? 0.25 : 1, dead ? 0.5 : 0.3);
    }
  }

  function people(f) {
    const { rate, a, ear } = f;
    for (const p of f.people) {
      follow(p, f);
      const act = !p.moving && p.seated == null && ONGOING[p.pose];
      if (!act || a > 100) continue;
      const h = hear(ear, p.zone, p.pos[0], p.pos[1]), def = ROOMS[act.bed], s = h.gain > 0.02 && bed(act.bed, def, 2);
      h.gain *= act.level * 0.5 * (a > 4 ? 0.6 : act.when?.(p.phase, p.seed ?? 0) ?? 1);
      if (s) hold(`act ${p.who} ${act.bed}`, s, h, { pos: def.tape ? p.phase : null, rate });
    }
  }

  // Feet and hands. A sound is made when a count of them changes, whichever way time runs.
  function follow(p, { now, rate, ear, calm, scored }) {
    const was = walks.get(p.who), back = rate < 0, phase = back ? p.phase + rate * LEAD : p.phase, seed = p.seed ?? 0;
    const does = !p.moving && p.seated == null && !(scored && PLAYING.has(p.pose)) ? DOINGS[p.pose] : null;
    // When the night hurries, people go about things at their own pace: a texture, not a record
    const hurried = Math.abs(rate) > 4, clock = hurried ? now * Math.sign(rate) + (hash(p.who) % 100) : phase;
    const is = { since: p.since, hurried, moving: p.moving, pose: p.pose, n: p.steps ? p.steps(back ? rate * LEAD : 0) ?? was?.n ?? 0 : footfall(phase, p), done: does?.count(clock, seed) ?? null, down: (p.seated ?? 0) > 0.55, next: was?.next ?? 0 };
    walks.set(p.who, is);
    if (!was || was.since !== is.since || calm <= 0 || now < is.next) return;
    const say = (name, gain, opts) => {
      const h = hear(ear, p.zone, p.pos[0], p.pos[1]);
      h.gain *= gain * calm;
      once(name, h, back, opts);
      is.next = now + 0.03;
    };
    if (p.moving && was.moving && was.n !== is.n) {
      const by = thin(rate), n = back ? was.n : is.n;
      if (n >= 0 && Math.floor(was.n / by) !== Math.floor(is.n / by)) tread(p, n, by, say);
    } else if (does && was.pose === p.pose && was.hurried === hurried && was.done !== null && is.done !== null && was.done !== is.done) {
      const name = does.sound(back ? was.done : is.done, seed);
      if (name) say(name, does.level * (hurried ? 0.8 : 1), { onset: does.onset });
    } else if (p.seated != null && was.down !== is.down && !hurried) say('cushion', 0.24, { onset: 0.1 });
  }
  function tread(p, n, by, say) {
    const id = hash(p.who), floor = surface(p.zone), snow = floor === 'snow', weight = 0.8 + (0.35 * ((id >>> 4) % 10)) / 10;
    // One foot is always a little surer than the other, and the last step is a small one
    const gain = (snow ? 0.2 : 0.3) * weight * clamp(0.35 + (p.left ?? 1)) * (n % 2 ? 1 : 0.86) * (p.stair ? 1.2 : 1);
    say(`${floor}${(id + n * 7) % 5}`, gain, { onset: snow ? 0.06 : 0.004 });
    // Old boards: the same one complains whichever way you cross it
    const luck = hash(`${p.who}${Math.round(p.since)}${n}`) % 100;
    if (floor === 'wood' && luck < 9 && by === 1) say(`creak${luck % 3}`, 0.09, { onset: 0.2 });
  }

  // Everyone who plays gives their own performance, but it is always the same tune.
  // A story that lists its own music is taken at its word instead (see music).
  function violins(f) {
    const { t, rate, ear, still, melody } = f;
    if (!melody.length || f.scored) return;
    const playing = f.violins ?? f.people.filter((p) => p.pose === 'violin' && !p.moving && p.seated == null);
    for (const v of playing) {
      if (t < v.since || t >= (v.until ?? Infinity)) continue;
      const s = tune(melody, hash(v.who) % PLAYERS, 0.42);
      if (!s) continue;
      const p = f.people.find((q) => q.who === v.who), zone = v.zone ?? p?.zone, o = originOf(zone), h = hear(ear, zone, p?.pos[0] ?? o[0], p?.pos[1] ?? o[1]);
      h.gain *= mix(0.95, 0.27, ear.focus === zone ? ear.open : 0) * still;
      h.cut = Math.min(15000, h.cut * 2);
      h.wet = mix(0.4, 1.15, ear.open);
      h.big = Math.max(h.big, 0.08);
      hold(`violin ${v.who}`, s, h, { pos: t - v.since, rate });
    }
  }

  function speech(f) {
    const { t, rate, a, ear, calm } = f;
    for (const l of f.lines) {
      const p = f.people.find((q) => q.who === l.who), zone = l.zone ?? l.where ?? p?.zone;
      if (a > 12 || !l.text || !zone || l.text.startsWith('(')) continue; // what is in brackets is written, not said
      const pitch = l.pitch ?? p?.pitch ?? pitchOf(l.who), key = `line ${l.who} ${l.t}`;
      const s = lib.get(key, (sr) => murmur(l.text, pitch, l.dur ?? 3, sr, l.who, l.mood ?? p?.mood), { rate: 24000, rank: zone === ear.focus ? 0 : 2 });
      if (!s) continue;
      const o = originOf(zone), h = hear(ear, zone, p?.pos[0] ?? o[0], p?.pos[1] ?? o[1]);
      h.gain *= 0.38 * calm;
      // Never clear enough for words, only for company
      h.cut = Math.min(h.cut * 1.3, 3000);
      hold(key, s, h, { tau: 0.08, pos: t - l.t, rate, kind: 'line' });
    }
  }

  // Something with a beginning. At life speed it keeps to the clock. If the night is
  // hurrying it is set off in passing, with the moment itself landing on the picture.
  function happen({ t, rate, a }, key, sound, when, onset, h) {
    const s = held.get(key), pos = t - when + onset, life = a <= 1.1;
    if (!sound || a > 300) return;
    const d = sound.buffer.duration, go = (from) => hold(key, sound, h, { tau: 0.01, pos: from, rate, kind: 'event' });
    if (s) {
      if (!s.tape.over && (s.tape.run || s.tape.rest !== null || (life && pos >= 0 && pos < d))) go(pos);
    } else if (life && a > 0.04 && pos >= 0 && pos < d) go(pos);
    else if (!life && crossed(t, when)) go(rate < 0 ? Math.min(d - 0.01, onset + 1.6) : Math.max(0, onset - 0.02));
  }
  const crossed = (t, when) => !!last && Math.abs(t - last.t) < 300 && (last.t < when) !== (t < when);

  // 9:47
  function blackout(f) {
    const { t, a, rate, ear, power, dead, still } = f, h = flat(0.62, curve(9000, 6500, ear.open), 0.3, 0.1), brief = a > 4;
    if (brief && !held.has('death')) happen(f, 'death', lib.ready.get('drop'), BLACKOUT.from, F.DROP_AT, h);
    else happen(f, 'death', lib.ready.get('death'), BLACKOUT.from, F.DEATH_AT, h);
    if (brief && !held.has('birth')) happen(f, 'birth', lib.ready.get('lift'), BLACKOUT.to, F.LIFT_AT, h);
    else happen(f, 'birth', lib.ready.get('birth'), BLACKOUT.to + F.BIRTH_AT, F.BIRTH_AT, h);
    if (last && a < 3 && Math.abs(power - last.power) > 0.3 && !dead) once(`relay${Math.abs(Math.round(t * 13)) % 3}`, flat(0.07, 5000, 0.4), rate < 0);
    // After a loud thing stops, the ear goes on by itself for a while
    const gone = t - BLACKOUT.from, ringing = dead && gone > 0 ? smooth((gone - 1) / 3) * Math.exp(-Math.max(0, gone - 4) / 26) : 0, s = ringing > 0.01 && bed('ring', STREET.ring, 0.5);
    if (s) hold('ring', s, flat(0.02 * ringing * still), { tau: 0.4 });
  }

  // A church somewhere tells the hour, so you always know roughly where you are
  function bells(f) {
    const { t, a, rate, ear } = f, bell = lib.get('bell', F.bell, { rate: 16000, rank: 2.5 });
    const toll = (k) => ({ ...flat(0.15 * k * mix(1, 0.35, ear.open), curve(1300, 600, ear.open), 0.8), pan: 0.55 });
    const hour = Math.round(t / 3600), at = hour * 3600;
    if (!bell || Math.abs(t - at) > 60 || hour > 6) return;
    if (a <= 1.1) for (let i = 0; i < 6 + hour; i++) happen(f, `bell ${hour} ${i}`, bell, at + i * 2.7, 0, toll(1));
    else if (a < 300 && crossed(t, at)) for (const [i, k] of (rate < 0 ? [1] : [1, 0.7, 0.45]).entries()) once('bell', toll(k), rate < 0, { onset: 0.03, wait: i * 2.4 });
  }

  // The story's own noises, each one made shortly before it is due
  function noises(f) {
    const { t, a, rate, ear, calm } = f, soon = 40 + a * 6;
    for (const e of f.listed) {
      const { key, when, where, name, seconds = 0 } = e;
      if (e.score || e.from || t < when - soon || t > when + seconds + soon) continue;
      const def = EVENTS[name], sound = lib.get(`event ${name} ${e.nth ?? 0}`, making(e), { rate: def.rate, rank: 1 }), o = originOf(where);
      const h = ALL.has(where) ? flat(0.6, curve(5000, 3800, ear.open), 0.35) : hear(ear, where, o[0] + aside(where, key), o[1]);
      h.gain *= def.say * (e.level ?? 1) * calm;
      if (h.gain < 0.002) continue;
      if (!seconds) happen(f, key, sound, when, def.onset ?? 0.004, h);
      else if (sound && t >= when && t < when + seconds) hold(key, sound, h, { pos: t - when, rate });
    }
  }

  // The music a story lists. Each piece is made ahead of time, nearest first, and the ones left behind are let go.
  function music(f) {
    const { t, a, rate, ear, still, melody, now } = f;
    if (!f.scored || !melody.length) return;
    const all = f.listed.filter((e) => e.score), piece = (e) => `music ${JSON.stringify(e.score)} ${hash(e.where) % PLAYERS} ${!!e.seconds}`;
    const ends = (e) => e.when + (e.seconds ?? lengthOf(e.score, melody)), away = (e) => (t < e.when ? e.when - t : Math.max(0, t - ends(e)) * 3);
    if (now >= sought) {
      sought = now + 0.5;
      const near = [...new Map(all.sort((x, y) => away(x) - away(y)).map((e) => [piece(e), e])).entries()].slice(0, AHEAD);
      for (const [i, [name, e]] of near.entries()) lib.get(name, playScore(e.score, melody, hash(e.where) % PLAYERS, !!e.seconds), { rate: MUSIC[e.score.name].rate, rank: away(e) < 60 + 10 * a ? 0.42 : 5 + i / 10 });
      const keep = new Set(near.map(([name]) => name));
      for (const name of pieces) if (!keep.has(name)) { lib.ready.delete(name); lib.jobs.delete(name); }
      pieces = [...keep];
    }
    // One thing at a time in each room: whatever was begun last
    const latest = new Map();
    f.wanting = false;
    for (const e of all) if (t >= e.when && (latest.get(`${e.where} ${e.score.name}`)?.when ?? -1) < e.when) latest.set(`${e.where} ${e.score.name}`, e);
    const windows = f.listed.filter((e) => e.from && e.where === ear.focus && t >= e.when && t < e.when + (e.seconds ?? 10));
    for (const e of latest.values()) {
      const sound = lib.ready.get(piece(e)), def = MUSIC[e.score.name], o = originOf(e.where), h = hear(ear, e.where, o[0] + aside(e.where, e.score.name), o[1]);
      if (t >= ends(e)) { if (e.seconds) continue; } else if (!sound) f.wanting = true;
      if (!sound) continue;
      // A wall takes the top off music but not the tune, once you are close enough to be listening
      const next = ear.focus !== e.where;
      h.gain *= (next ? mix(0.95, 1.2, ear.s) : mix(0.95, def.say, ear.open)) * (e.level ?? 1);
      h.cut = Math.min(15000, h.cut * (next ? mix(2, 3.2, ear.s) : 2));
      h.wet = mix(0.4, 1.15, ear.open);
      h.big = Math.max(h.big, 0.08);
      // Through an open window it comes round by the street, thin and late
      const way = windows.find((w) => w.from === e.where), out = way && afar(ear);
      if (out && out.gain * (way.level ?? 1) > h.gain) Object.assign(h, out, { gain: out.gain * (way.level ?? 1) });
      h.gain *= still;
      if (e.seconds) hold(e.key, sound, h, { pos: t - e.when, rate });
      else happen(f, e.key, sound, e.when, 0.004, h);
    }
  }

  // Before the tap there is nothing to play, but plenty to make
  function prepare({ rooms, melody, scored }) {
    if (melody.length && !scored) for (let i = 0; i < PLAYERS; i++) tune(melody, i, 4 + i);
    if (melody.length) lib.get('cue solved', (sr) => F.CUES.solved(sr, melody), { rank: 7 });
    for (const r of rooms) for (const name of humsOf(r)) bed(name, ROOMS[name], 6);
  }

  function update({ t = 0, rate = 1, focus = null, k = 0, rooms = [], people: cast = [], power = isBlackout(t) ? 0 : 1, melody = [], violins: players = null, lines = [], events = [] } = {}) {
    const listed = timetable(events), scored = listed.some((e) => e.score);
    prepare({ rooms, melody, scored });
    if (!ctx) return lib.work(budget * 2); // the title has little else to do
    frame++;
    const now = ctx.currentTime;
    flow = last ? settle(flow, rate, now - last.now) : Math.asinh(rate);
    if (Math.abs(flow) > 0.3) way = Math.sign(flow);
    const pace = flow * way > 0 ? Math.sinh(flow) : 0, a = Math.abs(pace), fast = smooth(Math.log2(Math.max(1, a / 50)) / 6);
    const f = {
      t, now, a, fast, power, rooms, melody, lines, listed, scored, rate: pace, people: cast, violins: players,
      ear: listener(focus, clamp(k)), dead: power < 0.02,
      dulled: power < 0.02 ? mix(0.3, 1, smooth((t - BLACKOUT.from - 6) / 45)) : 1, // after a bang the ear takes a while to open again
      still: 1 / (1 + 1.2 * fast), // everything gives way as time takes over
      calm: a > 200 ? 0 : 1 / (1 + Math.max(0, a - 1) / 45),
    };
    for (const n of ['room', 'hall']) bus[n].buffer ??= lib.ready.get(n)?.buffer ?? null;
    for (const part of [street, mains, interiors, people, violins, speech, blackout, bells, noises, music]) part(f);
    for (const [key, s] of held) if (s.frame !== frame) release(key, s, s.tape && !key.startsWith('violin') ? 0.15 : 0.45);
    later = later.filter((l) => l.at > now || void l.fn());
    last = { t, power, melody, now };
    lib.work(f.wanting ? budget * 2 : budget); // after a jump into the middle of a tune, it is worth hurrying
  }

  function cue(name) {
    const c = CUE[name];
    if (!ctx || !c) return;
    const play = () => {
      const s = lib.get(`cue ${c}`, (sr) => F.CUES[c](sr, last?.melody), { rank: 0 });
      if (!s) return false;
      const n = ctx.createBufferSource();
      n.buffer = s.buffer;
      n.connect(bus.cues);
      n.start();
      return true;
    };
    // The first time, it may still be on the bench
    let tries = 0;
    const attempt = () => { if (!play() && ++tries < 90) after(0.03, attempt); };
    attempt();
  }

  function setVolume(v) {
    level = clamp(v);
    if (ctx) glide(volume.gain, level, 0.04);
  }

  function stop() {
    if (!ctx) return;
    const old = ctx;
    ctx = null;
    volume.gain.cancelScheduledValues(old.currentTime);
    volume.gain.setTargetAtTime(0, old.currentTime, 0.06);
    if (context) return;
    document.removeEventListener('visibilitychange', hush);
    setTimeout(() => old.close(), 400);
  }

  return { start, update, cue, setVolume, stop, get waiting() { return lib.jobs.size; }, has: (name) => lib.ready.has(name) };
}
