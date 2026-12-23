import test from 'node:test';
import assert from 'node:assert/strict';
import { withPage } from '../tools/browser.mjs';

// Waiting for a free slot can take minutes when rooms are rendering, so only the browser's own work is timed.
const QUEUE = 1200000;

test('uses the GPU and reports page errors', { timeout: QUEUE }, async () => {
  await withPage(async (page, errors) => {
    await page.setContent('<canvas></canvas><script>setTimeout(() => { throw new Error("seen") })</script>');
    const gpu = await page.evaluate(() => {
      const gl = document.querySelector('canvas').getContext('webgl2');
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
    });
    assert.doesNotMatch(gpu, /SwiftShader|llvmpipe/i);
    await page.waitForTimeout(100);
    assert.match(errors.join(), /seen/);
  });
});

test('a stuck page ends at the deadline', { timeout: QUEUE }, async () => {
  let t = 0;
  await assert.rejects(
    withPage(async (page) => { await page.setContent('<p>x</p>'); await page.evaluate(() => { for (;;); }); }, { deadline: 3000, onStart: () => { t = Date.now(); } }),
    /deadline/,
  );
  assert.ok(t > 0 && Date.now() - t < 20000);
});
