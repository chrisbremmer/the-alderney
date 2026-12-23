// One way to open a real browser for every check in this project.
// - Renders on the GPU: software WebGL is far too slow for this scene.
// - Always closes the browser, and gives up after a hard deadline.
// - At most SLOTS browsers run at once across all processes, so parallel
//   agents don't overload the machine and spoil each other's timings.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const SLOTS = 2;
const LOCKS = path.join(os.tmpdir(), 'the-alderney-browser-slots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const alive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};

async function takeSlot(waitMs) {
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
    if (Date.now() > until) throw new Error(`No free browser slot after ${waitMs / 1000}s`);
    await sleep(200);
  }
}

export async function withPage(fn, { width = 1280, height = 800, scale = 1, deadline = 45000, slotWait = 120000, touch = false } = {}) {
  const release = await takeSlot(slotWait);
  let browser, timer;
  const errors = [];
  try {
    browser = await chromium.launch({
      channel: 'chromium',
      args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
      timeout: 15000,
    });
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: touch, isMobile: touch });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Browser check passed its ${deadline / 1000}s deadline`)), deadline);
    });
    return await Promise.race([fn(page, errors), late]);
  } finally {
    clearTimeout(timer);
    // A page stuck in a long frame can block close(), so don't wait on it forever.
    if (browser) await Promise.race([browser.close().catch(() => {}), sleep(5000)]);
    release();
  }
}
