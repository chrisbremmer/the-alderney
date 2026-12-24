// Real-time people, lit by the same lamps as the pre-rendered room they stand in.
import * as THREE from 'three';

export const LAMPS = 8;
const BONES = 22;

const vertex = /* glsl */ `
attribute float part, open; attribute vec3 tone; attribute vec4 bi, bw; uniform mat4 bones[${BONES}]; uniform mat4 place;
varying vec3 vN, vW, vR, vRN, vC; varying float vPart, vOpen;
void main() {
  mat4 m = place * (bones[int(bi.x)] * bw.x + bones[int(bi.y)] * bw.y + bones[int(bi.z)] * bw.z + bones[int(bi.w)] * bw.w);
  vec4 w = m * vec4(position, 1.); vW = w.xyz; vN = mat3(m) * normal; vR = position; vRN = normal; vC = tone * tone; vPart = part; vOpen = open;
  gl_Position = projectionMatrix * modelViewMatrix * w;
}`;
const fragment = /* glsl */ `
precision highp sampler3D;
varying vec3 vN, vW, vR, vRN, vC; varying float vPart, vOpen;
uniform sampler3D reachA, reachB; uniform sampler2D sh0, sh1; uniform mat4 shM[2]; uniform int shL[2]; uniform vec3 shP[2];
uniform vec3 lampAt[${LAMPS}], lampColor[${LAMPS}], ambient, viewer; uniform int test;
float h(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h(i), h(i + vec3(1, 0, 0)), f.x), mix(h(i + vec3(0, 1, 0)), h(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h(i + vec3(0, 0, 1)), h(i + vec3(1, 0, 1)), f.x), mix(h(i + vec3(0, 1, 1)), h(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float knit(float col, float row) { // columns of little Vs
  float c = fract(col) - .5, v = fract(row + abs(c) * 1.1) - .5;
  return (1. - 4. * c * c) * (.62 + .38 * cos(v * 6.283));
}
float height(int k) { // small-scale relief of each cloth, in rest space so it moves with the body
  if (k == 3 || k == 5) {
    vec3 m = vec3(abs(vR.x), vR.yz), q = m - vec3(.155, .005, 1.315), ax = vec3(.37, -.08, -.925); float al = dot(q, ax); vec3 pe = q - ax * al;
    float body = knit(atan(vR.y - .01, vR.x) * 27., vR.z * 230.), arm = knit(atan(pe.y, pe.x) * 10., al * 230.);
    return k == 5 ? knit(atan(vR.y, m.x - .118) * 9., vR.z * 260.) : mix(body, arm, smoothstep(.185, .2, m.x)) + .2 * noise(vR * 300.);
  }
  if (k == 4) return .35 * sin((vR.z + vR.x * .6) * 1900.) + .5 * noise(vR * 260.);
  return .5 * noise(vR * 520.);
}
float held(sampler2D m, mat4 M, vec3 from, vec3 n) { // is another part of her in the way of this lamp?
  vec3 w = vW + n * .012; vec4 c = M * vec4(w, 1.); vec2 q = c.xy / c.w * .5 + .5; float d = length(w - from) - .012, s = 0.;
  float a = h(vec3(gl_FragCoord.xy, 1.)) * 6.283; vec2 r = vec2(cos(a), sin(a));
  for (int i = 0; i < 8; i++) { float f = sqrt((float(i) + .5) / 8.) * .016; vec2 o = vec2(cos(float(i) * 2.4), sin(float(i) * 2.4)) * f; o = vec2(o.x * r.x - o.y * r.y, o.x * r.y + o.y * r.x);
    s += step(d, texture2D(m, q + o).r); }
  return s / 8.;
}
void main() {
  int k = int(vPart + .5); vec3 rp = (vW - vec3(-2.6, 0., 0.)) / vec3(5.2, 4.4, 2.9); vec4 ra = texture(reachA, rp), rb = texture(reachB, rp);
  vec3 gn = normalize(vN); vec3 v = normalize(viewer - vW), n = normalize(vN);
  if (dot(n, v) < 0. && k == 2) n = -n;
  float d = height(k), fade = clamp(1.4 - length(fwidth(vR)) * 420., 0., 1.);
  vec3 dx = dFdx(vW), dy = dFdy(vW), r1 = cross(dy, n), r2 = cross(n, dx); float det = dot(dx, r1), amt = (k == 3 || k == 5 ? .0009 : k == 4 ? .0003 : .00012) * fade; if (test == 1) amt = 0.;
  vec3 slope = amt * sign(det) * (dFdx(d) * r1 + dFdy(d) * r2) / max(abs(det), 1e-12); slope *= min(1., .55 / max(length(slope), 1e-5));
  n = normalize(n - slope);
  vec3 worn = k == 4 ? mix(vec3(.62), vec3(1.55, 1.5, 1.4), smoothstep(.02, -.09, vR.y) * smoothstep(.2, .45, vR.z) * smoothstep(.95, .7, vR.z) * (.55 + .6 * noise(vR * 16.))) : vec3(1.);
  vec3 base = vC * worn * (k >= 3 ? .82 + .3 * mix(.6, d, fade) : 1.), sum = vec3(0.), spec = vec3(0.);
  float rough = k == 0 ? .5 : k == 1 ? .1 : k == 2 ? .42 : .9, a2 = pow(rough, 4.);
  for (int i = 0; i < ${LAMPS}; i++) {
    vec3 l = lampAt[i] - vW; float q = dot(l, l); l /= sqrt(q); vec3 e = lampColor[i] / max(q, .05) * (i < 4 ? ra[i] : rb[i - 4]);
    if (i == shL[0]) e *= held(sh0, shM[0], shP[0], gn); else if (i == shL[1]) e *= held(sh1, shM[1], shP[1], gn); else e *= .4 + .6 * vOpen;
    float nl = dot(n, l);
    // Skin lets red light bleed round the edge of a shadow; cloth has a soft, fuzzy edge.
    vec3 wrap = k == 0 ? vec3(.34, .13, .08) : k == 2 ? vec3(.5) : vec3(.1);
    sum += e * max((vec3(nl) + wrap) / (1. + wrap), 0.) / (1. + wrap);
    vec3 hv = normalize(l + v); float nh = max(dot(n, hv), 0.), den = nh * nh * (a2 - 1.) + 1.;
    float fr = .04 + .96 * pow(1. - max(dot(hv, v), 0.), 5.);
    spec += e * max(nl, 0.) * a2 / (3.14159 * den * den) * fr * (k == 2 ? .35 : k >= 3 ? .25 : .8);
  }
  float up = .72 + .28 * n.z, nv = max(dot(n, v), 0.), fuzz = k >= 3 ? pow(1. - nv, 3.) * .35 : 0.;
  float tuck = vOpen * vOpen;
  vec3 c = base * (sum / 3.14159 + ambient * up * tuck) * (.55 + .45 * vOpen) + (base * .6 + .05) * fuzz * (ambient + sum * .12) + spec / 3.14159;
  if (test == 2) c = vec3(vOpen); if (test == 3) c = normalize(vN) * .5 + .5; if (test == 4) c = vC;
  gl_FragColor = vec4(c, 1.);
}`;
const depthFragment = 'varying vec3 vW; uniform vec3 eye; void main() { gl_FragColor = vec4(length(vW - eye), 0., 0., 1.); }';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), RAD = Math.PI / 180;

// The published figures are gzipped, which makes them less than half the size
const unpacked = (raw) => { const [a, b] = new Uint8Array(raw, 0, 2); return a === 0x1f && b === 0x8b ? new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : raw; };

export async function loadPerson(base, name, kind = '') {
  name += kind;
  const [info, bin] = await Promise.all([fetch(`${base}/${name}.json`).then((r) => r.json()), fetch(`${base}/${name}.bin`).then((r) => r.arrayBuffer()).then(unpacked)]);
  const n = info.vertices, g = new THREE.BufferGeometry();
  const i16 = new THREE.InterleavedBuffer(new Int16Array(bin, 0, n * 12), 12), i8 = new THREE.InterleavedBuffer(new Int8Array(bin, 0, n * 24), 24), u8 = new THREE.InterleavedBuffer(new Uint8Array(bin, 0, n * 24), 24);
  const attr = (b, size, at, norm = false) => new THREE.InterleavedBufferAttribute(b, size, at, norm);
  // Positions are stored over two metres; the shader needs metres, so unpack them once.
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) p[i * 3 + k] = (i16.array[i * 12 + k] / 32767) * 2;
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('part', attr(u8, 1, 6)); g.setAttribute('open', attr(u8, 1, 7, true)); g.setAttribute('normal', attr(i8, 3, 8, true)); g.setAttribute('tone', attr(u8, 3, 12, true));
  g.setAttribute('bi', attr(u8, 4, 16)); g.setAttribute('bw', attr(u8, 4, 20, true));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, n * 24, info.indices), 1));
  const uniforms = {
    bones: { value: Array.from({ length: BONES }, () => new THREE.Matrix4()) }, place: { value: new THREE.Matrix4() },
    lampAt: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3(0, 0, -99)) }, lampColor: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) }, ambient: { value: new THREE.Vector3() }, eye: { value: new THREE.Vector3() }, test: { value: 0 }, viewer: { value: new THREE.Vector3() },
    reachA: { value: null }, reachB: { value: null }, sh0: { value: null }, sh1: { value: null }, shM: { value: [new THREE.Matrix4(), new THREE.Matrix4()] }, shL: { value: [-1, -1] }, shP: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  };
  const main = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, main);
  mesh.frustumCulled = false;
  const shadow = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: depthFragment, uniforms, side: THREE.DoubleSide });
  const maps = [0, 1].map(() => new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
  const shCam = new THREE.PerspectiveCamera(50, 1, 0.05, 12), shScene = new THREE.Scene(), far = new THREE.Color(99, 99, 99);
  const q = new THREE.Quaternion(), r = new THREE.Quaternion(), T = new THREE.Matrix4(), R = new THREE.Matrix4();
  const world = uniforms.bones.value;
  return {
    mesh, shadow, uniforms, info,
    dispose: () => { g.dispose(); main.dispose(); shadow.dispose(); maps.forEach((m) => m.dispose()); },
    // Her own shadow from the two lamps that light her most.
    selfShadow(renderer, lamps, levels) {
      const u = uniforms, mid = this.bone('spine'), keep = mesh.parent, was = renderer.getClearColor(new THREE.Color()), wasA = renderer.getClearAlpha();
      const best = lamps.map((l, i) => [i, l.group === 'night' ? 0 : ((levels[l.group] ?? 1) * l.watts) / mid.distanceToSquared(new THREE.Vector3(...l.at))]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 2);
      u.shL.value = [best[0]?.[0] ?? -1, best[1]?.[0] ?? -1];
      if (!best.length) return;
      const at = mesh.position.clone(); mesh.position.set(0, 0, 0); shScene.add(mesh); mesh.material = shadow; renderer.setClearColor(far, 1);
      best.forEach(([i], k) => {
        shCam.position.set(...lamps[i].at); shCam.up.set(0.01, 0.02, 1); shCam.lookAt(mid);
        shCam.fov = Math.min(150, (2 * Math.atan(1.02 / Math.max(0.3, shCam.position.distanceTo(mid))) * 180) / Math.PI); shCam.updateProjectionMatrix(); shCam.updateMatrixWorld();
        u.eye.value.copy(shCam.position); u.shP.value[k].copy(shCam.position); u.shM.value[k].multiplyMatrices(shCam.projectionMatrix, shCam.matrixWorldInverse);
        u[`sh${k}`].value = null; renderer.setRenderTarget(maps[k]); renderer.clear(); renderer.render(shScene, shCam);
      });
      best.forEach((_, k) => { u[`sh${k}`].value = maps[k].texture; });
      mesh.material = main; renderer.setClearColor(was, wasA); renderer.setRenderTarget(null); mesh.position.copy(at); keep?.add(mesh);
    },
    // at: [x, y, z] of the floor point. facing: turn about z, 0 = towards the street.
    pose(angles, at, facing) {
      info.bones.forEach((b, i) => {
        const a = angles[b.name] ?? [], [hx, hy, hz] = b.head, move = i === 0 ? angles.root ?? [0, 0, 0] : [0, 0, 0];
        q.identity();
        for (const [axis, v] of [[X, a[0]], [Y, a[1]], [Z, a[2]]]) if (v) q.premultiply(r.setFromAxisAngle(axis, v * RAD));
        T.makeTranslation(hx + move[0], hy + move[1], hz + move[2]).multiply(R.makeRotationFromQuaternion(q)).multiply(R.makeTranslation(-hx, -hy, -hz));
        world[i].copy(b.parent < 0 ? T : R.multiplyMatrices(world[b.parent], T));
      });
      uniforms.place.value.makeRotationZ(facing).setPosition(...at);
    },
    // Three capsules stand in for the body when it blocks light: trunk, lap and shins.
    capsules() {
      const at = this.bone, mid = (n) => at(`${n}.L`).lerp(at(`${n}.R`), 0.5);
      const hips = at('pelvis'), knee = mid('shin'), foot = mid('foot');
      return [[at('head').add(new THREE.Vector3(0, 0, 0.1)), hips, 0.15], [hips, knee, 0.13], [knee, foot, 0.11]];
    },
    bone: (name) => { const i = info.bones.findIndex((b) => b.name === name); return new THREE.Vector3(...info.bones[i].head).applyMatrix4(world[i]).applyMatrix4(uniforms.place.value); },
  };
}

// lamps: rooms/<id>/lamps.json; levels: { lamp: 0..1 }; glow: average light in the room per lamp group.
export function lightPerson(person, lamps, levels, glow, reach) {
  [person.uniforms.reachA.value, person.uniforms.reachB.value] = reach;
  const { lampAt, lampColor, ambient } = person.uniforms;
  ambient.value.set(0, 0, 0);
  for (const [g, c] of Object.entries(glow)) ambient.value.addScaledVector(c, levels[g] ?? 1);
  for (let i = 0; i < LAMPS; i++) {
    const l = lamps[i];
    if (!l) { lampColor.value[i].set(0, 0, 0); continue; }
    lampAt.value[i].set(...l.at);
    lampColor.value[i].set(...l.color).multiplyScalar(((levels[l.group] ?? 1) * l.watts) / (4 * Math.PI) * (l.kind === 'AREA' ? 2 : 1));
  }
}
