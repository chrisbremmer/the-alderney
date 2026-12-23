import { main } from '../game/main.js';
window.keepFrames = true;
main({ base: '' }).then((g) => { window.game = g; }, (e) => { document.body.append(String(e.stack ?? e)); console.error(e); });
