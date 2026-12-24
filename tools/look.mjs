// Photograph rooms as the game draws them: node tools/look.mjs 2A 3B@7:15 4B@9:47:30 ...
// Without a time it picks one when people are at home. Pictures go to shots/tmp/look-<room>.png
import fs from 'node:fs';
import path from 'node:path';
import { at as clock } from '../src/engine/clock.js';
import { serve } from './serve.mjs';
import { withPage } from './browser.mjs';

const root = path.resolve(import.meta.dirname, '..'), phone = process.argv.includes('phone'), jobs = process.argv.slice(2).filter((a) => a !== 'phone').map((a) => a.split('@'));
const s = await serve({ story: fs.existsSync(path.join(root, 'private/play.json')) ? 'private/play.json' : 'src/dev/story.json' });
const ok = await withPage(async (page, errors) => {
  await page.goto(s.url); await page.waitForFunction(() => window.game, null, { timeout: 60000 });
  await page.click('#title'); await page.waitForTimeout(300); await page.evaluate(() => window.game.endIntro());
  for (const [id, time] of jobs) {
    const t = await page.evaluate(([room, when]) => {
      const { sim, state, enter } = window.game;
      const home = (x) => sim.everyone(x).filter((p) => p.zone === room && !p.moving && p.seated == null).length;
      let best = when; if (best == null) { let most = -1; for (let x = 600; x < 21000; x += 97) if (home(x) > most) { most = home(x); best = x; } }
      state.t = best; state.playing = false; enter(room); return best;
    }, [id, time ? clock(time) : null]);
    await page.waitForFunction((room) => window.game.world.ready(room) && window.game.state.k === 1, id, { timeout: 40000 }).catch(() => { console.log(id, time ?? '', 'NEVER OPENED', String(errors[0] ?? 'and no error was reported').slice(0, 600)); }); await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(root, `shots/tmp/look-${id}${time ? `-${time.replaceAll(':', '')}` : ''}.png`) });
    console.log(id, 'at', Math.round(t), 's'); await page.evaluate(() => window.game.leave()); await page.waitForTimeout(400);
  }
  [...new Set(errors)].slice(0, 6).forEach((e) => console.log('PAGE ERROR', String(e).slice(0, 300)));
  return !errors.length;
}, phone ? { width: 390, height: 844, scale: 2, touch: true, deadline: 150000 } : { width: 1440, height: 900, deadline: 150000 }).finally(() => s.close());
process.exitCode = ok ? 0 : 1;
