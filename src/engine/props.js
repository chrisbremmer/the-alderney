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
import { BOX, HAND, SURFACES, UKULELE, VIOLIN, bowing, gaitOf, wrapping } from './poses.js';
import { LAMPS } from './person.js';

const { PI, sin, cos } = Math, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const vertex = /* glsl */ `
attribute vec3 tone; attribute vec4 stuff; attribute float part; uniform mat4 hold; uniform mat4 parts[PARTS];
varying vec3 vN, vW, vP, vC; varying vec4 vS;
void main() { mat4 m = hold * parts[int(part + .5)]; vec4 w = m * vec4(position, 1.); vW = w.xyz; vN = mat3(m) * normal; vP = position; vC = tone; vS = stuff; gl_Position = projectionMatrix * modelViewMatrix * w; }`;
// stuff: roughness, metal, glow, and a kind: 1 wood, 2 print, 3 cloth, 4 clear, 5 flame, 6 screen, 7 polished steel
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
  // Steel shows the room it is in: tall bright shapes, lamps and windows, between darker ones
  if (kind == 7) { float az = atan(r.y, r.x), tall = pow(.5 + .5 * sin(az * 3. + 1.2), 7.) + .55 * pow(.5 + .5 * sin(az * 5. + 3.4), 12.);
    mirror = (ambient * 1.5 + sum * .15) * (.24 + .7 * smoothstep(-.35, .75, r.z) + 1.7 * tall * smoothstep(1., .35, abs(r.z))) * (f0 + (1. - f0) * edge); }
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
// colour can be a function of (u, v, x, y, z): u and v of the middle of each triangle, so patterns have
// clean edges, and x, y, z of each corner, so shading is smooth.
// part: which moving part it belongs to, for a prop that has them.
function piece(g, color, { rough = 0.6, metal = 0, glow = 0, kind = 0, part = 0, at = [0, 0, 0], turn = [0, 0, 0], size = [1, 1, 1] } = {}) {
  g = g.index ? g.toNonIndexed() : g; const uv = g.attributes.uv, was = g.attributes.position.clone(), varies = typeof color === 'function'; g.deleteAttribute('uv');
  g.applyMatrix4(new THREE.Matrix4().compose(V(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), V(...size)));
  const n = g.attributes.position.count, tone = new Float32Array(n * 3), stuff = new Float32Array(n * 4); if (!varies) tint.set(color);
  const mid = (i, k) => { const j = i - (i % 3); return (uv.array[j * 2 + k] + uv.array[j * 2 + 2 + k] + uv.array[j * 2 + 4 + k]) / 3; };
  for (let i = 0; i < n; i++) { if (varies) tint.set(color(mid(i, 0), mid(i, 1), was.getX(i), was.getY(i), was.getZ(i))); tone.set([Math.sqrt(tint.r), Math.sqrt(tint.g), Math.sqrt(tint.b)], i * 3); stuff.set([rough, metal, typeof glow === 'function' ? glow(g.attributes.position, i) : glow, kind], i * 4); }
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

// A surface made of f(u, v) => [x, y, z], u and v from 0 to 1. Where it meets itself the join does not show; crumpled leaves every facet flat.
function skin(f, n, m, crumpled = false) {
  let g = new THREE.PlaneGeometry(1, 1, n, m); const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, ...f(uv.getX(i), uv.getY(i)));
  if (crumpled) { g = g.toNonIndexed(); g.computeVertexNormals(); return g; }
  g.computeVertexNormals(); const at = new Map(), q = g.attributes.normal, key = (i) => [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e5)).join();
  for (let i = 0; i < p.count; i++) { const k = key(i); at.set(k, (at.get(k) ?? V()).add(V(q.getX(i), q.getY(i), q.getZ(i)))); }
  for (let i = 0; i < p.count; i++) { const v = at.get(key(i)).clone().normalize(); q.setXYZ(i, v.x, v.y, v.z); }
  return g;
}
// Outlines to stack: an oval (the higher p, the squarer) and a rectangle with rounded corners
const oval = (p = 2) => (i, n) => { const a = (i / n) * 2 * PI; return [cos(a), sin(a)].map((v) => Math.sign(v) * Math.abs(v) ** (2 / p)); };
const corners = (r) => (i, n) => { const k = n / 4, j = i % n, q = Math.floor(j / k), a = (q + (j % k) / (k - 1)) * (PI / 2); return [(q === 0 || q === 3 ? 1 : -1) * (1 - r) + r * cos(a), (q < 2 ? 1 : -1) * (1 - r) + r * sin(a)]; };
// One outline at several sizes and heights: rings of [half width, half depth, z]
const loft = (rings, shape = oval(), n = 32) => skin((u, v) => { const [rx, ry, z] = rings[Math.round(v * (rings.length - 1))], [a, b] = shape(Math.round(u * n) % n, n); return [a * rx, b * ry, z]; }, n, rings.length - 1);
// A cheap box with its edges taken off
const block = (x, y, z, e = 0.002) => loft([[0, 0, -z / 2], [x / 2 - e, y / 2 - e, -z / 2], [x / 2, y / 2, -z / 2 + e], [x / 2, y / 2, z / 2 - e], [x / 2 - e, y / 2 - e, z / 2], [0, 0, z / 2]], corners(Math.min(0.5, (2 * e) / Math.min(x, y))), 8);
// A flat band along a line, lying across `face`
const band = (pts, w, face = [0, 0, 1], n = 16) => { const c = new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), f = V(...face); return skin((u, v) => c.getPoint(u).addScaledVector(c.getTangent(u).cross(f).normalize(), (v - 0.5) * w).toArray(), n, 1); };
const flat = (pts) => new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))));
const star = (r, k = 0.45, n = 5) => Array.from({ length: n * 2 }, (_, i) => { const a = PI / 2 + (i * PI) / n; return [cos(a) * r * (i % 2 ? k : 1), sin(a) * r * (i % 2 ? k : 1)]; });
// Something drawn flat, stood on edge along y with its thickness along x
const onEdge = (g, q = 1) => g.applyMatrix4(new THREE.Matrix4().makeBasis(V(0, q, 0), V(0, 0, 1), V(q, 0, 0)));
const dim = (c, k) => new THREE.Color(c).multiplyScalar(k);
const rnd = (i, j = 0) => { const v = sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
const ease = (v) => { v = Math.min(1, Math.max(0, v)); return v * v * (3 - 2 * v); };
// Inside something deep it is darker towards the bottom. A lathe is tall along y.
const inside = (c, low, high, lathed = false) => (u, v, x, y, z) => dim(c, 0.22 + 0.68 * ease(((lathed ? y : z) - low) / (high - low)));
// The handle at one end (q, 1 or -1) of a pan or a tray, standing `out` from x and w long
const lug = (q, x, z, w, out, r) => tube([[q * x, -w / 2, z - 0.01], [q * (x + out * 0.75), -w / 2, z - 0.001], [q * (x + out), -w * 0.36, z], [q * (x + out), w * 0.36, z], [q * (x + out * 0.75), w / 2, z - 0.001], [q * x, w / 2, z - 0.01]], r, 28, 8);
const wheel = (r, part, x = 0, { tyre = 0.02, spokes = 18, n = 30 } = {}) => {
  const place = { turn: [0, PI / 2, 0], at: [x, 0, 0], part };
  return [piece(new THREE.TorusGeometry(r - tyre, tyre, 6, n), '#17171a', { ...place, rough: 0.75 }), piece(new THREE.TorusGeometry(r - tyre * 2.1, tyre * 0.5, 4, n), '#c3c6cb', { ...STEEL, kind: 7, ...place }), piece(rod(0.017, 0.06, 0.017, 10), '#b4b7bd', { ...STEEL, turn: [0, 0, PI / 2], at: [x, 0, 0], part }),
    ...Array.from({ length: spokes }, (_, i) => { const a = (i / spokes) * 2 * PI, l = r - tyre * 2; return piece(new THREE.CylinderGeometry(0.0013, 0.0013, l, 3, 1, true), '#d4d7dc', { ...STEEL, turn: [a, 0, 0], at: [x + (i % 2 ? 0.012 : -0.012), (cos(a) * l) / 2, (sin(a) * l) / 2], part }); })];
};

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
  case: (c = '#1d1a1c') => [piece(body(0.76, [[0, 0.001], [0.005, 0.09], [0.04, 0.115], [0.3, 0.118], [0.5, 0.1], [0.75, 0.07], [0.96, 0.056], [0.995, 0.04], [1, 0.001]], 0.115), c, { rough: 0.6, kind: 3, turn: [0, PI / 2, 0], at: [0, -0.36, -0.14] }), piece(tube([[0, -0.05, -0.012], [0, -0.042, 0.006], [0, 0.042, 0.006], [0, 0.05, -0.012]], 0.0075, 24, 10), '#3a241a', { rough: 0.5 }), ...[-0.2, 0.16].map((y) => piece(box(0.03, 0.022, 0.005, 0.002), '#c79a4b', { ...BRASS, turn: [0, 0, 0], at: [0, y, -0.03 - Math.max(0, y) * 0.16] })), piece(body(0.76, [[0, 0.001], [0.005, 0.0912], [0.04, 0.1164], [0.3, 0.1194], [0.5, 0.1014], [0.75, 0.0714], [0.96, 0.0574], [0.995, 0.041], [1, 0.001]], 0.005), '#7a6a4a', { rough: 0.5, turn: [0, PI / 2, 0], at: [0, -0.36, -0.14] })],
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
  // --- the kitchen
  fishpan: (lid = true) => {
    const c = '#c6c9cd', m = { rough: 0.3, metal: 1, kind: 7 }, o = oval(2.7);
    return [
      piece(loft([[0, 0, 0], [0.196, 0.062, 0], [0.206, 0.071, 0.004], [0.209, 0.074, 0.014], [0.213, 0.078, 0.1], [0.217, 0.082, 0.105], [0.217, 0.082, 0.109], [0.212, 0.077, 0.109]], o, 48), c, m),
      piece(loft([[0.212, 0.077, 0.109], [0.2105, 0.0755, 0.1], [0.206, 0.071, 0.014], [0.196, 0.062, 0.005], [0, 0, 0.004]], o, 48), inside('#b9bcc1', 0.004, 0.11), { rough: 0.36, metal: 1, kind: 7 }),
      ...[-1, 1].flatMap((q) => [piece(lug(q, 0.209, 0.088, 0.088, 0.041, 0.0052), c, { rough: 0.2, metal: 1, kind: 7 }), ...[-0.041, 0.041].map((y) => piece(block(0.012, 0.018, 0.026, 0.003), c, { ...m, at: [q * 0.206, y, 0.082] }))]),
      ...(lid ? [piece(loft([[0.21, 0.076, 0.104], [0.2205, 0.0855, 0.11], [0.2205, 0.0855, 0.114], [0.212, 0.078, 0.116], [0.203, 0.071, 0.1165], [0.198, 0.067, 0.123], [0.16, 0.05, 0.1285], [0.08, 0.024, 0.131], [0, 0, 0.1315]], o, 48), '#ced1d5', { rough: 0.24, metal: 1, kind: 7 }),
        piece(tube([[-0.05, 0, 0.126], [-0.046, 0, 0.15], [-0.03, 0, 0.159], [0.03, 0, 0.159], [0.046, 0, 0.15], [0.05, 0, 0.126]], 0.0052, 26, 8), c, { rough: 0.2, metal: 1, kind: 7 }), ...[-0.05, 0.05].map((x) => piece(lathe([[0, 0.006], [0.009, 0.005], [0.012, 0]], 14), c, { ...m, turn: up, at: [x, 0, 0.13] }))] : []),
    ];
  },
  'fishpan-open': () => MAKE.fishpan(false),
  pot: () => {
    const c = '#c6c9cd', m = { rough: 0.27, metal: 1, kind: 7 };
    return [piece(lathe([[0, 0], [0.13, 0], [0.136, 0.003], [0.137, 0.014], [0.1335, 0.018], [0.1335, 0.2], [0.137, 0.206], [0.1395, 0.21], [0.137, 0.213], [0.131, 0.212]], 48), c, { ...m, turn: up }), piece(lathe([[0.131, 0.212], [0.13, 0.2], [0.13, 0.012], [0.124, 0.006], [0, 0.006]], 48), inside('#b9bcc1', 0, 0.215, true), { rough: 0.36, metal: 1, kind: 7, turn: up }),
      ...[0.06, 0.12].map((z) => piece(new THREE.TorusGeometry(0.1342, 0.0012, 4, 48), '#a4a8ad', { ...m, at: [0, 0, z] })),
      ...[-1, 1].flatMap((q) => [piece(lug(q, 0.13, 0.165, 0.092, 0.048, 0.0062), c, { rough: 0.2, metal: 1, kind: 7 }), ...[-0.043, 0.043].flatMap((y) => [piece(block(0.01, 0.022, 0.034, 0.003), c, { ...m, at: [q * 0.1275, y, 0.156], turn: [0, 0, q * y * 7.5] }), piece(new THREE.SphereGeometry(0.0038, 8, 6), c, { rough: 0.2, metal: 1, kind: 7, at: [q * 0.1325, y, 0.146] })])])];
  },
  pan: () => {
    const c = '#c6c9cd', m = { rough: 0.27, metal: 1, kind: 7 };
    return [piece(lathe([[0, 0], [0.092, 0], [0.098, 0.004], [0.1, 0.012], [0.1, 0.098], [0.1035, 0.103], [0.1035, 0.106], [0.099, 0.106]], 44), c, { ...m, turn: up }), piece(lathe([[0.099, 0.106], [0.0968, 0.1], [0.0965, 0.06]], 44), '#b9bcc1', { ...m, turn: up }),
      piece(skin((u, v) => { const a = u * 2 * PI, r = v * 0.097; return [cos(a) * r, sin(a) * r, 0.078 + 0.0012 * sin(r * 160 + a * 3) * (1 - v)]; }, 30, 8), (u, v) => (rnd(Math.floor(u * 30), Math.floor(v * 8)) > 0.86 ? '#d98a3e' : v > 0.88 ? '#8f3514' : '#bf5320'), { rough: 0.16 }),
      ...Array.from({ length: 9 }, (_, i) => { const a = i * 2.4, r = 0.02 + 0.062 * rnd(i, 3); return piece(i % 3 ? block(0.013, 0.011, 0.01, 0.0025) : new THREE.CylinderGeometry(0.008, 0.008, 0.005, 10), i % 3 ? '#e2a24c' : '#4f7a35', { rough: 0.4, at: [cos(a) * r, sin(a) * r, 0.079], turn: [i % 3 ? 0.3 : 1.4, 0.2, a] }); }),
      piece(tube([[0, 0.095, 0.078], [0, 0.125, 0.082], [0, 0.17, 0.092]], 0.0062, 14, 8), c, { rough: 0.2, metal: 1, kind: 7 }), piece(block(0.032, 0.006, 0.034, 0.003), c, { ...m, at: [0, 0.101, 0.076] }),
      piece(loft([[0, 0, 0], [0.0075, 0.006, 0], [0.0105, 0.0085, 0.012], [0.0115, 0.0095, 0.06], [0.0125, 0.0095, 0.12], [0.0105, 0.008, 0.142], [0, 0, 0.146]], oval(2.6), 18), '#1d1a19', { rough: 0.45, at: [0, 0.165, 0.091], turn: [-PI / 2 + 0.04, 0, 0] }), piece(new THREE.TorusGeometry(0.006, 0.0018, 6, 16), c, { rough: 0.2, metal: 1, kind: 7, at: [0, 0.314, 0.097], turn: [0, PI / 2, 0] })];
  },
  tray: () => {
    const w = 0.42, d = 0.3, wood = { rough: 0.42, kind: 1 }, c = '#7a4a28', S = STEEL;
    return [piece(box(w, d, 0.01, 0.018), '#8a5630', { ...wood, at: [0, 0, 0.005] }), ...[-1, 1].flatMap((q) => [piece(block(w, 0.011, 0.034, 0.003), c, { ...wood, at: [0, q * (d / 2 - 0.004), 0.02] }), piece(block(0.011, d - 0.014, 0.034, 0.003), c, { ...wood, at: [q * (w / 2 - 0.004), 0, 0.02] }), piece(lug(q, 0.206, 0.045, 0.1, 0.032, 0.0055), '#c79a4b', BRASS), ...[-0.05, 0.05].map((y) => piece(new THREE.CylinderGeometry(0.0095, 0.0095, 0.004, 12), '#c79a4b', { ...BRASS, at: [q * 0.2125, y, 0.034], turn: [0, 0, PI / 2] }))]),
      piece(lathe([[0, 0], [0.06, 0], [0.066, 0.004], [0.105, 0.012], [0.122, 0.018], [0.121, 0.02], [0.1, 0.0155], [0, 0.012]], 40), '#ece8de', { rough: 0.12, turn: up, at: [-0.062, 0.008, 0.011] }),
      piece(lathe([[0.1, 0], [0.104, 0.002], [0.103, 0.006], [0.099, 0.012], [0.095, 0.034], [0.082, 0.056], [0.056, 0.073], [0.026, 0.081], [0.008, 0.083]], 44), '#ced1d5', { rough: 0.2, metal: 1, kind: 7, turn: up, at: [-0.062, 0.008, 0.027] }), piece(lathe([[0.012, 0], [0.007, 0.004], [0.006, 0.01], [0.013, 0.017], [0.0145, 0.023], [0.01, 0.029], [0, 0.031]], 20), '#c79a4b', { ...BRASS, turn: up, at: [-0.062, 0.008, 0.108] }),
      piece(block(0.062, 0.1, 0.008, 0.003), '#efe8da', { rough: 0.9, kind: 3, at: [0.134, 0.075, 0.014], turn: [0, 0, 0.06] }), piece(block(0.0625, 0.012, 0.0085, 0.002), '#a3262c', { rough: 0.9, kind: 3, at: [0.136, 0.042, 0.0142], turn: [0, 0, 0.06] }), piece(box(0.013, 0.1, 0.0022, 0.004), '#c9ccd1', { ...S, at: [0.134, 0.073, 0.0195], turn: [0, 0, 0.06] }),
      // What is in the glass comes before the glass.
      piece(lathe([[0, 0.006], [0.0255, 0.007], [0.0305, 0.078], [0, 0.078]], 26), '#c8791f', { rough: 0.08, glow: 0.05, turn: up, at: [0.128, -0.062, 0.011] }), piece(lathe([[0, 0], [0.026, 0], [0.028, 0.004], [0.0335, 0.104], [0.032, 0.104], [0.0268, 0.007], [0, 0.0065]], 30), '#dfe8ee', { rough: 0.07, kind: 4, turn: up, at: [0.128, -0.062, 0.011] })];
  },
  oventray: () => {
    const c = '#4b4d52', m = { rough: 0.42, metal: 0.85 }, w = 0.2, d = 0.145;
    const pie = (x, y, i) => {
      const at = [x + 0.004 * (rnd(i) - 0.5), y + 0.004 * (rnd(i, 2) - 0.5), 0.0035], a = rnd(i, 5) * 6, crust = (u, v) => dim(v > 0.75 ? '#c98a42' : v > 0.35 ? '#e0b06a' : '#d79f56', 0.86 + 0.26 * rnd(i, 7));
      return [piece(skin((u, v) => { const k = [[0.021, 0], [0.0285, 0.016], [0.031, 0.0185], [0.0275, 0.0215], [0.017, 0.0245], [0, 0.0255]][Math.round(v * 5)], t = u * 2 * PI, r = k[0] * (1 + (v > 0.1 && v < 0.65 ? 0.05 * cos(t * 12) : 0)); return [cos(t) * r, sin(t) * r, k[1]]; }, 24, 5), crust, { rough: 0.6, at, turn: [0, 0, a] }), piece(flat(star(0.0155)), '#f3e3c2', { rough: 0.85, at: [at[0], at[1], at[2] + 0.0262], turn: [0, 0, a] })];
    };
    return [piece(loft([[0, 0, -0.002], [w - 0.012, d - 0.012, -0.002], [w - 0.004, d - 0.004, 0.003], [w, d, 0.017], [w + 0.005, d + 0.005, 0.018], [w + 0.005, d + 0.005, 0.0155]], corners(0.12), 28), c, m), piece(loft([[w, d, 0.0175], [w - 0.0055, d - 0.0055, 0.0045], [w - 0.013, d - 0.013, 0], [0, 0, 0]], corners(0.12), 28), '#5b5d62', m),
      piece(skin((u, v) => { const x = (u - 0.5) * 0.375, y = (v - 0.5) * 0.262; return [x, y, 0.0015 + 0.0015 * rnd(Math.round(u * 12), Math.round(v * 8)) + 0.011 * ease((Math.abs(x) - 0.17) / 0.017)]; }, 12, 8), '#d9c7a0', { rough: 0.8 }),
      ...[-0.135, -0.045, 0.045, 0.135].flatMap((x, i) => [-0.088, 0, 0.088].flatMap((y, j) => pie(x, y, i * 3 + j)))];
  },
  foil: () => {
    const lump = (i, j) => rnd(i % 46, j) - 0.5;
    return [piece(lathe([[0, 0], [0.066, 0], [0.072, 0.004], [0.1, 0.012], [0.118, 0.026], [0.121, 0.028], [0.117, 0.029], [0.07, 0.01], [0, 0.008]], 44), '#ece8de', { rough: 0.12, turn: up }), piece(new THREE.TorusGeometry(0.109, 0.0011, 4, 48), '#3b5d86', { rough: 0.15, at: [0, 0, 0.0186] }),
      piece(skin((u, v) => {
        const i = Math.round(u * 46), j = Math.round(v * 16), a = ((i % 46) / 46) * 2 * PI + (j < 16 ? 0.075 * lump(i, j + 40) : 0), under = v > 0.92 ? 1 : 0;
        const r = 0.125 * Math.min(1, v / 0.88) ** 0.9 + (v > 0.7 ? 0.0055 * lump(i, j) : 0.004 * lump(i, j)) - under * 0.003, z = 0.03 + 0.05 * (1 - Math.min(1, v / 0.88) ** 2.6) + (j ? 0.0125 * lump(i, j + 9) * (1 - 0.5 * v) : 0) - under * 0.0105;
        return [cos(a) * r, sin(a) * r, z];
      }, 46, 16, true), '#dcdfe4', { rough: 0.27, metal: 1, kind: 7 })];
  },
  bowl: (c = '#3f6d8c') => [
    piece(lathe([[0, 0], [0.03, 0], [0.032, 0.002], [0.031, 0.007], [0.05, 0.016], [0.067, 0.034], [0.0755, 0.058], [0.0762, 0.061], [0.0745, 0.0625]], 40), (u, v, x, y) => (y > 0.0565 || (y > 0.044 && y < 0.049) ? '#efe9da' : c), { rough: 0.16, turn: up }),
    piece(lathe([[0.0745, 0.0625], [0.0725, 0.059], [0.066, 0.042]], 40), '#efe9da', { rough: 0.16, turn: up }), piece(rod(0.0685, 0.0015, 0.0685, 32), '#f4f0e6', { rough: 0.2, turn: up, at: [0, 0, 0.046] }),
    ...Array.from({ length: 21 }, (_, i) => { const a = i * 2.4, r = 0.0125 * Math.sqrt(i + 0.4); return piece(new THREE.TorusGeometry(0.0066, 0.0032, 5, 9), ['#d99a45', '#c9812f', '#e2ab5a'][i % 3], { rough: 0.75, at: [cos(a) * r, sin(a) * r, 0.0482 + 0.002 * rnd(i)], turn: [0.7 * (rnd(i, 4) - 0.5), 0.7 * (rnd(i, 6) - 0.5), 0] }); }),
    piece(tube([[0.02, 0.012, 0.045], [0.048, 0.03, 0.066], [0.085, 0.052, 0.088], [0.112, 0.068, 0.097]], 0.0024, 20, 8), '#c9ccd1', STEEL), piece(loft([[0, 0, -0.0014], [0.013, 0.0052, -0.001], [0.0135, 0.0058, 0.0004], [0, 0, 0.0016]], oval(2.2), 16), '#c9ccd1', { ...STEEL, at: [0.108, 0.0655, 0.0965], turn: [0, -0.3, 0.54] }),
  ],
  board: () => {
    const s = new THREE.Shape(), a = 0.105, r = 0.028; // the board, with its neck towards +y
    s.moveTo(-a + r, -0.19); s.lineTo(a - r, -0.19); s.quadraticCurveTo(a, -0.19, a, -0.19 + r); s.lineTo(a, 0.07); s.quadraticCurveTo(a, 0.105, a - 0.034, 0.108); s.quadraticCurveTo(0.03, 0.112, 0.026, 0.135); s.lineTo(0.023, 0.19); s.quadraticCurveTo(0.02, 0.213, 0, 0.213); s.quadraticCurveTo(-0.02, 0.213, -0.023, 0.19); s.lineTo(-0.026, 0.135); s.quadraticCurveTo(-0.03, 0.112, -a + 0.034, 0.108); s.quadraticCurveTo(-a, 0.105, -a, 0.07); s.lineTo(-a, -0.19 + r); s.quadraticCurveTo(-a, -0.19, -a + r, -0.19);
    const hole = new THREE.Path(); hole.absarc(0, 0.192, 0.0085, 0, 2 * PI, true); s.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2, curveSegments: 8 }).translate(0, 0, -0.006), ring = [[a - 0.017, -0.172], [a - 0.014, -0.05], [a - 0.017, 0.082], [0, 0.091], [-a + 0.017, 0.082], [-a + 0.014, -0.05], [-a + 0.017, -0.172], [0, -0.176], [a - 0.017, -0.172]];
    return [piece(g, '#c08a52', { rough: 0.6, kind: 1 }), piece(band(ring.map(([x, y]) => [x, y, 0.0106]), 0.0055, [0, 0, 1], 64), '#7d5128', { rough: 0.7 }), ...[-0.062, -0.021, 0.024, 0.066].map((x) => piece(band([[x, -0.186, 0.0104], [x + 0.001, 0, 0.0104], [x, 0.1, 0.0104]], 0.0009, [0, 0, 1], 2), '#8a5b30', { rough: 0.7 })),
      piece(tube([[0, 0.196, 0.004], [0.007, 0.222, 0.012], [0, 0.245, 0.006], [-0.007, 0.222, -0.006], [0, 0.196, 0.004]], 0.0018, 24, 5), '#e6d9bd', { rough: 0.9, kind: 3 })];
  },
  // The blade points along -y with its edge down; it is round at the end, like any bread knife.
  knife: () => {
    const s = new THREE.Shape(), n = 22, L = 0.205; s.moveTo(0, 0.013); s.lineTo(L - 0.02, 0.013); s.quadraticCurveTo(L, 0.012, L, -0.002); s.quadraticCurveTo(L - 0.001, -0.0145, L - 0.016, -0.0155);
    for (let i = 1; i <= n; i++) { const x = (L - 0.016) * (1 - i / n), w = (L - 0.016) / n; s.quadraticCurveTo(x + w / 2, -0.0105, x, -0.0155); } s.lineTo(0, 0.013);
    return [piece(onEdge(new THREE.ExtrudeGeometry(s, { depth: 0.0016, bevelEnabled: false, curveSegments: 3 }), -1), (u, v, x, y, z) => dim('#a9adb3', 0.3 + 0.55 * ease((0.013 - z) / 0.026)), { rough: 0.32, metal: 1, kind: 7, at: [0.0008, 0, 0] }), piece(loft([[0.006, 0.012, 0], [0.0075, 0.0135, 0.004], [0.0075, 0.0135, 0.012]], oval(3), 16), '#c79a4b', { ...BRASS, turn: [-PI / 2, 0, 0], at: [0, -0.004, 0] }),
      piece(loft([[0.0075, 0.0125, 0], [0.0092, 0.0135, 0.018], [0.0098, 0.0128, 0.055], [0.0098, 0.0145, 0.1], [0.0085, 0.0165, 0.116], [0.005, 0.011, 0.123], [0, 0, 0.124]], oval(2.6), 20), '#7b4a28', { rough: 0.45, turn: [-PI / 2, 0, 0], at: [0, 0.006, 0] }), ...[0.03, 0.06, 0.09].map((y) => piece(new THREE.CylinderGeometry(0.0032, 0.0032, 0.0205, 10), '#c79a4b', { ...BRASS, turn: [0, 0, PI / 2], at: [0, 0.008 + y, 0.001] }))];
  },
  // Points along -y, the big bow below. Open a little, so there are two blades to see.
  shears: () => {
    const blade = (q) => {
      const s = new THREE.Shape([[0.012, -0.0105], [0.012, 0.0085], [-0.03, 0.0095], [-0.165, 0.001], [-0.167, -0.0015], [-0.03, -0.0055]].map(([x, y]) => new THREE.Vector2(x, y * q))), turn = (g) => g.rotateX(q * 0.1).translate(0.0021 * q, 0, 0), big = q > 0, m = { rough: 0.3 }, c = '#191719';
      const ring = big ? [[0.022, -0.007], [0.05, -0.012], [0.075, -0.012], [0.112, -0.015], [0.129, -0.032], [0.112, -0.05], [0.082, -0.05], [0.062, -0.038], [0.052, -0.02], [0.05, -0.012]] : [[0.022, 0.007], [0.05, 0.012], [0.07, 0.014], [0.092, 0.02], [0.1, 0.034], [0.09, 0.048], [0.072, 0.047], [0.061, 0.034], [0.056, 0.02], [0.05, 0.012]];
      return [piece(onEdge(new THREE.ExtrudeGeometry(s, { depth: 0.0022, bevelThickness: 0.0006, bevelSize: 0.0006, bevelSegments: 1 })), (u, v, x, y, z) => dim('#a9adb3', 0.3 + 0.5 * ease((0.0085 - q * z) / 0.016)), { rough: 0.32, metal: 1, kind: 7, at: [-0.0011, 0, 0] }), piece(block(0.0075, 0.036, 0.017, 0.003), c, { ...m, at: [0, 0.02, -0.004 * q] }), piece(tube(ring.map(([y, z]) => [0, y, z]), 0.0046, 40, 8), c, m)].map(turn);
    };
    return [...blade(1), ...blade(-1), piece(new THREE.CylinderGeometry(0.0062, 0.0062, 0.0115, 14), '#c79a4b', { ...BRASS, turn: [0, 0, PI / 2] })];
  },
  cloth: (c = '#a8281f') => {
    const at = (u, v) => {
      const a = (u - 0.5) * 0.23 - 0.02, s = -0.33 + 0.57 * v, side = Math.sign(s) || 1, q = Math.abs(s), arc = 0.07, th = Math.min(1, q / arc) * (PI / 2), h = Math.max(0, q - arc), k = ease(h / 0.16);
      const fold = 0.015 * sin(a * 46 + side * 1.4) + 0.006 * sin(a * 103 + 2 * side), y = side * (0.05 * sin(th) + 0.012 * k) + fold * k;
      return [a * (1 - 0.13 * k) - 0.005 * k, y, -0.024 * (1 - cos(th)) - h + 0.0035 * sin(a * 46) * k];
    };
    const mix = (a, b, k) => new THREE.Color(a).lerp(new THREE.Color(b), k), hue = [mix('#f3ecdc', c, 0), mix('#f3ecdc', c, 0.5), mix('#f3ecdc', c, 1)], hem = (f) => piece(tube(Array.from({ length: 25 }, (_, i) => f(i / 24)), 0.0017, 36, 5), hue[0], { rough: 0.9, kind: 3 });
    return [piece(skin(at, 21, 38), (u, v) => hue[(Math.floor(u * 7) % 2) + (Math.floor(v * 19) % 2)], { rough: 0.92, kind: 3 }), hem((k) => at(k, 0)), hem((k) => at(k, 1)), hem((k) => at(0, k)), hem((k) => at(1, k))];
  },
  // The spout is towards +x and the handle towards -x.
  boat: () => {
    const wall = (rings) => skin((u, v) => {
      const [r, z, lift] = rings[Math.round(v * (rings.length - 1))], a = u * 2 * PI, s = Math.max(0, cos(a)) ** 7 * lift, b = Math.max(0, -cos(a)) ** 4 * lift;
      return [cos(a) * r * 0.079 + 0.036 * s, sin(a) * r * 0.044 * (1 - 0.35 * s), z + 0.02 * s + 0.008 * b];
    }, 48, rings.length - 1), china = '#efece4', g = { rough: 0.1 };
    return [piece(wall([[0, 0, 0], [0.52, 0, 0], [0.55, 0.004, 0], [0.47, 0.011, 0], [0.5, 0.014, 0], [0.82, 0.026, 0.05], [1, 0.044, 0.3], [0.99, 0.058, 0.7], [1.04, 0.07, 1], [1.02, 0.0725, 1]]), (u, v) => (v > 0.78 && v < 0.9 ? '#33557f' : v > 0.21 && v < 0.33 ? '#33557f' : china), g), piece(wall([[1.02, 0.0725, 1], [0.985, 0.069, 1], [0.94, 0.057, 0.7], [0.92, 0.05, 0.45]]), china, g), piece(wall([[0.95, 0.058, 0.62], [0, 0.058, 0]]), '#5d3216', { rough: 0.14 }),
      piece(tube([[-0.076, 0, 0.074], [-0.1, 0, 0.09], [-0.124, 0, 0.082], [-0.13, 0, 0.058], [-0.114, 0, 0.034], [-0.09, 0, 0.026], [-0.066, 0, 0.03]], 0.0047, 34, 10), china, g), piece(new THREE.SphereGeometry(0.0065, 10, 8), china, { ...g, at: [-0.108, 0, 0.092] })];
  },
  tangerine: () => [
    piece(skin((u, v) => { const a = u * 2 * PI, b = v * PI, r = 0.0325 * (1 - 0.12 * cos(b) ** 8) * (1 + 0.012 * cos(a * 9) * sin(b)); return [cos(a) * sin(b) * r, sin(a) * sin(b) * r, -cos(b) * r * 0.86]; }, 36, 22), (u, v) => dim('#ef8420', 0.9 + 0.2 * rnd(Math.floor(u * 36), Math.floor(v * 22))), { rough: 0.38 }),
    piece(flat(star(0.0062, 0.5)), '#56702c', { rough: 0.7, at: [0, 0, 0.0253] }), piece(rod(0.0013, 0.009, 0.0017, 6), '#6b5a2c', { rough: 0.8, turn: up, at: [0, 0, 0.029] }),
    ...[[0.4, 1], [2.2, 0.72]].map(([a, k]) => piece(skin((u, v) => { const l = u * 0.042 * k, w = 0.0105 * k * sin(PI * u ** 0.8) * (v - 0.5) * 2; return [l, w, 0.006 * sin(u * 2.6) + 0.12 * Math.abs(w) - 0.006 * u]; }, 10, 4), '#3f6b2a', { rough: 0.35, at: [0, 0, 0.0285], turn: [0, 0, a] })),
  ],
  // --- about the house
  broom: () => {
    const straw = (i, k) => dim(['#d8b25f', '#c99c48', '#e2c27a', '#b98a3a'][Math.floor(rnd(i, 2) * 4)], k), n = 84;
    const shape = [[0.004, 0.105, 0.017], [0.06, 0.128, 0.022], [0.13, 0.115, 0.024], [0.2, 0.085, 0.024], [0.26, 0.045, 0.022], [0.3, 0.024, 0.019], [0.335, 0.018, 0.0175], [0.36, 0.0135, 0.0135]];
    const at = (z) => { const j = Math.max(1, shape.findIndex((s) => s[0] >= z)), [a, b] = [shape[j - 1], shape[j]], k = (z - a[0]) / (b[0] - a[0]); return a.map((v, i) => v + (b[i] - v) * k); };
    const lace = (z, c, r = 0.0021) => { const [, w, d] = at(z); return piece(tube(Array.from({ length: 33 }, (_, i) => { const [x, y] = oval(2.6)(i, 32); return [y * (d + 0.0016), x * (w + 0.0016), z]; }), r, 36, 4), c, { rough: 0.6 }); };
    return [piece(skin((u, v) => { const j = Math.round(v * (shape.length - 1)), [z, w, d] = shape[j], i = Math.round(u * n) % n, [x, y] = oval(2.6)(i, n), k = 1 + (i % 2 ? -0.06 : 0.05); return [y * d * k, x * w * (1 + 0.02 * (i % 2)), z + (j ? 0 : 0.016 * rnd(i, 9) - 0.004)]; }, n, shape.length - 1), (u, v, x, y, z) => straw(Math.floor(u * n), 0.62 + 0.5 * ease(z / 0.2)), { rough: 0.85 }),
      ...Array.from({ length: 46 }, (_, i) => { const x = (rnd(i, 1) - 0.5) * 0.2, y = (rnd(i, 4) - 0.5) * 0.03; return piece(new THREE.CylinderGeometry(0.0013, 0.0009, 0.05, 4, 1, true), straw(i, 0.95), { rough: 0.85, turn: [PI / 2 + x * 1.2, 0, 0], at: [y, x * 1.02, 0.02 + 0.006 * rnd(i, 6)] }); }),
      ...[0.13, 0.165, 0.2].map((z) => lace(z, '#a5281f')), ...[0.3, 0.306, 0.312, 0.318, 0.324, 0.33].map((z) => lace(z, '#c3c6cb', 0.0028)),
      piece(rod(0.0125, 1.06, 0.0115, 16), '#a8713c', { rough: 0.45, kind: 1, turn: up, at: [0, 0, 0.85] }), piece(lathe([[0.0118, 0], [0.0123, 0.002], [0.0123, 0.13], [0.0095, 0.143], [0, 0.146]], 16), '#a5281f', { rough: 0.35, turn: up, at: [0, 0, 1.245] }), piece(tube([[0, 0, 1.372], [0, 0.016, 1.4], [0, 0, 1.425], [0, -0.016, 1.4], [0, 0, 1.372]], 0.0018, 20, 5), '#e6d9bd', { rough: 0.9, kind: 3 })];
  },
  laptop: () => {
    const c = '#a9acb1', m = { rough: 0.34, metal: 0.75 }, w = 0.312, d = 0.216, lean = 0.3, lid = { turn: [lean, 0, 0], at: [0, -d / 2 + 0.004, 0.009] };
    const on = (g, color, glow, x, z, y = 0.0036) => piece(g.rotateX(PI / 2).translate(x, y, z), color, { rough: 0.12, glow, ...lid }), pane = (a, b) => new THREE.PlaneGeometry(a, b);
    return [piece(box(w, d, 0.013, 0.012), c, m), piece(new THREE.PlaneGeometry(0.272, 0.096), '#26282c', { rough: 0.6, at: [0, -0.034, 0.0068] }), piece(new THREE.PlaneGeometry(0.096, 0.06), '#96999e', { rough: 0.25, metal: 0.6, at: [0, 0.062, 0.0069] }),
      ...Array.from({ length: 5 }, (_, j) => Array.from({ length: j === 4 ? 9 : 14 }, (_, i) => { const wide = j === 4 && i === 4; return piece(new THREE.BoxGeometry(wide ? 0.09 : 0.0155, 0.0145, 0.002), '#111215', { rough: 0.5, glow: 0.02, at: [j === 4 ? (i < 4 ? -0.1255 + i * 0.0193 : wide ? 0 : 0.068 + (i - 5) * 0.0193) : -0.1255 + i * 0.0193, 0.0045 - (4 - j) * 0.0192, 0.0076] }); })).flat(),
      ...[-0.1, 0.1].map((x) => piece(rod(0.0055, 0.05, 0.0055, 12), '#5f6267', { ...m, turn: [0, 0, PI / 2], at: [x, -d / 2 + 0.004, 0.0085] })),
      piece(box(w, 0.206, 0.006, 0.012).rotateX(PI / 2).translate(0, 0, 0.106), c, { ...m, ...lid }), on(pane(0.3, 0.192), '#101216', 0, 0, 0.108, 0.0033), on(pane(0.288, 0.178), '#31507c', 0.85, 0, 0.109),
      on(pane(0.17, 0.142), '#d9dde2', 0.85, 0.03, 0.112, 0.0039), on(pane(0.17, 0.011), '#8d99a8', 0.8, 0.03, 0.1775, 0.0041), on(pane(0.07, 0.044), '#d58b4a', 0.9, -0.01, 0.142, 0.0042), ...[0.155, 0.146, 0.137, 0.128, 0.11, 0.101, 0.092, 0.083, 0.074, 0.056].map((z, i) => on(pane(z > 0.12 ? 0.06 : 0.12 + 0.024 * rnd(i), 0.0032), '#59626e', 0.5, z > 0.12 ? 0.072 : 0.026, z, 0.0042)), ...[0.16, 0.128, 0.096, 0.064].map((z, i) => on(pane(0.05, 0.024), ['#6f8fc0', '#58759f'][i % 2], 0.8, -0.1, z, 0.0039)),
      piece(new THREE.ShapeGeometry(new THREE.Shape(star(0.017, 0.42, 6).map(([x, y]) => new THREE.Vector2(x, y)))).rotateX(PI / 2).translate(0, -0.0034, 0.112), '#e9f1ff', { rough: 0.2, glow: 1.1, ...lid })];
  },
  metronome: () => {
    const wood = { rough: 0.3 }, sq = corners(0.09), c = (u, v, x, y, z) => dim('#7a3b1c', 0.82 + 0.3 * rnd(Math.floor((x + y) * 420), 3) * (0.6 + 0.4 * sin(z * 60))), lean = 0.166, front = { turn: [-lean, 0, 0], at: [0, -0.0595, 0.03] };
    return [piece(loft([[0, 0, 0.005], [0.066, 0.066, 0.005], [0.068, 0.068, 0.008], [0.068, 0.068, 0.018], [0.062, 0.062, 0.023], [0.06, 0.06, 0.028]], sq, 24), '#5f2c14', wood), piece(loft([[0.06, 0.06, 0.028], [0.0285, 0.0285, 0.216], [0.031, 0.031, 0.218], [0.031, 0.031, 0.224], [0.02, 0.02, 0.233], [0, 0, 0.238]], sq, 24), c, wood), ...[-1, 1].flatMap((a) => [-1, 1].map((b) => piece(new THREE.SphereGeometry(0.0075, 10, 6), '#c79a4b', { ...BRASS, at: [a * 0.052, b * 0.052, 0.0045] }))),
      piece(flat([[-0.044, 0.004], [0.044, 0.004], [0.0205, 0.176], [-0.0205, 0.176]]).rotateX(PI / 2).translate(0, -0.0012, 0), '#1c0f09', { rough: 0.5, ...front }), piece(flat([[-0.0125, 0.034], [0.0125, 0.034], [0.0115, 0.17], [-0.0115, 0.17]]).rotateX(PI / 2).translate(0, -0.0018, 0), '#eadfc2', { rough: 0.6, ...front }), ...Array.from({ length: 13 }, (_, i) => piece(new THREE.PlaneGeometry(i % 3 ? 0.007 : 0.012, 0.0011).rotateX(PI / 2).translate(i % 2 ? 0.006 : -0.006, -0.0023, 0.045 + i * 0.0098), '#2a1a12', { rough: 0.8, ...front })),
      ...[-1, 1].map((q) => piece(tube([[q * 0.0455, -0.0014, 0.003], [q * 0.0215, -0.0014, 0.177]], 0.0022, 2, 6), '#8d4a24', { ...wood, ...front })), piece(tube([[-0.0455, -0.0014, 0.003], [0.0455, -0.0014, 0.003]], 0.0022, 2, 6), '#8d4a24', { ...wood, ...front }),
      piece(rod(0.0016, 0.166, 0.0012, 8).translate(0, 0.093, 0).rotateX(PI / 2).translate(0, -0.007, 0), '#dfe2e6', { ...STEEL, ...front }), piece(new THREE.ExtrudeGeometry(new THREE.Shape([[-0.0095, 0], [0.0095, 0], [0.0068, 0.02], [-0.0068, 0.02]].map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.005, bevelThickness: 0.0009, bevelSize: 0.0009, bevelSegments: 1 }).rotateX(PI / 2).translate(0, -0.0045, 0.118), '#d2a552', { ...BRASS, ...front }),
      piece(rod(0.0022, 0.02, 0.0022, 8), '#c79a4b', { ...BRASS, turn: [0, 0, PI / 2], at: [-0.066, 0, 0.06] }), piece(block(0.004, 0.02, 0.012, 0.002), '#c79a4b', { ...BRASS, at: [-0.077, 0, 0.06] })];
  },
  // A jigsaw. The picture's top is towards +y.
  box: () => {
    const w = 0.38, d = 0.27, h = 0.05, z = h / 2, layer = (g, c, k, o = {}) => piece(g, c, { rough: 0.32, at: [0, 0, z + 0.0004 + k * 0.00035], ...o }), px = w / 2 - 0.006, py = d / 2 - 0.006, low = -py + 0.026;
    const hill = (k, c, f) => { const p = [[-px, low]]; for (let i = 0; i <= 24; i++) { const x = -px + (2 * px * i) / 24; p.push([x, f(x)]); } p.push([px, low]); return layer(flat(p), c, k); };
    const house = (x, y, s, c, roof) => [layer(flat([[x - 0.024 * s, y], [x + 0.024 * s, y], [x + 0.024 * s, y + 0.03 * s], [x - 0.024 * s, y + 0.03 * s]]), c, 5), layer(flat([[x - 0.03 * s, y + 0.028 * s], [x + 0.03 * s, y + 0.028 * s], [x, y + 0.056 * s]]), roof, 6), ...[-0.012, 0.010].map((q) => layer(flat([[x + (q - 0.005) * s, y + 0.012 * s], [x + (q + 0.007) * s, y + 0.012 * s], [x + (q + 0.007) * s, y + 0.024 * s], [x + (q - 0.005) * s, y + 0.024 * s]]), '#ffc45e', 6, { glow: 0.12 }))];
    const pine = (x, y, s) => [0, 1, 2].map((i) => layer(flat([[x - (0.017 - i * 0.004) * s, y + i * 0.015 * s], [x + (0.017 - i * 0.004) * s, y + i * 0.015 * s], [x, y + (0.026 + i * 0.015) * s]]), ['#1d4a3a', '#23573f', '#2c6647'][i], 7 + i * 0.4));
    const cut = (a, b, k) => band(Array.from({ length: 49 }, (_, i) => { const u = i / 48, f = (u * k) % 1, s = Math.floor(u * k) % 2 ? 1 : -1, bump = 0.0075 * s * Math.max(0, 1 - Math.abs(f - 0.5) / 0.2) ** 0.6, dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return [a[0] + dx * u - (dy / l) * bump, a[1] + dy * u + (dx / l) * bump, 0]; }), 0.0009, [0, 0, 1], 72);
    const tab = []; for (let i = 0; i < 40; i++) { const a = (i / 40) * 2 * PI, sq = 0.0135 / Math.max(Math.abs(cos(a)), Math.abs(sin(a))), knob = Math.max(0, cos(a * 2)) ** 12 * 0.0065, dent = Math.abs(a - PI) < 0.8 || Math.abs(a - 1.5 * PI) < 0.8 ? -1.2 : 1; tab.push([cos(a) * (sq + knob * dent), sin(a) * (sq + knob * dent)]); }
    return [piece(box(w - 0.006, d - 0.006, h - 0.004, 0.004), '#d9d2c2', { rough: 0.8, at: [0, 0, -0.003] }), piece(box(w, d, h - 0.01, 0.004), '#23406b', { rough: 0.38, at: [0, 0, 0.005] }), ...[-1, 1].map((q) => piece(new THREE.PlaneGeometry(0.16, 0.02).rotateX(q * -PI / 2), '#f1e7cf', { rough: 0.5, at: [-0.08, q * (d / 2 + 0.0006), 0.005] })),
      layer(new THREE.PlaneGeometry(2 * px, 2 * py, 1, 12), (u, v, x, y) => new THREE.Color('#e0966a').lerp(new THREE.Color('#1f3568'), ease((y + 0.02) / 0.1)), 0), layer(new THREE.CircleGeometry(0.0145, 24), '#fbeec6', 1, { at: [0.12, 0.086, z + 0.0008], glow: 0.08 }), ...Array.from({ length: 16 }, (_, i) => layer(new THREE.CircleGeometry(0.0013 + 0.0009 * rnd(i), 6), '#f7f2e4', 1, { at: [(rnd(i, 1) - 0.5) * 0.35, 0.055 + 0.066 * rnd(i, 2), z + 0.0008] })),
      hill(2, '#8fa6cf', (x) => 0.012 + 0.024 * sin(x * 21 + 1) + 0.01 * sin(x * 47)), hill(3, '#c6d3ea', (x) => -0.022 + 0.014 * sin(x * 17 + 3)), hill(4, '#eff2f7', (x) => -0.052 + 0.01 * sin(x * 14)), ...house(-0.095, -0.04, 1.15, '#a8432f', '#f4f5f8'), ...house(-0.02, -0.03, 0.95, '#d2a251', '#e9edf5'), ...house(0.07, -0.046, 1.4, '#8c3230', '#f4f5f8'), ...pine(-0.152, -0.055, 1.5), ...pine(0.13, -0.05, 1.7), ...pine(0.025, -0.044, 1.1), ...pine(0.163, -0.064, 1.25),
      layer(new THREE.PlaneGeometry(2 * px, 0.026), '#a3262c', 9, { at: [0, -py + 0.013, z + 0.0034] }), ...[[-0.115, 0.1], [-0.02, 0.06]].map(([x, l]) => layer(new THREE.PlaneGeometry(l, 0.009), '#f6ead0', 10, { at: [x, -py + 0.013, z + 0.0038] })), layer(flat(tab), '#f0b63a', 11, { at: [0.152, -py + 0.022, z + 0.0044], turn: [0, 0, 0.25] }),
      ...[1, 2, 3, 4, 5, 6].map((i) => layer(cut([-px + (2 * px * i) / 7, -py + 0.026], [-px + (2 * px * i) / 7, py], 4), '#33435f', 8.5)), ...[1, 2, 3].map((i) => layer(cut([-px, low + ((py - low) * i) / 4], [px, low + ((py - low) * i) / 4], 7), '#33435f', 8.5))];
  },
  bag: (c = '#d2542a') => {
    const w = 0.37, d = 0.35, h = 0.33, cloth = { rough: 0.62, kind: 3 }, web = { rough: 0.75, kind: 3 }, trim = '#1c1d20', rim = (z, r, col, k = 1) => piece(tube(Array.from({ length: 41 }, (_, i) => { const [x, y] = corners(0.16)(i % 40, 40); return [x * (w / 2) * k, y * (d / 2) * k, z]; }), r, 80, 5), col, web);
    const plate = (pts, col, k = 0, o = {}) => piece(flat(pts).rotateX(PI / 2).translate(0, -d / 2 - 0.0046 - k * 0.0006, 0), col, { rough: 0.35, ...o }), arc = Array.from({ length: 17 }, (_, i) => { const a = (i / 16) * PI; return [cos(a) * 0.052, 0.13 + sin(a) * 0.045]; });
    return [piece(loft([[0, 0, 0], [w / 2 - 0.012, d / 2 - 0.012, 0], [w / 2, d / 2, 0.012], [w / 2 + 0.004, d / 2 + 0.004, h * 0.45], [w / 2, d / 2, h - 0.05]], corners(0.16), 40), (u, v, x, y, z) => dim(c, 0.72 + 0.28 * ease(z / 0.12)), cloth), piece(loft([[w / 2 + 0.003, d / 2 + 0.003, h - 0.052], [w / 2 + 0.004, d / 2 + 0.004, h - 0.01], [w / 2 - 0.012, d / 2 - 0.012, h], [w / 4, d / 4, h + 0.006], [0, 0, h + 0.007]], corners(0.16), 40), c, cloth),
      rim(h - 0.052, 0.0042, trim, 1.012), rim(h - 0.004, 0.0032, trim, 0.985), rim(0.006, 0.0036, trim, 0.985), piece(loft([[w / 2 + 0.0055, d / 2 + 0.0055, 0.055], [w / 2 + 0.0058, d / 2 + 0.0058, 0.083]], corners(0.16), 40), '#dfe4e8', { rough: 0.3, metal: 0.4 }),
      plate([...arc, [-0.052, 0.13]], '#f4efe4'), plate([[-0.064, 0.117], [0.064, 0.117], [0.064, 0.125], [-0.064, 0.125]], '#f4efe4'), plate(Array.from({ length: 12 }, (_, i) => [cos((i / 6) * PI) * 0.0085, 0.182 + sin((i / 6) * PI) * 0.0085]), '#f4efe4'), piece(block(0.02, 0.008, 0.013, 0.002), '#c9ccd1', { ...STEEL, at: [0.06, -d / 2 - 0.006, h - 0.053] }), piece(block(0.008, 0.004, 0.03, 0.002), trim, { rough: 0.6, at: [0.06, -d / 2 - 0.0085, h - 0.072] }),
      ...[-1, 1].flatMap((q) => [piece(tube([[q * 0.187, -0.062, 0.16], [q * 0.19, -0.062, 0.2], [q * 0.207, -0.048, 0.226], [q * 0.212, 0, 0.23], [q * 0.207, 0.048, 0.226], [q * 0.19, 0.062, 0.2], [q * 0.187, 0.062, 0.16]], 0.0078, 30, 7), trim, web), ...[-0.062, 0.062].map((y) => piece(block(0.006, 0.03, 0.12, 0.002), trim, { ...web, at: [q * 0.19, y, 0.115] }))]), piece(tube([[-0.07, 0, h + 0.004], [-0.06, 0, h + 0.026], [0, 0, h + 0.032], [0.06, 0, h + 0.026], [0.07, 0, h + 0.004]], 0.007, 20, 7), trim, web)];
  },
  sheets: () => {
    const w = 0.21, d = 0.297, bow = (x, y) => 0.007 * cos(x * 14) - 0.03 * ease((y - 0.05) / 0.12) ** 2, ink = '#2b2622';
    const music = (side, seed) => { // eight systems on one side of a page
      const out = [], z = (x, y) => bow(x, y) + side * 0.0006;
      for (let s = 0; s < 8; s++) {
        const y0 = 0.105 - s * 0.031, lay = (x0, x1, y, t) => skin((u, v) => { const x = x0 + (x1 - x0) * u; return [x, y + (v - 0.5) * t, z(x, y)]; }, 5, 1);
        for (let l = 0; l < 5; l++) out.push(lay(-0.09, 0.09, y0 + l * 0.003, 0.00055)); for (const x of [-0.09, -0.03, 0.03, 0.09]) out.push(flat([[x - 0.0004, y0], [x + 0.0004, y0], [x + 0.0004, y0 + 0.012], [x - 0.0004, y0 + 0.012]]).translate(0, 0, z(x, y0)));
        for (let i = 0; i < 12; i++) { const r = rnd(i + s * 13, seed), x = -0.078 + i * 0.0142 + (i > 3 ? 0.002 : 0) + 0.002 * r, y = y0 + Math.floor(r * 8) * 0.0015, k = r > 0.5 ? 1 : -1; if (rnd(i, s + seed) < 0.13) continue; const at = z(x, y); out.push(new THREE.CircleGeometry(0.0021, 6).scale(1.25, 0.85, 1).translate(x, y, at + side * 0.0002), flat([[x - k * 0.0023, y], [x - k * 0.0015, y], [x - k * 0.0015, y - k * 0.0105 * -1], [x - k * 0.0023, y - k * 0.0105 * -1]]).translate(0, 0, at + side * 0.0002)); }
      }
      if (seed === 1) out.push(flat([[-0.045, 0.129], [0.045, 0.129], [0.045, 0.135], [-0.045, 0.135]]).translate(0, 0, z(0, 0.132)));
      return out.map((g) => piece(g, ink, { rough: 0.9 }));
    };
    const page = (a, x, y, z, k) => piece(sheet(w, d, bow, 0.0005, 8, 12), dim('#f0e8d6', k), { rough: 0.85, kind: 0, turn: [0, 0, a], at: [x, y, z] }), put = (list, a, x, y, z) => list.map((g) => g.applyMatrix4(new THREE.Matrix4().makeRotationZ(a).setPosition(x, y, z)));
    return [page(0.02, 0, 0, 0.003, 1), page(-0.07, 0.006, 0.006, 0, 0.92), page(0.09, -0.006, -0.004, -0.003, 0.96), ...put(music(1, 1), 0.02, 0, 0, 0.003), ...put(music(-1, 2), 0.09, -0.006, -0.004, -0.003)];
  },
  card: () => {
    const side = (q) => { const at = (x, y, k = 1) => ({ rough: 0.8, at: [x, y, q * (0.0006 + 0.0002 * k)] }); return [piece(new THREE.PlaneGeometry(0.128, 0.0032), '#b8322c', at(0, 0.021)), ...[0.009, -0.002, -0.013, -0.024, -0.035].map((y) => piece(new THREE.PlaneGeometry(0.128, 0.0009), '#7f9cc0', at(0, y))),
      piece(band(Array.from({ length: 26 }, (_, i) => [-0.05 + i * 0.0027, 0.0305 + 0.0032 * sin(i * 1.9), 0]), 0.0016, [0, 0, 1], 60), '#2a2f4a', at(0, 0, 2)), ...[0.011, 0, -0.011, -0.022].map((y, j) => piece(band(Array.from({ length: 34 }, (_, i) => [-0.055 + i * (0.0018 + 0.0008 * rnd(j)), y + 0.0021 * sin(i * 2.1 + j) * (0.4 + 0.6 * rnd(i, j)), 0]), 0.0011, [0, 0, 1], 70), '#2a2f4a', at(0, 0, 2))),
      piece(new THREE.CircleGeometry(0.0095, 20), '#c9973f', at(0.047, 0.0325 - 0.0005, 2)), piece(flat(star(0.0068)), '#f6ecd2', at(0.047, 0.032, 3)), piece(new THREE.CircleGeometry(0.0075, 14), '#d8c08c', at(-0.012, -0.03, 0.5))]; };
    return [piece(sheet(0.134, 0.092, () => 0, 0.0007, 1, 1), '#f3ead4', { rough: 0.8 }), ...side(1), ...side(-1)];
  },
  // Hangs from the hand at 0.
  key: () => {
    const m = { rough: 0.34, metal: 1 }, c = '#b98a3c', z = -0.135, loop = [[0, 0, z + 0.008], [0.008, 0.001, z + 0.03], [0.017, 0.001, z + 0.075], [0.011, 0, -0.012], [0, 0, 0.004], [-0.011, 0, -0.012], [-0.017, -0.001, z + 0.075], [-0.008, -0.001, z + 0.03], [0, 0, z + 0.008]];
    return [piece(band(loop, 0.0075, [0, 1, 0], 60).applyMatrix4(new THREE.Matrix4()), '#b3202c', { rough: 0.35 }), piece(skin((u, v) => { const p = new THREE.CatmullRomCurve3(loop.map((q) => V(...q))).getPoint(u); return [p.x, p.y + (v - 0.5) * 0.007, p.z]; }, 60, 1), '#c22a36', { rough: 0.35 }),
      piece(new THREE.TorusGeometry(0.0155, 0.0032, 8, 30), c, { ...m, turn: up, at: [0, 0, z - 0.006] }), ...[-1, 0, 1].map((i) => piece(new THREE.SphereGeometry(0.0046, 10, 8), c, { ...m, at: [Math.sin(i * 1.57) * 0.019, 0, z - 0.006 + (i ? 0 : 0.019)], size: [1, 0.8, 1] })), piece(lathe([[0, 0], [0.0036, 0], [0.0038, 0.052], [0.0058, 0.054], [0.0058, 0.057], [0.004, 0.059], [0.0055, 0.063], [0.0036, 0.067]], 14), c, { ...m, turn: up, at: [0, 0, z - 0.087] }),
      piece(block(0.021, 0.0042, 0.0085, 0.0008), c, { ...m, at: [0.012, 0, z - 0.081] }), piece(block(0.017, 0.0042, 0.0075, 0.0008), c, { ...m, at: [0.01, 0, z - 0.068] }), piece(block(0.006, 0.0042, 0.02, 0.0008), c, { ...m, at: [0.006, 0, z - 0.0745] })];
  },
  cable: () => {
    const wire = { rough: 0.38 }, colors = { r: '#b3221d', k: '#18181b' }, end = (c, x, y, z, a) => { // a clamp, jaws down
      const put = (g) => g.rotateY(a).translate(x, y, z); return [...[-1, 1].flatMap((q) => [piece(loft([[0.0055, 0.0065, 0], [0.0075, 0.008, -0.02], [0.0062, 0.0075, -0.05], [0.004, 0.006, -0.058]], corners(0.4), 12), c, { rough: 0.42, at: [q * 0.0075, 0, 0], turn: [0, q * 0.1, 0] }), piece(loft([[0.0035, 0.005, -0.05], [0.0042, 0.0055, -0.064], [0.0022, 0.0042, -0.088], [0, 0, -0.09]], corners(0.3), 8), '#c98a55', { rough: 0.3, metal: 1, at: [q * 0.011, 0, 0], turn: [0, q * -0.07, 0] })]), piece(new THREE.CylinderGeometry(0.0042, 0.0042, 0.016, 10), '#c9ccd1', { ...STEEL, at: [0, 0, -0.04] })].map(put); };
    const coil = (c, s, y) => piece(tube(Array.from({ length: 76 }, (_, i) => { const u = i / 75, a = PI / 2 + s * 0.35 + u * 2 * PI * 3.15, r = 0.1 + 0.007 * sin(i * 0.73 + s) + 0.006 * sin(i * 0.19), pull = ease((sin(a) - 0.55) / 0.45); return [cos(a) * r * (0.92 - 0.12 * pull), y + (0.017 * sin(u * 19 + s * 2)) * (1 - 0.65 * pull), -0.115 + sin(a) * (r * 1.12) - 0.004 * pull]; }), 0.0045, 140, 5), c, wire);
    return [coil(colors.r, 0, 0.004), coil(colors.k, 1, -0.004), ...[['r', -0.07, -0.014, -0.256, 0.3, -0.062, -0.205], ['k', -0.022, -0.018, -0.278, 0.06, -0.034, -0.217], ['r', 0.032, -0.016, -0.284, -0.12, 0.036, -0.217], ['k', 0.08, -0.012, -0.25, -0.34, 0.066, -0.203]].flatMap(([c, x, y, z, a, from, top]) => [piece(tube([[from, 0, top], [from + (x - from) * 0.3, y, (top + z) / 2 + 0.006], [x, y, z - 0.004]], 0.0045, 8, 5), colors[c], wire), ...end(colors[c], x, y, z, a)]),
      piece(tube(Array.from({ length: 17 }, (_, i) => { const a = (i / 8) * PI; return [0.0, sin(a) * 0.0145, -0.002 + cos(a) * 0.0145]; }), 0.004, 24, 6), '#2a2a2e', { rough: 0.7, at: [0.055, 0, -0.018], turn: [0, 0.6, 0] })];
  },
  // Lies along x with its hinges at the back (+y) and the lid standing up from them.
  'case-open': (c = '#1d1a1c', lining = '#274279') => {
    const L = 0.76, widths = [[0, 0.004], [0.006, 0.09], [0.04, 0.115], [0.3, 0.118], [0.5, 0.1], [0.75, 0.07], [0.96, 0.056], [0.995, 0.036], [1, 0.004]], side = new THREE.CatmullRomCurve3(widths.map(([u, w]) => V((u - 0.5) * L, w, 0)), false, 'centripetal').getSpacedPoints(28).map((p) => [p.x, p.y]);
    const ring = [...side, ...side.map(([x, y]) => [x, -y]).reverse()], n = ring.length, shape = (i) => ring[i % n], shell = (rings) => skin((u, v) => { const [e, z] = rings[Math.round(v * (rings.length - 1))], [x, y] = shape(Math.round(u * n)); return e >= 1 ? [0, 0, z] : [x * (1 - e / (L / 2)), y * (1 - e / 0.118), z]; }, n, rings.length - 1);
    const velvet = { rough: 0.95, kind: 3 }, hide = { rough: 0.55, kind: 3 }, deep = 0.066, shallow = 0.036, open = (g) => g.translate(0, 0.118, -shallow).rotateX(PI - 1.92).translate(0, 0.118, deep + 0.004); // the lid is made lying open and swung up on its hinges
    const fiddle = [[-0.2, 0.001], [-0.198, 0.04], [-0.17, 0.086], [-0.11, 0.092], [-0.055, 0.07], [-0.02, 0.066], [0.03, 0.08], [0.085, 0.076], [0.115, 0.045], [0.125, 0.024], [0.2, 0.02], [0.27, 0.021], [0.3, 0.03], [0.335, 0.026], [0.345, 0.001]].map(([x, w]) => V(x - 0.045, Math.min(w, 0.092), 0)), half = new THREE.CatmullRomCurve3(fiddle, false, 'centripetal').getPoints(44);
    const outline = [...half.map((p) => [p.x, p.y]), ...half.slice(1, -1).reverse().map((p) => [p.x, -p.y])], cushion = new THREE.Shape(ring.map(([x, y]) => new THREE.Vector2(x * 0.972, y * 0.94))); cushion.holes.push(new THREE.Path(outline.map(([x, y]) => new THREE.Vector2(x, y))));
    return [piece(shell([[1, 0], [0.012, 0], [0.004, 0.003], [0, 0.012], [0, deep - 0.003], [0.001, deep]]), c, hide), piece(shell([[0.001, deep], [0.007, deep], [0.008, deep - 0.012]]), '#b08a48', { rough: 0.4, metal: 0.8 }), piece(new THREE.ExtrudeGeometry(cushion, { depth: 0.036, bevelThickness: 0.004, bevelSize: 0.004, bevelOffset: -0.004, bevelSegments: 2 }), (u, v, x, y, z) => dim(lining, z < 0.02 ? 0.45 : 1.1), { ...velvet, at: [0, 0, 0.018] }), piece(flat(outline), dim(lining, 0.5), { ...velvet, at: [0, 0, 0.0165] }), piece(band([[0.2, -0.03, 0.0585], [0.2, 0, 0.0615], [0.2, 0.03, 0.0585]], 0.018, [0, 0, 1], 8), dim(lining, 1.5), velvet),
      ...[piece(shell([[1, 0], [0.012, 0], [0.004, 0.003], [0, 0.012], [0, shallow]]), c, hide), piece(shell([[0, shallow], [0.007, shallow], [0.008, shallow - 0.008]]), '#b08a48', { rough: 0.4, metal: 0.8 }), piece(shell([[0.007, shallow - 0.004], [0.012, 0.012], [0.03, 0.009], [1, 0.008]]), (u, v, x, y, z) => dim(lining, 0.72 + 0.45 * ease(z / 0.02)), velvet), ...[-0.2, 0.17].map((x) => piece(block(0.014, 0.05, 0.012, 0.004), '#2a1a12', { rough: 0.4, at: [x, 0.012, 0.017] })), piece(band([[-0.31, 0.03, 0.0125], [-0.1, 0.042, 0.018], [0.1, 0.04, 0.018], [0.29, 0.02, 0.0125]], 0.012, [0, 0, 1], 20), dim(lining, 1.6), { rough: 0.5, kind: 3 })].map(open),
      ...[-0.24, -0.06].map((x) => piece(rod(0.0045, 0.03, 0.0045, 8), '#c79a4b', { ...BRASS, turn: [0, 0, PI / 2], at: [x, 0.119, deep + 0.001] })), ...[-0.24, -0.05].map((x) => piece(block(0.028, 0.006, 0.022, 0.002), '#c79a4b', { ...BRASS, at: [x, -0.1165, deep - 0.012] })), piece(tube([[-0.19, -0.116, 0.034], [-0.185, -0.132, 0.036], [-0.1, -0.134, 0.036], [-0.095, -0.114, 0.034]], 0.006, 20, 7), '#3a241a', { rough: 0.5 })];
  },
  // --- things on wheels. They stand on the floor at 0 and go towards -y.
  bike: (c = '#2c6a56') => {
    const paint = { rough: 0.24 }, black = '#17171a', oak = { rough: 0.5, kind: 1 }, bar = (pts, r, col = c, m = paint, n = 4) => piece(tube(pts, r, n, 6), col, m), steel = { rough: 0.24, metal: 1, kind: 7 };
    const guard = (y, r, a0, a1) => piece(skin((u, v) => { const a = a0 + (a1 - a0) * u, t = (v - 0.5) * PI; return [sin(t) * 0.026, y - cos(a) * (r + 0.012 + 0.006 * cos(t)), r + sin(a) * (r + 0.012 + 0.006 * cos(t))]; }, 14, 3), c, paint), z0 = 0.27, z1 = 0.62, near = -0.52, far = -1.02;
    return [...wheel(0.29, 1), ...wheel(0.215, 2, 0, { spokes: 16, n: 28 }), guard(0.5, 0.29, PI * 0.3, PI * 1.02), guard(-1.2, 0.215, PI * 0.3, PI * 0.95),
      bar([[0, 0.08, 0.27], [0, 0.2, 0.68], [0, 0.225, 0.78]], 0.017), bar([[0, 0.225, 0.77], [0, 0.24, 0.91]], 0.0125, '#c9ccd1', steel, 2), bar([[0, 0.08, 0.27], [0, -0.3, 0.27], [0, -0.9, 0.24]], 0.021), bar([[0, 0.17, 0.6], [0, -0.42, 0.76]], 0.019), bar([[0, 0.08, 0.28], [0, -0.42, 0.7]], 0.019), bar([[0, -0.445, 0.27], [0, -0.41, 0.84]], 0.022), bar([[0, -0.9, 0.24], [0, -1.07, 0.45], [0, -1.11, 0.52]], 0.02),
      ...[-1, 1].flatMap((q) => [bar([[q * 0.012, 0.09, 0.27], [q * 0.045, 0.3, 0.28], [q * 0.045, 0.5, 0.29]], 0.009), bar([[q * 0.012, 0.19, 0.64], [q * 0.045, 0.36, 0.44], [q * 0.045, 0.5, 0.29]], 0.0085), bar([[q * 0.012, -1.115, 0.5], [q * 0.04, -1.14, 0.42], [q * 0.04, -1.2, 0.215]], 0.0105)]),
      bar([[0, -0.41, 0.82], [0, -0.4, 0.95], [0, -0.42, 0.985]], 0.0125, '#c9ccd1', steel), piece(tube([[-0.27, -0.24, 1.012], [-0.255, -0.33, 1.02], [-0.2, -0.41, 1.015], [-0.08, -0.43, 0.99], [0.08, -0.43, 0.99], [0.2, -0.41, 1.015], [0.255, -0.33, 1.02], [0.27, -0.24, 1.012]], 0.0108, 28, 6), '#c9ccd1', steel), ...[-1, 1].flatMap((q) => [piece(tube([[q * 0.2715, -0.232, 1.0115], [q * 0.262, -0.29, 1.0175], [q * 0.243, -0.355, 1.019]], 0.0165, 6, 8), '#5a3420', { rough: 0.6 }), piece(new THREE.SphereGeometry(0.0168, 9, 6), '#5a3420', { rough: 0.6, at: [q * 0.2715, -0.233, 1.0115] }), bar([[q * 0.2, -0.418, 1.008], [q * 0.232, -0.41, 0.985], [q * 0.262, -0.3, 0.983]], 0.0042, '#c9ccd1', steel, 6)]), piece(lathe([[0.022, 0], [0.024, 0.004], [0.02, 0.014], [0, 0.019]], 16), '#d2a552', { ...BRASS, turn: up, at: [-0.14, -0.425, 1.014] }),
      piece(skin((u, v) => { const y = -0.15 + 0.29 * u, w = 0.02 + 0.075 * ease((u - 0.3) / 0.45) * (1 - 0.35 * ease((u - 0.85) / 0.15)), a = (v - 0.5) * PI * 1.15; return [sin(a) * w * (u < 0.02 || u > 0.98 ? 0.5 : 1), 0.23 + y, 0.9 + cos(a) * 0.034 - 0.008 * sin(u * PI) + 0.014 * u]; }, 14, 8), '#5a3420', { rough: 0.42 }),
      piece(new THREE.TorusGeometry(0.075, 0.006, 4, 22), '#c9ccd1', { ...steel, turn: [0, PI / 2, 0], at: [-0.036, 0.08, 0.27] }), piece(new THREE.CylinderGeometry(0.071, 0.071, 0.003, 22), '#3a3c41', { rough: 0.4, metal: 0.8, turn: [0, 0, PI / 2], at: [-0.036, 0.08, 0.27] }), ...[-1, 1].flatMap((q) => [bar([[q * 0.04, 0.08, 0.27], [q * 0.058, 0.08 + q * 0.1, 0.27 - q * 0.1]], 0.0072, '#c9ccd1', steel, 2), piece(block(0.08, 0.058, 0.02, 0.005), black, { rough: 0.7, at: [q * 0.102, 0.08 + q * 0.103, 0.27 - q * 0.103] })]), ...[0.318, 0.222].map((z) => bar([[-0.036, 0.08, z + (z > 0.27 ? 0.024 : -0.022)], [-0.036, 0.5, z + (z > 0.27 ? -0.004 : 0.044)]], 0.0035, '#3a3c41', { rough: 0.5, metal: 0.8 }, 1)),
      // The box: planks with gaps, on a dark floor, a rail along the top
      piece(block(0.42, far * -1 + near, 0.016, 0.003), '#6b4526', { ...oak, at: [0, (near + far) / 2, z0 + 0.008] }), ...[0, 1, 2].flatMap((i) => { const z = z0 + 0.068 + i * 0.113; return [...[-1, 1].map((q) => piece(block(0.016, far * -1 + near, 0.106, 0.004), i === 1 ? '#b07a44' : '#a9713c', { ...oak, at: [q * 0.217, (near + far) / 2, z] })), ...[near, far].map((y) => piece(block(0.42, 0.016, 0.106, 0.004), i === 1 ? '#8a5a2e' : '#926234', { rough: 0.5, at: [0, y, z] }))]; }),
      ...[-1, 1].flatMap((q) => [near, far].map((y) => piece(block(0.03, 0.03, z1 - z0, 0.004), c, { ...paint, at: [q * 0.214, y, (z0 + z1) / 2] }))), piece(tube([[-0.217, near, z1], [0.217, near, z1], [0.217, far, z1], [-0.217, far, z1], [-0.217, near, z1]].flatMap(([x, y, z], i, all) => { const n = all[i + 1]; return n ? [0.02, 0.5, 0.98].map((k) => [x + (n[0] - x) * k, y + (n[1] - y) * k, z]) : [[x, y, z]]; }), 0.0115, 32, 5), c, paint),
      piece(lathe([[0, 0], [0.028, 0.004], [0.034, 0.02], [0.03, 0.05], [0, 0.062]], 16), '#c9ccd1', { ...steel, turn: [0, 0, 0], at: [0, far - 0.078, 0.5] }), piece(new THREE.CircleGeometry(0.0285, 18), '#fff0cf', { glow: 1.6, turn: [PI / 2, 0, 0], at: [0, far - 0.08, 0.5] }), bar([[0, 0.76, 0.5], [0, 0.785, 0.47]], 0.017, '#c0201c', { rough: 0.2, glow: 0.35 }, 2),
      piece(block(0.12, 0.3, 0.012, 0.003), black, { rough: 0.5, metal: 0.5, at: [0, 0.52, 0.635] }), ...[-1, 1].map((q) => bar([[q * 0.05, 0.6, 0.63], [q * 0.05, 0.5, 0.29]], 0.005, black, { rough: 0.5 }, 2)), ...[-1, 1].map((q) => bar([[q * 0.03, 0, 0], [q * 0.13, 0.05, -0.248]], 0.009, black, { rough: 0.5, part: 3 }, 2))];
  },
  // The person's hands are on the handles at y 0. It faces -y, away from them.
  wheelchair: (c = '#27375c') => {
    const steel = { rough: 0.22, metal: 1, kind: 7 }, chrome = '#c9ccd1', bar = (pts, r = 0.0105, n = 6) => piece(tube(pts, r, n, 6), chrome, steel), vinyl = { rough: 0.42 }, black = '#1a1a1d', drape = (a, b, sag, w = 0.205) => skin((u, v) => { const x = (u - 0.5) * 2, k = 1 - x * x; return [x * w, a[0] + (b[0] - a[0]) * v + sag[0] * k, a[1] + (b[1] - a[1]) * v + sag[1] * k]; }, 10, 3);
    return [...[-0.285, 0.285].flatMap((x) => wheel(0.3, 1, x, { tyre: 0.014, spokes: 16 })), ...[-0.316, 0.316].map((x) => piece(new THREE.TorusGeometry(0.262, 0.0065, 4, 30), chrome, { ...steel, part: 1, turn: [0, PI / 2, 0], at: [x, 0, 0] })), ...[-0.205, 0.205].flatMap((x) => [piece(new THREE.TorusGeometry(0.074, 0.016, 5, 16), '#2a2a2e', { rough: 0.7, part: 2, turn: [0, PI / 2, 0], at: [x, 0, 0] }), piece(new THREE.CylinderGeometry(0.064, 0.064, 0.012, 16), '#8f9298', { rough: 0.4, metal: 0.6, part: 2, turn: [0, 0, PI / 2], at: [x, 0, 0] })]),
      ...[-1, 1].flatMap((q) => { const x = q * 0.22; return [
        bar([[x, 0.055, 0.918], [x, -0.05, 0.922], [x, -0.095, 0.9], [x, -0.11, 0.84], [x, -0.115, 0.6], [x, -0.12, 0.2]], 0.0115, 16), piece(lathe([[0, -0.058], [0.013, -0.056], [0.0165, -0.05], [0.0155, -0.03], [0.0165, -0.01], [0.0155, 0.012], [0.0165, 0.034], [0.0135, 0.056], [0.0112, 0.058]], 10), black, { rough: 0.65, at: [x, 0, 0.92], turn: [PI, 0, 0] }), bar([[x, -0.115, 0.49], [x, -0.5, 0.495], [x, -0.545, 0.47], [x * 0.96, -0.62, 0.2], [x * 0.94, -0.645, 0.13]], 0.0115, 14), bar([[x, -0.12, 0.2], [x, -0.5, 0.2], [x, -0.555, 0.22]], 0.0105, 5), bar([[x, -0.5, 0.49], [x, -0.5, 0.2]], 0.0105, 2),
        bar([[x * 1.02, -0.112, 0.7], [x * 1.02, -0.38, 0.7], [x * 1.02, -0.43, 0.675], [x * 1.02, -0.44, 0.5]], 0.0095, 11), piece(block(0.05, 0.26, 0.028, 0.008), black, { rough: 0.5, at: [x * 1.02, -0.255, 0.72] }), piece(block(0.004, 0.29, 0.17, 0.0015), '#3d4a6a', { rough: 0.4, at: [x * 1.02, -0.275, 0.6] }),
        bar([[x * 0.93, -0.5, 0.2], [x * 0.93, -0.5, 0.17]], 0.014, 2), ...[-0.026, 0.026].map((e) => piece(block(0.005, 0.022, 0.1, 0.0015), '#8f9298', { ...steel, at: [q * 0.205 + e, -0.5, 0.13] })), piece(block(0.03, 0.026, 0.012, 0.003), '#8f9298', { ...steel, at: [q * 0.205 + 0, -0.5, 0.183], size: [2.1, 1, 1] }), piece(block(0.185, 0.115, 0.012, 0.004), black, { rough: 0.5, at: [q * 0.122, -0.685, 0.115], turn: [0.16, 0, 0] }),
        bar([[q * 0.205, -0.32 + q * 0.012, 0.47], [-q * 0.205, -0.32 + q * 0.012, 0.2]], 0.0105, 2), bar([[x * 1.06, -0.4, 0.49], [x * 1.12, -0.44, 0.56], [x * 1.14, -0.455, 0.6]], 0.006, 5), piece(new THREE.SphereGeometry(0.012, 8, 6), '#a5281f', { rough: 0.4, at: [x * 1.14, -0.458, 0.607] })]; }),
      piece(drape([-0.125, 0.503], [-0.52, 0.508], [0, -0.03]), c, vinyl), piece(drape([-0.125, 0.499], [-0.52, 0.504], [0, -0.03]), dim(c, 0.6), vinyl), piece(drape([-0.118, 0.54], [-0.112, 0.87], [0.032, 0]), c, vinyl), piece(drape([-0.123, 0.54], [-0.117, 0.87], [0.032, 0]), dim(c, 0.8), vinyl), ...[0.545, 0.868].map((z) => piece(tube(Array.from({ length: 9 }, (_, i) => { const x = (i - 4) / 4; return [x * 0.205, -0.115 + 0.032 * (1 - x * x), z]; }), 0.005, 14, 6), dim(c, 0.7), vinyl)), piece(tube(Array.from({ length: 9 }, (_, i) => { const x = (i - 4) / 4; return [x * 0.205, -0.522, 0.504 - 0.03 * (1 - x * x)]; }), 0.006, 14, 6), dim(c, 0.7), vinyl), bar([[-0.285, -0.14, 0.3], [0.285, -0.14, 0.3]], 0.009, 2)];
  },
};
export const PROPS = Object.keys(MAKE);

export function makeProp(name, ...how) {
  if (!MAKE[name]) throw new Error(`No prop "${name}": ${PROPS}`);
  const g = mergeGeometries(MAKE[name](...how).map((p) => { for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'tone', 'stuff', 'part'].includes(k)) p.deleteAttribute(k); return p; }));
  const parts = name === 'parcel' ? paper() : WHEELS[name] ? rolled(name) : [new THREE.Matrix4()];
  const uniforms = { hold: { value: new THREE.Matrix4() }, parts: { value: parts }, asDepth: { value: 0 }, now: { value: 0 }, lit: { value: 1 } };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: vertex.replace('PARTS', parts.length), fragmentShader: fragment, side: THREE.DoubleSide, transparent: name === 'glass' || name === 'tray', uniforms }));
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

// Things with wheels: how far back each axle is, and the size of its wheels
const WHEELS = { bike: [[0.5, 0.29], [-1.2, 0.215]], wheelchair: [[-0.14, 0.3], [-0.5, 0.09]] };
const rolled = (name, metres = 0) => [new THREE.Matrix4(), ...WHEELS[name].map(([y, r]) => new THREE.Matrix4().makeTranslation(0, y, r).multiply(new THREE.Matrix4().makeRotationX(metres / r))),
  new THREE.Matrix4().makeTranslation(0, -0.38, 0.26).multiply(new THREE.Matrix4().makeRotationX(metres ? 1.25 : 0))]; // the bike's stand, folded up to go

// --- in the hand ---------------------------------------------------------------------------
// What each pose usually needs.
export const PROPS_FOR = {
  read: ['book'], eat: ['fork'], cook: ['spoon'], wash: ['plate'], water: ['can'], phone: ['phone'], call: ['phone'], violin: ['violin', 'bow'], ukulele: ['ukulele'],
  search: ['torch'], torch: ['torch'], carry: ['parcel'], write: ['pen'], wrap: ['parcel'], toast: ['glass'],
};
/* How a prop sits in a hand is told by one moment: if the fingers point `dir` and the palm faces `palm`,
   the prop stands at `turn` degrees (or with `aim: [its axis, where that points]`). From then on it is
   fixed to the hand. `grip` is the middle of the part that is held, `r` how thick it is there.
   Instead of a hand: bone, with a place in the rest pose; both, slung between two hands (with r, from the
   middle of what each is closed round; tip leans it away; wide is how far apart they should be); place, on the furniture in front or on the
   floor; or a function of time. */
const R = 'R', L = 'L';
// Where hands go on what stands on the floor, and how thick it is there
const BIKE = { L: [[0.26, -0.31, 1.018], 0.016], R: [[0.01, 0.17, 0.94], 0] }, CHAIR = { L: [[0.22, 0, 0.92], 0.016], R: [[-0.22, 0, 0.92], 0.016] };
// Put on the floor beside the chair as they sit down: options.seated goes from 0 to 1.
const down = (from, to) => (t, seed, o) => ({ place: from.map((v, i) => v + (to[i] - v) * ease(o.seated ?? 1)) });
const HOLDS = {
  book: { dial: { place: [-0.04, -0.3, 0.67] }, any: { hand: L, dir: [-0.42, -0.72, 0.42], palm: [-0.45, 0.3, 0.8], turn: [-38, 0, 0], at: [0.1, 0.025, -0.024] } },
  letter: { read: { hand: L, dir: [-0.42, -0.72, 0.42], palm: [-0.45, 0.3, 0.8], turn: [-42, 0, 0], at: [0.078, 0.05, -0.008] }, any: { wide: 0.16, hand: L, dir: [-0.35, -0.55, 0.75], palm: [-0.45, 0.75, 0.4], turn: [-58, 0, 0], at: [0.075, 0.06, -0.008] } },
  torch: { any: { hand: R, dir: [0.68, -0.55, 0.05], palm: [0, 0.2, -1], grip: [0, 0.01, 0], r: 0.016 }, search: { hand: R, dir: [0.6, -0.55, -0.35], palm: [-0.35, 0.45, -0.8], aim: [[0, -1, 0], [0.42, -0.35, -0.8]], grip: [0, 0.01, 0], r: 0.016 } },
  phone: { any: { hand: R, dir: [0.3, -0.55, 0.72], palm: [0.42, 0.75, 0.42], turn: [38, 0, 6], grip: [0.004, 0, -0.028], r: -0.004 }, call: { hand: R, dir: [0.12, 0.42, 0.9], palm: [0.96, -0.12, 0], turn: [-14, 0, -84], grip: [0, 0, 0.004], r: -0.002 } },
  handset: { any: { hand: R, dir: [0.12, 0.42, 0.9], palm: [0.96, -0.12, 0], turn: [-16, 0, -84], grip: [0, -0.02, -0.002], r: 0.006 } },
  candle: { any: { hand: R, dir: [0.75, -0.65, 0], palm: [0.55, 0.7, 0.1], grip: [0, 0, 0.066], r: 0.0095 } },
  mug: { any: { hand: R, dir: [0.75, -0.6, 0.05], palm: [0.6, 0.75, 0], turn: [0, 0, 42], grip: [0, 0, 0.044], r: 0.034 } },
  glass: { any: { hand: R, dir: [0.72, -0.62, 0.05], palm: [0.62, 0.72, 0], grip: [0, 0, 0.088], r: 0.008 } },
  can: { water: { hand: R, dir: [0.1, -0.8, -0.05], palm: [0.95, 0.15, 0.1], grip: [0, 0.116, 0.1], r: 0.0075 }, any: { hand: R, dir: [0.02, -0.1, -1], palm: [1, 0, 0], grip: [0, 0.03, 0.176], r: 0.0075 }, sit: down([-0.24, -0.05, 0.57], [-0.36, -0.2, 0]) },
  spoon: { violin: { hand: R, dir: [0.47, -0.78, -0.275], palm: [0.4, 0, -0.9], aim: [[0, 0, -1], [0.8, 0.56, 0.2]], grip: [0, 0, 0.1], r: 0.004 }, poise: { hand: R, dir: [0.22, -0.62, -0.75], palm: [0.85, 0.1, -0.3], aim: [[0, 0, -1], [0.3, -0.75, -0.6]], grip: [0, 0, 0.1], r: 0.004 }, supper: { hand: L, dir: [-0.5, -0.7, -0.3], palm: [-0.55, 0.1, -0.8], aim: [[0, 0, -1], [-0.72, -0.4, -0.5]], grip: [0, 0, 0.09], r: 0.004 }, eat: { hand: R, dir: [0.5, -0.7, -0.3], palm: [0.55, 0.1, -0.8], aim: [[0, 0, -1], [0.85, -0.35, 0.02]], grip: [0, 0, 0.05], r: 0.004 }, graze: { hand: R, dir: [0.6, -0.65, -0.3], palm: [0.5, 0.1, -0.8], aim: [[0, 0, -1], [0.8, -0.35, -0.25]], grip: [0, 0, 0.05], r: 0.004 }, any: { hand: R, dir: [0.45, -0.72, -0.4], palm: [0.72, 0.1, -0.6], aim: [[0, 0, -1], [0.42, -0.28, -0.86]], grip: [0, 0, 0.055], r: 0.004 } },
  fork: { any: { hand: R, dir: [0.5, -0.7, -0.3], palm: [0.55, 0.1, -0.8], aim: [[0, 0, -1], [0.72, -0.4, -0.5]], grip: [0, 0, 0.03], r: 0.002 } },
  pen: { any: { hand: R, dir: [0.62, -0.66, -0.38], palm: [0.72, 0.22, -0.62], aim: [[0, 0, -1], [0.15, -0.68, -0.72]], at: [ -0.024, 0.001, 0.009 ] } },
  plate: { eat: (t, seed, o) => ({ place: [-0.02, -0.42, (o.top ?? SURFACES.eat.top) + 0.004] }), any: { hand: L, dir: [-0.55, -0.8, -0.05], palm: [-0.55, 0.3, 0.6], aim: [[0, 0, 1], [-0.45, 0.35, 0.8]], at: [0.078, -0.01, 0.0] } },
  keys: { any: { hand: R, dir: [0.5, -0.8, -0.1], palm: [0.4, 0, -0.9], turn: [0, 0, 20], grip: [0, 0, 0.012], r: 0.002 } },
  suitcase: { any: { hand: R, dir: [0.02, -0.1, -1], palm: [1, 0, 0], grip: [0, 0, 0], r: 0.0085 }, sit: down([-0.23, -0.03, 0.75], [-0.4, -0.05, 0.374]) },
  case: { call: { place: [0.42, -0.05, 0.268] }, any: { hand: R, dir: [0.02, -0.1, -1], palm: [1, 0, 0], grip: [0, 0, 0.006], r: 0.0075 }, sit: down([-0.23, -0.03, 0.74], [-0.38, -0.05, 0.268]) },
  parcel: { phone: { place: [0.4, -0.05, 0.004 + BOX.z / 2] }, call: { place: [0.4, -0.05, 0.004 + BOX.z / 2] }, shown: { place: [0.4, -0.05, 0.004 + BOX.z / 2] },
    any: { wide: 0.33, both: [0, -0.01, 0.045] },
    wrap: (t, seed, o) => {
      const { paper: p, shift: [x, y, z] } = wrapping(t, seed);
      return { place: [BOX.at[0] + x, BOX.at[1] + y, (o.top ?? SURFACES.wrap.top) + BOX.z / 2 + 0.002 + z], turn: [0, 0, p.round], paper: p };
    },
  },
  violin: { rest: { hand: L, dir: [-0.5, -0.82, 0.15], palm: [-0.75, 0.45, 0.1], aim: [[0, 1, 0], [0.12, -0.15, 0.98]], grip: [0, 0.42, 0.012], r: 0.013 }, curtains: { hand: L, dir: [-0.5, -0.82, 0.15], palm: [-0.75, 0.45, 0.1], aim: [[0, 1, 0], [0.12, -0.15, 0.98]], grip: [0, 0.42, 0.012], r: 0.013 }, walk: { hand: L, dir: [-0.02, -0.1, -1], palm: [-1, 0, 0], aim: [[0, 1, 0], [0.05, -0.35, 0.93]], grip: [0, 0.46, 0.012], r: 0.013 }, lap: { hand: L, dir: [-0.35, -0.85, -0.25], palm: [-0.35, 0.25, -0.9], aim: [[0, 1, 0], [0.96, -0.12, 0.2]], grip: [0, 0.42, 0.012], r: 0.013 }, any: { bone: 'chest', at: VIOLIN.chin, along: VIOLIN.along, face: [-0.12, -0.05, 1] } },
  bow: { poise: { hand: R, dir: [0.22, -0.62, -0.75], palm: [0.85, 0.1, -0.3], aim: [[0, -1, 0], [0.3, -0.75, -0.6]], grip: [0, 0, 0.008], r: 0.006 }, rest: { hand: R, dir: [0.12, -0.5, -0.85], palm: [0.9, 0.05, -0.1], aim: [[0, -1, 0], [0.1, -0.7, -0.7]], grip: [0, 0, 0.008], r: 0.006 }, walk: { hand: R, dir: [0.02, -0.1, -1], palm: [1, 0, 0], aim: [[0, -1, 0], [0.05, -0.3, -0.95]], grip: [0, 0, 0.008], r: 0.006 }, lap: { hand: R, dir: [0.3, -0.88, -0.2], palm: [0.2, 0.1, -1], aim: [[0, -1, 0], [0.9, -0.42, 0.08]], grip: [0, 0, 0.008], r: 0.006 }, curtains: { hand: L, dir: [-0.5, -0.82, 0.15], palm: [-0.75, 0.45, 0.1], aim: [[0, 1, 0], [0.3, -0.2, 0.93]], grip: [0, -0.02, 0.008], r: 0.01 }, any: (t, seed) => { const u = V(...VIOLIN.along).normalize(), b = V(...VIOLIN.bowTo).normalize(); return { bone: 'chest', at: V(...VIOLIN.chin).addScaledVector(u, VIOLIN.string).add(V(0, 0, 0.055)).addScaledVector(b, 0.09 + 0.42 * bowing(t, seed).at).toArray(), along: b.toArray(), face: [-0.12, -0.05, 1] }; } },
  ukulele: { any: { bone: 'chest', at: UKULELE.at, along: UKULELE.along, face: UKULELE.face } },
  fishpan: { any: { wide: 0.5, both: [0, 0, -0.088], r: 0.006 } }, 'fishpan-open': { any: { wide: 0.5, both: [0, 0, -0.088], r: 0.006, tip: 48 } }, pot: { any: { wide: 0.356, both: [0, 0, -0.165], r: 0.006 } }, tray: { supper: { place: [0, -0.34, 0.63] }, any: { wide: 0.476, both: [0, 0, -0.045], r: 0.006 } }, bag: { any: { wide: 0.424, both: [0, 0, -0.23], r: 0.008 } },
  oventray: { any: { wide: 0.35, both: [0, 0, -0.002], r: 0.008, tip: 6 } }, foil: { any: { wide: 0.17, both: [0, 0, -0.004], r: 0.008 } }, board: { violin: { bone: 'chest', at: [0.166, -0.201, 1.424], along: VIOLIN.along, face: [-0.12, -0.05, 1] }, poise: { bone: 'chest', at: [0.166, -0.201, 1.424], along: VIOLIN.along, face: [-0.12, -0.05, 1] }, any: { wide: 0.33, both: [0, 0, 0.012], r: 0.008, tip: 28, turn: [0, 0, 90] } }, box: { any: { wide: 0.38, both: [0, 0, 0], r: 0, tip: 50 } }, laptop: { any: { wide: 0.26, both: [0, 0, 0], r: 0.008 } }, 'case-open': { any: { wide: 0.4, both: [0, -0.02, 0.008], r: 0.008, tip: 22 } },
  metronome: { any: { wide: 0.1, both: [0, 0, -0.075], r: 0 } }, sheets: { any: { wide: 0.18, both: [0, -0.05, 0], r: 0, tip: -56, turn: [0, 0, 180] } },
  pan: { any: { hand: R, dir: [0.42, -0.9, 0.05], palm: [0.1, 0.15, 0.98], turn: [9, 0, 58], grip: [0, 0.24, 0.094], r: 0.011 } },
  boat: { any: { hand: R, dir: [0.75, -0.6, 0.05], palm: [0.6, 0.75, 0], turn: [0, 0, -14], grip: [-0.128, 0, 0.055], r: 0.005 } },
  tangerine: { string: { hand: L, dir: [-0.62, -0.75, 0.15], palm: [-0.25, 0.3, 0.9], turn: [14, -12, 0], grip: [0, 0, 0], r: 0.028 }, any: { hand: R, dir: [0.62, -0.75, 0.15], palm: [0.25, 0.3, 0.9], turn: [14, 12, 0], grip: [0, 0, 0], r: 0.028 } },
  knife: { any: { hand: R, dir: [0.5, -0.8, -0.2], palm: [0.6, 0.25, -0.7], turn: [0, 12, 80], grip: [0, 0.06, 0], r: 0.011 } },
  shears: { any: { hand: R, dir: [0.5, -0.8, -0.2], palm: [0.6, 0.25, -0.7], turn: [0, 12, 80], grip: [0, 0.075, 0], r: 0.008 } },
  card: { call: { hand: L, dir: [-0.35, -0.55, 0.75], palm: [-0.45, 0.75, 0.4], turn: [58, 0, 0], grip: [0.056, -0.022, 0], r: 0 }, any: { hand: R, dir: [0.35, -0.55, 0.75], palm: [0.45, 0.75, 0.4], turn: [58, 0, 0], grip: [-0.056, -0.022, 0], r: 0 } },
  key: { any: { hand: R, dir: [0.5, -0.8, 0.05], palm: [0.4, 0, -0.9], turn: [0, 0, 24], grip: [0, 0, 0], r: 0.002 } },
  cable: { any: { hand: R, dir: [0.5, -0.8, 0.05], palm: [0.4, 0, -0.9], turn: [0, 0, 24], grip: [0, 0, 0], r: 0.013 } },
  cloth: { any: { hand: R, dir: [0.8, -0.58, 0], palm: [0.05, 0, -1], turn: [0, 0, -36], at: [0, 0, -0.06] } },
  bowl: { eat: (t, seed, o) => ({ place: [-0.02, -0.42, (o.top ?? SURFACES.eat.top) + 0.004] }), any: { hand: L, dir: [-0.6, -0.78, 0.05], palm: [-0.1, 0.05, 1], turn: [8, 0, 0], grip: [0, 0, 0.004], r: 0.004 } },
  broom: { thump: { both: [-0.36, 0, 0], r: 0.013, turn: [0, 90, 0] }, any: { both: [1.138, 0, 0], r: 0.013, turn: [0, -90, 0], stands: 0.012, top: 1.32 }, sit: { stands: 0.012, hand: R, dir: [0.2, -0.95, 0.1], palm: [0.95, 0.2, 0], grip: [0, 0, 0.84], r: 0.013 } },
  // Beside whoever wheels it, or parked by the chair they sit in
  bike: { any: { place: [-0.42, 0, 0], held: BIKE }, walk: (t, seed, o) => ({ place: [-0.42, 0, 0], held: BIKE, roll: o.gone ?? gaitOf(o).speed * t }), sit: down([-0.42, 0, 0], [-0.75, 0, 0]) },
  wheelchair: { any: { place: [0, -0.38, 0], held: CHAIR, near: 0.45 }, walk: (t, seed, o) => ({ place: [0, -0.38, 0], held: CHAIR, near: 0.45, roll: o.gone ?? gaitOf(o).speed * t }), sit: down([0, -0.38, 0], [-0.78, 0.1, 0]) },
};

// People are of every width and height, and poses are made for one: move a hand by this much, and its arm with it.
function shift(person, n, by) {
  const { info, uniforms } = person, all = uniforms.bones.value, find = (b) => info.bones.findIndex((x) => x.name === `${b}.${n}`), [a, f, h] = ['arm', 'fore', 'hand'].map(find), M = () => new THREE.Matrix4();
  const [S, E, W] = [a, f, h].map((i) => V(...info.bones[i].head).applyMatrix4(all[i])), up = E.distanceTo(S), low = W.distanceTo(E), way = W.clone().add(by).sub(S), d = Math.min(way.length(), (up + low) * 0.998);
  way.normalize(); const out = E.clone().sub(S); out.addScaledVector(way, -out.dot(way)).normalize(); const c = Math.max(-1, Math.min(1, (up * up + d * d - low * low) / (2 * up * d)));
  const elbow = S.clone().addScaledVector(way, up * c).addScaledVector(out, up * Math.sqrt(1 - c * c)), wrist = S.clone().addScaledVector(way, d);
  const swing = (i, from, to, was, now) => all[i].premultiply(M().makeTranslation(-from.x, -from.y, -from.z)).premultiply(M().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(was.normalize(), now.normalize()))).premultiply(M().makeTranslation(to.x, to.y, to.z));
  swing(a, S, S, E.clone().sub(S), elbow.clone().sub(S)); swing(f, E, elbow, W.clone().sub(E), wrist.clone().sub(elbow));
  const move = wrist.sub(W); info.bones.forEach((b, i) => { if (/^(hand|thumb|index|middle|ring|little)2?\./.test(b.name) && b.name.endsWith(n)) all[i].premultiply(M().makeTranslation(move.x, move.y, move.z)); });
}
// As far as `most` metres, and no further: past that, the hand is busy with something else.
const nudge = (person, n, by, most) => { const l = by.length(), k = 1 - ease((l - most) / (most * 0.5)); if (l > 1e-4 && k > 0) shift(person, n, by.multiplyScalar(k)); };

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
  // The middle of what a closed hand holds, r thick
  const middle = (n, r) => (r == null ? palmOf(n) : HAND[n].palm.clone().multiplyScalar(r + 0.012).addScaledVector(HAND[n].dir, 0.018).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(bone(`hand.${n}`))).add(palmOf(n)));
  if (h.wide) { // both hands the right way apart, or the free one where the other has hold
    const x = middle('L', h.r).sub(middle('R', h.r)), more = x.clone().multiplyScalar(h.wide / x.length() - 1);
    if (h.hand) nudge(person, h.hand === L ? R : L, more.multiplyScalar(h.hand === L ? -1 : 1), 0.12); else { nudge(person, L, more.clone().multiplyScalar(0.5), 0.12); nudge(person, R, more.multiplyScalar(-0.5), 0.12); }
  }
  const at = V(), q = new THREE.Quaternion();
  if (h.hand) {
    const now = new THREE.Quaternion().setFromRotationMatrix(bone(`hand.${h.hand}`)).multiply(axes(HAND[h.hand].dir, HAND[h.hand].palm)), dir = V(...h.dir).normalize(), palm = V(...h.palm).addScaledVector(dir, -dir.dot(V(...h.palm))).normalize();
    const stood = h.aim ? new THREE.Quaternion().setFromUnitVectors(V(...h.aim[0]), V(...h.aim[1]).normalize()) : quat(h.turn);
    q.copy(now).multiply(axes(dir, palm).invert()).multiply(stood);
    // From the skin of the palm to the middle of what it holds
    const inside = h.at ? V(...h.at) : V(...h.grip).sub(palm.multiplyScalar(h.r + 0.012).addScaledVector(dir, 0.018).applyQuaternion(stood.invert()));
    at.copy(palmOf(h.hand)).sub(inside.applyQuaternion(q));
  } else if (h.both) {
    const l = middle('L', h.r), r = middle('R', h.r), x = l.clone().sub(r).normalize(), y = V().crossVectors(V(0, 0, 1), x).normalize();
    q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, V().crossVectors(x, y))); if (h.tip) q.multiply(quat([h.tip, 0, 0]));
    at.copy(l).add(r).multiplyScalar(0.5).add(V(...h.both).applyQuaternion(q)); if (h.turn) q.multiply(quat(h.turn));
  } else if (h.bone) { const m = bone(h.bone); at.set(...h.at).applyMatrix4(m); q.setFromRotationMatrix(m).multiply(axes(V(...h.along), V(...h.face))); } else { at.set(...h.place); q.copy(quat(h.turn)); }
  if (h.stands != null) {
    const along = V(0, 0, 1).applyQuaternion(q); at.addScaledVector(along, (h.stands - at.z) / along.z); // it slides through the hands to the floor
    const over = h.both ? middle(R, h.r).sub(at).dot(along) - h.top : 0; if (over > 0) { nudge(person, R, along.clone().multiplyScalar(-over), 0.45); nudge(person, L, along.clone().multiplyScalar(-over * 0.15), 0.45); } // tall people take it lower down
  }
  if (h.near) at.y += h.near * Math.max(0, person.info.height - 1.72); // and stand closer behind it
  if (h.held) for (const [n, [spot, r]] of Object.entries(h.held)) nudge(person, n, V(...spot).applyQuaternion(q).add(at).sub(middle(n, r)), 0.34);
  if (mesh.name === 'parcel') u.parts.value = paper(h.paper); else if (WHEELS[mesh.name]) u.parts.value = rolled(mesh.name, h.roll);
  u.hold.value.compose(at, q, one).premultiply(place);
  return mesh;
}

// Everything a person has in their hands at once. Give it what the pose was given: { seed, carry, instrument, ... },
// props: a list of names, where it is not the usual one, and colors, such as { case: '#6b1522' }. Props are made when first needed.
export function handProps(person, pose, t, options = {}) {
  const mine = person.props ??= new Map(), free = pose === 'stand' || pose === 'walk' || pose === 'sit';
  const names = options.props ?? (free ? (HOLDS[options.carry] ? [options.carry] : []) : options.instrument === 'ukulele' ? ['ukulele'] : PROPS_FOR[pose] ?? []);
  for (const m of mine.values()) m.visible = false;
  for (const n of names) {
    const color = options.colors?.[n], old = mine.get(n);
    if (old && old.userData.color !== color) { old.removeFromParent(); old.geometry.dispose(); old.material.dispose(); mine.delete(n); }
    if (!mine.has(n)) { const made = makeProp(n, ...(color ? [color] : [])); made.userData.color = color; mine.set(n, made); }
    holdProp(mine.get(n), person, n === 'letter' ? 'any' : pose === 'play' && n === 'ukulele' ? 'ukulele' : pose, t, options.seed ?? 0, options);
  }
  return names;
}

// People are exported with one bone in each hand and each foot. This adds fingers, thumbs
// and toes, so hands can close round things and feet can roll over their toes.
// Call it once, on what loadPerson returns, before the person is first drawn.
const soft = (v) => { v = Math.min(1, Math.max(0, v)); return v * v * (3 - 2 * v); };
// Where the middle of each finger lies across the hand, NEAR the web and FAR on towards the tips: cut through the
// hand at both places and there are four islands. cells: its triangles, each corner as [how far along, how far across].
const NEAR = 0.7, FAR = 0.78, mix = (a, b, k) => a + (b - a) * k;
function fingers(cells) {
  const [near, far] = [NEAR, FAR].map((k) => {
    const cuts = cells.map((c) => c.flatMap(([a, w], i) => { const [b, x] = c[(i + 1) % 3]; return a < k !== b < k ? [mix(w, x, (k - a) / (b - a))] : []; })).filter((c) => c.length).map((c) => [Math.min(...c), Math.max(...c)]).sort((a, b) => a[0] - b[0]), found = [];
    for (const [from, to] of cuts) { const last = found.at(-1); if (last && from < last[1] + 2e-4) last[1] = Math.max(last[1], to); else found.push([from, to]); }
    if (found.length >= 4) return found.sort((a, b) => b[1] - b[0] - a[1] + a[0]).slice(0, 4).map(([a, b]) => (a + b) / 2).sort((a, b) => a - b);
    const from = found[0]?.[0] ?? -0.04, to = found.at(-1)?.[1] ?? 0.06; return [1, 3, 5, 7].map((i) => mix(from, to, i / 8)); // fingers held together
  });
  return near.map((w, i) => [w, far[i]]);
}
export function giveJoints(person) {
  const share = [], { info, uniforms, mesh } = person, { bones } = info, g = mesh.geometry, p = g.attributes.position, bi = g.attributes.bi, bw = g.attributes.bw, corner = g.index ? (i) => g.index.getX(i) : (i) => i, count = g.index?.count ?? p.count;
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
    const across = (x, y, z) => (x - hx) * wide.x + (y - hy) * wide.y + (z - hz) * wide.z, cells = [], isHand = (i) => { let w = 0; for (let k = 0; k < 4; k++) if (bi.getComponent(i, k) === hand) w += bw.getComponent(i, k); return w > 0.5; };
    for (let t = 0; t < count; t += 3) { const c = [corner(t), corner(t + 1), corner(t + 2)]; if (c.every(isHand)) cells.push(c.map((i) => { const v = [p.getX(i), p.getY(i), p.getZ(i)]; return [along(...v) / long, across(...v)]; })); }
    const lines = fingers(cells);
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
