import css from './style.css';
import makersCss from './makers.css';
import { hearing } from '../audio/story.js';
import { act, stepsAt } from '../engine/actor.js';
import { aptOrigin } from '../engine/layout.js';
import { BLACKOUT, NIGHT, at, clockText } from '../engine/clock.js';
import { createSim } from '../engine/sim.js';
import { createWorld, mains } from '../engine/world.js';
import { unseal } from './lock.js';
import { openMakers } from './makers.js';
import { STREET, momentsOf, rateAt } from './pace.js';

const $ = (s) => document.querySelector(s), el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k === 'class' ? (e.className = v) : e.setAttribute(k, v); e.append(...kids); return e; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), ease = (k) => k * k * (3 - 2 * k);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const icon = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = `<path d="${d}"/>`; return s; };
const ICONS = { pause: 'M8 5v14M16 5v14', play: 'M7 4l12 8-12 8z', loud: 'M4 9v6h4l5 4V5L8 9zM17 9c1.5 2 1.5 4 0 6', mute: 'M4 9v6h4l5 4V5L8 9zM17 10l4 4M21 10l-4 4' };
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(`alderney.${k}`)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(`alderney.${k}`, JSON.stringify(v)); } catch { /* private window: play on without saving */ } } };

export async function main({ base = '.', sound } = {}) {
  document.head.append(el('style', {}, css + makersCss));
  const canvas = el('canvas', { tabindex: '0', 'aria-label': 'The Alderney, seen from the window opposite. Lit windows can be leaned into.' });
  const title = el('button', { id: 'title', class: 'fade', disabled: '' }, el('div', {}, el('h1', {}, 'The Alderney'), el('p', {}, 'Lighting the windows…')));
  const caption = el('div', { id: 'caption', 'aria-live': 'polite' }), where = el('div', { id: 'where', class: 'off' });
  document.body.append(canvas, caption, where, title);

  const story = await fetch(`${base}/story.json`).then((r) => { if (!r.ok) throw new Error('The story did not load.'); return r.json(); });
  const sim = createSim(story), moments = new Map(story.apartments.map((a) => [a.id, momentsOf(sim, a.id, story.sounds)]));
  const tall = innerWidth / innerHeight < 0.8, note = title.querySelector('p');
  const world = await createWorld({ canvas, sim, story, base, tall, onProgress: (k) => { note.textContent = `Lighting the windows… ${Math.round(k * 100)}%`; } });
  const ears = sound ? sound() : null, heard = ears && hearing(story, sim, mains);

  // --- state: everything on screen follows from these few values ---
  const s = { t: at('9:46:44'), mode: 'title', id: null, k: 0, goal: 0, rate: 0, flow: 400, playing: true, sway: [0, 0], aimSway: [0, 0], pan: 0, drag: null, seen: store.get('seen', false), pins: store.get('pins', []), answer: {}, solved: false, show: null, hover: null };
  const apt = (id) => story.apartments.find((a) => a.id === id), names = (id) => apt(id).residents.map((r) => story.people[r].name.split(' ')[0]).join(' and ');

  // --- the bar ---
  const clock = el('div', { id: 'clock' }), track = el('div', { id: 'track', role: 'slider', tabindex: '0', 'aria-label': 'Time', 'aria-valuemin': '0', 'aria-valuemax': String(NIGHT) }), knob = el('div', { id: 'knob' }), marks = el('div');
  const playB = el('button', { 'aria-label': 'Pause', onclick: () => { s.playing = !s.playing; tools(); } }), soundB = el('button', { 'aria-label': 'Sound', onclick: () => { s.mute = !s.mute; ears?.setVolume(s.mute ? 0 : 1); tools(); } }), bookB = el('button', { onclick: () => openBook() });
  const bar = el('div', { id: 'bar', class: 'fade off' }, clock, track, el('div', { id: 'tools' }, playB, soundB, bookB));
  const back = el('button', { onclick: () => leave() }, '← Street'), nameEl = el('span'), pinB = el('button', { onclick: () => pin() }, 'Pin this moment');
  const lean = el('div', { id: 'lean', class: 'fade off' }, back, nameEl, pinB), skip = el('button', { id: 'skip', class: 'fade off', onclick: () => endIntro() }, 'Skip'), credit = el('button', { id: 'credit', class: 'fade off', onclick: () => credits() }, 'Who built this?');
  document.body.append(bar, lean, credit, skip);
  for (let h = 7; h < 12; h++) track.append(el('span', { class: 'hour', style: `left:${((h - 6) / 6) * 100}%` }, String(h)));
  track.append(el('div', { class: 'dark', title: 'The power cut', style: `left:${(BLACKOUT.from / NIGHT) * 100}%;width:${((BLACKOUT.to - BLACKOUT.from) / NIGHT) * 100}%` }), marks, knob);
  function tools() {
    playB.replaceChildren(icon(s.playing ? ICONS.pause : ICONS.play)); playB.setAttribute('aria-label', s.playing ? 'Pause' : 'Play'); soundB.replaceChildren(icon(s.mute ? ICONS.mute : ICONS.loud));
    bookB.textContent = s.pins.length ? `Evidence ${s.pins.length}` : 'Evidence';
    marks.replaceChildren(...(s.id ? moments.get(s.id).map(([a]) => el('i', { class: 'mark', style: `left:${(clamp(a, 0, NIGHT) / NIGHT) * 100}%` })) : []), ...s.pins.map((p) => el('i', { class: 'pin', style: `left:${(p.t / NIGHT) * 100}%` })));
  }
  tools();

  // --- moving around ---
  // On a narrow screen only part of a room fits, so the view drifts to whoever is speaking or moved last.
  function follow() {
    const here = Object.keys(story.people).map((n) => sim.person(n, s.t)).filter((p) => p.zone === s.id); if (!here.length) return s.pan;
    const talk = sim.speaking(s.t).at(-1)?.who, p = here.find((x) => x.who === talk) ?? here.reduce((a, b) => (b.since > a.since ? b : a)), x = p.pos[0] - aptOrigin(s.id)[0];
    if (Math.abs(x - (s.centre ?? 0)) > 0.35) { s.centre = x; s.depth = -p.pos[2]; } return world.panTo(s.id, s.centre ?? 0, s.depth ?? 2.5);
  }
  function enter(id) { if (s.id === id && s.goal) return; s.id = id; s.goal = 1; s.panned = false; s.centre = 0; s.pan = follow(); nameEl.textContent = `${id}  ${names(id)}`; lean.classList.remove('off'); credit.classList.add('off'); where.classList.add('off'); tools(); }
  function leave() { s.goal = 0; lean.classList.add('off'); credit.classList.remove('off'); setTimeout(tools, 900); }
  function pin() {
    if (!s.id || s.pins.length >= 24) return;
    world.draw(view()); const c = el('canvas', { width: 320, height: 200 }), W = canvas.width, H = canvas.height, w = Math.min(W, H * 1.6), h = w / 1.6;
    c.getContext('2d').drawImage(canvas, (W - w) / 2, (H - h) / 2, w, h, 0, 0, 320, 200);
    const line = sim.speaking(s.t).find((l) => roomOf(l) === s.id), here = sim.everyone(s.t).filter((p) => p.zone === s.id).map((p) => story.people[p.who].name.split(' ')[0]);
    s.pins.push({ t: s.t, id: s.id, img: c.toDataURL('image/jpeg', 0.72), text: line ? `“${line.text}”` : here.length ? `${here.join(', ')} here` : 'Nobody here' });
    s.pins.sort((a, b) => a.t - b.t); store.set('pins', s.pins); ears?.cue('pin'); pinB.textContent = 'Pinned'; setTimeout(() => { pinB.textContent = 'Pin this moment'; }, 1100); tools();
  }
  const roomOf = (l) => l.where ?? sim.person(l.who, l.t).zone;

  // --- the notebook ---
  let book = null;
  function openBook() {
    if (book) return closeBook();
    ears?.cue('book'); const o = story.options ?? {}, was = s.playing; s.playing = false;
    const verdict = el('p', { id: 'verdict', role: 'status' }), go = el('button', { class: 'go' }, 'Name them'), ready = () => { go.disabled = !(s.answer.who && s.answer.how && s.answer.why && s.pins.length >= 3); };
    const group = (k, label) => el('div', {}, el('h3', {}, label), el('div', { class: 'pick' }, ...(o[k] ?? []).map((x) => { const b = el('button', { 'aria-pressed': String(s.answer[k] === x.id), onclick: () => { s.answer[k] = x.id; b.parentNode.childNodes.forEach((n) => n.setAttribute('aria-pressed', String(n === b))); ready(); } }, x.text); return b; })));
    go.addEventListener('click', async () => {
      go.disabled = true; verdict.textContent = 'Running the night again…';
      const end = await unseal(s.answer, story.ending);
      if (end) { ears?.cue('solved'); s.solved = true; store.set('solved', s.answer); closeBook(); reveal(end); return; }
      ears?.cue('wrong'); s.wrong = (s.wrong ?? 0) + 1; const box = story.hints?.[o.who.findIndex((x) => x.id === s.answer.who)], hint = box && (await unseal({ who: s.answer.who, how: 'hint', why: '' }, box))?.text;
      verdict.textContent = `The night doesn't fit that.${hint ? ` ${hint}` : ''}`; ready();
    });
    const pins = s.pins.map((p) => el('figure', {}, el('img', { src: p.img, alt: `${p.id} at ${clockText(p.t)}`, onclick: () => { closeBook(); s.t = p.t; enter(p.id); } }), el('figcaption', {}, `${p.id}, ${clockText(p.t)}`, el('small', {}, p.text), el('button', { class: 'drop', onclick: (e) => { s.pins = s.pins.filter((x) => x !== p); store.set('pins', s.pins); e.target.closest('figure').remove(); tools(); ready(); } }, 'Remove'))));
    book = el('div', { id: 'book', role: 'dialog', 'aria-label': 'Evidence' }, el('div', { class: 'in' }, el('h2', {}, 'Who took the violin?'),
      el('p', {}, s.pins.length ? 'Select a picture to go back to that moment.' : 'Lean into a window and pin the moments that matter. You need three before you can name anyone.'), el('div', { class: 'pins' }, ...pins), group('who', 'Who'), group('how', 'How'), group('why', 'Why'), go, verdict, el('button', { class: 'credit', onclick: () => credits() }, 'Who built this?')), el('button', { class: 'close', onclick: () => closeBook() }, 'Close'));
    book.was = was; ready(); document.body.append(book); book.querySelector('.close').focus();
  }
  function closeBook() { s.playing = book?.was ?? true; book?.remove(); book = null; tools(); canvas.focus(); }

  // --- who built this: the makers' own page. What they wrote about the mystery stays in the ending until it is solved ---
  function credits() {
    if (s.page) return; const was = s.playing; s.playing = false; ears?.cue('book');
    const unlocked = async () => { const known = store.get('solved', null); s.after ??= known && (await unseal(known, story.ending))?.after; return s.after?.makers; };
    s.page = openMakers({ base, canvas, world, story, calm, from: book ? 'Evidence' : s.goal ? 'Window' : 'Street', unlocked, look: (id) => { if (book) closeBook(); enter(id); }, onclose: () => { s.page = null; if (!book) s.playing = was; tools(); } });
  }

  // --- scenes that play themselves: the opening and the reveal ---
  function* opening() {
    yield { until: at('9:46:57'), rate: 1 }; ears?.cue('dread');
    yield { until: at('9:47:07'), rate: 1.4 }; yield { until: at('9:48:22'), rate: 9 }; yield { until: at('9:48:36'), rate: 2 };
    yield { hold: 0.6, say: story.opening ?? 'Someone on the sixth floor cries out.' }; yield { hold: 2.6, say: story.opening ?? 'Someone on the sixth floor cries out.', rate: 1 };
    yield { hold: 2.2, say: 'A violin is gone.', rate: 0.2 };
    yield { rewind: 0, over: calm ? 1.5 : 7.5 }; return null;
  }
  function run(gen, done) { const step = () => { const r = gen.next(); s.show = r.done ? null : { ...r.value, age: 0, from: s.t }; if (r.done) done?.(); }; s.advance = step; step(); }
  function endIntro() { s.show = null; s.advance = null; s.t = 0; s.mode = 'play'; s.playing = true; store.set('seen', true); s.seen = true; skip.classList.add('off'); bar.classList.remove('off'); credit.classList.remove('off'); s.tip = 9; }
  function reveal(end) {
    s.mode = 'reveal'; s.after = end.after; bar.classList.add('off'); lean.classList.add('off'); credit.classList.add('off');
    run((function* () { for (const b of end.reveal) { const t = typeof b.t === 'number' ? b.t : at(b.t); s.t = t; if (/^\d/.test(b.where) && apt(b.where)) { s.id = b.where; s.goal = 1; } else s.goal = 0; yield { hold: Math.max(5, (b.shows ?? b.text).length * 0.075), rate: 1, say: b.text ?? b.shows }; } })(), () => { s.mode = 'play'; bar.classList.remove('off'); leave(); });
  }
  title.addEventListener('click', () => {
    title.classList.add('off'); ears?.start(); canvas.focus();
    if (s.seen) skip.textContent = 'Skip the opening'; skip.classList.remove('off'); s.mode = 'intro'; run(opening(), endIntro);
  });

  // --- input ---
  addEventListener('pointermove', (e) => {
    s.aimSway = calm ? [0, 0] : [(e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1)];
    if (s.drag?.pan) { s.pan = clamp(s.drag.pan0 - ((e.clientX - s.drag.x) / innerWidth) * 2.4, -1, 1); if (Math.abs(e.clientX - s.drag.x) > 6) s.drag.moved = s.panned = true; }
    if (s.mode === 'play' && s.goal === 0 && e.pointerType === 'mouse' && e.target === canvas) {
      const id = world.pick(e.clientX / innerWidth, e.clientY / innerHeight); canvas.style.cursor = id ? 'pointer' : 'default';
      if (id !== s.hover) { s.hover = id; if (id) { const f = world.frame(id); where.textContent = `${id}  ${names(id)}`; where.style.left = `${f.x * innerWidth}px`; where.style.top = `${f.y * innerHeight - 27}px`; } where.classList.toggle('off', !id); }
    }
  });
  canvas.addEventListener('pointerdown', (e) => { s.drag = { x: e.clientX, y: e.clientY, pan: s.goal === 1, pan0: s.pan }; });
  addEventListener('pointerup', (e) => {
    const d = s.drag; s.drag = null; if (!d || d.moved || s.mode !== 'play' || e.target !== canvas) return;
    if (s.goal === 0) { const id = world.pick(e.clientX / innerWidth, e.clientY / innerHeight); if (id) enter(id); }
  });
  const seek = (e) => { const r = track.getBoundingClientRect(); s.t = clamp((e.clientX - r.left) / r.width, 0, 1) * NIGHT; };
  track.addEventListener('pointerdown', (e) => { track.setPointerCapture(e.pointerId); s.scrub = true; seek(e); });
  track.addEventListener('pointermove', (e) => { if (s.scrub) seek(e); });
  for (const n of ['pointerup', 'pointercancel']) track.addEventListener(n, () => { s.scrub = false; });
  addEventListener('keydown', (e) => {
    if (s.page) return;
    if (s.mode !== 'play') { if (e.key === 'Escape' && s.mode === 'intro') endIntro(); return; }
    if (book) { if (e.key === 'Escape') closeBook(); return; }
    const jump = { ArrowLeft: s.goal ? -5 : -60, ArrowRight: s.goal ? 5 : 60 }[e.key];
    if (jump) { s.t = clamp(s.t + jump * (e.shiftKey ? 5 : 1), 0, NIGHT); e.preventDefault(); }
    else if (e.key === ' ' && e.target.tagName !== 'BUTTON') { playB.click(); e.preventDefault(); }
    else if (e.key === 'Escape' && s.goal) leave(); else if (e.key === 'p' && s.goal) pin(); else if (e.key === 'e') openBook();
    else if (e.key === 'Tab' || e.key === 'Enter') { /* leave to the browser */ }
  });

  // --- every frame ---
  function resize() { world.size(innerWidth, innerHeight, Math.min(devicePixelRatio, s.sharp ?? 2)); }
  addEventListener('resize', resize); resize();
  const view = () => ({ t: s.t, id: s.id, k: ease(s.k), sway: s.sway, pan: s.pan, flow: s.flow });
  function say() {
    if (s.show?.say) return [s.show.say];
    if (s.tip > 0 && s.mode === 'play' && !s.goal) return ['Lean into any lit window. Drag the clock to move through the night.'];
    const l = sim.speaking(s.t).filter((x) => (s.k > 0.5 ? roomOf(x) === s.id : ['street', 'lobby', 'stairs'].includes(roomOf(x)) && s.rate < 5)).at(-1);
    if (l) return [el('b', {}, `${story.people[l.who]?.name.split(' ')[0] ?? ''}  `), l.text];
    const c = (story.sounds ?? []).find((x) => s.k > 0.5 && x.where === s.id && s.t >= x.sec && s.t < x.sec + 5); return c ? [el('i', {}, c.caption)] : [];
  }
  for (const x of story.sounds ?? []) x.sec = at(x.t);
  let last = 0, said = '', slow = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000 || 0), before = s.t; last = now;
    if (s.k !== s.goal) { s.k = clamp(s.k + (dt / (calm ? 0.25 : 1.7)) * Math.sign(s.goal - s.k), 0, 1); if (s.k === 0) s.id = null; }
    for (const i of [0, 1]) s.sway[i] += (s.aimSway[i] - s.sway[i]) * Math.min(1, dt * 2.6);
    if (s.id && s.goal && !s.panned) s.pan += (follow() - s.pan) * Math.min(1, dt * (s.scrub ? 6 : 1.8));
    let rate = 0;
    if (s.show) {
      const w = s.show; w.age += dt; rate = w.rate ?? 1;
      if (w.rewind != null) { const k = clamp(w.age / w.over, 0, 1); s.t = w.from + (w.rewind - w.from) * ease(k); rate = (s.t - before) / Math.max(dt, 1e-3); if (k >= 1) s.advance(); }
      else { s.t = Math.min(NIGHT, s.t + rate * dt); if (w.until != null ? s.t >= w.until : w.age >= w.hold) s.advance(); }
    } else if (s.scrub) rate = 0;
    else if (s.mode === 'play' && s.playing) { rate = s.goal ? rateAt(moments.get(s.id), s.t) * s.k + STREET * (1 - s.k) * (1 - s.k) : STREET; s.t = Math.min(NIGHT, s.t + rate * dt); }
    s.rate = s.scrub ? clamp((s.t - (s.prev ?? s.t)) / Math.max(dt, 1e-3), -4000, 4000) : rate; s.prev = s.t;
    // Snow drifts at its own pace: faster as time hurries, upwards as it runs back
    s.flow += dt * (s.mode === 'title' ? 1 : clamp(s.rate, -12, 2.2) || (s.playing ? 1 : 0.12)); if (s.tip > 0) s.tip -= dt;
    const v = view(); if (!s.page) world.draw(v);
    const [c, ap] = clockText(s.t).split(' '); if (clock.firstChild?.data !== c) { clock.replaceChildren(c, el('small', {}, ap)); track.setAttribute('aria-valuenow', String(Math.round(s.t))); track.setAttribute('aria-valuetext', `${c} ${ap}`); }
    knob.style.left = `${(s.t / NIGHT) * 100}%`;
    const words = say(), text = words.map((w) => w.textContent ?? w).join(''); if (text !== said) { said = text; caption.replaceChildren(...words); }
    // A sound that goes wrong must never stop the picture
    try { ears?.update({ t: s.t, rate: s.rate, focus: s.id, k: v.k, people: sim.everyone(s.t).map((p) => (p.moving ? { ...p, steps: (dt) => stepsAt(sim, p.who, s.t + dt) } : p)), lines: sim.speaking(s.t), ...heard(s.t) }); } catch (e) { if (!s.unheard) console.error(e); s.unheard = true; }
    // If the picture can't keep up, soften it rather than stutter
    if (dt > 0.03 && s.mode !== 'title' && !s.page) { if (++slow > 45 && (s.sharp ?? 2) > 0.75) { s.sharp = Math.min(devicePixelRatio, s.sharp ?? 2) * 0.8; slow = 0; resize(); } } else slow = Math.max(0, slow - 1);
    if (!s.stop) requestAnimationFrame(frame);
  }
  title.disabled = false; note.textContent = 'Christmas Eve. Tap to look closer.'; title.focus({ preventScroll: true });
  requestAnimationFrame(frame);
  return { state: s, sim, world, story, enter, leave, pin, openBook, act: (who, t) => act(sim, who, t), endIntro };
}
