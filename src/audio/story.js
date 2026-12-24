// What update() wants to know about the story, worked out from the playable story itself:
//   const heard = hearing(story, sim, mains);
//   ears.update({ t, rate, focus, k, people, lines, ...heard(t) });
import { ROOMS, roomSound } from './beds.js';
import { hash } from './dsp.js';
import { originOf } from './place.js';

// A flat the story says nothing about still has something in it that runs
const USUAL = [['fridge'], ['radiator'], ['fridge', 'clock'], ['clock', 'radiator']];

const NOTHING = [];

// mains: story time to 0..1, so the relays chatter with the lights
export function hearing(story, sim, mains = null) {
  const rooms = story.apartments.map((a) => {
    const lamps = a.lights ?? [], [x, z] = originOf(a.id), named = (n) => n.slice(a.id.length + 1);
    // A thing the story lights or switches, such as a tv or '3B.radio', is heard while it is on
    const things = [
      ...lamps.filter((l) => ROOMS[l.id]).map((l) => ({ name: l.id, sound: l.id, usual: l.on ?? true })),
      ...Object.keys(sim.states).filter((k) => k.startsWith(`${a.id}.`) && !lamps.some((l) => l.id === named(k)) && roomSound(named(k))).map((k) => ({ name: named(k), sound: roomSound(named(k)), usual: false })),
    ];
    const hum = [...new Set([...[].concat(a.hum ?? USUAL[hash(a.id) % USUAL.length]), ...things.map((n) => n.sound)])];
    return { id: a.id, x, z, hum, all: [...lamps.map((l) => ({ name: l.id, sound: l.id, usual: l.on ?? true })), ...things] };
  });
  const levels = (r, t) => Object.fromEntries(r.all.map(({ name, sound, usual }) => [sound, +sim.value(`${r.id}.${name}`, t, usual) || 0]));
  return (t) => ({
    rooms: rooms.map((r) => ({ id: r.id, x: r.x, z: r.z, hum: r.hum, levels: levels(r, t) })),
    melody: story.melody ?? [], events: story.sounds ?? NOTHING,
    ...(mains ? { power: mains(t) } : {}),
  });
}
