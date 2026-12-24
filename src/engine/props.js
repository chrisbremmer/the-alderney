// Things people hold. Each is one small mesh, lit by the same lamps, reach and shadows as
// the person holding it (see person.js), and it casts its shadow on them too.
//
//   giveJoints(person);                        once, before the person is first drawn
//   handProps(person, 'read', phase, options);  after person.pose(...), every frame, with what the pose was given
//
// or one at a time, with makeProp(name) and holdProp(mesh, person, pose, t, seed).
//
// Props are built in metres with z up and -y forwards, the way they would be if held in front of you.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOX, HAND, SURFACES, UKULELE, VIOLIN, bowing, wrapping } from './poses.js';
import { LAMPS } from './person.js';

const { PI, sin, cos } = Math, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const vertex = /* glsl */ `
attribute vec3 tone; attribute vec4 stuff; attribute float part; uniform mat4 hold; uniform mat4 parts[PARTS];
varying vec3 vN, vW, vP, vC; varying vec4 vS;
void main() { mat4 m = hold * parts[int(part + .5)]; vec4 w = m * vec4(position, 1.); vW = w.xyz; vN = mat3(m) * normal; vP = position; vC = tone; vS = stuff; gl_Position = projectionMatrix * modelViewMatrix * w; }`;
// stuff: roughness, metal, glow, and a kind: 1 wood, 2 print, 3 cloth, 4 clear, 5 flame, 6 screen
const fragment = /* glsl */ `
precision highp sampler3D;
varying vec3 vN, vW, vP, vC; varying vec4 vS;
uniform sampler3D reachA, reachB; uniform sampler2D sh0, sh1; uniform mat4 shM[2]; uniform int shL[2]; uniform vec3 shP[2];
uniform vec3 lampAt[${LAMPS}], lampColor[${LAMPS}], ambient, viewer, eye; uniform float asDepth, now, lit;
float h(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h(i), h(i + vec3(1, 0, 0)), f.x), mix(h(i + vec3(0, 1, 0)), h(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h(i + vec3(0, 0, 1)), h(i + vec3(1, 0, 1)), f.x), mix(h(i + vec3(0, 1, 1)), h(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float held(sampler2D m, mat4 M, vec3 from, vec3 n) {
  vec3 w = vW + n * .006; vec4 c = M * vec4(w, 1.); vec2 q = c.xy / c.w * .5 + .5; float d = length(w - from) - .008, s = 0., a = h(vec3(gl_FragCoord.xy, 1.)) * 6.283; vec2 r = vec2(cos(a), sin(a));
  for (int i = 0; i < 5; i++) { float f = sqrt((float(i) + .5) / 5.) * .009; vec2 o = vec2(cos(float(i) * 2.4), sin(float(i) * 2.4)) * f; s += step(d, texture2D(m, q + vec2(o.x * r.x - o.y * r.y, o.x * r.y + o.y * r.x)).r); }
  return s / 5.;
}
void main() {
  if (asDepth > .5) { if (vS.w > 3.5 && vS.w < 5.5) discard; gl_FragColor = vec4(length(vW - eye), 0., 0., 1.); return; }
  int kind = int(vS.w + .5); vec3 n = normalize(vN), v = normalize(viewer - vW); if (dot(n, v) < 0.) n = -n;
  vec3 base = vC * vC; float fine = clamp(1.4 - length(fwidth(vP)) * 300., 0., 1.);
  if (kind == 1) base *= .72 + .5 * noise(vP * vec3(60., 9., 60.)) + .12 * noise(vP * vec3(400., 40., 400.)) * fine;
  if (kind == 2 && vN.z > -9.) { vec2 q = vec2(abs(vP.x), vP.y); float row = q.y * 118., word = noise(vec3(q.x * 170., floor(row), 3.)), in_ = step(.016, q.x) * step(q.x, .112 - .04 * step(.86, h(vec3(floor(row), 1., 2.)))) * step(abs(q.y), .078);
    base *= mix(1., mix(.45, 1., step(.45, abs(fract(row) - .5) * 1.7 + .2 * step(word, .28))), in_ * .8); }
  if (kind == 3) base *= .86 + .28 * noise(vP * 700.) * fine;
  vec3 rp = (vW - vec3(-2.6, 0., 0.)) / vec3(5.2, 4.4, 2.9); vec4 ra = texture(reachA, rp), rb = texture(reachB, rp);
  vec3 sum = vec3(0.), spec = vec3(0.); float a2 = pow(max(vS.x, .08), 4.); vec3 f0 = mix(vec3(.04), base, vS.y);
  for (int i = 0; i < ${LAMPS}; i++) {
    vec3 l = lampAt[i] - vW; float q = dot(l, l); l /= sqrt(q); vec3 e = lampColor[i] / max(q, .05) * (i < 4 ? ra[i] : rb[i - 4]);
    if (i == shL[0]) e *= held(sh0, shM[0], shP[0], n); else if (i == shL[1]) e *= held(sh1, shM[1], shP[1], n);
    float nl = dot(n, l), wrap = kind == 5 ? 1. : kind == 2 ? .35 : .06; sum += e * max((nl + wrap) / (1. + wrap), 0.);
    vec3 hv = normalize(l + v); float nh = max(dot(n, hv), 0.), den = nh * nh * (a2 - 1.) + 1.;
    spec += e * max(nl, 0.) * a2 / (3.14159 * den * den) * (f0 + (1. - f0) * pow(1. - max(dot(hv, v), 0.), 5.));
  }
  float nv = max(dot(n, v), 0.), edge = pow(1. - nv, 4.); vec3 r = reflect(-v, n);
  // What a shiny thing mirrors: a room that is lighter above than below
  vec3 mirror = (ambient * 1.6 + sum * .05) * mix(.35, 1.5, smoothstep(-.6, .8, r.z)) * (f0 + (1. - f0) * edge) * (1. - vS.x * .7);
  vec3 c = base * (1. - vS.y) * (sum / 3.14159 + ambient * (.7 + .3 * n.z)) + spec / 3.14159 + mirror;
  float alpha = 1.;
  if (kind == 4) { alpha = clamp(.05 + .75 * pow(1. - nv, 2.5) + dot(spec, vec3(.4)), 0., 1.); c = mirror * 2.2 + spec / 3.14159 + ambient * .25 + sum * .012; }
  if (kind == 5) { float k = smoothstep(.0, 1., vS.z); c = mix(vec3(9., 3.4, .7), vec3(.5, .7, 1.8), smoothstep(.25, .0, k)) * (.5 + .9 * nv) * (.92 + .08 * sin(now * 23.)); }
  else if (kind == 6) { vec2 q = vP.xz; float row = floor(q.y * 95.); float on = step(abs(q.x), .029) * step(.22, h(vec3(row, 4., 4.))) * step(q.x, -.02 + .05 * h(vec3(row, 1., 1.))); c += lit * vS.z * mix(vec3(.42, .58, .95), vec3(.12, .16, .26), on * .8); }
  else c += vC * vS.z;
  gl_FragColor = vec4(c, alpha);
}`;

// --- building ------------------------------------------------------------------------
const tint = new THREE.Color();
// One piece of a prop: a shape, its colour (as seen, not linear), and what it is made of.
// part: which moving part it belongs to, for a prop that has them.
function piece(g, color, { rough = 0.6, metal = 0, glow = 0, kind = 0, part = 0, at = [0, 0, 0], turn = [0, 0, 0], size = [1, 1, 1] } = {}) {
  g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv');
  g.applyMatrix4(new THREE.Matrix4().compose(V(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), V(...size)));
  const n = g.attributes.position.count, tone = new Float32Array(n * 3), stuff = new Float32Array(n * 4); tint.set(color);
  for (let i = 0; i < n; i++) { tone.set([Math.sqrt(tint.r), Math.sqrt(tint.g), Math.sqrt(tint.b)], i * 3); stuff.set([rough, metal, typeof glow === 'function' ? glow(g.attributes.position, i) : glow, kind], i * 4); }
  g.setAttribute('tone', new THREE.BufferAttribute(tone, 3)); g.setAttribute('stuff', new THREE.BufferAttribute(stuff, 4)); g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1)); return g;
}
const up = [PI / 2, 0, 0]; // three's cylinders and lathes stand along y; ours stand along z
const rod = (r, l, r2 = r, n = 20) => new THREE.CylinderGeometry(r2, r, l, n);
const lathe = (pts, n = 36) => new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), n);
const tube = (pts, r, n = 24, m = 8) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), n, r, m);
// A box with soft edges
function box(x, y, z, r = 0.004) {
  const s = new THREE.Shape(), a = x / 2 - r, b = y / 2 - r; s.absarc(a, b, r, 0, PI / 2); s.absarc(-a, b, r, PI / 2, PI); s.absarc(-a, -b, r, PI, 1.5 * PI); s.absarc(a, -b, r, 1.5 * PI, 2 * PI);
  const e = Math.min(r * 0.6, z / 3), g = new THREE.ExtrudeGeometry(s, { depth: z - 2 * e, bevelThickness: e, bevelSize: e * 0.8, bevelOffset: -e * 0.8, bevelSegments: 2, curveSegments: 5 }); g.translate(0, 0, -z / 2 + e); return g;
}
// A sheet with thickness, bent by z = f(x, y)
function sheet(w, h, f, thick = 0.0006, n = 16, m = 6, x0 = -w / 2) {
  const g = new THREE.BoxGeometry(w, h, thick, n, m, 1), p = g.attributes.position; g.translate(x0 + w / 2, 0, 0); for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + f(p.getX(i), p.getY(i))); g.computeVertexNormals(); return g;
}
const BRASS = { rough: 0.3, metal: 1 }, STEEL = { rough: 0.22, metal: 1 }, WOOD = { rough: 0.45, kind: 1 };

// Outline of a fiddle or ukulele body: half widths along its length, 0 at the bottom and 1 at the neck.
function body(length, widths, depth) {
  const right = new THREE.CatmullRomCurve3(widths.map(([u, w]) => V(w, u * length, 0)), false, 'centripetal').getPoints(40), s = new THREE.Shape();
  right.forEach((p, i) => (i ? s.lineTo(p.x, p.y) : s.moveTo(p.x, p.y))); right.reverse().forEach((p) => s.lineTo(-p.x, p.y));
  const g = new THREE.ExtrudeGeometry(s, { depth: depth - 0.006, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2 }); g.translate(0, 0, -depth / 2 + 0.003); return g;
}

const PART = Object.fromEntries(['box', 'base', 'left', 'leftTop', 'right', 'rightTop', 'near', 'far', 'across', 'along', 'bow'].map((n, i) => [n, i]));
const MAKE = {
  book: () => [-1, 1].flatMap((s) => {
    const bend = (rise, lift) => (x) => { const t = Math.abs(x) / 0.142; return lift + rise * sin(PI * Math.min(1, t * 1.1) * 0.62) + 0.022 * t; };
    return [piece(sheet(0.142, 0.212, bend(0.012, -0.012), 0.0026, 14, 1, s < 0 ? -0.142 : 0), '#1f4a50', { rough: 0.55, kind: 3 }), piece(sheet(0.134, 0.2, bend(0.026, -0.008), 0.009, 18, 1, s < 0 ? -0.134 : 0), '#e8ddc4', { rough: 0.85, kind: 2 })];
  }),
  torch: () => [
    piece(lathe([[0, -0.085], [0.0145, -0.085], [0.016, -0.08], [0.016, 0.035], [0.017, 0.04], [0.0245, 0.062], [0.0255, 0.066], [0.0255, 0.086], [0.0225, 0.088], [0.0215, 0.082]]), '#23262b', { rough: 0.38, metal: 0.55, turn: [PI, 0, 0] }),
    ...[-0.06, -0.045, -0.03, -0.015, 0, 0.015].map((z) => piece(new THREE.TorusGeometry(0.0162, 0.0011, 6, 28), '#15171a', { rough: 0.5, metal: 0.4, turn: up, at: [0, -z, 0] })),
    piece(rod(0.0215, 0.002), '#fff1d6', { glow: 7, turn: [0, 0, 0], at: [0, -0.083, 0] }), piece(box(0.008, 0.018, 0.005, 0.002), '#b0402c', { rough: 0.5, at: [0, -0.012, 0.0165] }),
  ],
  phone: () => [piece(box(0.072, 0.148, 0.008, 0.009), '#14161b', { rough: 0.25, metal: 0.3, turn: up }), piece(new THREE.PlaneGeometry(0.066, 0.14), '#8fb4ff', { rough: 0.08, glow: 1.5, kind: 6, turn: [-PI / 2, 0, 0], at: [0, 0.0043, 0] }), piece(box(0.02, 0.026, 0.003, 0.005), '#0c0d10', { rough: 0.15, metal: 0.3, turn: up, at: [-0.02, -0.005, 0.052] })],
  candle: () => [
    piece(lathe([[0, 0], [0.043, 0], [0.047, 0.004], [0.046, 0.008], [0.032, 0.01], [0.013, 0.019], [0.0095, 0.03], [0.0125, 0.045], [0.0095, 0.06], [0.0095, 0.09], [0.014, 0.1], [0.022, 0.106], [0.022, 0.11], [0.0135, 0.111], [0.0135, 0.126], [0.0118, 0.127]]), '#c79a4b', { ...BRASS, turn: up }),
    piece(lathe([[0.0112, 0.108], [0.0112, 0.226], [0.0098, 0.231], [0.006, 0.2285], [0, 0.227]]), '#efe4cb', { rough: 0.5, glow: (p, i) => 0.55 * Math.max(0, (p.getZ(i) - 0.17) / 0.06), turn: up }),
    piece(tube([[0.0112, 0, 0.226], [0.0128, 0.001, 0.215], [0.0118, 0.001, 0.196]], 0.0022, 8, 6), '#f2e8d2', { rough: 0.45 }), piece(rod(0.0008, 0.012, 0.0008, 6), '#1a1210', { turn: up, at: [0, 0, 0.232] }),
    piece(lathe([[0, 0], [0.0042, 0.004], [0.0056, 0.011], [0.0042, 0.021], [0.0018, 0.032], [0, 0.04]], 14), '#ffb347', { kind: 5, glow: (p, i) => (p.getZ(i) - 0.232) / 0.03, turn: up, at: [0, 0, 0.234] }),
  ],
  mug: (c = '#b9503a') => [piece(lathe([[0, 0], [0.034, 0], [0.038, 0.003], [0.0405, 0.012], [0.041, 0.09], [0.0405, 0.093], [0.0385, 0.093], [0.0375, 0.09], [0.037, 0.012], [0, 0.01]]), c, { rough: 0.18, turn: up }), piece(tube([[0.039, 0, 0.076], [0.058, 0, 0.08], [0.069, 0, 0.062], [0.065, 0, 0.037], [0.053, 0, 0.022], [0.039, 0, 0.02]], 0.0052, 26, 10), c, { rough: 0.18 }), piece(rod(0.0374, 0.001, 0.0374, 30), '#241208', { rough: 0.06, turn: up, at: [0, 0, 0.078] })],
  can: () => {
    const c = '#4d7a63', m = { rough: 0.4, metal: 0.15 };
    return [piece(lathe([[0, 0], [0.066, 0], [0.069, 0.004], [0.066, 0.1], [0.062, 0.122], [0.048, 0.13], [0.046, 0.127]]), c, { ...m, turn: up }), piece(tube([[0, -0.055, 0.03], [0, -0.11, 0.06], [0, -0.165, 0.125], [0, -0.215, 0.168]], 0.0085, 24, 12), c, m), piece(rod(0.012, 0.03, 0.026, 22), c, { ...m, turn: [-0.86, 0, 0], at: [0, -0.226, 0.176] }), piece(rod(0.0255, 0.003, 0.0255, 22), '#c8a45a', { ...BRASS, turn: [-0.86, 0, 0], at: [0, -0.2375, 0.186] }),
      piece(tube([[0, 0.063, 0.028], [0, 0.105, 0.05], [0, 0.118, 0.11], [0, 0.085, 0.165], [0, 0.02, 0.178], [0, -0.028, 0.128]], 0.0075, 36, 10), c, m), piece(new THREE.TorusGeometry(0.0665, 0.002, 6, 40), '#c8a45a', { ...BRASS, at: [0, 0, 0.1] })];
  },
  spoon: () => [piece(tube([[0, 0, 0.16], [0.0006, 0, 0.06], [0, 0.001, -0.05], [0, 0.003, -0.1]], 0.0058, 24, 10), '#b98250', WOOD), piece(new THREE.SphereGeometry(1, 20, 12), '#a56f40', { ...WOOD, size: [0.024, 0.0075, 0.036], at: [0, 0.004, -0.128] })],
  fork: () => [piece(tube([[0, 0.002, 0.1], [0, 0, 0.03], [0, -0.003, -0.03], [0, 0, -0.055]], 0.0028, 20, 8), '#c9ccd1', { ...STEEL, size: [1.7, 1, 1] }), piece(box(0.02, 0.026, 0.0022, 0.006), '#c9ccd1', { ...STEEL, turn: up, at: [0, 0, -0.064] }), ...[-0.0075, -0.0025, 0.0025, 0.0075].map((x) => piece(tube([[x, 0, -0.073], [x, 0.001, -0.095], [x, -0.003, -0.11]], 0.0011, 8, 6), '#c9ccd1', STEEL))],
  pen: () => [piece(lathe([[0, -0.066], [0.0008, -0.066], [0.0036, -0.052], [0.0048, -0.045], [0.005, 0.06], [0.0042, 0.066], [0, 0.067]], 16), '#1d2a4a', { rough: 0.2, turn: up }), piece(new THREE.TorusGeometry(0.005, 0.0007, 6, 18), '#c79a4b', { ...BRASS, at: [0, 0, 0.012] }), piece(box(0.0022, 0.0016, 0.036, 0.0006), '#c79a4b', { ...BRASS, at: [0, 0.0062, 0.042] })],
  plate: () => [piece(lathe([[0, 0], [0.05, 0], [0.055, 0.003], [0.085, 0.008], [0.115, 0.017], [0.117, 0.019], [0.114, 0.0195], [0.084, 0.0105], [0.056, 0.0055], [0, 0.005]], 48), '#e9e6dc', { rough: 0.12, turn: up }), piece(new THREE.TorusGeometry(0.107, 0.0012, 5, 60), '#3b5d86', { rough: 0.15, at: [0, 0, 0.0166] })],
  violin: () => {
    const v = { rough: 0.2, kind: 1 }, L = 0.355;
    return [piece(body(L, [[0, 0.001], [0.004, 0.035], [0.05, 0.078], [0.2, 0.103], [0.34, 0.088], [0.41, 0.07], [0.43, 0.066], [0.54, 0.055], [0.64, 0.063], [0.66, 0.067], [0.74, 0.079], [0.84, 0.083], [0.95, 0.058], [0.995, 0.02], [1, 0.001]], 0.038), '#8a3d17', v),
      piece(new THREE.SphereGeometry(1, 28, 12, 0, PI * 2, 0, PI / 2), '#96461c', { ...v, turn: up, size: [0.058, 0.006, 0.135], at: [0, 0.175, 0.0165] }),
      piece(box(0.024, 0.15, 0.02, 0.005), '#8a4a22', { ...v, at: [0, 0.42, 0.012] }), piece(box(0.03, 0.27, 0.006, 0.002), '#17110e', { rough: 0.3, at: [0, 0.355, 0.03], turn: [0.045, 0, 0] }), piece(box(0.036, 0.11, 0.004, 0.003), '#17110e', { rough: 0.3, at: [0, 0.055, 0.032], turn: [0.08, 0, 0] }), piece(box(0.042, 0.004, 0.034, 0.0015), '#c89a62', { ...WOOD, at: [0, 0.165, 0.036] }),
      piece(box(0.02, 0.075, 0.017, 0.004), '#7a3a18', { ...v, at: [0, 0.53, 0.014] }), piece(new THREE.TorusGeometry(0.0085, 0.0055, 8, 20), '#7a3a18', { ...v, turn: [0, PI / 2, 0], at: [0, 0.575, 0.008] }), piece(new THREE.SphereGeometry(1, 16, 10), '#120d0b', { rough: 0.35, size: [0.034, 0.026, 0.008], at: [-0.052, 0.035, 0.03] }),
      ...[-1, 1].flatMap((s) => [piece(tube([[s * 0.034, 0.135, 0.0215], [s * 0.041, 0.15, 0.0205], [s * 0.036, 0.168, 0.0215], [s * 0.031, 0.186, 0.0215], [s * 0.036, 0.2, 0.0205]], 0.0017, 14, 5), '#0d0705', { rough: 0.9 }), ...[0.51, 0.545].map((y) => piece(rod(0.003, 0.05, 0.004, 8), '#17110e', { rough: 0.35, turn: [0, 0, PI / 2], at: [s * 0.012, y + s * 0.008, 0.014] }))]),
      ...[-0.0165, -0.0055, 0.0055, 0.0165].map((x) => piece(tube([[x * 0.5, 0.1, 0.04], [x, 0.165, 0.054], [x * 0.45, 0.49, 0.03]], 0.0005, 2, 4), '#d8d4c8', { rough: 0.25, metal: 1 }))];
  },
  // The heel is at 0 and the tip points along -y.
  bow: () => [piece(tube([[0, 0.03, 0.016], [0, -0.1, 0.013], [0, -0.35, 0.0085], [0, -0.6, 0.012], [0, -0.69, 0.02]], 0.0036, 30, 8), '#6b2a14', { rough: 0.25, kind: 1 }), piece(box(0.0105, 0.68, 0.0014, 0.0005), '#e6dfcc', { rough: 0.7, at: [0, -0.35, 0] }), piece(box(0.011, 0.045, 0.017, 0.003), '#14100e', { rough: 0.25, at: [0, -0.005, 0.008] }), piece(rod(0.0045, 0.012), '#c9ccd1', { ...STEEL, at: [0, 0.034, 0.016] }), piece(box(0.008, 0.012, 0.022, 0.003), '#e9e4d6', { rough: 0.3, at: [0, -0.693, 0.01] })],
  ukulele: () => {
    const v = { rough: 0.3, kind: 1 };
    return [piece(body(0.245, [[0, 0.001], [0.01, 0.04], [0.12, 0.078], [0.3, 0.088], [0.46, 0.074], [0.6, 0.058], [0.74, 0.062], [0.88, 0.066], [0.97, 0.042], [1, 0.001]], 0.056), '#9a5a2a', v), piece(box(0.036, 0.25, 0.016, 0.005), '#7d4520', { ...v, at: [0, 0.345, 0.016] }), piece(box(0.036, 0.25, 0.005, 0.002), '#2a1a12', { rough: 0.4, at: [0, 0.32, 0.0275] }), piece(box(0.05, 0.085, 0.012, 0.008), '#7d4520', { ...v, at: [0, 0.505, 0.012], turn: [-0.18, 0, 0] }),
      piece(rod(0.0265, 0.001, 0.0265, 28), '#140c08', { rough: 0.95, turn: up, at: [0, 0.155, 0.029] }), piece(new THREE.TorusGeometry(0.0285, 0.0016, 5, 34), '#e8d9b4', { rough: 0.5, at: [0, 0.155, 0.0288] }), piece(box(0.062, 0.016, 0.008, 0.002), '#3a2114', { rough: 0.45, at: [0, 0.065, 0.032] }),
      ...[-0.012, -0.004, 0.004, 0.012].flatMap((x) => [piece(rod(0.0005, 0.41, 0.0005, 4), '#efeadc', { rough: 0.4, at: [x, 0.27, 0.0355] }), piece(rod(0.0035, 0.018, 0.0035, 8), '#efe9da', { rough: 0.3, turn: [0, 0, PI / 2], at: [Math.sign(x) * 0.031, 0.485 + Math.abs(x) * 3, 0.008] })])];
  },
  case: () => [piece(body(0.76, [[0, 0.001], [0.005, 0.09], [0.04, 0.115], [0.3, 0.118], [0.5, 0.1], [0.75, 0.07], [0.96, 0.056], [0.995, 0.04], [1, 0.001]], 0.115), '#1d1a1c', { rough: 0.6, kind: 3, turn: [0, PI / 2, 0], at: [0, -0.36, -0.14] }), piece(tube([[0, -0.05, -0.012], [0, -0.042, 0.006], [0, 0.042, 0.006], [0, 0.05, -0.012]], 0.0075, 24, 10), '#3a241a', { rough: 0.5 }), ...[-0.2, 0.16].map((y) => piece(box(0.03, 0.022, 0.005, 0.002), '#c79a4b', { ...BRASS, turn: [0, 0, 0], at: [0, y, -0.03 - Math.max(0, y) * 0.16] })), piece(body(0.76, [[0, 0.001], [0.005, 0.0912], [0.04, 0.1164], [0.3, 0.1194], [0.5, 0.1014], [0.75, 0.0714], [0.96, 0.0574], [0.995, 0.041], [1, 0.001]], 0.005), '#7a6a4a', { rough: 0.5, turn: [0, PI / 2, 0], at: [0, -0.36, -0.14] })],
  suitcase: () => {
    const y = 0.5, z = 0.34, m = -0.2;
    return [piece(box(0.16, y, z, 0.022), '#6b4226', { rough: 0.55, kind: 3, at: [0, 0, m] }), piece(tube([[0, -0.055, -0.028], [0, -0.05, 0], [0, 0.05, 0], [0, 0.055, -0.028]], 0.0085, 24, 10), '#3a2114', { rough: 0.5 }), ...[-0.15, 0.15].flatMap((q) => [piece(box(0.166, 0.03, z + 0.007, 0.003), '#3a2114', { rough: 0.5, at: [0, q, m] }), piece(box(0.176, 0.036, 0.026, 0.004), '#c79a4b', { ...BRASS, at: [0, q, m + 0.1] })]),
      ...[-1, 1].flatMap((a) => [-1, 1].map((b) => piece(new THREE.SphereGeometry(0.036, 12, 8), '#4a2c18', { rough: 0.45, size: [2.32, 1, 1], at: [0, a * (y / 2 - 0.032), m + b * (z / 2 - 0.032)] }))), piece(box(0.164, 0.09, 0.055, 0.002), '#d9c69a', { rough: 0.8, at: [0, 0.02, m - 0.06] })];
  },
  letter: () => [piece(sheet(0.148, 0.205, (x, y) => 0.006 * cos(x * 16) - 0.018 * Math.abs(Math.abs(y) - 0.034) + 0.0006 * sin(x * 90 + y * 60), 0.0005, 18, 24), '#efe6d2', { rough: 0.85, kind: 2 })],
  // A plain box, and paper that is hinged where it folds: see paper() below for how the parts move.
  parcel: () => {
    const { x: hx, y: hy, z: h } = BOX, r = '#b3202c', silk = { rough: 0.32 }, green = { rough: 0.42, kind: 3 }, thin = 0.0014;
    const leaf = (w, d, part, at) => [
      piece(new THREE.BoxGeometry(w, d, thin / 2), '#2f5b46', { ...green, part, at: [at[0], at[1], -thin / 4] }), piece(new THREE.BoxGeometry(w, d, thin / 2), '#d8d2bf', { rough: 0.8, part, at: [at[0], at[1], thin / 4] })];
    const loop = (a, k) => piece(tube([[0, 0, 0], [cos(a) * 0.035 * k, sin(a) * 0.035 * k, 0.03], [cos(a) * 0.066 * k, sin(a) * 0.066 * k, 0.025], [cos(a + 0.35) * 0.05 * k, sin(a + 0.35) * 0.05 * k, 0.004], [0, 0, 0]], 0.0045, 24, 6), r, { ...silk, part: PART.bow });
    return [
      piece(box(2 * hx - 0.004, 2 * hy - 0.004, h - 0.004, 0.003), '#a9865c', { rough: 0.85, kind: 3, at: [0, 0, 0] }),
      ...leaf(2 * hx, 2 * hy, PART.base, [0, 0]), ...leaf(h, 2 * hy, PART.left, [h / 2, 0]), ...leaf(hx, 2 * hy, PART.leftTop, [hx / 2, 0]), ...leaf(h, 2 * hy, PART.right, [h / 2, 0]), ...leaf(hx, 2 * hy, PART.rightTop, [hx / 2, 0]),
      ...leaf(2 * hx, h, PART.near, [0, -h / 2]), ...leaf(2 * hx, h, PART.far, [0, -h / 2]),
      piece(box(0.024, 2 * hy + 0.007, h + 0.007, 0.003), r, { ...silk, part: PART.across }), piece(box(2 * hx + 0.007, 0.024, h + 0.007, 0.003), r, { ...silk, part: PART.along }),
      ...[0.5, 0.5 + PI, 2.2, 2.2 + PI].map((a, i) => loop(a, i % 2 ? 0.9 : 1.05)), piece(new THREE.SphereGeometry(0.011, 12, 8), r, { ...silk, part: PART.bow, at: [0, 0, 0.006] }),
      piece(box(0.045, 0.028, 0.0012, 0.0005), '#efe6d2', { rough: 0.8, part: PART.bow, at: [0.07, -0.05, 0.001], turn: [0, 0, 0.4] }),
    ];
  },
  // Wine first: it has to be in the picture before the glass is laid over it.
  glass: () => [piece(lathe([[0, 0.0935], [0.0195, 0.0995], [0.034, 0.119], [0.0362, 0.134], [0, 0.134]], 32), '#4a0a14', { rough: 0.06, turn: up }), piece(lathe([[0, 0], [0.034, 0.0005], [0.033, 0.003], [0.007, 0.006], [0.0038, 0.014], [0.0034, 0.075], [0.006, 0.085], [0.022, 0.096], [0.036, 0.118], [0.0385, 0.142], [0.035, 0.17], [0.0318, 0.19], [0.0306, 0.19], [0.0338, 0.17], [0.037, 0.142], [0.0346, 0.119], [0.02, 0.0985], [0, 0.092]], 40), '#dfe8ee', { rough: 0.08, kind: 4, turn: up })],
  handset: () => [piece(tube([[0, 0.012, -0.092], [0, -0.012, -0.062], [0, -0.02, 0], [0, -0.012, 0.062], [0, 0.012, 0.092]], 0.0125, 30, 12), '#1c1a19', { rough: 0.2, size: [1, 1, 1] }), ...[-1, 1].map((s) => piece(lathe([[0, -0.014], [0.018, -0.014], [0.026, -0.006], [0.0275, 0.012], [0.025, 0.017], [0.017, 0.0185], [0, 0.0165]], 26), '#1c1a19', { rough: 0.2, turn: [s * 0.32, 0, 0], at: [0, 0.018, s * 0.09] })), piece(tube(Array.from({ length: 90 }, (_, i) => { const a = i * 0.62, d = i / 90; return [0.0065 * cos(a), 0.012 - 0.07 * d * d + 0.0065 * sin(a), -0.108 - 0.34 * d]; }), 0.0017, 260, 5), '#1c1a19', { rough: 0.35 })],
  keys: () => [piece(new THREE.TorusGeometry(0.014, 0.0011, 6, 28), '#c9ccd1', { ...STEEL, turn: [0, PI / 2, 0] }), ...[[-0.35, '#c79a4b'], [0.02, '#c9ccd1'], [0.4, '#b88b4a']].flatMap(([a, c], i) => { const place = (g) => g.rotateX(a).translate(0.0022 * (i - 1), 0.013 * sin(a), -0.013 * cos(a)); return [piece(new THREE.TorusGeometry(0.0075, 0.0026, 6, 18), c, { ...STEEL, turn: [0, PI / 2, 0], at: [0, 0, -0.008] }), piece(box(0.002, 0.0055, 0.034, 0.0006), c, { ...STEEL, at: [0, 0, -0.032] }), piece(box(0.002, 0.0055, 0.008, 0.0006), c, { ...STEEL, at: [0, 0.0045, -0.042 + i * 0.003] })].map(place); }), piece(box(0.004, 0.022, 0.036, 0.004), '#8a2430', { rough: 0.5, at: [0, 0.004, -0.032], turn: [0.75, 0, 0] })],
};
export const PROPS = Object.keys(MAKE);

export function makeProp(name, ...how) {
  if (!MAKE[name]) throw new Error(`No prop "${name}": ${PROPS}`);
  const g = mergeGeometries(MAKE[name](...how).map((p) => { for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'tone', 'stuff', 'part'].includes(k)) p.deleteAttribute(k); return p; }));
  const parts = name === 'parcel' ? paper() : [new THREE.Matrix4()];
  const uniforms = { hold: { value: new THREE.Matrix4() }, parts: { value: parts }, asDepth: { value: 0 }, now: { value: 0 }, lit: { value: 1 } };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: vertex.replace('PARTS', parts.length), fragmentShader: fragment, side: THREE.DoubleSide, transparent: name === 'glass', uniforms }));
  mesh.name = name; mesh.frustumCulled = false; mesh.visible = false;
  // The person's own shadow pass draws their children too; there, a prop has to write distance, not colour.
  mesh.onBeforeRender = () => { const p = mesh.userData.person; mesh.material.uniforms.asDepth.value = p && p.mesh.material === p.shadow ? 1 : 0; mesh.material.uniformsNeedUpdate = true; };
  return mesh;
}

// Where each part of the parcel is, for what wrapping() says has been done. With nothing said it is finished.
const DONE = { out: 1, left: [90, 90], right: [90, 90], near: 90, far: 90, across: 1, along: 1, bow: 1 };
function paper(p = DONE) {
  const { x: hx, y: hy, z: h } = BOX, d = PI / 180, gap = 0.0012, M = () => new THREE.Matrix4(), move = (x, y, z) => M().makeTranslation(x, y, z), size = (x, y = x, z = x) => M().makeScale(x, y, z), some = (v) => Math.max(1e-4, v);
  // A side stands up from the edge of the box, and the rest of that sheet bends over from the top of it.
  const side = (q, [a, b]) => {
    const up = M().multiply(q > 0 ? M() : M().makeRotationZ(PI)).multiply(move(hx + gap, 0, -h / 2)).multiply(M().makeRotationY(-a * d)).multiply(size(some(p.out), 1, 1));
    return [up, up.clone().multiply(move(h + gap * (q > 0 ? 1 : 2), 0, 0)).multiply(M().makeRotationY(-b * d))];
  };
  const end = (q, a) => (q > 0 ? M() : M().makeRotationZ(PI)).multiply(move(0, -hy - gap, -h / 2)).multiply(M().makeRotationX(-a * d)).multiply(size(1, some(p.out), 1));
  const [left, leftTop] = side(1, p.left), [right, rightTop] = side(-1, p.right), lay = (k) => move(0, 0, 0.09 * (1 - k)).multiply(size(k > 0 ? 1 : 1e-4, k > 0 ? 1 : 1e-4, some(k)));
  return [M(), move(0, 0, -h / 2 - 0.0005).multiply(size(some(p.out), 1, 1)), left, leftTop, right, rightTop, end(1, p.near), end(-1, p.far), lay(p.across), lay(p.along), move(0, 0, h / 2 + 0.004).multiply(size(some(p.bow)))];
}

// --- in the hand ---------------------------------------------------------------------------
// What each pose usually needs.
export const PROPS_FOR = {
  read: ['book'], eat: ['fork'], cook: ['spoon'], wash: ['plate'], water: ['can'], phone: ['phone'], call: ['phone'], violin: ['violin', 'bow'], ukulele: ['ukulele'],
  search: ['torch'], torch: ['torch'], carry: ['parcel'], write: ['pen'], wrap: ['parcel'], toast: ['glass'],
};
/* How a prop sits in a hand is told by one moment: if the fingers point `dir` and the palm faces `palm`,
   the prop stands at `turn` degrees (or with `aim: [its axis, where that points]`). From then on it is
   fixed to the hand. `grip` is the middle of the part that is held, `r` how thick it is there.
   Instead of a hand: bone, with a place in the rest pose; both, slung between two hands; place, on the
   furniture in front; or a function of time. */
const R = 'R', L = 'L';
const HOLDS = {
  book: { any: { hand: L, dir: [-0.42, -0.72, 0.42], palm: [-0.45, 0.3, 0.8], turn: [-38, 0, 0], at: [0.1, 0.025, -0.024] } },
  letter: { read: { hand: L, dir: [-0.42, -0.72, 0.42], palm: [-0.45, 0.3, 0.8], turn: [-42, 0, 0], at: [0.078, 0.05, -0.008] }, any: { hand: L, dir: [-0.35, -0.55, 0.75], palm: [-0.45, 0.75, 0.4], turn: [-58, 0, 0], at: [0.075, 0.06, -0.008] } },
  torch: { any: { hand: R, dir: [0.68, -0.55, 0.05], palm: [0, 0.2, -1], grip: [0, 0.01, 0], r: 0.016 }, search: { hand: R, dir: [0.6, -0.55, -0.35], palm: [-0.35, 0.45, -0.8], aim: [[0, -1, 0], [0.42, -0.35, -0.8]], grip: [0, 0.01, 0], r: 0.016 } },
  phone: { any: { hand: R, dir: [0.3, -0.55, 0.72], palm: [0.42, 0.75, 0.42], turn: [38, 0, 6], grip: [0.004, 0, -0.028], r: -0.004 }, call: { hand: R, dir: [0.12, 0.42, 0.9], palm: [0.96, -0.12, 0], turn: [-14, 0, -84], grip: [0, 0, 0.004], r: -0.002 } },
  handset: { any: { hand: R, dir: [0.12, 0.42, 0.9], palm: [0.96, -0.12, 0], turn: [-16, 0, -84], grip: [0, -0.02, -0.002], r: 0.006 } },
  candle: { any: { hand: R, dir: [0.75, -0.65, 0], palm: [0.55, 0.7, 0.1], grip: [0, 0, 0.066], r: 0.0095 } },
  mug: { any: { hand: R, dir: [0.75, -0.6, 0.05], palm: [0.6, 0.75, 0], turn: [0, 0, 42], grip: [0, 0, 0.044], r: 0.034 } },
  glass: { any: { hand: R, dir: [0.72, -0.62, 0.05], palm: [0.62, 0.72, 0], grip: [0, 0, 0.088], r: 0.008 } },
  can: { water: { hand: R, dir: [0.1, -0.8, -0.05], palm: [0.95, 0.15, 0.1], grip: [0, 0.116, 0.1], r: 0.0075 }, any: { hand: R, dir: [0.02, -0.1, -1], palm: [1, 0, 0], grip: [0, 0.03, 0.176], r: 0.0075 } },
  spoon: { any: { hand: R, dir: [0.45, -0.72, -0.4], palm: [0.72, 0.1, -0.6], aim: [[0, 0, -1], [0.42, -0.28, -0.86]], grip: [0, 0, 0.055], r: 0.004 } },
  fork: { any: { hand: R, dir: [0.5, -0.7, -0.3], palm: [0.55, 0.1, -0.8], aim: [[0, 0, -1], [0.72, -0.4, -0.5]], grip: [0, 0, 0.03], r: 0.002 } },
  pen: { any: { hand: R, dir: [0.62, -0.66, -0.38], palm: [0.72, 0.22, -0.62], aim: [[0, 0, -1], [0.15, -0.68, -0.72]], at: [ -0.024, 0.001, 0.009 ] } },
  plate: { any: { hand: L, dir: [-0.55, -0.8, -0.05], palm: [-0.55, 0.3, 0.6], aim: [[0, 0, 1], [-0.45, 0.35, 0.8]], at: [0.078, -0.01, 0.0] } },
  keys: { any: { hand: R, dir: [0.5, -0.8, -0.1], palm: [0.4, 0, -0.9], turn: [0, 0, 20], grip: [0, 0, 0.012], r: 0.002 } },
  suitcase: { any: { hand: R, dir: [0.02, -0.1, -1], palm: [1, 0, 0], grip: [0, 0, 0], r: 0.0085 } },
  case: { any: { hand: R, dir: [0.02, -0.1, -1], palm: [1, 0, 0], grip: [0, 0, 0.006], r: 0.0075 } },
  parcel: {
    any: { both: [0, -0.01, 0.045] },
    wrap: (t, seed, o) => {
      const { paper: p, shift: [x, y, z] } = wrapping(t, seed);
      return { place: [BOX.at[0] + x, BOX.at[1] + y, (o.top ?? SURFACES.wrap.top) + BOX.z / 2 + 0.002 + z], turn: [0, 0, p.round], paper: p };
    },
  },
  violin: { any: { bone: 'chest', at: VIOLIN.chin, along: VIOLIN.along, face: [-0.12, -0.05, 1] } },
  bow: { any: (t, seed) => { const u = V(...VIOLIN.along).normalize(), b = V(...VIOLIN.bowTo).normalize(); return { bone: 'chest', at: V(...VIOLIN.chin).addScaledVector(u, VIOLIN.string).add(V(0, 0, 0.055)).addScaledVector(b, 0.09 + 0.42 * bowing(t, seed).at).toArray(), along: b.toArray(), face: [-0.12, -0.05, 1] }; } },
  ukulele: { any: { bone: 'chest', at: UKULELE.at, along: UKULELE.along, face: UKULELE.face } },
};

const RAD = PI / 180, quat = (a = [0, 0, 0]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(a[0] * RAD, a[1] * RAD, a[2] * RAD, 'ZYX'));
// Axes from two directions: the first exactly, the second as near as it can be
const axes = (y, z) => { const b = y.clone().normalize(), a = V().crossVectors(b, z).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(a, b, V().crossVectors(a, b))); };
const one = V(1, 1, 1);

// Put a prop where the pose needs it. t, seed and options are the ones the pose was made with.
export function holdProp(mesh, person, pose, t = 0, seed = 0, options = {}) {
  const u = mesh.material.uniforms, { info, uniforms } = person, all = HOLDS[mesh.name], found = all[pose] ?? all.any, h = typeof found === 'function' ? found(t, seed, options) : found;
  if (mesh.userData.person !== person) { mesh.userData.person = person; person.mesh.add(mesh); for (const k of ['reachA', 'reachB', 'sh0', 'sh1', 'shM', 'shL', 'shP', 'lampAt', 'lampColor', 'ambient', 'viewer', 'eye']) u[k] = uniforms[k]; }
  u.now.value = t; u.lit.value = pose === 'call' ? 0 : 1; mesh.visible = true;
  const index = (n) => info.bones.findIndex((b) => b.name === n), bone = (n) => uniforms.bones.value[index(n)], place = uniforms.place.value;
  const palmOf = (n) => HAND[n].grip.clone().sub(HAND[n].wrist).add(V(...info.bones[index(`hand.${n}`)].head)).applyMatrix4(bone(`hand.${n}`));
  const at = V(), q = new THREE.Quaternion();
  if (h.hand) {
    const now = new THREE.Quaternion().setFromRotationMatrix(bone(`hand.${h.hand}`)).multiply(axes(HAND[h.hand].dir, HAND[h.hand].palm)), dir = V(...h.dir).normalize(), palm = V(...h.palm).addScaledVector(dir, -dir.dot(V(...h.palm))).normalize();
    const stood = h.aim ? new THREE.Quaternion().setFromUnitVectors(V(...h.aim[0]), V(...h.aim[1]).normalize()) : quat(h.turn);
    q.copy(now).multiply(axes(dir, palm).invert()).multiply(stood);
    // From the skin of the palm to the middle of what it holds
    const inside = h.at ? V(...h.at) : V(...h.grip).sub(palm.multiplyScalar(h.r + 0.012).addScaledVector(dir, 0.018).applyQuaternion(stood.invert()));
    at.copy(palmOf(h.hand)).sub(inside.applyQuaternion(q));
  } else if (h.both) {
    const l = palmOf('L'), r = palmOf('R'), x = l.clone().sub(r).normalize(), y = V().crossVectors(V(0, 0, 1), x).normalize();
    q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, V().crossVectors(x, y))); at.copy(l).add(r).multiplyScalar(0.5).add(V(...h.both).applyQuaternion(q));
  } else if (h.bone) { const m = bone(h.bone); at.set(...h.at).applyMatrix4(m); q.setFromRotationMatrix(m).multiply(axes(V(...h.along), V(...h.face))); } else { at.set(...h.place); q.copy(quat(h.turn)); }
  if (mesh.name === 'parcel') u.parts.value = paper(h.paper);
  u.hold.value.compose(at, q, one).premultiply(place);
  return mesh;
}

// Everything a person has in their hands at once. Give it what the pose was given: { seed, carry, instrument, ... },
// and props: a list of names, where it is not the usual one. Props are made when first needed.
export function handProps(person, pose, t, options = {}) {
  const mine = person.props ??= new Map(), standing = pose === 'stand' || pose === 'walk';
  const names = options.props ?? (standing ? (HOLDS[options.carry] ? [options.carry] : []) : options.instrument === 'ukulele' ? ['ukulele'] : PROPS_FOR[pose] ?? []);
  for (const m of mine.values()) m.visible = false;
  for (const n of names) {
    if (!mine.has(n)) mine.set(n, makeProp(n));
    holdProp(mine.get(n), person, n === 'letter' ? 'any' : pose === 'play' && n === 'ukulele' ? 'ukulele' : pose, t, options.seed ?? 0, options);
  }
  return names;
}

// People are exported with one bone in each hand and each foot. This adds fingers, thumbs
// and toes, so hands can close round things and feet can roll over their toes.
// Call it once, on what loadPerson returns, before the person is first drawn.
const soft = (v) => { v = Math.min(1, Math.max(0, v)); return v * v * (3 - 2 * v); };
// Where the middle of each finger lies across the hand, NEAR the web and FAR out by the tips: four bunches with gaps between.
const NEAR = 0.68, FAR = 0.82, mix = (a, b, k) => a + (b - a) * k;
function fingers(points) {
  const [near, far] = [NEAR, FAR].map((k) => {
    const v = points.filter(([a]) => Math.abs(a - k) < 0.05).map(([, w]) => w).sort((a, b) => a - b), gaps = v.slice(1).map((w, i) => [w - v[i], i + 1]).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, i]) => i).sort((a, b) => a - b);
    return [0, ...gaps].map((from, i) => { const b = v.slice(from, gaps[i] ?? v.length); return (b[0] + b.at(-1)) / 2; });
  });
  return near.map((w, i) => [w, far[i]]);
}
export function giveJoints(person) {
  const share = [], { info, uniforms, mesh } = person, { bones } = info, g = mesh.geometry, p = g.attributes.position, bi = g.attributes.bi, bw = g.attributes.bw;
  if (bones.some((b) => b.name === 'index.L')) return person;
  // Hand part of a vertex's weight from one bone to another.
  const split = (from, name, head, share) => {
    const to = bones.push({ name, parent: from, head }) - 1;
    for (let i = 0; i < p.count; i++) for (let slot = 0; slot < 4; slot++) {
      const w = bw.getComponent(i, slot); if (bi.getComponent(i, slot) !== from || w < 0.02) continue;
      const k = share(p.getX(i), p.getY(i), p.getZ(i)); if (k <= 0) break;
      let spare = slot ? 0 : 1; for (let j = 0; j < 4; j++) if (j !== slot && bw.getComponent(i, j) < bw.getComponent(i, spare)) spare = j;
      bi.setComponent(i, spare, to); bw.setComponent(i, spare, w * k); bw.setComponent(i, slot, w * (1 - k)); break;
    }
  };
  for (const n of ['L', 'R']) {
    const hand = bones.findIndex((b) => b.name === `hand.${n}`), foot = bones.findIndex((b) => b.name === `foot.${n}`), [hx, hy, hz] = bones[hand].head, mine = [];
    for (let i = 0; i < p.count; i++) for (let k = 0; k < 4; k++) if (bi.getComponent(i, k) === hand && bw.getComponent(i, k) > 0.5) mine.push([p.getX(i) - hx, p.getY(i) - hy, p.getZ(i) - hz]);
    // Fingers point the way the furthest tenth of the hand lies from the wrist; the thumb is on the front (-y) edge.
    const far = mine.sort((a, b) => Math.hypot(...b) - Math.hypot(...a)).slice(0, mine.length / 10), d = [0, 1, 2].map((j) => far.reduce((s, v) => s + v[j], 0)), l = Math.hypot(...d); d.forEach((_, j) => { d[j] /= l; });
    const along = (x, y, z) => (x - hx) * d[0] + (y - hy) * d[1] + (z - hz) * d[2], long = Math.max(...far.map(([x, y, z]) => x * d[0] + y * d[1] + z * d[2])), front = Math.hypot(d[0], d[2]);
    const thumb = (x, y, z) => { const a = along(x, y, z), out = -(y - hy - a * d[1]) / front; return soft((out * 0.68 + a * 0.73 - 0.052) / 0.03) * soft((out - 0.022 - 0.16 * a) / 0.008) * soft((0.122 - a) / 0.008); };
    split(hand, `thumb.${n}`, [hx + d[0] * 0.2 * long, hy + d[1] * 0.2 * long - 0.02, hz + d[2] * 0.2 * long], thumb);
    // Across the hand from the first finger to the little one, at right angles to both the fingers and the palm
    const wide = V(...d).cross(HAND[n].palm).normalize(); if (wide.y < 0) wide.negate();
    const across = (x, y, z) => (x - hx) * wide.x + (y - hy) * wide.y + (z - hz) * wide.z, lines = fingers(mine.map(([x, y, z]) => [along(x + hx, y + hy, z + hz) / long, across(x + hx, y + hy, z + hz)]));
    const line = (f, a) => mix(lines[f][0], lines[f][1], (a - NEAR) / (FAR - NEAR));
    ['index', 'middle', 'ring', 'little'].forEach((name, f) => {
      const at = (k) => V(hx, hy, hz).add(V(...d).multiplyScalar(k * long)).addScaledVector(wide, line(f, k)).toArray();
      // Fingers part at the web: above it neighbours share the skin, beyond it they share nothing.
      const own = (x, y, z) => {
        const a = along(x, y, z) / long, w = across(x, y, z), blur = mix(0.008, 0.0006, soft((a - 0.5) / 0.12)), edge = (g) => soft((w - (line(g, a) + line(g + 1, a)) / 2) / blur / 2 + 0.5);
        return (f ? edge(f - 1) : 1) * (f < 3 ? 1 - edge(f) : 1);
      };
      // What is left on the hand after the fingers before this one took theirs
      const before = (x, y, z) => { let k = 0; for (let g = 0; g < f; g++) k += share[g](x, y, z); return k; };
      share[f] = (x, y, z) => soft((along(x, y, z) / long - 0.47) / 0.24) * (1 - thumb(x, y, z)) * own(x, y, z);
      split(hand, `${name}.${n}`, at(0.54), (x, y, z) => { const left = 1 - before(x, y, z); return left > 1e-3 ? Math.min(1, share[f](x, y, z) / left) : 0; });
      split(bones.length - 1, `${name}2.${n}`, at(0.77), (x, y, z) => soft((along(x, y, z) / long - 0.71) / 0.12));
    });
    split(foot, `toes.${n}`, [bones[foot].head[0], -0.055, 0.012], (x, y) => soft((-0.04 - y) / 0.03));
  }
  bi.data.needsUpdate = true;
  // Room for them in the shader too
  const all = uniforms.bones.value; while (all.length < bones.length) all.push(new THREE.Matrix4());
  for (const m of [mesh.material, person.shadow]) {
    const was = m.vertexShader; m.vertexShader = was.replace(/uniform mat4 bones\[\d+\]/, `uniform mat4 bones[${all.length}]`); m.needsUpdate = true;
    if (!m.vertexShader.includes(`bones[${all.length}]`)) throw new Error('giveJoints: person.js no longer declares "uniform mat4 bones[n]"');
  }
  return person;
}
