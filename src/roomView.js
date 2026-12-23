// Development viewer for one apartment. Checks and agents drive it through window.room.
import * as THREE from 'three';
import { Builder, bake } from './kit/builder.js';
import { createFigure, poseFigure } from './kit/figure.js';
import { roomMaterial, setLights } from './engine/roomMaterial.js';
import { APARTMENT_MODULES } from './apartments/index.js';
import { APT } from './engine/layout.js';
import { Post } from './engine/post.js';

const VIEWS = { front: [[0.25, 1.65, 6.2], [0, 1.25, -2.4], 34], left: [[-2.1, 1.75, 2.9], [0.7, 1.05, -2.8], 42], right: [[2.1, 1.75, 2.9], [-0.7, 1.05, -2.8], 42], close: [[-0.3, 1.45, 0.7], [-0.9, 0.95, -3.2], 40] };
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(devicePixelRatio);
document.body.append(renderer.domElement);
const post = new Post(renderer);

window.room = {
  open(id, people = []) {
    const mod = APARTMENT_MODULES[id];
    if (!mod) throw new Error(`No apartment "${id}"`);
    const b = new Builder(), t0 = performance.now();
    mod.build(b);
    const geo = b.geometry(), t1 = performance.now();
    bake(b, geo);
    const t2 = performance.now(), scene = new THREE.Scene(), mat = roomMaterial();
    scene.background = new THREE.Color('#0b1526');
    scene.add(new THREE.Mesh(geo, mat));
    // Stand-in for the facade, so the view is framed as it will be from outside
    const f = new THREE.MeshBasicMaterial({ color: '#10141d' }), W = APT.w, H = APT.h;
    for (const [w, h, x, y] of [[W + 1, 0.45, 0, -0.2], [W + 1, 0.5, 0, H + 0.12], [0.5, H + 1, -W / 2 - 0.1, H / 2], [0.5, H + 1, W / 2 + 0.1, H / 2]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), f); m.position.set(x, y, 0.08); scene.add(m); }
    const figures = people.map((p) => {
      const m = createFigure(p.look ?? {}, mat.uniforms), s = b.spots[p.spot];
      if (!s) throw new Error(`No spot "${p.spot}" in ${id}: ${Object.keys(b.spots)}`);
      m.position.set(s[0], 0, s[1]); m.rotation.y = p.facing ?? s[2]; scene.add(m);
      return { m, p };
    });
    this.now = { b, scene, mat, figures };
    return { triangles: geo.index.count / 3, vertices: geo.attributes.position.count, prims: b.prims.length, lights: b.lights.map((l) => l.id), buildMs: Math.round(t1 - t0), bakeMs: Math.round(t2 - t1) };
  },
  draw({ view = 'front', t = 9000, lights = {} } = {}) {
    const { b, scene, mat, figures } = this.now, [pos, look, fov] = VIEWS[view];
    renderer.setSize(innerWidth, innerHeight);
    post.size(innerWidth * devicePixelRatio, innerHeight * devicePixelRatio);
    const cam = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, 0.05, 60);
    cam.position.set(...pos); cam.lookAt(...look);
    setLights(mat.uniforms, b.lights, [0, 0, 0], t, (id) => lights[id]);
    figures.forEach(({ m, p }) => poseFigure(m, p.pose ?? 'stand', p.phase ?? 1.2));
    post.render(scene, cam, t);
    const gl = renderer.getContext(), q = new Uint8Array(4), a = performance.now();
    post.render(scene, cam, t); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, q);
    return +(performance.now() - a).toFixed(1);
  },
};
window.ready = true;
