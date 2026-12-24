// "Who built this?": the agents' own records, told on one page. tools/makers.mjs gathers them.
// Whatever touches the mystery is not here. It is locked inside the ending and handed in once that is open.

const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k === 'class' ? (e.className = v) : e.setAttribute(k, v); e.append(...kids.filter((x) => x != null)); return e; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), PLAY = 28; // seconds for the whole replay
const ages = (s) => { const m = Math.floor(s / 60), h = Math.floor(m / 60); return !h ? `${m} min` : m % 60 ? `${h} h ${m % 60} min` : `${h} h`; };
const short = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`, many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const LIGHT = { made: [255, 194, 122], judged: [150, 190, 240], reworked: [255, 240, 214], story: [176, 150, 170] };
const GROUPS = [['story', 'The story'], ['rooms', 'The rooms'], ['craft', 'Sound, figures and movement'], ['other', 'Finishing touches']], CRAFTS = { sound: 'Sound', movement: 'Movement', cast: 'Figures' };
const seen = (r) => (r.lead ? r.given : r.reworked?.to); // when a room was finished

// --- the building: one picture of the street, with its lit rooms cut out so each can be lit in turn ---
function takeHouse(canvas, world, ids) {
  world.draw({ t: 0 }); // six o'clock, before anything has happened
  const W = canvas.width, H = canvas.height, at = (id) => { const f = world.frame(id); return { x: f.x * W, y: f.y * H, w: f.w * W, h: f.h * H }; };
  const a = at('8A'), e = at('8E'), low = at('1A'), x0 = Math.max(0, a.x - a.w * 0.75), x1 = Math.min(W, e.x + e.w * 1.75), y0 = Math.max(0, a.y - a.h * 2.9), y1 = Math.min(H, low.y + low.h * 3.9);
  const grab = () => el('canvas', { width: Math.round(x1 - x0), height: Math.round(y1 - y0) }), lit = grab(), dark = grab(), put = dark.getContext('2d'); lit.getContext('2d').drawImage(canvas, -x0, -y0); put.drawImage(lit, 0, 0);
  const windows = new Map(ids.map((id) => {
    const r = at(id), away = [1, 2, 3, 4, 5, 6, 7, 8].map((f) => `${f}${id[1]}`).filter((x) => !ids.includes(x)).sort((p, q) => Math.abs(p[0] - id[0]) - Math.abs(q[0] - id[0]))[0], s = at(away), m = 0.035;
    const box = (b) => [b.x - x0 - b.w * m, b.y - y0 - b.h * m, b.w * (1 + 2 * m), b.h * (1 + 2 * m)]; put.drawImage(lit, ...box(s), ...box(r)); return [id, box(r)];
  }));
  return { lit, dark, windows };
}
const houseCanvas = ({ lit: { width, height } }, label) => el('canvas', { class: 'house', width, height, style: `--shape:${width / height}`, role: 'img', 'aria-label': label });
function drawHouse(view, house, levels) {
  const c = view.getContext('2d'); c.globalAlpha = 1; c.drawImage(house.dark, 0, 0);
  for (const [id, { on, cold = 0, flash = 0 }] of levels) {
    const [x, y, w, h] = house.windows.get(id); c.globalAlpha = on; if (on) c.drawImage(house.lit, x, y, w, h, x, y, w, h);
    if (cold) { c.globalAlpha = 0.34 * cold; c.fillStyle = `rgb(${LIGHT.judged})`; c.fillRect(x, y, w, h); }
    const glow = 0.1 * (on === 1) + 0.55 * flash; if (!glow) continue;
    const r = w * (1 + flash), cx = x + w / 2, cy = y + h / 2, g = c.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, `rgba(${LIGHT.made},${glow})`); g.addColorStop(1, `rgba(${LIGHT.made},0)`);
    c.globalCompositeOperation = 'lighter'; c.globalAlpha = 1; c.fillStyle = g; c.fillRect(cx - r, cy - r, r * 2, r * 2); c.globalCompositeOperation = 'source-over';
  }
  c.globalAlpha = 1;
}

// --- the replay ---
function replay({ data, house, calm, goTo }) {
  const { spans, length } = data, done = data.rooms.filter((r) => seen(r) != null).length;
  const what = []; const say = (t, text) => t != null && what.push([t, text]), story = spans.filter((x) => x.group === 'story');
  if (story.length) { say(story[0].from, 'The story is begun.'); if (story.every((x) => x.to != null)) say(Math.max(...story.map((x) => x.to)), 'The story is finished.'); }
  for (const r of data.rooms) {
    if (r.lead) { say(r.given, `${r.id} is held up to the other builders as the one to beat.`); continue; }
    say(r.made.from, `A builder starts on ${r.id}.`); say(r.made.to, `${r.id} is built.`); if (r.judged?.to) say(r.judged.to, `A critic gives ${r.id} ${r.judged.score} out of 10.`); say(r.reworked?.from, `Another agent starts putting ${r.id} right.`); say(r.reworked?.to, `${r.id} is finished.`);
  }
  what.sort((a, b) => a[0] - b[0]);

  const view = house && houseCanvas(house, 'The Alderney from across the street. Its windows light in the order the rooms were finished.');
  const count = el('b'), unit = el('span'), when = el('p', { class: 'when' }), now = el('p', { class: 'now' }), button = el('button', { class: 'run', onclick: () => (s.on ? stop() : play()) });
  const threads = el('canvas', { 'aria-hidden': 'true' }), needle = el('i'), track = el('div', { class: 'shifts', role: 'slider', tabindex: '0', 'aria-label': 'Replay', 'aria-valuemin': '0', 'aria-valuemax': String(length) }, threads, needle);
  const s = { t: calm ? length : 0, on: false, last: 0, raf: 0 };

  function levels(t) {
    const out = new Map();
    for (const r of data.rooms) {
      const end = seen(r), since = end == null ? -1 : t - end, flash = !s.on || since < 0 ? 0 : Math.max(0, 1 - since / (length * 0.04));
      if (since >= 0) out.set(r.id, { on: 1, flash });
      else if (r.made?.to != null && t >= r.made.to) out.set(r.id, { on: 0.42, cold: r.judged && t >= r.judged.from && (r.judged.to == null || t < r.judged.to) ? 1 : 0 });
      else if (r.made && t >= r.made.from) out.set(r.id, { on: calm ? 0.16 : 0.15 + 0.05 * Math.sin(t / 37 + r.id.charCodeAt(1) * 9 + +r.id[0]) });
    }
    return out;
  }
  // One line of light for every agent, from the moment it was started to the moment it was done
  function rows() { let y = 0; const out = []; for (const [g, name] of GROUPS) { const mine = spans.filter((x) => x.group === g); if (!mine.length) continue; out.push({ name, y: y + 14 }); y += 24; for (const x of mine) { out.push({ x, y }); y += 5; } y += 14; } return { out, high: y }; }
  const { out: plan, high } = rows();
  function drawThreads() {
    const w = track.clientWidth, k = Math.min(3, devicePixelRatio || 1); if (!w) return; if (threads.width !== Math.round(w * k)) { threads.width = Math.round(w * k); threads.height = Math.round(high * k); }
    const c = threads.getContext('2d'); c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, w, high); c.font = `15px ${getComputedStyle(track).fontFamily}`; c.lineCap = 'round';
    for (const { name, x, y } of plan) {
      if (name) { c.fillStyle = 'rgba(243,233,216,.62)'; c.fillText(name, 0, y); continue; }
      const a = (x.from / length) * w, b = ((x.to ?? length) / length) * w, till = Math.min(b, (s.t / length) * w), rgb = LIGHT[x.kind], line = (from, to, alpha, wide) => { c.strokeStyle = `rgba(${rgb},${alpha})`; c.lineWidth = wide; c.beginPath(); c.moveTo(from + 1, y); c.lineTo(Math.max(from + 1.2, to - 1), y); c.stroke(); };
      line(a, b, 0.17, 1); if (till > a) line(a, till, 0.95, 2);
    }
  }
  function show() {
    const begun = spans.filter((x) => x.from <= s.t).length, lit = data.rooms.filter((r) => seen(r) != null && seen(r) <= s.t).length, end = s.t >= length;
    if (view) drawHouse(view, house, levels(s.t));
    drawThreads(); needle.style.left = `${(s.t / length) * 100}%`; count.textContent = begun; unit.textContent = begun === 1 ? ' agent' : ' agents';
    when.replaceChildren(el('span', {}, `${ages(s.t)} in. `), el('span', {}, `${many(lit, 'room')} finished.`)); now.textContent = end ? (done === data.rooms.length ? 'Every window is lit.' : `Work was still going on when this was written.`) : (what.findLast(([t]) => t <= s.t)?.[1] ?? '');
    button.textContent = s.on ? 'Pause' : end ? 'Play it again' : 'Play'; track.setAttribute('aria-valuenow', String(Math.round(s.t))); track.setAttribute('aria-valuetext', `${ages(s.t)} in, ${unit.textContent.trim() === 'agent' ? '1 agent' : `${begun} agents`}, ${many(lit, 'room')} finished`);
  }
  function step(at) { if (!s.on) return; const dt = Math.min(0.1, (at - s.last) / 1000 || 0); s.last = at; s.t = Math.min(length, s.t + (dt * length) / PLAY); if (s.t >= length) s.on = false; show(); if (s.on) s.raf = requestAnimationFrame(step); }
  function play() { if (s.t >= length) s.t = 0; s.on = true; s.last = performance.now(); s.raf = requestAnimationFrame(step); show(); }
  function stop() { s.on = false; cancelAnimationFrame(s.raf); show(); }
  const seek = (e) => { const r = track.getBoundingClientRect(); s.t = clamp((e.clientX - r.left) / r.width, 0, 1) * length; stop(); };
  track.addEventListener('pointerdown', (e) => { s.drag = true; try { track.setPointerCapture(e.pointerId); } catch { /* the finger has already gone */ } seek(e); });
  track.addEventListener('pointermove', (e) => { if (s.drag) seek(e); });
  for (const n of ['pointerup', 'pointercancel']) track.addEventListener(n, () => { s.drag = false; });
  track.addEventListener('keydown', (e) => { const to = { ArrowLeft: s.t - 300, ArrowDown: s.t - 300, ArrowRight: s.t + 300, ArrowUp: s.t + 300, Home: 0, End: length }[e.key]; if (to == null) return; e.preventDefault(); s.t = clamp(to, 0, length); stop(); });
  view?.addEventListener('click', (e) => { const r = view.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * view.width, y = ((e.clientY - r.top) / r.height) * view.height; for (const [id, [a, b, w, h]] of house.windows) if (x > a && x < a + w && y > b && y < b + h) goTo(id); });

  let most = 0; for (const x of spans) most = Math.max(most, spans.filter((y) => y.from <= x.from && (y.to ?? length) > x.from).length);
  const work = spans.reduce((n, x) => n + (x.to ?? x.last) - x.from, 0), of = (k) => spans.filter((x) => x.kind === k).length;
  const key = [['made', 'built'], ['judged', 'criticised'], ['reworked', 'put things right'], ['story', 'wrote the story']].filter(([k]) => of(k)).map(([k, name]) => el('span', {}, el('i', { style: `background:rgb(${LIGHT[k]})` }), `${of(k)} ${name}`));
  const tally = el('div', { class: 'tally' }, el('p', { class: 'count' }, count, unit), when, now, button), node = el('section', { class: 'night' }, track, el('p', { class: 'key' }, ...key),
    el('p', { class: 'sum' }, `At the busiest moment ${most} were at work at once. End to end, their shifts come to ${ages(work)}, including the time they spent queueing for the one computer they shared. Side by side, ${spans.every((x) => x.to != null) ? `it took ${ages(length)}` : `it has taken ${ages(length)} so far`}.`));
  return { view, tally, node, show, start: () => (calm ? show() : play()), stop };
}

// --- a room ---
function roomCard(r, { who, picture, look }) {
  const shot = (p, name, note) => el('figure', {}, p ? picture(p.src, `${r.id}, ${name.toLowerCase()}`) : el('div', { class: 'unlit' }), el('figcaption', {}, name, note ? el('small', {}, note) : null)), quote = (text, by) => [el('blockquote', {}, `“${text}”`), el('p', { class: 'by' }, by)];
  const words = [el('h3', {}, r.id, el('small', {}, who(r.id)))], took = (x) => ages(x.to - x.from);
  if (r.lead) words.push(el('p', { class: 'says' }, 'The first room, built by the agent that led the work, before it called in the other builders.'), el('p', { class: 'by' }, `Every builder was told to beat it. ${r.opened} agents opened its picture.`));
  else if (r.judged?.to != null) {
    words.push(el('p', { class: 'score' }, el('b', {}, String(r.judged.score)), ' out of 10'));
    if (r.judged.says) words.push(...quote(r.judged.says, `The critic, who sent it back with ${many(r.judged.notes, 'thing')} to fix`)); const own = r.reworked?.to != null && r.reworked.own != null ? `gave its own work ${r.reworked.own}` : '';
    if (r.reworked?.says) words.push(...quote(r.reworked.says, own ? `The agent that put it right, which ${own}` : 'The agent that put it right')); else if (own) words.push(el('p', { class: 'by' }, `The agent that put it right ${own}.`));
  }
  const times = r.lead ? [] : [r.made.to != null && `Built in ${took(r.made)}`, r.judged?.to != null && `criticised in ${took(r.judged)}`, r.reworked?.to != null && `put right in ${took(r.reworked)}`].filter(Boolean);
  if (!r.lead) words.push(el('p', { class: 'times' }, times.length ? `${times.join(', ')}. ` : '', r.reworked?.to != null ? `Finished ${ages(r.reworked.to)} in.` : r.made.to == null ? 'Still being built when this was written.' : r.reworked ? 'Still being put right when this was written.' : r.judged?.to != null ? 'Next, another agent puts it right.' : 'Next, a critic takes it apart.'));
  words.push(el('button', { class: 'look', onclick: () => look(r.id) }, `Look into ${r.id}`));
  return el('article', { id: `made-${r.id}`, tabindex: '-1' }, el('div', { class: 'pair' }, shot(r.first, 'First draft', r.first && r.first.at >= 0 ? `${short(r.first.at)} in` : ''), shot(r.last, r.last ? 'After' : 'Still to come', r.last && !r.lead ? `${short(r.last.at)} in` : '')), el('div', { class: 'words' }, ...words));
}
const craftCard = (c) => el('article', { class: 'craft' }, el('h3', {}, CRAFTS[c.id] ?? c.id), ...(c.judged?.says ? [el('p', { class: 'score' }, el('b', {}, String(c.judged.score)), ' out of 10'), el('blockquote', {}, `“${c.judged.says}”`), el('p', { class: 'by' }, `The critic, with ${many(c.judged.notes, 'complaint')} in all`)] : []), ...(c.reworked?.says ? [el('blockquote', {}, `“${c.reworked.says}”`), el('p', { class: 'by' }, 'The agent that put it right')] : []), c.judged ? null : el('p', { class: 'times' }, c.made.to == null ? 'Still being made when this was written.' : `Made in ${ages(c.made.to - c.made.from)}.`));

// --- opened by the right answer only ---
function storyNotes(n) {
  const mark = (m) => el('div', { class: 'mark' }, el('p', { class: 'score' }, el('b', {}, String(m.score)), ` for ${m.by}`), m.flaw ? el('p', {}, m.flaw) : null, m.kept ? el('p', { class: 'by' }, `Worth stealing: ${m.kept}`) : null);
  return [el('h2', {}, 'How the mystery was made'), el('p', { class: 'lede' }, `${n.drafts.length} rival writers each wrote a whole mystery. ${n.judges} judges marked them all, and the best was kept. Then ${n.attacks.length} more agents tried to break it.`),
    ...n.drafts.map((d, i) => el('details', i ? {} : { open: '' }, el('summary', {}, d.title, el('small', {}, `${d.marks.map((m) => m.score).join(', ')}${i ? '' : '. The one that became this night.'}`)), el('p', { class: 'line' }, d.line), el('div', { class: 'marks' }, ...d.marks.map(mark)))),
    el('h3', { class: 'part' }, `${n.attacks.reduce((a, x) => a + x.count, 0)} problems found in it`), ...n.attacks.map((a) => el('div', { class: 'attack' }, el('p', { class: 'score' }, el('b', {}, String(a.count)), ` for ${a.by}`), el('p', {}, a.worst))),
    el('h3', { class: 'part' }, 'What the critics said about the rooms, unlocked'), ...n.rooms.map((r) => el('details', {}, el('summary', {}, r.id), r.best ? el('p', { class: 'line' }, r.best) : null, el('ul', {}, ...r.notes.map((x) => el('li', {}, x)))))];
}

export function openMakers({ base, canvas, world, story, calm, from, look, unlocked, onclose }) {
  const ids = story.apartments.map((a) => a.id), who = (id) => (story.apartments.find((a) => a.id === id)?.residents ?? []).map((r) => story.people[r].name.split(' ')[0]).join(' and '), urls = [], jobs = new Map();
  let house = null; try { house = takeHouse(canvas, world, ids); } catch (e) { console.warn('The building could not be pictured', e); }
  const box = el('dialog', { id: 'makers', 'aria-labelledby': 'makers-title' }), inner = el('div', { class: 'in' }), lede = el('p', { class: 'lede' }, 'Opening the records…'), stage = el('div', { class: 'stage' }, el('div', { class: 'head' }, el('h2', { id: 'makers-title', class: 'name' }, 'Who built this?'), lede)), locked = el('section', { class: 'locked' });
  let run = null, shut = false; const close = () => box.open && box.close();
  // Pictures are fetched as they come into view. Fetching, not linking, lets the single-file copy find them too.
  const watch = new IntersectionObserver((all) => all.forEach(async ({ isIntersecting, target }) => { const src = jobs.get(target); if (!isIntersecting || !src) return; jobs.delete(target); watch.unobserve(target); try { const r = await fetch(`${base}/${src}`); if (!r.ok) throw new Error(src); const u = URL.createObjectURL(await r.blob()); urls.push(u); target.src = u; if (shut) URL.revokeObjectURL(u); } catch { target.replaceWith(el('div', { class: 'unlit' })); } }), { root: box, rootMargin: '600px 0px' });
  const picture = (src, alt) => { const i = el('img', { alt, width: 720, height: 450 }); jobs.set(i, src); watch.observe(i); return i; };
  const goTo = (id) => { const a = box.querySelector(`#made-${id}`); a?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' }); a?.focus({ preventScroll: true }); };

  box.append(el('div', { class: 'top' }, el('button', { class: 'back', onclick: close }, `← ${from}`)), inner); inner.append(stage);
  const resized = () => run?.show(); addEventListener('resize', resized);
  box.addEventListener('close', () => { shut = true; run?.stop(); watch.disconnect(); urls.forEach((u) => URL.revokeObjectURL(u)); removeEventListener('resize', resized); box.remove(); onclose(); });
  document.body.append(box); box.showModal(); box.scrollTop = 0;

  const rest = () => { inner.append(locked, el('p', { class: 'foot' }, 'Furniture and textures come from Poly Haven, whose makers give their work away.')); };
  fetch(`${base}/makers.json`).then((r) => { if (!r.ok) throw new Error('no records'); return r.json(); }).then((data) => {
    if (shut) return; const by = (k) => [...new Set(data.spans.filter((x) => (k === 'judged') === (x.kind === 'judged') && x.kind !== 'story').map((x) => x.by))].filter(Boolean).join(' and '), made = by('made'), judged = by('judged');
    lede.textContent = `${many(data.spans.length, 'AI agent')} made The Alderney, called in by one more that led the work. Some built. Others were there only to find fault. All of this comes from the records they left behind.`;
    data.rooms = data.rooms.filter((r) => ids.includes(r.id)); run = replay({ data, house, calm, goTo }); stage.append(...[run.view, run.tally].filter(Boolean)); inner.append(run.node);
    const rank = (r) => (seen(r) != null ? seen(r) : 1e9 - (r.reworked ? 3e6 : 0) - (r.judged?.to != null ? 2e6 : 0) - (r.made.to != null ? 1e6 - r.made.to : 0));
    inner.append(el('section', { class: 'rooms' }, el('h2', {}, 'Room by room'), el('p', { class: 'lede' }, 'Each room after the first had its own builder. A critic who had never seen it took it apart, and another agent put it right. The words are theirs.'), ...data.rooms.sort((a, b) => rank(a) - rank(b)).map((r) => roomCard(r, { who, picture, look: (id) => { close(); look(id); } }))));
    if (data.crafts.length) inner.append(el('section', { class: 'crafts' }, el('h2', {}, 'Everything that isn’t a room'), el('div', { class: 'three' }, ...data.crafts.map(craftCard))));
    if (made && judged) inner.append(el('p', { class: 'models' }, `The builders were ${made}. The critics were ${judged}.`));
    rest(); run.show(); run.start();
  }).catch((e) => {
    if (shut) return; if (e.message !== 'no records') console.error(e);
    lede.textContent = 'AI agents made The Alderney. Some built. Others were there only to find fault. The records of who did what will hang here once the last of them has finished.';
    if (house) { const v = houseCanvas(house, 'The Alderney from across the street'); drawHouse(v, house, new Map(ids.map((id) => [id, { on: 1 }]))); stage.append(v); }
    rest();
  });
  locked.append(el('h2', {}, 'And the mystery?'), el('p', { class: 'lede' }, 'The story has its own makers. Their drafts, their marks and every note that gives something away are locked in with the ending. Solve the case and they open here.'));
  unlocked().then((n) => { if (n && !shut) { locked.replaceChildren(...storyNotes(n)); locked.classList.add('open'); } }).catch((e) => console.error(e));
  return { close, box };
}
