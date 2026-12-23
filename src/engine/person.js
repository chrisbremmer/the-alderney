// Real-time people, lit by the same lamps as the pre-rendered room they stand in.
import * as THREE from 'three';

export const LAMPS = 8;
const BONES = 22;

const vertex = /* glsl */ `
attribute float part; attribute vec3 tone; attribute vec4 bi, bw; uniform mat4 bones[${BONES}]; uniform mat4 place;
varying vec3 vN, vW, vR, vRN, vC; varying float vPart;
void main() {
  mat4 m = place * (bones[int(bi.x)] * bw.x + bones[int(bi.y)] * bw.y + bones[int(bi.z)] * bw.z + bones[int(bi.w)] * bw.w);
  vec4 w = m * vec4(position, 1.); vW = w.xyz; vN = mat3(m) * normal; vR = position; vRN = normal; vC = tone * tone; vPart = part;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const fragment = /* glsl */ `
varying vec3 vN, vW, vR, vRN, vC; varying float vPart;
uniform vec3 lampAt[${LAMPS}], lampColor[${LAMPS}], ambient;
float h(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h(i), h(i + vec3(1, 0, 0)), f.x), mix(h(i + vec3(0, 1, 0)), h(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h(i + vec3(0, 0, 1)), h(i + vec3(1, 0, 1)), f.x), mix(h(i + vec3(0, 1, 1)), h(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float height(int k) { // small-scale relief of each cloth, in rest space so it moves with the body
  float a = atan(vR.y, abs(vR.x) > .19 ? vR.z * 2. : vR.x);
  if (k == 3 || k == 5) { float c = abs(vR.x) > .2 ? length(vR.yz) * 130. : a * 62., r = vR.z * 260.; return .55 * abs(sin(c + .8 * sin(r))) + .25 * sin(r) + .3 * noise(vR * 420.); }
  if (k == 4) return .5 * sin((vR.z + vR.x * .6) * 1900.) + .8 * noise(vR * 260.) + .5 * noise(vR * 22.);
  return .5 * noise(vR * 520.);
}
void main() {
  int k = int(vPart + .5); vec3 v = normalize(cameraPosition - vW), n = normalize(vN);
  if (dot(n, v) < 0. && k == 2) n = -n;
  float d = height(k), fade = clamp(1.4 - length(fwidth(vR)) * 420., 0., 1.);
  vec3 dx = dFdx(vW), dy = dFdy(vW), r1 = cross(dy, n), r2 = cross(n, dx); float det = dot(dx, r1), amt = (k == 3 || k == 5 ? .0021 : k == 4 ? .0007 : .00025) * fade;
  n = normalize(abs(det) * n - amt * sign(det) * (dFdx(d) * r1 + dFdy(d) * r2));
  vec3 base = vC * (k >= 3 ? .82 + .3 * mix(.6, d, fade) : 1.), sum = vec3(0.), spec = vec3(0.);
  float rough = k == 0 ? .5 : k == 1 ? .1 : k == 2 ? .42 : .9, a2 = pow(rough, 4.);
  for (int i = 0; i < ${LAMPS}; i++) {
    vec3 l = lampAt[i] - vW; float q = dot(l, l); l /= sqrt(q); vec3 e = lampColor[i] / max(q, .05);
    float nl = dot(n, l);
    // Skin lets red light bleed round the edge of a shadow; cloth has a soft, fuzzy edge.
    vec3 wrap = k == 0 ? vec3(.34, .13, .08) : k == 2 ? vec3(.5) : vec3(.1);
    sum += e * max((vec3(nl) + wrap) / (1. + wrap), 0.) / (1. + wrap);
    vec3 hv = normalize(l + v); float nh = max(dot(n, hv), 0.), den = nh * nh * (a2 - 1.) + 1.;
    float fr = .04 + .96 * pow(1. - max(dot(hv, v), 0.), 5.);
    spec += e * max(nl, 0.) * a2 / (3.14159 * den * den) * fr * (k == 2 ? .35 : k >= 3 ? .25 : .8);
  }
  float up = .72 + .28 * n.z, nv = max(dot(n, v), 0.), fuzz = k >= 3 ? pow(1. - nv, 3.) * .35 : 0.;
  // Arms, legs and hair shade what is tucked in behind them.
  float tuck = k == 2 ? clamp(.35 + (length((vR - vec3(0., .0, 1.53)) / vec3(.2, .2, .2))) * .55, .3, 1.) : 1.;
  vec3 c = base * (sum / 3.14159 + ambient * up) * tuck + (base * .6 + .05) * fuzz * (ambient + sum * .12) + spec / 3.14159;
  gl_FragColor = vec4(c, 1.);
}`;
const depthFragment = 'void main() { gl_FragColor = vec4(gl_FragCoord.z, 0., 0., 1.); }';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), RAD = Math.PI / 180;

export async function loadPerson(base, name) {
  const [info, bin] = await Promise.all([fetch(`${base}/${name}.json`).then((r) => r.json()), fetch(`${base}/${name}.bin`).then((r) => r.arrayBuffer())]);
  const n = info.vertices, g = new THREE.BufferGeometry();
  const i16 = new THREE.InterleavedBuffer(new Int16Array(bin, 0, n * 12), 12), i8 = new THREE.InterleavedBuffer(new Int8Array(bin, 0, n * 24), 24), u8 = new THREE.InterleavedBuffer(new Uint8Array(bin, 0, n * 24), 24);
  const attr = (b, size, at, norm = false) => new THREE.InterleavedBufferAttribute(b, size, at, norm);
  // Positions are stored over two metres; the shader needs metres, so unpack them once.
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) p[i * 3 + k] = (i16.array[i * 12 + k] / 32767) * 2;
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('part', attr(u8, 1, 6)); g.setAttribute('normal', attr(i8, 3, 8, true)); g.setAttribute('tone', attr(u8, 3, 12, true));
  g.setAttribute('bi', attr(u8, 4, 16)); g.setAttribute('bw', attr(u8, 4, 20, true));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, n * 24, info.indices), 1));
  const uniforms = {
    bones: { value: Array.from({ length: BONES }, () => new THREE.Matrix4()) }, place: { value: new THREE.Matrix4() },
    lampAt: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3(0, 0, -99)) }, lampColor: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) }, ambient: { value: new THREE.Vector3() },
  };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  const shadow = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: depthFragment, uniforms, side: THREE.DoubleSide });
  const q = new THREE.Quaternion(), r = new THREE.Quaternion(), T = new THREE.Matrix4(), R = new THREE.Matrix4();
  const world = uniforms.bones.value;
  return {
    mesh, shadow, uniforms, info,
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
export function lightPerson(person, lamps, levels, glow) {
  const { lampAt, lampColor, ambient } = person.uniforms;
  ambient.value.set(0, 0, 0);
  for (const [g, c] of Object.entries(glow)) ambient.value.addScaledVector(c, levels[g] ?? 1);
  for (let i = 0; i < LAMPS; i++) {
    const l = lamps[i];
    if (!l) { lampColor.value[i].set(0, 0, 0); continue; }
    lampAt.value[i].set(...l.at);
    lampColor.value[i].set(...l.color).multiplyScalar(((levels[l.group] ?? 1) * l.watts) / (4 * Math.PI) * (l.kind === 'AREA' ? 1.6 : 1));
  }
}
