// Mindscape view: the year's notes as a 3D idea map that assembles itself (inspired by Mindscape Studio).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PAPER, ease, hashStr } from './scene.js';

const CAT_COLORS = { study: '#7C9BFF', projects: '#4FC3F7', career: '#B79CFF', health: '#6BD6A0', hobbies: '#FFB74D', people: '#FF8A80', mind: '#F48FB1', habits: '#FFD54F', general: '#B0BEC5' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEK = { red: 'Tough week', yellow: 'Okay week', green: 'Great week' };
const lerp = (a, b, t) => a + (b - a) * t;
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0) % 100000) / 100000; }

function glowTexture(color) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64); grd.addColorStop(0, color); grd.addColorStop(0.25, color + 'AA'); grd.addColorStop(1, color + '00');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createMindscape(canvas, labelLayer, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100); camera.position.set(0, 3.2, 11);
  const controls = new OrbitControls(camera, canvas); controls.enableDamping = true; controls.dampingFactor = 0.08; controls.autoRotate = true; controls.autoRotateSpeed = 0.35; controls.minDistance = 4; controls.maxDistance = 22; controls.target.set(0, 0.3, 0);
  scene.add(new THREE.AmbientLight('#ffffff', 1.4)); const dl = new THREE.DirectionalLight('#ffffff', 1.4); dl.position.set(3, 6, 5); scene.add(dl);
  // a faint starfield gives depth
  { const g = new THREE.BufferGeometry(), r = rng(3), a = new Float32Array(900); for (let i = 0; i < 900; i++) a[i] = (r() - 0.5) * 60; g.setAttribute('position', new THREE.BufferAttribute(a, 3)); scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: '#9FB3FF', size: 0.05, transparent: true, opacity: 0.6 }))); }

  let buildId = 0, root = null, hubs = [], noteMeshes = [], labels = [], tweens = [], t = 0, raf = 0, running = false, thread = null, pulse = null, storyToken = 0, selected = null, current = { list: [], names: {} };
  const tween = (dur, fn, e = ease.inOut) => { if (opts.reduced && opts.reduced()) dur = 0.01; return new Promise(res => tweens.push({ t0: t, dur, fn, e, res })); };
  const noteGeo = new RoundedBoxGeometry(0.34, 0.34, 0.03, 2, 0.02);

  function build(list, names) {
    if (root) { scene.remove(root); root.traverse(o => { if (o.geometry && o.geometry !== noteGeo) o.geometry.dispose(); }); }
    labelLayer.replaceChildren(); labels = []; hubs = []; noteMeshes = []; tweens = []; thread = null; pulse = null;
    root = new THREE.Group(); scene.add(root);
    const used = new Set(); list.forEach(n => n.a.cats.forEach(c => used.add(c.id)));
    const ids = Object.keys(CAT_COLORS).filter(id => used.has(id));
    const R = 4.2;
    ids.forEach((id, i) => {
      const a = i / ids.length * Math.PI * 2, pos = new THREE.Vector3(Math.cos(a) * R, Math.sin(i * 1.7) * 0.5, Math.sin(a) * R);
      const g = new THREE.Group(); g.position.copy(pos); g.scale.setScalar(0.001); root.add(g);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.32, 32, 20), new THREE.MeshStandardMaterial({ color: CAT_COLORS[id], emissive: CAT_COLORS[id], emissiveIntensity: 0.55, roughness: 0.35 })); g.add(core);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(CAT_COLORS[id]), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); glow.scale.setScalar(2.2); g.add(glow);
      const count = list.filter(n => n.a.cats.some(c => c.id === id)).length;
      const lbl = document.createElement('div'); lbl.className = 'lbl'; lbl.textContent = `${names[id] || (id === 'general' ? 'General' : id)} · ${count}`; lbl.style.opacity = 0; labelLayer.append(lbl);
      hubs.push({ id, g, pos, lbl }); labels.push({ el: lbl, obj: g, dy: 0.62 });
    });
    const hubPos = Object.fromEntries(hubs.map(h => [h.id, h.pos]));
    // each note sits between the hubs of its life areas, higher up the later in the year it was written
    const placed = list.map(n => {
      const r = rng(hashStr(n.id)); const p = new THREE.Vector3(); let w = 0;
      n.a.cats.forEach((c, k) => { const wt = k === 0 ? 1 : 0.45 * Math.max(0.3, c.score); p.addScaledVector(hubPos[c.id], wt); w += wt; });
      p.divideScalar(w || 1); p.multiplyScalar(0.72);
      p.x += (r() - 0.5) * 1.1; p.z += (r() - 0.5) * 1.1;
      p.y = (new Date(n.at).getMonth() - 5.5) * 0.32 + (r() - 0.5) * 0.25;
      const m = new THREE.Mesh(noteGeo, new THREE.MeshStandardMaterial({ color: PAPER[n.color], roughness: 0.6, emissive: PAPER[n.color], emissiveIntensity: 0.12 }));
      m.position.set(0, 0, 0); m.scale.setScalar(0.001); m.userData = { note: n, home: p.clone(), rot: (r() - 0.5) * 0.5 }; root.add(m); noteMeshes.push(m);
      return { n, p };
    });
    // threads: note -> its main hub, and between notes that share ideas
    const segs = [], cols = [];
    const addSeg = (a, b, c, alpha) => { segs.push(a.x, a.y, a.z, b.x, b.y, b.z); const col = new THREE.Color(c); for (let i = 0; i < 2; i++) cols.push(col.r * alpha, col.g * alpha, col.b * alpha); };
    placed.forEach(({ n, p }) => addSeg(p, hubPos[n.a.cats[0].id], CAT_COLORS[n.a.cats[0].id], 0.55));
    const kw = placed.map(({ n }) => new Set(n.a.keywords || []));
    for (let i = 0; i < placed.length; i++) { let links = 0; for (let j = i + 1; j < placed.length && links < 3; j++) { let s = 0; kw[i].forEach(w => { if (kw[j].has(w)) s++; }); if (s >= 2) { addSeg(placed[i].p, placed[j].p, '#FFFFFF', 0.28); links++; } } }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3)); lg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); lg.setDrawRange(0, 0);
    const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })); root.add(lines);
    // the year's thread: every note joined in the order it was written
    if (placed.length > 1) {
      const curve = new THREE.CatmullRomCurve3(placed.map(x => x.p), false, 'centripetal');
      const tg = new THREE.TubeGeometry(curve, Math.max(40, placed.length * 12), 0.018, 6, false);
      thread = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: '#9DB2FF', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })); tg.setDrawRange(0, 0); root.add(thread);
      thread.userData = { curve, total: tg.index.count };
      pulse = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('#FFFFFF'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); pulse.scale.setScalar(0.9); pulse.visible = false; root.add(pulse);
    }
    // assemble: hubs pop in, notes fly out from the centre (the jar) in date order, threads draw themselves
    const bid = ++buildId, R0 = opts.reduced && opts.reduced();
    const later = (ms, fn) => setTimeout(() => { if (bid === buildId && running) fn(); }, R0 ? 0 : ms);
    hubs.forEach((h, i) => later(i * 90, () => tween(0.6, k => { h.g.scale.setScalar(Math.max(0.001, k)); h.lbl.style.opacity = Math.min(1, k); }, ease.back)));
    noteMeshes.forEach((m, i) => later(500 + i * Math.min(70, 2400 / list.length), () => tween(0.9, k => { m.position.lerpVectors(new THREE.Vector3(0, -0.6, 0), m.userData.home, k); m.position.y += Math.sin(k * Math.PI) * 0.8; m.scale.setScalar(Math.max(0.001, k)); }, ease.inOut)));
    const totalSeg = segs.length / 3;
    tween(1.2 + Math.min(2.4, list.length * 0.07), k => { lg.setDrawRange(0, Math.floor(totalSeg * Math.max(0, (k - 0.3) / 0.7) / 2) * 2); if (thread) thread.geometry.setDrawRange(0, Math.floor(thread.userData.total * Math.max(0, (k - 0.45) / 0.55) / 3) * 3); }, t2 => t2);
  }
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); let down = null;
  canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) { down = null; return; } down = null;
    const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(noteMeshes)[0]; select(hit ? hit.object : null);
  });
  function select(m) { selected = m; noteMeshes.forEach(x => x.userData.sel = x === m); opts.onSelect && opts.onSelect(m ? m.userData.note : null); }

  const v = new THREE.Vector3(); let last = performance.now();
  function frame(now) {
    if (!running) return; raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    for (let i = tweens.length - 1; i >= 0; i--) { const tw = tweens[i]; const p = Math.min(1, Math.max(0, (t - tw.t0) / Math.max(1e-3, tw.dur))); tw.fn(tw.e(p)); if (p >= 1) { tweens.splice(i, 1); tw.res(); } }
    for (const m of noteMeshes) { m.quaternion.copy(camera.quaternion); m.rotateZ(m.userData.rot); const s = m.userData.sel ? 1.6 : m.scale.x > 0.99 ? 1 : m.scale.x; if (m.scale.x >= 0.99 || m.userData.sel) m.scale.setScalar(lerp(m.scale.x, s, 0.15)); }
    hubs.forEach((h, i) => { h.g.children[1].material.opacity = 0.75 + 0.25 * Math.sin(t * 1.5 + i); });
    controls.update(dt); renderer.render(scene, camera);
    const r = canvas.getBoundingClientRect();
    for (const L of labels) { v.copy(L.obj.position).add(new THREE.Vector3(0, L.dy, 0)); root.localToWorld(v); v.project(camera); const hidden = v.z > 1; L.el.style.left = ((v.x + 1) / 2 * r.width) + 'px'; L.el.style.top = ((1 - v.y) / 2 * r.height) + 'px'; L.el.style.visibility = hidden ? 'hidden' : 'visible'; }
  }
  function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.position.z = camera.aspect < 0.8 ? 15 : 11; camera.updateProjectionMatrix(); }
  window.addEventListener('resize', () => { if (running) resize(); });

  async function story(say) {
    const token = ++storyToken; controls.autoRotate = false;
    const list = noteMeshes.slice().sort((a, b) => a.userData.note.at - b.userData.note.at);
    if (!list.length) return;
    const n = list.length;
    for (let i = 0; i < n; i++) {
      if (token !== storyToken || !running) return;
      const m = list[i], note = m.userData.note, d = new Date(note.at);
      select(m);
      say(`${MONTHS[d.getMonth()]} ${d.getDate()} · ${WEEK[note.color]} — ${note.text.length > 120 ? note.text.slice(0, 117) + '…' : note.text}`);
      const from = controls.target.clone(), to = m.userData.home.clone(), camFrom = camera.position.clone();
      const off = camFrom.clone().sub(from).setLength(6.5); const camTo = to.clone().add(off);
      if (pulse && thread) pulse.visible = true;
      await tween(1.1, k => { controls.target.lerpVectors(from, to, k); camera.position.lerpVectors(camFrom, camTo, k); if (pulse && thread) pulse.position.copy(thread.userData.curve.getPointAt(Math.min(1, (i - 1 + k) / Math.max(1, n - 1)) || 0)); });
      await tween(Math.min(2.2, Math.max(1.2, note.text.length / 60)), () => {});
    }
    if (token === storyToken) { say(''); select(null); if (pulse) pulse.visible = false; controls.autoRotate = true; }
  }
  return {
    open(list, names) { current = { list, names }; running = true; resize(); select(null); controls.autoRotate = true; controls.target.set(0, 0.3, 0); camera.position.set(0, 3.2, camera.aspect < 0.8 ? 15 : 11); build(list, names); last = performance.now(); raf = requestAnimationFrame(frame); },
    rebuild() { storyToken++; select(null); controls.autoRotate = true; build(current.list, current.names); },
    story,
    close() { running = false; storyToken++; cancelAnimationFrame(raf); },
    get state() { return { hubs: hubs.length, notes: noteMeshes.length, running }; }
  };
}
