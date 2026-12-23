// Small people who read by silhouette and gesture. One draw call each.
import * as THREE from 'three';
import { Builder } from './builder.js';
import { roomMaterial } from '../engine/roomMaterial.js';

const B = { hips: 0, torso: 1, head: 2, armL: 3, armR: 4, foreL: 5, foreR: 6, legL: 7, legR: 8, shinL: 9, shinR: 10, handL: 11, handR: 12 };
// Things people carry. Drawn around the right hand, or between both hands for a book.
const HELD = {
  book: (b) => { for (const s of [-1, 1]) { b.box([0.13, 0.19, 0.012], { at: [0.115 + s * 0.064, -0.13, 0.05], rot: [-0.35, s * 0.35, 0], bone: B.handR, color: '#7d2f3b' }); b.box([0.118, 0.175, 0.014], { at: [0.115 + s * 0.06, -0.122, 0.042], rot: [-0.35, s * 0.35, 0], bone: B.handR, color: '#efe5cc' }); } },
  can: (b) => { b.cyl(0.06, 0.07, 0.13, { at: [0, -0.2, 0.03], bone: B.handR, color: '#2f6a62', gloss: 0.8 }); b.tube([[0, -0.16, 0.09], [0, -0.1, 0.18], [0, -0.03, 0.26]], 0.012, { bone: B.handR, color: '#2f6a62', gloss: 0.8 }); b.tube([[0, -0.08, -0.03], [0, -0.02, 0.02], [0, -0.07, 0.08]], 0.009, { bone: B.handR, color: '#2f6a62', gloss: 0.8 }); },
  mug: (b) => b.cyl(0.036, 0.034, 0.085, { at: [0, -0.08, 0.05], bone: B.handR, color: '#d9643f', gloss: 0.7 }),
  phone: (b) => b.box([0.07, 0.14, 0.01], { at: [0, -0.12, 0.03], bone: B.handR, color: '#15171c', gloss: 1 }),
  torch: (b) => b.cyl(0.026, 0.018, 0.17, { at: [0, -0.06, 0.02], rot: [Math.PI, 0, 0], bone: B.handR, color: '#1d1f24', gloss: 0.8 }),
};
const HIP = 0.86, KNEE = 0.43, SHOULDER = 0.47, ARM = 0.26, FORE = 0.25;

/* look: { height: 1.7, build: 1, skin, hair, hairStyle: 'short|long|bun|bald|curly|cap', top, bottom, shoes,
           wear: 'sweater|coat|dress|robe|apron', knit: true, beard: false, glasses: false } */
export function createFigure(look, roomUniforms) {
  const o = { height: 1.7, build: 1, skin: '#c98d6b', hair: '#3a2419', hairStyle: 'short', top: '#a8433a', bottom: '#2f3a52', shoes: '#2a2320', wear: 'sweater', ...look };
  const b = new Builder(), w = o.build, topMat = o.knit ? 'knit' : 'fabric';
  const cap = (r0, r1, len, opt) => b.lathe([[0, -len - r1 * 0.7], [r1 * 0.75, -len - r1 * 0.45], [r1, -len], [r0, 0], [r0 * 0.75, r0 * 0.5], [0, r0 * 0.75]], { sides: 12, ...opt });
  // Torso
  b.lathe([[0, -0.1], [0.125 * w, -0.08], [0.145 * w, 0.02], [0.13 * w, 0.2], [0.158 * w, 0.38], [0.15 * w, 0.46], [0.1 * w, 0.52], [0.05, 0.545], [0, 0.55]], { bone: B.torso, color: o.top, mat: topMat, sides: 16 });
  b.cyl(0.042, 0.046, 0.09, { at: [0, 0.51, 0], bone: B.torso, color: o.skin, sides: 10 });
  b.lathe([[0, -0.09], [0.11 * w, -0.07], [0.142 * w, 0.03], [0.13 * w, 0.09], [0, 0.1]], { bone: B.hips, color: o.wear === 'dress' ? o.top : o.bottom, mat: 'fabric', sides: 16 });
  if (o.wear === 'coat' || o.wear === 'dress' || o.wear === 'robe') {
    const l = o.wear === 'coat' ? -0.42 : -0.5;
    b.lathe([[0.235 * w, l], [0.225 * w, l + 0.01], [0.15 * w, 0.06]], { bone: B.hips, color: o.top, mat: topMat, sides: 18 });
  }
  if (o.wear === 'apron') {
    const a = { color: o.apron ?? '#e4d6b4', mat: 'fabric' }, wrap = (r0, r1, len, arc) => new THREE.CylinderGeometry(r0 * w, r1 * w, len, 14, 1, true, -arc / 2, arc);
    b.add(wrap(0.166, 0.158, 0.3, 1.5).translate(0, 0.24, 0), { bone: B.torso, ...a });
    b.add(wrap(0.158, 0.2, 0.42, 2.9).translate(0, -0.14, 0.012), { bone: B.hips, ...a });
    b.add(new THREE.TorusGeometry(0.158 * w, 0.011, 6, 24).rotateX(Math.PI / 2).translate(0, 0.07, 0), { bone: B.hips, color: '#8a3b2c' });
  }
  if (o.hold) HELD[o.hold](b);
  if (o.scarf) b.add(new THREE.TorusGeometry(0.075, 0.034, 8, 16).rotateX(Math.PI / 2).translate(0, 0.52, 0), { bone: B.torso, color: o.scarf, mat: 'knit' });
  // Head, slightly large, with a nose so the profile reads
  b.ball(0.118, { at: [0, 0.03, 0], scale: [0.92, 1.12, 1], bone: B.head, color: o.skin, sides: 18 });
  b.ball(0.02, { at: [0, 0.135, 0.115], bone: B.head, color: o.skin, sides: 8 });
  for (const s of [-1, 1]) b.ball(0.011, { at: [s * 0.042, 0.165, 0.106], bone: B.head, color: '#17110f', gloss: 0.8, sides: 8 });
  const hair = { bone: B.head, color: o.hair, mat: 'fabric' };
  const dome = (r, sy, cut, dz = -0.016) => b.add(new THREE.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, Math.PI * cut).scale(0.96, sy, 1.02).rotateX(-0.42).translate(0, 0.165, dz), hair);
  if (o.hairStyle !== 'bald') dome(0.129, 1.1, 0.52);
  if (o.hairStyle === 'long') b.ball(0.12, { at: [0, -0.07, -0.05], scale: [1, 1.1, 0.62], ...hair });
  if (o.hairStyle === 'bun') b.ball(0.06, { at: [0, 0.245, -0.09], ...hair });
  if (o.hairStyle === 'curly') for (let i = 0; i < 16; i++) { const a = i * 2.4, k = i / 16; b.ball(0.046, { at: [Math.cos(a) * 0.115 * (1 - k * 0.6), 0.13 + k * 0.14, Math.sin(a) * 0.1 * (1 - k * 0.6) - 0.035], sides: 8, ...hair }); }
  if (o.hairStyle === 'cap') { dome(0.136, 1.15, 0.5); b.ball(0.035, { at: [0, 0.29, -0.05], ...hair }); }
  if (o.beard) b.ball(0.075, { at: [0, 0.015, 0.045], scale: [1, 0.95, 0.85], ...hair });
  if (o.glasses) for (const s of [-1, 1]) b.add(new THREE.TorusGeometry(0.03, 0.005, 6, 16).translate(s * 0.042, 0.178, 0.118), { bone: B.head, color: '#1c1a1a', gloss: 0.8 });
  // Limbs hang down from their joint
  for (const [s, arm, fore, hand, leg, shin] of [[1, B.armL, B.foreL, B.handL, B.legL, B.shinL], [-1, B.armR, B.foreR, B.handR, B.legR, B.shinR]]) {
    cap(0.058 * w, 0.046 * w, ARM, { bone: arm, color: o.top, mat: topMat });
    cap(0.045 * w, 0.036, FORE - 0.02, { bone: fore, color: o.top, mat: topMat });
    b.ball(0.04, { at: [0, -0.05, 0], scale: [0.8, 1.1, 1], bone: hand, color: o.skin, sides: 10 });
    cap(0.078 * w, 0.06 * w, HIP - KNEE, { bone: leg, color: o.bottom, mat: 'fabric' });
    cap(0.06 * w, 0.045, KNEE - 0.08, { bone: shin, color: o.bottom, mat: 'fabric' });
    b.box([0.09, 0.07, 0.24], { at: [0, -KNEE, 0.045], r: 0.03, bone: shin, color: o.shoes, gloss: 0.3 });
  }
  const mesh = new THREE.Mesh(b.geometry(), roomMaterial(roomUniforms, true));
  mesh.scale.setScalar(o.height / 1.67);
  mesh.userData.build = w;
  mesh.frustumCulled = false;
  return mesh;
}

// Joint angles: positive swings a limb forward. y drops the hips, lean tips the torso.
const REST = { y: 0, lean: 0, twist: 0, nod: 0, look: 0, armL: 0.05, armR: 0.05, outL: 0.12, outR: 0.12, foreL: 0.15, foreR: 0.15, legL: 0, legR: 0, shinL: 0, shinR: 0, tip: 0 };
const sin = Math.sin;
const SIT = { y: -0.4, legL: 1.5, legR: 1.5, shinL: -1.5, shinR: -1.5 };
export const POSES = {
  stand: (t) => ({ lean: 0.015 * sin(t * 1.3), look: 0.25 * sin(t * 0.23) }),
  walk: (t) => { const p = t * 6.4, s = sin(p); return { y: 0.018 * Math.abs(Math.cos(p)), lean: 0.06, armL: -0.5 * s, armR: 0.5 * s, foreL: 0.35, foreR: 0.35, legL: 0.52 * s, legR: -0.52 * s, shinL: -0.75 * Math.max(0, -Math.cos(p)), shinR: -0.75 * Math.max(0, Math.cos(p)) }; },
  sit: (t) => ({ ...SIT, lean: -0.08 + 0.012 * sin(t * 1.1), armL: 0.55, armR: 0.55, foreL: 0.75, foreR: 0.75, look: 0.2 * sin(t * 0.2) }),
  read: (t) => ({ ...SIT, lean: -0.05, nod: 0.42, armL: 0.42, armR: 0.42, outL: -0.12, outR: -0.12, foreL: 1.3, foreR: 1.3, look: 0.08 * sin(t * 0.5) }),
  eat: (t) => ({ ...SIT, lean: 0.12, nod: 0.12, armL: 0.6, armR: 0.65, foreL: 1.1, foreR: 1.25 + 0.75 * Math.max(0, sin(t * 0.9)) }),
  sleep: () => ({ y: -0.78, tip: -Math.PI / 2, armL: 0.35, foreL: 0.9, legL: 0.3, shinL: -0.5 }),
  cook: (t) => ({ lean: 0.14, nod: 0.3, armL: 0.55, foreL: 0.95, armR: 0.65 + 0.08 * sin(t * 3), foreR: 0.95, outR: 0.1 + 0.12 * Math.cos(t * 3) }),
  wash: (t) => ({ lean: 0.18, nod: 0.35, armL: 0.6 + 0.1 * sin(t * 4), armR: 0.6 - 0.1 * sin(t * 4), foreL: 0.75, foreR: 0.75 }),
  water: (t) => ({ lean: 0.12, nod: 0.2, armR: 0.95 + 0.05 * sin(t * 0.8), foreR: 0.62, outR: 0.05 }),
  phone: (t) => ({ nod: 0.32, armR: 0.5, foreR: 1.75, outR: 0, look: 0.05 * sin(t * 0.6) }),
  call: (t) => ({ armR: 0.75, outR: 0.4, foreR: 2.35, look: 0.35 * sin(t * 0.4), armL: 0.3 + 0.25 * sin(t * 1.7), foreL: 0.8 }),
  dance: (t) => ({ y: -0.03 + 0.03 * sin(t * 5), twist: 0.35 * sin(t * 2.5), lean: 0.04 * sin(t * 5), armL: 1.4 + 0.5 * sin(t * 2.5), armR: 1.4 - 0.5 * sin(t * 2.5), outL: 0.4, outR: 0.4, foreL: 0.9, foreR: 0.9, legL: 0.15 * sin(t * 2.5), legR: -0.15 * sin(t * 2.5) }),
  violin: (t) => ({ look: 0.5, nod: 0.12, armL: 1.35, outL: 0.15, foreL: 1.0, armR: 0.95, outR: 0.45 + 0.3 * sin(t * 1.9), foreR: 1.45 - 0.35 * sin(t * 1.9), lean: 0.05 * sin(t * 0.95), twist: 0.08 * sin(t * 0.95) }),
  search: (t) => ({ y: -0.12, lean: 0.55, nod: -0.05, look: 0.6 * sin(t * 1.4), legL: 0.5, shinL: -0.7, legR: 0.2, shinR: -0.5, armL: 0.7 + 0.2 * sin(t * 2.3), armR: 0.8, foreR: 0.5 }),
  torch: (t) => ({ lean: 0.05, armR: 1.05 + 0.06 * sin(t * 1.1), foreR: 0.35, twist: 0.3 * sin(t * 0.7), look: 0.3 * sin(t * 0.7) }),
  cry: (t) => ({ ...SIT, lean: 0.42 + 0.025 * sin(t * 6), nod: 0.55, armL: 0.95, armR: 0.95, outL: -0.08, outR: -0.08, foreL: 1.75, foreR: 1.75 }),
  hug: () => ({ lean: 0.07, nod: 0.12, armL: 1.25, armR: 1.35, outL: -0.12, outR: -0.12, foreL: 0.7, foreR: 0.7 }),
  kneel: () => ({ y: -0.42, legL: 1.45, shinL: -1.45, legR: 0.05, shinR: -1.55, armL: 0.6, armR: 0.8, foreL: 0.9, foreR: 0.9 }),
  reach: (t) => ({ lean: 0.05, nod: -0.25, armR: 2.6 + 0.08 * sin(t * 1.5), foreR: 0.2, armL: 0.2 }),
  window: (t) => ({ lean: 0.1, armL: 0.75, armR: 0.75, foreL: 0.35, foreR: 0.35, look: 0.3 * sin(t * 0.17) }),
};

const M = () => new THREE.Matrix4(), e = new THREE.Euler();
const joint = (x, y, z, rx, ry = 0, rz = 0) => M().makeRotationFromEuler(e.set(rx, ry, rz, 'YXZ')).setPosition(x, y, z);

export function poseFigure(mesh, pose, t) {
  const make = POSES[pose];
  if (!make) throw new Error(`Unknown pose "${pose}"`);
  const p = { ...REST, ...make(t) }, w = mesh.userData.build ?? 1, out = mesh.material.uniforms.bones.value;
  const hips = joint(0, HIP + p.y, 0, p.tip, 0, 0);
  const torso = hips.clone().multiply(joint(0, 0.06, 0, p.lean, p.twist));
  const head = torso.clone().multiply(joint(0, 0.56, 0.01, p.nod, p.look));
  const limb = (parent, x, y, swing, outward, len, bend) => {
    const a = parent.clone().multiply(joint(x, y, 0, -swing, 0, outward));
    return [a, a.clone().multiply(joint(0, -len, 0, -bend))];
  };
  const [aL, fL] = limb(torso, 0.152 * w, SHOULDER, p.armL, p.outL, ARM, p.foreL);
  const [aR, fR] = limb(torso, -0.152 * w, SHOULDER, p.armR, -p.outR, ARM, p.foreR);
  const [lL, sL] = limb(hips, 0.078 * w, -0.02, p.legL, 0.02, HIP - KNEE, p.shinL);
  const [lR, sR] = limb(hips, -0.078 * w, -0.02, p.legR, -0.02, HIP - KNEE, p.shinR);
  const hand = joint(0, -FORE, 0, 0);
  [hips, torso, head, aL, aR, fL, fR, lL, lR, sL, sR, fL.clone().multiply(hand), fR.clone().multiply(hand)].forEach((m, i) => out[i].copy(m));
}
