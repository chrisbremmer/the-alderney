// Development viewer for movement: many small pictures of poses on one sheet.
import * as THREE from 'three';
import { Post } from './engine/post.js';
import { lightPerson, loadPerson } from './engine/person.js';
import * as poses from './engine/poses.js';
import * as props from './engine/props.js';

const { POSES, blend, SURFACES } = poses;
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
const post = new Post(renderer), scene = new THREE.Scene(), V = (...a) => new THREE.Vector3(...a);
scene.background = new THREE.Color(0.012, 0.014, 0.02);
const sheet = document.createElement('canvas'), ink = sheet.getContext('2d'); document.body.append(sheet);

const LAMPS = [{ at: [-1.5, -1.9, 2.1], watts: 95, color: [1, 0.72, 0.46], group: 'k' }, { at: [1.9, -1.5, 1.7], watts: 26, color: [0.5, 0.68, 1], group: 'k' }, { at: [0.8, 1.7, 2.2], watts: 60, color: [1, 0.66, 0.4], group: 'k' }];
const GLOW = { k: V(0.05, 0.045, 0.045) };
const white = new Uint8Array(4).fill(255), open = [0, 1].map(() => { const t = new THREE.Data3DTexture(white, 1, 1, 1); t.needsUpdate = true; return t; });

// Plain stand-ins for the furniture each pose expects, with a 25 cm grid on the floor to show sliding.
const plain = (color, grid = 0) => new THREE.ShaderMaterial({ uniforms: { c: { value: new THREE.Color(color) } },
  vertexShader: 'varying vec3 w, n; void main() { w = (modelMatrix * vec4(position, 1.)).xyz; n = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }',
  fragmentShader: `varying vec3 w, n; uniform vec3 c; void main() { vec3 l = vec3(-1.5, -1.9, 2.1) - w; float k = max(dot(normalize(l), normalize(n)), 0.) * 3. / dot(l, l) + .12;
    ${grid ? 'vec2 g = abs(fract(w.xy * 4. + .5) - .5) / fwidth(w.xy * 4.); k *= 1. + .9 * (1. - min(1., min(g.x, g.y)));' : ''} gl_FragColor = vec4(c * k, 1.); }` });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), plain('#5a4a40', 1)); scene.add(floor);
const set = new THREE.Group(); scene.add(set);
const slab = (w, d, h, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), plain('#6b5a4d')); m.position.set(x, y, z - h / 2); set.add(m); };
function furnish(name) {
  set.clear(); const s = SURFACES?.[name]; if (!s) return;
  if (s.seat) slab(0.55, 0.5, 0.06, 0, 0.1, s.seat);
  if (s.top) slab(1.1, 0.55, 0.03, 0, s.near - 0.275, s.top);
  if (s.wall) slab(0.9, 0.02, 2.1, 0, s.wall - 0.01, 2.1);
  if (s.bed) slab(2, 0.8, 0.2, 0.3, 0.05, s.bed);
}
let who; const held = new Map();
window.enter = async (name) => { who = await loadPerson('/people', name); scene.add(who.mesh); return who.info.bones.length; };

const VIEWS = { front: [0.35, -1], side: [-1, -0.12], left: [1, -0.25], back: [0.4, 1] };
// cells: { pose, t, options, view, look: [x, y, z], span, props, to, k, label }
window.draw = (cells, { cols = 6, w = 240, h = 360, test = 0 } = {}) => {
  sheet.width = cols * w; sheet.height = Math.ceil(cells.length / cols) * h; renderer.setSize(w, h, false); post.size(w, h);
  ink.font = '12px sans-serif';
  cells.forEach((c, i) => {
    const angles = c.angles ?? (c.to ? blend(POSES[c.pose](c.t ?? 0, c.options), POSES[c.to](c.t ?? 0, c.options), c.k) : POSES[c.pose](c.t ?? 0, c.options));
    who.pose(angles, c.at ?? [0, 0, 0], c.turn ?? 0); who.uniforms.test.value = test; furnish(c.bare ? null : c.pose);
    const look = V(...(c.look ?? [0, 0, 0.86])), dir = V(...(VIEWS[c.view] ?? c.view ?? VIEWS.front), c.above ?? 0.12).normalize(), span = c.span ?? 1.95, fov = 24;
    const cam = new THREE.PerspectiveCamera(fov, w / h, 0.05, 40); cam.up.set(0, 0, 1);
    cam.position.copy(look).addScaledVector(dir, span / 2 / Math.tan((fov * Math.PI) / 360)); cam.lookAt(look);
    lightPerson(who, LAMPS, {}, GLOW, open); who.uniforms.viewer.value.copy(cam.position);
    for (const m of held.values()) m.visible = false;
    for (const n of c.props ?? props.PROPS_FOR?.[c.pose] ?? []) {
      if (!held.has(n)) held.set(n, props.makeProp(n));
      props.holdProp(held.get(n), who, c.pose, c.t ?? 0).visible = true;
    }
    who.selfShadow(renderer, LAMPS, {});
    post.render(scene, cam, 1); ink.drawImage(renderer.domElement, (i % cols) * w, Math.floor(i / cols) * h);
    ink.fillStyle = '#ddd'; ink.fillText(c.label ?? `${c.pose} ${(c.t ?? 0).toFixed(1)}`, (i % cols) * w + 6, Math.floor(i / cols) * h + 16);
  });
  return sheet.toDataURL('image/jpeg', 0.92);
};
window.poses = poses; window.ready = true;
