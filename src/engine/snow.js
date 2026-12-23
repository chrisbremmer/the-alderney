// Falling snow. Every flake is a function of one number, so running that number
// backwards makes the snow rise.
import * as THREE from 'three';

export function makeSnow(count = 5200) {
  const g = new THREE.InstancedBufferGeometry(), seed = new Float32Array(count * 4);
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < seed.length; i++) seed[i] = rnd();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4)); g.instanceCount = count;
  const uniforms = { flow: { value: 0 }, eye: { value: new THREE.Vector3() }, lamps: { value: 1 }, amount: { value: 1 }, px: { value: 0.001 } };
  const m = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `attribute vec4 seed; uniform float flow, lamps, amount, px; uniform vec3 eye; varying vec2 q; varying vec3 c;
    void main() {
      float d = seed.w * seed.w; vec3 box = vec3(100., 74., 52.);
      vec3 p = vec3((seed.x - .5) * box.x, -1. - d * box.y, 0.);
      float fall = 1.1 + seed.y * .9, z = mod(seed.z * box.z - flow * fall, box.z); p.z = z - 2.;
      p.x += sin(flow * (.35 + seed.y * .4) + seed.x * 40.) * (.35 + seed.y * .5) + flow * .12; p.x = mod(p.x + 50., 100.) - 50.;
      p.y += cos(flow * .3 + seed.z * 30.) * .4;
      vec4 v = viewMatrix * vec4(p, 1.); float r = .018 + seed.y * .022, w = max(r, -v.z * px * .75), a = r * r / (w * w);
      v.xy += position.xy * w; q = position.xy; gl_Position = projectionMatrix * v;
      // Flakes warm up as they drift through lamplight
      float near = 0.; for (int i = 0; i < 4; i++) { vec3 l = vec3(i == 0 ? -19. : i == 1 ? -8.2 : i == 2 ? 6.8 : 18.5, -5.3, 4.2) - p; near += 1. / (1. + dot(l, l) * .22); }
      c = (vec3(.05, .075, .13) + vec3(1., .5, .2) * near * 1.1 * lamps) * a * amount * smoothstep(.8, 4., -v.z);
    }`,
    fragmentShader: 'varying vec2 q; varying vec3 c; void main() { float a = smoothstep(1., .2, length(q)); gl_FragColor = vec4(c * a, 1.); }',
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 10;
  return { mesh, uniforms };
}
