// Creative Journal: the 3D room. Every model here is built in code (no downloaded 3D files).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/* ------------------------------------------------------------------ helpers */
export const PAPER = { red: '#FF8C82', yellow: '#FFE066', green: '#8EDB8A', white: '#FFFFFF' };
const QUOTE_PAPER = '#FFE27A';
const ROYAL = '#1F3FA6';
const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
export const ease = {
  inOut: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  out: t => 1 - Math.pow(1 - t, 3),
  in: t => t * t * t,
  back: t => { const c = 1.45; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
  bounce: t => { // soft cartoon landing: one small bounce
    if (t < 0.72) return Math.pow(t / 0.72, 2);
    const u = (t - 0.72) / 0.28; return 1 - Math.sin(u * Math.PI) * 0.09 * (1 - u);
  }
};
// smooth bump on [0,1] with zero slope at both ends: no jerks when wind starts or stops
const bump = x => (x <= 0 || x >= 1 ? 0 : Math.pow(Math.sin(Math.PI * x), 2));
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0) % 100000) / 100000; }
export function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opts.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(opts.repeat[0], opts.repeat[1]); }
  t.userData.canvas = c;
  return t;
}
function noise(g, w, h, amount, alpha, seed = 1) {
  const r = rng(seed), img = g.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * amount; d[i] += n; d[i + 1] += n; d[i + 2] += n; d[i + 3] = alpha ?? d[i + 3]; }
  g.putImageData(img, 0, 0);
}
function wrapText(g, text, maxW) {
  const words = text.split(' '), lines = []; let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line); return lines;
}

/* ------------------------------------------------------------------ scene */
export function createRoom(canvas, opts = {}) {
  const lowPower = !!opts.lowPower;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserveDrawingBuffer });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lowPower ? 1.25 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps whites white and paper colours true
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#EDE9E1');
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;

  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 60);
  const look = new THREE.Vector3();
  const state = { t: 0, reduced: !!opts.reducedMotion, paused: false, panX: 0, panTarget: 0, px: 0, py: 0, gusts: [], nextGust: 2.4, aspect: 1 };

  /* ---------- lights */
  scene.add(new THREE.HemisphereLight('#ffffff', '#cfc6bb', 0.95));
  const key = new THREE.DirectionalLight('#fffaf2', 1.9);
  key.position.set(3.2, 5.2, 6.2); key.target.position.set(0.2, 1.0, 0.3);
  key.castShadow = true; key.shadow.mapSize.set(lowPower ? 1024 : 2048, lowPower ? 1024 : 2048);
  Object.assign(key.shadow.camera, { left: -4.2, right: 4.2, top: 3.6, bottom: -1.2, near: 1, far: 18 });
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
  scene.add(key, key.target);
  const sun = new THREE.DirectionalLight('#fff1d0', 2.1); // daylight through the window
  sun.position.set(-5.2, 5.4, -5.2); sun.target.position.set(-1.0, 0, 2.3);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -3.5, right: 3.5, top: 3.5, bottom: -3.5, near: 1, far: 20 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  /* ---------- materials & textures */
  const wallTex = canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#FAFAF8'; g.fillRect(0, 0, w, h); noise(g, w, h, 7, 255, 3); }, { repeat: [1, 1] });
  wallTex.repeat.set(0.9, 0.9);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.94, metalness: 0, shadowSide: THREE.DoubleSide });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#FBFAF6', roughness: 0.45 });
  const woodTex = (base, grain, seed) => canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h); const r = rng(seed);
    for (let i = 0; i < 260; i++) { g.strokeStyle = `rgba(${grain},${0.05 + r() * 0.12})`; g.lineWidth = 1 + r() * 3; g.beginPath(); const y = r() * h; g.moveTo(0, y); for (let x = 0; x <= w; x += 64) g.lineTo(x, y + Math.sin(x / 90 + i) * 6 + (r() - 0.5) * 4); g.stroke(); }
    noise(g, w, h, 10, 255, seed);
  }, { repeat: [1, 1] });
  const floorTex = canvasTex(1024, 1024, (g, w, h) => {
    const r = rng(9), cols = ['#C99B6A', '#C2925F', '#CFA373', '#BE8E5C'];
    const plankH = h / 8;
    for (let j = 0; j < 8; j++) {
      let x = -r() * 300;
      while (x < w) { const len = 260 + r() * 360; g.fillStyle = cols[(j + Math.floor(x)) & 3]; g.fillRect(x, j * plankH, len, plankH);
        for (let k = 0; k < 9; k++) { g.strokeStyle = `rgba(95,60,30,${0.06 + r() * 0.08})`; g.lineWidth = 1 + r() * 2; g.beginPath(); const y = j * plankH + r() * plankH; g.moveTo(x, y); g.bezierCurveTo(x + len * 0.3, y + 4, x + len * 0.6, y - 4, x + len, y + (r() - 0.5) * 6); g.stroke(); }
        g.fillStyle = 'rgba(70,40,20,.35)'; g.fillRect(x, j * plankH, 2, plankH); x += len; }
      g.fillStyle = 'rgba(70,40,20,.35)'; g.fillRect(0, j * plankH, w, 2);
    }
    noise(g, w, h, 8, 255, 4);
  }, { repeat: [3, 2.4] });
  const deskTex = woodTex('#8E5F3D', '60,32,15', 21);
  const oakTex = woodTex('#C8A074', '110,70,35', 33);
  const corkTex = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#C7A06E'; g.fillRect(0, 0, w, h); const r = rng(5); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${r() > 0.5 ? '90,60,30' : '235,210,170'},${0.25 + r() * 0.3})`; g.beginPath(); g.arc(r() * w, r() * h, 0.6 + r() * 2.2, 0, TAU); g.fill(); } });

  const room = new THREE.Group(); scene.add(room);

  /* ---------- back wall with a window opening */
  const WIN = { x: -2.2, y: 2.18, w: 1.5, h: 1.78 };
  {
    const s = new THREE.Shape(); s.moveTo(-7, 0); s.lineTo(7, 0); s.lineTo(7, 4.8); s.lineTo(-7, 4.8); s.lineTo(-7, 0);
    const hole = new THREE.Path(); const x0 = WIN.x - WIN.w / 2, x1 = WIN.x + WIN.w / 2, y0 = WIN.y - WIN.h / 2, y1 = WIN.y + WIN.h / 2;
    hole.moveTo(x0, y0); hole.lineTo(x0, y1); hole.lineTo(x1, y1); hole.lineTo(x1, y0); hole.lineTo(x0, y0); s.holes.push(hole);
    const wall = new THREE.Mesh(new THREE.ShapeGeometry(s), wallMat); wall.receiveShadow = true; wall.castShadow = true; room.add(wall);
    // thickness of the opening (reveal) so it reads as a real window
    const rev = new THREE.MeshStandardMaterial({ color: '#F3F2EE', roughness: 0.9 }), D = 0.22;
    const addRev = (w, h, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, D), rev); m.position.set(x, y, -D / 2); m.castShadow = m.receiveShadow = true; room.add(m); };
    addRev(0.04, WIN.h, x0 - 0.02, WIN.y); addRev(0.04, WIN.h, x1 + 0.02, WIN.y); addRev(WIN.w + 0.08, 0.04, WIN.x, y1 + 0.02); addRev(WIN.w + 0.08, 0.04, WIN.x, y0 - 0.02);
    // frame + cross bars (they throw a cross-shaped sun patch on the floor)
    const frame = (w, h, x, y, z = -0.12, d = 0.06) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), trimMat); m.position.set(x, y, z); m.castShadow = true; room.add(m); };
    frame(0.07, WIN.h, x0 + 0.035, WIN.y); frame(0.07, WIN.h, x1 - 0.035, WIN.y); frame(WIN.w, 0.07, WIN.x, y1 - 0.035); frame(WIN.w, 0.07, WIN.x, y0 + 0.035);
    frame(0.045, WIN.h, WIN.x, WIN.y, -0.12, 0.04); frame(WIN.w, 0.045, WIN.x, WIN.y + 0.18, -0.12, 0.04);
    // outer casing on the wall face and the sill
    frame(0.1, WIN.h + 0.2, x0 - 0.05, WIN.y, 0.012, 0.025); frame(0.1, WIN.h + 0.2, x1 + 0.05, WIN.y, 0.012, 0.025); frame(WIN.w + 0.3, 0.1, WIN.x, y1 + 0.05, 0.012, 0.025);
    const sill = new THREE.Mesh(new RoundedBoxGeometry(WIN.w + 0.42, 0.05, 0.26, 2, 0.012), trimMat); sill.position.set(WIN.x, y0 - 0.03, 0.08); sill.castShadow = sill.receiveShadow = true; room.add(sill);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(WIN.w - 0.1, WIN.h - 0.1), new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.05, transparent: true, opacity: 0.06, envMapIntensity: 1.4, depthWrite: false }));
    glass.position.set(WIN.x, WIN.y, -0.1); room.add(glass);
    // skirting, chair rail and wainscot panels: the "classy" white-on-white detail
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(14, 0.13, 0.025), trimMat); skirt.position.set(0, 0.065, 0.0125); skirt.castShadow = skirt.receiveShadow = true; room.add(skirt);
    const rail = new THREE.Mesh(new RoundedBoxGeometry(14, 0.045, 0.03, 2, 0.01), trimMat); rail.position.set(0, 0.98, 0.015); rail.castShadow = rail.receiveShadow = true; room.add(rail);
    const pm = trimMat; const bar = (w, h, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.012), pm); m.position.set(x, y, 0.006); m.castShadow = m.receiveShadow = true; room.add(m); };
    for (let x = -6.3; x < 6.5; x += 0.96) { const px = x + 0.48; bar(0.8, 0.018, px, 0.84); bar(0.8, 0.018, px, 0.22); bar(0.018, 0.62, px - 0.4, 0.53); bar(0.018, 0.62, px + 0.4, 0.53); }
    const crown = new THREE.Mesh(new RoundedBoxGeometry(14, 0.09, 0.05, 2, 0.015), trimMat); crown.position.set(0, 4.3, 0.025); room.add(crown);
  }
  /* ---------- floor and rug */
  {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 9), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.62 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 4.4); floor.receiveShadow = true; room.add(floor);
    const rugTex = canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#DCE3E6'; g.beginPath(); g.arc(w / 2, h / 2, w / 2, 0, TAU); g.fill(); g.strokeStyle = '#B9C7CE'; g.lineWidth = 14; g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 30, 0, TAU); g.stroke(); g.lineWidth = 4; g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 52, 0, TAU); g.stroke(); noise(g, w, h, 14, undefined, 8); });
    const rug = new THREE.Mesh(new THREE.CircleGeometry(1.35, 64), new THREE.MeshStandardMaterial({ map: rugTex, roughness: 1, transparent: true }));
    rug.rotation.x = -Math.PI / 2; rug.position.set(0.05, 0.004, 1.15); rug.receiveShadow = true; room.add(rug);
  }
  /* ---------- sky + cartoon clouds behind the window */
  const clouds = [];
  {
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(22, 12), new THREE.ShaderMaterial({
      uniforms: { top: { value: new THREE.Color('#3F95EE') }, mid: { value: new THREE.Color('#79B9F5') }, low: { value: new THREE.Color('#CFEAFF') } },
      vertexShader: 'varying float vy; void main(){ vy = (position.y + 6.0) / 12.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying float vy; void main(){ vec3 c = mix(low, mid, smoothstep(0.30, 0.52, vy)); c = mix(c, top, smoothstep(0.52, 0.85, vy)); gl_FragColor = vec4(c,1.0);\n#include <colorspace_fragment>\n}',
      depthWrite: false
    }));
    sky.position.set(WIN.x, 2.2, -4.6); room.add(sky);
    const cloudTex = seed => canvasTex(512, 256, (g, w, h) => {
      const r = rng(seed), puffs = [];
      for (let i = 0; i < 7; i++) puffs.push([w * (0.18 + 0.64 * i / 6) + (r() - 0.5) * 30, h * 0.62 - Math.sin(i / 6 * Math.PI) * h * (0.18 + r() * 0.1), 44 + Math.sin(i / 6 * Math.PI) * 46 + r() * 16]);
      g.fillStyle = '#C9DDF0'; for (const [x, y, rad] of puffs) { g.beginPath(); g.arc(x, y + 10, rad, 0, TAU); g.fill(); }
      g.fillStyle = '#FFFFFF'; for (const [x, y, rad] of puffs) { g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill(); }
      g.fillRect(w * 0.16, h * 0.62, w * 0.68, h * 0.12);
      g.fillStyle = '#C9DDF0'; g.fillRect(w * 0.16, h * 0.70, w * 0.68, h * 0.06);
    });
    const layers = [{ z: -3.4, s: 0.85, v: 0.055, n: 3 }, { z: -3.9, s: 1.15, v: 0.035, n: 3 }, { z: -4.4, s: 1.5, v: 0.02, n: 3 }];
    let k = 0;
    for (const L of layers) for (let i = 0; i < L.n; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6 * L.s, 0.8 * L.s), new THREE.MeshBasicMaterial({ map: cloudTex(40 + k++), transparent: true, depthWrite: false, toneMapped: false }));
      m.position.set(-8 + i * 4 + L.s, 2.1 + ((i * 37 + k * 13) % 9) / 9 * 1.4, L.z); m.userData = { v: L.v, min: -8.5, max: 3.5 };
      room.add(m); clouds.push(m);
    }
  }
  /* ---------- curtains (respond to the wind) */
  const curtains = [];
  {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, WIN.w + 1.0, 12), new THREE.MeshStandardMaterial({ color: '#B89A6E', metalness: 0.6, roughness: 0.35 }));
    rod.rotation.z = Math.PI / 2; rod.position.set(WIN.x, WIN.y + WIN.h / 2 + 0.2, 0.1); room.add(rod);
    const cMat = new THREE.MeshStandardMaterial({ color: '#E8E1D2', roughness: 0.95, side: THREE.DoubleSide, transparent: true, opacity: 0.94 });
    for (const side of [-1, 1]) {
      const geo = new THREE.PlaneGeometry(0.5, WIN.h + 0.55, 14, 26);
      const m = new THREE.Mesh(geo, cMat); m.castShadow = true; m.receiveShadow = true;
      m.position.set(WIN.x + side * (WIN.w / 2 + 0.08), WIN.y + WIN.h / 2 + 0.2 - (WIN.h + 0.55) / 2, 0.11);
      m.userData = { base: geo.attributes.position.array.slice(), side, h: WIN.h + 0.55 };
      room.add(m); curtains.push(m);
    }
  }
  /* ---------- desk */
  const DESK = { x: 0.0, z: 0.78, top: 0.76 };
  {
    const deskMat = new THREE.MeshStandardMaterial({ map: deskTex, roughness: 0.48 });
    const top = new THREE.Mesh(new RoundedBoxGeometry(1.95, 0.05, 0.84, 3, 0.014), deskMat); top.position.set(DESK.x, DESK.top - 0.025, DESK.z);
    top.castShadow = top.receiveShadow = true; room.add(top);
    const apron = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.09, 0.74), deskMat); apron.position.set(DESK.x, DESK.top - 0.095, DESK.z); apron.castShadow = true; room.add(apron);
    const drawer = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.06, 0.01, 2, 0.004), new THREE.MeshStandardMaterial({ map: deskTex, roughness: 0.4 })); drawer.position.set(DESK.x, DESK.top - 0.095, DESK.z + 0.372); room.add(drawer);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.012, 16, 12), new THREE.MeshStandardMaterial({ color: '#C9A15A', metalness: 0.8, roughness: 0.3 })); knob.position.set(DESK.x, DESK.top - 0.095, DESK.z + 0.385); room.add(knob);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.015, DESK.top - 0.1, 14), deskMat);
      leg.position.set(DESK.x + sx * 0.84, (DESK.top - 0.1) / 2, DESK.z + sz * 0.33); leg.rotation.z = -sx * 0.05; leg.rotation.x = sz * 0.05;
      leg.castShadow = true; room.add(leg);
    }
  }
  /* ---------- side table with the flower pot */
  const TABLE = { x: 1.72, z: 0.9, top: 0.64 };
  {
    const oak = new THREE.MeshStandardMaterial({ map: oakTex, roughness: 0.5 });
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.035, 48), oak); top.position.set(TABLE.x, TABLE.top - 0.018, TABLE.z); top.castShadow = top.receiveShadow = true; room.add(top);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, TABLE.top - 0.05, 20), oak); stem.position.set(TABLE.x, (TABLE.top - 0.05) / 2 + 0.02, TABLE.z); stem.castShadow = true; room.add(stem);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 40), oak); base.position.set(TABLE.x, 0.015, TABLE.z); base.castShadow = base.receiveShadow = true; room.add(base);
  }
  const plant = buildPlant(); plant.group.position.set(TABLE.x, TABLE.top, TABLE.z); plant.group.scale.setScalar(1.18); room.add(plant.group);

  /* ---------- desk props: sticky pad (opens a new note), pen, pencil cup, books */
  const clickables = [];
  {
    const pad = new THREE.Group(); pad.position.set(DESK.x - 0.55, DESK.top, DESK.z + 0.12); pad.rotation.y = 0.18;
    [['green', 0], ['red', 0.012], ['yellow', 0.024]].forEach(([c, y], i) => {
      const m = new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.012, 0.13, 2, 0.003), new THREE.MeshStandardMaterial({ color: PAPER[c], roughness: 0.85 }));
      m.position.set(i * 0.004, y + 0.006, -i * 0.003); m.rotation.y = (i - 1) * 0.06; m.castShadow = m.receiveShadow = true; pad.add(m);
    });
    pad.userData.action = 'new'; room.add(pad); clickables.push(pad);
    const pen = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.15, 12), new THREE.MeshStandardMaterial({ color: ROYAL, roughness: 0.35 })); body.rotation.z = Math.PI / 2; pen.add(body);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.02, 12), new THREE.MeshStandardMaterial({ color: '#D9D9D9', metalness: 0.7, roughness: 0.3 })); tip.rotation.z = -Math.PI / 2; tip.position.x = 0.085; pen.add(tip);
    pen.position.set(DESK.x - 0.36, DESK.top + 0.006, DESK.z + 0.24); pen.rotation.y = -0.5; pen.traverse(o => { o.castShadow = true; }); room.add(pen);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.11, 28, 1, true), new THREE.MeshStandardMaterial({ color: '#2F4B7C', roughness: 0.5, side: THREE.DoubleSide }));
    cup.position.set(DESK.x - 0.78, DESK.top + 0.055, DESK.z - 0.2); cup.castShadow = true; room.add(cup);
    const cupBase = new THREE.Mesh(new THREE.CircleGeometry(0.04, 24), cup.material); cupBase.rotation.x = -Math.PI / 2; cupBase.position.set(cup.position.x, DESK.top + 0.002, cup.position.z); room.add(cupBase);
    ['#E9B949', '#D9534F', '#3E8E5A'].forEach((c, i) => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.18, 6), new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }));
      p.position.set(cup.position.x + (i - 1) * 0.016, DESK.top + 0.1, cup.position.z + (i % 2) * 0.01); p.rotation.z = (i - 1) * 0.12; p.castShadow = true; room.add(p);
    });
    const books = [['#5E7FB8', 0.032], ['#E7D9BF', 0.026], ['#8C6E99', 0.03]]; let by = DESK.top;
    books.forEach(([c, h], i) => { const b = new THREE.Mesh(new RoundedBoxGeometry(0.24, h, 0.17, 2, 0.004), new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 })); b.position.set(DESK.x + 0.72, by + h / 2, DESK.z - 0.18); b.rotation.y = (i - 1) * 0.08; b.castShadow = b.receiveShadow = true; room.add(b); by += h; });
  }

  /* ---------- the jar */
  const JAR = { x: DESK.x + 0.2, y: DESK.top, z: DESK.z + 0.02, s: 1.32 };
  const PROFILE = [[0, 0], [0.142, 0], [0.156, 0.008], [0.162, 0.028], [0.162, 0.3], [0.154, 0.335], [0.128, 0.362], [0.116, 0.374], [0.116, 0.398], [0.123, 0.403], [0.123, 0.415], [0.112, 0.419]];
  const jarRadiusAt = y => { for (let i = 1; i < PROFILE.length; i++) { const [r0, y0] = PROFILE[i - 1], [r1, y1] = PROFILE[i]; if (y <= y1) return lerp(r0, r1, clamp((y - y0) / Math.max(1e-6, y1 - y0), 0, 1)); } return 0.112; };
  const jar = new THREE.Group(); jar.position.set(JAR.x, JAR.y, JAR.z); jar.scale.setScalar(JAR.s); room.add(jar);
  const jarBody = new THREE.Group(); jar.add(jarBody); // tilts when the jar is emptied
  const glassMat = lowPower
    ? new THREE.MeshPhysicalMaterial({ color: '#EAF6FF', roughness: 0.06, transparent: true, opacity: 0.2, envMapIntensity: 1.6, depthWrite: false, side: THREE.DoubleSide })
    : new THREE.MeshPhysicalMaterial({ color: '#F4FBFF', roughness: 0.035, transmission: 1, thickness: 0.012, ior: 1.46, envMapIntensity: 1.3, specularIntensity: 1, side: THREE.DoubleSide, transparent: true });
  const glass = new THREE.Mesh(new THREE.LatheGeometry(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 64), glassMat);
  glass.renderOrder = 5; jarBody.add(glass);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.006, 10, 48), glassMat); rim.rotation.x = Math.PI / 2; rim.position.y = 0.417; jarBody.add(rim);
  const jarShadow = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.38, 24), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); // soft shadow caster only
  jarShadow.position.y = 0.19; jarShadow.castShadow = true; jarBody.add(jarShadow);
  const lid = new THREE.Group(); lid.position.y = 0.415; jarBody.add(lid);
  const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.124, 0.112, 0.062, 40), new THREE.MeshStandardMaterial({ map: corkTex, roughness: 0.95 })); cork.position.y = 0.022; cork.castShadow = true; lid.add(cork);
  const twineMat = new THREE.MeshStandardMaterial({ color: '#9C7A4E', roughness: 1 });
  const twine = new THREE.Mesh(new THREE.TorusGeometry(0.119, 0.0045, 8, 48), twineMat); twine.rotation.x = Math.PI / 2; twine.position.y = 0.386; jarBody.add(twine);
  const twine2 = twine.clone(); twine2.position.y = 0.378; jarBody.add(twine2);
  const tagTex = canvasTex(256, 192, () => {});
  const tag = new THREE.Group(); tag.position.set(0.07, 0.382, 0.098); jarBody.add(tag);
  const tagString = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 0.05, 4), twineMat); tagString.position.y = -0.025; tag.add(tagString);
  const tagCard = new THREE.Mesh(new THREE.PlaneGeometry(0.085, 0.064), new THREE.MeshStandardMaterial({ map: tagTex, roughness: 0.9, side: THREE.DoubleSide }));
  tagCard.position.y = -0.082; tagCard.castShadow = true; tag.add(tagCard); tag.rotation.y = 0.35;
  function drawTag(year, count) {
    const c = tagTex.userData.canvas, g = c.getContext('2d'), w = c.width, h = c.height;
    g.clearRect(0, 0, w, h); g.fillStyle = '#D9B98A'; g.beginPath(); g.moveTo(40, 0); g.lineTo(w, 0); g.lineTo(w, h); g.lineTo(40, h); g.lineTo(0, h / 2); g.closePath(); g.fill();
    g.fillStyle = '#F3E6CF'; g.beginPath(); g.arc(34, h / 2, 10, 0, TAU); g.fill();
    g.fillStyle = '#5A3B1C'; g.textAlign = 'center'; g.font = '700 58px Caveat, "Segoe Print", cursive'; g.fillText(String(year), 150, 86);
    g.font = '600 38px Caveat, cursive'; g.fillText(count === 1 ? '1 note' : count + ' notes', 150, 140);
    tagTex.needsUpdate = true;
  }
  drawTag(new Date().getFullYear(), 0);
  jar.userData.action = 'jar'; clickables.push(jar);

  /* ---------- note pellets in the jar */
  const pelletGeo = new RoundedBoxGeometry(0.08, 0.016, 0.06, 2, 0.005);
  const pelletMat = Object.fromEntries(Object.entries(PAPER).map(([k, c]) => [k, new THREE.MeshStandardMaterial({ color: c, roughness: 0.82 })]));
  const pellets = new THREE.Group(); pellets.position.copy(jar.position); pellets.scale.setScalar(JAR.s); room.add(pellets);
  const pelletById = new Map();
  let layout = new Map(), pelletScale = 1;
  function computeLayout(notes) {
    // deterministic little "physics": each note settles on top of the pile below it
    const n = notes.length; pelletScale = Math.min(1, Math.cbrt(90 / Math.max(1, n)));
    const cell = 0.02, G = 17, hf = new Float32Array(G * G).fill(0.012);
    const out = new Map();
    for (const note of notes) {
      const r = rng(hashStr(note.id)); const s = pelletScale;
      let best = null;
      for (let tries = 0; tries < 6; tries++) {
        const ang = r() * TAU, rad = Math.sqrt(r()) * 0.105;
        const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad; const fr = 0.04 * s;
        let h = 0;
        for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) { const cx = (i - 8) * cell, cz = (j - 8) * cell; if ((cx - x) ** 2 + (cz - z) ** 2 <= fr * fr * 1.6) h = Math.max(h, hf[i * G + j]); }
        if (!best || h < best.h) best = { x, z, h, fr };
      }
      const y = best.h + 0.009 * s;
      const maxR = Math.max(0, jarRadiusAt(Math.min(y, 0.36)) - 0.05 * s);
      const rr = Math.hypot(best.x, best.z); if (rr > maxR && rr > 0) { best.x *= maxR / rr; best.z *= maxR / rr; }
      for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) { const cx = (i - 8) * cell, cz = (j - 8) * cell; if ((cx - best.x) ** 2 + (cz - best.z) ** 2 <= best.fr * best.fr * 1.6) hf[i * G + j] = Math.max(hf[i * G + j], y + 0.01 * s); }
      out.set(note.id, { pos: new THREE.Vector3(best.x, Math.min(y, 0.37), best.z), rot: new THREE.Euler((r() - 0.5) * 0.5, r() * TAU, (r() - 0.5) * 0.5), s });
    }
    return out;
  }
  function makePellet(note) {
    const m = new THREE.Mesh(pelletGeo, pelletMat[note.color] || pelletMat.yellow); m.castShadow = true; m.userData.id = note.id;
    pellets.add(m); pelletById.set(note.id, m); return m;
  }
  function setNotes(notes, opts2 = {}) {
    layout = computeLayout(notes);
    const keep = new Set(notes.map(n => n.id));
    for (const [id, m] of pelletById) if (!keep.has(id)) { pellets.remove(m); pelletById.delete(id); }
    for (const note of notes) {
      if (opts2.skip && opts2.skip === note.id) continue;
      const m = pelletById.get(note.id) || makePellet(note);
      m.material = pelletMat[note.color] || pelletMat.yellow;
      const L = layout.get(note.id); m.position.copy(L.pos); m.rotation.copy(L.rot); m.scale.setScalar(L.s); m.visible = true;
    }
    drawTag(opts2.year || new Date().getFullYear(), notes.length);
  }

  /* ---------- wall sticky notes with the five quotes */
  const QUOTES = ['Never ever give up', 'Just do it', 'Remember the goal', 'Just manifest everything', 'Control and delay the impulses for 10 minutes'];
  const quoteNotes = [];
  const QPOS = [[-0.52, 2.42, -3.5], [-0.05, 2.55, 2.5], [0.42, 2.4, -1.5], [-0.3, 1.95, 2], [0.2, 1.93, -2.5]];
  function buildQuotes() {
    QUOTES.forEach((q, i) => {
      const tex = canvasTex(512, 512, (g, w, h) => {
        const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, '#FFE98F'); grd.addColorStop(0.18, QUOTE_PAPER); grd.addColorStop(1, '#F8D85F');
        g.fillStyle = grd; g.fillRect(0, 0, w, h);
        g.fillStyle = 'rgba(160,120,0,.07)'; g.fillRect(0, 0, w, 74); // adhesive strip
        noise(g, w, h, 6, 255, 50 + i);
        g.fillStyle = ROYAL; g.textAlign = 'center'; g.textBaseline = 'middle';
        let size = 96, lines;
        do { g.font = `700 ${size}px Caveat, "Segoe Print", "Bradley Hand", cursive`; lines = wrapText(g, q, w * 0.82); size -= 4; } while ((lines.length * size * 1.08 > h * 0.66 || lines.some(l => g.measureText(l).width > w * 0.86)) && size > 40);
        const lh = size * 1.12, y0 = h * 0.56 - (lines.length - 1) * lh / 2;
        lines.forEach((l, k) => g.fillText(l, w / 2, y0 + k * lh));
      });
      const geo = new THREE.PlaneGeometry(0.38, 0.38, 8, 8);
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, side: THREE.DoubleSide }));
      const [x, y, deg] = QPOS[i]; m.position.set(x, y, 0.012); m.rotation.z = deg * Math.PI / 180;
      m.castShadow = true; m.receiveShadow = true; m.userData = { action: 'quote', index: i, text: q, base: geo.attributes.position.array.slice(), phase: i * 1.7 };
      room.add(m); quoteNotes.push(m); clickables.push(m);
    });
  }
  buildQuotes();

  /* ---------- wall clock (shows the real time) */
  const clock = new THREE.Group(); clock.position.set(TABLE.x, 2.45, 0.03); room.add(clock);
  {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.018, 16, 64), new THREE.MeshStandardMaterial({ color: '#2B2F38', roughness: 0.4, metalness: 0.3 })); ring.castShadow = true; clock.add(ring);
    const faceTex = canvasTex(512, 512, (g, w) => { g.fillStyle = '#FFFDF8'; g.beginPath(); g.arc(w / 2, w / 2, w / 2, 0, TAU); g.fill(); g.fillStyle = '#2B2F38';
      for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; g.save(); g.translate(w / 2 + Math.sin(a) * w * 0.41, w / 2 - Math.cos(a) * w * 0.41); g.rotate(a); g.fillRect(-4, -18, 8, i % 3 ? 22 : 36); g.restore(); } });
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.188, 64), new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.6 })); face.receiveShadow = true; clock.add(face);
    const hand = (len, w, c, z) => { const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.004), new THREE.MeshStandardMaterial({ color: c, roughness: 0.4 })); m.position.y = len / 2 - 0.02; m.castShadow = true; g.add(m); g.position.z = z; clock.add(g); return g; };
    clock.userData = { h: hand(0.1, 0.012, '#2B2F38', 0.008), m: hand(0.15, 0.008, '#2B2F38', 0.012), s: hand(0.16, 0.003, '#D9534F', 0.016) };
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.02, 16), new THREE.MeshStandardMaterial({ color: '#D9534F' })); pin.rotation.x = Math.PI / 2; pin.position.z = 0.016; clock.add(pin);
  }

  /* ---------- cartoon wind streaks */
  const windMat = () => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { head: { value: -1 }, len: { value: 0.32 }, col: { value: new THREE.Color('#7DBDE8') }, fade: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform float head; uniform float len; uniform vec3 col; uniform float fade; varying vec2 vUv;
      void main(){ float u = vUv.x; float tail = head - len; if (u > head || u < tail) discard;
        float k = (u - tail) / len; float a = smoothstep(0.0, 0.35, k) * (1.0 - smoothstep(0.86, 1.0, k));
        vec3 c = mix(col, vec3(1.0), smoothstep(0.55, 1.0, k) * 0.55);
        gl_FragColor = vec4(c, a * 0.9 * fade);
#include <colorspace_fragment>
}`
  });
  const STREAK_PATHS = [].concat([
    [[-1.85, 2.15, 0.55], [-1.15, 2.4, 0.8], [-0.45, 2.78, 0.98], [0.25, 2.95, 1.05], [0.75, 3.02, 1.08], [1.0, 2.86, 1.08], [0.86, 2.72, 1.08], [0.72, 2.84, 1.08], [0.92, 2.98, 1.06], [1.45, 2.55, 1.02], [1.85, 1.75, 0.98], [2.15, 1.35, 0.95]],
    [[-1.9, 1.85, 0.6], [-1.2, 2.0, 0.85], [-0.5, 2.3, 1.05], [0.2, 2.62, 1.15], [0.9, 2.55, 1.15], [1.45, 2.1, 1.1], [1.85, 1.6, 1.05], [2.2, 1.25, 1.0]],
    [[-1.85, 2.55, 0.5], [-1.0, 2.85, 0.75], [-0.2, 3.15, 0.9], [0.6, 3.2, 0.95], [1.3, 2.9, 0.98], [1.8, 2.2, 0.98], [2.05, 1.55, 0.95]]
  ]).map(path => path.map(([x, y, z]) => [x < 0 ? x * 0.86 + 0.1 : x * 0.86, y - 0.42, z + 0.15]));
  const streaks = STREAK_PATHS.map(pts => {
    const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, 'centripetal');
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 220, 0.0085, 6, false), windMat()); m.renderOrder = 10; m.visible = false; room.add(m); return m;
  });

  /* ---------- camera framing */
  function resize() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; state.aspect = camera.aspect;
    const t = clamp((1.25 - camera.aspect) / 0.75, 0, 1); // 0 = wide screen, 1 = phone held upright
    camera.fov = lerp(40, 50, t);
    const hw = lerp(2.85, 0.92, t), cx = lerp(-0.25, JAR.x - 0.05, t), halfH = Math.max(lerp(1.5, 1.2, t), hw / camera.aspect);
    const d = halfH / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    state.frame = { cx, cy: lerp(1.6, 1.42, t), z: 0.6 + d, range: lerp(0.35, 2.3, t) };
    camera.updateProjectionMatrix();
  }
  resize();
  function placeCamera(dt) {
    const f = state.frame; const k = 1 - Math.exp(-dt * 4);
    state.panX = lerp(state.panX, state.panTarget, k);
    const idle = state.reduced ? 0 : Math.sin(state.t * 0.25) * 0.03;
    const px = state.reduced ? 0 : state.px, py = state.reduced ? 0 : state.py;
    camera.position.set(f.cx + state.panX + px * 0.12 + idle, f.cy + 0.08 + py * 0.06, f.z);
    look.set(f.cx + state.panX * 0.92 + px * 0.04, f.cy - 0.08, 0.55);
    camera.lookAt(look);
  }

  /* ---------- tweens */
  const tweens = [];
  function tween(dur, fn, e = ease.inOut) {
    if (state.reduced) dur = Math.min(dur, 0.2);
    return new Promise(res => tweens.push({ t0: state.t, dur, fn, e, res }));
  }
  const wait = s => tween(s, () => {});

  /* ---------- wind */
  function gust(at = state.t) { state.gusts.push(at); state.gusts = state.gusts.filter(g => state.t - g < 8); }
  function windAt(delay, length) { let w = 0; for (const g of state.gusts) w = Math.max(w, bump((state.t - g - delay) / length)); return w; }

  /* ---------- per-frame updates */
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), ax = new THREE.Vector3();
  function update(dt) {
    state.t += dt;
    const T = state.t;
    for (let i = tweens.length - 1; i >= 0; i--) { const tw = tweens[i]; const p = clamp((T - tw.t0) / tw.dur, 0, 1); tw.fn(tw.e(p), p); if (p >= 1) { tweens.splice(i, 1); tw.res(); } }
    if (!state.reduced && T > state.nextGust) { gust(); state.nextGust = T + 7 + Math.random() * 5; }
    // clouds drift and wrap far outside the window view
    for (const c of clouds) { c.position.x += c.userData.v * dt * (state.reduced ? 0.4 : 1); if (c.position.x > c.userData.max) c.position.x = c.userData.min; }
    // wind streaks: three strokes per gust, slightly staggered
    streaks.forEach((s, i) => {
      let shown = false;
      for (const g of state.gusts) { const p = (T - g - i * 0.28) / 2.7; if (p > 0 && p < 1) { s.material.uniforms.head.value = ease.inOut(p) * 1.36; shown = true; } }
      s.visible = shown && !state.reduced;
    });
    const wCurtain = windAt(0, 3.0), wNotes = windAt(0.9, 2.6), wPlant = windAt(1.35, 3.2);
    // curtains billow into the room
    for (const c of curtains) {
      const pos = c.geometry.attributes.position, b = c.userData.base, H2 = c.userData.h / 2;
      for (let i = 0; i < pos.count; i++) {
        const x = b[i * 3], y = b[i * 3 + 1]; const v = clamp((H2 - y) / c.userData.h, 0, 1), u = x / 0.5 + 0.5;
        const pleat = 0.028 * Math.sin(u * Math.PI * 6);
        const billow = wCurtain * 0.2 * Math.pow(v, 1.4) * (0.75 + 0.25 * Math.sin(T * 3.1 + u * 2.4 + v * 3.2));
        const idle = 0.006 * Math.sin(T * 0.9 + v * 2 + u);
        pos.setXYZ(i, x + wCurtain * 0.13 * Math.pow(v, 1.3) * (0.8 + 0.2 * Math.sin(T * 2.6 + v * 2.5)), y, b[i * 3 + 2] + pleat + billow + idle);
      }
      pos.needsUpdate = true; c.geometry.computeVertexNormals();
    }
    // quote notes: the curled corner lifts a little when the wind passes
    for (const q of quoteNotes) {
      const pos = q.geometry.attributes.position, b = q.userData.base;
      const lift = 0.018 + wNotes * 0.045 * (0.7 + 0.3 * Math.sin(T * 7 + q.userData.phase));
      for (let i = 0; i < pos.count; i++) { const x = b[i * 3], y = b[i * 3 + 1]; const k = clamp((-0.03 - y) / 0.16, 0, 1); pos.setZ(i, k * k * lift * (1 + x * 1.2)); }
      pos.needsUpdate = true; q.geometry.computeVertexNormals();
    }
    plant.update(T, wPlant, dt);
    tag.rotation.z = Math.sin(T * 1.3) * 0.04 + wPlant * 0.12 * Math.sin(T * 5);
    const d = new Date(), sec = d.getSeconds() + d.getMilliseconds() / 1000, min = d.getMinutes() + sec / 60, hr = (d.getHours() % 12) + min / 60;
    clock.userData.s.rotation.z = -sec / 60 * TAU; clock.userData.m.rotation.z = -min / 60 * TAU; clock.userData.h.rotation.z = -hr / 12 * TAU;
    placeCamera(dt);
  }

  /* ---------- plant (stems, leaves and daisies that sway with the wind) */
  function buildPlant() {
    const group = new THREE.Group();
    const potMat = new THREE.MeshStandardMaterial({ color: '#C8724B', roughness: 0.78 });
    const pot = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.075, 0], [0.082, 0.01], [0.104, 0.17], [0.118, 0.172], [0.12, 0.21], [0.108, 0.212], [0.1, 0.2]].map(([r, y]) => new THREE.Vector2(r, y)), 48), potMat);
    pot.castShadow = pot.receiveShadow = true; group.add(pot);
    const soil = new THREE.Mesh(new THREE.CircleGeometry(0.1, 32), new THREE.MeshStandardMaterial({ color: '#4A3526', roughness: 1 })); soil.rotation.x = -Math.PI / 2; soil.position.y = 0.19; group.add(soil);
    const leafShape = (L, W) => { const s = new THREE.Shape(); s.moveTo(0, 0); s.bezierCurveTo(W, L * 0.22, W * 0.85, L * 0.72, 0, L); s.bezierCurveTo(-W * 0.85, L * 0.72, -W, L * 0.22, 0, 0); return s; };
    const leafGeo = (L, W) => { const g = new THREE.ShapeGeometry(leafShape(L, W), 10); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, -0.22 * L * Math.pow(y / L, 2) + 0.35 * Math.abs(x)); } g.computeVertexNormals(); return g; };
    const greens = ['#3E9B4F', '#4FAE5B', '#2F8543', '#5DBB63'].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, side: THREE.DoubleSide }));
    const stemMat = new THREE.MeshStandardMaterial({ color: '#3C8A45', roughness: 0.6 });
    const stems = []; const r = rng(77);
    const addStem = (az, lean, segs, segLen, tip) => {
      const root = new THREE.Group(); root.position.set(Math.cos(az) * 0.03, 0.19, Math.sin(az) * 0.03); root.rotation.y = -az; group.add(root);
      const chain = []; let parent = root;
      for (let k = 0; k < segs; k++) {
        const s = new THREE.Group(); s.position.y = k === 0 ? 0 : segLen; parent.add(s);
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.0045 * (1 - k * 0.15), 0.006 * (1 - k * 0.15), segLen, 6), stemMat); c.position.y = segLen / 2; c.castShadow = true; s.add(c);
        chain.push(s); parent = s;
      }
      const end = new THREE.Group(); end.position.y = segLen; parent.add(end);
      if (tip === 'leaf') { const L = 0.12 + r() * 0.07; const leaf = new THREE.Mesh(leafGeo(L, L * 0.46), greens[Math.floor(r() * 4)]); leaf.rotation.x = 0.2; leaf.rotation.y = (r() - 0.5) * 0.8; leaf.castShadow = true; end.add(leaf); end.userData.leaf = leaf; }
      else {
        const head = new THREE.Group(); end.add(head);
        const petalMat = new THREE.MeshStandardMaterial({ color: tip === 'pink' ? '#FF9EBB' : '#FFFFFF', roughness: 0.6, side: THREE.DoubleSide });
        for (let p = 0; p < 12; p++) { const pm = new THREE.Mesh(new THREE.CircleGeometry(0.012, 10), petalMat); pm.scale.set(0.8, 2.4, 1); pm.position.set(Math.cos(p / 12 * TAU) * 0.026, 0, Math.sin(p / 12 * TAU) * 0.026); pm.rotation.set(-Math.PI / 2 + 0.25, 0, -p / 12 * TAU + Math.PI / 2); pm.castShadow = true; head.add(pm); }
        const ctr = new THREE.Mesh(new THREE.SphereGeometry(0.013, 16, 10), new THREE.MeshStandardMaterial({ color: '#F4B400', roughness: 0.7 })); ctr.scale.y = 0.6; head.add(ctr);
        head.rotation.x = 0.35; end.userData.flower = head;
        const side = new THREE.Mesh(leafGeo(0.07, 0.03), greens[1]); side.position.y = -segLen * 1.2; side.rotation.set(0.9, 0, 0); parent.add(side);
      }
      // wind bends every stem toward +x (away from the window), whatever direction the stem leans
      const axis = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), az);
      stems.push({ chain, lean, axis, phase: r() * TAU, end, stiff: 0.7 + r() * 0.6 });
    };
    for (let i = 0; i < 14; i++) addStem(i / 14 * TAU + r() * 0.3, 0.3 + r() * 0.5, 3, 0.06 + r() * 0.04, 'leaf');
    addStem(0.4, 0.12, 4, 0.09, 'daisy'); addStem(2.6, 0.18, 4, 0.085, 'pink'); addStem(4.4, 0.1, 4, 0.095, 'daisy'); addStem(5.6, 0.2, 4, 0.08, 'pink');
    function update(T, w, dt) {
      for (const s of stems) {
        s.chain.forEach((seg, k) => {
          const idle = 0.035 * Math.sin(T * 1.05 + s.phase + k * 0.5);
          const windBend = w * (0.16 + 0.07 * Math.sin(T * 2.3 + s.phase + k * 0.7)) * (0.55 + 0.3 * k) / s.stiff;
          q1.setFromAxisAngle(ax.set(1, 0, 0), (k === 0 ? s.lean : s.lean * 0.35) + idle * 0.5);
          q2.setFromAxisAngle(s.axis, windBend + idle * 0.4);
          seg.quaternion.copy(q2).multiply(q1);
        });
        if (s.end.userData.leaf) s.end.userData.leaf.rotation.y = 0.06 * Math.sin(T * 1.6 + s.phase) + w * 0.32 * Math.sin(T * 8.5 + s.phase);
        if (s.end.userData.flower) s.end.userData.flower.rotation.z = 0.05 * Math.sin(T * 1.3 + s.phase) + w * 0.25 * Math.sin(T * 6 + s.phase);
      }
    }
    return { group, update };
  }

  /* ---------- picking */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pick(clientX, clientY) {
    const r = canvas.getBoundingClientRect(); ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(clickables, true);
    for (const h of hits) { let o = h.object; while (o && !o.userData.action) o = o.parent; if (o) return o.userData; }
    return null;
  }

  /* ---------- screen projection helpers for the DOM animations */
  const v3 = new THREE.Vector3();
  function toScreen(p) { v3.copy(p).project(camera); const r = canvas.getBoundingClientRect(); return { x: r.left + (v3.x + 1) / 2 * r.width, y: r.top + (1 - v3.y) / 2 * r.height }; }
  function jarMouth() { const y = JAR.y + 0.5 * JAR.s; const p = toScreen(new THREE.Vector3(JAR.x, y, JAR.z)); const p2 = toScreen(new THREE.Vector3(JAR.x + 0.08 * pelletScale * JAR.s, y, JAR.z)); return { x: p.x, y: p.y, size: Math.max(10, Math.abs(p2.x - p.x)) }; }

  /* ---------- big moments */
  const LID_OPEN = new THREE.Vector3(-0.15, 0.54, 0.05);
  async function openLid() {
    await tween(0.55, k => { lid.position.set(LID_OPEN.x * k, lerp(0.415, LID_OPEN.y, k), LID_OPEN.z * k); lid.rotation.z = 0.6 * k; }, ease.back);
  }
  async function closeLid() {
    await tween(0.5, k => { const j = 1 - k; lid.position.set(LID_OPEN.x * j, lerp(0.415, LID_OPEN.y, j), LID_OPEN.z * j); lid.rotation.z = 0.6 * j; }, ease.inOut);
    lid.position.set(0, 0.415, 0); lid.rotation.set(0, 0, 0);
  }
  // a new note arrives at the mouth (already shrunk by the DOM animation) and settles on the pile
  async function dropIn(note, notes) {
    setNotes(notes, { skip: note.id });
    const m = pelletById.get(note.id) || makePellet(note); m.material = pelletMat[note.color] || pelletMat.yellow;
    const L = layout.get(note.id); const start = new THREE.Vector3(0, 0.52, 0), spin = new THREE.Euler(0.9, L.rot.y - 1.6, 0.6);
    m.scale.setScalar(L.s); m.visible = true;
    await tween(0.75, k => { m.position.lerpVectors(start, L.pos, ease.bounce(k)); m.rotation.set(lerp(spin.x, L.rot.x, k), lerp(spin.y, L.rot.y, ease.out(k)), lerp(spin.z, L.rot.z, k)); }, t => t);
    m.position.copy(L.pos); m.rotation.copy(L.rot);
  }
  // monthly review: the month's notes float up out of the jar (and back again)
  async function liftOut(ids) {
    const ms = ids.map(id => pelletById.get(id)).filter(Boolean);
    await Promise.all(ms.map((m, i) => wait(i * 0.05).then(() => {
      const from = m.position.clone(), mid = new THREE.Vector3(0, 0.45, 0), to = new THREE.Vector3((i % 5 - 2) * 0.05, 0.75 + (i % 3) * 0.04, 0.08); const s0 = m.scale.x, rx0 = m.rotation.x;
      return tween(0.7, k => { const a = from.clone().lerp(mid, k), b = mid.clone().lerp(to, k); m.position.copy(a.lerp(b, k)); m.scale.setScalar(s0 * (1 - k * 0.9)); m.rotation.x = rx0 + k * 1.4; }, ease.inOut).then(() => { m.visible = false; });
    })));
  }
  async function putBack(ids, notes) {
    for (const id of ids) { const m = pelletById.get(id); if (m) m.visible = false; }
    layout = computeLayout(notes);
    await Promise.all(ids.map((id, i) => wait(i * 0.04).then(() => {
      const m = pelletById.get(id); if (!m) return; const L = layout.get(id); if (!L) return; m.visible = true;
      const from = new THREE.Vector3(0, 0.62, 0);
      return tween(0.6, k => { m.position.lerpVectors(from, L.pos, ease.bounce(k)); m.scale.setScalar(L.s * (0.2 + 0.8 * Math.min(1, k * 2))); }, t => t).then(() => { m.position.copy(L.pos); m.rotation.copy(L.rot); m.scale.setScalar(L.s); });
    })));
  }
  // year review: the jar tips over and every note pours out onto the desk
  const desk = new THREE.Vector3(DESK.x, DESK.top, DESK.z);
  async function pourOut() {
    await openLid();
    await tween(0.7, k => { jarBody.rotation.z = 1.15 * k; jarBody.position.set(0.12 * k, 0.06 * k, 0); }, ease.inOut);
    const ms = [...pelletById.values()]; const r = rng(99);
    await Promise.all(ms.map((m, i) => wait(Math.min(1.6, i * 0.012)).then(() => {
      const from = m.position.clone(), mouth = new THREE.Vector3(-0.36, 0.12, 0.02);
      const to = new THREE.Vector3(-0.3 - r() * 0.42, 0.007, (r() - 0.4) * 0.42); to.add(new THREE.Vector3(0, 0, 0)); const rot = r() * TAU;
      m.userData.home = { pos: from, rot: m.rotation.clone() };
      return tween(0.8, k => { const a = from.clone().lerp(mouth, Math.min(1, k * 2)); const b = mouth.clone().lerp(to, Math.max(0, k * 2 - 1)); m.position.copy(k < 0.5 ? a : b); m.position.y += Math.sin(k * Math.PI) * 0.08; m.rotation.y = lerp(m.userData.home.rot.y, rot, k); m.rotation.x = lerp(m.userData.home.rot.x, 0, k); m.rotation.z = lerp(m.userData.home.rot.z, 0, k); }, ease.inOut);
    })));
    await tween(0.6, k => { const j = 1 - k; jarBody.rotation.z = 1.15 * j; jarBody.position.set(0.12 * j, 0.06 * j, 0); }, ease.inOut);
  }
  async function pourBack(notes) {
    const ms = [...pelletById.values()];
    layout = computeLayout(notes);
    await Promise.all(ms.map((m, i) => wait(Math.min(1.2, i * 0.01)).then(() => {
      const from = m.position.clone(), L = layout.get(m.userData.id); if (!L) return;
      const top = new THREE.Vector3(0, 0.6, 0);
      return tween(0.75, k => { const a = from.clone().lerp(top, Math.min(1, k * 1.6)); m.position.copy(k < 0.62 ? a : top.clone().lerp(L.pos, ease.bounce((k - 0.62) / 0.38))); m.position.y += k < 0.62 ? Math.sin(k / 0.62 * Math.PI) * 0.12 : 0; }, ease.inOut).then(() => { m.position.copy(L.pos); m.rotation.copy(L.rot); m.scale.setScalar(L.s); });
    })));
    await closeLid();
  }

  /* ---------- loop */
  let last = performance.now(), raf = 0, frames = [], onFrame = null;
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (state.paused) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    update(dt); renderer.render(scene, camera);
    frames.push(dt); if (frames.length > 120) frames.shift();
    if (onFrame) onFrame(dt);
  }
  raf = requestAnimationFrame(loop);
  document.addEventListener('visibilitychange', () => { state.paused = document.hidden || state.hold; last = performance.now(); });

  return {
    renderer, scene, camera, resize, pick, setNotes, dropIn, openLid, closeLid, liftOut, putBack, pourOut, pourBack, jarMouth, gust,
    quotes: QUOTES,
    setPointer(x, y) { state.px = x; state.py = y; },
    pan(dx) { state.panTarget = clamp(state.panTarget + dx, -state.frame.range, state.frame.range * 0.6); },
    setReduced(v) { state.reduced = v; },
    hold(v) { state.hold = v; state.paused = v || document.hidden; last = performance.now(); },
    // for tests: step the clock without rendering in real time
    step(seconds, fps = 30) { const n = Math.round(seconds * fps); for (let i = 0; i < n; i++) update(1 / fps); renderer.render(scene, camera); },
    stop() { cancelAnimationFrame(raf); },
    frameStats() { const a = frames.slice(); const avg = a.reduce((x, y) => x + y, 0) / Math.max(1, a.length); return { avgMs: avg * 1000, worstMs: Math.max(0, ...a) * 1000, n: a.length }; },
    set onFrame(fn) { onFrame = fn; },
    get time() { return state.t; },
    // for tests: a few moving values, to check the motion stays continuous
    probe() { const c = curtains[0].geometry.attributes.position; return { curtain: c.getZ(c.count - 1), curtainX: c.getX(c.count - 1), plant: plant.group.children[3] ? plant.group.children[3].children[0].quaternion.toArray() : null, quote: quoteNotes[0].geometry.attributes.position.getZ(quoteNotes[0].geometry.attributes.position.count - 1), cloud: clouds[0].position.x, lidY: lid.position.y, pellets: pelletById.size, visiblePellets: [...pelletById.values()].filter(m => m.visible).length }; }
  };
}
