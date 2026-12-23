// The ending is encrypted with its own answer, so reading the page's code spoils nothing.
const enc = new TextEncoder(), b64 = (u) => btoa(String.fromCharCode(...new Uint8Array(u))), raw = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function key({ who, how, why }, salt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(`${who}|${how}|${why}`), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function seal(answer, ending) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  return { salt: b64(salt), iv: b64(iv), data: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(answer, salt), enc.encode(JSON.stringify(ending)))) };
}
export async function unseal(answer, box) { // null when the answer is wrong
  try { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw(box.iv) }, await key(answer, raw(box.salt)), raw(box.data)))); } catch { return null; }
}
