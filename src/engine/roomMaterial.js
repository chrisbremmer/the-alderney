// Each room is lit only by its own lights, so light never leaks next door and
// the whole building stays at about one draw call per room.
import * as THREE from 'three';
import { isBlackout } from './clock.js';

export const MAX_LIGHTS = 8;
export const BONES = 13;

const vertex = /* glsl */ `
attribute vec3 color; attribute vec4 aMat; attribute float aAO; attribute vec4 aVis; attribute float aBone;
varying vec3 vC, vN, vW, vL; varying vec4 vM, vVis; varying float vAO;
#ifdef SKINNED
uniform mat4 bones[${BONES}];
#endif
void main() {
  vec4 p = vec4(position, 1.); vec3 n = normal;
  #ifdef SKINNED
  mat4 b = bones[int(aBone + .5)]; p = b * p; n = mat3(b) * n;
  #endif
  vec4 w = modelMatrix * p;
  vC = color; vM = aMat; vAO = aAO; vVis = aVis; vL = position; vW = w.xyz; vN = mat3(modelMatrix) * n;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const fragment = /* glsl */ `
varying vec3 vC, vN, vW, vL; varying vec4 vM, vVis; varying float vAO;
uniform vec3 lp[${MAX_LIGHTS}], lc[${MAX_LIGHTS}], bounce, night; uniform float roomZ;
float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + 1.), f.x), f.y); }
vec3 pattern(vec3 c, vec3 n, float id) {
  vec3 a = abs(n);
  vec2 u = a.y > a.x && a.y > a.z ? vL.xz : a.x > a.z ? vL.zy : vL.xy;
  if (id < .5) return c * (.97 + .06 * noise(u * 40.));
  if (id < 1.5) { float row = floor(u.y / .14), o = h1(vec2(row, 3.)) * 2., b = floor((u.x + o) / 1.1);
    float gap = smoothstep(.0, .008, abs(fract(u.y / .14) - .5) * -.14 + .07) * smoothstep(0., .006, abs(fract((u.x + o) / 1.1) - .5) * -1.1 + .55);
    return c * (.72 + .4 * h1(vec2(row, b))) * (.86 + .28 * noise(vec2(u.x * 5. + b * 7., u.y * 70.))) * mix(.35, 1., gap); }
  if (id < 2.5) return c * (step(.5, fract(u.x / .3)) * .13 + .9) * (.97 + .06 * noise(u * 30.));
  if (id < 3.5) return c * (.86 + .16 * noise(u * 90.) + .1 * noise(u * 9.));
  if (id < 4.5) { vec2 q = abs(fract(u / .16) - .5) * .16; return c * mix(.62, .95 + .1 * h1(floor(u / .16)), smoothstep(.004, .008, .08 - max(q.x, q.y))); }
  if (id < 5.5) { float v = abs(fract(u.x * 28.) - .5); return c * (.72 + .36 * smoothstep(0., .3, abs(fract(u.y * 26. + v * 1.2) - .5))); }
  if (id < 6.5) { vec2 q = abs(fract(u * 2.6) - .5); float d = q.x + q.y; return c * (.8 + .35 * smoothstep(.02, .0, abs(d - .33)) + .25 * step(d, .14)) * (.88 + .2 * noise(u * 110.)); }
  if (id < 7.5) return c * (.78 + .34 * noise(vec2(u.x * 60., u.y * 5.))) * (.92 + .14 * noise(u * 14.));
  if (id < 8.5) { vec2 g = u / vec2(.34, .42); g.x += mod(floor(g.y), 2.) * .5; vec2 q = fract(g) - .5; float d = length(q * vec2(1., .8));
    return c * (.94 + .22 * smoothstep(.2, .17, d) - .2 * smoothstep(.1, .07, d)); }
  vec2 g = u / vec2(.24, .08); g.x += mod(floor(g.y), 2.) * .5; vec2 q = min(fract(g), 1. - fract(g)) * vec2(.24, .08);
  return c * mix(.5, .8 + .35 * h1(floor(g)), smoothstep(.003, .007, min(q.x, q.y)));
}
void main() {
  vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
  if (dot(n, v) < 0.) n = -n; // thin parts such as leaves are lit from both sides
  vec3 base = pattern(vC, normalize(vN), vM.w), sum = vec3(0.), shine = vec3(0.);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    vec3 d = lp[i] - vW; float q = dot(d, d); vec3 l = d / sqrt(q + 1e-4);
    float vis = i == 0 ? vVis.x : i == 1 ? vVis.y : i == 2 ? vVis.z : i == 3 ? vVis.w : 1.;
    vec3 e = lc[i] * vis / (.12 + q);
    float k = dot(n, l);
    sum += e * (max(k, 0.) * .82 + max(k * .5 + .5, 0.) * .18);
    shine += e * pow(max(dot(n, normalize(l + v)), 0.), mix(12., 90., vM.z)) * vM.z;
  }
  float ao = mix(.38, 1., vAO * vAO);
  // Snow-light from the street, strongest by the window.
  float street = (.35 + .65 * max(n.z, 0.)) * smoothstep(-4.4, .3, vW.z - roomZ);
  sum += (bounce * (.75 + .25 * n.y) + night * street) * ao;
  vec3 c = base * sum * mix(.8, 1., vAO) + shine * .35;
  float rim = pow(1. - max(dot(n, v), 0.), 3.);
  c += base * (bounce + night) * rim * .5 * ao;
  int e = int(vM.x + .5) - 1;
  for (int i = 0; i < ${MAX_LIGHTS}; i++) if (i == e) c += (lc[i] / (max(max(lc[i].r, lc[i].g), lc[i].b) + .02)) * vC * vM.y * 2.2 * smoothstep(0., .12, max(max(lc[i].r, lc[i].g), lc[i].b));
  gl_FragColor = vec4(c, 1.);
}`;

export function roomMaterial(shared = null, skinned = false) {
  const uniforms = shared ? { ...shared } : {
    lp: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3(0, -99, 0)) },
    lc: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3()) },
    bounce: { value: new THREE.Vector3() }, night: { value: new THREE.Vector3(0.05, 0.085, 0.17) }, roomZ: { value: 0 },
  };
  if (skinned) uniforms.bones = { value: Array.from({ length: BONES }, () => new THREE.Matrix4()) };
  return new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms, side: THREE.DoubleSide, defines: skinned ? { SKINNED: 1 } : {} });
}

const tint = new THREE.Color();
// levels: id => 0..1, from the timeline. carried: { pos, color, power } in world space.
export function setLights(uniforms, lights, origin, t, levels, carried = null) {
  const sum = uniforms.bounce.value.set(0, 0, 0);
  for (let i = 0; i < MAX_LIGHTS; i++) {
    const l = lights[i], out = uniforms.lc.value[i].set(0, 0, 0), p = uniforms.lp.value[i];
    if (!l) { p.set(0, -99, 0); continue; }
    p.set(l.at[0] + origin[0], l.at[1] + origin[1], l.at[2] + origin[2]);
    let k = Number(levels(l.id) ?? l.on);
    if (l.mains && isBlackout(t)) k = 0;
    if (l.flicker) k *= 1 - l.flicker * (0.5 + 0.28 * Math.sin(t * 7.3 + i * 5) + 0.22 * Math.sin(t * 17.1 + i * 9));
    tint.set(l.color); out.set(tint.r, tint.g, tint.b).multiplyScalar(k * l.power);
    // Bounced light is paler than the lamp itself.
    const grey = (out.x + out.y + out.z) / 3;
    sum.x += (out.x * 0.55 + grey * 0.45) * 0.1; sum.y += (out.y * 0.55 + grey * 0.45) * 0.1; sum.z += (out.z * 0.55 + grey * 0.45) * 0.1;
  }
  if (carried) {
    uniforms.lp.value[MAX_LIGHTS - 1].copy(carried.pos); tint.set(carried.color);
    uniforms.lc.value[MAX_LIGHTS - 1].set(tint.r, tint.g, tint.b).multiplyScalar(carried.power);
  }
}
