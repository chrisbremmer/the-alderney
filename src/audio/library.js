// Finished sounds by name, made in order of need whenever there is time to spare.
// Nothing here needs the player's tap, so the work can start behind the title.
export const RATE = 48000;
const LINES = 16; // old lines of dialogue are not worth keeping

export class Library {
  constructor() {
    this.ready = new Map();
    this.jobs = new Map();
    this.turned = false;
  }

  // The sound if it is ready. If not, it joins the queue: the lower the rank, the sooner.
  get(name, make, { rate = RATE, rank = 5 } = {}) {
    const sound = this.ready.get(name);
    if (sound) return sound;
    const job = this.jobs.get(name);
    if (job) job.rank = Math.min(job.rank, rank);
    else this.jobs.set(name, { rank, run: this.render(name, make, rate) });
    return null;
  }

  * render(name, make, rate) {
    const made = yield* make(rate), channels = Array.isArray(made) ? made : [made];
    const buffer = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate: rate });
    for (const [c, x] of channels.entries()) {
      buffer.copyToChannel(x, c);
      yield;
    }
    this.ready.set(name, { buffer, back: null });
    const said = [...this.ready.keys()].filter((n) => n.startsWith('line '));
    if (said.length > LINES) this.ready.delete(said[0]);
  }

  // The same sound the other way round, made the first time it is wanted.
  // Only one long one a frame, so the first rewind does not stutter; null means ask again.
  backwards(sound, atOnce = false) {
    if (sound.back) return sound.back;
    const { length, numberOfChannels, sampleRate } = sound.buffer;
    if (length > sampleRate * 3) {
      if (this.turned && !atOnce) return null;
      this.turned = true;
    }
    const back = new AudioBuffer({ length, numberOfChannels, sampleRate });
    for (let c = 0; c < numberOfChannels; c++) back.copyToChannel(sound.buffer.getChannelData(c).slice().reverse(), c);
    return (sound.back = back);
  }

  work(ms) {
    const until = performance.now() + ms;
    this.turned = false;
    while (this.jobs.size && performance.now() < until) {
      let name, best;
      for (const [n, job] of this.jobs) if (!best || job.rank < best.rank) [name, best] = [n, job];
      while (performance.now() < until) if (best.run.next().done) {
        this.jobs.delete(name);
        break;
      }
    }
  }
}
