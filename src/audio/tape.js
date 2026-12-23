// Plays a finished sound in step with story time. At about normal speed it runs
// like tape, forwards or backwards. Faster than that it becomes a shimmer of short
// overlapping glimpses at their true pitch. When time stops it dies away.
import { clamp } from './dsp.js';

const HOP = 0.11, LEN = 0.46;
let hann = null;

export class Tape {
  constructor(ctx, buffer, out, { loop = false } = {}) {
    Object.assign(this, { ctx, buffer, loop, run: null, nextGrain: 0, live: new Set() });
    this.out = ctx.createGain(); this.out.connect(out);
  }
  backwards() {
    if (!this.flipped) {
      const b = this.buffer; this.flipped = this.ctx.createBuffer(b.numberOfChannels, b.length, b.sampleRate);
      for (let c = 0; c < b.numberOfChannels; c++) this.flipped.copyToChannel(Float32Array.from(b.getChannelData(c)).reverse(), c);
    }
    return this.flipped;
  }
  source(back, pos, gain, at, stop) {
    const n = this.ctx.createBufferSource(), d = this.buffer.duration;
    n.buffer = back ? this.backwards() : this.buffer; n.loop = this.loop; n.connect(gain); gain.connect(this.out);
    n.start(at, clamp(back ? d - pos : pos, 0, d - 0.001)); if (stop) n.stop(stop);
    this.live.add(n); n.onended = () => { this.live.delete(n); gain.disconnect(); };
    return n;
  }
  cut(fade = 0.07) {
    if (!this.run) return;
    const now = this.ctx.currentTime, { node, gain } = this.run;
    gain.gain.cancelScheduledValues(now); gain.gain.setTargetAtTime(0, now, fade / 4); node.stop(now + fade * 2); this.run = null;
  }
  // pos: seconds into the sound. rate: story seconds per second. Returns false once there is nothing to play.
  sync(pos, rate, { drag = false } = {}) {
    const d = this.buffer.duration, now = this.ctx.currentTime, speed = Math.abs(rate), back = rate < 0;
    if (drag) { if (this.run && !this.run.drag) { this.run.drag = true; this.run.node.playbackRate.setTargetAtTime(0.12, now, 0.45); } return; }
    if (this.loop) pos = ((pos % d) + d) % d;
    if (pos < 0 || pos >= d || speed < 0.04) return this.cut(speed < 0.04 ? 0.5 : 0.07);
    if (speed >= 0.5 && speed <= 1.3) {
      const r = this.run;
      if (r) { r.pos += (now - r.at) * r.rate * (back ? -1 : 1); r.at = now; }
      let off = r ? pos - r.pos : 1; if (this.loop && r) { off = (((off % d) + d * 1.5) % d) - d / 2; }
      if (!r || r.drag || r.back !== back || Math.abs(off) > 0.09) {
        this.cut();
        const gain = this.ctx.createGain(); gain.gain.value = 0; gain.gain.setTargetAtTime(1, now, 0.02);
        const node = this.source(back, pos, gain, now); node.playbackRate.value = speed;
        this.run = { node, gain, back, pos, at: now, rate: speed };
      } else {
        // Frame times wobble; lean gently towards the right place, too little to hear
        const want = speed * (1 + clamp(off * (back ? -1 : 1) * 0.06, -0.002, 0.002));
        if (Math.abs(want - r.rate) > 0.0004) { r.node.playbackRate.setTargetAtTime(want, now, 0.03); r.rate = want; }
      }
      this.nextGrain = now;
      return;
    }
    this.cut(0.2);
    if (!hann) { hann = new Float32Array(65); for (let i = 0; i < 65; i++) hann[i] = 0.5 - 0.5 * Math.cos((i / 64) * Math.PI * 2); }
    if (this.nextGrain < now) this.nextGrain = now + 0.005;
    while (this.nextGrain < now + 0.05) {
      const at = this.nextGrain, g = this.ctx.createGain(), p = pos + (at - now) * rate; this.nextGrain += HOP;
      const where = this.loop ? ((p % d) + d) % d : p; if (where < 0 || where >= d) continue;
      g.gain.value = 0; g.gain.setValueCurveAtTime(hann, at, LEN); this.source(back, where, g, at, at + LEN + 0.01);
    }
  }
  stop(fade = 0.3) { this.cut(fade); for (const n of this.live) try { n.stop(this.ctx.currentTime + fade * 2); } catch { /* already over */ } const o = this.out; setTimeout(() => o.disconnect(), fade * 2000 + 700); }
}
