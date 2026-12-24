// Plays a finished sound along with story time, forwards or backwards, and always at
// its own speed: bending a tune to fit the clock makes it warble like a failing tape deck.
// The one thing allowed to change pitch is a motor that has lost its power.
// A loop (music, a clock) stays on the story's clock at life speed. When the night
// hurries it carries on at its own pace, and when time flies it is a shimmer of glimpses.
// A line of speech is heard at life speed or not at all.
// An event (the power failing) starts on the clock and then takes as long as it takes.
import { clamp } from './dsp.js';

const HOP = 0.11, LEN = 0.46, FLYING = 100;
const HANN = Float32Array.from({ length: 65 }, (_, i) => 0.5 - 0.5 * Math.cos((i / 64) * Math.PI * 2));
const SLACK = 0.25; // seconds a sound may be out before it is put right
const LIFE = { loop: 0.1, line: 0.3, event: 0.1 }; // how near to 1 the rate must be to follow the clock

export class Tape {
  constructor(ctx, lib, sound, out, kind = 'loop') {
    Object.assign(this, { ctx, lib, sound, out, kind, run: null, rest: null, free: false, over: false, nextGrain: 0, live: new Set() });
    this.loop = kind === 'loop';
    this.length = sound.buffer.duration;
  }

  wrap(p) { return this.loop ? ((p % this.length) + this.length) % this.length : p; }

  source(buffer, from, gain, at, stop) {
    const n = this.ctx.createBufferSource();
    n.buffer = buffer;
    n.loop = this.loop;
    n.connect(gain);
    gain.connect(this.out);
    n.start(at, clamp(from, 0, this.length - 0.001));
    if (stop) n.stop(stop);
    this.live.add(n);
    n.onended = () => {
      this.live.delete(n);
      gain.disconnect();
    };
    return n;
  }

  cut(fade = 0.07) {
    if (!this.run) return;
    const now = this.ctx.currentTime, { node, gain } = this.run;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0, now, fade / 4);
    node.stop(now + fade * 2.5);
    this.run = null;
  }

  // Starts from pos, fading out whatever was playing underneath
  begin(pos, back, fade = 0.05) {
    if (pos < 0 || pos >= this.length) return this.cut();
    const buffer = back ? this.lib.backwards(this.sound, this.kind === 'event') : this.sound.buffer;
    if (!buffer) return;
    this.cut(fade);
    const now = this.ctx.currentTime, gain = this.ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(1, now, fade / 4);
    this.run = { node: this.source(buffer, back ? this.length - pos : pos, gain, now), gain, back, pos, at: now, rate: 1 };
    this.rest = null;
  }

  // pos: seconds into the sound. rate: story seconds per real second. drag: the motor has lost its power.
  sync(pos, rate, drag = false) {
    const now = this.ctx.currentTime, a = Math.abs(rate), back = rate < 0, r = this.run;
    if (r) {
      r.pos = this.wrap(r.pos + (now - r.at) * r.rate * (r.back ? -1 : 1));
      r.at = now;
    }
    if (drag) {
      if (r && !r.drag) r.node.playbackRate.setTargetAtTime(0.1, now, 0.5);
      if (r) r.drag = true;
      return;
    }
    if (a < (r ? 0.04 : 0.25)) {
      if (r) this.rest = r.pos;
      return this.cut(0.5);
    }
    if (a > FLYING) return this.shimmer(pos, rate, now);

    pos = this.wrap(pos);
    const onClock = Math.abs(a - 1) <= LIFE[this.kind] && !(this.kind === 'event' && this.free);
    if (!onClock && this.kind === 'line') return this.cut(0.2);
    if (!onClock) this.free = true;
    if (r && !this.loop && (r.pos < 0 || r.pos >= this.length)) {
      this.run = null;
      this.over = true;
      return;
    }
    if (!r || r.drag) return this.begin(onClock ? pos : this.rest ?? pos, back);
    if (r.back !== back) return this.begin(onClock ? pos : r.pos, back, 0.2);
    if (!onClock) return;
    let off = pos - r.pos;
    if (this.loop) off -= this.length * Math.round(off / this.length);
    if (Math.abs(off) > SLACK) return this.begin(pos, back, this.loop ? 0.5 : 0.07);
    // Frame times wobble. Lean towards the right place, far too gently to hear.
    const want = 1 + clamp(off * (back ? -1 : 1) * 0.06, -0.002, 0.002);
    if (Math.abs(want - r.rate) > 0.0004) {
      r.node.playbackRate.setTargetAtTime(want, now, 0.02);
      r.rate = want;
    }
  }

  // Short overlapping glimpses of wherever the story has got to
  shimmer(pos, rate, now) {
    this.cut(0.2);
    this.rest = null;
    if (!this.loop) return;
    const buffer = rate < 0 ? this.lib.backwards(this.sound) : this.sound.buffer;
    if (!buffer) return;
    if (this.nextGrain < now) this.nextGrain = now + 0.005;
    for (; this.nextGrain < now + 0.05; this.nextGrain += HOP) {
      const at = this.nextGrain, where = this.wrap(pos + (at - now) * rate), g = this.ctx.createGain();
      g.gain.value = 0;
      g.gain.setValueCurveAtTime(HANN, at, LEN);
      this.source(buffer, rate < 0 ? this.length - where : where, g, at, at + LEN + 0.01);
    }
  }

  stop(fade = 0.3) {
    this.cut(fade);
    for (const n of this.live) n.stop(this.ctx.currentTime + fade * 2.5);
  }
}
