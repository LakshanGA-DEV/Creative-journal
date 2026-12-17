// Creative Journal: app logic (notes, editor, AI analyzer, insights, reviews, saving).
import { createRoom, PAPER, ease } from './scene.js';

/* ------------------------------------------------------------------ small helpers */
const $ = s => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v); } for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(String(c))); return e; };
const use = n => { try { return window.claude && window.claude.use ? window.claude.use(n) : Promise.resolve(null); } catch (e) { return Promise.resolve(null); } };
const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
const COLORS = ['red', 'yellow', 'green'];
const WEEK_NAME = { red: 'Tough week', yellow: 'Okay week', green: 'Great week' };
const MOOD_NAME = { pos: 'positive', neu: 'steady', neg: 'heavy' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const newId = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function isoWeek(d) { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day); const y = t.getUTCFullYear(); const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7); return { year: y, week: w, key: `${y}-W${String(w).padStart(2, '0')}` }; }
function weekRange(d) { const s = new Date(d); const day = (s.getDay() + 6) % 7; s.setDate(s.getDate() - day); const e = new Date(s); e.setDate(s.getDate() + 6); return [s, e]; }
const fmtDay = d => `${MONTHS[d.getMonth()]} ${d.getDate()}`;
function weekLabel(d) { const w = isoWeek(d), [s, e] = weekRange(d); return `Week ${w.week} · ${fmtDay(s)} – ${s.getMonth() === e.getMonth() ? e.getDate() : fmtDay(e)}`; }
const monthKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const noteDate = n => new Date(n.at);
function weeksInYear(y) { return isoWeek(new Date(y, 11, 28)).week; }

/* ------------------------------------------------------------------ state */
const settings = Object.assign({ analyzer: 'local', sound: true, reduce: null }, LS.get('cj.settings', {}));
const saveSettings = () => LS.set('cj.settings', settings);
const reduced = () => settings.reduce === null ? reducedQuery.matches : settings.reduce;
const local = LS.get('cj.v1', { notes: [], deleted: [] });
let notes = local.notes || [];
const deleted = new Set(local.deleted || []);
const thisYear = new Date().getFullYear();
let analyzer = null, analyzerReady = null, sample = null;
const yearNotes = (y = thisYear) => notes.filter(n => noteDate(n).getFullYear() === y).sort((a, b) => a.at - b.at);
function persistLocal() { LS.set('cj.v1', { notes, deleted: [...deleted] }); }

/* ------------------------------------------------------------------ toasts */
function toast(msg, action, ms = 4200) {
  const t = el('div', { class: 'toast', role: 'status' }, el('span', { text: msg }));
  let done = false; const close = () => { if (!done) { done = true; t.remove(); } };
  if (action) t.append(el('button', { text: action.label, onclick: () => { close(); action.run(); } }));
  $('#toasts').append(t); setTimeout(close, ms); return close;
}

/* ------------------------------------------------------------------ sound (tiny synth, no files) */
let actx = null;
function audio() { if (!settings.sound) return null; try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); return actx; } catch (e) { return null; } }
function playPlink() { // a folded paper landing on paper inside a glass jar: a soft tap, a faint glass ring
  const a = audio(); if (!a) return; const t = a.currentTime;
  const n = Math.floor(a.sampleRate * 0.08), b = a.createBuffer(1, n, a.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (n * 0.15));
  const src = a.createBufferSource(), lp = a.createBiquadFilter(), g = a.createGain(); lp.type = 'lowpass'; lp.frequency.value = 1400; g.gain.value = 0.22; src.buffer = b; src.connect(lp).connect(g).connect(a.destination); src.start(t);
  const o = a.createOscillator(), og = a.createGain(); o.type = 'sine'; o.frequency.value = 2350; og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.012, t + 0.005); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.35); o.connect(og).connect(a.destination); o.start(t); o.stop(t + 0.4);
}
function playRustle(len = 0.25) { const a = audio(); if (!a) return; const t = a.currentTime, n = Math.floor(a.sampleRate * len), b = a.createBuffer(1, n, a.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2); const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 0.7; g.gain.value = 0.08; s.buffer = b; s.connect(f).connect(g).connect(a.destination); s.start(t); }

/* ------------------------------------------------------------------ the AI analyzer */
function loadAnalyzer() {
  if (analyzerReady) return analyzerReady;
  analyzerReady = (async () => {
    const [mRes, vRes] = await Promise.all([fetch('model/journal-model.json'), fetch('model/vectors.b64.txt')]);
    if (!mRes.ok || !vRes.ok) throw new Error('model files missing');
    const total = 4.0e6; let got = 0;
    const read = async res => { const r = res.body.getReader(), parts = []; for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); got += value.length; setLoad(Math.min(0.98, 0.3 + 0.68 * got / total)); } const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
    const [mb, vb] = await Promise.all([read(mRes), read(vRes)]);
    const bin = atob(new TextDecoder().decode(vb).trim()), vec = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) vec[i] = bin.charCodeAt(i);
    analyzer = window.JournalModel.Analyzer(JSON.parse(new TextDecoder().decode(mb)), vec.buffer);
    return analyzer;
  })();
  return analyzerReady;
}
async function analyzeLocal(text) { await loadAnalyzer(); return analyzer.analyze(text); }
const CAT_IDS = ['study', 'projects', 'career', 'health', 'hobbies', 'people', 'mind', 'habits'];
async function analyzeClaude(text, local) {
  if (!sample) return null;
  const prompt = `You sort private journal notes for a student's memory-jar app. Read the note and answer with JSON only, no prose.
Categories (use 1 to 3 ids, most important first): study, projects, career, health, hobbies, people, mind, habits.
mood: "pos", "neu" or "neg" for the overall feeling. wins, goals, struggles, gratitude: short quotes copied from the note (can be empty arrays).
Shape: {"categories":["..."],"mood":"pos","wins":[],"goals":[],"struggles":[],"gratitude":[]}
Note:
"""${text.slice(0, 1200)}"""`;
  try {
    const v = await sample.json(prompt, { modelTier: 'quick' });
    if (!v || !Array.isArray(v.categories)) return null;
    const cats = v.categories.filter(c => CAT_IDS.includes(c)).slice(0, 3);
    if (!cats.length || !['pos', 'neu', 'neg'].includes(v.mood)) return null;
    const arr = x => (Array.isArray(x) ? x.filter(s => typeof s === 'string').map(s => s.slice(0, 240)).slice(0, 6) : []);
    return Object.assign({}, local, { cats: cats.map(id => ({ id, label: analyzer.categories[id], score: 1 })), mood: v.mood, moodScore: v.mood === 'pos' ? 0.6 : v.mood === 'neg' ? -0.6 : 0, wins: arr(v.wins), goals: arr(v.goals), struggles: arr(v.struggles), gratitude: arr(v.gratitude), source: 'claude' });
  } catch (e) { return null; }
}
async function analyze(note) {
  const a = await analyzeLocal(note.text); note.a = a;
  if (settings.analyzer === 'claude' && sample) analyzeClaude(note.text, a).then(c => { if (c) { note.a = c; saveNote(note, false); } });
  return a;
}

/* ------------------------------------------------------------------ saving: this browser + the artifact database */
let db = null, uid = null; const dirty = new Set(); let flushing = false, retryDelay = 15000;
function monthDocs() { const by = {}; for (const n of notes) { if (n.sample) continue; (by[monthKey(noteDate(n))] ||= []).push(n); } return by; }
function markDirty(n) { if (!n.sample) dirty.add(monthKey(noteDate(n))); }
async function flush() {
  persistLocal();
  if (!db || !uid || flushing) return; flushing = true;
  try {
    while (dirty.size) {
      const k = [...dirty][0]; dirty.delete(k);
      const list = (monthDocs()[k] || []).map(({ id, text, color, at, a, edited }) => ({ id, text, color, at, a, edited: edited || null }));
      await db.doc(`data/users/${uid}/m_${k}`).set({ notes: list, at: Date.now() });
    }
    if (deleted.size) await db.doc(`data/users/${uid}/meta`).set({ deleted: [...deleted].slice(-5000), at: Date.now() });
  } catch (e) {
    console.warn('save failed', e); retryDelay = Math.min(300000, retryDelay * 2); // back off: 30 s, 60 s … at most every 5 minutes
    if (retryDelay <= 60000) toast('Saved on this device. Online save will retry.');
    setTimeout(() => { flushing = false; flush(); }, retryDelay); return;
  }
  retryDelay = 15000; flushing = false;
}
function saveNote(note, isNew) {
  const i = notes.findIndex(n => n.id === note.id); if (i < 0) notes.push(note); else notes[i] = note;
  markDirty(note); flush(); refreshCounts();
}
async function connectDb() {
  try {
    const user = await use('user'); const d = await use('db'); if (!user || !d) return;
    const id = await user.id(); if (!id) return;
    const snap = await Promise.race([d.collection(`data/users/${id}`).get(), sleep(10000).then(() => null)]);
    if (!snap) return;
    if (snap.metadata && snap.metadata.fromCache) { db = d; uid = id; return; }
    const remote = new Map(); let remoteDeleted = [];
    for (const doc of snap.docs) { const v = doc.data(); if (doc.id === 'meta') remoteDeleted = v.deleted || []; else for (const n of v.notes || []) remote.set(n.id, n); }
    remoteDeleted.forEach(x => deleted.add(x));
    const merged = new Map(); for (const n of notes) merged.set(n.id, n);
    for (const [nid, n] of remote) { const l = merged.get(nid); if (!l || (n.edited || n.at) > (l.edited || l.at)) merged.set(nid, n); }
    const before = new Set(notes.map(n => n.id));
    notes = [...merged.values()].filter(n => !deleted.has(n.id));
    // anything written on this device while offline goes up now
    for (const n of notes) if (!n.sample && (!remote.has(n.id))) markDirty(n);
    db = d; uid = id; persistLocal(); await flush();
    if (notes.some(n => !before.has(n.id)) || notes.length !== before.size) { room.setNotes(yearNotes()); refreshCounts(); }
  } catch (e) { console.warn('db unavailable', e); }
}

/* ------------------------------------------------------------------ room */
let canvas = $('#stage');
const lowPower = (navigator.hardwareConcurrency || 8) <= 4 || (Math.min(screen.width, screen.height) < 500 && (navigator.deviceMemory || 4) < 4);
let room;
try { room = createRoom(canvas, { lowPower, reducedMotion: reduced(), preserveDrawingBuffer: !!window.__CJ_TEST }); }
catch (e) {
  // no WebGL here: keep the journal working with a flat jar instead of the 3D room
  console.warn('3D room unavailable', e);
  const ok = () => Promise.resolve();
  room = { resize() {}, pick: () => null, setNotes() {}, dropIn: ok, openLid: ok, closeLid: ok, liftOut: ok, putBack: ok, pourOut: ok, pourBack: ok, gust() {}, setPointer() {}, pan() {}, setReduced() {}, hold() {}, step() {}, stop() {},
    jarMouth: () => ({ x: innerWidth / 2, y: innerHeight * 0.55, size: 24 }), probe: () => ({}), quotes: [], time: 0, flat: true };
  canvas.replaceWith(el('div', { id: 'stage', style: 'position:fixed;inset:0;display:grid;place-items:center;background:#F6F5F1;text-align:center;padding:24px' },
    el('div', {}, el('div', { style: 'font:700 64px/1 var(--script);color:#2343A8', text: 'Creative Journal' }),
      el('p', { style: 'max-width:42ch;margin:14px auto 0;color:#4A5160;font-weight:600', text: 'This browser cannot show the 3D room (WebGL is turned off or unavailable). Your journal, insights and reviews still work.' }))));
}
window.addEventListener('resize', () => room.resize());
room.setNotes(yearNotes());
function setLoad(p, text) { $('#loadFill').style.setProperty('--fill', Math.round(p * 100) + '%'); if (text) $('#loadText').textContent = text; }
function refreshCounts() { const n = yearNotes().length; $('#jarLine').textContent = `Your ${thisYear} jar · ${n === 1 ? '1 note' : n + ' notes'} · ${weekLabel(new Date()).split(' · ')[0]}`; }
refreshCounts();

// pointer: hover highlight, click on objects, drag to pan, gentle parallax
let drag = null;
if (!room.flat) {
canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (drag) { const dx = e.clientX - drag.x; if (Math.abs(dx) > 6 || drag.moved) { drag.moved = true; room.pan(-dx * 4 / Math.max(320, canvas.clientWidth)); drag.x = e.clientX; hideHint(); } return; }
  if (e.pointerType === 'mouse') { room.setPointer((e.clientX / innerWidth - 0.5) * 2, (e.clientY / innerHeight - 0.5) * 2); canvas.classList.toggle('pointer', !!room.pick(e.clientX, e.clientY)); }
});
canvas.addEventListener('pointerup', e => {
  const d = drag; drag = null; if (!d || d.moved) return;
  const hit = room.pick(e.clientX, e.clientY); if (!hit) return;
  if (hit.action === 'new') openEditor();
  else if (hit.action === 'jar') openSheet('review');
  else if (hit.action === 'quote') showQuote(hit.text);
});
canvas.addEventListener('pointercancel', () => { drag = null; });
}
if (matchMedia('(pointer:coarse)').matches || innerWidth < 760) { $('#hint').hidden = false; setTimeout(hideHint, 6000); }
function hideHint() { $('#hint').style.opacity = 0; }

/* ------------------------------------------------------------------ quote overlay */
function showQuote(text) {
  const one = $('#one'); one.replaceChildren(el('div', { class: 'quote', tabindex: '-1' }, text)); one.hidden = false;
  one.firstChild.focus(); playRustle(0.15);
  one.onclick = () => { one.hidden = true; };
}

/* ------------------------------------------------------------------ the editor */
const editor = $('#editor'), paper = $('#paper'), ta = $('#noteText');
let ed = null; // { note, color, editing }
let liveTimer = 0;
function setSwatch(c, fromClick) {
  ed.color = c;
  document.querySelectorAll('.swatches button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.c === c)));
  $('#dropBtn').disabled = !(c && ta.value.trim());
  paper.style.setProperty('--paper', c ? PAPER[c] : '#FFFFFF'); // the paper takes the new colour with a soft fade
  if (fromClick) playRustle(0.1);
  if (ta.value.trim()) liveAnalysis();
}
const clamp01 = x => Math.max(0, Math.min(1, x));
document.querySelectorAll('.swatches button').forEach(b => b.addEventListener('click', () => setSwatch(b.dataset.c, true)));
$('.swatches').addEventListener('keydown', e => {
  const i = COLORS.indexOf(ed && ed.color); if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault(); const n = COLORS[(Math.max(0, i) + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 2)) % 3]; setSwatch(n, true); document.querySelector(`.swatches [data-c=${n}]`).focus();
});
ta.addEventListener('input', () => {
  $('#count').textContent = ta.value.length > 900 ? `${ta.value.length}/1200` : '';
  $('#dropBtn').disabled = !(ed && ed.color && ta.value.trim());
  LS.set('cj.draft', { text: ta.value, color: ed && ed.color });
  clearTimeout(liveTimer); liveTimer = setTimeout(liveAnalysis, 350);
});
async function liveAnalysis() {
  const text = ta.value.trim(), line = $('#aiLine'), sug = $('#suggest');
  if (tokensCount(text) < 3) { line.replaceChildren(); sug.replaceChildren(); return; }
  if (!analyzer) { line.replaceChildren(el('span', { class: 'src', text: 'The analyzer is still loading…' })); await loadAnalyzer().catch(() => {}); if (!analyzer) return; }
  const a = analyzer.analyze(text);
  line.replaceChildren(...a.cats.map(c => el('span', { class: 'tag', text: c.label })), el('span', { class: 'tag mood-' + a.mood, text: 'Mood: ' + MOOD_NAME[a.mood] }), el('span', { class: 'src', text: 'on-device AI' }));
  const s = a.mood === 'pos' ? 'green' : a.mood === 'neg' ? 'red' : 'yellow';
  if (ed && ed.color !== s) sug.replaceChildren(`Your words sound like ${s === 'yellow' ? 'an' : 'a'} `, el('button', { onclick: () => setSwatch(s, true), text: WEEK_NAME[s].toLowerCase() }));
  else sug.replaceChildren();
}
const tokensCount = t => (t.match(/[a-z0-9']+/gi) || []).length;

let edBusy = false;
async function openEditor(existing) {
  if (edBusy || !editor.hidden) return; edBusy = true;
  closeAllSheets();
  const draft = existing ? null : LS.get('cj.draft', null);
  ed = { note: existing || null, color: null, editing: !!existing };
  editor.style.height = ''; editor.style.top = ''; editor.scrollTop = 0;
  editor.hidden = false; $('#scrim').style.opacity = 1; $('#edTop').style.opacity = 1; $('#edActions').style.opacity = 1;
  $('#edTitle').textContent = existing ? 'Edit note · ' + weekLabel(noteDate(existing)) : weekLabel(new Date());
  $('#dropBtn').textContent = existing ? 'Save changes' : 'Drop in jar';
  ta.value = existing ? existing.text : (draft && draft.text) || ''; $('#aiLine').replaceChildren(); $('#suggest').replaceChildren(); $('#count').textContent = '';
  paper.style.setProperty('--paper', '#FFFFFF'); paper.style.transform = ''; paper.style.opacity = '';
  document.querySelectorAll('.swatches button').forEach(b => b.setAttribute('aria-checked', 'false'));
  paper.classList.remove('anim'); paper.classList.add('is-folded');
  const stage = paper.parentElement; stage.style.transition = 'none'; stage.style.transform = 'translateY(24px) scale(.94)'; stage.style.opacity = '0';
  void paper.offsetWidth;
  room.gust(); playRustle(0.3);
  // 1) the folded note pops up  2) the top flap unfolds  3) the bottom flap unfolds  4) writing space fades in
  stage.style.transition = reduced() ? 'none' : 'transform .4s cubic-bezier(.2,.7,.2,1), opacity .35s ease'; stage.style.transform = ''; stage.style.opacity = '1';
  await sleep(reduced() ? 0 : 340);
  paper.classList.add('anim', 'mid-fold'); paper.classList.remove('is-folded');
  await sleep(reduced() ? 0 : 780);
  paper.classList.remove('mid-fold');
  if (existing) setSwatch(existing.color); else if (draft && draft.color) setSwatch(draft.color);
  ta.focus({ preventScroll: true }); edBusy = false;
  if (ta.value.trim()) liveAnalysis();
}
async function closeEditor() {
  if (edBusy) return; edBusy = true;
  const stage = paper.parentElement;
  paper.classList.add('anim', 'is-folded');
  await sleep(reduced() ? 0 : 560);
  stage.style.transition = 'transform .3s ease-in, opacity .3s ease-in'; stage.style.transform = 'translateY(20px) scale(.94)'; stage.style.opacity = '0'; $('#scrim').style.opacity = 0;
  await sleep(reduced() ? 0 : 320);
  editor.hidden = true; stage.style.transform = ''; stage.style.opacity = ''; edBusy = false; ed = null;
  $('#newBtn').focus({ preventScroll: true });
}
$('#cancelEd').addEventListener('click', () => { LS.set('cj.draft', { text: ta.value, color: ed && ed.color }); closeEditor(); });
$('#scrim').addEventListener('click', () => { LS.set('cj.draft', { text: ta.value, color: ed && ed.color }); closeEditor(); });
$('#dropBtn').addEventListener('click', () => submitNote());
ta.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !$('#dropBtn').disabled) submitNote(); });

async function submitNote() {
  if (edBusy || !ed || !ed.color || !ta.value.trim()) return; edBusy = true;
  const text = ta.value.trim().slice(0, 1200);
  if (ed.editing) {
    const n = Object.assign({}, ed.note, { text, color: ed.color, edited: Date.now() });
    await analyze(n); saveNote(n, false); room.setNotes(yearNotes());
    LS.set('cj.draft', null); edBusy = false; await closeEditor(); toast('Note updated'); if (!$('#spread').hidden) reopenSpread(); return;
  }
  const note = { id: newId(), text, color: ed.color, at: Date.now() };
  const aPromise = analyze(note);
  await foldAndFly(note);
  await aPromise.catch(() => { note.a = null; });
  if (note.a) saveNote(note, false);
  LS.set('cj.draft', null);
  edBusy = false; ed = null;
  const n = yearNotes().length; toast(n === 1 ? 'Your first note is in the jar' : `Note added · ${n} notes in the ${thisYear} jar`);
}

// the note folds up, flies across the room and drops into the jar
async function foldAndFly(note) {
  const stage = paper.parentElement, R = reduced();
  $('#edTop').style.opacity = 0; $('#edActions').style.opacity = 0; $('#aiLine').replaceChildren();
  paper.classList.add('anim', 'mid-fold', 'is-folded'); playRustle(0.3);
  const lidOpen = room.openLid();
  await sleep(R ? 0 : 780);
  paper.classList.remove('mid-fold');
  // replace the DOM note with a small folded "flyer" and fly it to the jar mouth
  const pr = paper.getBoundingClientRect(); const h3 = pr.height / 3;
  const fly = el('div', { class: 'flyer' }); fly.style.background = PAPER[note.color];
  fly.style.width = pr.width + 'px'; fly.style.height = h3 + 'px';
  fly.style.transform = `translate(${pr.left}px, ${pr.top + h3}px)`;
  document.body.append(fly); stage.style.opacity = '0';
  $('#scrim').style.opacity = 0;
  await lidOpen;
  const start = { x: pr.left + pr.width / 2, y: pr.top + pr.height / 2 }, end = room.jarMouth();
  const ctrl = { x: (start.x + end.x) / 2, y: Math.min(start.y, end.y) - Math.max(60, innerHeight * 0.08) };
  const dur = R ? 1 : 1000, t0 = performance.now(), tilt = end.x < start.x ? -14 : 14;
  await new Promise(res => { const step = now => {
    const t = Math.min(1, (now - t0) / dur), k = ease.inOut(t), u = 1 - k;
    const x = u * u * start.x + 2 * u * k * ctrl.x + k * k * end.x, y = u * u * start.y + 2 * u * k * ctrl.y + k * k * end.y;
    const w = pr.width + (end.size - pr.width) * ease.out(t), hh = h3 + (end.size * 0.75 - h3) * ease.out(t);
    fly.style.width = w + 'px'; fly.style.height = hh + 'px';
    fly.style.transform = `translate(${x - w / 2}px, ${y - hh / 2}px) rotate(${Math.sin(k * Math.PI) * tilt}deg)`;
    fly.style.boxShadow = `0 ${8 + 14 * Math.sin(k * Math.PI)}px ${18 + 20 * Math.sin(k * Math.PI)}px rgba(0,0,0,${0.22 - 0.1 * k})`;
    fly.style.opacity = t > 0.93 ? String((1 - t) / 0.07) : '1';
    if (t < 1) requestAnimationFrame(step); else res(); }; requestAnimationFrame(step); });
  fly.remove(); editor.hidden = true; stage.style.opacity = ''; paper.classList.remove('is-folded', 'anim');
  saveNote(note, true);
  const dropping = room.dropIn(note, yearNotes());
  setTimeout(playPlink, R ? 0 : 420);
  await dropping; await room.closeLid();
  $('#newBtn').focus({ preventScroll: true });
}
$('#newBtn').addEventListener('click', () => openEditor());
if (window.visualViewport) {
  const vv = window.visualViewport;
  const fit = () => { if (editor.hidden) return; editor.style.height = vv.height + 'px'; editor.style.top = vv.offsetTop + 'px'; };
  vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
  ta.addEventListener('focus', () => setTimeout(() => { fit(); paper.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); }, 300));
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (!$('#one').hidden) { $('#one').hidden = true; return; } if (!editor.hidden) { LS.set('cj.draft', { text: ta.value, color: ed && ed.color }); closeEditor(); return; } if (!$('#mind').hidden) { closeMind(); return; } if (!$('#spread').hidden) { closeSpread(); return; } closeAllSheets(); }
  if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey && document.activeElement === document.body && editor.hidden) { e.preventDefault(); openEditor(); }
});

// keep Tab inside whichever dialog is open
document.addEventListener('keydown', e => {
  if (e.key !== 'Tab') return;
  const box = ['#one', '#editor', '#mind', '#spread'].map(q => $(q)).find(x => !x.hidden) || [...document.querySelectorAll('.sheet')].find(x => !x.hidden && !x.classList.contains('off'));
  if (!box) return;
  const f = [...box.querySelectorAll('button, textarea, input, [tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && x.offsetParent !== null);
  if (!f.length) return; const first = f[0], last = f[f.length - 1];
  if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

/* ------------------------------------------------------------------ sheets */
const SHEETS = { insights: renderInsights, review: renderReview, settings: renderSettings };
let lastFocus = null;
function openSheet(id) {
  closeAllSheets(id); const s = $('#' + id); lastFocus = document.activeElement;
  SHEETS[id](); s.hidden = false; void s.offsetWidth; s.classList.remove('off'); s.querySelector('.x').focus({ preventScroll: true });
}
function closeSheet(s) { if (s.hidden) return; s.classList.add('off'); setTimeout(() => { if (s.classList.contains('off')) s.hidden = true; }, 450); }
function closeAllSheets(except) { document.querySelectorAll('.sheet').forEach(s => { if (s.id !== except) closeSheet(s); }); }
document.querySelectorAll('.sheet [data-close]').forEach(b => b.addEventListener('click', () => { closeSheet(b.closest('.sheet')); if (lastFocus) lastFocus.focus({ preventScroll: true }); }));
$('#btnInsights').addEventListener('click', () => openSheet('insights'));
$('#btnReview').addEventListener('click', () => openSheet('review'));
$('#btnSettings').addEventListener('click', () => openSheet('settings'));
$('#btnMind').addEventListener('click', () => openMind());

/* ------------------------------------------------------------------ insights (the AI analyzer's results) */
const ins = { mode: 'month', month: new Date().getMonth(), year: thisYear, reflection: '' };
function periodNotes() { return notes.filter(n => { const d = noteDate(n); return d.getFullYear() === ins.year && (ins.mode === 'year' || d.getMonth() === ins.month); }).sort((a, b) => a.at - b.at); }
function weekColour(list) { // majority colour of the week, ties go to the latest note
  const c = { red: 0, yellow: 0, green: 0 }; list.forEach(n => c[n.color]++); const max = Math.max(...Object.values(c)); const tied = COLORS.filter(k => c[k] === max);
  return tied.length === 1 ? tied[0] : list.slice().reverse().find(n => tied.includes(n.color)).color;
}
const STOPS = new Set('the and for with this that have has was were will want plan need next week today going gonna really just more some from into about then also very much get got'.split(' '));
const contentWords = s => new Set((s.toLowerCase().match(/[a-z0-9]+/g) || []).filter(w => w.length > 2 && !STOPS.has(w)));
function goalStatus(list) { // a goal counts as followed up when a later win talks about the same thing
  const out = [];
  list.forEach((n, i) => { for (const g of (n.a && n.a.goals) || []) {
    const gw = contentWords(g); let hit = null;
    for (const m of list.slice(i + 1)) { for (const w of (m.a && m.a.wins) || []) { const ww = contentWords(w); let shared = 0; gw.forEach(x => { if (ww.has(x)) shared++; }); if (shared >= 2 || (shared >= 1 && gw.size <= 3)) { hit = m; break; } } if (hit) break; }
    out.push({ text: g, at: n.at, done: hit }); } });
  return out;
}
function renderInsights(target) {
  const body = target || $('#insBody'); const list = periodNotes(); const all = yearNotes(ins.year);
  const head = el('div', { class: 'period' },
    el('div', { class: 'seg', role: 'group', 'aria-label': 'Period' }, ...[['month', 'Month'], ['year', 'Year']].map(([k, n]) => el('button', { 'aria-pressed': String(ins.mode === k), text: n, onclick: () => { ins.mode = k; ins.reflection = ''; renderInsights(); } }))),
    el('div', { class: 'stepper' }, el('button', { 'aria-label': 'Previous', text: '‹', onclick: () => { if (ins.mode === 'year') ins.year--; else if (--ins.month < 0) { ins.month = 11; ins.year--; } ins.reflection = ''; renderInsights(); } }),
      el('b', { text: ins.mode === 'year' ? String(ins.year) : `${MONTHS_LONG[ins.month]} ${ins.year}` }),
      el('button', { 'aria-label': 'Next', text: '›', onclick: () => { if (ins.mode === 'year') ins.year++; else if (++ins.month > 11) { ins.month = 0; ins.year++; } ins.reflection = ''; renderInsights(); } })));
  const analysed = list.filter(n => n.a);
  const wins = analysed.flatMap(n => (n.a.wins || []).map(t => ({ t, n }))), goals = goalStatus(analysed);
  const weeksWritten = new Set(list.map(n => isoWeek(noteDate(n)).key)).size;
  const stats = el('div', { class: 'stats' }, ...[[list.length, 'notes'], [weeksWritten, 'weeks written'], [wins.length, 'wins'], [goals.filter(g => g.done).length + '/' + goals.length, 'goals done']].map(([v, l]) => el('div', { class: 'stat' }, el('b', { text: String(v) }), el('span', { text: l }))));
  const kids = target ? [stats] : [head, stats];
  if (!list.length) { kids.push(el('p', { class: 'muted', text: ins.mode === 'year' ? 'No notes in this year yet.' : 'No notes in this month yet. Your insights appear as soon as a note is in the jar.' })); body.replaceChildren(...kids); return; }

  // week colours: each week takes the colour of its notes
  const byWeek = {}; all.forEach(n => { (byWeek[isoWeek(noteDate(n)).key] ||= []).push(n); });
  const nowKey = isoWeek(new Date()).key; let weekCells = [];
  if (ins.mode === 'year') { for (let w = 1; w <= weeksInYear(ins.year); w++) { const k = `${ins.year}-W${String(w).padStart(2, '0')}`; weekCells.push([k, `Week ${w}`]); } }
  else { const seen = new Set(); for (let d = new Date(ins.year, ins.month, 1); d.getMonth() === ins.month; d.setDate(d.getDate() + 1)) { const w = isoWeek(d); if (!seen.has(w.key)) { seen.add(w.key); weekCells.push([w.key, weekLabel(new Date(d))]); } } }
  const counts = { red: 0, yellow: 0, green: 0 };
  const cells = weekCells.map(([k, label]) => { const l = byWeek[k]; const c = l ? weekColour(l) : ''; if (c) counts[c]++; return el('i', { class: (c || '') + (k === nowKey ? ' now' : ''), title: label + (c ? ' · ' + WEEK_NAME[c] + ` (${l.length} note${l.length > 1 ? 's' : ''})` : ' · no note'), role: 'img', 'aria-label': label + (c ? ': ' + WEEK_NAME[c] : ': no note') }); });
  kids.push(el('h3', { text: 'Your weeks' }), el('div', { class: 'weeks', style: ins.mode === 'month' ? 'grid-template-columns:repeat(6,minmax(0,40px))' : '' }, ...cells),
    el('div', { class: 'legend' }, ...COLORS.map(c => el('span', {}, el('i', { style: `background:var(--${c})` }), `${WEEK_NAME[c]} ${counts[c]}`)), el('span', {}, el('i', { style: 'background:var(--surface2);border:1px solid var(--line)' }), 'No note')));

  // life areas
  const catCount = {}; analysed.forEach(n => n.a.cats.forEach(c => { if (c.id !== 'general') catCount[c.id] = (catCount[c.id] || 0) + 1; }));
  const catRows = Object.entries(catCount).sort((a, b) => b[1] - a[1]); const maxC = Math.max(1, ...catRows.map(r => r[1]));
  kids.push(el('h3', { text: 'What your notes are about' }), el('div', { class: 'bars' }, ...catRows.map(([id, n]) => el('div', { class: 'barrow' }, el('span', { text: (analyzer && analyzer.categories[id]) || id }), el('div', { class: 'track' }, el('div', { class: 'fill', style: `width:${n / maxC * 100}%` })), el('span', { class: 'n', text: String(n) })))));

  // mood over the year
  if (ins.mode === 'year') {
    const cols = MONTHS.map((m, i) => { const l = analysed.filter(n => noteDate(n).getMonth() === i); const v = l.length ? l.reduce((a, n) => a + n.a.moodScore, 0) / l.length : null;
      return el('div', { class: 'moodcol', title: v == null ? `${m}: no notes` : `${m}: mood ${v.toFixed(2)}` }, v == null ? null : el('i', { class: v >= 0 ? 'p' : 'n', style: `height:${Math.max(3, Math.abs(v) * 50)}%` }), el('span', { text: m[0] })); });
    kids.push(el('h3', { text: 'Mood by month' }), el('div', { class: 'moodchart', role: 'img', 'aria-label': 'Average mood per month, green above the line is positive, red below is heavy' }, ...cols), el('div', { style: 'height:24px' }));
  } else {
    const m = analysed.reduce((a, n) => a + n.a.moodScore, 0) / Math.max(1, analysed.length);
    kids.push(el('h3', { text: 'Mood this month' }), el('p', {}, el('b', { text: m > 0.2 ? 'Mostly positive' : m < -0.2 ? 'Mostly heavy' : 'Mixed and steady' }), el('span', { class: 'muted', text: ` (average ${m.toFixed(2)} on a scale from −1 to +1)` })));
  }
  // progress
  const li = (t, at, cls, extra) => el('li', { class: cls || '' }, t, el('small', { text: fmtDay(new Date(at)) + (extra ? ' · ' + extra : '') }));
  kids.push(el('h3', { text: 'Wins' }), wins.length ? el('ul', { class: 'list' }, ...wins.slice(-8).reverse().map(w => li(w.t, w.n.at))) : el('p', { class: 'muted', text: 'No wins spotted yet in this period.' }));
  kids.push(el('h3', { text: 'Goals you set' }), goals.length ? el('ul', { class: 'list' }, ...goals.slice(-8).reverse().map(g => li(g.text, g.at, g.done ? 'done' : 'open', g.done ? 'followed up on ' + fmtDay(new Date(g.done.at)) : 'still open'))) : el('p', { class: 'muted', text: 'No goals spotted yet. Try writing "next week I want to…".' }));
  const strugCats = {}; analysed.forEach(n => (n.a.struggles || []).forEach(() => n.a.cats.forEach(c => { strugCats[c.id] = (strugCats[c.id] || 0) + 1; })));
  const topStr = Object.entries(strugCats).sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (topStr.length) kids.push(el('h3', { text: 'Where the hard moments came from' }), el('p', { text: topStr.map(([id, n]) => `${(analyzer && analyzer.categories[id]) || id} (${n})`).join(' · ') }));
  const grat = analysed.flatMap(n => (n.a.gratitude || []).map(t => ({ t, n })));
  if (grat.length) kids.push(el('h3', { text: 'Grateful for' }), el('ul', { class: 'list' }, ...grat.slice(-5).reverse().map(g => li(g.t, g.n.at))));
  // Claude reflection (optional)
  if (sample) {
    const out = el('div', { class: 'reflect', 'aria-live': 'polite', text: ins.reflection || 'Ask Claude for an honest, specific reflection on this ' + ins.mode + '. Your notes for this period are sent to Claude.' });
    const btn = el('button', { class: 'btn primary', text: 'Write a reflection with Claude', onclick: () => reflect(list, out, btn) });
    kids.push(el('h3', { text: 'Reflection with Claude' }), out, el('div', { class: 'row', style: 'margin-top:10px' }, btn));
  }
  const srcLocal = analysed.filter(n => n.a.source !== 'claude').length;
  kids.push(el('p', { class: 'note-foot', text: `${srcLocal} of ${analysed.length} notes were read by the on-device model (Creative Journal analyzer ${analyzer ? 'v' + analyzer.version : ''}); the rest by Claude. On a test set of 128 sentences the model chose the right life area 91% of the time and the right mood 84% of the time, so treat these as helpful guesses, not facts.` }));
  body.replaceChildren(...kids);
}
async function reflect(list, out, btn) {
  if (!sample) return; btn.disabled = true; out.textContent = 'Thinking…';
  const txt = list.map(n => `[${fmtDay(noteDate(n))} · ${WEEK_NAME[n.color]}] ${n.text}`).join('\n').slice(0, 9000);
  const prompt = `These are a student's private weekly journal notes for ${ins.mode === 'year' ? 'the year ' + ins.year : MONTHS_LONG[ins.month] + ' ' + ins.year}. Each note is marked as a tough, okay or great week.
Write a reflection of 120 to 180 words in plain text (no markdown, no lists): what actually happened, real progress with specific examples from the notes, patterns that repeat (good and bad), and one or two concrete things to try next. Be honest and specific. No flattery, no generic motivation, no diagnosis.
Notes:
${txt}`;
  try { const r = await sample(prompt, { modelTier: 'default', onText: ({ text }) => { out.textContent = text; } }); ins.reflection = r.text; out.textContent = r.text; }
  catch (e) { out.textContent = e && e.code === 'rate_limited' ? 'Claude is busy right now. Try again in a minute.' : 'Claude could not answer here. Your on-device insights above still work.'; }
  btn.disabled = false;
}

/* ------------------------------------------------------------------ review: months, the spread of notes, the year ritual */
function renderReview() {
  const body = $('#revBody'); const all = yearNotes();
  const grid = el('div', { class: 'months' }, ...MONTHS.map((m, i) => { const l = all.filter(n => noteDate(n).getMonth() === i);
    return el('button', { disabled: !l.length, onclick: () => openMonth(i), 'aria-label': `${MONTHS_LONG[i]}: ${l.length} notes` }, el('span', {}, m, el('small', { text: ` · ${l.length}` })), el('span', { class: 'dots' }, ...l.slice(0, 8).map(n => el('i', { style: `background:var(--${n.color})` })))); }));
  body.replaceChildren(
    el('h3', { text: 'Monthly review' }), el('p', { class: 'muted small', text: 'Pick a month. Its notes float out of the jar so you can read them again.' }), grid,
    el('h3', { text: 'Year review' }), el('p', { class: 'muted small', text: 'Tip the whole jar onto the desk and read your year. Nothing is deleted: the notes go back in when you close it, and a new jar starts on January 1.' }),
    el('button', { class: 'bigbtn', disabled: !all.length, text: `Empty the ${thisYear} jar`, onclick: () => openYear() }));
}
let spreadState = null;
function cardFor(n, i) {
  const d = noteDate(n);
  const c = el('button', { class: `card ${n.color}${n.sample ? ' sample' : ''}`, style: `--r:${((i * 37) % 7 - 3) * 0.7}deg`, onclick: () => showNote(n), 'aria-label': `Note from ${fmtDay(d)}, ${WEEK_NAME[n.color]}` },
    el('span', { class: 'd', text: `${fmtDay(d)} · ${WEEK_NAME[n.color]}` }), el('span', { class: 't', text: n.text }),
    el('span', { class: 'c' }, ...((n.a && n.a.cats) || []).slice(0, 2).map(x => el('span', { text: x.label }))));
  return c;
}
async function animateCardsIn(cards) {
  if (reduced()) return; const m = room.jarMouth();
  cards.forEach((c, i) => { const r = c.getBoundingClientRect(); const dx = m.x - (r.left + r.width / 2), dy = m.y - (r.top + r.height / 2);
    c.animate([{ transform: `translate(${dx}px,${dy}px) scale(.12)`, opacity: 0 }, { opacity: 1, offset: 0.35 }, { transform: 'none', opacity: 1 }], { duration: 650, delay: Math.min(900, i * 50), easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' }); });
}
async function animateCardsOut() {
  const cards = [...$('#spGrid').querySelectorAll('.card')]; if (reduced() || !cards.length) return; const m = room.jarMouth();
  await Promise.all(cards.map((c, i) => { const r = c.getBoundingClientRect(); const dx = m.x - (r.left + r.width / 2), dy = m.y - (r.top + r.height / 2);
    return c.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px,${dy}px) scale(.12)`, opacity: 0 }], { duration: 520, delay: Math.min(500, i * 25), easing: 'cubic-bezier(.4,0,.8,.4)', fill: 'forwards' }).finished; }));
}
async function openMonth(mi) {
  closeAllSheets(); const list = yearNotes().filter(n => noteDate(n).getMonth() === mi); if (!list.length) return;
  spreadState = { kind: 'month', mi, ids: list.map(n => n.id) };
  room.gust(); await room.openLid(); playRustle(0.4);
  room.liftOut(spreadState.ids);
  await sleep(reduced() ? 0 : 350);
  $('#spTitle').textContent = `${MONTHS_LONG[mi]} ${thisYear}`;
  const c = { red: 0, yellow: 0, green: 0 }; list.forEach(n => c[n.color]++);
  $('#spSub').textContent = `${list.length} note${list.length > 1 ? 's' : ''} · ${c.green} great, ${c.yellow} okay, ${c.red} tough`;
  const cards = list.map(cardFor); $('#spGrid').replaceChildren(...cards); $('#spread').hidden = false; $('#spClose').focus({ preventScroll: true });
  animateCardsIn(cards);
}
async function openYear() {
  closeAllSheets(); const list = yearNotes(); if (!list.length) return;
  spreadState = { kind: 'year', ids: list.map(n => n.id) };
  room.gust(); playRustle(0.6);
  await room.pourOut();
  $('#spTitle').textContent = `Your ${thisYear}`;
  const c = { red: 0, yellow: 0, green: 0 }; list.forEach(n => c[n.color]++);
  $('#spSub').textContent = `${list.length} notes · ${new Set(list.map(n => isoWeek(noteDate(n)).key)).size} weeks written · ${c.green} great, ${c.yellow} okay, ${c.red} tough`;
  const sum = el('div', { class: 'yearsum' }); ins.mode = 'year'; ins.year = thisYear; ins.reflection = '';
  renderInsights(sum); // the insights view doubles as the year summary
  const kids = [sum];
  MONTHS.forEach((m, i) => { const l = list.filter(n => noteDate(n).getMonth() === i); if (!l.length) return; kids.push(el('h4', { text: MONTHS_LONG[i] }), ...l.map(cardFor)); });
  $('#spGrid').replaceChildren(...kids); $('#spread').hidden = false; $('#spClose').focus({ preventScroll: true });
  animateCardsIn([...$('#spGrid').querySelectorAll('.card')].slice(0, 30));
}
async function closeSpread() {
  if (!spreadState) { $('#spread').hidden = true; return; }
  const st = spreadState; spreadState = null;
  await animateCardsOut(); $('#spread').hidden = true; playRustle(0.4);
  if (st.kind === 'year') await room.pourBack(yearNotes());
  else { const ids = st.ids.filter(id => notes.some(n => n.id === id)); room.setNotes(yearNotes(), {}); await room.putBack(ids, yearNotes()); await room.closeLid(); }
  room.setNotes(yearNotes());
}
function reopenSpread() { if (!spreadState) return; const st = spreadState; const list = st.kind === 'year' ? yearNotes() : yearNotes().filter(n => noteDate(n).getMonth() === st.mi);
  const grid = $('#spGrid'); if (st.kind === 'month') grid.replaceChildren(...list.map(cardFor)); else { [...grid.querySelectorAll('.card')].forEach(c => c.remove()); const by = {}; list.forEach(n => (by[noteDate(n).getMonth()] ||= []).push(n)); grid.querySelectorAll('h4').forEach(h => { const i = MONTHS_LONG.indexOf(h.textContent); let after = h; (by[i] || []).forEach((n, k) => { const c = cardFor(n, k); after.after(c); after = c; }); }); } }
$('#spClose').addEventListener('click', closeSpread);

function showNote(n) {
  const one = $('#one'); const d = noteDate(n); const a = n.a || {};
  const sec = (title, arr) => arr && arr.length ? [el('div', { class: 'meta', style: 'margin-top:8px', text: title }), el('ul', {}, ...arr.map(t => el('li', { text: t })))] : [];
  const big = el('div', { class: `big ${n.color}`, tabindex: '-1' },
    el('div', { class: 'meta', text: `${weekLabel(d)} · ${WEEK_NAME[n.color]}${n.sample ? ' · sample note' : ''}` }),
    el('p', { text: n.text }),
    el('div', { class: 'row' }, ...(a.cats || []).map(c => el('span', { class: 'tag', text: c.label })), a.mood ? el('span', { class: 'tag mood-' + a.mood, text: 'Mood: ' + MOOD_NAME[a.mood] }) : null),
    ...sec('Wins', a.wins), ...sec('Goals', a.goals), ...sec('Struggles', a.struggles), ...sec('Grateful for', a.gratitude),
    el('div', { class: 'meta', style: 'margin-top:8px;font-weight:700', text: a.source === 'claude' ? 'Read by Claude' : 'Read by the on-device model' }),
    el('div', { class: 'row' }, el('button', { class: 'btn plain', text: 'Close', onclick: () => { one.hidden = true; } }), el('button', { class: 'btn plain', text: 'Edit', onclick: () => { one.hidden = true; openEditor(n); } }), el('button', { class: 'btn plain', text: 'Delete', onclick: () => { one.hidden = true; deleteNote(n); } })));
  one.replaceChildren(big); one.hidden = false; big.focus();
  one.onclick = e => { if (e.target === one) one.hidden = true; };
}
function deleteNote(n) {
  notes = notes.filter(x => x.id !== n.id); if (!n.sample) deleted.add(n.id); markDirty(n); flush(); refreshCounts();
  if (spreadState) { spreadState.ids = spreadState.ids.filter(id => id !== n.id); reopenSpread(); } else room.setNotes(yearNotes());
  toast('Note deleted', { label: 'Undo', run: () => { deleted.delete(n.id); notes.push(n); markDirty(n); flush(); refreshCounts(); if (spreadState) { spreadState.ids.push(n.id); reopenSpread(); } else room.setNotes(yearNotes()); } }, 7000);
}

/* ------------------------------------------------------------------ settings */
function renderSettings() {
  const body = $('#setBody');
  const radio = (val, title, sub, disabled) => el('label', { class: 'radio' }, el('input', { type: 'radio', name: 'an', value: val, checked: settings.analyzer === val, disabled, onchange: () => { settings.analyzer = val; saveSettings(); toast(val === 'claude' ? 'New notes will also be read by Claude' : 'Notes are read on this device only'); } }), el('span', {}, el('b', { text: title }), el('span', { class: 'muted small', text: sub })));
  const tog = (label, key, on) => el('label', { class: 'toggle' }, el('span', { text: label }), el('input', { type: 'checkbox', checked: on, onchange: e => { settings[key] = e.target.checked; saveSettings(); if (key === 'reduce') room.setReduced(reduced()); } }));
  const paste = el('textarea', { class: 'paste', id: 'restoreBox', placeholder: 'Paste a backup here to restore it', 'aria-label': 'Backup to restore' });
  const hasSample = notes.some(n => n.sample);
  body.replaceChildren(
    el('h3', { text: 'Who reads your notes' }),
    radio('local', 'On-device model', 'Built for this app and runs in your browser. Nothing leaves your device for analysis.'),
    radio('claude', 'Claude, with the on-device model as backup', sample ? 'Sharper reading of each note. The note text is sent to Claude.' : 'Shows up when this page is opened on claude.ai.', !sample),
    el('h3', { text: 'Feel' }), tog('Sounds (paper and glass)', 'sound', settings.sound), tog('Reduce motion', 'reduce', reduced()),
    el('h3', { text: 'Your data' }),
    el('p', { class: 'muted small', text: db ? 'Notes are saved to your private storage on claude.ai and in this browser.' : 'Notes are saved in this browser. Open the page on claude.ai while signed in to also keep them online.' }),
    el('div', { class: 'row' }, el('button', { class: 'btn plain', text: 'Copy backup', onclick: copyBackup }), el('button', { class: 'btn plain', text: hasSample ? 'Remove sample notes' : 'Add sample notes', onclick: () => { hasSample ? removeSamples() : addSamples(); renderSettings(); } })),
    el('div', { style: 'margin-top:10px' }, paste), el('div', { class: 'row', style: 'margin-top:8px' }, el('button', { class: 'btn plain', text: 'Restore backup', onclick: () => restore(paste.value) })),
    el('h3', { text: 'About' }),
    el('p', { class: 'small muted', text: `Analyzer: ${analyzer ? 'Creative Journal analyzer v' + analyzer.version : 'loading'} · 8 life areas, mood, and win / goal / struggle / gratitude detection. Code: github.com/LakshanGA-DEV/Creative-journal` }));
}
async function copyBackup() {
  const data = JSON.stringify({ app: 'creative-journal', v: 1, notes: notes.filter(n => !n.sample) });
  try { await navigator.clipboard.writeText(data); toast('Backup copied. Paste it somewhere safe.'); } catch (e) { const b = $('#restoreBox'); b.value = data; b.select(); toast('Copy blocked here: the backup is in the box below, select and copy it.'); }
}
async function restore(txt) {
  try { const v = JSON.parse(txt); if (!v || v.app !== 'creative-journal' || !Array.isArray(v.notes)) throw 0; let added = 0;
    for (const n of v.notes) { if (!n || typeof n.text !== 'string' || !COLORS.includes(n.color) || typeof n.at !== 'number' || typeof n.id !== 'string') continue; if (notes.some(x => x.id === n.id)) continue; if (!n.a) await analyze(n); notes.push(n); deleted.delete(n.id); markDirty(n); added++; }
    flush(); room.setNotes(yearNotes()); refreshCounts(); toast(`${added} notes restored`); } catch (e) { toast('That does not look like a Creative Journal backup'); }
}
const SAMPLE = [
  [0, 9, 'green', 'Finished the linear algebra unit and solved every eigenvalue problem without help. Next week I want to start probability.'],
  [0, 23, 'yellow', 'Okay week. Gym three times but I wasted too many evenings on reels.'],
  [1, 6, 'red', 'Internal exam went badly, I blanked on normalization. Felt low and argued with my roommate.'],
  [1, 20, 'green', 'Pushed the first version of my chess app to GitHub and my student solved twenty puzzles on it. Grateful to my friend for testing it.'],
  [2, 14, 'yellow', 'Ran 5 km for the first time. Studies were slow, I keep postponing the ML assignment.'],
  [3, 4, 'green', 'Won the district chess tournament! Next I want to analyse my lost games properly.'],
  [3, 25, 'red', 'Burnt out this week. Slept at 3am most nights and skipped the gym.'],
  [5, 12, 'green', 'Our team got selected for the RIDE competition. Long call with my parents, felt really supported.'],
  [6, 8, 'yellow', 'Learned the maths behind attention. Want to sleep before 11 every night this month.'],
  [7, 19, 'green', 'Slept before 11 every night this week and my focus was much better. Finished the transformer notes.'],
  [8, 2, 'yellow', 'Busy week with internals. Kept my phone outside the room while studying, that helped.'],
  [9, 21, 'red', 'Rejected from the internship I wanted. Frustrated, but talking to my senior helped.'],
  [10, 10, 'green', 'Professor agreed to guide me on a research paper. Plan to email two more professors about internships.'],
  [11, 1, 'green', 'Emailed two professors about research internships and one replied. Hit a new deadlift PR too.']
];
async function addSamples() {
  await loadAnalyzer();
  for (const [m, d, color, text] of SAMPLE) { const at = new Date(thisYear, m, d, 20, 0).getTime(); if (at > Date.now()) continue; const n = { id: 'sample-' + m + '-' + d, text, color, at, sample: true }; if (notes.some(x => x.id === n.id)) continue; n.a = analyzer.analyze(text); notes.push(n); }
  persistLocal(); room.setNotes(yearNotes()); refreshCounts(); toast('Sample notes added (saved on this device only)');
}
function removeSamples() { notes = notes.filter(n => !n.sample); persistLocal(); room.setNotes(yearNotes()); refreshCounts(); toast('Sample notes removed'); }

/* ------------------------------------------------------------------ mindscape */
let mind = null;
async function openMind() {
  closeAllSheets(); $('#mind').hidden = false; room.hold(true);
  const list = yearNotes().filter(n => n.a);
  $('#mindEmpty').hidden = list.length > 0;
  if (!mind) { try { const mod = await import('./mindscape.js'); mind = mod.createMindscape($('#mindCanvas'), $('#mindLabels'), { onSelect: n => showMindCard(n), reduced }); } catch (e) { closeMind(); toast('The Mindscape view needs WebGL, which this browser does not offer.'); return; } }
  mind.open(list, analyzer ? analyzer.categories : {});
  $('#mindClose').focus({ preventScroll: true });
}
function closeMind() { $('#mind').hidden = true; if (mind) mind.close(); room.hold(false); $('#mindCard').replaceChildren(); $('#mindStoryLine').hidden = true; }
function showMindCard(n) { const c = $('#mindCard'); if (!n) { c.replaceChildren(); return; } c.replaceChildren(el('div', { class: `card2 ${n.color}` }, el('b', { text: `${fmtDay(noteDate(n))} · ${WEEK_NAME[n.color]}` }), el('p', { text: n.text }))); }
$('#mindClose').addEventListener('click', closeMind);
$('#mindReplay').addEventListener('click', () => mind && mind.rebuild());
$('#mindStory').addEventListener('click', () => mind && mind.story(line => { const s = $('#mindStoryLine'); s.hidden = !line; s.textContent = line || ''; }));

/* ------------------------------------------------------------------ keep an unsent draft across page updates */
const hot = window.claude && window.claude.hot;
if (hot) { try { hot.snapshot(() => ({ open: !editor.hidden && !!ed && !ed.editing, text: ta.value, color: ed && ed.color })); hot.ready(d => { if (d && d.open) { LS.set('cj.draft', { text: d.text, color: d.color }); openEditor(); } }); } catch (e) {} }

/* ------------------------------------------------------------------ start */
(async () => {
  setLoad(0.15, 'Setting up your room…');
  const fontsReady = document.fonts ? Promise.race([document.fonts.load('700 40px Caveat'), sleep(2500)]) : Promise.resolve();
  await fontsReady; room.setNotes(yearNotes()); // redraw the tag in the right font
  setLoad(0.3, 'Waking up the analyzer…');
  try { await Promise.race([loadAnalyzer(), sleep(8000)]); } catch (e) { console.warn(e); }
  setLoad(1, 'Ready'); const L = $('#loading'); L.style.opacity = 0; setTimeout(() => L.remove(), 700);
  // analyse any notes that arrived without an analysis (old backups, other devices)
  if (analyzer) { let changed = false; for (const n of notes) if (!n.a) { n.a = analyzer.analyze(n.text); markDirty(n); changed = true; } if (changed) flush(); }
  use('sample').then(s => { sample = s; }).catch(() => {});
  connectDb();
  window.__cj = { room, get notes() { return notes; }, openEditor, submitNote, openMonth, openYear, closeSpread, openMind, closeMind, addSamples, removeSamples, openSheet, analyze: t => analyzer && analyzer.analyze(t), setSwatch: c => setSwatch(c, false) };
})();
