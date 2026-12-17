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
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0) % 100000) / 100000; }
function makeNoise(seed) { // smooth 1D value noise in [-1, 1]
  const r = rng(seed), v = new Float32Array(256); for (let i = 0; i < 256; i++) v[i] = r() * 2 - 1;
  return x => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return v[i & 255] + (v[(i + 1) & 255] - v[i & 255]) * u; };
}
function makeNoise2(seed) { // smooth 2D value noise in [0, 1]
  const r = rng(seed), v = new Float32Array(4096); for (let i = 0; i < 4096; i++) v[i] = r();
  const at = (x, y) => v[((y & 63) * 64 + (x & 63))];
  return (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1); return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy; };
}
// a damped spring: things in the room lag behind the wind and settle by themselves, like real objects
const spring = (f, zeta) => ({ x: 0, v: 0, k: (TAU * f) ** 2, c: 2 * zeta * TAU * f });
function stepSpring(s, target, dt) { s.v += (s.k * (target - s.x) - s.c * s.v) * dt; s.x += s.v * dt; }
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
  /* ---------- sky and soft, natural clouds behind the window */
  const clouds = [];
  {
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(22, 12), new THREE.ShaderMaterial({
      uniforms: { top: { value: new THREE.Color('#2C78D2') }, mid: { value: new THREE.Color('#5FA3E6') }, low: { value: new THREE.Color('#D3E9F8') } },
      vertexShader: 'varying float vy; void main(){ vy = (position.y + 6.0) / 12.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying float vy; void main(){ vec3 c = mix(low, mid, smoothstep(0.28, 0.55, vy)); c = mix(c, top, smoothstep(0.55, 0.9, vy)); gl_FragColor = vec4(c,1.0);\n#include <colorspace_fragment>\n}',
      depthWrite: false
    }));
    sky.position.set(WIN.x, 2.2, -4.6); room.add(sky);
    // cumulus made from fractal noise: soft edges, a brighter sunlit top and a cooler, denser base
    const cloudTex = seed => canvasTex(320, 160, (g, w, h) => {
      const n = makeNoise2(seed), img = g.createImageData(w, h), d = img.data, r = rng(seed);
      const lumps = Array.from({ length: 5 }, (_, i) => [0.22 + i * 0.14 + (r() - 0.5) * 0.06, 0.55 - Math.sin((i + 0.5) / 5 * Math.PI) * (0.16 + r() * 0.1), 0.15 + r() * 0.08]);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const u = x / w, v = y / h;
        let shape = 0; for (const [cx, cy, rad] of lumps) shape = Math.max(shape, 1 - Math.hypot((u - cx) * 1.25, (v - cy) * 2.1) / rad);
        shape = Math.min(shape, (0.78 - v) * 6); // flat base
        let f = 0, a = 1, fr = 4; for (let o = 0; o < 5; o++) { f += a * n(u * fr, v * fr * 0.6); a *= 0.5; fr *= 2; }
        const border = Math.min(1, u / 0.12, (1 - u) / 0.12, v / 0.15, (1 - v) / 0.15);
        const dens = Math.max(0, Math.min(1, (shape + (f - 0.45) * 0.55) * 2.2)) * Math.max(0, border) * (shape > -0.25 ? 1 : 0);
        const lit = 1 - Math.max(0, v - 0.35) * 0.55; // the underside is shaded
        const i = (y * w + x) * 4; d[i] = 244 * lit + 11; d[i + 1] = 247 * lit + 8; d[i + 2] = 252 * lit + 3; d[i + 3] = 255 * Math.pow(dens, 1.3);
      }
      g.putImageData(img, 0, 0);
    });
    const layers = [{ z: -3.4, s: 1.0, v: 0.03, n: 2 }, { z: -3.9, s: 1.35, v: 0.02, n: 3 }, { z: -4.4, s: 1.8, v: 0.012, n: 2 }];
    let k = 0;
    for (const L of layers) for (let i = 0; i < L.n; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6 * L.s, 0.8 * L.s), new THREE.MeshBasicMaterial({ map: cloudTex(40 + k++), transparent: true, depthWrite: false, toneMapped: false, opacity: 0.96 }));
      m.position.set(-8 + i * 4.3 + L.s * 1.5, 2.05 + ((i * 37 + k * 13) % 9) / 9 * 1.5, L.z); m.userData = { v: L.v, min: -9, max: 3.8 };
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
  const lid = new THREE.Group(); lid.position.y = 0.415; jar.add(lid); // not part of the glass: it stays put when the jar tips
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
  const pellets = new THREE.Group(); jarBody.add(pellets); // the notes ride inside the glass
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
    for (const [id, m] of pelletById) if (!keep.has(id)) { m.removeFromParent(); pelletById.delete(id); }
    for (const note of notes) {
      if (opts2.skip && opts2.skip === note.id) continue;
      const m = pelletById.get(note.id) || makePellet(note);
      if (m.parent !== pellets) pellets.attach(m);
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

  /* ---------- daylight: a faint beam through the window and dust drifting in it */
  {
    const dir = new THREE.Vector3().subVectors(sun.target.position, sun.position).normalize();
    const x0 = WIN.x - WIN.w / 2 + 0.05, x1 = WIN.x + WIN.w / 2 - 0.05, y0 = WIN.y - WIN.h / 2 + 0.05, y1 = WIN.y + WIN.h / 2 - 0.05, z = -0.1;
    const toFloor = p => p.clone().addScaledVector(dir, p.y / -dir.y);
    const A = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => new THREE.Vector3(x, y, z));
    const B = A.map(toFloor);
    const pos = [], uv = [];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; pos.push(...A[i].toArray(), ...A[j].toArray(), ...B[j].toArray(), ...A[i].toArray(), ...B[j].toArray(), ...B[i].toArray()); uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const beam = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying vec2 vUv; void main(){ float edge = pow(sin(3.14159 * vUv.x), 1.5); float fade = pow(1.0 - vUv.y, 2.2) * smoothstep(0.0, 0.08, vUv.y); gl_FragColor = vec4(vec3(1.0, 0.95, 0.84) * 0.016 * edge * fade, 1.0);\n#include <colorspace_fragment>\n}'
    }));
    beam.renderOrder = 8; room.add(beam);
  }
  const dust = (() => {
    const N = lowPower ? 70 : 150, r = rng(123), p = new Float32Array(N * 3), seed = new Float32Array(N);
    const box = { x0: -2.9, x1: -0.2, y0: 0.15, y1: 2.9, z0: 0.15, z1: 2.4 };
    for (let i = 0; i < N; i++) { p[i * 3] = lerp(box.x0, box.x1, r()); p[i * 3 + 1] = lerp(box.y0, box.y1, r()); p[i * 3 + 2] = lerp(box.z0, box.z1, r()); seed[i] = r() * 100; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const tex = canvasTex(32, 32, (c, w) => { const grd = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); grd.addColorStop(0, 'rgba(255,250,235,1)'); grd.addColorStop(1, 'rgba(255,250,235,0)'); c.fillStyle = grd; c.fillRect(0, 0, w, w); });
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ map: tex, size: 0.014, sizeAttenuation: true, transparent: true, opacity: 0.55, depthWrite: false, color: '#FFF7E6' }));
    room.add(pts); return { p, seed, box, g, N };
  })();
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

  /* ---------- wind: a steady breeze that wanders, with gusts now and then. It reaches things further from the window later. */
  const nBreeze = makeNoise(11), nTurb = makeNoise(29), nTurb2 = makeNoise(53);
  const WIND_FROM = WIN.x + WIN.w / 2, WIND_SPEED = 2.2;
  const gustShape = x => (x <= 0 ? 0 : 1.9 * (1 - Math.exp(-x / 0.7)) * Math.exp(-x / 2.4)); // quick rise, slow fade, peak about 1
  function gust(at = state.t) { state.gusts.push(at); state.gusts = state.gusts.filter(g => state.t - g < 14); }
  function windAt(x) {
    const t = state.t - Math.max(0, x - WIND_FROM) / WIND_SPEED;
    let g = 0; for (const t0 of state.gusts) g = Math.max(g, gustShape(t - t0));
    return (state.reduced ? 0.08 : 0.16 + 0.1 * nBreeze(t * 0.21)) + (state.reduced ? 0.2 : 1) * g;
  }
  const turb = (t, ph = 0) => nTurb(t * 2.3 + ph) * 0.65 + nTurb2(t * 5.7 + ph) * 0.35;

  /* ---------- per-frame updates */
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), ax = new THREE.Vector3(1, 0, 0);
  curtains.forEach((c, i) => { c.userData.billow = spring(0.55, 0.3); c.userData.sway = spring(0.42, 0.22); c.userData.ph = i * 2.1; });
  quoteNotes.forEach(q => { q.userData.sp = spring(2.1 + q.userData.phase * 0.1, 0.18); });
  const tagSpring = spring(0.9, 0.08);
  let lastSec = -1, tick = 0;
  function update(dt) {
    state.t += dt;
    const T = state.t;
    for (let i = tweens.length - 1; i >= 0; i--) { const tw = tweens[i]; const p = clamp((T - tw.t0) / tw.dur, 0, 1); tw.fn(tw.e(p), p); if (p >= 1) { tweens.splice(i, 1); tw.res(); } }
    if (!state.reduced && T > state.nextGust) { gust(); state.nextGust = T + 6 + Math.random() * 8; }
    for (const c of clouds) { c.position.x += c.userData.v * dt * (state.reduced ? 0.3 : 1); if (c.position.x > c.userData.max) c.position.x = c.userData.min; }
    const wCurtain = windAt(WIND_FROM), wNotes = windAt(0), wPlant = windAt(TABLE.x), wJar = windAt(JAR.x);
    // springs are stepped in small slices so they stay stable on slow devices too
    const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
    for (let s = 0; s < n; s++) {
      for (const c of curtains) { stepSpring(c.userData.billow, wCurtain * 0.2, h); stepSpring(c.userData.sway, wCurtain * 0.085 + turb(T, c.userData.ph) * 0.02 * wCurtain, h); }
      for (const q of quoteNotes) stepSpring(q.userData.sp, 0.014 + wNotes * 0.022 * (0.85 + 0.3 * turb(T, q.userData.phase)), h);
      stepSpring(tagSpring, turb(T, 7) * wJar * 0.12, h);
      plant.step(T, wPlant, h);
    }
    // curtains: the hem moves most, a soft ripple runs up the cloth while the breeze lasts
    for (const c of curtains) {
      const pos = c.geometry.attributes.position, b = c.userData.base, H2 = c.userData.h / 2, bi = c.userData.billow.x, sw = c.userData.sway.x;
      for (let i = 0; i < pos.count; i++) {
        const x = b[i * 3], y = b[i * 3 + 1]; const v = clamp((H2 - y) / c.userData.h, 0, 1), u = x / 0.5 + 0.5;
        const pleat = 0.028 * Math.sin(u * Math.PI * 6);
        const ripple = 0.014 * wCurtain * v * Math.sin(5.5 * v - 2.6 * T + u * 1.7 + c.userData.ph);
        pos.setXYZ(i, x + sw * Math.pow(v, 1.3), y, b[i * 3 + 2] + pleat + bi * Math.pow(v, 1.4) * (0.85 + 0.15 * Math.sin(u * 3 + T * 0.7)) + ripple);
      }
      pos.needsUpdate = true; c.geometry.computeVertexNormals();
    }
    for (const q of quoteNotes) {
      const pos = q.geometry.attributes.position, b = q.userData.base, lift = q.userData.sp.x;
      for (let i = 0; i < pos.count; i++) { const x = b[i * 3], y = b[i * 3 + 1]; const k = clamp((-0.03 - y) / 0.16, 0, 1); pos.setZ(i, k * k * lift * (1 + x * 1.2)); }
      pos.needsUpdate = true; q.geometry.computeVertexNormals();
    }
    plant.pose();
    tag.rotation.z = tagSpring.x;
    // dust drifts slowly, rises a little in the warm light, and is carried by the breeze
    { const p = dust.p, B = dust.box, wD = windAt(-1.5);
      for (let i = 0; i < dust.N; i++) { const s = dust.seed[i];
        p[i * 3] += (0.012 * nTurb(T * 0.15 + s) + wD * 0.05) * dt; p[i * 3 + 1] += (0.01 * nTurb2(T * 0.13 + s) + 0.004) * dt; p[i * 3 + 2] += 0.01 * nTurb(T * 0.11 + s + 50) * dt;
        if (p[i * 3] > B.x1) p[i * 3] = B.x0; if (p[i * 3 + 1] > B.y1) p[i * 3 + 1] = B.y0; if (p[i * 3 + 1] < B.y0) p[i * 3 + 1] = B.y1; if (p[i * 3 + 2] > B.z1 || p[i * 3 + 2] < B.z0) p[i * 3 + 2] = lerp(B.z0, B.z1, (s % 1)); }
      dust.g.attributes.position.needsUpdate = true; }
    // the clock's second hand steps once a second, like a real quartz clock
    const d = new Date(), sec = d.getSeconds(), min = d.getMinutes() + sec / 60, hr = (d.getHours() % 12) + min / 60;
    if (sec !== lastSec) { lastSec = sec; tick = 0; } tick = Math.min(1, tick + dt / 0.12);
    const sAng = (sec - 1 + ease.out(tick)) / 60 * TAU;
    clock.userData.s.rotation.z = -sAng; clock.userData.m.rotation.z = -min / 60 * TAU; clock.userData.h.rotation.z = -hr / 12 * TAU;
    placeCamera(dt);
  }

  /* ---------- plant: each stem is a damped spring, so it lags behind a gust and settles slowly */
  function buildPlant() {
    const group = new THREE.Group();
    const potMat = new THREE.MeshStandardMaterial({ color: '#B9694A', roughness: 0.82 });
    const pot = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.075, 0], [0.082, 0.01], [0.104, 0.17], [0.118, 0.172], [0.12, 0.21], [0.108, 0.212], [0.1, 0.2]].map(([r, y]) => new THREE.Vector2(r, y)), 48), potMat);
    pot.castShadow = pot.receiveShadow = true; group.add(pot);
    const soil = new THREE.Mesh(new THREE.CircleGeometry(0.1, 32), new THREE.MeshStandardMaterial({ color: '#3F2E22', roughness: 1 })); soil.rotation.x = -Math.PI / 2; soil.position.y = 0.19; group.add(soil);
    const leafShape = (L, W) => { const s = new THREE.Shape(); s.moveTo(0, 0); s.bezierCurveTo(W, L * 0.22, W * 0.85, L * 0.72, 0, L); s.bezierCurveTo(-W * 0.85, L * 0.72, -W, L * 0.22, 0, 0); return s; };
    const leafGeo = (L, W) => { const g = new THREE.ShapeGeometry(leafShape(L, W), 10); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, -0.22 * L * Math.pow(y / L, 2) + 0.35 * Math.abs(x)); } g.computeVertexNormals(); return g; };
    const greens = ['#3D8A4A', '#4C9A55', '#2F7640', '#5AA862'].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.62, side: THREE.DoubleSide }));
    const stemMat = new THREE.MeshStandardMaterial({ color: '#3A7D43', roughness: 0.65 });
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
      let heavy = 1;
      if (tip === 'leaf') { const L = 0.12 + r() * 0.07; const leaf = new THREE.Mesh(leafGeo(L, L * 0.46), greens[Math.floor(r() * 4)]); leaf.rotation.x = 0.2; leaf.rotation.y = (r() - 0.5) * 0.8; leaf.castShadow = true; end.add(leaf); end.userData.leaf = leaf; end.userData.ry = leaf.rotation.y; }
      else {
        heavy = 1.35; const head = new THREE.Group(); end.add(head);
        const petalMat = new THREE.MeshStandardMaterial({ color: tip === 'pink' ? '#F2A0B6' : '#FBFAF6', roughness: 0.6, side: THREE.DoubleSide });
        for (let p = 0; p < 12; p++) { const pm = new THREE.Mesh(new THREE.CircleGeometry(0.012, 10), petalMat); pm.scale.set(0.8, 2.4, 1); pm.position.set(Math.cos(p / 12 * TAU) * 0.026, 0, Math.sin(p / 12 * TAU) * 0.026); pm.rotation.set(-Math.PI / 2 + 0.25, 0, -p / 12 * TAU + Math.PI / 2); pm.castShadow = true; head.add(pm); }
        const ctr = new THREE.Mesh(new THREE.SphereGeometry(0.013, 16, 10), new THREE.MeshStandardMaterial({ color: '#E0A82E', roughness: 0.7 })); ctr.scale.y = 0.6; head.add(ctr);
        head.rotation.x = 0.35; end.userData.flower = head;
        const side = new THREE.Mesh(leafGeo(0.07, 0.03), greens[1]); side.position.y = -segLen * 1.2; side.rotation.set(0.9, 0, 0); parent.add(side);
      }
      // wind bends every stem away from the window (+x), whatever direction the stem leans
      const axis = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), az);
      const f = (0.75 + r() * 0.55) / Math.sqrt(heavy);
      stems.push({ chain, lean, axis, phase: r() * 40, end, gain: (0.2 + r() * 0.12) / heavy, bend: spring(f, 0.2), flutter: spring(2.6 + r() * 1.8, 0.12), nod: spring(f * 1.4, 0.15) });
    };
    for (let i = 0; i < 14; i++) addStem(i / 14 * TAU + r() * 0.3, 0.3 + r() * 0.5, 3, 0.06 + r() * 0.04, 'leaf');
    addStem(0.4, 0.12, 4, 0.09, 'daisy'); addStem(2.6, 0.18, 4, 0.085, 'pink'); addStem(4.4, 0.1, 4, 0.095, 'daisy'); addStem(5.6, 0.2, 4, 0.08, 'pink');
    const W3 = [0.5, 0.3, 0.2], W4 = [0.4, 0.3, 0.2, 0.1];
    return {
      group,
      step(T, w, h) { for (const s of stems) {
        stepSpring(s.bend, w * s.gain * (1 + 0.25 * turb(T, s.phase)), h);
        stepSpring(s.flutter, turb(T * 1.6, s.phase + 9) * w * 0.3, h);
        stepSpring(s.nod, turb(T, s.phase + 21) * w * 0.12, h);
      } },
      pose() { for (const s of stems) {
        const wts = s.chain.length === 3 ? W3 : W4;
        s.chain.forEach((seg, k) => {
          q1.setFromAxisAngle(ax, k === 0 ? s.lean : s.lean * 0.35);
          q2.setFromAxisAngle(s.axis, s.bend.x * wts[k] * 2.2);
          seg.quaternion.copy(q2).multiply(q1);
        });
        if (s.end.userData.leaf) { s.end.userData.leaf.rotation.y = s.end.userData.ry + s.flutter.x; s.end.userData.leaf.rotation.x = 0.2 + s.nod.x; }
        if (s.end.userData.flower) s.end.userData.flower.rotation.z = s.nod.x + s.flutter.x * 0.3;
      } }
    };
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

  /* ---------- big moments: real-world motion (no bounces): lift, set down, fall with gravity, settle */
  // the cork is lifted straight up, carried aside and laid on the desk next to the jar
  const LID_REST = new THREE.Vector3(0.33, 0.009, 0.17), LID_HOME = new THREE.Vector3(0, 0.415, 0);
  let lidOut = false;
  function lidPath(k) { // 0 = on the jar, 1 = resting on the desk
    const up = 0.07, a = clamp(k / 0.3, 0, 1), b = clamp((k - 0.3) / 0.45, 0, 1), c = clamp((k - 0.75) / 0.25, 0, 1);
    const x = lerp(0, LID_REST.x, ease.inOut(b)), z = lerp(0, LID_REST.z, ease.inOut(b));
    const y = k < 0.3 ? lerp(LID_HOME.y, LID_HOME.y + up, ease.inOut(a)) : k < 0.75 ? LID_HOME.y + up + 0.02 * Math.sin(b * Math.PI) : lerp(LID_HOME.y + up, LID_REST.y, ease.inOut(c));
    lid.position.set(x, y, z); lid.rotation.set(0, 0, 0.08 * Math.sin(Math.min(1, k * 1.4) * Math.PI));
  }
  async function openLid() { if (lidOut) return; lidOut = true; await tween(0.95, k => lidPath(k), t => t); }
  async function closeLid() { if (!lidOut) return; await tween(0.85, k => lidPath(1 - k), t => t); lid.position.copy(LID_HOME); lid.rotation.set(0, 0, 0); lidOut = false; }
  // free fall from the mouth onto the pile, then a short, damped settle
  function fall(m, from, L, dur = 0.42) {
    const r0 = m.rotation.clone(), wob = (hashStr(m.userData.id || 'x') % 100) / 100 - 0.5;
    return tween(dur + 0.3, (k, p) => {
      const tf = Math.min(1, p * (dur + 0.3) / dur), ts = Math.max(0, (p * (dur + 0.3) - dur) / 0.3);
      m.position.lerpVectors(from, L.pos, tf * tf); // gravity: distance grows with time squared
      const settle = ts > 0 ? Math.exp(-6 * ts) * Math.cos(ts * 14) * 0.12 * wob : 0;
      m.rotation.set(lerp(r0.x, L.rot.x, ease.out(tf)) + settle, lerp(r0.y, L.rot.y, ease.out(tf)), lerp(r0.z, L.rot.z, ease.out(tf)) + settle * 0.6);
    }, t => t).then(() => { m.position.copy(L.pos); m.rotation.copy(L.rot); });
  }
  async function dropIn(note, notes) {
    setNotes(notes, { skip: note.id });
    const m = pelletById.get(note.id) || makePellet(note); m.material = pelletMat[note.color] || pelletMat.yellow;
    const L = layout.get(note.id); m.scale.setScalar(L.s); m.visible = true;
    m.position.set(0, 0.47, 0); m.rotation.set(0.5, L.rot.y - 0.6, 0.25);
    await fall(m, m.position.clone(), L, 0.42 + (0.47 - L.pos.y) * 0.25);
  }
  // monthly review: the month's notes are taken out of the jar, one after another
  async function liftOut(ids) {
    const ms = ids.map(id => pelletById.get(id)).filter(Boolean);
    await Promise.all(ms.map((m, i) => wait(i * 0.09).then(() => {
      const from = m.position.clone(), s0 = m.scale.x, r0 = m.rotation.clone();
      return tween(0.8, k => {
        const up = ease.inOut(k); m.position.set(lerp(from.x, 0, Math.min(1, up * 1.6)), lerp(from.y, 0.85, up), lerp(from.z, 0.12, up));
        m.rotation.set(lerp(r0.x, 0, up), r0.y, lerp(r0.z, 0, up)); m.scale.setScalar(s0 * (1 - 0.85 * ease.in(k)));
      }, t => t).then(() => { m.visible = false; m.scale.setScalar(s0); });
    })));
  }
  async function putBack(ids, notes) {
    for (const id of ids) { const m = pelletById.get(id); if (m) m.visible = false; }
    layout = computeLayout(notes);
    for (const [id, L] of layout) { const m = pelletById.get(id); if (m && !ids.includes(id)) { m.position.copy(L.pos); m.rotation.copy(L.rot); m.scale.setScalar(L.s); } }
    await Promise.all(ids.map((id, i) => wait(i * 0.07).then(() => {
      const m = pelletById.get(id), L = layout.get(id); if (!m || !L) return;
      m.visible = true; m.scale.setScalar(L.s); m.position.set((i % 3 - 1) * 0.02, 0.47, 0); m.rotation.set(0.4, L.rot.y + 0.5, 0.2);
      return fall(m, m.position.clone(), L, 0.4 + (0.47 - L.pos.y) * 0.25);
    })));
  }
  // year review: the jar tips over its edge, the notes slide out and come to rest on the desk
  const PIVOT = new THREE.Vector3(-0.162, 0, 0), tmpV = new THREE.Vector3();
  function tilt(angle) { jarBody.rotation.z = angle; tmpV.copy(PIVOT).applyAxisAngle(new THREE.Vector3(0, 0, 1), angle); jarBody.position.copy(PIVOT).sub(tmpV); }
  const TIP = 1.5; // the jar ends up almost on its side, mouth just above the desk
  async function pourOut() {
    await openLid();
    await tween(1.3, k => tilt(TIP * ease.inOut(k)), t => t);
    const ms = [...pelletById.values()].filter(m => m.visible).sort((a, b) => b.position.y - a.position.y); // the top of the pile reaches the mouth first
    const r = rng(99);
    const mouth = new THREE.Vector3(-0.56, 0.2, 0);
    await Promise.all(ms.map((m, i) => wait(Math.min(2.2, i * 0.035 + r() * 0.06)).then(() => {
      jar.attach(m); // leave the glass: from here the note moves in the room, not with the jar
      const from = m.position.clone(), r0 = m.rotation.clone();
      const land = new THREE.Vector3(-0.64 - r() * 0.12, 0.0075, r() * 0.28), stop = land.clone().add(new THREE.Vector3(-0.02 - r() * 0.05, 0, (r() - 0.5) * 0.05)), yaw = r() * TAU;
      m.userData.home = true;
      return tween(1.0, (k, p) => {
        if (p < 0.45) { const u = p / 0.45; m.position.lerpVectors(from, mouth.clone().add(new THREE.Vector3(0, 0, from.z * 0.6)), ease.in(u)); } // slides along the glass
        else if (p < 0.72) { const u = (p - 0.45) / 0.27; const a = mouth.clone().add(new THREE.Vector3(0, 0, from.z * 0.6)); m.position.set(lerp(a.x, land.x, u), lerp(a.y, land.y, u * u), lerp(a.z, land.z, u)); } // drops
        else { const u = (p - 0.72) / 0.28; m.position.lerpVectors(land, stop, ease.out(u)); } // slides a little and stops
        const q = Math.min(1, p * 1.3); m.rotation.set(lerp(r0.x, 0, q), lerp(r0.y, yaw, ease.out(p)), lerp(r0.z, 0, q));
      }, t => t);
    })));
    await tween(1.0, k => tilt(TIP * (1 - ease.inOut(k))), t => t);
  }
  async function pourBack(notes) {
    const ms = [...pelletById.values()];
    layout = computeLayout(notes);
    await Promise.all(ms.map((m, i) => wait(Math.min(1.6, i * 0.03)).then(() => {
      const L = layout.get(m.userData.id); if (!L) return;
      if (m.parent !== pellets) pellets.attach(m); // the jar is upright again, so both spaces match
      const from = m.position.clone(), top = new THREE.Vector3((i % 3 - 1) * 0.02, 0.5, 0), r0 = m.rotation.clone();
      return tween(0.6, k => { const u = ease.inOut(k); m.position.set(lerp(from.x, top.x, u), lerp(from.y, top.y, u) + Math.sin(k * Math.PI) * 0.05, lerp(from.z, top.z, u)); m.rotation.set(lerp(r0.x, 0.4, u), r0.y, r0.z); }, t => t)
        .then(() => fall(m, top.clone(), L, 0.4 + (0.5 - L.pos.y) * 0.25)).then(() => { m.scale.setScalar(L.s); m.userData.home = false; });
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
    // for tests: where the clickable things are on screen
    anchors() { const box = new THREE.Box3(), c = new THREE.Vector3(); const at = o => { box.setFromObject(o); box.getCenter(c); return toScreen(c); };
      return { pad: at(clickables.find(o => o.userData.action === 'new')), jar: at(glass), quotes: quoteNotes.map(at) }; },
    // for tests: a few moving values, to check the motion stays continuous
    probe() { const c = curtains[0].geometry.attributes.position; return { curtain: c.getZ(c.count - 1), curtainX: c.getX(c.count - 1), plant: plant.group.children[3] ? plant.group.children[3].children[0].quaternion.toArray() : null, quote: quoteNotes[0].geometry.attributes.position.getZ(quoteNotes[0].geometry.attributes.position.count - 1), lidOut, cloud: clouds[0].position.x, lidY: lid.position.y, tilt: jarBody.rotation.z, onDesk: [...pelletById.values()].filter(m => m.parent === jar).length, pellets: pelletById.size, visiblePellets: [...pelletById.values()].filter(m => m.visible).length }; }
  };
}
