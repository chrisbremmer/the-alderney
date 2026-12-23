import { main } from './game/main.js';
main().catch((e) => {
  const p = document.querySelector('#title p');
  if (p) p.textContent = `The lights won't come on: ${e.message} Try reloading, or another browser.`;
  console.error(e);
});
