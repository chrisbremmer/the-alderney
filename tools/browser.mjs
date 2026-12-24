// One way to open a real browser for every check in this project.
// - Renders on the GPU: software WebGL is far too slow for this scene.
// - Always closes the browser, and gives up after a hard deadline.
// - Shares the heavy-work queue in slots.mjs with Blender.
import { chromium } from 'playwright';
import { takeSlot } from './slots.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function withPage(fn, { width = 1280, height = 800, scale = 1, deadline = 45000, slotWait = 900000, onStart, touch = false } = {}) {
  const release = await takeSlot(slotWait, true);
  onStart?.();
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
    page.on('pageerror', (e) => errors.push(e.stack?.split('\n').slice(0, 3).join(' | ') ?? e.message));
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
