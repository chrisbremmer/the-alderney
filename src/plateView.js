// Development viewer for a rendered room.
import * as THREE from 'three';
import { Post } from './engine/post.js';
import { loadPlate } from './engine/plate.js';
import { lightPerson, loadPerson } from './engine/person.js';
import { act, toRoom } from './engine/actor.js';
import { createSim } from './engine/sim.js';
import { aptOrigin } from './engine/layout.js';
import { POSES, blend } from './engine/poses.js';

const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(devicePixelRatio); renderer.setSize(innerWidth, innerHeight);
document.body.append(renderer.domElement);
const post = new Post(renderer), scene = new THREE.Scene();
post.size(innerWidth * devicePixelRatio, innerHeight * devicePixelRatio);
let plate; const cast = {};
window.open3 = async (id) => { plate = await loadPlate(`/rooms/${id}`); scene.add(plate.mesh); return plate.names; };
window.enter = async (name) => { cast[name] = await loadPerson('/people', name); scene.add(cast[name].mesh); return cast[name].info.bones.map((b) => b.name); };
let sim; window.story = (s) => { sim = createSim(s); return sim.problems; };
// people: { wren: { pose: 'read', t, at: [x, y, z], turn, to, k } }
window.draw = ({ lights = {}, sway = [0, 0], t = 0, people = {}, zoom, test = 0 } = {}) => {
  plate.aim(...sway); plate.light(lights);
  const caps = [];
  for (const [n, c] of Object.entries(cast)) {
    const p = people[n]; c.mesh.visible = !!p; if (!p) continue;
    if (p.clock != null) {
      const a = act(sim, n, p.clock); c.pose(a.angles, toRoom(a.pos, aptOrigin('3B')), a.facing);
      lightPerson(c, plate.lamps, lights, plate.glow, plate.reach); c.selfShadow(renderer, plate.lamps, lights); caps.push(...c.capsules()); continue;
    }
    c.uniforms.test.value = test; const a = POSES[p.pose](p.t ?? 0); c.pose(p.to ? blend(a, POSES[p.to](p.t ?? 0), p.k) : a, p.at, p.turn ?? 0);
    lightPerson(c, plate.lamps, lights, plate.glow, plate.reach); c.selfShadow(renderer, plate.lamps, lights); caps.push(...c.capsules());
  }
  plate.shadows(caps);
  if (zoom) plate.camera.setViewOffset(innerWidth, innerHeight, ...zoom); else plate.camera.clearViewOffset();
  plate.sync(); for (const c of Object.values(cast)) c.uniforms.viewer.value.copy(plate.camera.position);
  const gl = renderer.getContext(), px = new Uint8Array(4), a = performance.now();
  for (let i = 0; i < 10; i++) { post.render(scene, plate.camera, t); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
  return +((performance.now() - a) / 10).toFixed(1);
};
window.ready = true;
