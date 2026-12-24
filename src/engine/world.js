// One world: the street, the building, its lit rooms and everyone in them.
// Coordinates are Blender's: x along the street, y into the building, z up.
import * as THREE from 'three';
import { act } from './actor.js';
import { BLACKOUT } from './clock.js';
import { columnX, floorY, parseApt } from './layout.js';
import { lightPerson, loadPerson } from './person.js';
import { loadPlate } from './plate.js';
import { Post } from './post.js';
import { giveJoints, handProps } from './props.js';
import { makeSnow } from './snow.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mix = (a, b, k) => a + (b - a) * k, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (k) => { k = clamp(k); return k * k * (3 - 2 * k); };
const ROOM_BOX = [[-2.62, -0.04, -0.05], [2.62, 5, 2.95]];
export const originOf = (id) => { const { floor, column } = parseApt(id); return V(columnX(column), 0, floorY(floor)); };

// Mains power: gone in the blackout, stuttering for a moment as it goes and as it comes back.
export function mains(t) {
  const { from, to } = BLACKOUT;
  if (t < from - 0.9 || t > to + 1.6) return 1;
  if (t < from) return Math.sin(t * 71) > 0.1 ? 1 : 0.25;
  if (t < to) return 0;
  const k = (t - to) / 1.6; return Math.sin(t * 57) > 0.9 - k * 2.2 ? 0.5 + k * 0.5 : 0.08;
}

// The painted frame round the window being looked through: the room lights its inner edges, the street its face.
function makeFrame() {
  const x = 2.2, z0 = 0.27, z1 = 2.7, box = (a, b, c, d) => [[a, b], [c, b], [c, d], [a, d]].map((p) => new THREE.Vector2(...p));
  const shape = new THREE.Shape(box(-x - 0.13, z0 - 0.13, x + 0.13, z1 + 0.13)); shape.holes.push(new THREE.Path(box(-x, z0, x, z1).reverse()));
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelThickness: 0.022, bevelSize: 0.022, bevelSegments: 4, steps: 1 }).rotateX(Math.PI / 2).translate(0, -0.54, 0);
  const uniforms = { warm: { value: new THREE.Vector3() }, cool: { value: new THREE.Vector3() } };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms, side: THREE.DoubleSide,
    vertexShader: 'varying vec3 n, p; void main() { n = normal; p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 n, p; uniform vec3 warm, cool; float h(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5); }
      void main() {
        vec3 m = normalize(n), in_ = normalize(vec3(0., 2.2, 1.5) - p); float grain = .94 + .12 * h(floor(abs(m.x) > .5 || abs(p.x) > 2.2 ? p.xz * vec2(420., 9.) : p.zx * vec2(420., 9.)));
        vec3 c = vec3(.2, .15, .12) * grain * (warm * (.05 + 1.5 * max(dot(m, in_), 0.)) + cool * (.35 + .65 * max(dot(m, normalize(vec3(.2, -.8, .6))), 0.)));
        gl_FragColor = vec4(c, 1.);
      }` }));
  mesh.visible = false; return { mesh, uniforms };
}

const COLORS = { case: '#8a1420', 'case-open': '#8a1420' };
const STAIR_GLOW = V(0.05, 0.04, 0.028), STREET_GLOW = V(0.03, 0.026, 0.03), NIGHT_GLOW = V(0.004, 0.006, 0.011);

export async function createWorld({ canvas, sim, story, base = '.', tall = false, onProgress = () => {} }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!window.keepFrames });
  const post = new Post(renderer), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 0.08, 220);
  camera.up.set(0, 0, 1); renderer.setClearColor(0x05070d, 1);
  let done = 0; const ids = story.apartments.map((a) => a.id), who = Object.keys(story.people), total = 1 + ids.length + who.length;
  const step = (x) => { onProgress(++done / total); return x; };

  const street = step(await loadPlate(`${base}/rooms/street${tall ? '-tall' : ''}`, { reachable: false, grid: [160, 160], shape: 'street' }));
  street.mesh.renderOrder = 5; scene.add(street.mesh);
  const rooms = new Map(), cast = new Map(), nearRooms = new Map(), nearCast = new Map();
  const addRoom = async (id, near) => {
    const p = await loadPlate(`${base}/rooms/${story.apartments.find((a) => a.id === id).plate ?? id}${near ? '' : '/far'}`, { box: ROOM_BOX, grid: near ? [360, 225] : [32, 32], shape: near ? 'relief' : 'box' });
    p.mesh.position.copy(originOf(id)); p.mesh.visible = false; scene.add(p.mesh); return p;
  };
  const addPerson = async (n, near) => { const p = await loadPerson(`${base}/people`, story.people[n].model ?? n, near ? '' : '-far'); if (near) giveJoints(p); p.mesh.visible = false; scene.add(p.mesh); return p; };
  await Promise.all([...ids.map(async (id) => rooms.set(id, step(await addRoom(id, false)))), ...who.map(async (n) => cast.set(n, step(await addPerson(n, false))))]);

  // Full-quality rooms and people load when someone leans towards a window, and the oldest are let go.
  function want(map, key, make, keep) {
    if (map.has(key)) { const v = map.get(key); map.delete(key); map.set(key, v); return v.ready; }
    const slot = { ready: null }; map.set(key, slot); make().then((p) => { if (map.get(key) === slot) slot.ready = p; else { scene.remove(p.mesh); p.dispose(); } }, () => map.delete(key));
    if (map.size > keep) { const [k, old] = map.entries().next().value; map.delete(k); if (old.ready) { scene.remove(old.ready.mesh); old.ready.dispose(); } }
    return null;
  }
  const casing = makeFrame(); scene.add(casing.mesh);
  const snow = makeSnow(tall ? 2600 : 5200); scene.add(snow.mesh);
  const white = new Uint8Array(4).fill(255), open = [0, 1].map(() => { const t = new THREE.Data3DTexture(white, 1, 1, 1); t.needsUpdate = true; return t; });

  const home = { at: V(...street.info.camera.at), tan: 1 / street.info.camera.fy, wide: 1 / street.info.camera.fx, look: V(0, 0, 16.6) };
  let W = 1, H = 1, ratio = 1;
  function size(w, h, r) { W = w; H = h; ratio = r; renderer.setPixelRatio(r); renderer.setSize(w, h, false); post.size(Math.round(w * r), Math.round(h * r)); }

  // k: 0 across the street, 1 at the window. Distance shrinks by equal ratios, so the approach feels even.
  // The pan that puts someone standing at x, y in a room in the middle of the screen
  function panTo(id, x, y) {
    const { at: c, fx, fy } = rooms.get(id).info.camera, wide = Math.min(1 / fy, H / W / fx) * (W / H), spare = Math.max(0, 1 / fx / wide - 1);
    return spare < 0.02 ? 0 : clamp((x - c[0]) / (y - c[1]) / wide / spare, -1, 1);
  }
  function aim(id, k, sway, pan) {
    const aspect = W / H, S = home.at, fit = (tan, wide) => Math.min(tan, wide / aspect);
    let tan = fit(home.tan, home.wide); const pos = S.clone(), look = home.look.clone();
    pos.x += sway[0] * 0.9; pos.z += sway[1] * 0.5;
    if (id && k > 0) {
      const o = originOf(id), info = rooms.get(id).info.camera, R = V(...info.at).add(o), m = info.matrix;
      const aimAt = R.clone().add(V(-m[0][2], -m[1][2], -m[2][2]).multiplyScalar(6.6));
      R.x += sway[0] * 0.11; R.z += sway[1] * 0.06;
      const d0 = -S.y, d1 = -R.y, d = d0 ** (1 - k) * d1 ** k, s = (d0 - d) / (d0 - d1);
      pos.lerp(R, s); look.lerp(aimAt, smooth(k * 1.7)); tan = Math.exp(mix(Math.log(tan), Math.log(fit(1 / info.fy, 1 / info.fx)), smooth(k)));
    }
    camera.position.copy(pos); camera.fov = (Math.atan(tan) * 360) / Math.PI; camera.aspect = aspect; camera.near = mix(6, 0.6, k); camera.lookAt(look);
    const spare = id ? Math.max(0, (1 / rooms.get(id).info.camera.fx) / (tan * aspect) - 1) : 0;
    if (pan && spare) camera.setViewOffset(W, H, clamp(pan, -1, 1) * spare * W * 0.5 * smooth((k - 0.55) / 0.45), 0, W, H); else if (camera.view) camera.clearViewOffset();
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  }

  const levelsFor = (id, t, power) => {
    const apt = story.apartments.find((a) => a.id === id), out = { night: 1 };
    for (const n of rooms.get(id).names) {
      if (n === 'night') continue;
      const l = apt.lights?.find((x) => x.id === n), on = sim.value(`${id}.${n}`, t, l?.on ?? true);
      out[n] = (typeof on === 'number' ? on : on ? 1 : 0) * (l?.mains === false ? 0.94 + 0.06 * Math.sin(t * 9.1) * Math.sin(t * 5.3) : power);
    }
    return out;
  };

  // Lights people carry. In the hand, so they move as the body does.
  function carried(a, p, t) {
    const h = p.bone('hand.R'), f = [Math.sin(a.facing), -Math.cos(a.facing)];
    const has = (n) => a.holds.includes(n);
    if (has('torch') || a.pose === 'torch' || a.pose === 'search') return { at: [h.x + f[0] * 0.1, h.y + f[1] * 0.1, h.z], color: [26, 23, 18], dir: V(f[0], f[1], -0.12 + 0.1 * Math.sin(t * 1.3)).normalize().toArray(), cone: 0.9 };
    if (has('phone') || a.pose === 'phone' || a.pose === 'call') return { at: [h.x + f[0] * 0.12, h.y + f[1] * 0.12, h.z + 0.06], color: [0.32, 0.42, 0.62] };
    if (has('candle')) { const k = 1 + 0.12 * Math.sin(t * 11) * Math.sin(t * 7.3); return { at: [h.x + f[0] * 0.08, h.y + f[1] * 0.08, h.z + 0.16], color: [2.6 * k, 1.15 * k, 0.32 * k] }; }
    return null;
  }

  // How much of a carried light falls on someone. A torch points away from whoever holds it.
  function onto(d, n, a, o) {
    if (!d.dir) return d.color;
    let f = 0.014;
    if (d.by !== n) { const v = V(a.pos[0] - o.x - d.at[0], -a.pos[2] - d.at[1], a.pos[1] - o.z + 1.1 - d.at[2]).normalize(); f = 0.02 + smooth((v.dot(V(...d.dir)) - 0.72) / 0.2); }
    return d.color.map((c) => c * f);
  }
  // The bright point of each torch, phone and candle, so a light can be spotted from across the street
  const sparks = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { px: { value: 1 } },
    vertexShader: 'attribute vec4 tint; uniform float px; varying vec3 c; void main() { c = tint.rgb; vec4 p = modelViewMatrix * vec4(position, 1.); p.z += .25; gl_Position = projectionMatrix * p; gl_PointSize = max(tint.a * px / -p.z, 3.); }',
    fragmentShader: 'varying vec3 c; void main() { float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(c * (exp(-d * d * 14.) + .1 * exp(-d * 4.)) * smoothstep(1., .3, d), 1.); }' }));
  sparks.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(48), 3)); sparks.geometry.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(64), 4)); sparks.frustumCulled = false; sparks.renderOrder = 8; scene.add(sparks);
  function spark(list) {
    const { position: q, tint } = sparks.geometry.attributes; list = list.slice(0, 16);
    list.forEach(({ d, o }, i) => { const top = Math.max(...d.color), b = d.dir ? 4.5 : top > 1 ? 3 : 1.4; q.setXYZ(i, d.at[0] + o.x, d.at[1] + o.y, d.at[2] + o.z); tint.setXYZW(i, ...d.color.map((x) => (x / top) * b), d.dir ? 0.5 : 0.22); });
    sparks.geometry.setDrawRange(0, list.length); q.needsUpdate = tint.needsUpdate = true; sparks.material.uniforms.px.value = (H * ratio) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }

  function draw({ t, id = null, k = 0, sway = [0, 0], pan = 0, flow = 0, grade = {} }) {
    aim(id, k, sway, pan);
    const power = mains(t), lean = id ? smooth((k - 0.35) / 0.5) : 0;
    street.light({ moon: 0.42 + 0.58 * power, street: power, stairs: power, timers: power, rooms: power });
    const g = street.uniforms;
    g.gap.value = lean; if (id) { const o = originOf(id); g.gapLow.value.set(o.x - 2.24, -1.2, o.z + 0.23); g.gapHigh.value.set(o.x + 2.24, 0.2, o.z + 2.74); }
    const near = id && k > 0.02 ? want(nearRooms, id, () => addRoom(id, true), 3) : null;
    const used = new Map();
    for (const [rid, far] of rooms) {
      const best = rid === id && near ? near : far; far.mesh.visible = best === far && (k < 0.9 || rid === id);
      used.set(rid, { plate: best, caps: [], lights: [], levels: levelsFor(rid, t, power) }); best.light(used.get(rid).levels);
    }
    for (const [rid, slot] of nearRooms) if (slot.ready) slot.ready.mesh.visible = rid === id && slot.ready === near;
    casing.mesh.visible = !!near;
    if (near) {
      casing.mesh.position.copy(originOf(id)); const w = casing.uniforms.warm.value.set(0, 0, 0), l = used.get(id).levels;
      for (const n of near.names) if (near.glow[n]) w.addScaledVector(near.glow[n], (l[n] ?? 1) * 5);
      casing.uniforms.cool.value.set(0.09, 0.12, 0.2).multiplyScalar(0.35 + 0.65 * power);
    }
    const outside = [], beams = [], bright = [], seen = [];
    for (const n of who) {
      const a = sim.person(n, t), far = cast.get(n), inRoom = rooms.has(a.zone), hidden = ['corridor', 'away', 'roof', 'basement'].includes(a.zone) || (!inRoom && /^\d/.test(a.zone)) || (k > 0.95 && a.zone !== id);
      const close = !hidden && id && a.zone === id && k > 0.02 ? want(nearCast, n, () => addPerson(n, true), 5) : null, p = close ?? far;
      far.mesh.visible = !hidden && p === far; const slot = nearCast.get(n)?.ready; if (slot) slot.mesh.visible = !hidden && p === slot;
      if (hidden) continue;
      const o = inRoom ? originOf(a.zone) : V(0, 0, 0); Object.assign(a, act(sim, n, t));
      p.mesh.position.copy(o); p.uniforms.viewer.value.copy(camera.position).sub(o);
      p.pose(a.angles, [a.pos[0] - o.x, -a.pos[2], a.pos[1] - o.z], a.facing);
      if (close) handProps(p, a.moving ? 'walk' : a.pose, a.moving ? t : a.phase, { ...a, props: a.holds.length ? a.holds : undefined, colors: COLORS });
      seen.push([p, a, o]);
      const c = carried(a, p, t); if (c) { c.by = n; bright.push({ d: c, o }); } a.who = n; if (inRoom) { const u = used.get(a.zone); u.caps.push(...p.capsules()); if (c) u.lights.push(c); } else { outside.push(...p.capsules()); if (c) {
        beams.push(c);
        // On the stairs a torch fills the well with light bounced off the walls it points at
        if (c.dir && a.zone !== 'street') beams.push({ by: n, at: [a.pos[0] + c.dir[0] * 0.5 + (columnX('stairs') - a.pos[0]) * 0.45, -a.pos[2] - 0.25, a.pos[1] + 1.75], color: a.zone === 'stairs' ? [21, 17, 11] : [3, 2.4, 1.6] });
      } }
    }
    for (const [rid, u] of used) { u.plate.shadows(rid === id || k < 0.5 ? u.caps : []); u.plate.torches(u.lights); u.plate.sync(camera); }
    street.shadows(outside); street.torches(beams); street.sync(camera); spark(bright);
    for (const [p, a, o] of seen) {
      const u = used.get(a.zone);
      if (u) {
        const lamps = [...u.plate.lamps.slice(0, 8 - Math.min(2, u.lights.length)), ...u.lights.slice(0, 2).map((d) => ({ at: d.at, watts: 4 * Math.PI, color: onto(d, a.who, a, o), group: 'carried' }))];
        lightPerson(p, lamps, { ...u.levels, carried: 1 }, u.plate.glow, u.plate.reach);
        if (a.zone === id && k > 0.3) p.selfShadow(renderer, lamps, { ...u.levels, carried: 1 }); else p.uniforms.shL.value = [-1, -1];
      } else {
        const z = a.pos[1], lamps = a.zone === 'street'
          ? [-19, -8.2, 6.8, 18.5].map((x) => ({ at: [x, -5.3, 3.9], watts: 620, color: [1, 0.55, 0.24], group: 'm' }))
          : [-3.3, 0, 3.3].map((d) => ({ at: [columnX('stairs'), 4.6, z + d + 2.0], watts: 46, color: [1, 0.68, 0.4], group: 'm' }));
        for (const d of beams.slice(0, 3)) lamps.push({ at: d.at, watts: 4 * Math.PI, color: onto(d, a.who, a, o), group: 'c' });
        lightPerson(p, lamps, { m: power, c: 1, n: 1 }, { m: a.zone === 'street' ? STREET_GLOW : STAIR_GLOW, n: NIGHT_GLOW }, open); p.uniforms.shL.value = [-1, -1];
      }
    }
    snow.uniforms.flow.value = flow; snow.uniforms.lamps.value = power; snow.uniforms.px.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / (H * ratio); snow.mesh.visible = k < 0.97; snow.uniforms.amount.value = 1 - smooth((k - 0.6) / 0.35);
    Object.entries(grade).forEach(([n, v]) => { post.mFinal.uniforms[n].value = v; });
    post.render(scene, camera, t);
  }

  // Which lit window is under a point on the screen? x and y run from 0 to 1.
  function pick(x, y) {
    for (const id of ids) {
      const o = originOf(id), a = V(o.x - 2.3, 0, o.z + 0.2).project(camera), b = V(o.x + 2.3, 0, o.z + 2.8).project(camera), px = x * 2 - 1, py = 1 - y * 2;
      if (px > a.x && px < b.x && py > a.y && py < b.y) return id;
    }
    return null;
  }
  const frame = (id) => { const o = originOf(id), a = V(o.x - 2.2, -0.5, o.z + 0.28).project(camera), b = V(o.x + 2.2, -0.5, o.z + 2.68).project(camera); return { x: (a.x + 1) / 2, y: (1 - b.y) / 2, w: (b.x - a.x) / 2, h: (b.y - a.y) / 2 }; };
  return { draw, size, pick, frame, panTo, renderer, post, camera, rooms, cast, ids, ready: (id) => !!nearRooms.get(id)?.ready };
}
