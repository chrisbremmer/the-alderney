// A shared queue for heavy work. Browsers and Blender take a slot here, so
// however many agents are running, only SLOTS heavy jobs use the machine at once.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SLOTS = 2;
const LOCKS = path.join(os.tmpdir(), 'the-alderney-heavy-slots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// First come, first served within a rank: 0 for browser checks, 1 for finished rooms, 2 for everything else.
export async function takeSlot(waitMs, rank = 2) {
  if (typeof rank === 'boolean') rank = rank ? 0 : 2;
  const line = path.join(LOCKS, 'line'); fs.mkdirSync(line, { recursive: true });
  const until = Date.now() + waitMs, ticket = `${rank}-${String(Date.now()).padStart(15, '0')}-${process.pid}`;
  fs.writeFileSync(path.join(line, ticket), ''); const leave = () => fs.rmSync(path.join(line, ticket), { force: true });
  try { const release = await wait(line, ticket, until, waitMs); return release; } finally { leave(); }
}
// How many living jobs stand before this one. Tickets of jobs that have died are thrown away.
function ahead(line, ticket) {
  return fs.readdirSync(line).filter((t) => t < ticket).filter((t) => { if (alive(+t.split('-')[2])) return true; fs.rmSync(path.join(line, t), { force: true }); return false; }).length;
}
async function wait(line, ticket, until, waitMs) {
  for (;;) {
    if (ahead(line, ticket) === 0) for (let i = 0; i < SLOTS; i++) {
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
    await sleep(150);
  }
}
