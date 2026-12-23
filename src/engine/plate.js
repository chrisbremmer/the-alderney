// A room rendered offline, one image per lamp, rebuilt here as a relief so it
// has real depth. Light adds up, so any mix of lamps is still exact.
import * as THREE from 'three';

const vertex = /* glsl */ `
uniform sampler2D depthMap; uniform vec2 range, focal, texel; uniform mat4 roomCam; varying vec2 u; varying float z;
float at(vec2 p) { vec2 d = texture2D(depthMap, p).rg * 255.; return range.x + (d.r * 256. + d.g) / 65535. * (range.y - range.x); }
void main() {
  u = uv; z = at(uv);
  vec3 p = vec3((uv - .5) * 2. / focal * z, -z);
  gl_Position = projectionMatrix * viewMatrix * roomCam * vec4(p, 1.);
}`;
const fragment = (n) => /* glsl */ `
varying vec2 u; uniform sampler2D ${Array.from({ length: n }, (_, i) => `l${i}`).join(', ')}; uniform vec3 gain[${n}];
void main() {
  vec3 c = vec3(0.), s;
  ${Array.from({ length: n }, (_, i) => `s = texture2D(l${i}, u).rgb; c += s * s * gain[${i}];`).join('\n  ')}
  gl_FragColor = vec4(c, 1.);
}`;

const load = (url) => new Promise((ok, no) => new THREE.TextureLoader().load(url, (t) => {
  t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; ok(t);
}, undefined, () => no(new Error(`Could not load ${url}`))));

export async function loadPlate(base) {
  const r = await fetch(`${base}/room.json`);
  if (!r.ok) throw new Error(`Could not load ${base}/room.json`);
  const info = await r.json(), names = Object.keys(info.layers), [w, h] = info.size;
  const [depth, ...maps] = await Promise.all([load(`${base}/depth.png`), ...names.map((n) => load(`${base}/${n}.webp`))]);
  depth.minFilter = depth.magFilter = THREE.NearestFilter;
  const cam = new THREE.Matrix4().set(...info.camera.matrix.flat());
  const uniforms = {
    depthMap: { value: depth }, range: { value: new THREE.Vector2(...info.depth) }, texel: { value: new THREE.Vector2(1 / w, 1 / h) },
    focal: { value: new THREE.Vector2(info.camera.fx, info.camera.fy) }, roomCam: { value: cam },
    gain: { value: names.map(() => new THREE.Vector3(1, 1, 1)) },
  };
  maps.forEach((t, i) => { uniforms[`l${i}`] = { value: t }; });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 480, 300), new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment(names.length), uniforms }));
  mesh.frustumCulled = false;
  const camera = new THREE.PerspectiveCamera((2 * Math.atan(1 / info.camera.fy) * 180) / Math.PI, w / h, 0.05, 40);
  const aim = (sx = 0, sy = 0) => {
    camera.matrixAutoUpdate = true;
    cam.decompose(camera.position, camera.quaternion, new THREE.Vector3());
    // Sway around a point in the middle of the room, as a head does at a window.
    const pivot = new THREE.Vector3(0, 0, -6.6).applyMatrix4(cam);
    camera.position.add(new THREE.Vector3(sx, sy, 0).applyQuaternion(camera.quaternion));
    camera.up.set(0, 0, 1); camera.lookAt(pivot); camera.updateMatrixWorld();
  };
  aim();
  return { mesh, camera, names, aim, light: (levels) => names.forEach((n, i) => uniforms.gain.value[i].setScalar(info.layers[n] * (levels[n] ?? 1))) };
}
