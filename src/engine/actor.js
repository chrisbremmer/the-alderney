// Turns a person's place in the story into a body pose. Like the story itself it
// depends only on the time asked for, so motion is identical forwards and backwards.
import { POSES, blend } from './poses.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const poseOf = (p) => (POSES[p.pose] ?? POSES.stand)(p.phase);

export function act(sim, who, t) {
  const p = sim.person(who, t);
  // Average a little time either side, so corners become curves and turns take a step or two.
  let sx = 0, sz = 0; const pos = [0, 0, 0], N = 7, W = 0.28;
  for (let i = 0; i < N; i++) {
    const q = sim.person(who, Math.max(0, t + W * ((2 * i) / (N - 1) - 1)));
    sx += Math.sin(q.facing); sz += Math.cos(q.facing);
    const same = q.zone === p.zone || q.moving;
    for (let j = 0; j < 3; j++) pos[j] += (same ? q.pos : p.pos)[j] / N;
  }
  const facing = Math.hypot(sx, sz) > 0.2 ? Math.atan2(sx, sz) : p.facing;
  let angles;
  if (p.moving) {
    const start = p.was ? poseOf(p.was) : POSES.stand(t), slow = p.was ? 0.7 : 0.45;
    angles = POSES.walk(p.phase);
    if (p.phase < slow) angles = blend(start, angles, p.phase / slow);
    if (p.left < 0.45) angles = blend(POSES.stand(t), angles, p.left / 0.45);
  } else if (p.seated != null) {
    // Leaning forwards is what makes getting up look like effort.
    angles = blend(POSES.stand(t), poseOf(p), p.seated);
    const lean = Math.sin(Math.PI * p.seated) * 24;
    angles.spine = [(angles.spine?.[0] ?? 0) + lean, angles.spine?.[1] ?? 0, angles.spine?.[2] ?? 0];
  } else {
    const k = p.phase / 0.6, seat = sim.nav.place(p.spot).seat;
    angles = k < 1 && !seat ? blend(POSES.stand(t), poseOf(p), k) : poseOf(p);
  }
  return { ...p, pos, facing: wrap(facing), angles };
}

// Building coordinates (y up, z towards the street) to a room's own (z up, y inwards).
export const toRoom = ([x, y, z], [ox, oy]) => [x - ox, -z, y - oy];
