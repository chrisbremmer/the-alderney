// Development viewer for a rendered room.
import * as THREE from 'three';
import { Post } from './engine/post.js';
import { loadPlate } from './engine/plate.js';

const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(devicePixelRatio); renderer.setSize(innerWidth, innerHeight);
document.body.append(renderer.domElement);
const post = new Post(renderer), scene = new THREE.Scene();
post.size(innerWidth * devicePixelRatio, innerHeight * devicePixelRatio);
let plate;
window.open3 = async (id) => { plate = await loadPlate(`/rooms/${id}`); scene.add(plate.mesh); return plate.names; };
window.draw = ({ lights = {}, sway = [0, 0], t = 0 } = {}) => {
  plate.aim(...sway); plate.light(lights);
  const gl = renderer.getContext(), px = new Uint8Array(4), a = performance.now();
  for (let i = 0; i < 10; i++) { post.render(scene, plate.camera, t); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
  return +((performance.now() - a) / 10).toFixed(1);
};
window.ready = true;
