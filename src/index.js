import { createSound } from './audio/index.js';
import { main } from './game/main.js';
main({ sound: createSound }).catch((e) => {
  const p = document.querySelector('#title p');
  if (p) p.textContent = `The lights won't come on: ${e.message} Try reloading, or another browser.`;
  console.error(e);
});
