// Play the game in a real browser and photograph it: node tools/play.mjs [phone] [real]
import path from 'node:path';
import { serve } from './serve.mjs';
import { withPage } from './browser.mjs';

const phone = process.argv.includes('phone'), root = path.resolve(import.meta.dirname, '..'), tag = phone ? 'phone' : 'play';
const s = await serve(process.argv.includes('real') ? { story: 'private/story.json' } : {});
const ok = await withPage(async (page, errors) => {
  const shot = async (n) => { await page.screenshot({ path: path.join(root, `shots/tmp/${tag}-${n}.png`) }); console.log('shot', n); };
  const until = (t) => page.waitForFunction((x) => window.game.state.t >= x, t, { timeout: 30000 });
  const go = performance.now();
  await page.goto(s.url); await page.waitForFunction(() => window.game, null, { timeout: 60000 });
  console.log('loaded in', ((performance.now() - go) / 1000).toFixed(1), 's'); await page.waitForTimeout(700); await shot('1-title');
  await page.click('#title'); await until(13640); await shot('2-blackout');
  await page.waitForFunction(() => window.game.state.show?.rewind != null, null, { timeout: 40000 }); await page.waitForTimeout(2500); await shot('3-rewind');
  await page.waitForFunction(() => window.game.state.mode === 'play', null, { timeout: 20000 }); await page.waitForTimeout(400); await shot('4-street');
  await page.evaluate(() => { const g = window.game; g.state.t = 52; g.enter('3B'); }); await page.waitForTimeout(700); await shot('5-lean-half');
  await page.waitForFunction(() => window.game.world.ready('3B') && window.game.state.k === 1, null, { timeout: 30000 }); await page.waitForTimeout(1500); await shot('6-window');
  const ms = await page.evaluate(() => new Promise((done) => { let n = 0, a = performance.now(); const f = () => (++n === 60 ? done((performance.now() - a) / 60) : requestAnimationFrame(f)); requestAnimationFrame(f); })); console.log('frame', ms.toFixed(1), 'ms at the window');
  await page.click('text=Pin this moment'); await page.click('text=Evidence 1'); await page.waitForTimeout(400); await shot('7-evidence');
  [...new Set(errors)].slice(0, 8).forEach((e) => console.log('PAGE ERROR', String(e).slice(0, 400)));
  return !errors.length;
}, phone ? { width: 390, height: 844, scale: 2, touch: true, deadline: 100000 } : { width: 1440, height: 900, deadline: 100000 }).finally(() => s.close());
process.exitCode = ok ? 0 : 1;
