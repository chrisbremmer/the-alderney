// The single-file copy: every asset is inside the page, so it opens with no server or network.
import * as THREE from 'three';
import { createSound } from './audio/index.js';
import { main } from './game/main.js';

const types = { json: 'application/json', webp: 'image/webp', png: 'image/png', bin: 'application/octet-stream' }, urls = new Map();
const blobs = new Map([...document.querySelectorAll('script[data-file]')].map((s) => {
  const raw = Uint8Array.from(atob(s.textContent), (c) => c.charCodeAt(0)); s.remove();
  return [s.dataset.file, new Blob([raw], { type: types[s.dataset.file.split('.').pop()] })];
}));
const key = (u) => String(u).replace(/^\.\//, '');
window.fetch = async (u) => (blobs.has(key(u)) ? new Response(blobs.get(key(u))) : new Response('', { status: 404 }));
THREE.DefaultLoadingManager.setURLModifier((u) => { const k = key(u); if (!blobs.has(k)) return u; if (!urls.has(k)) urls.set(k, URL.createObjectURL(blobs.get(k))); return urls.get(k); });
main({ sound: createSound }).catch((e) => { document.body.append(e.message); console.error(e); });
