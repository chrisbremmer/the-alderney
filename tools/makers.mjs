// Who built this? Turn the agents' own records into the page's data: node tools/makers.mjs [records folder]
//   -> private/makers.json and private/makers/*.webp   what anyone may see
//   -> private/makers-sealed.json                      what tools/story.mjs locks inside the ending
// Times and scores come straight from the records. Words and pictures are published only after someone
// has read them against the story and listed them, word for word, in private/makers-approved.json.
// Anything new and unread stops the script, and the last good files stay as they are.
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'), p = (...x) => path.join(root, 'private', ...x);
const json = (f, d) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : d), lines = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim(), hash = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 12);

// --- nothing personal, and nothing that belongs to the plot ---
const me = os.userInfo().username, own = [me, ...me.split(/[^a-z]+/i), os.hostname().split('.')[0]].filter((w) => w.length > 3).map((w) => w.replace(/[^\w]/g, '\\$&'));
const PERSONAL = [/\/(Users|home|private|var|tmp)\//, /[\w.+-]+@[\w-]+\.\w/, /\b[0-9a-f]{8}-[0-9a-f]{4}-/, /\ba[0-9a-f]{16}\b/, /\b(wf|toolu|msg|req)_\w+/, /\b(shots|tools|src|rooms|docs)\/\w/, /https?:/, ...own.map((w) => new RegExp(`\\b${w}\\b`, 'i'))];
export const personal = (text) => PERSONAL.filter((r) => r.test(text)).map(String);
const PLAIN = new Set('about above across after again against along also around back because been before behind being below between both cannot comes could does doing down each else even ever every first four from goes have here hers his into itself just last left like line lines little long look looks made make many more most much must near never next none nothing once only open other over past right same seen should side since some something still such than that their them then there these they thing this those three through under until very want were what when where which while whole with without would your'.split(' '));
const wordsOf = (s) => new Set(flat(s).toLowerCase().match(/[a-zà-ÿ]{4,}/g)?.filter((w) => !PLAIN.has(w)));
function plot() { // every word the clues, the answer and the ending use, and everyone's name
  const s = json(p('story.json')), all = []; const walk = (x) => (typeof x === 'string' ? all.push(x) : x && typeof x === 'object' && Object.values(x).forEach(walk));
  [s.clues, s.solution, s.reveal].forEach(walk);
  return { words: wordsOf(all.join(' ')), names: Object.values(s.people).flatMap((v) => v.name.split(' ')).filter((n) => n.length > 2) };
}

// --- the records ---
function find() {
  if (process.argv[2]) return [path.resolve(process.argv[2])];
  const home = path.join(os.homedir(), '.claude/projects', root.replace(/[^a-zA-Z0-9]/g, '-'));
  return fs.readdirSync(home).map((d) => path.join(home, d, 'subagents')).filter((d) => fs.existsSync(d));
}
const modelName = (m) => { const x = /^claude-([a-z]+)-(\d+)-(\d+)/.exec(m ?? ''); return x ? `Claude ${x[1][0].toUpperCase()}${x[1].slice(1)} ${x[2]}.${x[3]}` : null; };
const pictures = (all) => { // every picture an agent opened, with the file it asked for
  const asked = new Map(), out = [];
  for (const j of all) for (const c of [].concat(j.message?.content ?? [])) {
    if (c.type === 'tool_use') asked.set(c.id, c.input?.file_path ?? '');
    if (c.type === 'tool_result' && j.timestamp) for (const x of [].concat(c.content ?? [])) if (x?.type === 'image' && x.source?.data) out.push({ at: Date.parse(j.timestamp), file: path.basename(asked.get(c.tool_use_id) ?? ''), data: Buffer.from(x.source.data, 'base64') });
  }
  return out;
};
function readAgent(dir, id, label, result, wantsPictures) {
  const all = lines(path.join(dir, `agent-${id}.jsonl`)), meta = json(path.join(dir, `agent-${id}.meta.json`), {});
  // A transcript can open with older notes copied from whoever started the agent. Its own work begins
  // where it is handed its tools, which must agree with the moment its file was made.
  const from = Date.parse(all.find((j) => j.attachment?.type === 'deferred_tools_delta')?.timestamp), born = fs.statSync(path.join(dir, `agent-${id}.meta.json`)).birthtimeMs;
  if (!(Math.abs(from - born) < 10000)) throw new Error(`"${label ?? meta.description}": its records disagree about when it started`);
  const said = all.filter((j) => j.type === 'assistant'), last = Math.max(...all.map((j) => Date.parse(j.timestamp)).filter(Boolean));
  const done = label ? result !== undefined : !!said.at(-1)?.message.content.some((c) => c.type === 'tool_use' && c.name === 'SubagentHandback');
  return { label: label ?? meta.description, from, to: done ? last : null, last, result, model: modelName(said.findLast((j) => modelName(j.message.model))?.message.model), pictures: wantsPictures ? pictures(all) : [] };
}
function gather() {
  const agents = []; let lead = null;
  for (const dir of find()) {
    for (const f of fs.readdirSync(dir)) { const m = /^agent-(\w+)\.jsonl$/.exec(f); if (m) agents.push({ ...readAgent(dir, m[1]), group: 'other' }); }
    const flows = path.join(dir, 'workflows');
    for (const w of fs.existsSync(flows) ? fs.readdirSync(flows) : []) {
      const journal = path.join(flows, w, 'journal.jsonl'); if (!fs.existsSync(journal)) continue;
      const all = lines(journal), began = all.filter((j) => j.type === 'started'), story = began.some((j) => /^writer/.test(j.label));
      for (const j of began) {
        const room = /^(build|critique|rework) ([1-8][A-E])$/.exec(j.label), craft = /^(build|critic|repair): (\w+)$/.exec(j.label);
        const a = readAgent(path.join(flows, w), j.agentId, j.label, all.find((x) => x.type === 'result' && x.agentId === j.agentId)?.result, !!room);
        if (room) Object.assign(a, { group: 'rooms', room: room[2] }); else if (craft && !story) Object.assign(a, { group: 'craft', craft: craft[2] }); else a.group = story ? 'story' : 'other';
        a.kind = story ? 'story' : { build: 'made', critique: 'judged', critic: 'judged', rework: 'reworked', repair: 'reworked' }[(room ?? craft)?.[1]] ?? 'made'; agents.push(a);
      }
    }
    const main = `${path.dirname(dir)}.jsonl`; if (fs.existsSync(main)) lead = lines(main).filter((j) => !j.isSidechain);
  }
  return { agents: agents.sort((a, b) => a.from - b.from), lead };
}

// --- what may be shown ---
function review(approved) {
  const { words, names } = plot(), waiting = [], refused = [];
  // A quotation must be in the record word for word. " … " marks a cut, and the parts must come in order.
  function quote(where, record, ok) {
    if (ok?.none) return null; // read, and nothing in it can be shown
    const text = ok?.text; if (!text) { waiting.push({ where, from: flat(record).slice(0, 1200) }); return null; }
    let at = 0; for (const part of text.split(' … ')) { const i = flat(record).indexOf(part, at); if (i < 0) { refused.push(`${where}: "${part.slice(0, 50)}" is not in the record`); return null; } at = i + part.length; }
    const risky = [...wordsOf(text)].filter((w) => words.has(w) && !ok.cleared?.includes(w)); if (risky.length) refused.push(`${where}: also in the clues or the ending, so clear or cut: ${risky.join(', ')}`);
    if (names.some((n) => new RegExp(`\\b${n}\\b`).test(text)) || /\d:\d\d/.test(text)) refused.push(`${where}: names a person or a time in the story`);
    return risky.length ? null : text;
  }
  function picture(where, shot, ok, name) {
    if (!shot) return null; const h = hash(shot.data);
    if (ok?.picture !== h) { fs.mkdirSync(p('makers-review'), { recursive: true }); fs.writeFileSync(p('makers-review', `${name}-${h}.jpg`), shot.data); waiting.push({ where, picture: h, look: `private/makers-review/${name}-${h}.jpg` }); return null; }
    const [x, y, w] = ok.crop, h2 = Math.round(w / 1.6); fs.mkdirSync(p('makers'), { recursive: true });
    const tmp = p('makers', `${name}.src`); fs.writeFileSync(tmp, shot.data);
    execFileSync('cwebp', ['-quiet', '-metadata', 'none', '-q', '82', '-crop', x, y, w, h2, '-resize', 720, 450, tmp, '-o', p('makers', `${name}.webp`)].map(String)); fs.rmSync(tmp);
    return `makers/${name}.webp`;
  }
  return { quote, picture, waiting, refused, approved };
}

function tell({ agents, lead }, r) {
  const t0 = agents[0].from, sec = (t) => (t == null ? null : Math.round((t - t0) / 1000)), span = (a) => a && { from: sec(a.from), to: sec(a.to), by: a.model };
  const shot = (all, id, pick) => { const mine = all.filter((x) => x.file === `${id}-draft.png`).sort((a, b) => a.at - b.at); return pick < 0 ? mine.at(-1) : mine[0]; };
  const work = (list) => { const get = (kind) => list.findLast((a) => a.kind === kind && a.to) ?? list.findLast((a) => a.kind === kind); return [get('made'), get('judged'), get('reworked')]; };
  const worst = (res) => (res?.fixes ?? res?.flaws ?? []).map((f) => f.what);
  const rooms = [...new Set(agents.filter((a) => a.room).map((a) => a.room))].map((id) => {
    const [made, judged, reworked] = work(agents.filter((a) => a.room === id)), ok = r.approved.rooms?.[id] ?? {}, out = { id, made: span(made), judged: span(judged), reworked: span(reworked) };
    const first = shot(made.pictures, id, 0), last = reworked?.to ? shot(reworked.pictures, id, -1) : null;
    if (first && made.to) { const src = r.picture(`${id} first picture`, first, ok.first, `${id}-first`); if (src) out.first = { src, at: sec(first.at) }; }
    if (judged?.to) { const all = worst(judged.result); Object.assign(out.judged, { score: judged.result.score, notes: all.length, says: r.quote(`${id} complaint`, all.join('\n'), ok.complaint) }); }
    if (reworked?.to) { out.reworked.says = r.quote(`${id} change`, [reworked.result.notes, ...(reworked.result.unresolved ?? [])].filter(Boolean).join('\n'), ok.changed); out.reworked.own = reworked.result.score; const src = last && r.picture(`${id} last picture`, last, ok.last, `${id}-last`); if (src) out.last = { src, at: sec(last.at) }; }
    return out;
  });
  const crafts = [...new Set(agents.filter((a) => a.craft).map((a) => a.craft))].map((id) => {
    const [made, judged, reworked] = work(agents.filter((a) => a.craft === id)), ok = r.approved.crafts?.[id] ?? {}, out = { id, made: span(made), judged: span(judged), reworked: span(reworked) };
    if (judged?.to) { const all = worst(judged.result); Object.assign(out.judged, { score: judged.result.score, notes: all.length, says: r.quote(`${id} complaint`, all.join('\n'), ok.complaint) }); }
    if (reworked?.to) out.reworked.says = r.quote(`${id} change`, reworked.result.summary, ok.changed);
    return out;
  });
  // The first room was made by the lead agent, before it called anyone else in.
  const seed = 'ABCDE'.split('').flatMap((c) => [1, 2, 3, 4, 5, 6, 7, 8].map((f) => `${f}${c}`)).find((id) => !rooms.some((x) => x.id === id) && lead && pictures(lead).some((x) => x.file === `${id}-draft.png` && x.at < t0));
  if (seed) {
    const mine = pictures(lead).filter((x) => x.file === `${seed}-front.png` || x.file === `${seed}-draft.png`).sort((a, b) => a.at - b.at), ok = r.approved.rooms?.[seed] ?? {}, given = agents.find((a) => a.room)?.from;
    const out = { id: seed, lead: true, given: sec(given), opened: agents.filter((a) => a.room && a.pictures.some((x) => x.file === `${seed}-draft.png`)).length };
    const first = r.picture(`${seed} first picture`, mine[0], ok.first, `${seed}-first`), last = r.picture(`${seed} last picture`, mine.at(-1), ok.last, `${seed}-last`);
    if (first) out.first = { src: first, at: sec(mine[0].at) }; if (last) out.last = { src: last, at: sec(mine.at(-1).at) }; rooms.unshift(out);
  }
  const spans = agents.map((a) => ({ group: a.group, kind: a.kind ?? 'made', ...(a.room ? { room: a.room } : {}), from: sec(a.from), to: sec(a.to), last: sec(a.last), by: a.model }));
  return { length: Math.max(...spans.map((x) => x.last)), lead: lead ? modelName(lead.findLast((j) => modelName(j.message?.model))?.message.model) : null, spans, rooms, crafts };
}

// --- what waits for the ending ---
const cut = new Intl.Segmenter('en', { granularity: 'sentence' }), WORKINGS = /[=<>_]|\(-?\d|\b[xyz] (about )?-?\d|\.(py|png|js|json)\b/;
const whole = (s) => (s.match(/(^|[\s(])['"‘“]/g) ?? []).length <= (s.match(/[^\s(]['"’”](?=[\s.,;:)]|$)/g) ?? []).length;
function tidy(s, n = 2) { // the opening sentences, up to the first that is all measurements or leaves a quotation hanging
  const all = [...cut.segment(flat(s).replaceAll('`', ''))].map((x) => x.segment.trim()), bad = all.findIndex((x) => personal(x).length || WORKINGS.test(x)), out = all.slice(0, bad < 0 ? n : Math.min(n, bad));
  while (out.length && !whole(out.join(' '))) out.pop(); return out.join(' ');
}
function secrets({ agents }, shown) {
  const story = agents.filter((a) => a.group === 'story' && a.to), of = (r) => story.filter((a) => r.test(a.label));
  const judges = of(/^judge/), drafts = of(/^writer/).map((a) => {
    const n = +a.label.split(' ')[1], marks = judges.map((j) => ({ by: j.label.split(': ')[1], ...j.result.ranking.find((x) => x.draft === n) }));
    return { n, title: a.result.title, line: flat(a.result.spoilerFreeLogline), marks: marks.map((m) => ({ by: m.by, score: m.score, flaw: tidy(m.fatalFlaws?.[0], 3), kept: tidy(m.worthStealing?.[0], 2) })) };
  }).sort((a, b) => b.marks.reduce((s, m) => s + m.score, 0) - a.marks.reduce((s, m) => s + m.score, 0));
  const attacks = of(/^attack/).map((a) => ({ by: a.label.split(': ')[1], count: a.result.problems.length, worst: tidy(a.result.problems[0]?.problem, 3) }));
  const rooms = agents.filter((a) => a.room && a.kind === 'judged' && a.to).map((a) => ({ id: a.room, best: tidy(a.result.best), notes: a.result.fixes.map((f) => tidy(f.what)).filter((x) => x && !shown.includes(x.slice(0, 30))) }));
  return { judges: judges.length, drafts, attacks, rooms };
}

if (process.argv[1] === import.meta.filename) {
  const records = gather(), r = review(json(p('makers-approved.json'), {})), out = tell(records, r), sealed = secrets(records, JSON.stringify(out));
  for (const [name, x] of [['the page', out], ['the sealed notes', sealed]]) { const bad = personal(JSON.stringify(x)); if (bad.length) r.refused.push(`${name}: something personal got through, matching ${bad.join(' ')}`); }
  fs.writeFileSync(p('makers-review.json'), JSON.stringify(r.waiting, null, 1));
  // One room with less to show than the rest would point at itself, so it is everything or nothing.
  if (r.waiting.length || r.refused.length) {
    console.log(`Nothing written. ${r.waiting.length} waiting to be read against the story (private/makers-review.json, spoilers):\n  ${r.waiting.map((x) => x.where).join('\n  ')}${r.refused.length ? `\nREFUSED\n  ${r.refused.join('\n  ')}` : ''}`); process.exitCode = 1;
  } else {
    fs.writeFileSync(p('makers.json'), JSON.stringify(out)); fs.writeFileSync(p('makers-sealed.json'), JSON.stringify(sealed));
    const done = out.spans.filter((x) => x.to != null).length; console.log(`${out.spans.length} agents, ${done} finished, over ${(out.length / 3600).toFixed(2)} hours; ${out.rooms.length} rooms, ${out.rooms.filter((x) => x.lead || x.reworked?.to).length} finished; ${out.rooms.flatMap((x) => [x.first, x.last]).filter(Boolean).length} pictures`);
  }
}
