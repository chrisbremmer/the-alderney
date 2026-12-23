import test from 'node:test';
import assert from 'node:assert/strict';
import { withPage } from '../tools/browser.mjs';

test('uses the GPU and reports page errors', { timeout: 40000 }, async () => {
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

test('a stuck page ends at the deadline', { timeout: 30000 }, async () => {
  const t = Date.now();
  await assert.rejects(
    withPage(async (page) => { await page.setContent('<p>x</p>'); await page.evaluate(() => { for (;;); }); }, { deadline: 3000 }),
    /deadline/,
  );
  assert.ok(Date.now() - t < 20000);
});
