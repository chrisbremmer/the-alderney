// Poses as functions of time. Angles are degrees about the building's axes, seen
// from the rest pose: x tips forwards (negative swings a leg forwards), y leans
// sideways, z turns. The body faces -y. root lifts or lowers the hips in metres.
const S = Math.sin, C = Math.cos, pos = (v) => Math.max(0, v);
const breathe = (t) => S(t * 1.55);

export const POSES = {
  stand: (t) => ({ 'arm.L': [4, 14 + breathe(t) * 0.5], 'arm.R': [-3, -15 - breathe(t) * 0.5], 'fore.L': [-16], 'fore.R': [-24, 0, 6], 'hand.L': [-6],
    pelvis: [0, 1.2 * S(t * 0.37)], 'thigh.L': [0, -3 - 1.2 * S(t * 0.37)], 'thigh.R': [-5, 4 - 1.2 * S(t * 0.37)], 'shin.R': [9], spine: [2 + breathe(t) * 0.6, -0.8 * S(t * 0.37), 2],
    chest: [breathe(t) * 0.7], head: [3 + 2 * S(t * 0.31), 0, 10 * S(t * 0.21) + 4 * S(t * 0.53)] }),
  read: (t) => {
    // Every eleven seconds or so a page turns, and now and then she looks up.
    const page = pos(S(((t % 11) / 11) * Math.PI * 9)) * (t % 11 < 1.3 ? 1 : 0), up = Math.max(0, S(t * 0.19) - 0.86) * 7;
    return { root: [0, 0, -0.42], pelvis: [-12], spine: [9 + breathe(t) * 0.7], chest: [9 + breathe(t) * 0.8], neck: [9 - 6 * up], head: [9 - 12 * up, 0, 5 + 2.5 * S(t * 0.9) * (1 - up) + 16 * up],
      'thigh.L': [-74, -4], 'thigh.R': [-77, 3], 'shin.L': [84], 'shin.R': [80 + 2 * S(t * 0.4)], 'foot.L': [3], 'foot.R': [-5 * pos(S(t * 0.7))],
      'arm.L': [-24, 17], 'arm.R': [-26 - 5 * page, -17 - 4 * page], 'fore.L': [-58, 0, -41], 'fore.R': [-58 - 7 * page, 0, 41 + 16 * page], 'hand.L': [6], 'hand.R': [6, 0, 14 * page] };
  },
  walk: (t, stride = 1) => {
    const p = t * 6.1, a = S(p), knee = (q) => 7 + 52 * pos(C(q - 0.25)) ** 1.6 + 9 * pos(-S(q)) ** 2;
    return { root: [0, 0, -0.028 + 0.02 * Math.abs(C(p))], pelvis: [2, 2.2 * C(p), 6 * a * stride], spine: [2.5, -2 * C(p), -6 * a * stride], chest: [1, 0, -6 * a * stride], neck: [-1], head: [-1, 0, 6 * a * stride],
      'thigh.L': [-22 * a * stride - 4], 'thigh.R': [22 * a * stride - 4], 'shin.L': [knee(p)], 'shin.R': [knee(p + Math.PI)], 'foot.L': [-6 * a - 6 * C(p)], 'foot.R': [6 * a + 6 * C(p)],
      'arm.L': [21 * a * stride, 15], 'arm.R': [-21 * a * stride, -15], 'fore.L': [-18 - 9 * pos(-a)], 'fore.R': [-18 - 9 * pos(a)] };
  },
  water: (t) => ({ 'arm.R': [-48 + 2 * S(t * 0.8), -6], 'fore.R': [-38, 0, 8], 'hand.R': [14 + 5 * S(t * 0.8)], 'arm.L': [2, 14], 'fore.L': [-22], spine: [6 + breathe(t) * 0.5], chest: [4], neck: [8], head: [12, 0, -8 + 3 * S(t * 0.6)], 'thigh.R': [-4], 'shin.R': [6], 'thigh.L': [2, -3] }),
  window: (t) => ({ 'arm.L': [-6, 15], 'arm.R': [-34, -8], 'fore.L': [-20], 'fore.R': [-88, 0, 34], spine: [1 + breathe(t) * 0.6], head: [-2 + 3 * S(t * 0.23), 0, 14 * S(t * 0.15)], 'thigh.L': [0, -3], 'thigh.R': [-6, 3], 'shin.R': [11] }),
};

const ease = (k) => k * k * (3 - 2 * k);
export function blend(a, b, k) {
  k = ease(Math.min(1, Math.max(0, k)));
  const out = {};
  for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) out[n] = [0, 1, 2].map((i) => (a[n]?.[i] ?? 0) * (1 - k) + (b[n]?.[i] ?? 0) * k);
  return out;
}
