// The finishing pass: glow around lamps, filmic colour, vignette and fine grain.
import * as THREE from 'three';

const vert = 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const DOWN = `varying vec2 u; uniform sampler2D src; uniform vec2 px; uniform float cut;
void main() { vec3 s = vec3(0.); float w = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { float k = (2. - abs(float(x))) * (2. - abs(float(y))); vec3 c = min(texture2D(src, u + vec2(x, y) * px).rgb, vec3(12.));
    float l = max(max(c.r, c.g), c.b); s += c * (cut > 0. ? smoothstep(cut, cut * 2.5, l) : 1.) * k; w += k; }
  gl_FragColor = vec4(s / w, 1.); }`;
const UP = `varying vec2 u; uniform sampler2D src, base; uniform vec2 px;
void main() { vec3 s = vec3(0.); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) s += texture2D(src, u + vec2(x, y) * px).rgb * (2. - abs(float(x))) * (2. - abs(float(y)));
  gl_FragColor = vec4(texture2D(base, u).rgb + s / 16., 1.); }`;
const FINAL = `varying vec2 u; uniform sampler2D src, glow; uniform float exposure, bloom, vignette, grain, seed;
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }
vec3 film(vec3 x) { return (x * (2.51 * x + .06)) / (x * (2.43 * x + .59) + .14); }
void main() {
  vec3 c = (texture2D(src, u).rgb + texture2D(glow, u).rgb * bloom) * exposure;
  // Strong single-colour light bleeds towards white instead of clipping to neon.
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = mix(c, vec3(l), .13 + .2 * smoothstep(.4, 3., max(max(c.r, c.g), c.b)));
  c = mix(film(c), vec3(film(vec3(l))), .06);
  c += vec3(.006, .009, .018) * (1. - c);
  vec2 q = u - .5; c *= 1. - vignette * smoothstep(.12, .62, dot(q, q) * 1.6);
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
  gl_FragColor = vec4(c + (h(gl_FragCoord.xy) - .5) * grain, 1.); }`;

export class Post {
  constructor(renderer, { levels = 5, samples = 4 } = {}) {
    this.r = renderer; this.levels = levels;
    renderer.toneMapping = THREE.NoToneMapping;
    const rt = (o = {}) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, ...o });
    this.main = rt({ samples, depthBuffer: true });
    this.down = Array.from({ length: levels }, () => rt());
    this.up = Array.from({ length: levels - 1 }, () => rt());
    const mat = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    const U = (value) => ({ value });
    this.mDown = mat(DOWN, { src: U(null), px: U(new THREE.Vector2()), cut: U(0) });
    this.mUp = mat(UP, { src: U(null), base: U(null), px: U(new THREE.Vector2()) });
    this.mFinal = mat(FINAL, { src: U(null), glow: U(null), exposure: U(1.25), bloom: U(0.3), vignette: U(0.4), grain: U(0.018), seed: U(0) });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mFinal);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.quad); this.cam = new THREE.Camera();
  }
  size(w, h) {
    this.main.setSize(w, h);
    for (let i = 0; i < this.levels; i++) { const s = 2 ** (i + 1), W = Math.max(2, w / s | 0), H = Math.max(2, h / s | 0); this.down[i].setSize(W, H); this.up[i]?.setSize(W, H); }
  }
  pass(material, target) { this.quad.material = material; this.r.setRenderTarget(target); this.r.render(this.scene, this.cam); }
  render(scene, camera, t = 0) {
    const { mDown: d, mUp: up, mFinal: f } = this;
    this.r.setRenderTarget(this.main); this.r.render(scene, camera);
    let src = this.main;
    this.down.forEach((out, i) => { d.uniforms.src.value = src.texture; d.uniforms.px.value.set(1 / src.width, 1 / src.height); d.uniforms.cut.value = i ? 0 : 0.9; this.pass(d, out); src = out; });
    for (let i = this.levels - 2; i >= 0; i--) { up.uniforms.src.value = src.texture; up.uniforms.base.value = this.down[i].texture; up.uniforms.px.value.set(1 / src.width, 1 / src.height); this.pass(up, this.up[i]); src = this.up[i]; }
    f.uniforms.src.value = this.main.texture; f.uniforms.glow.value = src.texture; f.uniforms.seed.value = (t * 7.13) % 100;
    this.pass(f, null);
  }
}
