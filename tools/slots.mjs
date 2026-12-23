// A shared queue for heavy work. Browsers and Blender take a slot here, so
// however many agents are running, only SLOTS heavy jobs use the machine at once.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SLOTS = 2;
const LOCKS = path.join(os.tmpdir(), 'the-alderney-heavy-slots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

export async function takeSlot(waitMs) {
  fs.mkdirSync(LOCKS, { recursive: true });
  const until = Date.now() + waitMs;
  for (;;) {
    for (let i = 0; i < SLOTS; i++) {
      const file = path.join(LOCKS, `slot-${i}`);
      try {
        fs.writeFileSync(file, String(process.pid), { flag: 'wx' });
        return () => fs.rmSync(file, { force: true });
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        // Free a slot whose owner has exited. An empty file is still being written.
        let owner = '';
        try { owner = fs.readFileSync(file, 'utf8'); } catch { continue; }
        if (owner && !alive(+owner)) fs.rmSync(file, { force: true });
      }
    }
    if (Date.now() > until) throw new Error(`No free slot for heavy work after ${waitMs / 1000}s`);
    await sleep(250);
  }
}
