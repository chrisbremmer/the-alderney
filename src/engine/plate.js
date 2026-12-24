// A room rendered offline, one image per lamp, rebuilt here as a relief so it
// has real depth. Light adds up, so any mix of lamps is still exact.
import { STAIR_W, columnX } from './layout.js';
import * as THREE from 'three';

// Up close a room is a relief, pushed out by its depth. From elsewhere, relief tears where
// near meets far, so those pictures are thrown onto plain surfaces instead: a room onto its
// walls, the street onto the facade and ground (layer 0) and onto the skyline (layer 1).
const SHAPES = {
  relief: 'z = at(uv);',
  box: `vec3 o = roomCam[3].xyz, r = mat3(roomCam) * d; vec3 a = (vec3(-2.6, -9., 0.) - o) / r, b = (vec3(2.6, 4.4, 2.9) - o) / r, f = max(a, b); z = min(f.x, min(f.y, f.z));`,
  street: `vec3 o = roomCam[3].xyz, r = mat3(roomCam) * d; float wall = (-.5 - o.y) / r.y, ground = r.z < 0. ? -o.z / r.z : 1e4; z = layer > .5 ? (50. - o.y) / r.y : min(wall, ground);`,
};
const vertex = (shape) => /* glsl */ `
uniform sampler2D depthMap; uniform vec2 range, focal, texel; uniform mat4 roomCam; uniform float layer; varying vec2 u; varying vec3 vW; float z;
float at(vec2 p) { vec2 d = texture2D(depthMap, p).rg * 255.; return range.x + (d.r * 256. + d.g) / 65535. * (range.y - range.x); }
void main() {
  u = uv; vec3 d = vec3((uv - .5) * 2. / focal, -1.); ${SHAPES[shape]}
  vec3 p = d * z;
  vec4 w = roomCam * vec4(p, 1.); vW = w.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * w;
}`;
const CAPS = 12;
export const DYN = 4;
// People block each lamp's light with soft capsule shadows, and darken what they touch.
const fragment = (n, lamps, street) => /* glsl */ `
varying vec2 u; varying vec3 vW; uniform sampler2D ${Array.from({ length: n }, (_, i) => `l${i}`).join(', ')}, depthMap; uniform vec3 gain[${n}];
uniform vec2 range, focal; uniform float layer; uniform mat4 roomCam, viewProj, modelM; uniform sampler2D albedo; uniform vec3 dynAt[${DYN}], dynColor[${DYN}], dynDir[${DYN}]; uniform float dynCone[${DYN}]; uniform int dyn; uniform vec3 low, high, gapLow, gapHigh; uniform float gap; uniform vec4 capA[${CAPS}], capB[${CAPS}]; uniform int caps;
float shade(vec3 p, vec3 l) {
  vec3 d = l - p; float len = length(d), lit = 1.; d /= len;
  for (int i = 0; i < ${CAPS}; i++) { if (i >= caps) break;
    vec3 a = capA[i].xyz, ab = capB[i].xyz - a, ao = p - a; float r = capA[i].w;
    // Closest approach between the ray to the lamp and the capsule's spine
    float bb = dot(ab, ab), bd = dot(ab, d), t1 = dot(ab, ao), t0 = dot(d, ao), den = max(bb - bd * bd, 1e-4);
    float k = clamp((t1 - bd * t0) / den, 0., 1.), s = clamp(dot(a + ab * k - p, d), 0., len);
    k = clamp(dot(p + d * s - a, ab) / max(bb, 1e-4), 0., 1.);
    float gap = length(p + d * s - a - ab * k) - r, soft = .03 + .11 * s;
    lit *= mix(1., smoothstep(-soft * .7, soft, gap), smoothstep(.0, .12, s));
  }
  return lit;
}
float touch(vec3 p) { float o = 1.;
  for (int i = 0; i < ${CAPS}; i++) { if (i >= caps) break; vec3 a = capA[i].xyz, ab = capB[i].xyz - a;
    float k = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-4), 0., 1.), g = max(length(p - a - ab * k) - capA[i].w, 0.); o *= 1. - .5 * exp(-g * 11.); }
  return o; }
vec3 put(vec2 p) { vec2 d = texture2D(depthMap, p).rg * 255.; float z = range.x + (d.r * 256. + d.g) / 65535. * (range.y - range.x); return (roomCam * vec4((p - .5) * 2. / focal * z, -z, 1.)).xyz; }
// Which way a surface faces, from its neighbours a few pixels off, on whichever side carries on the same surface
vec3 facing(vec3 w) {
  vec2 e = 2.5 / vec2(textureSize(depthMap, 0)); vec3 a = put(u + vec2(e.x, 0.)) - w, b = w - put(u - vec2(e.x, 0.)), c = put(u + vec2(0., e.y)) - w, d = w - put(u - vec2(0., e.y));
  float ab = dot(b, b) / (dot(a, a) + dot(b, b) + 1e-9), cd = dot(d, d) / (dot(c, c) + dot(d, d) + 1e-9);
  return normalize(cross(mix(b, a, smoothstep(.2, .8, ab)), mix(d, c, smoothstep(.2, .8, cd))) + 1e-9);
}
void main() {
  vec2 dd = texture2D(depthMap, u).rg * 255.; float z = range.x + (dd.r * 256. + dd.g) / 65535. * (range.y - range.x);
  bool none = z > range.y * .9995; vec3 w = (roomCam * vec4((u - .5) * 2. / focal * z, -z, 1.)).xyz;
  ${street ? `// Nothing behind the building's face is an open window; nothing beyond it is sky
  vec3 o = roomCam[3].xyz, f = o + (w - o) * ((-.5 - o.y) / (w.y - o.y));
  if (none && abs(f.x) < 15.75 && f.z > 0. && f.z < 30.6) discard;
  if ((w.y > 14.) != (layer > .5)) discard;` : 'if (none) discard;'} vec4 clip = viewProj * vec4(w, 1.);
  if (any(lessThan(w, low)) || any(greaterThan(w, high))) discard;
  // The window being looked through melts away, along a straight line on the face of the building
  if (gap > 0. && all(greaterThan(vW, gapLow)) && all(lessThan(vW, gapHigh)) && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) < gap) discard;
  gl_FragDepth = clamp(clip.z / clip.w * .5 + .5, 0., 1.);
  vec3 c = vec3(0.), s; float ao = caps > 0 ? touch(w) : 1.;
  ${Array.from({ length: n }, (_, i) => `s = texture2D(l${i}, u).rgb; c += s * s * gain[${i}]${lamps[i].length ? ` * (caps > 0 ? mix(.3, 1., (${lamps[i].map((l) => `shade(w, vec3(${l.at.map((v) => v.toFixed(3)).join(', ')})) * ${l.share.toFixed(3)}`).join(' + ')})) : 1.)` : ''};`).join('\n  ')}
  if (dyn > 0) { // torches, phones and candles light the real surface colours
    vec3 al = texture2D(albedo, u).rgb, nrm = facing(w); al *= al; if (dot(nrm, cameraPosition - (modelM * vec4(w, 1.)).xyz) < 0.) nrm = -nrm;
    for (int i = 0; i < ${DYN}; i++) { if (i >= dyn) break;
      ${street ? `// Light indoors stays indoors, and the same outside\n      bool inside = dynAt[i].y > -.35; if (inside != (w.y > -.35) || (inside && (abs(w.x - ${columnX('stairs').toFixed(3)}) > ${(STAIR_W / 2 + 0.05).toFixed(3)} || (w.z > 4.) != (dynAt[i].z > 4.)))) continue;` : ''} vec3 l = dynAt[i] - w; float q = dot(l, l); l /= sqrt(q);
      float cone = dynCone[i] > 0. ? smoothstep(dynCone[i], mix(dynCone[i], 1., .45), dot(-l, dynDir[i])) : 1.;
      c += al * dynColor[i] * (.12 + .88 * max(dot(nrm, l), 0.)) * cone / max(q, .02) / 3.14159${street ? ' * (inside ? exp(-l.z * l.z * q / 7.) : 1.)' : ''}; }
  }
  gl_FragColor = vec4(c * ao, 1.);
}`;

const load = (url) => new Promise((ok, no) => new THREE.TextureLoader().load(url, (t) => {
  t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; ok(t);
}, undefined, () => no(new Error(`Could not load ${url}`))));

export async function loadPlate(base, { box = [[-999, -999, -999], [999, 999, 999]], grid = [480, 300], reachable = true, shape = 'relief' } = {}) {
  const r = await fetch(`${base}/room.json`);
  if (!r.ok) throw new Error(`Could not load ${base}/room.json`);
  const info = await r.json(), names = Object.keys(info.layers), [w, h] = info.size;
  const lamps = await (reachable ? fetch(`${base}/lamps.json`).then((q) => (q.ok ? q.json() : [])) : []);
  // How much of each lamp reaches each part of the room: four lamps to a texture.
  const raw = new Uint8Array(!reachable ? [] : await fetch(`${base}/reach.bin`).then((q) => { if (!q.ok) throw new Error(`Could not load ${base}/reach.bin`); return q.arrayBuffer(); })), cells = 20 * 16 * 10;
  const reach = [0, 1].map((k) => {
    const d = new Uint8Array(cells * 4);
    for (let i = 0; i < cells; i++) for (let j = 0; j < 4; j++) d[i * 4 + j] = raw[(k * 4 + j) * cells + i] ?? 255;
    const t = new THREE.Data3DTexture(d, 20, 16, 10); t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
  });
  const byLayer = names.map((n) => { const l = lamps.filter((x) => x.group === n && x.group !== 'night'), sum = l.reduce((a, x) => a + x.watts, 0); return l.map((x) => ({ ...x, share: x.watts / sum })); });
  const albedo = info.albedo ? await load(`${base}/albedo.webp`) : null;
  const [depth, ...maps] = await Promise.all([load(`${base}/depth.png`), ...names.map((n) => load(`${base}/${n}.webp`))]);
  depth.minFilter = depth.magFilter = THREE.NearestFilter;
  const cam = new THREE.Matrix4().set(...info.camera.matrix.flat());
  const uniforms = {
    depthMap: { value: depth }, range: { value: new THREE.Vector2(...info.depth) }, texel: { value: new THREE.Vector2(1 / w, 1 / h) },
    focal: { value: new THREE.Vector2(info.camera.fx, info.camera.fy) }, roomCam: { value: cam },
    layer: { value: 0 }, low: { value: new THREE.Vector3(...box[0]) }, high: { value: new THREE.Vector3(...box[1]) }, gap: { value: 0 }, gapLow: { value: new THREE.Vector3() }, gapHigh: { value: new THREE.Vector3() },
    dyn: { value: 0 }, dynAt: { value: Array.from({ length: DYN }, () => new THREE.Vector3()) }, dynColor: { value: Array.from({ length: DYN }, () => new THREE.Vector3()) }, dynDir: { value: Array.from({ length: DYN }, () => new THREE.Vector3(0, 0, -1)) }, dynCone: { value: new Array(DYN).fill(0) }, albedo: { value: albedo }, modelM: { value: new THREE.Matrix4() },
    viewProj: { value: new THREE.Matrix4() }, caps: { value: 0 }, capA: { value: Array.from({ length: CAPS }, () => new THREE.Vector4()) }, capB: { value: Array.from({ length: CAPS }, () => new THREE.Vector4()) },
    gain: { value: names.map(() => new THREE.Vector3(1, 1, 1)) },
  };
  maps.forEach((t, i) => { uniforms[`l${i}`] = { value: t }; });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, ...grid), new THREE.ShaderMaterial({ vertexShader: vertex(shape), fragmentShader: fragment(names.length, byLayer, shape === 'street'), uniforms }));
  mesh.frustumCulled = false;
  if (shape === 'street') {
    const sky = new THREE.Mesh(mesh.geometry, new THREE.ShaderMaterial({ vertexShader: mesh.material.vertexShader, fragmentShader: mesh.material.fragmentShader, uniforms: { ...uniforms, layer: { value: 1 } } }));
    sky.frustumCulled = false; mesh.add(sky);
  }
  const camera = new THREE.PerspectiveCamera((2 * Math.atan(1 / info.camera.fy) * 180) / Math.PI, w / h, 0.05, 40);
  const sync = (cam2 = camera) => { cam2.updateMatrixWorld(); mesh.updateWorldMatrix(true, false); uniforms.modelM.value.copy(mesh.matrixWorld); uniforms.viewProj.value.multiplyMatrices(cam2.projectionMatrix, cam2.matrixWorldInverse).multiply(mesh.matrixWorld); };
  const aim = (sx = 0, sy = 0) => {
    camera.matrixAutoUpdate = true;
    cam.decompose(camera.position, camera.quaternion, new THREE.Vector3());
    // Sway around a point in the middle of the room, as a head does at a window.
    const pivot = new THREE.Vector3(0, 0, -6.6).applyMatrix4(cam);
    camera.position.add(new THREE.Vector3(sx, sy, 0).applyQuaternion(camera.quaternion));
    camera.up.set(0, 0, 1); camera.lookAt(pivot); camera.updateMatrixWorld();
    sync();
  };
  aim();
  // The average colour each lamp gives the room, for light that has bounced.
  const glow = {}, cv = new OffscreenCanvas(16, 10), g2 = cv.getContext('2d', { willReadFrequently: true });
  names.forEach((n, i) => {
    g2.drawImage(maps[i].image, 0, 0, 16, 10); const d = g2.getImageData(0, 0, 16, 10).data, c = [0, 0, 0];
    for (let k = 0; k < d.length; k += 4) for (let j = 0; j < 3; j++) c[j] += (d[k + j] / 255) ** 2;
    glow[n] = new THREE.Vector3(...c).multiplyScalar(info.layers[n] / 160);
  });
  return { mesh, info, uniforms, camera, names, aim, sync, lamps, glow, reach,
    light: (levels) => names.forEach((n, i) => uniforms.gain.value[i].setScalar(info.layers[n] * (levels[n] ?? 1))),
    // list: [{ at, color, dir, cone }] in the room's own coordinates; cone is the cosine of a torch's edge
    torches: (list) => { uniforms.dyn.value = albedo ? Math.min(DYN, list.length) : 0; list.slice(0, DYN).forEach((d, i) => { uniforms.dynAt.value[i].set(...d.at); uniforms.dynColor.value[i].set(...d.color); uniforms.dynDir.value[i].set(...(d.dir ?? [0, 0, -1])); uniforms.dynCone.value[i] = d.cone ?? 0; }); },
    dispose: () => { [depth, albedo, ...maps, ...reach].forEach((x) => x?.dispose()); mesh.geometry.dispose(); mesh.material.dispose(); },
    shadows: (list) => { uniforms.caps.value = Math.min(CAPS, list.length); list.slice(0, CAPS).forEach(([a, b, r], i) => { uniforms.capA.value[i].set(a.x, a.y, a.z, r); uniforms.capB.value[i].set(b.x, b.y, b.z, r); }); } };
}
