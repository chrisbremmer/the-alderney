// Builds one room as a single mesh. `at` is always the BASE CENTRE of a part,
// so furniture is placed by where it stands. Units are metres.
import * as THREE from 'three';

export const PATTERN = { none: 0, planks: 1, stripes: 2, fabric: 3, tile: 4, knit: 5, rug: 6, wood: 7, paper: 8, brick: 9 };
const Y = new THREE.Vector3(0, 1, 0);

// A subdivided box with softened edges: subdivision carries baked light, bevels catch highlights.
function softBox(w, h, d, r, cell) {
  const half = [w / 2, h / 2, d / 2];
  r = Math.min(r, ...half.map((v) => v * 0.98));
  const axis = half.map((H) => {
    const inner = H - r, n = Math.max(1, Math.min(48, Math.ceil((2 * inner) / cell))), a = [];
    if (r > 0) a.push(-H);
    for (let i = 0; i <= n; i++) a.push(-inner + (2 * inner * i) / n);
    if (r > 0) a.push(H);
    return a;
  });
  const pos = [], nor = [], idx = [];
  for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
    const u = (k + 1) % 3, v = (k + 2) % 3, A = axis[u], B = axis[v], base = pos.length / 3;
    for (const b of B) for (const a of A) {
      const p = [0, 0, 0]; p[k] = s * half[k]; p[u] = a; p[v] = b;
      const c = p.map((x, i) => Math.max(-(half[i] - r), Math.min(half[i] - r, x)));
      const n = p.map((x, i) => x - c[i]);
      const len = Math.hypot(...n);
      if (len < 1e-9) { n.fill(0); n[k] = s; } else for (let i = 0; i < 3; i++) n[i] /= len;
      pos.push(...(r > 0 ? c.map((x, i) => x + n[i] * r) : p)); nor.push(...n);
    }
    const W = A.length;
    for (let j = 0; j < B.length - 1; j++) for (let i = 0; i < W - 1; i++) {
      const q = base + j * W + i;
      if (s > 0) idx.push(q, q + 1, q + W, q + 1, q + W + 1, q + W);
      else idx.push(q, q + W, q + 1, q + 1, q + W, q + W + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export class Builder {
  constructor() {
    this.data = { pos: [], nor: [], col: [], mat: [], bone: [], idx: [] };
    this.prims = [];
    this.lights = [];
    this.spots = {};
    this.stack = [new THREE.Matrix4()];
  }

  // Place a group of parts: b.group([x,y,z], turn, () => { ... }, scale)
  group(at, turn, fn, scale = 1) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromAxisAngle(Y, turn), new THREE.Vector3(scale, scale, scale));
    this.stack.push(this.stack.at(-1).clone().multiply(m));
    fn();
    this.stack.pop();
    return this;
  }

  add(geo, o = {}, shape = null, size = null) {
    const { at = [0, 0, 0], rot = [0, 0, 0], color = '#888', mat = 'none', gloss = 0, emit = null, glow = 1, shadow = true, bone = 0 } = o;
    if (!(mat in PATTERN)) throw new Error(`Unknown material "${mat}"`);
    const m = this.stack.at(-1).clone().multiply(
      new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1)));
    const g = geo.index ? geo : geo.clone();
    g.applyMatrix4(m);
    const c = new THREE.Color(color), D = this.data, base = D.pos.length / 3, P = g.attributes.position, N = g.attributes.normal;
    let e = 0;
    if (emit) { e = this.lights.findIndex((l) => l.id === emit) + 1; if (!e) throw new Error(`emit: add light "${emit}" before parts that glow with it`); }
    for (let i = 0; i < P.count; i++) {
      D.pos.push(P.getX(i), P.getY(i), P.getZ(i)); D.nor.push(N.getX(i), N.getY(i), N.getZ(i));
      D.col.push(c.r, c.g, c.b); D.mat.push(e, glow, gloss, PATTERN[mat]); D.bone.push(bone);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) D.idx.push(base + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) D.idx.push(base + i);
    if (shape && shadow && !emit) {
      const M = m.clone().multiply(new THREE.Matrix4().makeTranslation(0, size[1], 0)).multiply(new THREE.Matrix4().makeScale(...size));
      const s = M.getMaxScaleOnAxis();
      this.prims.push({ shape, inv: M.clone().invert(), c: new THREE.Vector3().setFromMatrixPosition(M), r: shape === 'ball' ? s : s * 1.75 });
    }
    return this;
  }

  box([w, h, d], o = {}) {
    return this.add(softBox(w, h, d, o.r ?? Math.min(0.018, w / 4, h / 4, d / 4), o.cell ?? 0.3).translate(0, h / 2, 0), o, 'box', [w / 2, h / 2, d / 2]);
  }
  cyl(top, bottom, h, o = {}) {
    const r = Math.max(top, bottom);
    return this.add(new THREE.CylinderGeometry(top, bottom, h, o.sides ?? 18, 1).translate(0, h / 2, 0), o, 'cyl', [r, h / 2, r]);
  }
  ball(r, o = {}) {
    const [x, y, z] = o.scale ?? [1, 1, 1];
    const g = new THREE.SphereGeometry(r, o.sides ?? 14, Math.ceil((o.sides ?? 14) * 0.7)).applyMatrix4(new THREE.Matrix4().makeScale(x, y, z)).translate(0, r * y, 0);
    return this.add(g, o, 'ball', [r * x, r * y, r * z]);
  }
  // profile: [[radius, height], ...] from bottom to top
  lathe(profile, o = {}) {
    const r = Math.max(...profile.map((p) => p[0])), h = Math.max(...profile.map((p) => p[1]));
    return this.add(new THREE.LatheGeometry(profile.map((p) => new THREE.Vector2(Math.max(p[0], 1e-4), p[1])), o.sides ?? 20), o, 'cyl', [r, h / 2, r]);
  }
  tube(points, r, o = {}) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return this.add(new THREE.TubeGeometry(curve, o.steps ?? points.length * 4, r, o.sides ?? 6), { shadow: false, ...o });
  }
  // A leaf that grows from `at` along +z and droops.
  leaf(len, w, o = {}) {
    const n = 5, pos = [], idx = [], droop = o.droop ?? 0.35;
    for (let i = 0; i <= n; i++) {
      const k = i / n, half = w * Math.sin(Math.PI * Math.min(1, k * 0.93 + 0.05)) ** 0.8 * 0.5, z = len * k, y = -droop * len * k * k;
      pos.push(-half, y + half * 0.35, z, 0, y, z, half, y + half * 0.35, z);
      if (i < n) { const q = i * 3; idx.push(q, q + 3, q + 1, q + 1, q + 3, q + 4, q + 1, q + 4, q + 2, q + 2, q + 4, q + 5); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return this.add(g, { shadow: false, ...o });
  }

  // mains: false for candles, phones and anything else that survives the blackout.
  light(id, { at = [0, 0, 0], color = '#ffb066', power = 1, mains = true, flicker = 0, on = true } = {}) {
    if (this.lights.length >= 7) throw new Error('A room has at most 7 lights (one more is kept for carried lights)');
    const p = new THREE.Vector3(...at).applyMatrix4(this.stack.at(-1));
    this.lights.push({ id, at: p.toArray(), color, power, mains, flicker, on });
    return this;
  }
  spot(name, x, z, facing = 0) { this.spots[name] = [x, z, facing]; return this; }

  geometry() {
    const D = this.data, g = new THREE.BufferGeometry(), n = D.pos.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(D.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(D.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(D.col, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(D.mat, 4));
    g.setAttribute('aBone', new THREE.Float32BufferAttribute(D.bone, 1));
    g.setAttribute('aAO', new THREE.Uint8BufferAttribute(new Uint8Array(n).fill(255), 1, true));
    g.setAttribute('aVis', new THREE.Uint8BufferAttribute(new Uint8Array(n * 4).fill(255), 4, true));
    g.setIndex(D.idx);
    return g;
  }
}

function hit(p, ox, oy, oz, dx, dy, dz, max) {
  const e = p.inv.elements;
  const x = e[0] * ox + e[4] * oy + e[8] * oz + e[12], y = e[1] * ox + e[5] * oy + e[9] * oz + e[13], z = e[2] * ox + e[6] * oy + e[10] * oz + e[14];
  const a = e[0] * dx + e[4] * dy + e[8] * dz, b = e[1] * dx + e[5] * dy + e[9] * dz, c = e[2] * dx + e[6] * dy + e[10] * dz;
  let t0 = 1e-3, t1 = max;
  if (p.shape === 'ball') {
    const A = a * a + b * b + c * c, B = x * a + y * b + z * c, C = x * x + y * y + z * z - 1, q = B * B - A * C;
    if (q < 0) return false;
    const s = Math.sqrt(q); return (-B - s) / A < t1 && (-B + s) / A > t0 && C > 0;
  }
  const slab = (o, d) => {
    if (Math.abs(d) < 1e-9) return Math.abs(o) <= 1;
    let u = (-1 - o) / d, v = (1 - o) / d; if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, v); return t0 < t1;
  };
  if (!slab(y, b)) return false;
  if (p.shape === 'box') return slab(x, a) && slab(z, c);
  const A = a * a + c * c, B = x * a + z * c, C = x * x + z * z - 1;
  if (A < 1e-12) return C < 0;
  const q = B * B - A * C; if (q < 0) return false;
  const s = Math.sqrt(q); return Math.max(t0, (-B - s) / A) < Math.min(t1, (-B + s) / A);
}

const RAYS = Array.from({ length: 20 }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / 20), a = i * 2.39996;
  return [r * Math.cos(a), Math.sqrt(1 - r * r), r * Math.sin(a)];
});

// Bakes soft corners and lamp shadows into the vertices, once, on the CPU.
export function bake(b, geo, reach = 0.75) {
  const P = geo.attributes.position, N = geo.attributes.normal, ao = geo.attributes.aAO.array, vis = geo.attributes.aVis.array;
  const lights = b.lights.slice(0, 4), seen = new Map();
  for (let i = 0; i < P.count; i++) {
    const nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i);
    const ox = P.getX(i) + nx * 0.012, oy = P.getY(i) + ny * 0.012, oz = P.getZ(i) + nz * 0.012;
    const key = `${(ox * 250) | 0},${(oy * 250) | 0},${(oz * 250) | 0},${(nx * 8) | 0},${(ny * 8) | 0},${(nz * 8) | 0}`;
    const old = seen.get(key);
    if (old !== undefined) { ao[i] = ao[old]; for (let k = 0; k < 4; k++) vis[i * 4 + k] = vis[old * 4 + k]; continue; }
    seen.set(key, i);
    const near = b.prims.filter((p) => { const x = p.c.x - ox, y = p.c.y - oy, z = p.c.z - oz, R = p.r + reach; return x * x + y * y + z * z < R * R; });
    const up = Math.abs(ny) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let tx = up[1] * nz - up[2] * ny, ty = up[2] * nx - up[0] * nz, tz = up[0] * ny - up[1] * nx;
    const tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    let open = 0;
    for (const [u, v, w] of RAYS) {
      const dx = tx * u + nx * v + bx * w, dy = ty * u + ny * v + by * w, dz = tz * u + nz * v + bz * w;
      if (!near.some((p) => hit(p, ox, oy, oz, dx, dy, dz, reach))) open++;
    }
    ao[i] = 255 * (open / RAYS.length);
    lights.forEach((l, k) => {
      let lit = 0;
      for (const [jx, jy, jz] of [[0, 0, 0], [0.09, 0.03, 0], [-0.05, 0.03, 0.08], [-0.05, -0.05, -0.08]]) {
        const dx = l.at[0] + jx - ox, dy = l.at[1] + jy - oy, dz = l.at[2] + jz - oz, len2 = dx * dx + dy * dy + dz * dz;
        const blocked = b.prims.some((p) => {
          const x = p.c.x - ox, y = p.c.y - oy, z = p.c.z - oz, s = Math.max(0, Math.min(1, (x * dx + y * dy + z * dz) / len2));
          const ex = x - dx * s, ey = y - dy * s, ez = z - dz * s;
          return ex * ex + ey * ey + ez * ez < p.r * p.r && hit(p, ox, oy, oz, dx, dy, dz, 0.97);
        });
        if (!blocked) lit++;
      }
      vis[i * 4 + k] = (255 * lit) / 4;
    });
  }
  geo.attributes.aAO.needsUpdate = geo.attributes.aVis.needsUpdate = true;
  return geo;
}
