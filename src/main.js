import * as THREE from 'three';
import '@fontsource/fredoka/400.css';
import '@fontsource/fredoka/600.css';
import '@fontsource/fredoka/700.css';
import './style.css';
import { decodeSexo, decodeNome } from '../shared/codec.js';
import { limparNome } from '../shared/nome.js';
import { BufferGeometryUtils } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Garante que a fonte esteja carregada antes de desenhar texto nas texturas (blocos, placas, rótulos).
try {
  await Promise.all([
    document.fonts.load('700 170px Fredoka'),
    document.fonts.load('700 34px Fredoka'),
    document.fonts.load('600 38px Fredoka')
  ]);
} catch (e) { /* segue com a fonte reserva */ }

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* =========================================================
   ESTADO GLOBAL E TELA DO SEGREDO (não depende do 3D)
   ========================================================= */
let SECRET = null, NOME = '', REHEARSAL = false;
let state = 'secret';                 // secret | lobby | countdown | play | reveal
// build:single (offline): o sexo é digitado na hora. Build web: vem do servidor a partir do código secreto.
const OFFLINE = import.meta.env.MODE === 'single';
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
function parseSecret(s) {
  s = norm(s);
  if (['menino', 'o', 'boy', 'azul'].includes(s)) return 'o';
  if (['menina', 'a', 'girl', 'rosa'].includes(s)) return 'a';
  return null;
}
function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); setTimeout(() => t.classList.remove('on'), 3400); }


/* =========================================================
   CONSTANTES
   ========================================================= */
const HW = 0.4, PH = 1.4;                       // meia largura e altura do jogador
const GRAV = 26, JUMP = 10, SPEED = 6.5, LEASH = 15;
const E = 0.001, E2 = 0.002;
const BS = 1.6;                                  // tamanho dos blocos
const LETTERS = ['M', 'E', 'N', 'I', 'N'];
const OWNER = [0, 1, 0, 1, 0, -1];
const NAMES = ['Papai', 'Mamãe'];
const PCOL = [
  { color: '#ff8a3d', dark: '#c8601a', over: '#6b4423', css: '#e8710a' },
  { color: '#a45ee0', dark: '#7a3fb0', over: '#34495e', css: '#8e44ad' }
];
const BOY = ['#4aa3ff', '#8cc8ff', '#ffffff', '#ffe066', '#2f6fed', '#a5d8ff'];
const GIRL = ['#ff7eb6', '#ffb3d4', '#ffffff', '#ffe066', '#e84393', '#ffd6e8'];
const ZS = [-2, -20, -46, -86, -114, -146, -180];  // início de cada fase
// Novidades: cada uma tem uma chave. Trocando para false o jogo volta à versão anterior, sem mexer em mais nada.
const PISTAS_LIGADAS = true;   // trecho em tela dividida (Papai × Mamãe) entre a fase 2 e a fase 3
const BONUS_LIGADO = true;     // fase bônus da Sofia (irmã mais velha), depois da memória e antes do bloco final
const CHAVES_LIGADAS = true;   // três chaves (Papai, Mamãe, Sofia) abrem o ovo dourado, que substitui o último bloco
const PERSONAGENS_NOVOS = true;      // modelo novo dos três personagens: animação 3D simpática (cabeça maior, olhos grandes, sorriso com dentes, cabelo e roupas de cada um). Desligada: o modelo anterior
const PERSONAGENS_LIGADOS = true;   // Papai, Mamãe e Sofia com proporção, rosto e animações de gente (desligada: os bonequinhos de antes)
const ENTARDECER_LIGADO = false;    // céu de entardecer, luz quente, silhueta de cidade e neon (desligada: o céu claro de antes). Vem DESLIGADA: fps da tela dividida abaixo de 40 (ver README)
// Dados da Sofia (11 anos): gosta de vôlei e música; rabo de cavalo; uniforme de vôlei com joelheiras e fone no pescoço.
// (Só esse tema está desenhado; o número da camisa vem da idade, que também ajusta o ritmo: até 7 anos mais devagar, 11 é o normal.)
const SOFIA = { nome: 'Sofia', idade: 11, gosta: 'vôlei e música', cabelo: 'rabo de cavalo', roupa: 'uniforme de vôlei, joelheiras e fone no pescoço' };
const KB = {
  wasd:   { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS', jump: 'Space', hold: 'KeyE', label: 'TECLADO 1 (WASD)' },
  arrows: { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown', jump: 'Enter', hold: 'ShiftRight', label: 'TECLADO 2 (SETAS)' }
};

/* =========================================================
   RENDERER, CENA, LUZES
   ========================================================= */
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance' });
} catch (e) { $('fatal').hidden = false; throw e; }
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const MAXANI = Math.min(8, renderer.capabilities && renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 500);
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize); resize();

function gradTex(stops) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  stops.forEach(([o, col]) => gr.addColorStop(o, col));
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  return new THREE.CanvasTexture(c);
}
// entardecer: o degradê tem o horizonte no meio (t = 0,5) e é deslocado a cada quadro para o horizonte real (ceuPara)
scene.background = ENTARDECER_LIGADO
  ? gradTex([[0, '#1b2262'], [0.18, '#2d3580'], [0.32, '#4b3f8c'], [0.4, '#76507a'], [0.44, '#a85d55'], [0.48, '#e0743f'], [0.52, '#ff9d4a'], [0.57, '#ffc477'], [0.65, '#ffd9a0'], [1, '#ffd9a0']])
  : gradTex([[0, '#74c3ff'], [0.55, '#cdeeff'], [1, '#fff1de']]);
scene.fog = new THREE.Fog(ENTARDECER_LIGADO ? 0xf2a572 : 0xd4efff, 55, 240);
const HEMI_COR = ENTARDECER_LIGADO ? 0xffdcc0 : 0xffffff, HEMI_I = ENTARDECER_LIGADO ? 0.66 : 0.62, SUN_I = ENTARDECER_LIGADO ? 0.62 : 0.55;

const hemi = new THREE.HemisphereLight(HEMI_COR, ENTARDECER_LIGADO ? 0x7d68ae : 0xa9b6d6, HEMI_I);
const sun = new THREE.DirectionalLight(ENTARDECER_LIGADO ? 0xffb070 : 0xfff0d8, SUN_I);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005;
Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 140 });
scene.add(hemi, sun, sun.target);
const glow = new THREE.PointLight(0xffe9a8, 0, 28); scene.add(glow);

/* =========================================================
   MATERIAIS E UTILIDADES
   ========================================================= */
const matCache = {};
function lam(color, extra) {
  const k = color + (extra ? JSON.stringify(extra) : '');
  return matCache[k] || (matCache[k] = new THREE.MeshLambertMaterial(Object.assign({ color: new THREE.Color(color) }, extra || {})));
}
function rr(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function faceTex(ch, c1, c2, fg, sh) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, c1); gr.addColorStop(1, c2); g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  g.lineWidth = 14; g.strokeStyle = 'rgba(0,0,0,.22)'; g.strokeRect(7, 7, 242, 242);
  g.lineWidth = 6; g.strokeStyle = 'rgba(255,255,255,.6)'; g.strokeRect(20, 20, 216, 216);
  [[28, 28], [228, 28], [28, 228], [228, 228]].forEach(([x, y]) => { g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); });
  g.font = '700 170px Fredoka, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = sh; g.fillText(ch, 134, 144); g.fillStyle = fg; g.fillText(ch, 128, 138);
  const t = new THREE.CanvasTexture(c); t.anisotropy = MAXANI; return t;
}
function makeLabel(text, color, w, h) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,.94)'; rr(g, 4, 4, 248, 56, 28); g.fill();
  g.lineWidth = 6; g.strokeStyle = color; g.stroke();
  g.font = '700 34px Fredoka, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#2b2540'; g.fillText(text, 128, 35);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false, fog: false }));
  s.scale.set(w, h, 1); s.renderOrder = 20; return s;
}
function makeBoard(title, sub, w, h) {
  const c = document.createElement('canvas'); c.width = 640; c.height = Math.round(640 * h / w);
  const g = c.getContext('2d');
  g.fillStyle = '#fff8e8'; rr(g, 6, 6, c.width - 12, c.height - 12, 34); g.fill();
  g.lineWidth = 10; g.strokeStyle = '#e8a53c'; g.stroke();
  const fit = (txt, px, wt) => { g.font = wt + ' ' + px + 'px Fredoka, system-ui, sans-serif'; const mw = g.measureText && g.measureText(txt), w0 = mw && mw.width; return w0 && w0 > c.width - 70 ? Math.floor(px * (c.width - 70) / w0) : px; };   // título comprido encolhe até caber na placa
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#2b2540';
  g.font = '700 ' + fit(title, 58, 700) + 'px Fredoka, system-ui, sans-serif'; g.fillText(title, c.width / 2, c.height * 0.38);
  g.font = '600 ' + fit(sub, 38, 600) + 'px Fredoka, system-ui, sans-serif'; g.fillStyle = '#6a5f8a'; g.fillText(sub, c.width / 2, c.height * 0.72);
  const t = new THREE.CanvasTexture(c); t.anisotropy = MAXANI;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, fog: false, transparent: true, alphaTest: 0.1 }));   // cantos arredondados transparentes (antes saíam pretos)
}

/* =========================================================
   SÓLIDOS (colisão AABB) E MOVEDORES
   ========================================================= */
const solids = [], movers = [];
const THEME = {
  grass: { top: '#9be3a8', side: '#e7b98a' },
  mint:  { top: '#8fe3d0', side: '#d9ad86' },
  peach: { top: '#ffd1a8', side: '#d9ad86' },
  gold:  { top: '#ffd36e', side: '#e39b55' },
  lav:   { top: '#c4b0ff', side: '#8f7fc9' },
  gate:  { top: '#ffb454', side: '#ff9f2e' },
  tech:  { top: '#22345c', side: '#10182e' },     // pista do Papai (tecnologia)
  admin: { top: '#d9e2ee', side: '#8a98ad' }      // pista da Mamãe (viagens)
};
function addSolid(o) {
  const t = o.t || 1, th = THEME[o.theme || 'grass'], top = o.top || 0;
  const s = { x: o.x, y: top - t / 2, z: o.z, hx: o.w / 2, hy: t / 2, hz: o.d / 2, top: top,
    cp: !!o.cp, moving: !!o.moving, dx: 0, dy: 0, dz: 0, block: null, off: false };
  const side = lam(th.side), topM = lam(th.top), bot = lam(th.side);
  const m = new THREE.Mesh(new THREE.BoxGeometry(o.w, t, o.d), [side, side, topM, bot, side, side]);
  m.position.set(s.x, s.y, s.z); m.castShadow = true; m.receiveShadow = true; scene.add(m); s.mesh = m;
  if (o.cone) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(Math.min(o.w, o.d) * 0.55, 5, 10), side);
    cone.rotation.x = Math.PI; cone.position.y = -t / 2 - 2.5; m.add(cone);
  }
  solids.push(s); return s;
}
function addMover(s, fn) { movers.push({ s, fn }); }
function updateMovers(dt) {
  for (const m of movers) {
    const s = m.s, ox = s.x, oy = s.y, oz = s.z;
    m.fn(s, dt);
    s.dx = s.x - ox; s.dy = s.y - oy; s.dz = s.z - oz; s.top = s.y + s.hy;
    s.mesh.position.set(s.x, s.y, s.z);
  }
}
function ov(p, s) {
  return !s.off && Math.abs(p.x - s.x) < HW + s.hx - E && Math.abs(p.z - s.z) < HW + s.hz - E &&
    p.y < s.y + s.hy - E && p.y + PH > s.y - s.hy + E;
}

/* =========================================================
   MUNDO
   ========================================================= */
let T = 0;                                  // relógio do mundo (s)
const blocks = [], plates = [], pads = [], sweepers = [], decor = [];
const world = { gate: null, elev: null, ledge: null };
const stage1 = { prog: 0, open: false, anim: 0, bar: null };
const elev = { h: 0, plate: null };
const simon = { state: 'wait', seq: [], k: 0, idx: 0, t: 0, phase: 0 };
const fin = { unlocked: false, charge: 0, bonk: [-1e9, -1e9], hb: 0, circles: [], ok: [false, false], beam: null };
const PADTONES = [329.63, 392, 440, 523.25];
const PADCOL = ['#ff5a5f', '#ffd23f', '#3ddc97', '#2ec4b6'];

function makePlate(x, z, r, color) {
  const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(color), emissive: new THREE.Color(color) });
  mat.emissive.multiplyScalar(0.1);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.16, 32), mat);
  m.position.set(x, 0.08, z); m.receiveShadow = true; scene.add(m);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.09, 8, 40), lam('#ffffff'));
  rim.rotation.x = Math.PI / 2; rim.position.set(x, 0.17, z); scene.add(rim);
  const p = { x, z, r, color, mesh: m, mat, pressed: false, rim };
  plates.push(p); return p;
}
function playerOn(x, z, r) {
  return players.some(p => p.ground && Math.hypot(p.x - x, p.z - z) < r);
}

function addBlock(i, x, z, baseTop) {
  const cy = baseTop + 2.6 + BS / 2;
  const s = { x, y: cy, z, hx: BS / 2, hy: BS / 2, hz: BS / 2, top: cy + BS / 2, cp: false, moving: false, dx: 0, dy: 0, dz: 0, block: i, off: false };
  solids.push(s);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(BS, BS, BS), blockMats(TEX.locked, '#000000'));
  mesh.position.set(x, cy, z); mesh.castShadow = true; scene.add(mesh);
  const marker = new THREE.Group();
  const col = i < 5 ? PCOL[OWNER[i]].color : '#ffe066';
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.8, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(col), fog: false }));
  arrow.rotation.x = Math.PI; marker.add(arrow);
  const lab = makeLabel(i < 5 ? NAMES[OWNER[i]].toUpperCase() : 'OS DOIS!', col, 2.5, 0.64);
  lab.position.y = 0.95; marker.add(lab);
  marker.visible = false; scene.add(marker);
  const b = { i, x, y: cy, z, s, mesh, marker, owner: OWNER[i], revealed: false, active: false, vis: 'locked', bump: 0, letter: i < 5 ? LETTERS[i] : '?' };
  s.blockRef = b; blocks.push(b); return b;
}
function blockMats(tex, emissive) {
  const side = new THREE.MeshLambertMaterial({ map: tex, emissive: new THREE.Color(emissive) });
  const tb = new THREE.MeshLambertMaterial({ color: 0xf2f0ff, emissive: new THREE.Color(emissive) });
  return [side, side, tb, tb, side, side];
}
const TEX = {};
function buildTextures() {
  TEX.locked = faceTex('?', '#d4d4e2', '#a3a3bb', '#ffffff', '#6d6d85');
  TEX.active = faceTex('?', '#ffd75a', '#f2a516', '#ffffff', '#a85800');
  LETTERS.forEach(ch => { if (!TEX[ch]) TEX[ch] = faceTex(ch, '#fffbe6', '#ffe9a8', '#d6361f', '#f2c85b'); });
}

function buildWorld() {
  buildTextures();

  /* --- piso inicial e fase 1 --- */
  addSolid({ x: 0, z: -6, w: 24, d: 24, t: 1.2, cp: true });                  // z -18..6
  addSolid({ x: 0, z: -33, w: 24, d: 30, t: 1.2, cp: true, theme: 'mint' });   // z -48..-18
  makePlate(-6, -26, 1.7, PCOL[0].color); makePlate(6, -26, 1.7, PCOL[1].color);
  const gate = addSolid({ x: 0, z: -34, w: 24, d: 1.2, top: 4, t: 4, theme: 'gate' });
  for (let k = -5; k <= 5; k++) {                                              // grades decorativas
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 4.3, 8), lam(k % 2 ? '#ffffff' : '#ff6b6b'));
    bar.position.set(k * 2.1, 0, 0.7); gate.mesh.add(bar);
  }
  world.gate = gate;
  stage1.bar = new THREE.Mesh(new THREE.BoxGeometry(1, 0.35, 0.35), new THREE.MeshBasicMaterial({ color: 0x7CFC7C, fog: false }));
  stage1.bar.position.set(0, 5.2, -34); stage1.bar.visible = false; scene.add(stage1.bar);
  addBlock(0, 0, -41, 0);

  /* --- fase 2: travessia --- */
  addSolid({ x: 0, z: -51.5, w: 6, d: 4, t: 0.8, cp: true, cone: true, theme: 'peach' });
  const m1 = addSolid({ x: 0, z: -57, w: 4, d: 4, t: 0.6, moving: true, cone: true, theme: 'gold' });
  addMover(m1, s => { s.x = 3 * Math.sin(T * 0.9); });
  addSolid({ x: 0, z: -62.5, w: 6, d: 4, t: 0.8, cp: true, cone: true, theme: 'peach' });
  const m2 = addSolid({ x: 0, z: -68, w: 4, d: 4, t: 0.6, moving: true, cone: true, theme: 'gold' });
  addMover(m2, s => { s.z = -68 + 1.0 * Math.sin(T * 1.1 + 1); });
  addSolid({ x: 0, z: -78, w: 16, d: 12, t: 1.2, cp: true, cone: true });      // z -84..-72
  addBlock(1, 0, -80, 0);

  /* --- fase 3: elevador --- */
  addSolid({ x: 0, z: -98, w: 24, d: 28, t: 1.2, cp: true });                 // z -112..-84
  makePlate(7, -89, 1.7, '#ffd23f'); elev.plate = plates[plates.length - 1];
  const el = addSolid({ x: -4, z: -94, w: 4, d: 4, top: 0.65, t: 0.6, moving: true, theme: 'lav' });
  addMover(el, s => { s.y = 0.65 + elev.h * 4.0 - s.hy; });
  world.elev = el;
  world.ledge = addSolid({ x: -4, z: -100, w: 6, d: 6, top: 4.65, t: 1.2, cone: true, theme: 'peach' });
  addBlock(2, -4, -100, 4.65);
  // coluna decorativa sob o elevador
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 5, 8), lam('#cfc7ee')); col.position.set(-4, 2.5, -90.6); scene.add(col);

  /* --- fase 4: vassouras --- */
  addSolid({ x: 0, z: -128, w: 18, d: 32, t: 1.2, cp: true, theme: 'mint' }); // z -144..-112
  addSweeper(0, -120, 14, 1.3, 0.5);
  addSweeper(0, -133, 14, -1.7, 2.0);
  addBlock(3, 0, -141, 0);

  /* --- fase 5: memória --- */
  addSolid({ x: 0, z: -160, w: 24, d: 32, t: 1.2, cp: true, theme: 'peach' }); // z -176..-144
  [-7.5, -2.5, 2.5, 7.5].forEach((x, k) => {
    const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(PADCOL[k]), emissive: new THREE.Color(PADCOL[k]) });
    mat.emissive.multiplyScalar(0.12);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.18, 32), mat);
    m.position.set(x, 0.09, -156); m.receiveShadow = true; scene.add(m);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.1, 8, 40), lam('#ffffff'));
    rim.rotation.x = Math.PI / 2; rim.position.set(x, 0.19, -156); scene.add(rim);
    pads.push({ x, z: -156, r: 1.9, k, mesh: m, mat, glow: 0, color: PADCOL[k] });
  });
  addBlock(4, 0, -172, 0);

  /* --- final --- */
  addSolid({ x: 0, z: -192, w: 28, d: 32, t: 1.2, cp: true });                // z -208..-176
  addBlock(5, 0, -196, 0);
  [-4.5, 4.5].forEach((x, i) => {
    const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(PCOL[i].color), emissive: new THREE.Color(PCOL[i].color) });
    mat.emissive.multiplyScalar(0.08);
    const d = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.14, 40), mat); d.position.set(x, 0.07, -199); d.receiveShadow = true;
    const r = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.1, 8, 48), lam('#ffffff')); r.rotation.x = Math.PI / 2; r.position.set(x, 0.16, -199);
    d.visible = r.visible = false; scene.add(d, r);
    fin.circles.push({ x, z: -199, r: 1.9, mesh: d, rim: r, mat });
  });
  fin.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 48, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xfff6c8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  fin.beam.position.set(0, 24, -196); scene.add(fin.beam);

  /* --- placas de fase, faixa e decoração --- */
  const titles = [
    ['Chá Revelação', 'Bebê a caminho!'], ['Fase 1: Botões em dupla', 'Cada um em um botão'], ['Fase 2: Travessia', 'Cuidado para não cair'],
    ['Fase 3: Elevador', 'Um segura, o outro sobe'], ['Fase 4: Vassouras', 'Pulem na hora certa'],
    ['Fase 5: Memória', 'Repitam a sequência'], ['Final', 'O grande segredo']
  ];
  const signX = [-8, -8, -8, -9, -7.5, -9, -10];
  titles.forEach(([t, s], k) => {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 3.2, 8), lam('#a9855c')); pole.position.y = 1.6; g.add(pole);
    const bd = makeBoard(t, s, 5.2, 1.7); bd.position.y = 3.3; g.add(bd);
    g.position.set(signX[k], 0, ZS[k] - 1.5); scene.add(g);
  });
  const banner = makeBoard('Chá Revelação', 'Menino ou menina?', 14, 4.2);
  banner.position.set(0, 10.5, -12); scene.add(banner); startBanner = banner; banner.userData.placaInicio = true;
  [-7.2, 7.2].forEach(x => { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 10.4, 8), lam('#a9855c')); p.position.set(x, 5.2, -12.2); scene.add(p); });

  const ABC = 'BEBÊ'.split(''), cols = ['#ffd23f', '#ff6b6b', '#3ddc97', '#a45ee0', '#ff8a3d', '#2ec4b6'];
  const cubeZ = [2, -4, -10, -24, -30, -42, -92, -104, -118, -138, -150, -168, -184, -202];
  cubeZ.forEach((z, k) => {
    const sx = k % 2 ? 1 : -1, size = 1.1 + (k % 3) * 0.25, x = sx * (solidHalfW(z) - 1.2);
    const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), lam(cols[k % cols.length]));
    m.position.set(x, size / 2, z); m.rotation.y = k * 0.7; m.castShadow = true; m.receiveShadow = true; scene.add(m);
  });

  /* --- balões, nuvens e mar de nuvens --- */
  const bc = ['#ffffff', '#ffd23f', '#ff8a3d', '#a45ee0', '#3ddc97', '#ff5a5f', '#2ec4b6'];
  for (let k = 0; k < 26; k++) {
    const g = new THREE.Group(), c = bc[k % bc.length];
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.95, 16, 12), lam(c)); b.scale.y = 1.2; b.position.y = 2.2; g.add(b);
    const str = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.2, 4), lam('#ffffff')); str.position.y = 0.9; g.add(str);
    const sx = k % 2 ? 1 : -1;
    g.position.set(sx * (15 + (k * 7) % 14), 2 + (k * 3) % 8, 4 - k * 8.4);
    g.userData = { ph: k * 1.3, base: g.position.y }; scene.add(g); decor.push(g);
  }
  const cloudMat = new THREE.MeshLambertMaterial({ color: ENTARDECER_LIGADO ? 0xfff0e0 : 0xffffff, emissive: new THREE.Color(ENTARDECER_LIGADO ? 0xb4806c : 0x9fb4d0) });
  for (let k = 0; k < 34; k++) {
    const g = new THREE.Group(), n = 3 + (k % 3);
    for (let j = 0; j < n; j++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(2 + (j % 2) * 1.2, 12, 10), cloudMat);
      s.position.set(j * 2.4 - n, (j % 2) * 0.6, (j % 3) * 0.8); g.add(s);
    }
    const sx = k % 2 ? 1 : -1;
    g.position.set(sx * (22 + (k * 11) % 34), -4 + (k * 5) % 16 - (k % 4 === 0 ? 8 : 0), 20 - k * 7);
    g.userData = { sp: 0.3 + (k % 5) * 0.12, base: g.position.x }; scene.add(g); decor.push(g);
  }
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshBasicMaterial({ color: ENTARDECER_LIGADO ? 0x84559a : 0xeaf6ff }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = -18; scene.add(sea);
}
function solidHalfW(z) { return z < -112 && z > -144 ? 9 : z < -176 ? 14 : 12; }

function addSweeper(cx, cz, len, speed, phase) {
  const g = new THREE.Group(); g.position.set(cx, 0, cz);
  const n = 7, segL = len / n;
  for (let k = 0; k < n; k++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(segL, 0.5, 0.5), lam(k % 2 ? '#ffffff' : '#ff6b6b'));
    m.position.set(-len / 2 + segL * (k + 0.5), 0.65, 0); m.castShadow = true; g.add(m);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 1.5, 20), lam('#ffd23f')); hub.position.y = 0.75; hub.castShadow = true; g.add(hub);
  scene.add(g);
  sweepers.push({ cx, cz, len, speed, ang: phase, g });
}

/* =========================================================
   PERSONAGENS
   ========================================================= */
function buildChar(c, mama) {
  const g = new THREE.Group(), skin = lam('#ffd2ac');
  const add = (m, x, y, z) => { m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.4, 0.7, 18), lam(c.color)), 0, 0.64, 0);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.43, 0.38, 18), lam(c.over)), 0, 0.38, 0);
  add(new THREE.Mesh(new THREE.SphereGeometry(0.36, 24, 18), skin), 0, 1.2, 0);
  add(new THREE.Mesh(new THREE.SphereGeometry(0.385, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), lam(c.color)), 0, 1.25, 0);
  add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.32), lam(c.dark)), 0, 1.27, 0.4);
  const eg = new THREE.SphereGeometry(0.055, 10, 8), em = lam('#1b1b2f');
  add(new THREE.Mesh(eg, em), -0.13, 1.2, 0.33); add(new THREE.Mesh(eg, em), 0.13, 1.2, 0.33);
  add(new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), lam('#f0a77c')), 0, 1.12, 0.36);
  if (mama) {
    add(new THREE.Mesh(new THREE.SphereGeometry(0.37, 20, 14), lam('#6b3f1d')), 0, 1.2, -0.08);
    add(new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), lam('#6b3f1d')), 0, 1.1, -0.42);
    add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), lam('#ff6fa5')), 0, 1.33, -0.3);
  } else {
    add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.07), lam('#4a2a10')), 0, 1.07, 0.36);
  }
  const mkArm = sx => {
    const a = new THREE.Group(); a.position.set(sx * 0.46, 0.92, 0);
    const u = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), lam(c.color)); u.position.y = -0.2; u.castShadow = true; a.add(u);
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), skin); h.position.y = -0.4; h.castShadow = true; a.add(h);
    g.add(a); return a;
  };
  const armL = mkArm(-1), armR = mkArm(1);
  const mkFoot = sx => {
    const f = new THREE.Group(); f.position.set(sx * 0.17, 0.14, 0);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.38), lam('#4a2a10')); m.position.set(0, -0.06, 0.05); m.castShadow = true; f.add(m);
    g.add(f); return f;
  };
  const footL = mkFoot(-1), footR = mkFoot(1);
  const lab = makeLabel(c.name, c.css, 1.7, 0.43); lab.position.y = 2.15; g.add(lab);
  return { g, armL, armR, footL, footR };
}

/* =========================================================
   PERSONAGENS COM CARA DE GENTE (PERSONAGENS_LIGADOS)
   Proporção de gente (cabeça pequena, pescoço, tronco, braços e pernas articulados, mãos e tênis), rosto com olhos que piscam,
   sobrancelhas, nariz e boca, e quatro animações: andar, pular, segurar (○) e comemorar. Tudo modelado aqui, sem arquivos.
   Papai (Diego): cabelo castanho-escuro quase preto e levemente ondulado, pele morena média de fundo neutro-quente, barba cheia escura, moletom e jeans.
   Mamãe (Jéssica): cabelo cacheado (3A-3B) castanho com luzes douradas, pele morena clara a média de fundo dourado, blazer e calça.
   Sofia (11 anos): cabelo castanho-escuro liso/levemente ondulado em rabo de cavalo, pele morena clara, uniforme de vôlei; menor que os pais.
   A pele leva um pouco de emissão própria: a luz quente do cenário não muda o tom dela. Física, colisão e controles não mudam.
   ========================================================= */
const HUM = { quadril: 0.78, coxa: 0.37, canela: 0.34, tornozelo: 0.07 };     // o quadril fica a 0,78 do chão: 0,37 de coxa + 0,34 de canela + 0,07 de tênis
const HUM_COR = {
  papai: { pele: '#8e6243', nariz: '#855b3e', cabelo: '#241912', barba: '#17100c', sobr: '#1c140f', labio: '#7c3d35', iris: '#1d120c' },
  mamae: { pele: '#ab7a52', nariz: '#a0714a', cabelo: '#5b3a1e', luz: '#bd8f3c', escuro: '#3b2311', sobr: '#4a2c14', labio: '#b4524e', iris: '#4a2a14' },
  sofia: { pele: '#b98960', nariz: '#ae7e57', cabelo: '#33200f', sobr: '#2a190c', labio: '#c4625c', iris: '#3a2212' }
};
const humPeleCache = {};
function humPele(hex) { return humPeleCache[hex] || (humPeleCache[hex] = new THREE.MeshLambertMaterial({ color: new THREE.Color(hex), emissive: new THREE.Color(hex).multiplyScalar(0.24) })); }
const humMat = (hex, e) => lam(hex, e ? { emissive: new THREE.Color(hex).multiplyScalar(e) } : null);
function humTf(geo, o) {                                                       // escala, gira e move uma geometria (para depois juntar com as outras do mesmo material)
  o = o || {};
  geo.scale(o.sx == null ? 1 : o.sx, o.sy == null ? 1 : o.sy, o.sz == null ? 1 : o.sz);
  if (o.rx) geo.rotateX(o.rx); if (o.ry) geo.rotateY(o.ry); if (o.rz) geo.rotateZ(o.rz);
  geo.translate(o.x || 0, o.y || 0, o.z || 0); return geo;
}
const hEll = (sx, sy, sz, x, y, z, rx, ry, rz) => humTf(new THREE.SphereGeometry(1, 14, 10), { sx, sy, sz, x, y, z, rx, ry, rz });
const hCyl = (rt, rb, h, x, y, z, sz, rx, rz) => humTf(new THREE.CylinderGeometry(rt, rb, h, 16), { sz: sz || 1, x, y, z, rx, rz });
const hBox = (w, h, d, x, y, z, rx, ry, rz) => humTf(new THREE.BoxGeometry(w, h, d), { x, y, z, rx, ry, rz });
const hTor = (R, t, x, y, z, rx, ry, rz, arc) => humTf(new THREE.TorusGeometry(R, t, 6, 16, arc || Math.PI * 2), { x, y, z, rx, ry, rz });
function humParts() {                                                          // junta tudo o que tem o mesmo material em uma malha só (poucas chamadas de desenho)
  const m = new Map();
  const api = (mat, geo) => { if (!m.has(mat)) m.set(mat, []); m.get(mat).push(geo); return api; };
  api.out = (parent, sombra) => {
    const r = [];
    m.forEach((gs, mat) => {
      const geo = gs.length > 1 ? BufferGeometryUtils.mergeBufferGeometries(gs) : gs[0]; if (gs.length > 1) gs.forEach(q => q.dispose());
      const me = new THREE.Mesh(geo, mat); me.castShadow = !!sombra; parent.add(me); r.push(me);
    });
    return r;
  };
  return api;
}

function buildHuman(kind) {
  const papai = kind === 'papai', mama = kind === 'mamae', sofia = kind === 'sofia', C = HUM_COR[kind], esc = mama ? 0.9 : 1;
  const g = new THREE.Group(), body = new THREE.Group(); body.scale.setScalar(esc); g.add(body);
  const grp = (parent, x, y, z) => { const q = new THREE.Group(); q.position.set(x, y, z); parent.add(q); return q; };
  const pele = humPele(C.pele), nariz = humPele(C.nariz);
  const roupa = papai ? PCOL[0].color : mama ? PCOL[1].color : '#13b5a6', roupa2 = papai ? PCOL[0].dark : mama ? PCOL[1].dark : '#0d8f84';
  const calca = papai ? '#3b5b8f' : mama ? '#3a3550' : '#1b2a5e';
  const sw = papai ? 0.215 : 0.19, tw = papai ? 0.205 : mama ? 0.178 : 0.172, hw = papai ? 0.095 : mama ? 0.088 : 0.085, lr = papai ? 1 : mama ? 0.9 : 0.88;
  const pelvis = grp(body, 0, HUM.quadril, 0), torso = grp(pelvis, 0, 0, 0);

  // ---- quadril ----
  { const P = humParts();
    if (sofia) { P(humMat(calca), hCyl(0.172, 0.19, 0.22, 0, -0.005, 0, 0.7)); P(humMat('#ffd23f'), hCyl(0.192, 0.192, 0.025, 0, -0.1, 0, 0.7)); }
    else P(humMat(calca), hEll(papai ? 0.17 : 0.153, 0.1, papai ? 0.115 : 0.105, 0, -0.03, 0));
    P.out(pelvis, true); }

  // ---- pernas: coxa, joelho, canela, tornozelo e tênis ----
  const mkLeg = sx => {
    const hip = grp(pelvis, sx * hw, 0, 0); hip.scale.set(1.12, 1, 1.12); const knee = grp(hip, 0, -HUM.coxa, 0), ankle = grp(knee, 0, -HUM.canela, 0);
    const P = humParts(), Q = humParts(), S = humParts();
    if (sofia) {
      P(humMat(calca), hCyl(0.078, 0.074, 0.2, 0, -0.1, 0)); P(pele, hCyl(0.066, 0.058, 0.18, 0, -0.28, 0));
      Q(pele, hCyl(0.056, 0.05, 0.2, 0, -0.1, 0)); Q(humMat('#1b1b2f'), hCyl(0.078, 0.078, 0.14, 0, -0.01, 0.006)); Q(humMat('#ffffff'), hCyl(0.05, 0.046, 0.15, 0, -0.26, 0));
    } else {
      P(humMat(calca, 0.1), hCyl(0.084 * lr, 0.07 * lr, HUM.coxa, 0, -0.185, 0)); P(humMat(calca, 0.1), hEll(0.085 * lr, 0.085 * lr, 0.085 * lr, 0, 0, 0));
      Q(humMat(calca, 0.1), hCyl(0.068 * lr, 0.052 * lr, HUM.canela, 0, -0.17, 0)); Q(humMat(calca, 0.1), hEll(0.068 * lr, 0.068 * lr, 0.068 * lr, 0, 0, 0));
      if (papai) Q(humMat('#2c4670'), hCyl(0.056, 0.056, 0.035, 0, -0.325, 0));              // barra da calça
    }
    if (mama) { S(humMat('#2c1f1a'), hEll(0.056, 0.04, 0.118, 0, -0.03, 0.04)); S(humMat('#1f1612'), hBox(0.05, 0.03, 0.06, 0, -0.055, -0.045)); S(humMat('#1f1612'), hBox(0.1, 0.02, 0.2, 0, -0.058, 0.04)); }
    else { S(humMat(papai ? '#f4f1ea' : '#ffffff'), hEll(0.06, 0.045, 0.12, 0, -0.025, 0.04)); S(humMat(papai ? '#cfc9bc' : '#ff5fa2'), hBox(0.116, 0.03, 0.262, 0, -0.056, 0.045)); S(humMat(papai ? '#e0dbd0' : '#e8e8ee'), hEll(0.054, 0.034, 0.05, 0, -0.03, 0.1)); }
    P.out(hip, true); Q.out(knee, true); S.out(ankle, true);
    return { hip, knee, ankle };
  };
  const legL = mkLeg(-1), legR = mkLeg(1);

  // ---- tronco ----
  { const P = humParts(), top = humMat(roupa), dk = humMat(roupa2);
    if (papai) {                                                                  // moletom laranja com capuz, bolso e cordões
      P(top, hCyl(tw, tw * 0.95, 0.44, 0, 0.22, 0, 0.66)); P(dk, hCyl(tw * 0.99, tw * 0.98, 0.05, 0, 0.025, 0, 0.68));
      P(top, hTor(0.105, 0.048, 0, 0.43, -0.03, Math.PI / 2 - 0.3)); P(dk, hBox(0.2, 0.085, 0.02, 0, 0.14, 0.133, -0.1)); P(humMat('#fff3dd'), hCyl(0.01, 0.01, 0.12, -0.035, 0.33, 0.138)); P(humMat('#fff3dd'), hCyl(0.01, 0.01, 0.12, 0.035, 0.33, 0.138));
    } else if (mama) {                                                            // blazer roxo com lapelas, blusa clara e botões
      P(top, hCyl(tw, tw * 0.94, 0.44, 0, 0.22, 0, 0.64)); P(dk, hCyl(tw * 0.95, tw * 1.08, 0.14, 0, 0.06, 0, 0.66));
      P(humMat('#fff1e0'), hBox(0.1, 0.17, 0.012, 0, 0.34, 0.108)); P(dk, hBox(0.06, 0.22, 0.014, -0.065, 0.3, 0.114, 0, 0, 0.28)); P(dk, hBox(0.06, 0.22, 0.014, 0.065, 0.3, 0.114, 0, 0, -0.28));
      P(humMat('#e0b440', 0.4), hEll(0.014, 0.014, 0.014, 0, 0.2, 0.112)); P(humMat('#e0b440', 0.4), hEll(0.014, 0.014, 0.014, 0, 0.14, 0.114));
    } else {                                                                      // camisa do time com gola em V, listra, fone no pescoço
      P(top, hCyl(tw, tw * 0.96, 0.4, 0, 0.2, 0, 0.62)); P(humMat('#ffffff'), hCyl(tw * 1.01, tw * 1.01, 0.028, 0, 0.1, 0, 0.62)); P(humMat('#ffffff'), hTor(0.1, 0.017, 0, 0.405, 0, Math.PI / 2));
      P(humMat('#1b1b2f'), hTor(0.125, 0.022, 0, 0.4, 0.01, Math.PI / 2));
      [-1, 1].forEach(s => { P(humMat('#ff5fa2'), hCyl(0.052, 0.052, 0.045, s * 0.128, 0.37, 0.05, 1, 0, Math.PI / 2)); P(humMat('#1b1b2f'), hCyl(0.038, 0.038, 0.055, s * 0.131, 0.37, 0.05, 1, 0, Math.PI / 2)); });
    }
    P(pele, hCyl(0.05, 0.056, 0.12, 0, 0.45, 0));                                 // pescoço
    P.out(torso, true);
    if (sofia) { const num = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), new THREE.MeshBasicMaterial({ map: numeroTex(), transparent: true, fog: false })); num.position.set(0, 0.23, -0.112); num.rotation.y = Math.PI; torso.add(num); }
  }

  // ---- braços: ombro, cotovelo, mão com dedão ----
  const mkArm = sx => {
    const sho = grp(torso, sx * sw, 0.385, 0); sho.scale.set(1.14, 1, 1.14); const elb = grp(sho, 0, -0.29, 0), mao = grp(elb, 0, -0.26, 0);
    const P = humParts(), Q = humParts(), R = humParts(), top = humMat(roupa), dk = humMat(roupa2);
    if (sofia) { P(top, hCyl(0.068, 0.064, 0.13, 0, -0.06, 0)); P(top, hEll(0.07, 0.07, 0.07, 0, 0, 0)); P(pele, hCyl(0.055, 0.05, 0.17, 0, -0.21, 0)); Q(pele, hCyl(0.054, 0.045, 0.25, 0, -0.125, 0)); Q(pele, hEll(0.055, 0.055, 0.055, 0, 0, 0)); }
    else { P(top, hCyl(0.063, 0.057, 0.29, 0, -0.145, 0)); P(top, hEll(0.071, 0.071, 0.071, 0, 0, 0)); Q(top, hCyl(0.056, 0.047, 0.25, 0, -0.125, 0)); Q(top, hEll(0.057, 0.057, 0.057, 0, 0, 0)); Q(mama ? humMat('#fff1e0') : dk, hCyl(0.049, 0.049, mama ? 0.02 : 0.04, 0, -0.245, 0)); }
    R(pele, hEll(0.048, 0.058, 0.036, 0, -0.045, 0)); R(pele, hEll(0.016, 0.03, 0.017, -sx * 0.04, -0.03, 0.02));
    P.out(sho, true); Q.out(elb, true); R.out(mao, true);
    return { sho, elb, mao };
  };
  const armL = mkArm(-1), armR = mkArm(1);

  // ---- cabeça e rosto ----
  const hs = sofia ? 1.18 : 1.1, head = grp(torso, 0, 0.64, 0); head.scale.setScalar(hs);
  const dimSkin = (() => { const P = humParts();
    P(pele, hEll(0.125, 0.15, 0.13, 0, 0, 0)); P(pele, hEll(0.026, 0.04, 0.022, -0.123, -0.005, -0.005)); P(pele, hEll(0.026, 0.04, 0.022, 0.123, -0.005, -0.005));
    const ms = P.out(head, true); ms[0].geometry.computeBoundingBox(); return ms[0].geometry.boundingBox.getSize(new THREE.Vector3()).y; })();
  { const P = humParts(); P(nariz, hEll(0.022, 0.026, 0.026, 0, -0.022, 0.124)); P.out(head, false); }
  const eyes = grp(head, 0, 0.02, 0);                                              // os olhos piscam escalando este grupo
  { const k = sofia ? 1.15 : 1, P = humParts();
    P(humMat('#f6efe6'), hEll(0.027 * k, 0.02 * k, 0.016, -0.048, 0, 0.116)); P(humMat('#f6efe6'), hEll(0.027 * k, 0.02 * k, 0.016, 0.048, 0, 0.116));
    P(humMat(C.iris), hEll(0.0165 * k, 0.0165 * k, 0.012, -0.048, 0, 0.126)); P(humMat(C.iris), hEll(0.0165 * k, 0.0165 * k, 0.012, 0.048, 0, 0.126));
    P.out(eyes, false); }
  const brows = grp(head, 0, 0, 0);
  { const P = humParts(), w = papai ? 0.056 : 0.048, h = papai ? 0.014 : 0.009; P(humMat(C.sobr), hBox(w, h, 0.014, -0.048, 0.055, 0.118, 0, 0, 0.09)); P(humMat(C.sobr), hBox(w, h, 0.014, 0.048, 0.055, 0.118, 0, 0, -0.09)); P.out(brows, false); }
  const mouth = grp(head, 0, -0.065, 0.12);
  { const P = humParts();
    if (papai) { mouth.position.set(0, -0.072, 0.137); P(humMat(C.labio), hEll(0.032, 0.012, 0.014, 0, 0, 0)); }
    else P(humMat(C.labio), hTor(0.024, 0.0075, 0, 0.004, -0.006, 0, 0, Math.PI, Math.PI));
    P.out(mouth, false); }
  if (!papai) { const P = humParts(); P(humMat(mama ? '#c9805f' : '#d28668'), hEll(0.024, 0.015, 0.01, -0.082, -0.04, 0.108)); P(humMat(mama ? '#c9805f' : '#d28668'), hEll(0.024, 0.015, 0.01, 0.082, -0.04, 0.108)); P.out(head, false); }
  if (mama) { const P = humParts(); P(humMat('#e0b440', 0.4), hEll(0.013, 0.013, 0.013, -0.128, -0.05, 0)); P(humMat('#e0b440', 0.4), hEll(0.013, 0.013, 0.013, 0.128, -0.05, 0)); P.out(head, false); }

  // ---- cabelo e barba (o que dá a cara de cada um, até de longe) ----
  let tail = null, info = { pele: C.pele, cabelo: C.cabelo, barba: papai, cachos: 0, luzes: 0 };
  if (papai) {
    const P = humParts(), cab = humMat(C.cabelo, 0.18), barba = humMat(C.barba, 0.16);
    const capa = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, 1.75), pp = capa.attributes.position;
    for (let i = 0; i < pp.count; i++) { const x = pp.getX(i), y = pp.getY(i), z = pp.getZ(i), la = Math.acos(clamp(y, -1, 1)), az = Math.atan2(x, z), k = 1 + 0.075 * Math.sin(5 * az + la * 6) * Math.sin(la * 1.6); pp.setXYZ(i, x * k, y * k, z * k); }
    capa.computeVertexNormals(); P(cab, humTf(capa, { sx: 0.136, sy: 0.163, sz: 0.146, rx: -0.75, y: 0.012, z: -0.012 }));         // cúpula ondulada
    [-0.045, 0, 0.045].forEach((x, k) => P(cab, hEll(0.034, 0.03, 0.03, x, 0.108 + (k === 1 ? 0.012 : 0), 0.108)));                     // franja ondulada
    P.out(head, true);
    const B = humParts();                                                         // barba cheia: bochechas, queixo e bigode
    B(barba, hEll(0.148, 0.1, 0.136, 0, -0.082, 0.008)); B(barba, hEll(0.03, 0.08, 0.085, -0.122, -0.03, 0)); B(barba, hEll(0.03, 0.08, 0.085, 0.122, -0.03, 0));
    B(barba, hEll(0.066, 0.017, 0.034, 0, -0.044, 0.128)); B(barba, hEll(0.05, 0.05, 0.06, 0, -0.15, 0.04));
    B.out(head, true);
  } else if (mama) {
    const rnd = (() => { let q = 4242; return () => (q = (q * 1664525 + 1013904223) % 4294967296) / 4294967296; })();
    const base = humMat(C.cabelo, 0.2), gold = humMat(C.luz, 0.16), dark = humMat(C.escuro, 0.15), P = humParts();
    const pick = () => { const u = rnd(); return u < 0.2 ? gold : u < 0.34 ? dark : base; };
    P(dark, hEll(0.175, 0.18, 0.145, 0, 0.03, -0.055));                              // miolo escuro: nenhum vão entre os cachos
    const cacho = (x, y, z, r, mat) => { const m = mat || pick(); P(m, humTf(new THREE.SphereGeometry(1, 7, 5), { sx: r, sy: r * 1.1, sz: r, x, y, z })); info.cachos++; if (m === gold) info.luzes++; };
    for (let k = 0; k < 96; k++) {                                                // cúpula de cachos em volta da cabeça (menos a janela do rosto)
      const az = rnd() * Math.PI * 2, ph = 0.15 + rnd() * 2.1, sp = Math.sin(ph);
      if (Math.cos(az) > 0.25 && ph > 0.95 && ph < 2.05 && Math.abs(Math.sin(az)) < 0.78) continue;
      cacho(sp * Math.sin(az) * 0.215, 0.03 + Math.cos(ph) * 0.195, -0.035 + sp * Math.cos(az) * 0.2, 0.04 + rnd() * 0.03);
    }
    for (let k = 0; k < 26; k++) {                                                // comprimento: cachos até os ombros, atrás e dos lados
      const az = Math.PI * (0.5 + rnd() * 1.0) * (rnd() < 0.5 ? 1 : -1), r = 0.14 + rnd() * 0.08, y = -0.1 - rnd() * 0.19;
      cacho(Math.sin(az) * r, y, -0.065 + Math.cos(az) * r * 0.85, 0.036 + rnd() * 0.02);
    }
    for (let k = 0; k < 7; k++) cacho((k - 3) * 0.04, 0.17 - Math.abs(k - 3) * 0.01, 0.07 + rnd() * 0.02, 0.034 + rnd() * 0.01);     // franja de cachos sobre a testa
    for (let k = 0; k < 28; k++) {                                                // espirais (cachos definidos 3A-3B) nas pontas e pela cúpula
      const side = k % 2 ? 1 : -1, y = k < 16 ? -0.12 - rnd() * 0.2 : 0.02 + rnd() * 0.16;
      P(k % 4 === 0 ? gold : base, hTor(0.03 + rnd() * 0.012, 0.014, side * (0.15 + rnd() * 0.09), y, -0.04 - rnd() * 0.09, rnd() * 3, rnd() * 3, 0, Math.PI * 1.7));
    }
    P.out(head, false);
  } else {
    const P = humParts(), cab = humMat(C.cabelo, 0.2);
    P(cab, humTf(new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, 1.62), { sx: 0.13, sy: 0.158, sz: 0.14, rx: -0.62, y: 0.012, z: -0.012 }));
    P(cab, hEll(0.125, 0.036, 0.05, -0.02, 0.118, 0.1, 0.35, 0, 0.12)); P(cab, hEll(0.03, 0.07, 0.05, -0.12, 0.07, 0.05)); P(cab, hEll(0.03, 0.07, 0.05, 0.12, 0.07, 0.05));
    P.out(head, true);
    tail = grp(head, 0, 0.1, -0.12);                                              // rabo de cavalo alto, preso por uma liga rosa
    const T = humParts(); T(humMat('#ff5fa2'), hEll(0.034, 0.034, 0.034, 0, 0, 0)); T(cab, hEll(0.052, 0.1, 0.05, 0, -0.1, -0.03)); T(cab, hEll(0.04, 0.09, 0.04, 0, -0.22, -0.05)); T.out(tail, true);
  }

  const lab = makeLabel(sofia ? SOFIA.nome : NAMES[mama ? 1 : 0], sofia ? '#e84393' : PCOL[mama ? 1 : 0].css, 1.7, 0.43); lab.position.y = sofia ? 2.2 : 2.15; g.add(lab);
  const box = new THREE.Box3().setFromObject(body);
  return {
    g, human: true, kind, body, pelvis, torso, head, eyes, brows, mouth, tail, lab, info,
    hipL: legL.hip, hipR: legR.hip, kneeL: legL.knee, kneeR: legR.knee, ankleL: legL.ankle, ankleR: legR.ankle,
    shoL: armL.sho, shoR: armR.sho, elbL: armL.elb, elbR: armR.elb, armL: armL.sho, armR: armR.sho, legL: legL.hip, legR: legR.hip,
    off: papai ? 0 : mama ? 1.3 : 2.1, dim: { altura: box.max.y - box.min.y, cabeca: dimSkin * hs * esc, curlW: mama ? 0.4 * esc : 0 }
  };
}

/* as quatro animações: andar, pular (no ar), segurar (○) e comemorar; mais respiração e piscadas quando parado.
   a = { ph (fase do passo), sp (velocidade), air, vy, hold, cel, t } */
function poseHuman(r, a) {
  const T = a.t, run = clamp(a.sp / 4, 0, 1), idle = 1 - run, s = Math.sin(a.ph), c = Math.cos(a.ph), br = Math.sin(T * 2.1 + r.off) * idle;
  let hL = -s * 0.55 * run, hR = s * 0.55 * run, kL = 0.05 + Math.max(0, c) * 0.95 * run, kR = 0.05 + Math.max(0, -c) * 0.95 * run;
  let sL = s * 0.65 * run, sR = -s * 0.65 * run, eL = -(0.22 + Math.max(0, -s) * 0.6 * run), eR = -(0.22 + Math.max(0, s) * 0.6 * run);
  let zL = -0.06 - 0.02 * br, zR = 0.06 + 0.02 * br, lean = 0.09 * run, twist = s * 0.15 * run, sway = 0, open = 0, brow = 0;
  if (a.air) {                                                                    // pular: sobe com um joelho dobrado e os braços para cima; desce com as pernas esticando
    const up = a.vy > 0;
    hL = up ? -0.95 : -0.3; kL = up ? 1.25 : 0.4; hR = up ? 0.3 : 0.2; kR = up ? 0.6 : 0.25;
    sL = sR = up ? -2.45 : -2.2; eL = eR = -0.2; zL = -0.3; zR = 0.3; lean = up ? -0.05 : 0.04; twist = 0; open = up ? 0.6 : 0.3; brow = 1;
  } else if (a.cel) {                                                             // comemorar: braços para o alto balançando, boca aberta, corpo balançando
    sL = -2.75 + Math.sin(T * 9) * 0.3; sR = -2.75 + Math.sin(T * 9 + 1.7) * 0.3; eL = -0.3 + Math.sin(T * 9) * 0.2; eR = -0.3 + Math.sin(T * 9 + 1.7) * 0.2;
    zL = -0.35; zR = 0.35; hL = -0.12 + Math.sin(T * 5 + r.off) * 0.1; hR = 0.12 - Math.sin(T * 5 + r.off) * 0.1; kL = kR = 0.25; open = 1; brow = 1; sway = Math.sin(T * 5 + r.off) * 0.1; lean = -0.04; twist = 0;
  } else if (a.hold) {                                                            // segurar: agacha um pouco, braços firmes à frente, cara de esforço
    sL = sR = -1.15 + Math.sin(T * 26) * 0.035; eL = eR = -0.85; zL = 0.18; zR = -0.18; hL = -0.32; kL = 0.55; hR = 0.18; kR = 0.5; lean = 0.2; twist = 0; brow = -1;
  } else if (run < 0.5) {                                                         // parado: respira e mexe o peso de um pé para o outro
    sway = Math.sin(T * 0.9 + r.off) * 0.03 * idle; hL += Math.sin(T * 0.9 + r.off) * 0.04 * idle; hR -= Math.sin(T * 0.9 + r.off) * 0.04 * idle;
  }
  if (r.saia && !a.air && !a.hold) { hL *= 0.62; hR *= 0.62; kL *= 0.62; kR *= 0.62; }           // saia longa: passos mais curtos
  const D = r.D || HUM, ext = (h, k) => D.coxa * Math.cos(h) + D.canela * Math.cos(h + k);
  r.pelvis.position.y = a.air ? D.quadril : Math.max(ext(hL, kL), ext(hR, kR)) + D.tornozelo;       // o pé de baixo sempre toca o chão
  r.hipL.rotation.x = hL; r.hipR.rotation.x = hR; r.kneeL.rotation.x = kL; r.kneeR.rotation.x = kR;
  r.ankleL.rotation.x = a.air ? 0.5 : -(hL + kL) * 0.85; r.ankleR.rotation.x = a.air ? 0.5 : -(hR + kR) * 0.85;
  r.shoL.rotation.x = sL; r.shoR.rotation.x = sR; r.shoL.rotation.z = zL; r.shoR.rotation.z = zR; r.elbL.rotation.x = eL; r.elbR.rotation.x = eR;
  r.torso.rotation.x = lean + br * 0.012; r.torso.rotation.y = twist; r.torso.rotation.z = sway;
  r.torso.scale.y = 1 + br * 0.012;
  r.head.rotation.x = -lean * 0.5 + Math.sin(T * 0.8 + r.off) * 0.03 * idle; r.head.rotation.y = -twist * 0.7; r.head.rotation.z = -sway * 0.6;
  const piscou = ((T + r.off) % 3.7) < 0.12;
  r.eyes.scale.y = piscou ? 0.1 : open > 0.9 ? 0.65 : 1;
  r.brows.position.y = brow * 0.012; r.mouth.scale.y = 1 + open * (r.novo ? 0.45 : 2.4); r.mouth.scale.x = 1 + open * 0.15;
  if (r.hairB) r.hairB.rotation.x = 0.04 + run * 0.1 + (a.air ? 0.18 : 0) + Math.sin(a.ph * 2) * 0.03 * run + Math.sin(T * 1.3 + r.off) * 0.012;       // o cabelo comprido balança
  if (r.tail) { r.tail.rotation.x = 0.35 + Math.min(0.7, a.sp * 0.06) + s * 0.18 * run + (a.air ? 0.35 : 0); r.tail.rotation.z = Math.sin(T * 7) * 0.08 * Math.min(1, a.sp / 3); }       // o rabo de cavalo balança
}

/* =========================================================
   PERSONAGENS NOVOS (PERSONAGENS_NOVOS): estilo de animação 3D simpática
   Cabeça maior (~1/4,5 da altura), olhos grandes com brilho, sorriso aberto com dentes, ombros, braços e mãos contínuos
   (cápsulas com juntas redondas, mãos com dedos e polegar) e cabelo/barba em casca fina ou em mechas contínuas.
   Diego (Papai): o mais alto e largo; cabelo preto curto, laterais baixas e topo penteado para cima; barba cheia e aparada ligada ao bigode;
   polo branca de manga curta, calça cinza, tênis branco. Jéssica (Mamãe): esguia, um pouco mais baixa; cabelo longo repartido ao meio,
   cachos em mechas contínuas, raiz escura e pontas caramelo; camisa azul-marinho de manga longa, calça bege de cintura alta, sapatilha nude, colar fino.
   Sofia: bate no peito do Diego; cabelo preto longo, liso, solto, repartido ao meio; uniforme de vôlei na fase dela e, depois dela, blusa de alça
   com babado e saia longa amarelas e tênis branco (`roupa('esporte'|'festa')`). Mesma rig e mesmos nomes de antes; `poseHuman` anima os dois modelos.
   ========================================================= */
const HN_T = 0.075;                                       // altura do tornozelo: o tênis
const HNP = {
  papai: { alvo: 1.66, w: 1.2, ar: 1.1, lr: 1.08, perna: 1, cab: 1, jaw: 0.1, pele: '#aa7852', nariz: '#9e6c47', iris: '#2a170c', sobr: '#0f0a08', labio: '#9a4a40' },
  mamae: { alvo: 1.54, w: 0.9, ar: 0.85, lr: 0.86, perna: 1, cab: 0.97, jaw: 0.24, pele: '#b07c55', nariz: '#a4704b', iris: '#3a2110', sobr: '#2a170b', labio: '#b9524f' },
  sofia: { alvo: 1.22, w: 0.8, ar: 0.76, lr: 0.76, perna: 0.93, cab: 1, jaw: 0.22, pele: '#c8986e', nariz: '#bc8a62', iris: '#2c190d', sobr: '#150f0c', labio: '#c4625c' }
};
const hnE = (sx, sy, sz, x, y, z, rx, ry, rz) => humTf(new THREE.SphereGeometry(1, 9, 7), { sx, sy, sz, x, y, z, rx, ry, rz });       // esfera leve para os detalhes pequenos
const hnSm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function hnCap(r0, r1, y0, y1, x, z) {                      // cápsula afinada: tubo com esferas nas pontas, as juntas ficam contínuas
  const c = new THREE.CylinderGeometry(r0, r1, y0 - y1, 12, 1, true); c.translate(x || 0, (y0 + y1) / 2, z || 0);
  const a = new THREE.SphereGeometry(r0, 12, 8); a.translate(x || 0, y0, z || 0);
  const b = new THREE.SphereGeometry(r1, 12, 8); b.translate(x || 0, y1, z || 0);
  return [c, a, b];
}
const hnAdd = (P, mat, g) => { (Array.isArray(g) ? g : [g]).forEach(q => P(mat, q)); };
function hnCol(geo, hex) {                                  // cor por vértice (cabelo)
  const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo;
}
function hnSolo(geo) { if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2)); return geo; }
const hnDecalCache = {};
function hnDecal(hex, k, em) {                              // material dos detalhes colados no rosto (boca, dentes, sobrancelhas...)
  const key = hex + '|' + k + '|' + em;
  return hnDecalCache[key] || (hnDecalCache[key] = new THREE.MeshLambertMaterial({ color: new THREE.Color(hex), emissive: new THREE.Color(hex).multiplyScalar(em == null ? 0.25 : em), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k }));
}
let hnHairMat = null, hnShellMat = null;
function hnHair(casca) {
  if (!hnHairMat) {
    hnHairMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color(0x120d0a) });
    hnShellMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color(0x120d0a), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }
  return casca ? hnShellMat : hnHairMat;
}
function hnFace(c) {                                        // cabeça: esfera achatada com o queixo mais fino; F.z(x,y) é a profundidade da face (para colar detalhes)
  const F = { c: c.cab, rx: 0.185 * c.cab, ry: 0.2 * c.cab, rz: 0.18 * c.cab, jaw: c.jaw };
  F.kk = dy => dy >= 0 ? 1 : 1 - F.jaw * Math.pow(Math.min(1, -dy), 1.5);
  F.z = (x, y) => { const dy = y / F.ry, k = F.kk(dy), dx = x / (F.rx * k), q = 1 - dy * dy - dx * dx; return q > 0 ? F.rz * k * Math.sqrt(q) : 0; };
  return F;
}
function hnHeadGeo(F) {
  const g = new THREE.SphereGeometry(1, 40, 28), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = F.kk(p.getY(i)); p.setXYZ(i, p.getX(i) * F.rx * k, p.getY(i) * F.ry, p.getZ(i) * F.rz * k); }
  g.computeVertexNormals(); return g;
}
function hnGrid(F, nu, nv, fn, off, oy) {                   // malha colada na face: fn(u, v) devolve [x, y] (com y subindo com v); coordenadas de cabeça 1,0
  const c = F.c, pos = [], nor = [], uv = [], idx = [], n = new THREE.Vector3();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const q = fn(i / nu, j / nv), x = q[0] * c, y = q[1] * c, z = F.z(x, y) + off * c;
    pos.push(x, y - (oy || 0) * c, z); n.set(x / (F.rx * F.rx), y / (F.ry * F.ry), z / (F.rz * F.rz)).normalize(); nor.push(n.x, n.y, n.z); uv.push(0, 0);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, d = a + nu + 1, e = d + 1; idx.push(a, b, d, b, e, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
function hnShell(F, mask, thick, colf, skinHex) {                    // casca fina sobre a cabeça: onde mask > 0 a malha sobe `thick` acima da pele (barba e cabelo)
  const g = new THREE.SphereGeometry(1, 80, 56), p = g.attributes.position, n = p.count, id = g.index.array, c = F.c;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), mk = new Float32Array(n), nm = new THREE.Vector3(), cc = new THREE.Color(), skin = new THREE.Color(skinHex || '#8e6243').multiplyScalar(1.3);
  for (let i = 0; i < n; i++) {
    const k = F.kk(p.getY(i)), x = p.getX(i) * F.rx * k, y = p.getY(i) * F.ry, z = p.getZ(i) * F.rz * k;
    nm.set(x / (F.rx * F.rx * k * k), y / (F.ry * F.ry), z / (F.rz * F.rz * k * k)).normalize();
    const m = mask(x / c, y / c, z / c), t = m > 0.001 ? (thick(x / c, y / c, z / c) * m * c + 0.0012) : 0;
    mk[i] = m; pos[i * 3] = x + nm.x * t; pos[i * 3 + 1] = y + nm.y * t; pos[i * 3 + 2] = z + nm.z * t;
    colf(x / c, y / c, z / c, m, cc); if (m < 0.4) cc.lerp(skin, 1 - hnSm(0.02, 0.4, m));       // a borda se mistura com a pele (sem serrilhado)
    col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b;
  }
  const keep = [];
  for (let t = 0; t < id.length; t += 3) if (mk[id[t]] > 0.02 || mk[id[t + 1]] > 0.02 || mk[id[t + 2]] > 0.02) keep.push(id[t], id[t + 1], id[t + 2]);
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.BufferAttribute(pos, 3)); r.setAttribute('color', new THREE.BufferAttribute(col, 3)); hnSolo(r); r.setIndex(keep); r.computeVertexNormals();
  return r;
}
function hnLock(pts, rad, colf, S) {                        // mecha contínua: tubo que afina na ponta, com a cor variando da raiz à ponta
  const curve = new THREE.CatmullRomCurve3(pts), R = 5, g = new THREE.TubeGeometry(curve, S, rad, R, false), p = g.attributes.position;
  const col = new Float32Array(p.count * 3), v = new THREE.Vector3(), ctr = new THREE.Vector3(), cc = new THREE.Color();
  for (let i = 0; i <= S; i++) {
    const u = i / S, k = 1 - 0.72 * Math.pow(u, 3); curve.getPointAt(u, ctr); colf(u, cc);
    for (let j = 0; j <= R; j++) { const id = i * (R + 1) + j; v.fromBufferAttribute(p, id).sub(ctr).multiplyScalar(k).add(ctr); p.setXYZ(id, v.x, v.y, v.z); col[id * 3] = cc.r; col[id * 3 + 1] = cc.g; col[id * 3 + 2] = cc.b; }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}

function hnTorso(tx, tz, grow) {                          // tronco de uma peça só (do quadril ao pescoço), seção oval: ombros e peito contínuos
  const pts = [[0.004, -0.07], [0.86, -0.07], [0.93, 0.0], [0.97, 0.1], [0.985, 0.2], [1.0, 0.3], [0.96, 0.375], [0.84, 0.43], [0.58, 0.468], [0.3, 0.49], [0.27, 0.5]];
  const sp = new THREE.SplineCurve(pts.map(p => new THREE.Vector2(p[0] * tx * grow, p[1]))).getPoints(28).map(p => new THREE.Vector2(Math.max(0.003, p.x), p.y));
  const g = new THREE.LatheGeometry(sp, 26); g.scale(1, 1, tz / tx); return g;
}

function buildHumanNovo(kind) {
  const papai = kind === 'papai', mama = kind === 'mamae', sofia = kind === 'sofia', C = HNP[kind], w = C.w, ar = C.ar, lr = C.lr, c = C.cab;
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const grp = (parent, x, y, z) => { const q = new THREE.Group(); q.position.set(x, y, z); parent.add(q); return q; };
  const pele = humPele(C.pele), peleN = humPele(C.nariz);
  const D = { coxa: 0.39 * C.perna, canela: 0.36 * C.perna, tornozelo: HN_T }; D.quadril = D.coxa + D.canela + HN_T;
  const vars = { esporte: [], festa: [] };
  const outV = (P, parent, tag, sombra) => { const q = grp(parent, 0, 0, 0); P.out(q, sombra); vars[tag].push(q); return q; };
  const tx = 0.205 * w, tz = 0.12 + 0.04 * w, sw = 0.19 * w, hw = 0.088 * w;
  const zc = y => tz * Math.sqrt(Math.max(0.0001, 1 - Math.pow((y - 0.28) / 0.215, 2)));      // profundidade do peito na altura y (para colar botões)
  const pelvis = grp(body, 0, D.quadril, 0), torso = grp(pelvis, 0, 0, 0);

  // cores das roupas
  const polo = humMat('#f6f4ee', 0.16), poloSomb = humMat('#e4e1d8', 0.12), cinza = humMat('#6d7078', 0.1), botao = humMat('#9a9a9a', 0.1);
  const marinho = humMat('#1f3066', 0.12), marinhoCl = humMat('#2d4488', 0.12), bege = humMat('#c9ab7f', 0.12), begeEsc = humMat('#8a6c46', 0.1), ouroM = humMat('#e6bd4a', 0.5);
  const branco = humMat('#ffffff', 0.16), tenisSola = humMat('#d9d6cd', 0.08), nude = humMat('#c99f82', 0.1);
  const teal = humMat('#13b5a6', 0.12), tealEsc = humMat('#0d8f84', 0.1), azulEsc = humMat('#1b2a5e', 0.1), amarelo = humMat('#ffd23a', 0.2), amareloEsc = humMat('#e0a400', 0.15), amareloCl = humMat('#ffe27a', 0.2);

  // ---- quadril ----
  { const P = humParts();
    if (papai) P(cinza, humTf(new THREE.SphereGeometry(1, 16, 10), { sx: tx * 0.84, sy: 0.1, sz: tz * 0.9, y: -0.05 }));
    else if (mama) { P(bege, humTf(new THREE.SphereGeometry(1, 16, 10), { sx: tx * 0.85, sy: 0.12, sz: tz * 0.92, y: -0.03 })); P(begeEsc, humTf(new THREE.TorusGeometry(tx * 0.86, 0.008, 6, 22), { sy: 0.88, rx: Math.PI / 2, y: 0.07 })); }
    else P(pele, humTf(new THREE.SphereGeometry(1, 16, 10), { sx: tx * 0.86, sy: 0.1, sz: tz * 0.92, y: -0.03 }));
    P.out(pelvis, true);
    if (sofia) {
      const E = humParts(); E(azulEsc, humTf(new THREE.SphereGeometry(1, 16, 10), { sx: tx * 0.98, sy: 0.13, sz: tz * 1.02, y: -0.03 })); outV(E, pelvis, 'esporte', true);
      const S = humParts(), top = 0.12, bot = -(D.quadril - 0.2), h = top - bot;                    // saia longa evasê até perto do tornozelo
      S(amarelo, humTf(new THREE.CylinderGeometry(tx * 0.9, tx * 1.55, h, 28, 1, false), { sz: 0.88, y: (top + bot) / 2 }));
      S(amareloEsc, humTf(new THREE.TorusGeometry(tx * 1.55, 0.012, 6, 28), { sy: 0.88, rx: Math.PI / 2, y: bot }));
      S(amareloEsc, humTf(new THREE.TorusGeometry(tx * 0.92, 0.014, 6, 28), { sy: 0.88, rx: Math.PI / 2, y: top - 0.01 }));
      for (let k = 0; k < 5; k++) { const y = top - 0.1 - k * 0.13, rr = tx * (0.9 + (top - y) / h * 0.65) * 0.88; S(amareloEsc, hnE(0.011, 0.011, 0.008, 0, y, rr + 0.004)); }
      outV(S, pelvis, 'festa', true);
    }
  }

  // ---- pernas: coxa, joelho, canela, tornozelo e tênis ----
  const mkLeg = sx => {
    const hip = grp(pelvis, sx * hw, 0, 0), knee = grp(hip, 0, -D.coxa, 0), ankle = grp(knee, 0, -D.canela, 0);
    const P = humParts(), Q = humParts(), S = humParts(), roupaL = papai ? cinza : mama ? bege : pele;
    hnAdd(P, roupaL, hnCap(0.094 * lr, 0.076 * lr, 0, -D.coxa));
    if (mama) { hnAdd(Q, bege, hnCap(0.078 * lr, 0.062 * lr, 0, -D.canela * 0.86)); hnAdd(Q, pele, hnCap(0.05 * lr, 0.044 * lr, -D.canela * 0.8, -D.canela)); }
    else if (papai) { hnAdd(Q, cinza, hnCap(0.078 * lr, 0.066 * lr, 0, -D.canela * 0.97)); Q(cinza, humTf(new THREE.CylinderGeometry(0.07 * lr, 0.074 * lr, 0.03, 14), { y: -D.canela * 0.95 })); }
    else hnAdd(Q, pele, hnCap(0.07 * lr, 0.05 * lr, 0, -D.canela));
    // sapato
    if (mama) {
      S(nude, humTf(new THREE.SphereGeometry(1, 14, 9), { sx: 0.05, sy: 0.034, sz: 0.11, y: -0.04, z: 0.04 })); S(humMat('#a87c60', 0.1), hBox(0.086, 0.012, 0.21, 0, -0.069, 0.04));
    } else {
      const sc = papai ? 1.08 : 0.82;
      S(branco, humTf(new THREE.SphereGeometry(1, 16, 10), { sx: 0.062 * sc, sy: 0.05, sz: 0.118 * sc, y: -0.026, z: 0.05 * sc })); S(tenisSola, humTf(new THREE.SphereGeometry(1, 14, 8), { sx: 0.066 * sc, sy: 0.02, sz: 0.128 * sc, y: -0.062, z: 0.05 * sc }));
      S(branco, humTf(new THREE.CylinderGeometry(0.06 * sc, 0.062 * sc, 0.07, 14), { y: 0.02 }));
      S(humMat('#e8e5dc', 0.08), hnE(0.05 * sc, 0.032, 0.05 * sc, 0, -0.022, 0.12 * sc));
    }
    P.out(hip, true); Q.out(knee, true); S.out(ankle, true);
    if (sofia) {
      const E = humParts(); hnAdd(E, azulEsc, hnCap(0.108 * lr, 0.1 * lr, 0, -0.17)); E(humMat('#ffd23f'), humTf(new THREE.TorusGeometry(0.104 * lr, 0.009, 6, 16), { rx: Math.PI / 2, y: -0.172 })); outV(E, hip, 'esporte', true);
      const K = humParts(); hnAdd(K, humMat('#1b1b2f'), [humTf(new THREE.CylinderGeometry(0.082 * lr, 0.082 * lr, 0.12, 14, 1, true), { y: 0.0, z: 0.004 })]); outV(K, knee, 'esporte', true);
    }
    return { hip, knee, ankle };
  };
  const legL = mkLeg(-1), legR = mkLeg(1);

  // ---- tronco ----
  { const P = humParts();
    const base = (mat, grow) => P(mat, hnTorso(tx, tz, grow));
    if (papai) {                                                                  // polo branca de gola e botões
      base(polo, 1.0);
      P(polo, humTf(new THREE.TorusGeometry(0.075, 0.012, 7, 20), { rx: Math.PI / 2 + 0.1, y: 0.505, z: 0.0 }));
      [-1, 1].forEach(s => P(polo, humTf(new THREE.BoxGeometry(0.05, 0.04, 0.01), { rx: 0.55, rz: s * 0.5, x: s * 0.042, y: 0.47, z: 0.1 })));
      P(pele, hnE(0.032, 0.045, 0.012, 0, 0.475, zc(0.475) - 0.003));
      P(poloSomb, humTf(new THREE.SphereGeometry(1, 10, 8), { sx: 0.017, sy: 0.1, sz: 0.009, rx: -0.4, y: 0.395, z: zc(0.395) + 0.003 }));
      [0.45, 0.4, 0.355].forEach(y => P(botao, hnE(0.0085, 0.0085, 0.006, 0, y, zc(y) + 0.006)));
      P(poloSomb, humTf(new THREE.TorusGeometry(tx * 0.95, 0.012, 6, 22), { sy: 0.9, rx: Math.PI / 2, y: -0.025 }));      // barra da camisa
    } else if (mama) {                                                            // camisa azul-marinho de manga longa, colada na calça
      base(marinho, 1.0);
      P(marinho, humTf(new THREE.TorusGeometry(0.073, 0.011, 7, 20), { rx: Math.PI / 2 + 0.1, y: 0.503, z: 0.0 }));
      [-1, 1].forEach(s => P(marinhoCl, humTf(new THREE.BoxGeometry(0.055, 0.05, 0.012), { rx: 0.5, rz: s * 0.5, x: s * 0.042, y: 0.462, z: 0.098 })));
      P(marinhoCl, humTf(new THREE.SphereGeometry(1, 10, 8), { sx: 0.013, sy: 0.14, sz: 0.007, rx: -0.4, y: 0.35, z: zc(0.35) + 0.003 }));
      [0.42, 0.37, 0.32, 0.27].forEach(y => P(humMat('#c8cfe6', 0.2), hnE(0.007, 0.007, 0.005, 0, y, zc(y) + 0.005)));
      P(pele, hnE(0.036, 0.055, 0.012, 0, 0.465, zc(0.465) - 0.003));                                                   // abertura da gola
      P(ouroM, humTf(new THREE.TorusGeometry(0.083, 0.0045, 5, 24), { rx: Math.PI / 2 + 0.55, y: 0.466, z: 0.022 }));    // colar fino
      P(ouroM, hnE(0.011, 0.011, 0.007, 0, 0.4, zc(0.4) + 0.005));
    } else {
      base(pele, 1.0);                                                            // Sofia: a pele aparece entre a blusa e a saia
    }
    P(pele, humTf(new THREE.CylinderGeometry(0.056, 0.063, 0.13, 14), { y: 0.5 }));   // pescoço
    P.out(torso, true);
    if (sofia) {
      const E = humParts();                                                       // camisa do time: gola, faixa e número nas costas
      E(teal, hnTorso(tx, tz, 1.05));
      E(branco, humTf(new THREE.TorusGeometry(0.09, 0.016, 7, 20), { rx: Math.PI / 2 + 0.1, y: 0.49 })); E(branco, humTf(new THREE.TorusGeometry(tx * 1.03, 0.013, 6, 22), { sy: 0.9, rx: Math.PI / 2, y: 0.03 }));
      E(humMat('#1b1b2f'), humTf(new THREE.TorusGeometry(0.1, 0.02, 7, 20), { rx: Math.PI / 2 - 0.1, y: 0.47 }));                // fone no pescoço
      [-1, 1].forEach(s => { E(humMat('#ff5fa2'), humTf(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 14), { rz: Math.PI / 2, x: s * 0.118, y: 0.44, z: 0.02 })); });
      outV(E, torso, 'esporte', true);
      const bz = tz * 1.07 * 0.98, Rn = Math.pow(tx * 1.05, 2) / bz + 0.004, an = 0.23 / Rn;           // número da camisa colado na curva das costas
      const num = new THREE.Mesh(new THREE.CylinderGeometry(Rn, Rn, 0.23, 20, 1, true, Math.PI - an / 2, an), new THREE.MeshBasicMaterial({ map: numeroTex(), transparent: true, fog: false }));
      num.position.set(0, 0.24, -bz + Rn - 0.004); torso.add(num); vars.esporte.push(num);
      const F2 = humParts();                                                      // blusa de alça com babado (amarela)
      F2(amarelo, hnE(tx * 1.04, 0.1, tz * 1.06, 0, 0.375, 0));
      for (let k = 0; k < 20; k++) { const a = k / 20 * Math.PI * 2; F2(amareloCl, humTf(new THREE.SphereGeometry(1, 8, 6), { sx: 0.05, sy: 0.026, sz: 0.032, ry: a, x: Math.sin(a) * tx * 1.08, y: 0.452, z: Math.cos(a) * tz * 1.1 })); }
      for (let k = 0; k < 20; k++) { const a = (k + 0.5) / 20 * Math.PI * 2; F2(amarelo, humTf(new THREE.SphereGeometry(1, 8, 6), { sx: 0.05, sy: 0.024, sz: 0.032, ry: a, x: Math.sin(a) * tx * 1.1, y: 0.418, z: Math.cos(a) * tz * 1.12 })); }
      [-1, 1].forEach(s => { F2(amarelo, humTf(new THREE.BoxGeometry(0.02, 0.01, 0.17), { x: s * 0.1, y: 0.469, z: 0.0, rz: -s * 0.22 })); });
      outV(F2, torso, 'festa', true);
    }
  }

  // ---- braços: ombro redondo, braço contínuo, cotovelo, antebraço e mão com dedos e polegar ----
  const lu = 0.29, lf = 0.26;
  const mkArm = sx => {
    const sho = grp(torso, sx * sw, 0.425, 0), elb = grp(sho, 0, -lu, 0), mao = grp(elb, 0, -lf, 0);
    const A = humParts(), B = humParts(), M = humParts();
    const ru0 = 0.068 * ar, ru1 = 0.056 * ar, rf0 = 0.056 * ar, rf1 = 0.043 * ar, ah = ar * 1.1;
    hnAdd(A, pele, hnCap(ru0, ru1, 0, -lu)); hnAdd(B, pele, hnCap(rf0, rf1, 0, -lf));
    if (papai) { hnAdd(A, polo, hnCap(ru0 * 1.14, ru0 * 1.2, 0.0, -0.13)); A(poloSomb, humTf(new THREE.CylinderGeometry(ru0 * 1.21, ru0 * 1.21, 0.02, 14), { y: -0.135 })); }
    if (mama) { hnAdd(A, marinho, hnCap(ru0 * 1.2, ru1 * 1.2, 0, -lu)); hnAdd(B, marinho, hnCap(rf0 * 1.2, rf1 * 1.14, 0, -lf * 0.93)); B(marinhoCl, humTf(new THREE.CylinderGeometry(rf1 * 1.2, rf1 * 1.2, 0.03, 14), { y: -lf * 0.93 })); }
    // mão: palma, quatro dedos levemente curvados e o polegar
    M(pele, hnE(0.042 * ah, 0.052 * ah, 0.022 * ah, 0, -0.05 * ah, 0));
    [-1.5, -0.5, 0.5, 1.5].forEach((k, i) => { const len = [0.044, 0.052, 0.05, 0.04][i] * ah, r = 0.0125 * ah, gs = hnCap(r, r * 0.9, 0, -len, 0, 0); gs.forEach(q => { q.rotateX(-0.28); q.translate(k * 0.0215 * ah, -0.088 * ah, 0.004 * ah); M(pele, q); }); });
    const th = hnCap(0.0145 * ah, 0.012 * ah, 0, -0.05 * ah); th.forEach(q => { q.rotateX(-0.3); q.rotateZ(-sx * 0.5); q.translate(-sx * 0.038 * ah, -0.036 * ah, 0.012 * ah); M(pele, q); });
    A.out(sho, true); B.out(elb, true); M.out(mao, true);
    if (sofia) {
      const E = humParts(); hnAdd(E, teal, hnCap(ru0 * 1.32, ru0 * 1.34, 0.0, -0.1)); outV(E, sho, 'esporte', true);
    }
    return { sho, elb, mao };
  };
  const armL = mkArm(-1), armR = mkArm(1);

  // ---- cabeça e rosto ----
  const F = hnFace(C), head = grp(torso, 0, 0.53 + F.ry, 0), hairB = grp(head, 0, -0.05 * c, -0.12 * c);
  { const P = humParts(); P(pele, hnHeadGeo(F));
    [-1, 1].forEach(s => P(pele, hnE(0.027 * c, 0.043 * c, 0.022 * c, s * F.rx * 0.985, -0.005 * c, -0.012 * c)));
    P(peleN, humTf(new THREE.SphereGeometry(1, 12, 9), { sx: 0.03 * c, sy: 0.026 * c, sz: 0.026 * c, y: -0.03 * c, z: F.z(0, -0.03 * c) + 0.002 * c }));
    P.out(head, true); }
  const eyes = grp(head, 0, 0.025 * c, 0);                                          // os olhos piscam escalando este grupo
  { const P = humParts(), pw = humMat('#fbf7f0', 0.35), ir = humMat(C.iris, 0.2), pu = humMat('#0b0705', 0.1), br = humMat('#ffffff', 1);
    [-1, 1].forEach(s => {
      const ex = 0.072 * c, ey = 0.025 * c, zc0 = F.z(ex, ey) - 0.005 * c, yaw = s * 0.3;
      const E = (mat, sx_, sy_, sz_, ox, oy, oz) => { const q = new THREE.SphereGeometry(1, 12, 9); q.scale(sx_ * c, sy_ * c, sz_ * c); q.translate(ox * c, oy * c, oz * c); q.rotateY(yaw); q.translate(s * ex, 0, zc0); P(mat, q); };
      E(pw, 0.045, 0.054, 0.03, 0, 0, 0); E(ir, 0.034, 0.043, 0.014, 0.0, -0.003, 0.021); E(pu, 0.019, 0.024, 0.01, 0.0, -0.003, 0.029); E(br, 0.009, 0.009, 0.006, 0.011, 0.016, 0.036);
      if (!papai) {                                                               // cílios: linha escura acima do olho
        const t = new THREE.TorusGeometry(0.052 * c, 0.0075 * c, 6, 14, Math.PI * 0.95); t.rotateZ(Math.PI * 0.025); t.scale(1, 1.12, 1); t.translate(0, 0.0, 0.012 * c); t.rotateY(yaw); t.translate(s * ex, 0, zc0); P(pu, t);
        const f = new THREE.SphereGeometry(1, 8, 6); f.scale(0.013 * c, 0.006 * c, 0.006 * c); f.rotateZ(s * 0.5); f.translate(s * 0.052 * c, 0.028 * c, 0.012 * c); f.rotateY(yaw); f.translate(s * ex, 0, zc0); P(pu, f);
      }
    });
    P.out(eyes, false); }
  // o olho esquerdo/direito: sobrancelhas (grossas no Diego, finas e arqueadas nelas)
  const brows = grp(head, 0, 0, 0);
  { const P = humParts(), t = papai ? 0.026 : mama ? 0.013 : 0.012, mat = hnDecal(C.sobr, 1, 0.2);
    [-1, 1].forEach(s => P(mat, hnGrid(F, 14, 2, (u, v) => { const x = s * (0.034 + (papai ? 0.082 : 0.07) * u), yc = 0.103 + 0.016 * Math.sin(Math.PI * u * 0.9 + 0.15) - 0.011 * u, th = t * (0.55 + 0.45 * Math.sin(Math.PI * (0.1 + 0.8 * u))); return [x, yc + (v - 0.5) * th]; }, 0.0015)));
    P.out(brows, false); }
  // sorriso aberto com dentes e língua (colado na face, acompanha a curvatura)
  const MT = -0.087, mouth = grp(head, 0, MT * c, 0), mo = papai ? 0.024 : 0;
  { const P = humParts(), mw = 0.066, dep = 0.054, yU = x => MT + 0.016 * (x / mw) * (x / mw), prof = (u, e) => Math.pow(Math.max(0, 1 - u * u), e);
    const lab = hnDecal(C.labio, 1, 0.3), inte = hnDecal('#4a1414', 2, 0.15), dent = hnDecal('#fffaf0', 3, 0.5), ling = hnDecal('#d4616c', 3, 0.25);
    P(lab, hnGrid(F, 22, 4, (u, v) => { const x = (u * 2 - 1) * mw * 1.13, uu = x / (mw * 1.13), top = yU(x) + 0.006, bot = top - ((dep + 0.014) * prof(uu, 0.75) + 0.002); return [x, bot + v * (top - bot)]; }, 0.0012 + mo, MT));
    P(inte, hnGrid(F, 22, 4, (u, v) => { const x = (u * 2 - 1) * mw, top = yU(x), bot = top - dep * prof(x / mw, 0.75); return [x, bot + v * (top - bot)]; }, 0.0016 + mo, MT));
    P(dent, hnGrid(F, 20, 2, (u, v) => { const x = (u * 2 - 1) * mw * 0.94, top = yU(x) - 0.0006, bot = top - 0.028 * prof(x / (mw * 0.94), 0.5); return [x, bot + v * (top - bot)]; }, 0.002 + mo, MT));
    P(ling, hnGrid(F, 14, 3, (u, v) => { const x = (u * 2 - 1) * 0.04, bot = yU(x) - dep * prof(x / mw, 0.75) + 0.001, top = bot + 0.021 * prof(x / 0.04, 0.7); return [x, bot + v * (top - bot)]; }, 0.002 + mo, MT));
    P.out(mouth, false); }
  if (!papai) {                                                                      // bochechas coradas
    const P = humParts(), mat = hnDecal(mama ? '#cf7f66' : '#d48a6a', 1, 0.2);
    [-1, 1].forEach(s => P(mat, hnGrid(F, 14, 2, (u, v) => [s * 0.108 + 0.032 * v * Math.cos(u * Math.PI * 2), -0.058 + 0.022 * v * Math.sin(u * Math.PI * 2)], 0.001)));
    P.out(head, false);
  }

  // ---- cabelo e barba: o que dá a cara de cada um, até de longe ----
  const rnd = (() => { let q = papai ? 777 : mama ? 4242 : 99; return () => (q = (q * 1664525 + 1013904223) % 4294967296) / 4294967296; })();
  const info = { novo: true, pele: C.pele, cabelo: papai ? '#0d0a09' : mama ? '#24130a' : '#141010', barba: papai, cachos: 0, luzes: 0, mechas: 0 };
  let tail = null;
  const sk = (th, ps, s) => new THREE.Vector3(Math.sin(th) * Math.sin(ps) * F.rx * s, Math.cos(th) * F.ry * s, Math.sin(th) * Math.cos(ps) * F.rz * s);
  const mecha = (o) => {                                                             // caminho de uma mecha: sobe pelo couro cabeludo, passa pela orelha e cai (com cachos)
    const pts = [], N = 17, a = 0.4, thE = Math.PI / 2 + o.dth, sn = Math.sin(o.psf), cs = Math.cos(o.psf), eR = new THREE.Vector3(sn, 0, cs), eT = new THREE.Vector3(cs, 0, -sn);
    for (let j = 0; j <= N; j++) {
      const u = j / N; let p;
      if (u <= a) { const q = u / a; p = sk(o.th0 + (thE - o.th0) * Math.pow(q, 1.5), o.ps0 + (o.psf - o.ps0) * Math.pow(q, 0.8), o.s * (0.86 + 0.14 * hnSm(0, 0.35, q))); }
      else { const v = (u - a) / (1 - a); p = sk(thE, o.psf, o.s); p.y -= o.L * c * v; p.addScaledVector(eR, o.flare * c * v); p.x += (o.dx || 0) * c * v; p.z += (o.dz || 0) * c * v; }
      const v2 = Math.max(0, (u - a * 0.5) / (1 - a * 0.5)), amp = o.A * c * Math.min(1, v2 * 2.4), ang = o.ph + Math.PI * 2 * o.n * v2;
      p.addScaledVector(eR, amp * Math.cos(ang)); p.addScaledVector(eT, amp * Math.sin(ang)); p.y += amp * 0.3 * Math.sin(ang * 0.5);
      pts.push(p);
    }
    return pts;
  };
  if (papai) {
    const P = humParts(), hm = hnHair(true), B = humParts(), cabelo = new THREE.Color('#0d0a09'), fade = new THREE.Color('#34302c');
    // cabelo preto curto: laterais baixas (degradê) e mais volume no topo
    const hairMask = (x, y, z) => { const az = Math.abs(Math.atan2(x, z)), front = 0.145 - 0.075 * Math.pow(Math.abs(x) / 0.16, 2); let hl = front + (0.045 - front) * hnSm(0.4, 1.0, az); hl += (-0.085 - hl) * hnSm(1.9, 2.7, az); return hnSm(hl - 0.022, hl + 0.022, y); };
    P(hm, hnShell(F, hairMask, (x, y, z) => 0.007 + 0.052 * hnSm(0.06, 0.17, y) + 0.05 * hnSm(0.1, 0.19, y) * hnSm(-0.02, 0.12, z), (x, y, z, m, cc) => { cc.copy(fade).lerp(cabelo, hnSm(0.03, 0.14, y)); }, C.pele));
    const hh = hnHair(false), Q = humParts();                                         // topo penteado para cima
    [[0, 0.222, 0.1, 0.105, 0.042, 0.075, 0.85]]
      .forEach(([x, y, z, sx, sy, sz, rx], i) => Q(hh, hnCol(humTf(new THREE.SphereGeometry(1, 16, 10), { sx: sx * c, sy: sy * c, sz: sz * c, rx: -rx, x: x * c, y: y * c, z: z * c }), i === 1 ? '#1a1512' : '#0d0a09')));
    P.out(head, false); Q.out(head, false);
    // barba cheia aparada: costeletas, bochechas, queixo e bigode ligados, com a boca livre
    const barbaMask = (x, y, z) => {
      const ax = Math.abs(x), topL = -0.046 + 0.09 * hnSm(0.085, 0.18, ax);
      return hnSm(topL + 0.034, topL - 0.034, y) * hnSm(-0.07, 0.0, z);
    };
    B(hm, hnShell(F, barbaMask, (x, y, z) => 0.017 + 0.013 * hnSm(-0.12, -0.19, y), (x, y, z, m, cc) => { cc.set('#14100d').lerp(new THREE.Color('#3a2c22'), (1 - hnSm(0.25, 0.9, m)) * 0.8).lerp(new THREE.Color('#2a231e'), hnSm(-0.12, -0.02, y) * 0.4 + 0.15 * Math.sin(x * 70 + y * 50)); }, C.pele));
    B.out(head, false);
  } else {
    const hm = hnHair(true), hh = hnHair(false), P = humParts(), Pb = humParts(), Ph = humParts();
    const raiz = new THREE.Color(mama ? '#24130a' : '#12100f'), meio = new THREE.Color('#6a3b1a'), ponta = new THREE.Color('#c88b3e'), escalpo = new THREE.Color(mama ? '#7a5236' : '#5a4636');
    const hairMask = (x, y, z) => { const az = Math.abs(Math.atan2(x, z)), front = (mama ? 0.142 : 0.138) - 0.1 * Math.pow(Math.abs(x) / 0.17, 3); let hl = front + (-0.03 - front) * hnSm(0.55, 1.25, az); hl += (-0.14 - hl) * hnSm(1.9, 2.5, az); return hnSm(hl - 0.012, hl + 0.012, y); };
    Ph(hm, hnShell(F, hairMask, (x, y, z) => (mama ? 0.03 : 0.024) * (0.55 + 0.45 * hnSm(0, 0.03, Math.abs(x))), (x, y, z, m, cc) => { cc.copy(raiz); if (y > 0.05 && z > -0.04) cc.lerp(escalpo, hnSm(0.012, 0.0, Math.abs(x)) * 0.9); }, C.pele));
    Ph.out(head, false);
    const fundo = mama ? ['#3d2111', '#a06a2c'] : ['#0f0d0c', '#171413'];                 // massa por trás das mechas: nenhum vão
    [[0.205, 0.27, 0.115, 0, -0.27, -0.13, fundo[0]], [0.2, 0.22, 0.09, 0, -0.43, -0.17, fundo[1]]].forEach(([sx, sy, sz, x, y, z, cor]) => Pb(hh, hnCol(humTf(new THREE.SphereGeometry(1, 14, 9), { sx: sx * c, sy: sy * c, sz: sz * c, x: x * c, y: y * c + 0.05 * c, z: z * c + 0.12 * c }), cor)));
    const cor = (jit) => (u, cc) => {
      if (mama) { cc.copy(raiz); const t = hnSm(0.3, 0.88, u); cc.lerp(meio, hnSm(0.18, 0.6, u)).lerp(ponta, t * 0.95); cc.multiplyScalar(0.94 + jit * 0.14); }
      else { cc.copy(raiz).lerp(new THREE.Color('#2b211c'), 0.55 * Math.sin(Math.min(1, u * 1.6) * Math.PI) + jit * 0.2); }
    };
    const cr = mama ? { n: 2.6, A: 0.038, rad: 0.026 } : { n: 0, A: 0, rad: 0.04 };
    const add = (pts, dest, rad, jit) => { const geo = hnLock(pts, rad, cor(jit), mama ? 28 : 20); if (dest === 'b') { geo.translate(0, 0.05 * c, 0.12 * c); Pb(hh, geo); } else P(hh, geo); info.mechas++; if (mama) info.cachos++; if (mama && jit > 0.7) info.luzes++; };
    [-1, 1].forEach(sg => {
      for (let k = 0; k < (mama ? 8 : 6); k++) {                                    // mechas da frente: saem da risca, passam pela têmpora e caem à frente e ao lado dos ombros
        const t = k / ((mama ? 8 : 6) - 1), o = { th0: 0.34 + t * 0.42, ps0: sg * (0.02 + t * 0.3), psf: sg * (1.22 + t * 0.52), dth: 0.04 + t * 0.1, s: 1.07 + 0.003 * k, L: 0.38 + rnd() * 0.16, flare: t * 0.03, dx: -sg * (0.03 + (1 - t) * 0.04), dz: (1 - t) * 0.11, A: cr.A * (0.85 + rnd() * 0.5), n: cr.n * (0.85 + rnd() * 0.3), ph: rnd() * 6 };
        add(mecha(o), 'h', cr.rad * (0.9 + rnd() * 0.25), rnd());
      }
    });
    for (let k = 0; k < (mama ? 18 : 22); k++) {                                    // mechas de trás: caem pelas costas até abaixo dos ombros
      const t = k / ((mama ? 18 : 22) - 1), psf = 1.55 + t * (Math.PI * 2 - 3.1), o = { th0: 0.3 + rnd() * 0.5, ps0: psf, psf, dth: 0.1, s: 1.07 + rnd() * 0.02, L: 0.5 + rnd() * 0.08, flare: 0.012, A: cr.A * (0.8 + rnd() * 0.6), n: cr.n * (0.85 + rnd() * 0.3), ph: rnd() * 6 };
      add(mecha(o), 'b', cr.rad * (0.95 + rnd() * 0.3), rnd());
    }
    P.out(head, false); Pb.out(hairB, false);
    if (mama) { info.cabelo = '#24130a'; info.pontas = '#c88b3e'; }
  }

  const lab = makeLabel(sofia ? SOFIA.nome : NAMES[mama ? 1 : 0], sofia ? '#e84393' : PCOL[mama ? 1 : 0].css, 1.7, 0.43);
  // escala o corpo todo para a altura de cada um (a cabeça acompanha)
  const box0 = new THREE.Box3().setFromObject(body), esc = C.alvo / box0.max.y; body.scale.setScalar(esc);
  lab.position.y = C.alvo + 0.4; g.add(lab);
  const r = {
    g, human: true, novo: true, kind, body, pelvis, torso, head, eyes, brows, mouth, tail, lab, info, hairB: (mama || sofia) ? hairB : null, D,
    hipL: legL.hip, hipR: legR.hip, kneeL: legL.knee, kneeR: legR.knee, ankleL: legL.ankle, ankleR: legR.ankle,
    shoL: armL.sho, shoR: armR.sho, elbL: armL.elb, elbR: armR.elb, armL: armL.sho, armR: armR.sho, legL: legL.hip, legR: legR.hip,
    handL: armL.mao, handR: armR.mao, esc,
    off: papai ? 0 : mama ? 1.3 : 2.1, dim: { altura: C.alvo, cabeca: 2 * F.ry * esc, curlW: mama ? 0.4 * esc : 0 }, tag: null, saia: false
  };
  r.roupa = tag => {                                                                // a Sofia troca de roupa: 'esporte' (fase dela) ou 'festa' (depois dela)
    if (!sofia || r.tag === tag) return; r.tag = tag; r.saia = tag === 'festa';
    for (const k in vars) vars[k].forEach(q => { q.visible = k === tag; });
  };
  if (sofia) r.roupa('esporte');
  return r;
}
const criaGente = kind => PERSONAGENS_NOVOS ? buildHumanNovo(kind) : buildHuman(kind);

const players = [0, 1].map(i => {
  const p = {
    i, src: null, x: i ? 2 : -2, y: 0, z: -2, vx: 0, vy: 0, vz: 0, px: 0, pz: 0,
    ground: null, coyote: 0, jbuf: 0, jumped: false, stun: 0, invul: 0, flat: 0, pj: false, ph: false, emoteCd: 0, cel: 0,
    safe: { x: i ? 2 : -2, y: 0, z: -2 }, padPrev: -1, anim: 0, face: 0,
    inp: { ax: 0, ay: 0, jump: false, hold: false }
  };
  const o = PERSONAGENS_LIGADOS ? criaGente(i ? 'mamae' : 'papai') : buildChar({ ...PCOL[i], name: NAMES[i] }, i === 1);
  scene.add(o.g); p.o = o;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.66, 28), new THREE.MeshBasicMaterial({ color: new THREE.Color(PCOL[i].color), transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
  ring.rotation.x = -Math.PI / 2; ring.renderOrder = 5; scene.add(ring); p.ring = ring;
  return p;
});
const beads = [];
for (let k = 0; k < 14; k++) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(PCOL[k % 2].color), fog: false }));
  scene.add(m); beads.push(m);
}

/* =========================================================
   ÁUDIO
   ========================================================= */
let AC = null;
function initAudio() {
  try { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); } catch (e) { /* sem áudio */ }
}
function tone(f, d, type, v, f2, delay) {
  if (!AC) return;
  type = type || 'square'; v = v == null ? 0.06 : v; delay = delay || 0;
  const t = AC.currentTime + delay, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + d + 0.03);
}
function noise(d, v) {
  if (!AC) return;
  const n = Math.floor(AC.sampleRate * d), buf = AC.createBuffer(1, n, AC.sampleRate), data = buf.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = AC.createBufferSource(), g = AC.createGain(); g.gain.value = v; s.buffer = buf; s.connect(g); g.connect(AC.destination); s.start();
}
const sfx = {
  jump: () => tone(300, .14, 'square', .045, 720),
  land: () => tone(140, .08, 'sine', .08, 80),
  bump: () => tone(120, .1, 'square', .07, 70),
  wrong: () => { tone(190, .12, 'sawtooth', .05, 120); tone(150, .16, 'sawtooth', .05, 90, .1); },
  letter: i => { const b = [523, 587, 659, 698, 784][i] || 660; tone(b, .08, 'square', .06); tone(b * 1.5, .22, 'square', .06, null, .08); tone(b * 2, .3, 'triangle', .05, null, .16); },
  crack: () => { noise(.3, .14); tone(90, .3, 'sawtooth', .07, 40); },
  thump: () => { tone(70, .12, 'sine', .3, 45); tone(60, .14, 'sine', .25, 40, .16); },
  fanfare: () => {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, .18, 'square', .06, null, i * .12));
    [784, 988, 1175, 1568].forEach(f => tone(f, .8, 'square', .045, null, .55));
    [262, 392].forEach(f => tone(f, .8, 'triangle', .1, null, .55));
  },
  ready: () => tone(660, .1, 'square', .05, 990),
  count: go => tone(go ? 880 : 440, go ? .35 : .15, 'square', .06),
  pad: k => { tone(PADTONES[k], .4, 'triangle', .13); tone(PADTONES[k] * 2, .3, 'sine', .04); },
  boing: () => tone(200, .3, 'sine', .1, 700),
  pip: () => { tone(880, .06, 'square', .04); tone(1320, .1, 'square', .04, null, .06); },
  open: () => { tone(220, .5, 'sawtooth', .05, 440); tone(330, .5, 'square', .04, 660, .2); },
  boom: () => { noise(.7, .22); tone(70, .6, 'sine', .3, 30); },
  pop: () => { noise(.12, .2); tone(520, .09, 'square', .05, 1300); },
  chave: () => { tone(1047, .09, 'triangle', .08); tone(1568, .16, 'triangle', .07, null, .07); tone(2093, .22, 'sine', .04, null, .13); },
  chaveDentro: () => { tone(220, .1, 'square', .06, 330); tone(1319, .25, 'triangle', .07, null, .1); noise(.06, .12); },
  nota: n => { const f = [784, 880, 988, 1175, 1319][n % 5]; tone(f, .09, 'triangle', .07); tone(f * 2, .16, 'sine', .04, null, .05); },
  spike: () => { noise(.1, .24); tone(900, .14, 'sawtooth', .06, 180); }
};
/* ---- trilha original da fase da Sofia: sintetizada na hora (osciladores e ruído), sem arquivos e sem músicas de artistas.
   116 bpm, Lá menor (Am-F-C-G): bumbo, palma, chimbal, baixo sincopado, arpejo e melodia em 16 compassos (4 de introdução, depois repete só a parte com melodia). ---- */
const MUS = { bpm: 116, on: false, step: 0, next: 0, t0: 0, bus: null, nbuf: null };
const mHz = m => 440 * Math.pow(2, (m - 69) / 12);
const M_ACORDE = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];     // Am F C G (tríades)
const M_BAIXO = [45, 41, 48, 43];
const M_X = [[76, 0, 72, 76, 79, 0, 76, 72], [77, 0, 72, 77, 81, 0, 77, 72], [79, 0, 76, 79, 84, 0, 79, 76], [79, 0, 74, 79, 83, 0, 79, 74]];   // melodia, 8 colcheias por compasso (0 = pausa)
const M_Y = [[81, 0, 79, 76, 72, 0, 76, 79], [77, 0, 81, 84, 81, 0, 77, 72], [79, 76, 72, 76, 79, 0, 84, 0], [83, 0, 79, 74, 79, 0, 83, 86]];
function mTom(f, t, d, type, v, f2) {
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g); g.connect(MUS.bus); o.start(t); o.stop(t + d + 0.03);
}
function mRuido(t, d, v, tipo, f) {                       // ruído filtrado: chimbal (passa-alta) e palma (passa-faixa)
  const s = AC.createBufferSource(), flt = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = MUS.nbuf; flt.type = tipo; flt.frequency.value = f;
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  s.connect(flt); flt.connect(g); g.connect(MUS.bus); s.start(t); s.stop(t + d + 0.03);
}
function musicStart() {
  if (!AC || MUS.on) return;
  try {
    if (!MUS.nbuf) { const n = AC.sampleRate | 0, b = AC.createBuffer(1, n, AC.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; MUS.nbuf = b; }
    const g = AC.createGain(), t = AC.currentTime;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.8, t + 1.2);
    if (AC.createDynamicsCompressor) { const c = AC.createDynamicsCompressor(); g.connect(c); c.connect(AC.destination); } else g.connect(AC.destination);
    MUS.bus = g; MUS.step = 0; MUS.t0 = MUS.next = t + 0.12; MUS.on = true;
  } catch (e) { MUS.on = false; }
}
function musicStop() {
  if (!MUS.on) return;
  MUS.on = false;
  try { const g = MUS.bus.gain, t = AC.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value || 0.8, t); g.linearRampToValueAtTime(0.0001, t + 0.7); } catch (e) { /* sem áudio */ }
}
function musicPasso(i, t) {                               // um passo = uma semicolcheia
  const bar = Math.floor(i / 16), s = i % 16, b = bar < 16 ? bar : 4 + (bar - 16) % 12, ci = b % 4, ac = M_ACORDE[ci];
  if (s % 4 === 0) mTom(150, t, 0.16, 'sine', 0.55, 45);                                   // bumbo
  if (s === 10 && bar % 2) mTom(150, t, 0.14, 'sine', 0.4, 45);
  if (s === 4 || s === 12) { mRuido(t, 0.14, 0.22, 'bandpass', 1500); mTom(190, t, 0.08, 'triangle', 0.1, 130); }   // palma
  if (b >= 2) { if (s % 4 === 2) mRuido(t, 0.09, 0.07, 'highpass', 7000); else if (s % 2) mRuido(t, 0.03, 0.03, 'highpass', 8000); }   // chimbal
  if (s === 0 || s === 3 || s === 6 || s === 10 || s === 12) { const f = mHz(M_BAIXO[ci]); mTom(f, t, 0.2, 'triangle', 0.3); mTom(f * 2, t, 0.1, 'sine', 0.07); }   // baixo
  if (b >= 2) mTom(mHz(ac[[0, 1, 2, 1][s % 4]] + 12), t, 0.09, 'square', 0.016);           // arpejo
  if (s === 0) ac.forEach(m => mTom(mHz(m), t, 2.0, 'triangle', 0.035));                   // acorde (pad)
  if (b >= 4 && s % 2 === 0) {
    const m = (b < 8 || b >= 12 ? M_X : M_Y)[ci][s / 2];
    if (m) { mTom(mHz(m), t, 0.2, 'square', 0.03); mTom(mHz(m + 12), t, 0.12, 'sine', 0.012); }
  }
}
function musicTick() {                                    // chamada a cada passo do jogo: agenda a música um pouco à frente do relógio do áudio
  if (!MUS.on || !AC) return;
  try {
    const passo = 60 / MUS.bpm / 4, agora = AC.currentTime;
    if (MUS.next < agora - 0.5) { MUS.next = agora + 0.05; }                                // a aba ficou parada: recomeça sem tentar recuperar o atraso
    for (let n = 0; n < 8 && MUS.next < agora + 0.25; n++) { musicPasso(MUS.step, MUS.next); MUS.step++; MUS.next += passo; }
  } catch (e) { MUS.on = false; }
}
function musicBeat() {                                    // posição em tempos (4 por compasso) para o palco pulsar no ritmo; sem áudio usa o relógio do jogo
  return MUS.on && AC ? Math.max(0, (AC.currentTime - MUS.t0) * MUS.bpm / 60) : T * MUS.bpm / 60;
}


/* =========================================================
   ENTRADA (teclado + controles)
   ========================================================= */
const keys = new Set();
function getPad(i) {
  const g = navigator.getGamepads ? navigator.getGamepads() : [];
  const p = g[i]; return p && p.connected ? p : null;
}
function readInput(p) {
  const o = { ax: 0, ay: 0, jump: false, hold: false }, s = p.src;
  if (!s) return o;
  if (s.type === 'kb') {
    const k = KB[s.set];
    o.ax = (keys.has(k.right) ? 1 : 0) - (keys.has(k.left) ? 1 : 0);
    o.ay = (keys.has(k.down) ? 1 : 0) - (keys.has(k.up) ? 1 : 0);
    o.jump = keys.has(k.jump); o.hold = keys.has(k.hold);
    return o;
  }
  const g = getPad(s.index);
  if (!g) return o;
  const b = i => !!(g.buttons[i] && g.buttons[i].pressed);
  let ax = g.axes[0] || 0, ay = g.axes[1] || 0;
  const m = Math.hypot(ax, ay);
  if (m < 0.22) { ax = 0; ay = 0; } else { const k = Math.min(1, ((m - 0.22) / 0.78) * 1.15); ax = ax / m * k; ay = ay / m * k; }
  if (b(14)) ax = -1; if (b(15)) ax = 1; if (b(12)) ay = -1; if (b(13)) ay = 1;
  o.ax = ax; o.ay = ay; o.jump = b(0) || b(2);
  o.hold = [1, 3, 4, 5, 6, 7, 8, 9, 10, 11].some(b);
  return o;
}
/* vibração do controle (DualShock 4 no Chrome/Edge); em teclado ou controle sem suporte não faz nada */
function rumble(p, forte, fraco, ms) {
  if (!p.src || p.src.type !== 'pad') return;
  const g = getPad(p.src.index), v = g && g.vibrationActuator;
  if (!v || !v.playEffect) return;
  try { const r = v.playEffect('dual-rumble', { duration: ms, strongMagnitude: forte, weakMagnitude: fraco }); if (r && r.catch) r.catch(() => {}); } catch (e) { /* sem suporte */ }
}
function rumbleAll(forte, fraco, ms) { players.forEach(p => rumble(p, forte, fraco, ms)); }
function sameSrc(a, b) { return a && b && a.type === b.type && (a.type === 'pad' ? a.index === b.index : a.set === b.set); }
function assign(src) {
  if (players.some(p => sameSrc(p.src, src))) return false;
  const p = players.find(q => !q.src); if (!p) return false;
  p.src = src; p.pj = true; p.ph = true; sfx.ready(); return true;
}
function tryAssignPads() {
  const g = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const pad of g) {
    if (!pad || !pad.connected) continue;
    if (players.some(p => p.src && p.src.type === 'pad' && p.src.index === pad.index)) continue;
    if (pad.buttons.some(b => b.pressed)) assign({ type: 'pad', index: pad.index });
  }
}
function kbAssign(code) {
  const w = ['KeyA', 'KeyD', 'KeyW', 'KeyS', 'Space', 'KeyE'], a = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', 'ShiftRight'];
  if (w.includes(code)) assign({ type: 'kb', set: 'wasd' }); else if (a.includes(code)) assign({ type: 'kb', set: 'arrows' });
}
function srcName(s) { return !s ? '' : s.type === 'pad' ? 'CONTROLE ' + (s.index + 1) : KB[s.set].label; }
function toggleFS() { try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch (e) { /* ignorado */ } }

window.addEventListener('keydown', e => {
  if (e.target && e.target.tagName === 'INPUT') return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (state === 'secret') return;
  initAudio();
  if (e.code === 'KeyF') toggleFS();
  if (e.code === 'KeyT' && (state === 'lobby' || state === 'countdown')) { const t = players[0].src; players[0].src = players[1].src; players[1].src = t; sfx.ready(); }
  if (e.code === 'KeyR' && state === 'reveal' && rt > 6) resetGame('countdown');
  if (e.code === 'KeyN' && REHEARSAL && state === 'play') debugSkip();
  kbAssign(e.code);
});
window.addEventListener('keyup', e => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

/* =========================================================
   PARTÍCULAS (confete, fagulhas, poeira)
   ========================================================= */
const NP = 3000;
const pm = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.22, 0.14), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, fog: false }), NP);
pm.instanceMatrix.setUsage(THREE.DynamicDrawUsage); pm.frustumCulled = false; scene.add(pm);
const PA = { x: new Float32Array(NP), y: new Float32Array(NP), z: new Float32Array(NP), vx: new Float32Array(NP), vy: new Float32Array(NP), vz: new Float32Array(NP),
  rx: new Float32Array(NP), ry: new Float32Array(NP), rz: new Float32Array(NP), wx: new Float32Array(NP), wy: new Float32Array(NP), wz: new Float32Array(NP),
  life: new Float32Array(NP), max: new Float32Array(NP), size: new Float32Array(NP), g: new Float32Array(NP), vis: new Uint8Array(NP) };
const dummy = new THREE.Object3D(), tmpCol = new THREE.Color();
let pidx = 0, colorDirty = false;
for (let i = 0; i < NP; i++) { pm.setColorAt(i, tmpCol.set('#ffffff')); dummy.scale.set(0, 0, 0); dummy.updateMatrix(); pm.setMatrixAt(i, dummy.matrix); }
function emit(x, y, z, vx, vy, vz, hex, size, life, g) {
  const i = pidx; pidx = (pidx + 1) % NP;
  PA.x[i] = x; PA.y[i] = y; PA.z[i] = z; PA.vx[i] = vx; PA.vy[i] = vy; PA.vz[i] = vz;
  PA.rx[i] = Math.random() * 6; PA.ry[i] = Math.random() * 6; PA.rz[i] = Math.random() * 6;
  PA.wx[i] = (Math.random() - .5) * 10; PA.wy[i] = (Math.random() - .5) * 10; PA.wz[i] = (Math.random() - .5) * 10;
  PA.life[i] = life; PA.max[i] = life; PA.size[i] = size; PA.g[i] = g; PA.vis[i] = 1;
  pm.setColorAt(i, tmpCol.set(hex)); colorDirty = true;
}
function palette() { return SECRET === 'o' ? BOY : GIRL; }
function resultHex() { return SECRET === 'o' ? '#4aa3ff' : '#ff7eb6'; }
function confetti(x, y, z, n, spread) {
  const cols = palette();
  for (let k = 0; k < n; k++) {
    const a = Math.random() * 6.283, up = 4 + Math.random() * 9, sp = Math.random() * (spread || 6);
    emit(x, y, z, Math.cos(a) * sp, up, Math.sin(a) * sp, cols[(Math.random() * cols.length) | 0], 0.9 + Math.random() * 0.9, 4 + Math.random() * 3, 7);
  }
}
// Confete perto da lente vira quadrado gigante: a menos de CONF_PERTO m da câmera a partícula some e,
// até CONF_LONGE m, vai aparecendo aos poucos (ver updateParticles). A chuva nem nasce dentro dessa zona.
const CONF_PERTO = 5, CONF_LONGE = 10;
function rainConfetti(cx, cz, n) {
  const cols = palette(), cp = camera.position;
  for (let k = 0; k < n; k++) {
    let x, y, z;
    for (let t = 0; t < 8; t++) {   // se nascer colado na câmera, sorteia de novo: a quantidade de confete é a mesma
      x = cx + (Math.random() - .5) * 30; y = 8 + Math.random() * 5; z = cz + (Math.random() - .5) * 30;
      if (Math.hypot(x - cp.x, y - cp.y, z - cp.z) > CONF_LONGE) break;
    }
    emit(x, y, z, (Math.random() - .5) * 1.5, -1 - Math.random(), (Math.random() - .5) * 1.5,
      cols[(Math.random() * cols.length) | 0], 0.9 + Math.random() * 0.9, 6, 0.4);
  }
}
function sparkle(x, y, z, n) {
  for (let k = 0; k < (n || 16); k++) {
    const a = Math.random() * 6.283, e = Math.random() * 3.14 - 1.57, sp = 2 + Math.random() * 4;
    emit(x, y, z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 2, Math.sin(a) * Math.cos(e) * sp, Math.random() < .5 ? '#ffe066' : '#ffffff', 0.55, 0.7 + Math.random() * 0.4, 7);
  }
}
function firework(x, y, z) {
  const cols = palette();
  for (let k = 0; k < 70; k++) {
    const a = Math.random() * 6.283, e = Math.acos(2 * Math.random() - 1), sp = 5 + Math.random() * 4;
    emit(x, y, z, Math.sin(e) * Math.cos(a) * sp, Math.cos(e) * sp, Math.sin(e) * Math.sin(a) * sp, cols[(Math.random() * cols.length) | 0], 0.7, 1.1 + Math.random() * 0.6, 5);
  }
}
function dust(p) {
  for (let k = 0; k < 6; k++) {
    const a = Math.random() * 6.283;
    emit(p.x, p.y + 0.1, p.z, Math.cos(a) * 1.4, 0.8 + Math.random(), Math.sin(a) * 1.4, '#ffffff', 0.5, 0.5, 2);
  }
}
const fadeCams = [];                      // posições das câmeras ativas (1 no jogo normal, 2 ou 3 na tela dividida)
function updateParticles(dt) {
  const perto2 = CONF_LONGE * CONF_LONGE, cams = fadeCams.length ? fadeCams : [camera.position];
  for (let i = 0; i < NP; i++) {
    if (PA.life[i] <= 0) { if (PA.vis[i]) { PA.vis[i] = 0; dummy.scale.set(0, 0, 0); dummy.updateMatrix(); pm.setMatrixAt(i, dummy.matrix); } continue; }
    PA.life[i] -= dt;
    PA.vy[i] -= PA.g[i] * dt; if (PA.vy[i] < -3.2 && PA.g[i] > 3) PA.vy[i] = -3.2;
    const drag = Math.exp(-0.7 * dt); PA.vx[i] *= drag; PA.vz[i] *= drag;
    PA.x[i] += PA.vx[i] * dt; PA.y[i] += PA.vy[i] * dt; PA.z[i] += PA.vz[i] * dt;
    PA.rx[i] += PA.wx[i] * dt; PA.ry[i] += PA.wy[i] * dt; PA.rz[i] += PA.wz[i] * dt;
    let sc = PA.size[i] * Math.min(1, PA.life[i] / 0.35);
    let d2 = Infinity;
    for (const cp of cams) { const dx = PA.x[i] - cp.x, dy = PA.y[i] - cp.y, dz = PA.z[i] - cp.z, q = dx * dx + dy * dy + dz * dz; if (q < d2) d2 = q; }
    if (d2 < perto2) { const u = Math.max(0, (Math.sqrt(d2) - CONF_PERTO) / (CONF_LONGE - CONF_PERTO)); sc *= u * u * (3 - 2 * u); }   // some perto da lente
    dummy.position.set(PA.x[i], PA.y[i], PA.z[i]); dummy.rotation.set(PA.rx[i], PA.ry[i], PA.rz[i]); dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix(); pm.setMatrixAt(i, dummy.matrix);
  }
  pm.instanceMatrix.needsUpdate = true;
  if (colorDirty && pm.instanceColor) { pm.instanceColor.needsUpdate = true; colorDirty = false; }
}

/* =========================================================
   LÓGICA DO JOGO
   ========================================================= */
let cur = 0, rt = 0, flash = 0, shake = 0, cdT = 0, lastN = 4, goT = 0, playT = 0, leashHit = 0, revealed = false, fwQueue = [], msg = { text: '', t: 0 };

function say(text, secs) { msg = { text, t: secs }; }
function resetGame(next) {
  blocks.forEach(b => { b.revealed = false; b.active = false; b.vis = 'locked'; b.bump = 0; b.mesh.scale.set(1, 1, 1); b.mesh.material = blockMats(TEX.locked, '#000000'); b.marker.visible = false; });
  cur = 0; rt = 0; flash = 0; shake = 0; goT = 0; playT = 0; leashHit = 0; revealed = false; fwQueue = []; msg = { text: '', t: 0 };
  stage1.prog = 0; stage1.open = false; stage1.anim = 0; world.gate.off = false; world.gate.y = 2; world.gate.top = 4; world.gate.mesh.position.y = 2; world.gate.mesh.visible = true;
  elev.h = 0; simon.state = 'wait'; simon.seq = []; simon.k = 0; simon.idx = 0;
  fin.unlocked = false; fin.charge = 0; fin.bonk = [-1e9, -1e9]; fin.hb = 0; fin.circles.forEach(c => { c.mesh.visible = c.rim.visible = false; });
  pads.forEach(p => { p.glow = 0; });
  PA.life.fill(0); hemi.color.set(HEMI_COR);
  novidadesReset();
  players.forEach((p, i) => {
    p.x = i ? 2 : -2; p.y = 0; p.z = -2; p.vx = p.vy = p.vz = 0; p.ground = null; p.stun = 0; p.invul = 0; p.flat = 0; p.cel = 0;
    p.safe = { x: p.x, y: 0, z: p.z }; p.px = p.x; p.pz = p.z;
  });
  $('banner').classList.remove('on'); $('banner').classList.remove('mini'); $('banner').classList.remove('nome'); $('vig').style.opacity = 0;
  state = next;                                         // o estado novo vale antes de posicionar a câmera (com o estado velho, o R depois da revelação posicionava a câmera como na revelação)
  buildSlots();
  snapCamera(); placaA = 1;
  if (next === 'countdown') { cdT = 3; lastN = 4; abertura(); }
}
function respawn(p, i) {
  const s = p.safe;
  p.x = s.x + (i ? 0.7 : -0.7); p.y = s.y + 0.3; p.z = s.z; p.vx = p.vy = p.vz = 0; p.ground = null; p.invul = 1.4; p.stun = 0; p.px = p.x; p.pz = p.z;
  sfx.boing(); sparkle(p.x, p.y + 1, p.z, 10);
  say(NAMES[i] + ' voltou! Sem problema.', 2.2);
}

function hitBlock(pi, bi) {
  const b = blocks[bi];
  b.bump = 0.28;
  if (state !== 'play' || b.revealed) { sfx.bump(); return; }
  if (bi !== cur || !b.active) { sfx.bump(); say(bi === cur ? (bi === 5 && CHAVES_LIGADAS ? 'O ovo ainda está trancado: faltam as chaves!' : 'Esse bloco ainda está travado. Resolvam o desafio!') : 'Calma! Ainda não é o bloco da vez.', 2.4); return; }
  if (bi < 5) {
    if (b.owner !== pi) { sfx.wrong(); say('É a vez de ' + NAMES[b.owner] + '!', 2.4); return; }
    revealLetter(b);
  } else {
    if (fin.unlocked) { sfx.bump(); return; }
    const now = performance.now(); fin.bonk[pi] = now;
    if (Math.abs(fin.bonk[pi] - fin.bonk[1 - pi]) <= 550) {
      fin.unlocked = true; sfx.crack(); sparkle(b.x, b.y, b.z, 30); shake = 6;
      fin.circles.forEach(c => { c.mesh.visible = c.rim.visible = true; });
      say('', 0);
    } else { sfx.bump(); say('Os dois juntos! Pulem na mesma hora.', 2.6); }
  }
}
function revealLetter(b) {
  rumbleAll(0.3, 0.7, 180);
  b.revealed = true; b.active = false; b.vis = 'done';
  b.mesh.material = blockMats(TEX[b.letter], '#221a00');
  sfx.letter(b.i); sparkle(b.x, b.y, b.z, 26); shake = 3;
  cur++; say('', 0); buildSlots(b.i);
  if (PISTAS_LIGADAS && b.i === 1 && !pistas.done) { pistas.pending = true; pistas.t = 2.6; }   // letra E: vêm as pistas em tela dividida
  if (BONUS_LIGADO && b.i === 4 && !bonus.done) { bonus.pending = true; bonus.t = 2.4; }          // última letra: vem a fase da irmã mais velha
  else if (CHAVES_LIGADAS && b.i === 4 && !ovo.done) { ovo.pending = true; ovo.wait = 2.4; }     // sem a fase da Sofia: direto para as chaves no ovo
}

/* ---- movimento do jogador ---- */
function axisX(p, d) {
  for (const s of solids) {
    if (!ov(p, s)) continue;
    if (d > 0) p.x = s.x - s.hx - HW - E2; else if (d < 0) p.x = s.x + s.hx + HW + E2; else p.x += (p.x < s.x ? -1 : 1) * (HW + s.hx - Math.abs(p.x - s.x) + E2);
    p.vx = 0;
  }
}
function axisZ(p, d) {
  for (const s of solids) {
    if (!ov(p, s)) continue;
    if (d > 0) p.z = s.z - s.hz - HW - E2; else if (d < 0) p.z = s.z + s.hz + HW + E2; else p.z += (p.z < s.z ? -1 : 1) * (HW + s.hz - Math.abs(p.z - s.z) + E2);
    p.vz = 0;
  }
}
function resolveY(p, i) {
  let land = null, bonk = null;
  for (const s of solids) {
    if (!ov(p, s)) continue;
    if (p.vy <= 0) { if (!land || s.y + s.hy > land.y + land.hy) land = s; }
    else if (!bonk || s.y - s.hy < bonk.y - bonk.hy) bonk = s;
  }
  if (land) { p.y = land.y + land.hy; p.vy = 0; p.ground = land; }
  else if (bonk) { p.y = bonk.y - bonk.hy - PH - E2; p.vy = 0; if (bonk.block !== null) hitBlock(i, bonk.block); }
}

function stepPlayer(p, i, dt) {
  const inp = readInput(p), jp = inp.jump && !p.pj, hp = inp.hold && !p.ph;
  p.pj = inp.jump; p.ph = inp.hold; p.inp = inp; p.jedge = jp; p.px = p.x; p.pz = p.z;
  const frozen = state === 'reveal' || state === 'secret' || controlesParados();
  let mx = frozen ? 0 : inp.ax, mz = frozen ? 0 : inp.ay;
  const stunned = p.stun > 0;
  if (stunned) { p.stun -= dt; mx = mz = 0; }
  if (p.invul > 0) p.invul -= dt;
  if (p.emoteCd > 0) p.emoteCd -= dt;
  const len = Math.hypot(mx, mz); if (len > 1) { mx /= len; mz /= len; }
  if (!stunned) { const k = 1 - Math.exp(-(p.ground ? 18 : 7) * dt); p.vx += (mx * SPEED - p.vx) * k; p.vz += (mz * SPEED - p.vz) * k; }
  else { const f = Math.exp(-2.2 * dt); p.vx *= f; p.vz *= f; }

  if (jp && !frozen) p.jbuf = 0.13; else p.jbuf = Math.max(0, p.jbuf - dt);
  p.coyote = p.ground ? 0.1 : Math.max(0, p.coyote - dt);
  if (p.jbuf > 0 && p.coyote > 0 && !stunned && !frozen) { p.vy = JUMP; p.jbuf = 0; p.coyote = 0; p.ground = null; p.jumped = true; sfx.jump(); dust(p); }
  if (!inp.jump && p.vy > 3.5 && p.jumped && !stunned && !frozen) p.vy = 3.5;

  if (frozen && revealed && p.ground) { p.cel -= dt; if (p.cel <= 0) { p.vy = 8 + Math.random() * 2; p.ground = null; p.cel = 0.5 + Math.random() * 0.6; } }

  p.vy = Math.max(-26, p.vy - GRAV * dt);
  if (p.ground && p.ground.moving) { p.x += p.ground.dx; p.y += p.ground.dy; p.z += p.ground.dz; }
  p.x += p.vx * dt; axisX(p, p.vx * dt);
  p.z += p.vz * dt; axisZ(p, p.vz * dt);
  const wasGround = !!p.ground, preVy = p.vy;
  p.y += p.vy * dt; p.ground = null; resolveY(p, i);
  if (p.ground) {
    p.jumped = false;
    if (!wasGround && preVy < -7) { sfx.land(); dust(p); }
    if (p.ground.cp) { const s = p.ground; p.safe = { x: clamp(p.x, s.x - s.hx + 1.2, s.x + s.hx - 1.2), y: s.y + s.hy, z: clamp(p.z, s.z - s.hz + 1.2, s.z + s.hz - 1.2) }; }
  }
  if (hp && !frozen && state === 'play' && p.emoteCd <= 0) { p.emoteCd = 0.6; sfx.pip(); sparkle(p.x, p.y + 1.7, p.z, 12); p.vy = Math.max(p.vy, 0); }
  if (p.y < -9) respawn(p, i);
}

function leash() {
  const a = players[0], b = players[1];
  leashHit = Math.max(0, leashHit - 1 / 60);
  if (Math.hypot(a.x - b.x, a.z - b.z) <= LEASH) return;
  for (const p of players) {
    const o = p === a ? b : a;
    const dN = Math.hypot(p.x - o.x, p.z - o.z), dP = Math.hypot(p.px - o.x, p.pz - o.z);
    if (dN > LEASH && dN > dP) { p.x = p.px; p.z = p.pz; p.vx *= 0.2; p.vz *= 0.2; leashHit = 0.6; }
  }
}

/* ---- lógica de cada fase ---- */
function updateSweepers(dt) {
  for (const s of sweepers) {
    s.ang += s.speed * dt; s.g.rotation.y = s.ang;
    if (state !== 'play') continue;
    const dx = Math.cos(s.ang), dz = -Math.sin(s.ang);
    players.forEach((p, i) => {
      if (p.invul > 0 || p.stun > 0 || p.y > 0.88) return;
      const rx = p.x - s.cx, rz = p.z - s.cz, t = clamp(rx * dx + rz * dz, -s.len / 2, s.len / 2);
      const qx = s.cx + dx * t, qz = s.cz + dz * t, ex = p.x - qx, ez = p.z - qz, d = Math.hypot(ex, ez);
      if (d < 0.7) {
        let nx = ex, nz = ez; if (d < 0.01) { nx = -dz; nz = dx; } const l = Math.hypot(nx, nz); nx /= l; nz /= l;
        p.vx = nx * 9; p.vz = nz * 9; p.vy = 6; p.ground = null; p.stun = 0.5; p.invul = 1.0; sfx.wrong(); shake = 2.5; rumble(p, 0.9, 0.6, 300);
        say('Ai! Pulem por cima da vassoura.', 2.2);
      }
    });
  }
}
function padUnder(p) {
  if (!p.ground) return -1;
  for (const d of pads) if (Math.hypot(p.x - d.x, p.z - d.z) < d.r) return d.k;
  return -1;
}
function lightPad(k, secs) { pads[k].glow = secs; sfx.pad(k); }
function genSeq(n) { const s = []; while (s.length < n) { const k = (Math.random() * 4) | 0; if (s.length && s[s.length - 1] === k) continue; s.push(k); } return s; }
function updateSimon(dt) {
  const S = simon;
  pads.forEach(d => { if (d.glow > 0) d.glow -= dt; d.mat.emissive.set(d.color).multiplyScalar(d.glow > 0 ? 1.0 : 0.12); d.mesh.scale.y = d.glow > 0 ? 1.6 : 1; });
  if (cur !== 4 || state !== 'play') { players.forEach(p => { p.padPrev = padUnder(p); }); return; }
  if (S.state === 'wait') { if (players.every(p => p.z < -148)) { S.seq = genSeq(5); S.state = 'pause'; S.t = 1.4; } }
  else if (S.state === 'pause') { S.t -= dt; if (S.t <= 0) { S.state = 'show'; S.k = 0; S.phase = 0; S.t = 0; } }
  else if (S.state === 'show') {
    S.t -= dt;
    if (S.t <= 0) {
      if (S.phase === 0) { if (S.k >= S.seq.length) { S.state = 'input'; S.idx = 0; } else { lightPad(S.seq[S.k], 0.5); S.phase = 1; S.t = 0.65; } }
      else { S.phase = 0; S.k++; S.t = 0.2; }
    }
  } else if (S.state === 'input') {
    for (const p of players) {
      const k = padUnder(p);
      if (k !== p.padPrev && k >= 0) {
        if (k === S.seq[S.idx]) {
          lightPad(k, 0.4); S.idx++;
          if (S.idx >= S.seq.length) { S.state = 'done'; sfx.open(); pads.forEach(d => { d.glow = 1.2; }); sparkle(0, 1, -156, 30); }
        } else { sfx.wrong(); S.state = 'retry'; S.t = 1.3; say('Quase! Olhem a sequência de novo.', 2.5); }
      }
      p.padPrev = k;
    }
    if (S.state === 'input') players.forEach(p => { p.padPrev = padUnder(p); });
  } else if (S.state === 'retry') { S.t -= dt; players.forEach(p => { p.padPrev = padUnder(p); }); if (S.t <= 0) { S.state = 'show'; S.k = 0; S.phase = 0; S.t = 0.2; } }
  else players.forEach(p => { p.padPrev = padUnder(p); });
}

function stageLogic(dt) {
  /* fase 1: botões */
  plates.forEach(pl => {
    pl.pressed = playerOn(pl.x, pl.z, pl.r);
    pl.mat.emissive.set(pl.color).multiplyScalar(pl.pressed ? 0.9 : 0.1);
    pl.mesh.scale.y = pl.pressed ? 0.5 : 1; pl.rim.position.y = pl.pressed ? 0.1 : 0.17;
  });
  if (!stage1.open) {
    if (plates[0].pressed && plates[1].pressed) stage1.prog = Math.min(1, stage1.prog + dt / 1.4); else stage1.prog = Math.max(0, stage1.prog - dt / 0.9);
    stage1.bar.visible = stage1.prog > 0;
    stage1.bar.scale.x = Math.max(0.01, stage1.prog * 12); stage1.bar.material.color.set(stage1.prog > 0.66 ? '#7CFC7C' : '#ffd23f');
    if (stage1.prog >= 1) { stage1.open = true; sfx.open(); stage1.bar.visible = false; shake = 3; sparkle(0, 3, -34, 24); }
  } else if (stage1.anim < 1) {
    stage1.anim = Math.min(1, stage1.anim + dt / 1.2);
    world.gate.y = 2 - 4.5 * stage1.anim; world.gate.top = world.gate.y + 2; world.gate.mesh.position.y = world.gate.y;
    if (stage1.anim >= 1) world.gate.off = true;
  }
  /* fase 3: elevador */
  if (elev.plate.pressed) elev.h = Math.min(1, elev.h + dt / 2.8); else elev.h = Math.max(0, elev.h - dt / 3.6);
  /* fase 4 e 5 */
  updateSweepers(dt);
  updateSimon(dt);
  /* blocos ativos */
  const cond = [stage1.open, true, true, true, simon.state === 'done', (!BONUS_LIGADO || bonus.done) && (!CHAVES_LIGADAS || ovo.done)];
  const livre = !pistas.on && !bonus.on && !ovo.on && !ovo.pending;        // durante as pistas, o bônus e a colocação das chaves nenhum bloco do mundo fica ativo
  blocks.forEach(b => { b.active = livre && !b.revealed && b.i === cur && cond[b.i] && state === 'play'; });
  /* final */
  const b5 = blocks[5];
  if (fin.unlocked && state === 'play') {
    fin.ok = fin.circles.map(c => players.some(p => p.ground && Math.hypot(p.x - c.x, p.z - c.z) < c.r && p.inp.hold));
    if (fin.ok[0] && fin.ok[1]) fin.charge = Math.min(1, fin.charge + dt / 3); else fin.charge = Math.max(0, fin.charge - dt / 1.5);
    fin.circles.forEach((c, k) => { c.mat.emissive.set(PCOL[k].color).multiplyScalar(fin.ok[k] ? 0.9 : 0.08); });
    if (fin.charge > 0) { fin.hb -= dt; if (fin.hb <= 0) { sfx.thump(); rumbleAll(0.25 + 0.6 * fin.charge, 0.2, 130); fin.hb = 0.9 - 0.62 * fin.charge; } } else fin.hb = 0;
    if (fin.charge >= 1) { state = 'reveal'; rt = 0; revealed = false; fwQueue = [1.3, 1.9, 2.5, 3.1, 3.9]; }
  }
}

// nome do bebê numa linha só e sempre dentro da tela (24 letras em maiúsculas também): a fonte encolhe até caber
function fitNome(el, banner) {                       // o nome (até 24 letras) tem que caber na largura da tela
  el.style.fontSize = '';
  const livre = window.innerWidth * 0.9, w = el.scrollWidth;      // o nome é um bloco "inline-block": scrollWidth é a largura do texto
  if (w > livre) el.style.fontSize = Math.max(10, Math.floor(parseFloat(getComputedStyle(el).fontSize) * livre / w)) + 'px';
  const px = typeof getComputedStyle === 'function' ? parseFloat(getComputedStyle(el).fontSize) : NaN;
  // o sexo ("É um menino!") sempre fica menor que o nome, mesmo com 24 letras largas: o CSS limita o tamanho dele a uma fração de --fn
  if (banner && isFinite(px)) banner.style.setProperty('--fn', px + 'px');
}
window.addEventListener('resize', () => { if (state === 'reveal' && revealed) { const bn = $('banner'); fitNome(bn.querySelector('.bn'), bn); } });
const NOME_T = 3, MINI_T = 6;                      // segundos: sexo grande -> nome em destaque -> letreiro pequeno no topo
function revealUpdate(dt) {
  rt += dt;
  const b = blocks[5];
  if (!revealed) {
    shake = 2 + rt * 4;
    if (rt >= 1.0) {
      revealed = true; flash = 1; shake = 10; b.revealed = true; b.vis = 'final'; b.bump = 0.4;
      const hexA = SECRET === 'o' ? ['#cfeaff', '#4aa3ff', '#ffffff', '#1b4f8a'] : ['#ffe0ee', '#ff7eb6', '#ffffff', '#8f2a58'];
      b.mesh.material = blockMats(faceTex(SECRET === 'o' ? 'O' : 'A', hexA[0], hexA[1], hexA[2], hexA[3]), '#000000');
      b.marker.visible = false; sfx.boom(); sfx.fanfare();
      if (CHAVES_LIGADAS) { b.mesh.visible = true; for (let j = 0; j < 70; j++) { const a = Math.random() * 6.283, e = Math.random() * 3.14 - 1.57, sp = 3 + Math.random() * 6; emit(b.x, b.y, b.z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 3, Math.sin(a) * Math.cos(e) * sp, ['#ffd23f', '#fff3b8', '#d9980b'][j % 3], 0.5 + Math.random() * 0.5, 1.2 + Math.random(), 8); } }   // cascas douradas do ovo
      confetti(b.x, b.y + 1, b.z, 320, 7); confetti(b.x, b.y, b.z, 200, 10); firework(b.x, b.y + 6, b.z);
      // 1º tempo: "É um menino!" / "É uma menina!" grande; uns 3 s depois ele encolhe e o nome entra como o maior elemento da tela
      const bn = $('banner'); bn.style.setProperty('--res', resultHex());
      bn.classList.remove('nome'); bn.classList.remove('mini');
      bn.querySelector('.b1').textContent = SECRET === 'o' ? 'É um' : 'É uma';
      bn.querySelector('.b2').textContent = SECRET === 'o' ? 'MENINO!' : 'MENINA!';
      const bnNome = bn.querySelector('.bn'); bnNome.textContent = NOME; fitNome(bnNome, bn);
      bn.querySelector('.b3').textContent = 'Papai e Mamãe, vocês conseguiram!';
      rumbleAll(1, 1, 900);
      bn.classList.add('on'); buildSlots(5);
      hemi.color.set(resultHex()).lerp(new THREE.Color(0xffffff), 0.55);
    }
  } else {
    shake *= 0.9;
    rainConfetti(b.x, b.z, 4);
    if (rt > 1 + NOME_T) $('banner').classList.add('nome');      // o sexo encolhe e o nome vira o destaque
    if (rt > 1 + NOME_T + MINI_T) $('banner').classList.add('mini');   // depois o letreiro sobe e encolhe para mostrar vocês comemorando (o nome continua maior que o sexo)
    while (fwQueue.length && rt >= fwQueue[0]) {
      fwQueue.shift(); firework(b.x + (Math.random() - .5) * 26, b.y + 6 + Math.random() * 8, b.z + (Math.random() - .5) * 16);
    }
    if (rt > 4.5 && Math.random() < dt * 0.9) firework(b.x + (Math.random() - .5) * 28, b.y + 6 + Math.random() * 9, b.z + (Math.random() - .5) * 18);
    if (rt > 6 && !fwQueue.length) { const k = $('keys'); if (k.textContent.indexOf('R') < 0) k.textContent = 'R: jogar de novo · F: tela cheia'; }
  }
}

function update(dt) {
  T += dt;
  if (state === 'secret') return;
  emergencySkip(dt);
  for (const p of players) if (p.src && p.src.type === 'pad' && !getPad(p.src.index)) p.src = null;
  if (players.some(p => !p.src)) tryAssignPads();
  if (state === 'lobby' && players.every(p => p.src)) { state = 'countdown'; cdT = 3; lastN = 4; abertura(); }
  if (state === 'countdown') {
    if (!players.every(p => p.src)) state = 'lobby';
    else {
      cdT -= dt;
      const n = Math.ceil(cdT);
      if (n !== lastN && n > 0) { lastN = n; sfx.count(false); }
      if (cdT <= 0) { state = 'play'; goT = 0.9; sfx.count(true); }
    }
  }
  updateMovers(dt);
  players.forEach((p, i) => stepPlayer(p, i, dt));
  if (!pistas.on) leash();            // nas pistas cada um corre sozinho, longe do outro
  if (state === 'play') { playT += dt; stageLogic(dt); pistasUpdate(dt); bonusUpdate(dt); ovoUpdate(dt); }
  else {
    plates.forEach(pl => { pl.pressed = false; });
    updateSweepers(dt); updateSimon(dt);
    blocks.forEach(b => { b.active = false; });
    if (state === 'reveal') revealUpdate(dt);
  }
  ovoSofiaStep(dt);
  if (goT > 0) goT -= dt;
  if (msg.t > 0) msg.t -= dt;
  if (avisoT > 0) { avisoT -= dt; if (avisoT <= 0) $('aviso').classList.remove('on'); }
  flash *= Math.exp(-4 * dt);
  if (state !== 'reveal') shake *= Math.exp(-6 * dt);
}

// Emergência no jogo real: segurar Shift esquerdo + N por 2 s pula a fase atual (sem aviso na tela).
// Não vale no ensaio (lá a tecla N já pula), no bloco final nem na revelação.
let skipHold = 0, skipLock = false;
function emergencySkip(dt) {
  if (!(keys.has('ShiftLeft') && keys.has('KeyN'))) { skipHold = 0; skipLock = false; return; }
  const novidade = pistas.pending || pistas.on || bonus.pending || bonus.on || ovo.pending || ovo.on;   // as pistas e o bônus também podem ser puladas
  if (REHEARSAL || skipLock || state !== 'play' || (cur > 4 && !novidade)) { skipHold = 0; return; }
  skipHold += dt;
  if (skipHold >= 2) { skipHold = 0; skipLock = true; debugSkip(); }   // só repete depois de soltar as teclas
}
function debugSkip() {           // pula a fase atual (ensaio: tecla N; jogo real: atalho de emergência)
  if (pistas.pending || pistas.on) { pistasSkip(); return; }
  if (bonus.pending || bonus.on) { bonusSkip(); return; }
  if (ovo.pending || ovo.on) { ovoSkip(); return; }
  if (cur > 4) return;
  const b = blocks[cur];
  { stage1.open = true; stage1.anim = 1; world.gate.off = true; world.gate.y = -2.5; world.gate.top = -0.5; world.gate.mesh.position.y = -2.5; }
  if (cur === 4) simon.state = 'done';
  revealLetter(b);
  const z = ZS[cur + 1] !== undefined ? ZS[cur + 1] : ZS[6];
  players.forEach((p, i) => { p.x = i ? 2 : -2; p.z = z; p.y = 0.5; p.vy = 0; p.vx = p.vz = 0; p.px = p.x; p.pz = p.z; p.safe = { x: p.x, y: 0, z }; });
}

/* =========================================================
   NOVIDADES (24/12): pistas em tela dividida e fase bônus da irmã mais velha
   Cada uma tem a sua chave no topo do arquivo (PISTAS_LIGADAS, BONUS_LIGADO).
   ========================================================= */
let avisoT = 0;
function aviso(text, secs) { const a = $('aviso'); a.textContent = text; a.classList.remove('on'); void a.offsetWidth; a.classList.add('on'); avisoT = secs; }
const ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const art = j => (j ? 'a ' : 'o ') + NAMES[j];                       // "o Papai" / "a Mamãe"
const V_UP = new THREE.Vector3(0, 1, 0), bV1 = new THREE.Vector3(), bV2 = new THREE.Vector3(), bV3 = new THREE.Vector3();
const ledMats = {};
const led = c => ledMats[c] || (ledMats[c] = new THREE.MeshBasicMaterial({ color: new THREE.Color(c) }));
function pbox(parent, w, h, d, color, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof color === 'string' ? lam(color) : color);
  m.position.set(x, y, z); m.castShadow = true; (parent || scene).add(m); return m;
}
function mesh3(geo, color, x, y, z, parent) {
  const m = new THREE.Mesh(geo, typeof color === 'string' ? lam(color) : color);
  m.position.set(x, y, z); m.castShadow = true; if (parent) parent.add(m); return m;
}

/* ---------- 1) PISTAS EM TELA DIVIDIDA ----------
   Papai (tecnologia) à esquerda e Mamãe (administração) à direita, cada um com câmera e pista próprias, longe do mundo
   principal (x = ±150). Sem game over: o tombo só atrasa e quem cai volta ao último ponto de retorno. Quem chega primeiro
   segura ○ no círculo para deixar os obstáculos do outro mais lentos. Quando os dois chegam, as telas se juntam. */
const LANE = { n: 6, sec: 40, z0: -8, w: 8, finZ: -262, x0: [-150, 150] };
LANE.zEnd = LANE.z0 - LANE.n * LANE.sec;                       // -248: fim da pista; a plataforma de chegada vem depois
const lanes = [0, 1].map(i => ({ i, x0: LANE.x0[i], hz: [], deco: [], clock: 0, slow: 1, cp: 0, cps: [], arrived: false, helping: false, prog: 0 }));
// ph: off | enter (as telas se abrem) | run (valendo) | merge (as telas se juntam). k = fatia da tela que mostra o mundo normal (1 = tudo).
const pistas = { pending: false, on: false, done: false, ph: 'off', t: 0, k: 1, wait: 0 };
const camL = new THREE.PerspectiveCamera(50, 1, 0.1, 500), camR = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
const laneCams = [camL, camR], lcP = [new THREE.Vector3(), new THREE.Vector3()], lcL = [new THREE.Vector3(), new THREE.Vector3()];
const canHit = p => pistas.ph === 'run' && p.invul <= 0 && p.stun <= 0;
function controlesParados() { return (pistas.on && pistas.ph === 'enter') || bonus.on || ovo.on; }

function laneHurt(p, nx, nz, heavy) {
  let l = Math.hypot(nx, nz); if (l < 0.01) { nx = 0; nz = 1; l = 1; }
  nx /= l; nz /= l; if (nz < 0.3) nz = 0.3;                     // o tombo sempre empurra um pouco para trás
  const v = heavy ? 5 : 8;
  p.vx = nx * v; p.vz = nz * v; p.vy = heavy ? 3 : 6; p.ground = null; p.stun = heavy ? 1.0 : 0.55; p.invul = heavy ? 1.9 : 1.2;
  if (heavy) p.flat = 1.0;
  sfx.wrong(); shake = Math.max(shake, heavy ? 3.5 : 2.2); rumble(p, heavy ? 1 : 0.8, 0.6, heavy ? 450 : 280);
  say(NAMES[p.i] + ' levou um tombo! Sem problema, é só continuar.', 2.2);
}

function laneTex(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  if (kind === 0) {                                              // circuito
    g.fillStyle = '#22345c'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(80,210,255,.7)'; g.lineWidth = 4; g.strokeRect(2, 2, 124, 124);
    g.lineWidth = 2; g.beginPath(); g.moveTo(64, 2); g.lineTo(64, 40); g.lineTo(90, 64); g.lineTo(126, 64); g.moveTo(2, 64); g.lineTo(38, 64); g.lineTo(64, 90); g.lineTo(64, 126); g.stroke();
    g.fillStyle = 'rgba(80,210,255,.9)'; [[64, 40], [90, 64], [38, 64], [64, 90]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); });
  } else {                                                       // terminal do aeroporto: lajotas cinza-azuladas com rejunte claro e filete azul
    g.fillStyle = '#d9e2ee'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(6, 6, 116, 116);
    g.fillStyle = 'rgba(110,130,165,.18)'; for (let i = 0; i < 28; i++) g.fillRect((i * 53) % 118 + 4, (i * 37) % 118 + 4, 3, 3);   // pintinhas de granilite
    g.strokeStyle = '#1f6fb2'; g.lineWidth = 4; g.strokeRect(2, 2, 124, 124);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAXANI; return t;
}
let BSOD_TEX = null, CLOCK_TEX = null, PASS_FACE = null, PASS_MARK = null, ATRASO_FACE = null, ATRASO_MARK = null, PAINEL_TEX = null;
function bsodTex() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 192;
  const g = c.getContext('2d'); g.fillStyle = '#0b57d0'; g.fillRect(0, 0, 256, 192);
  g.fillStyle = '#ffffff'; g.font = '700 84px Fredoka, system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(':(', 24, 66);
  g.font = '600 22px Fredoka, system-ui, sans-serif'; g.fillText('Deu tela azul!', 26, 128); g.fillRect(26, 150, 150, 8);
  const t = new THREE.CanvasTexture(c); t.anisotropy = MAXANI; return t;
}
function clockTex() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = '#f4f8ff'; g.beginPath(); g.arc(128, 128, 124, 0, 7); g.fill();
  g.strokeStyle = '#1f6fb2'; g.lineWidth = 12; g.stroke();
  g.strokeStyle = '#14233f'; g.lineWidth = 6;
  for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; g.beginPath(); g.moveTo(128 + Math.sin(a) * 100, 128 - Math.cos(a) * 100); g.lineTo(128 + Math.sin(a) * 116, 128 - Math.cos(a) * 116); g.stroke(); }
  g.fillStyle = '#14233f'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 25px Fredoka, system-ui, sans-serif'; g.fillText('EMBARQUE EM', 128, 156);
  g.fillStyle = '#e8700a'; g.font = '700 34px Fredoka, system-ui, sans-serif'; g.fillText('5 MINUTOS', 128, 194);
  const t = new THREE.CanvasTexture(c); t.anisotropy = MAXANI; t.center.set(0.5, 0.5); t.rotation = CLOCK_ROT; return t;
}
const CLOCK_ROT = Math.PI / 2;                         // a tampa do cilindro vem com a imagem deitada: gira para o texto ficar em pé para a câmera
function passaporteTex(rubber) {                       // rubber = a face do carimbo de passaporte (fundo azul); senão a marca que ele deixa no chão
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), cor = rubber ? '#ffe9c4' : '#ffffff';
  if (rubber) { g.fillStyle = '#1f3a73'; g.fillRect(0, 0, 256, 256); }
  g.strokeStyle = cor; g.fillStyle = cor; g.lineWidth = 12; g.beginPath(); g.arc(128, 128, 112, 0, 7); g.stroke();
  g.lineWidth = 4; g.beginPath(); g.arc(128, 128, 94, 0, 7); g.stroke();
  g.beginPath(); g.ellipse(128, 60, 5, 19, 0, 0, 7); g.fill();                                              // aviãozinho
  g.beginPath(); g.moveTo(128, 54); g.lineTo(158, 70); g.lineTo(98, 70); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(128, 76); g.lineTo(140, 84); g.lineTo(116, 84); g.closePath(); g.fill();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 22px Fredoka, system-ui, sans-serif'; g.fillText('ALFÂNDEGA', 128, 104);
  g.font = '700 40px Fredoka, system-ui, sans-serif'; g.fillText('CHEGADA', 128, 140);
  g.font = '700 21px Fredoka, system-ui, sans-serif'; g.fillText('27 DEZ 2026', 128, 178);
  const t = new THREE.CanvasTexture(c); t.anisotropy = MAXANI; return t;
}
function atrasoTex() {                                 // placa "Voo atrasado" do painel de embarque
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = '#0f2347'; g.fillRect(0, 0, 512, 256);
  g.strokeStyle = '#ffb300'; g.lineWidth = 12; g.strokeRect(8, 8, 496, 240);
  g.strokeStyle = '#ffb300'; g.lineWidth = 12; g.beginPath(); g.arc(92, 128, 56, 0, 7); g.stroke();          // relógio
  g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(92, 128); g.lineTo(92, 92); g.moveTo(92, 128); g.lineTo(118, 140); g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff'; g.font = '700 78px Fredoka, system-ui, sans-serif'; g.fillText('VOO', 322, 88);
  g.fillStyle = '#ffb300'; g.font = '700 74px Fredoka, system-ui, sans-serif'; g.fillText('ATRASADO', 322, 168);
  const t = new THREE.CanvasTexture(c); t.anisotropy = MAXANI; return t;
}
function atrasoMarcaTex() {                            // aviso no chão: quadrado de atenção (sai amarelo pela cor do material)
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 256);
  g.save(); g.beginPath(); g.rect(0, 0, 256, 256); g.rect(36, 36, 184, 184); g.clip('evenodd');
  g.strokeStyle = '#1b1b24'; g.lineWidth = 22; for (let i = -256; i < 512; i += 46) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 256, 256); g.stroke(); }
  g.restore();
  g.fillStyle = '#1b1b24'; g.font = '700 150px Fredoka, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', 128, 136);
  const t = new THREE.CanvasTexture(c); t.anisotropy = MAXANI; return t;
}
function painelTex() {                                 // painel de voos do aeroporto
  const c = document.createElement('canvas'); c.width = 512; c.height = 384;
  const g = c.getContext('2d'); g.fillStyle = '#0c1320'; g.fillRect(0, 0, 512, 384);
  g.fillStyle = '#ffd23f'; g.fillRect(0, 0, 512, 52); g.fillStyle = '#0c1320'; g.font = '700 34px Fredoka, system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('PARTIDAS', 18, 28);
  g.textAlign = 'right'; g.font = '600 20px Fredoka, system-ui, sans-serif'; g.fillText('DEPARTURES', 494, 28);
  const lin = [['PARIS', '14:20', 'B12', 'EMBARCANDO', '#3ddc97'], ['ROMA', '14:45', 'A03', 'ATRASADO', '#ff5a5f'], ['LISBOA', '15:10', 'C07', 'NO HORÁRIO', '#3ddc97'], ['TÓQUIO', '15:30', 'D01', 'ATRASADO', '#ff5a5f'],
    ['ORLANDO', '16:00', 'B05', 'EMBARCANDO', '#3ddc97'], ['MADRI', '16:20', 'A11', 'CHECK-IN', '#ffd23f'], ['LONDRES', '17:05', 'C02', 'ATRASADO', '#ff5a5f'], ['CANCÚN', '17:40', 'D09', 'NO HORÁRIO', '#3ddc97']];
  g.font = '700 24px Fredoka, system-ui, sans-serif';
  lin.forEach(([d, h, p, s, cor], i) => {
    const y = 80 + i * 36; g.fillStyle = i % 2 ? 'rgba(255,255,255,.05)' : 'rgba(255,255,255,0)'; g.fillRect(0, y - 17, 512, 34);
    g.fillStyle = '#ffd23f'; g.textAlign = 'left'; g.fillText(d, 18, y); g.fillText(h, 190, y); g.fillText(p, 280, y);
    g.fillStyle = cor; g.textAlign = 'right'; g.fillText(s, 496, y);
  });
  const t = new THREE.CanvasTexture(c); t.anisotropy = MAXANI; return t;
}

/* chão, muretas, arcos de ponto de retorno, chegada e decoração de cada pista */
function laneFloors(L) {
  const th = L.i ? 'admin' : 'tech', zc = (LANE.z0 + LANE.zEnd) / 2;
  for (const [z, d, w] of [[0, 16, 12], [zc, LANE.n * LANE.sec, LANE.w], [LANE.finZ, 28, 16]]) {
    const s = addSolid({ x: L.x0, z, w, d, t: 1.2, theme: th });
    const tex = laneTex(L.i); tex.repeat.set(w / 4, d / 4);
    s.mesh.material[2] = new THREE.MeshLambertMaterial({ map: tex });
  }
  [-1, 1].forEach(sg => { const r = addSolid({ x: L.x0 + sg * (LANE.w / 2 + 0.25), z: zc, w: 0.5, d: LANE.n * LANE.sec, top: 1.0, t: 1.0, theme: th }); r.mesh.material = lam(L.i ? '#1f6fb2' : '#2ec4ff'); });
}
function laneDecor(L) {
  const n0 = scene.children.length;
  const x0 = L.x0, c = L.i ? '#1f6fb2' : '#2ec4ff', tema = L.i ? ['Pista das Viagens', 'Passaporte, malas e embarque'] : ['Pista da Tecnologia', 'Bugs, cabos e telas azuis'];
  for (let s = 1; s < LANE.n; s++) {                                   // arcos de ponto de retorno
    const z = LANE.z0 - s * LANE.sec;
    [-1, 1].forEach(sg => pbox(null, 0.35, 4.4, 0.35, c, x0 + sg * 4.7, 2.2, z));
    pbox(null, 8, 0.08, 0.8, c, x0, 0.04, z);                                // faixa no chão (sem viga no alto: ela cruzava a tela da câmera)
    [-1, 1].forEach(sg => { const bd = makeBoard('Ponto de retorno', 'Quem cair volta aqui', 2.6, 0.95); bd.position.set(x0 + sg * 5.55, 3.1, z + 0.25); scene.add(bd); });   // placas nos postes, fora da linha de visão do jogador
  }
  [-1, 1].forEach(sg => pbox(null, 0.3, 5.6, 0.3, '#a9855c', x0 + sg * 3.4, 2.8, -4));   // placa de largada
  const st = makeBoard(tema[0], tema[1], 6.8, 2.2); st.position.set(x0, 4.1, -3.8); scene.add(st);
  [-1, 1].forEach(sg => pbox(null, 0.3, 6, 0.3, '#a9855c', x0 + sg * 5.2, 3, LANE.finZ - 9));   // chegada
  const fb = makeBoard('Chegada!', 'Segure ○ no círculo para ajudar', 7.6, 2.2); fb.position.set(x0, 5.6, LANE.finZ - 9); scene.add(fb);
  const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(c), emissive: new THREE.Color(c) }); mat.emissive.multiplyScalar(0.12);
  const d = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.14, 40), mat); d.position.set(x0, 0.08, LANE.finZ); d.receiveShadow = true; scene.add(d);
  const r = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.1, 8, 48), lam('#ffffff')); r.rotation.x = Math.PI / 2; r.position.set(x0, 0.17, LANE.finZ); scene.add(r);
  const lab = makeLabel('Segure ○ aqui', c, 3.4, 0.85); lab.position.set(x0, 2.9, LANE.finZ); scene.add(lab);
  const grupos = new Map();                                            // decoração fixa: uma malha por material (poucas chamadas de desenho nas duas câmeras)
  const PISCA = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthWrite: false, fog: false }), paineis = [];
  const junta = (mat, geo) => { if (!grupos.has(mat)) grupos.set(mat, []); grupos.get(mat).push(geo); };
  const gbox = (mat, w, h, d, x, y, z) => junta(mat, new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  for (let k = 0, z = -10; z > LANE.zEnd + 4; k++, z -= 14) [-1, 1].forEach(sg => {   // racks de servidor / arquivos de escritório ao longo da pista
    const gx = x0 + sg * 6.5, gz = z - (sg > 0 ? 4 : 0);
    if (L.i === 0) {
      const hgt = 3.2 + (k % 3) * 0.5; gbox(lam('#1d2440'), 1.6, hgt, 1.6, gx, hgt / 2, gz);
      for (let j = 0; j < 4; j++) gbox(led((k + j) % 3 ? '#3ddc97' : '#ffd23f'), 0.12, 0.12, 0.12, gx - sg * 0.82, 0.7 + j * 0.6, gz + 0.45);
    } else if ((k + (sg > 0 ? 1 : 0)) % 3 === 0) {                      // balcão de check-in com balança e luzes piscando
      gbox(lam('#e9eef5'), 2.6, 1.1, 1.0, gx, 0.55, gz); gbox(lam('#1f6fb2'), 2.7, 0.12, 1.1, gx, 1.16, gz);
      gbox(lam('#1d1d26'), 0.8, 0.5, 0.08, gx - 0.7, 1.55, gz); gbox(lam('#1d1d26'), 0.1, 0.3, 0.1, gx - 0.7, 1.33, gz);
      gbox(lam('#9aa0a8'), 0.9, 0.1, 0.7, gx + 0.5, 1.27, gz); gbox(lam(['#d63a3a', '#2f9e6b', '#8e4fd1'][k % 3]), 0.6, 0.45, 0.4, gx + 0.5, 1.55, gz);
      [-1, 1].forEach(q => gbox(lam('#3a3f4a'), 0.12, 3.2, 0.12, gx + q * 1.2, 1.6, gz + 0.2)); gbox(lam('#1f6fb2'), 2.6, 0.55, 0.12, gx, 3.0, gz + 0.2);
      for (const q of [-0.8, 0.8]) junta(PISCA, new THREE.BoxGeometry(0.5, 0.12, 0.14).translate(gx + q, 3.0, gz + 0.3));
    } else if ((k + (sg > 0 ? 1 : 0)) % 3 === 1) {                      // painel de voos
      PAINEL_TEX = PAINEL_TEX || painelTex();
      gbox(lam('#3a3f4a'), 0.16, 3.4, 0.16, gx - 1.5, 1.7, gz); gbox(lam('#3a3f4a'), 0.16, 3.4, 0.16, gx + 1.5, 1.7, gz); gbox(lam('#14161c'), 3.4, 2.6, 0.12, gx, 2.4, gz + 0.05);
      const q = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.4), new THREE.MeshBasicMaterial({ map: PAINEL_TEX, fog: false })); q.position.set(gx, 2.4, gz + 0.13); paineis.push(q);
    } else {                                                            // pilha de malas e carrinho de bagagem de enfeite
      [['#d63a3a', 0, 0], ['#1f6fb2', 0.1, 1], ['#2f9e6b', -0.05, 2]].forEach(([cor, dx, j]) => { gbox(lam(cor), 1.6 - j * 0.15, 0.55, 1.0, gx + dx, 0.28 + j * 0.57, gz); gbox(lam('#d4af37'), 1.64 - j * 0.15, 0.08, 1.04, gx + dx, 0.28 + j * 0.57, gz); });
      const cx = gx + sg * 2.4;
      gbox(lam('#9aa0a8'), 1.3, 0.08, 0.9, cx, 0.4, gz); gbox(lam('#9aa0a8'), 0.08, 0.9, 0.08, cx - sg * 0.6, 0.85, gz - 0.4); gbox(lam('#9aa0a8'), 0.08, 0.9, 0.08, cx - sg * 0.6, 0.85, gz + 0.4); gbox(lam('#9aa0a8'), 0.08, 0.08, 0.9, cx - sg * 0.6, 1.3, gz);
      gbox(lam('#ff8a3d'), 0.7, 0.45, 0.6, cx + sg * 0.1, 0.68, gz); for (const q of [-0.35, 0.35]) for (const r of [-0.35, 0.35]) gbox(lam('#1d1d26'), 0.14, 0.14, 0.14, cx + q, 0.25, gz + r);
    }
  });
  if (L.i === 1) {                                                      // aeroporto: aviões no pátio, avião no céu e esteiras de bagagem ao lado do terminal
    const bco = lam('#f5f7fa'), azul = lam('#1f6fb2'), jan = lam('#26334d'), mot = lam('#8d96a3');
    const aviaoPartes = () => {                                         // [material, geometria] de um avião com o nariz virado para -z
      const P = [];
      P.push([bco, new THREE.CylinderGeometry(1.7, 1.7, 14, 16).rotateX(Math.PI / 2).translate(0, 3.0, 0)]);
      P.push([bco, new THREE.SphereGeometry(1.7, 16, 12).scale(1, 1, 1.6).translate(0, 3.0, -7)]);
      P.push([bco, new THREE.ConeGeometry(1.7, 5, 16).rotateX(Math.PI / 2).translate(0, 3.25, 9.5)]);
      P.push([azul, new THREE.CylinderGeometry(1.74, 1.74, 0.9, 16).rotateX(Math.PI / 2).translate(0, 3.0, -2.5)]);
      P.push([bco, new THREE.BoxGeometry(17, 0.28, 3.2).translate(0, 2.6, 0.8)]);
      P.push([azul, new THREE.BoxGeometry(0.3, 3.4, 2.4).translate(0, 5.4, 8.6)]);
      P.push([bco, new THREE.BoxGeometry(6, 0.2, 1.6).translate(0, 3.6, 8.9)]);
      for (const ex of [-4.8, 4.8]) P.push([mot, new THREE.CylinderGeometry(0.8, 0.8, 2.6, 12).rotateX(Math.PI / 2).translate(ex, 2.0, -0.2)]);
      for (let i = 0; i < 9; i++) for (const s of [-1, 1]) P.push([jan, new THREE.BoxGeometry(0.06, 0.4, 0.55).translate(s * 1.72, 3.5, -4.8 + i * 1.15)]);
      P.push([jan, new THREE.BoxGeometry(2.0, 0.55, 0.6).translate(0, 3.6, -8.3)]);
      return P;
    };
    [[-1, -40], [1, -110], [-1, -175], [1, -235]].forEach(([sg, cz]) => aviaoPartes().forEach(([mat, geo]) => { geo.scale(1.4, 1.4, 1.4).translate(x0 + sg * 33, 0, cz); junta(mat, geo); }));
    const voo = new THREE.Group(), vp = new Map();                      // o avião que cruza o céu
    aviaoPartes().forEach(([mat, geo]) => { if (!vp.has(mat)) vp.set(mat, []); vp.get(mat).push(geo.scale(1.6, 1.6, 1.6)); });
    vp.forEach((gs, mat) => { voo.add(new THREE.Mesh(BufferGeometryUtils.mergeBufferGeometries(gs), mat)); gs.forEach(q => q.dispose()); });
    voo.position.set(x0 - 13, 23, 60); scene.add(voo);                  // começa na pista (fora do mundo principal): sem isso ele ficaria parado na origem, na frente da câmera, até as pistas começarem
    const esteiras = [], cores = ['#d63a3a', '#1f6fb2', '#2f9e6b', '#ff8a3d', '#8e4fd1', '#e84393', '#ffd23f'];
    [[-55, -1], [-140, 1], [-225, -1]].forEach(([cz, sg], n) => {       // esteira de bagagem (redonda): a roda de malas gira
      const cx = x0 + sg * 15;
      junta(lam('#3a3f4a'), new THREE.CylinderGeometry(4.3, 4.3, 0.5, 32).translate(cx, 0.25, cz)); junta(lam('#9aa0a8'), new THREE.CylinderGeometry(2.0, 2.0, 0.8, 24).translate(cx, 0.4, cz));
      junta(lam('#1d1d26'), new THREE.RingGeometry(2.3, 3.9, 40).rotateX(-Math.PI / 2).translate(cx, 0.52, cz));
      for (const r of [2.25, 3.95]) junta(lam('#ffd23f'), new THREE.TorusGeometry(r, 0.07, 6, 40).rotateX(Math.PI / 2).translate(cx, 0.56, cz));
      [-1, 1].forEach(q => gbox(lam('#3a3f4a'), 0.14, 4.6, 0.14, cx + q * 2.4, 2.3, cz + 4.9));
      const pl = makeBoard('Esteira ' + (n + 1), 'Retirada de bagagem', 4.2, 1.4); pl.position.set(cx, 4.6, cz + 5.0); scene.add(pl);
      const rot = new THREE.Group(); rot.position.set(cx, 0.56, cz); scene.add(rot);
      const gp = new Map();
      for (let j = 0; j < 7; j++) {
        const a = j * Math.PI * 2 / 7, col = lam(cores[(j + n * 2) % cores.length]); if (!gp.has(col)) gp.set(col, []);
        gp.get(col).push(new THREE.BoxGeometry(1.0, 0.7, 0.62).rotateY(-a).translate(Math.cos(a) * 3.1, 0.38, Math.sin(a) * 3.1));
      }
      gp.forEach((gs, mat) => { rot.add(new THREE.Mesh(BufferGeometryUtils.mergeBufferGeometries(gs), mat)); gs.forEach(q => q.dispose()); });
      esteiras.push([rot, sg]);
    });
    L.deco.push(() => {
      esteiras.forEach(([r, sg]) => { r.rotation.y = -L.clock * 0.35 * sg; });
      const u = (L.clock * 16) % 460; voo.position.set(x0 - 13 + Math.sin(L.clock * 0.3) * 3, 23 + Math.sin(L.clock * 0.5) * 1.2, 60 - u); voo.rotation.z = Math.sin(L.clock * 0.3) * 0.08;
    });
  }
  const cm = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: new THREE.Color(0x9fb4d0) });
  for (let k = 0; k < 9; k++) {                                        // nuvens para a pista não ficar no vazio
    const n = 3 + (k % 3), cx = x0 + (k % 2 ? 1 : -1) * (19 + (k * 7) % 12), cy = -3 + (k * 5) % 9, cz = 10 - k * 31;
    for (let j = 0; j < n; j++) junta(cm, new THREE.SphereGeometry(2 + (j % 2) * 1.2, 12, 10).translate(cx + j * 2.4 - n, cy + (j % 2) * 0.6, cz + (j % 3) * 0.8));
  }
  grupos.forEach((gs, mat) => { const mesh = new THREE.Mesh(BufferGeometryUtils.mergeBufferGeometries(gs), mat); scene.add(mesh); gs.forEach(g => g.dispose()); });
  paineis.forEach(q => scene.add(q));
  if (L.i === 1) L.deco.push(() => { PISCA.opacity = Math.sin(L.clock * 6) > 0 ? 0.95 : 0.15; });   // as luzes dos balcões de check-in piscam
  // a decoração é fixa e só enfeita: sem sombra, para a tela dividida (duas câmeras, duas passadas de sombra) caber no fps
  for (let i = n0; i < scene.children.length; i++) scene.children[i].traverse(o => { o.castShadow = false; });
}

/* obstáculos: cada um anima com o relógio da pista (L.clock, que anda mais devagar quando o outro ajuda) e acerta só o dono da pista */
function mkBug(L, z, sp, ph) {
  const g = new THREE.Group(), legs = [], dk = '#1d8f63';
  mesh3(new THREE.SphereGeometry(0.42, 14, 10), '#3ddc97', 0, 0.4, 0, g).scale.set(1.3, 0.75, 1);
  mesh3(new THREE.SphereGeometry(0.26, 12, 8), dk, 0.55, 0.42, 0, g);
  [-1, 1].forEach(s => {
    mesh3(new THREE.SphereGeometry(0.07, 8, 6), '#ff3b3b', 0.74, 0.5, s * 0.12, g);
    mesh3(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 5), dk, 0.68, 0.82, s * 0.12, g).rotation.z = -0.5;
  });
  [-0.3, 0.05, 0.4].forEach(lx => [-1, 1].forEach(s => legs.push(mesh3(new THREE.BoxGeometry(0.07, 0.07, 0.6), dk, lx, 0.15, s * 0.42, g))));
  mesh3(new THREE.SphereGeometry(0.1, 8, 6), '#ff3b3b', -0.1, 0.72, 0, g);
  scene.add(g);
  const h = { z, zr: 1.5, x: L.x0, reset() { h.upd(); }, upd() {
    const a = L.clock * sp + ph;
    h.x = L.x0 + 3.0 * Math.sin(a); g.position.set(h.x, 0, z); g.rotation.y = Math.cos(a) >= 0 ? 0 : Math.PI;
    legs.forEach((l, k) => { l.rotation.x = Math.sin(L.clock * 16 + k * 1.3) * 0.5; });
    const p = players[L.i];
    if (canHit(p) && p.y < 0.8 && Math.hypot(p.x - h.x, p.z - z) < 0.85) laneHurt(p, p.x - h.x, p.z - z + 0.6, false);
  } };
  h.type = 'bug'; L.hz.push(h); return h;
}
function mkCable(L, z, w, ph) {
  const PV = 5.4, LEN = 4.6, AMP = 0.95, x0 = L.x0, c = '#2a3358';
  [-1, 1].forEach(sg => pbox(null, 0.4, PV + 0.4, 0.4, c, x0 + sg * 4.7, (PV + 0.4) / 2, z));
  pbox(null, 9.8, 0.4, 0.5, c, x0, PV + 0.4, z);
  const piv = new THREE.Group(); piv.position.set(x0, PV, z); scene.add(piv);
  mesh3(new THREE.CylinderGeometry(0.07, 0.07, LEN - 0.5, 8), '#0f172a', 0, -(LEN - 0.5) / 2, 0, piv);
  mesh3(new THREE.BoxGeometry(0.55, 0.75, 0.4), '#cbd5e1', 0, -LEN + 0.12, 0, piv);
  [-0.12, 0.12].forEach(px => mesh3(new THREE.BoxGeometry(0.07, 0.3, 0.1), '#ffd23f', px, -LEN - 0.3, 0, piv));
  const h = { z, zr: 1.5, tx: x0, ty: PV - LEN, reset() { h.upd(); }, upd() {
    const th = AMP * Math.sin(L.clock * w + ph); piv.rotation.z = th;
    h.tx = x0 + (LEN - 0.1) * Math.sin(th); h.ty = PV - (LEN - 0.1) * Math.cos(th);
    const p = players[L.i];
    if (canHit(p) && Math.abs(p.z - z) < 0.75 && Math.abs(p.x - h.tx) < 0.85 && h.ty + 0.5 > p.y && h.ty - 0.5 < p.y + PH) laneHurt(p, p.x - h.tx, 0.8, false);
  } };
  h.type = 'cable'; L.hz.push(h); return h;
}
function mkBsod(L, zA, zB, n) {                         // zona de telas azuis que caem; a sombra no chão avisa 1,5 s antes
  BSOD_TEX = BSOD_TEX || bsodTex();
  const top = new THREE.MeshLambertMaterial({ map: BSOD_TEX }), side = lam('#0b3fa0'), ps = [];
  for (let k = 0; k < n; k++) {
    const g = new THREE.Group(); g.visible = false; scene.add(g);
    const m = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.35, 2.0), [side, side, top, side, side, side]); m.castShadow = true; g.add(m);
    const dec = new THREE.Mesh(new THREE.CircleGeometry(1.5, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    dec.rotation.x = -Math.PI / 2; dec.position.y = 0.04; scene.add(dec);
    ps.push({ g, dec, st: 'wait', t: 0.6 + k * 0.9, age: 0, x: 0, z: 0 });
  }
  const h = { z: (zA + zB) / 2, zr: Math.abs(zA - zB) / 2 + 4, ps,
    reset() { ps.forEach((q, k) => { q.st = 'wait'; q.t = 0.6 + k * 0.9; q.g.visible = false; q.dec.material.opacity = 0; }); },
    upd(dt) {
      const p = players[L.i], near = Math.abs(p.z - h.z) < h.zr + 30;
      for (const q of ps) {
        if (q.st === 'wait') {
          q.t -= dt;
          if (q.t <= 0 && near && pistas.ph === 'run') {
            const aim = Math.random() < 0.55;              // mais da metade cai perto de quem está correndo, para o aviso valer
            q.x = aim ? clamp(p.x + (Math.random() - 0.5) * 3, L.x0 - 3.1, L.x0 + 3.1) : L.x0 + (Math.random() * 2 - 1) * 3.1;
            q.z = clamp(aim ? p.z - 2 - Math.random() * 3 : zB + Math.random() * (zA - zB), zB, zA);
            q.st = 'fall'; q.age = 0; q.g.visible = true;
          }
        } else if (q.st === 'fall') {
          q.age += dt; const u = Math.min(1, q.age / 1.5);
          q.g.position.set(q.x, 0.2 + 12.8 * (1 - u * u), q.z);
          q.dec.position.set(q.x, 0.04, q.z); q.dec.scale.setScalar(0.6 + 0.4 * u); q.dec.material.opacity = 0.12 + 0.5 * u;
          if (u >= 1) {
            q.st = 'rest'; q.age = 0; if (near) { sfx.thump(); shake = Math.max(shake, 1.2); }
            if (canHit(p) && Math.abs(p.x - q.x) < 1.6 && Math.abs(p.z - q.z) < 1.4 && p.y < 1.0) laneHurt(p, p.x - q.x, p.z - q.z, true);
          }
        } else {
          q.age += dt; q.dec.material.opacity = Math.max(0, 0.6 - q.age);
          if (q.age > 0.8) { q.st = 'wait'; q.t = 1.0 + Math.random() * 1.6; q.g.visible = false; q.dec.material.opacity = 0; }
        }
      }
    } };
  h.type = 'bsod'; L.hz.push(h); return h;
}
function mkStamp(L, z, x, per, ph, kind) {               // carimbo de passaporte ou placa "Voo atrasado" gigante: a marca no chão pisca antes da pancada
  const g = new THREE.Group(), head = new THREE.Group(); g.position.set(L.x0 + x, 0, z); scene.add(g); g.add(head);
  let marca;
  if (kind === 'atrasado') {
    ATRASO_FACE = ATRASO_FACE || atrasoTex(); ATRASO_MARK = ATRASO_MARK || atrasoMarcaTex();
    marca = new THREE.MeshBasicMaterial({ map: ATRASO_MARK, color: 0xffb300, transparent: true, opacity: 0, depthWrite: false, fog: false });
    pbox(head, 3.0, 0.3, 3.0, '#e0a100', 0, 0.15, 0);                                                          // base amarela de sinalização
    pbox(head, 0.34, 2.6, 0.34, '#3a3f4a', 0, 1.6, 0); pbox(head, 3.2, 1.6, 0.22, '#10203a', 0, 3.4, 0);       // poste e placa
    for (const [zz, ry] of [[0.12, 0], [-0.12, Math.PI]]) { const cara = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.5), new THREE.MeshBasicMaterial({ map: ATRASO_FACE, fog: false })); cara.position.set(0, 3.4, zz); cara.rotation.y = ry; head.add(cara); }
  } else {
    PASS_FACE = PASS_FACE || passaporteTex(true); PASS_MARK = PASS_MARK || passaporteTex(false); marca = new THREE.MeshBasicMaterial({ map: PASS_MARK, color: 0x1f5fbf, transparent: true, opacity: 0, depthWrite: false, fog: false });
    pbox(head, 3.0, 0.3, 3.0, '#1f3a73', 0, 0.15, 0); pbox(head, 2.6, 0.5, 2.6, '#7a5230', 0, 0.55, 0);
    const cara = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8), new THREE.MeshBasicMaterial({ map: PASS_FACE, fog: false })); cara.rotation.x = Math.PI / 2; cara.position.y = -0.01; head.add(cara);   // face do carimbo, vista de baixo
    mesh3(new THREE.CylinderGeometry(0.3, 0.38, 2.2, 14), '#a9855c', 0, 1.9, 0, head); mesh3(new THREE.SphereGeometry(0.62, 16, 12), '#7a5230', 0, 3.2, 0, head);
  }
  const dec = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 3.3), marca);
  dec.rotation.x = -Math.PI / 2; dec.position.set(L.x0 + x, 0.05, z); scene.add(dec);
  const h = { z, zr: 3, sx: L.x0 + x, prevU: 0, reset() { h.upd(0); }, upd() {
    const u = (L.clock + ph) % per; let y = 7.2, a = 0;
    if (u < 1.6) { y = 7.2; }
    else if (u < 2.5) { const k = (u - 1.6) / 0.9; y = 7.2 - 0.9 * k; a = 0.2 + 0.35 * (0.5 + 0.5 * Math.sin(k * 22)); }
    else if (u < 2.65) { const k = (u - 2.5) / 0.15; y = 6.3 * (1 - k * k); a = 0.6; }
    else if (u < 3.3) { y = 0; a = 0.55; }
    else { const k = (u - 3.3) / (per - 3.3); y = 7.2 * ease(k); a = 0.55 * (1 - k); }
    head.position.y = y; dec.material.opacity = a;
    const p = players[L.i];
    if (h.prevU < 2.62 && u >= 2.62 && Math.abs(p.z - z) < 30) { sfx.thump(); shake = Math.max(shake, 1.5); }
    h.prevU = u;
    if (u >= 2.5 && u < 3.3 && canHit(p) && Math.abs(p.x - g.position.x) < 1.75 && Math.abs(p.z - z) < 1.75 && p.y + PH > y && p.y < y + 0.8) laneHurt(p, p.x - g.position.x, p.z - z, true);
  } };
  h.type = 'stamp'; h.kind = kind || 'passaporte'; h.ph = ph; h.per = per; L.hz.push(h); return h;
}
function mkStampPair(L, z, per, ph) { mkStamp(L, z, -2, per, ph, 'passaporte'); mkStamp(L, z, 2, per, ph + per / 2, 'atrasado'); }
function mkPapers(L, z, side, per, ph) {                 // pilha de malas que balança (aviso) e desaba para o meio da pista (o tipo continua 'papers' para os testes)
  const piv = new THREE.Group(); piv.position.set(L.x0 + side * 3.0, 0, z); scene.add(piv);
  const pile = new THREE.Group(); pile.position.set(side * 0.5, 0, 0); piv.add(pile);
  const cores = ['#d63a3a', '#1f6fb2', '#2f9e6b', '#ff8a3d', '#8e4fd1', '#e84393'];
  for (let k = 0; k < 6; k++) {
    const cx = ((k * 37) % 5 - 2) * 0.05, cz = ((k * 53) % 5 - 2) * 0.06, y = 0.25 + k * 0.5;
    pbox(pile, 1.0, 0.46, 1.9, cores[(k + (side > 0 ? 2 : 0)) % 6], cx, y, cz);                                  // mala deitada
    pbox(pile, 1.04, 0.5, 0.14, '#2b2540', cx, y, cz - 0.45); pbox(pile, 1.04, 0.5, 0.14, '#2b2540', cx, y, cz + 0.45);   // cintas
    pbox(pile, 0.22, 0.1, 0.12, '#d4af37', cx, y + 0.1, cz + 0.97); pbox(pile, 0.16, 0.26, 0.04, '#ffffff', cx + 0.3, y - 0.02, cz + 0.98);   // fecho e etiqueta
  }
  pbox(pile, 0.5, 0.06, 0.06, '#9aa0a8', 0, 3.05, 0);                                                              // alça da mala de cima
  mesh3(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 6), '#7a5230', 0, 3.4, 0.2, pile);
  const fl = makeBoard('Cuidado!', 'Malas caindo', 1.7, 0.62); fl.position.set(0, 3.9, 0.25); pile.add(fl);                // plaquinha espetada no topo
  const dec = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 2.2), new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0, depthWrite: false, fog: false }));
  dec.rotation.x = -Math.PI / 2; dec.position.set(L.x0 + side * 1.5, 0.05, z); scene.add(dec);
  const h = { z, zr: 3, sx: L.x0 + side * 1.5, reset() { h.upd(0); }, upd() {
    const u = (L.clock + ph) % per; let th = 0, a = 0, wob = 0;
    if (u < 3.6) th = 0;
    else if (u < 4.8) { const k = (u - 3.6) / 1.2; wob = 0.05 * Math.sin(u * 38) * (0.4 + k); a = 0.18 + 0.3 * (0.5 + 0.5 * Math.sin(k * 24)); }
    else if (u < 5.5) { const k = (u - 4.8) / 0.7; th = 1.5 * k * k; a = 0.35; }
    else if (u < 6.5) { th = 1.5; a = 0.2; }
    else { const k = (u - 6.5) / (per - 6.5); th = 1.5 * (1 - ease(k)); }
    piv.rotation.z = side * (th + wob); dec.material.opacity = a;
    const p = players[L.i];
    if (u > 4.9 && u < 5.6 && canHit(p) && Math.abs(p.x - (L.x0 + side * 1.5)) < 1.8 && Math.abs(p.z - z) < 1.1 && p.y < 2.2) laneHurt(p, -side, 0.6, false);
  } };
  h.type = 'papers'; h.ph = ph; h.per = per; L.hz.push(h); return h;
}
function mkClip(L, z, sp, ph) {                          // mala de rodinha ou carrinho de bagagem rolando de um lado ao outro (mesma pegada do clipe de antes)
  const n = L.hz.filter(q => q.type === 'clip').length, carrinho = n % 2 === 1, cor = ['#d63a3a', '#1f6fb2', '#2f9e6b', '#8e4fd1'][(n >> 1) % 4];
  const g = new THREE.Group(), ring = new THREE.Group(); ring.position.y = 0.15; g.add(ring); scene.add(g);
  if (!carrinho) {                                                                                                    // mala de rodinha em pé, com a alça esticada
    pbox(ring, 0.78, 1.0, 0.42, cor, 0, 0.6, 0); pbox(ring, 0.7, 0.4, 0.1, '#2b2540', 0, 0.45, 0.24);                // corpo e bolso
    pbox(ring, 0.82, 0.07, 0.46, '#2b2540', 0, 1.0, 0); pbox(ring, 0.82, 0.07, 0.46, '#2b2540', 0, 0.2, 0);          // cantos
    pbox(ring, 0.04, 0.5, 0.04, '#9aa0a8', -0.2, 1.3, 0); pbox(ring, 0.04, 0.5, 0.04, '#9aa0a8', 0.2, 1.3, 0); pbox(ring, 0.5, 0.06, 0.08, '#2b2540', 0, 1.56, 0);   // alça
    pbox(ring, 0.18, 0.3, 0.03, '#ffffff', 0.3, 0.7, 0.23);                                                          // etiqueta de bagagem
    [-0.28, 0.28].forEach(q => mesh3(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 10), '#1d1d26', q, 0.08, 0.12, ring).rotation.z = Math.PI / 2);
  } else {                                                                                                            // carrinho de bagagem com duas malas
    pbox(ring, 1.1, 0.07, 0.8, '#9aa0a8', 0, 0.3, 0); pbox(ring, 0.06, 0.8, 0.06, '#9aa0a8', -0.52, 0.7, -0.36); pbox(ring, 0.06, 0.8, 0.06, '#9aa0a8', -0.52, 0.7, 0.36); pbox(ring, 0.06, 0.06, 0.8, '#9aa0a8', -0.52, 1.1, 0);
    pbox(ring, 0.5, 0.42, 0.55, cor, 0.1, 0.55, 0); pbox(ring, 0.36, 0.3, 0.4, '#ff8a3d', 0.15, 0.91, 0);
    [-0.4, 0.4].forEach(q => [-0.32, 0.32].forEach(r => mesh3(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 10), '#1d1d26', q, 0.1, r, ring).rotation.x = Math.PI / 2));
  }
  const h = { z, zr: 1.5, x: L.x0, reset() { h.upd(); }, upd() {
    const a = L.clock * sp + ph; h.x = L.x0 + 3.0 * Math.sin(a); g.position.set(h.x, 0, z); ring.rotation.z = -0.07 * Math.cos(a) * 0.9; ring.position.y = 0.15 + Math.abs(Math.sin(a * 5)) * 0.03;
    const p = players[L.i];
    if (canHit(p) && p.y < 1.0 && Math.hypot(p.x - h.x, p.z - z) < 0.9) laneHurt(p, p.x - h.x, p.z - z + 0.6, false);
  } };
  h.type = 'clip'; h.kind = carrinho ? 'carrinho' : 'mala'; L.hz.push(h); return h;
}
function mkClock(L, z, sp, ph) {                         // relógio "Embarque em 5 minutos": o ponteiro gira, sem limite de tempo nenhum
  CLOCK_TEX = CLOCK_TEX || clockTex();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 0.14, 40), [lam('#cfd8e6'), new THREE.MeshLambertMaterial({ map: CLOCK_TEX }), lam('#cfd8e6')]);
  disc.position.set(L.x0, 0.07, z); disc.receiveShadow = true; scene.add(disc);
  const hand = new THREE.Group(); hand.position.set(L.x0, 0.14, z); scene.add(hand);
  mesh3(new THREE.BoxGeometry(3.4, 0.3, 0.32), '#d63a3a', 1.7, 0.4, 0, hand); mesh3(new THREE.BoxGeometry(0.9, 0.3, 0.32), '#d63a3a', -0.45, 0.4, 0, hand);
  mesh3(new THREE.CylinderGeometry(0.42, 0.42, 0.6, 16), '#7a1f1f', 0, 0.3, 0, hand);
  const h = { z, zr: 4, reset() { h.upd(); }, upd() {
    const ang = ph + L.clock * sp; hand.rotation.y = ang;
    const p = players[L.i]; if (!canHit(p) || p.y > 0.7) return;
    const dx = Math.cos(ang), dz = -Math.sin(ang), rx = p.x - L.x0, rz = p.z - z, t = clamp(rx * dx + rz * dz, -0.9, 3.4);
    const ex = rx - dx * t, ez = rz - dz * t;
    if (Math.hypot(ex, ez) < 0.75) laneHurt(p, ex, ez, false);
  } };
  h.type = 'clock'; h.ph = ph; h.sp = sp; L.hz.push(h); return h;
}
function laneHazards(L) {
  const zs = (s, o) => LANE.z0 - s * LANE.sec - o;        // posição: seção s (0..5), o metros depois do início dela
  if (L.i === 0) {                                         // Papai: tecnologia
    mkBug(L, zs(0, 16), 1.2, 0); mkBug(L, zs(0, 30), 1.3, 2.4);
    mkCable(L, zs(1, 12), 1.3, 0); mkCable(L, zs(1, 27), 1.3, 2.2);
    mkBsod(L, zs(2, 4), zs(2, 36), 3);
    mkBug(L, zs(3, 8), 1.5, 0); mkBug(L, zs(3, 17), 1.5, 3); mkBug(L, zs(3, 26), 1.5, 1.5); mkCable(L, zs(3, 35), 1.4, 1);
    mkCable(L, zs(4, 9), 1.4, 0); mkBug(L, zs(4, 18), 1.4, 2); mkBsod(L, zs(4, 22), zs(4, 38), 3);
    mkBug(L, zs(5, 8), 1.5, 1); mkCable(L, zs(5, 19), 1.5, 0.7); mkBsod(L, zs(5, 24), zs(5, 38), 3);
  } else {                                                 // Mamãe: viagens (aeroporto)
    mkClip(L, zs(0, 16), 1.3, 0); mkClip(L, zs(0, 30), 1.3, 2.4);
    mkStampPair(L, zs(1, 18), 4.4, 0);
    mkPapers(L, zs(2, 10), -1, 7, 0); mkPapers(L, zs(2, 24), 1, 7, 3.5); mkClip(L, zs(2, 34), 1.5, 1);
    mkClock(L, zs(3, 12), 1.0, 0); mkClock(L, zs(3, 30), 1.1, 2);
    mkStampPair(L, zs(4, 10), 4.6, 1); mkClip(L, zs(4, 22), 1.5, 0.5); mkStampPair(L, zs(4, 34), 4.6, 3);
    mkPapers(L, zs(5, 8), 1, 6.5, 0); mkClock(L, zs(5, 22), 1.2, 1); mkPapers(L, zs(5, 34), -1, 6.5, 2);
  }
}
function laneReset(L) {
  L.clock = 0; L.slow = 1; L.cp = 0; L.arrived = false; L.helping = false; L.prog = 0;
  L.hz.forEach(h => h.reset && h.reset());
}
function buildPistas() {
  if (!PISTAS_LIGADAS) return;
  lanes.forEach(L => { L.cps = Array.from({ length: LANE.n }, (_, s) => LANE.z0 - s * LANE.sec); laneFloors(L); laneDecor(L); laneHazards(L); laneReset(L); });
}

function lanesUpdate(dt) {
  lanes.forEach(L => {
    const p = players[L.i], o = lanes[1 - L.i];
    L.slow += ((o.helping ? 0.4 : 1) - L.slow) * Math.min(1, 5 * dt);     // o outro segurando ○ deixa os obstáculos daqui mais lentos
    L.clock += dt * L.slow;
    for (const h of L.hz) h.upd(dt);
    for (const f of L.deco) f();
    L.prog = L.arrived ? 1 : clamp((LANE.z0 - p.z) / (LANE.z0 - LANE.zEnd), 0, 1);
    for (let s = LANE.n - 1; s > L.cp; s--) if (p.z < L.cps[s]) {            // passou de um arco: esse é o novo ponto de retorno
      L.cp = s; p.safe = { x: L.x0, y: 0, z: L.cps[s] - 2 }; sparkle(p.x, p.y + 1.5, p.z, 10); sfx.pip(); say('Ponto de retorno salvo!', 1.6); break;
    }
    if (!L.arrived && p.ground && p.z < LANE.zEnd - 1) { L.arrived = true; sfx.letter(1); sparkle(p.x, p.y + 1.5, p.z, 30); if (CHAVES_LIGADAS) darChave(L.i); }
    L.helping = L.arrived && !o.arrived && !!p.ground && Math.hypot(p.x - L.x0, p.z - LANE.finZ) < 2.7 && !!p.inp.hold;
  });
}
function laneCamTarget(i, outP, outL) {
  const p = players[i], x0 = LANE.x0[i], y = Math.max(p.y, 0);
  outP.set(x0 + (p.x - x0) * 0.55, y + 5.8, p.z + 10.5); outL.set(x0 + (p.x - x0) * 0.8, y + 1, p.z - 4);
}
function laneCamsSnap() { for (let i = 0; i < 2; i++) laneCamTarget(i, lcP[i], lcL[i]); }
function laneCamsFrame(dt) {
  fadeCams.length = 0;
  if (!pistas.on) { fadeCams.push(camera.position); return; }
  if (pistas.ph !== 'merge') for (let i = 0; i < 2; i++) {          // durante a junção as câmeras das pistas ficam paradas onde estavam
    laneCamTarget(i, bV1, bV2); lcP[i].lerp(bV1, 1 - Math.exp(-4 * dt)); lcL[i].lerp(bV2, 1 - Math.exp(-6 * dt));
  }
  for (let i = 0; i < 2; i++) {
    const c = laneCams[i]; c.position.copy(lcP[i]);
    if (shake > 0.05) c.position.set(c.position.x + (Math.random() - .5) * shake * 0.05, c.position.y + (Math.random() - .5) * shake * 0.05, c.position.z);
    c.lookAt(lcL[i]); fadeCams.push(c.position);
  }
  if (pistas.k > 0) fadeCams.push(camera.position);
}
function pistasEnter() {
  pistas.on = true; pistas.ph = 'enter'; pistas.t = 0; pistas.k = 1; pistas.wait = 0;
  lanes.forEach(L => {
    laneReset(L); const p = players[L.i];
    p.x = L.x0; p.z = 2; p.y = 0.3; p.vx = p.vy = p.vz = 0; p.px = p.x; p.pz = p.z; p.ground = null; p.stun = 0; p.invul = 0; p.flat = 0;
    p.safe = { x: L.x0, y: 0, z: 2 };
  });
  laneCamsSnap(); sfx.open(); flash = 0.6; aviso('Agora cada um na sua pista!', 3);
}
function pistasMerge() {
  pistas.ph = 'merge'; pistas.t = 0; pistas.k = 0;
  players.forEach((p, i) => {
    p.x = i ? 2 : -2; p.z = ZS[3] - 3; p.y = 0.4; p.vx = p.vy = p.vz = 0; p.px = p.x; p.pz = p.z; p.ground = null; p.stun = 0; p.invul = 0.5; p.flat = 0;
    p.safe = { x: p.x, y: 0, z: p.z };
  });
  lanes.forEach(L => { L.helping = false; });
  snapCamera(); sfx.fanfare(); flash = 0.5; aviso('Juntos de novo!', 2.4);
}
function pistasSkip() {                                  // ensaio (N) e atalho de emergência
  if (pistas.pending) { pistas.pending = false; pistas.done = true; return; }
  if (pistas.on && pistas.ph !== 'merge') pistasMerge();
}
function pistasUpdate(dt) {
  if (pistas.pending) { pistas.t -= dt; if (pistas.t <= 0) { pistas.pending = false; pistasEnter(); } return; }
  if (!pistas.on) return;
  if (pistas.ph !== 'merge') lanesUpdate(dt);
  if (pistas.ph === 'enter') {
    pistas.t += dt; pistas.k = 1 - ease(pistas.t / 1.2);
    if (pistas.t >= 1.2) { pistas.k = 0; pistas.ph = 'run'; pistas.t = 0; aviso('Valendo! Cheguem ao fim da pista', 1.8); sfx.count(true); }
  } else if (pistas.ph === 'run') {
    pistas.t += dt;
    if (lanes[0].arrived && lanes[1].arrived) { pistas.wait += dt; if (pistas.wait >= 1.4) pistasMerge(); } else pistas.wait = 0;
  } else {
    pistas.t += dt; pistas.k = ease(pistas.t / 1.2);
    if (pistas.t >= 1.2) { pistas.k = 1; pistas.on = false; pistas.ph = 'off'; pistas.done = true; }
  }
}
function pistasHint() {
  const a = lanes[0], b = lanes[1];
  if (pistas.ph === 'enter') return 'Cada um na sua pista! Prontos…';
  if (pistas.ph === 'merge') return 'Juntos de novo!';
  if (a.arrived && b.arrived) return 'Os dois chegaram! As telas vão se juntar.';
  if (a.arrived || b.arrived) { const f = a.arrived ? 0 : 1; return NAMES[f] + ' chegou! Segure ○ no círculo para deixar os obstáculos ' + (f ? 'do ' : 'da ') + NAMES[1 - f] + ' mais lentos.'; }
  return 'Cada um na sua pista! Desvie dos obstáculos. Quem cair volta ao ponto de retorno.';
}
function uiPistas() {
  const on = pistas.on && pistas.k < 0.03;
  $('split').classList.toggle('on', on);
  $('aviso').classList.toggle('mini', pistas.on || ovo.on || (ovo.done && state === 'play')); $('keys').classList.toggle('oculto', pistas.on);   // aviso menor e sem a dica de tela cheia enquanto a tela está dividida
  if (!on) return;
  [0, 1].forEach(i => {
    const L = lanes[i], o = lanes[1 - i], s = i ? 'R' : 'L';
    $('pf' + s).style.width = Math.round(L.prog * 100) + '%';
    let t = '';
    if (L.arrived) t = o.arrived ? 'Os dois chegaram!' : L.helping ? 'Obstáculos ' + (i ? 'do ' : 'da ') + NAMES[1 - i] + ' mais lentos!' : 'Chegou! Segure ○ no círculo para ajudar ' + art(1 - i) + '.';
    else if (o.helping) t = NAMES[1 - i] + ' está ajudando: obstáculos mais lentos!';
    setText($('ps' + s), t);
  });
}

/* ---------- 2) FASE BÔNUS DA SOFIA (vôlei e música) ----------
   Depois da fase de memória e antes do bloco final. O Papai e a Mamãe saem de cena e a Sofia, a irmã mais velha (11 anos, vôlei e música),
   joga sozinha, em tela cheia, numa quadra de vôlei com palco de show, caixas de som e luzes (longe do mundo principal, em x = 420).
   Analógico anda, ✕ pula, em qualquer controle. Obstáculos: bolas de vôlei quicando, redes baixas e discos de vinil girando. No caminho
   há notas musicais para coletar (contador na tela; é só um bônus). Não há buracos nem como perder: bater só empurra um pouco para
   trás. Sem nenhum comando por 5 s ela segue e pula sozinha. No fim ela dá cortadas (✕) que estouram os balões que seguram o último
   bloco (sem comando, as cortadas saem sozinhas). A trilha é gerada pelo próprio jogo (ver TRILHA). Ao terminar, o Papai e a Mamãe
   voltam e o último bloco fica liberado. */
const BON = { n: 8, x0: 420, len: 262, hw: 4.4, idle: 5, cap: 60, run: SOFIA.idade <= 7 ? 4.4 : SOFIA.idade <= 10 ? 5.0 : 5.6 };
BON.auto = Math.min(5.5, BON.run * 0.98);              // ritmo da Sofia quando ninguém mexe: um pouco mais devagar que jogando
BON.zb = -(BON.len + 17);                              // onde fica o bloco com os balões
BON.stand = BON.zb + 8.5;                              // onde a Sofia para para dar as cortadas
const BCOL = ['#ff5a5f', '#ffd23f', '#3ddc97', '#4aa3ff', '#a45ee0', '#ff8a3d', '#ff7eb6', '#2ec4b6'];
// ph: off | run (percurso) | walk (vai até os balões) | pop (cortadas nos balões)
const sof = { x: BON.x0, y: 0, z: 1.5, vx: 0, vy: 0, vz: 0, ground: true, coyote: 0, jbuf: 0, jumped: false, stun: 0, invul: 0, face: Math.PI, anim: 0, wob: 0, hop: 0 };
const bonus = { pending: false, on: false, done: false, fin: false, ph: 'off', t: 0, clock: 0, idle: 0, auto: false, popped: 0, bursts: 0, endT: 0, autoT: 0,
  order: [], balloons: [], prev: {}, hz: [], s: sof, bumps: 0, jumps: 0, prog: 0, blk: null, char: null, show: null, notes: [], got: 0, balls: [] };

function quadraTex() {                                 // piso de quadra: tábuas de madeira, zona de ataque azul e linhas brancas (uma volta a cada 7,5 m)
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = '#eaa95e'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(47,127,214,.9)'; g.fillRect(0, 130, 256, 126);
  g.strokeStyle = 'rgba(120,70,20,.3)'; g.lineWidth = 2;
  for (let y = 0, i = 0; y < 256; y += 21, i++) { g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke(); for (let x = (i % 2) * 64 + 20; x < 256; x += 128) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 21); g.stroke(); } }
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 7); g.fillRect(0, 126, 256, 7); g.fillRect(0, 0, 9, 256); g.fillRect(247, 0, 9, 256);
  g.fillStyle = 'rgba(255,255,255,.32)'; g.beginPath(); g.arc(128, 192, 26, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAXANI; return t;
}
function voleiTex() {                                  // bola de vôlei: gomos amarelos, azuis e brancos
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d'), cores = ['#ffd23f', '#2f7fd6', '#ffffff', '#ffd23f', '#2f7fd6', '#ffffff'];
  for (let i = 0; i < 6; i++) { g.fillStyle = cores[i]; g.fillRect(i * 256 / 6, 0, 256 / 6 + 1, 128); }
  g.strokeStyle = '#1b3a7a'; g.lineWidth = 3;
  for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(i * 256 / 6, 0); g.lineTo(i * 256 / 6, 128); g.stroke(); }
  g.beginPath(); g.moveTo(0, 42); g.bezierCurveTo(80, 62, 170, 22, 256, 42); g.moveTo(0, 88); g.bezierCurveTo(80, 108, 170, 68, 256, 88); g.stroke();
  const t = new THREE.CanvasTexture(c); t.anisotropy = MAXANI; return t;
}
const DISCO_TEX = {};
function discoTex(label) {                             // disco de vinil: sulcos, etiqueta colorida com um pontinho (para o giro aparecer) e um brilho
  if (DISCO_TEX[label]) return DISCO_TEX[label];
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = '#0d0d12'; g.beginPath(); g.arc(128, 128, 126, 0, 7); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.09)'; g.lineWidth = 2; for (let r = 40; r < 124; r += 7) { g.beginPath(); g.arc(128, 128, r, 0, 7); g.stroke(); }
  g.fillStyle = 'rgba(255,255,255,.16)'; g.beginPath(); g.moveTo(128, 128); g.arc(128, 128, 120, -0.9, -0.35); g.closePath(); g.fill();
  g.fillStyle = label; g.beginPath(); g.arc(128, 128, 46, 0, 7); g.fill();
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(128, 100, 8, 0, 7); g.fill();
  g.fillStyle = '#0d0d12'; g.beginPath(); g.arc(128, 128, 6, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c); t.anisotropy = MAXANI; return DISCO_TEX[label] = t;
}
function redeTex() {                                   // rede de vôlei: malha branca sobre fundo transparente
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); g.strokeStyle = '#ffffff'; g.lineWidth = 8; g.strokeRect(-4, -4, 72, 72);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAXANI; return t;
}
function palcoTex() {                                  // telão do palco
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 512, 256); gr.addColorStop(0, '#5b1fd6'); gr.addColorStop(0.55, '#e0329b'); gr.addColorStop(1, '#ff9a3c');
  g.fillStyle = gr; g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 28; i++) { const h = 30 + ((i * 53) % 90); g.fillStyle = i % 3 ? 'rgba(61,220,255,.55)' : 'rgba(255,255,255,.5)'; g.fillRect(14 + i * 17.6, 256 - h, 12, h); }
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff'; g.font = '700 98px Fredoka, system-ui, sans-serif'; g.fillText(SOFIA.nome.toUpperCase(), 256, 98, 470);
  g.font = '600 38px Fredoka, system-ui, sans-serif'; g.fillStyle = '#ffe9a8'; g.fillText('VÔLEI · MÚSICA · SHOW', 256, 168);
  const t = new THREE.CanvasTexture(c); t.anisotropy = MAXANI; return t;
}
function numeroTex() {                                 // número da camisa (a idade dela)
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 100px Fredoka, system-ui, sans-serif';
  g.lineWidth = 12; g.strokeStyle = '#0d5f58'; g.strokeText(String(SOFIA.idade), 64, 68); g.fillStyle = '#ffffff'; g.fillText(String(SOFIA.idade), 64, 68);
  const t = new THREE.CanvasTexture(c); t.anisotropy = MAXANI; return t;
}
function chegadaTex() {                                // faixa quadriculada da linha de chegada
  const c = document.createElement('canvas'); c.width = 256; c.height = 32;
  const g = c.getContext('2d');
  for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#ffffff' : '#2b2540'; g.fillRect(i * 8, j * 8, 8, 8); }
  const t = new THREE.CanvasTexture(c); t.anisotropy = MAXANI; return t;
}
function notaGeo(duo) {                                // nota musical (♪ ou ♫) em 3D: cabeça, haste e bandeirola
  const P = [];
  const cab = x => new THREE.SphereGeometry(0.5, 14, 10).scale(1.3, 0.9, 0.7).rotateZ(0.35).translate(x, 0, 0);
  const haste = x => new THREE.CylinderGeometry(0.085, 0.085, 2.2, 6).translate(x + 0.55, 1.1, 0);
  P.push(cab(0), haste(0));
  if (duo) { P.push(cab(1.6), haste(1.6), new THREE.BoxGeometry(1.75, 0.34, 0.12).rotateZ(-0.08).translate(1.4, 2.15, 0)); }
  else P.push(new THREE.BoxGeometry(0.95, 0.34, 0.12).rotateZ(-0.55).translate(1.0, 1.95, 0));
  const m = BufferGeometryUtils.mergeBufferGeometries(P); P.forEach(g => g.dispose()); return m;
}

function sofiaWorld() {
  const X0 = BON.x0, zMax = 14, zMin = -(BON.len + 56), zc = (zMax + zMin) / 2, dep = zMax - zMin;
  const n0 = scene.children.length;
  const tex = quadraTex(); tex.repeat.set(1, dep / 7.5);
  const lado = lam('#c4843f');
  const quadra = new THREE.Mesh(new THREE.BoxGeometry(10.4, 1.2, dep), [lado, lado, new THREE.MeshLambertMaterial({ map: tex }), lado, lado, lado]);
  quadra.position.set(X0, -0.6, zc); quadra.receiveShadow = true; scene.add(quadra);
  const piso = new THREE.Mesh(new THREE.PlaneGeometry(300, dep + 120), lam('#34406f'));          // piso do ginásio ao redor
  piso.rotation.x = -Math.PI / 2; piso.position.set(X0, -0.6, zc - 20); piso.receiveShadow = true; scene.add(piso);

  const grupos = new Map();                                                                  // decoração fixa: uma malha por material
  const junta = (mat, geo) => { if (!grupos.has(mat)) grupos.set(mat, []); grupos.get(mat).push(geo); };
  const caixa = lam('#16171f'), aro = lam('#4a4e5e'), cone = lam('#0a0a10');
  for (let z = 12, k = 0; z > zMin + 6; z -= 1.75, k++) [-1, 1].forEach(sg => {              // caixas de som dos dois lados fazem a mureta da quadra
    const bx = X0 + sg * 5.55, fx = bx - sg * 0.51;
    junta(caixa, new THREE.BoxGeometry(1.0, 1.5, 1.6).translate(bx, 0.15, z));
    junta(lam(BCOL[(k + (sg > 0 ? 3 : 0)) % BCOL.length]), new THREE.BoxGeometry(1.02, 0.12, 1.62).translate(bx, 0.95, z));
    for (const [r, y] of [[0.4, 0.28], [0.18, 0.66]]) {
      junta(aro, new THREE.CylinderGeometry(r + 0.06, r + 0.06, 0.06, 14).rotateZ(Math.PI / 2).translate(fx, y, z));
      junta(cone, new THREE.CylinderGeometry(r, r * 0.6, 0.1, 14).rotateZ(Math.PI / 2).translate(fx - sg * 0.02, y, z));
    }
  });
  // bolas de vôlei gigantes no ginásio e notas musicais flutuando no céu
  const bolaMat = new THREE.MeshLambertMaterial({ map: voleiTex() });
  [[-15, 4], [17, -34], [-19, -72], [16, -118], [-17, -160], [18, -204], [-16, -246], [20, -280]].forEach(([dx, z], k) => {
    const r = 2.2 + (k % 3) * 0.5; junta(bolaMat, new THREE.SphereGeometry(r, 18, 12).rotateY(k).translate(X0 + dx, r - 0.6, z));
  });
  const notasCor = ['#ff3cac', '#3ddcff', '#ffd23f', '#a45ee0'].map(c => new THREE.MeshLambertMaterial({ color: new THREE.Color(c), emissive: new THREE.Color(c).multiplyScalar(0.35) }));
  for (let k = 0; k < 18; k++) {
    const sg = k % 2 ? 1 : -1, e = 1.6 + (k % 3) * 0.6;
    junta(notasCor[k % 4], notaGeo(k % 3 === 0).scale(e, e, e).rotateY(sg * 0.4).translate(X0 + sg * (10 + (k * 7) % 22), 7 + (k * 5) % 14, 8 - k * 17));
  }
  const cm = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: new THREE.Color(0x9fb4d0) });
  for (let k = 0; k < 12; k++) {                                                             // nuvens
    const n = 3 + (k % 3), cx = X0 + (k % 2 ? 1 : -1) * (26 + (k * 7) % 16), cy = 12 + (k * 5) % 10, cz = 20 - k * 28;
    for (let j = 0; j < n; j++) junta(cm, new THREE.SphereGeometry(2.4 + (j % 2) * 1.3, 12, 10).translate(cx + j * 2.7 - n, cy + (j % 2) * 0.7, cz + (j % 3) * 0.9));
  }

  // torres de luz ao longo da quadra (sem viga cruzando o caminho: a câmera passaria por baixo dela) com feixes que varrem a pista
  const luzes = [], cores = ['#ff3cac', '#3ddcff', '#ffd23f', '#a45ee0'], torre = lam('#20222e');
  [-30, -100, -170, -240].forEach((z, n) => [-1, 1].forEach((sg, j) => {
    const px = X0 + sg * 6.9, cor = cores[(n * 2 + j) % 4];
    junta(torre, new THREE.BoxGeometry(0.5, 9.5, 0.5).translate(px, 4.2, z)); junta(torre, new THREE.BoxGeometry(1.3, 0.5, 0.9).translate(px, 9.2, z));
    junta(led(cor), new THREE.SphereGeometry(0.3, 8, 6).translate(px - sg * 0.45, 8.9, z));
    const piv = new THREE.Group(); piv.position.set(px - sg * 0.45, 8.9, z); scene.add(piv);
    const feixe = new THREE.Mesh(new THREE.ConeGeometry(2.0, 9, 16, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(cor), transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    feixe.position.y = -4.5; piv.add(feixe); luzes.push({ piv, sg, ph: n + j * 1.7 });
  }));

  // palco de show atrás do último bloco: telão, treliça com luzes, torres de caixas de som que pulsam no ritmo e bola de espelhos
  const zs = BON.zb - 16, woofers = [];
  junta(lam('#2a2c3a'), new THREE.BoxGeometry(38, 2.2, 14).translate(X0, 0.5, zs));
  junta(lam('#ffd23f'), new THREE.BoxGeometry(38.2, 0.22, 0.3).translate(X0, 1.45, zs + 7));
  junta(lam('#101018'), new THREE.BoxGeometry(31, 12.6, 0.6).translate(X0, 9.4, zs - 6.9));
  const tela = new THREE.Mesh(new THREE.PlaneGeometry(30, 11.6), new THREE.MeshBasicMaterial({ map: palcoTex(), fog: false })); tela.position.set(X0, 9.4, zs - 6.55); scene.add(tela);
  [-1, 1].forEach(sg => junta(torre, new THREE.BoxGeometry(1.0, 17, 1.0).translate(X0 + sg * 17.8, 8.5, zs - 5)));
  junta(torre, new THREE.BoxGeometry(37, 0.9, 0.9).translate(X0, 16.6, zs - 3)); junta(torre, new THREE.BoxGeometry(37, 0.9, 0.9).translate(X0, 14.4, zs - 3));
  for (let i = 0; i < 6; i++) {
    const px = X0 - 14 + i * 5.6, cor = cores[i % 4];
    junta(led(cor), new THREE.SphereGeometry(0.42, 8, 6).translate(px, 13.7, zs - 3));
    const piv = new THREE.Group(); piv.position.set(px, 13.7, zs - 3); scene.add(piv);
    const feixe = new THREE.Mesh(new THREE.ConeGeometry(2.4, 12, 16, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(cor), transparent: true, opacity: 0.15, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    feixe.position.y = -6; piv.add(feixe); luzes.push({ piv, sg: i % 2 ? 1 : -1, ph: i * 1.3, palco: true });
  }
  [-1, 1].forEach(sg => [0, 1, 2].forEach(j => {                                                  // torres de caixas de som nos dois lados do palco
    const bx = X0 + sg * 13.5, by = 3.1 + j * 2.3, bz = zs + 3.2;
    junta(caixa, new THREE.BoxGeometry(3.2, 2.2, 2.6).translate(bx, by, bz));
    [-0.75, 0.75].forEach(q => { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.45, 0.2, 16).rotateX(Math.PI / 2), cone); w.position.set(bx + q, by, bz + 1.35); scene.add(w); woofers.push(w);
      junta(aro, new THREE.CylinderGeometry(0.72, 0.72, 0.1, 16).rotateX(Math.PI / 2).translate(bx + q, by, bz + 1.32)); });
  }));
  junta(lam('#9aa0a8'), new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6).translate(X0, 2.2, zs + 4)); junta(lam('#2b2540'), new THREE.SphereGeometry(0.17, 10, 8).translate(X0, 3.1, zs + 4));   // microfone
  const bolaEsp = new THREE.Mesh(new THREE.SphereGeometry(1.5, 14, 10), new THREE.MeshLambertMaterial({ color: 0xdfe6f2, emissive: new THREE.Color(0x6f7f9f), flatShading: true })); bolaEsp.position.set(X0, 12.2, zs + 1); scene.add(bolaEsp);
  grupos.forEach((gs, mat) => { scene.add(new THREE.Mesh(BufferGeometryUtils.mergeBufferGeometries(gs), mat)); gs.forEach(g => g.dispose()); });

  // placas: largada, dicas e as partes do percurso
  [-1, 1].forEach(sg => pbox(null, 0.3, 5.6, 0.3, '#a9855c', X0 + sg * 3.4, 2.8, -4));
  const st = makeBoard('Quadra de vôlei', 'Show da ' + SOFIA.nome, 6.8, 2.2); st.position.set(X0, 4.1, -3.8); scene.add(st);
  const posta = (d, titulo, sub) => [-1, 1].forEach(sg => { pbox(null, 0.2, 3.4, 0.2, '#a9855c', X0 + sg * 6.9, 1.7, -d); const b = makeBoard(titulo, sub, 2.7, 1.0); b.position.set(X0 + sg * 6.5, 3.5, -d + 0.25); scene.add(b); });
  posta(12, 'Analógico anda', '✕ pula'); posta(19, 'Notas musicais', 'Pegue todas!');
  posta(24, 'Redes baixas', 'Pule por cima!'); posta(82, 'Bolas de vôlei', 'Passe quando sobem');
  posta(132, 'Discos de vinil', 'Eles giram!'); posta(188, 'Mais discos!', 'Pule por cima!');
  posta(BON.len - 4, 'Quase lá!', 'Falta pouco');
  const linha = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 1.3), new THREE.MeshBasicMaterial({ map: chegadaTex(), fog: false }));
  linha.rotation.x = -Math.PI / 2; linha.position.set(X0, 0.03, -BON.len); scene.add(linha);
  for (let i = n0; i < scene.children.length; i++) scene.children[i].traverse(o => { o.castShadow = false; });   // só enfeita: sem sombra (fps)
  bonus.show = { luzes, woofers, bolaEsp };
}

/* obstáculos da quadra: andam com o relógio da fase (bonus.clock) e só empurram a Sofia um pouco */
function sofiaBump(nx, nz) {
  if (sof.invul > 0) return;
  let l = Math.hypot(nx, nz); if (l < 0.01) { nx = 0; nz = 1; l = 1; }
  nx /= l; nz /= l; if (nz < 0.35) nz = 0.35;                           // sempre empurra um pouco para trás
  const m = Math.hypot(nx, nz); nx /= m; nz /= m;
  sof.vx = nx * 6.2; sof.vz = nz * 6.2; sof.vy = 3; sof.ground = false; sof.jumped = false;
  sof.stun = 0.28; sof.invul = 0.8; sof.wob = 0.5; bonus.bumps++;
  sfx.bump(); shake = Math.max(shake, 1.1); rumbleAll(0.35, 0.3, 120);
}
const redeGeo = { poste: [], rede: [], faixa: [] };
function sRede(d, x, w) {                                                  // rede de vôlei baixa (só pular por cima); todas as redes viram 3 malhas no fim
  w = w || 2.4; const h = 0.95, dp = 0.7, z = -d, hx = BON.x0 + x;
  [-1, 1].forEach(sg => redeGeo.poste.push(new THREE.CylinderGeometry(0.07, 0.07, 1.35, 8).translate(hx + sg * w / 2, 0.675, z)));
  const rede = new THREE.PlaneGeometry(w - 0.1, 0.78).translate(hx, 0.5, z), uv = rede.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w - 0.1) / 0.3, uv.getY(i) * 0.78 / 0.3);   // quadradinhos de 30 cm
  redeGeo.rede.push(rede);
  redeGeo.faixa.push(new THREE.BoxGeometry(w - 0.1, 0.1, 0.06).translate(hx, 0.9, z), new THREE.BoxGeometry(w - 0.1, 0.05, 0.05).translate(hx, 0.12, z));
  const h_ = { type: 'rede', z, x: hx, rad: w / 2 + 0.4, reset() {}, upd() {
    const dx = sof.x - hx, dz = sof.z - z, ox = w / 2 + 0.38 - Math.abs(dx), oz = dp / 2 + 0.38 - Math.abs(dz);
    if (sof.y < h - 0.05 && ox > 0 && oz > 0) { if (oz < ox) sofiaBump(0, dz >= 0 ? 1 : -0.2); else sofiaBump(dx, 0.4); }
  } };
  bonus.hz.push(h_); return h_;
}
function flushRedes() {
  const junta = (geos, mat) => { if (!geos.length) return; const m = new THREE.Mesh(BufferGeometryUtils.mergeBufferGeometries(geos), mat); m.castShadow = true; scene.add(m); geos.forEach(g => g.dispose()); geos.length = 0; };
  junta(redeGeo.poste, lam('#e8e8ee')); junta(redeGeo.faixa, lam('#ffffff'));
  junta(redeGeo.rede, new THREE.MeshBasicMaterial({ map: redeTex(), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide }));
}
let VOLEI_TEX = null;
function sBola(d, x, ph, amp) {                                            // bola de vôlei quicando (a sombra no chão avisa onde cai)
  VOLEI_TEX = VOLEI_TEX || voleiTex(); const z = -d, ALT = 2.0;
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.75, 20, 14), new THREE.MeshLambertMaterial({ map: VOLEI_TEX })); m.castShadow = true; scene.add(m);
  const dec = new THREE.Mesh(new THREE.CircleGeometry(0.9, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false, fog: false }));
  dec.rotation.x = -Math.PI / 2; scene.add(dec);
  const h = { type: 'bola', z, x: BON.x0 + x, rad: 1.1, reset() { h.upd(); }, upd() {
    const u = (bonus.clock * 0.6 + ph) % 1, y = 0.75 + 4 * ALT * u * (1 - u);
    h.x = BON.x0 + x + amp * Math.sin(bonus.clock * 0.7 + ph * 6.28);
    const sq = u < 0.07 || u > 0.93 ? 0.86 : 1; m.position.set(h.x, y - (1 - sq) * 0.75, z); m.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq)); m.rotation.y += 0.05; m.rotation.x = u * 6;
    dec.position.set(h.x, 0.04, z); const s = 1.1 - (y - 0.75) / (ALT * 1.6); dec.scale.set(s, s, s); dec.material.opacity = 0.12 + 0.25 * s;
    if (Math.hypot(sof.x - h.x, sof.z - z) < 1.1 && y - 0.75 < sof.y + 1.3 && y + 0.75 > sof.y + 0.1) sofiaBump(sof.x - h.x, sof.z - z);
  } };
  bonus.hz.push(h); return h;
}
function sDisco(d, x, amp, sp, ph, label) {                                // disco de vinil girando e deslizando de um lado ao outro: é só pular por cima
  const z = -d, R = 1.3, g = new THREE.Group(), giro = new THREE.Group(); scene.add(g); g.add(giro);
  const prato = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.12, 32), [lam('#0d0d12'), new THREE.MeshLambertMaterial({ map: discoTex(label) }), lam('#0d0d12')]); prato.position.y = 0.1; prato.castShadow = true; giro.add(prato);
  mesh3(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 8), '#d4af37', 0, 0.22, 0, giro);
  const h = { type: 'disco', z, x: BON.x0 + x, rad: 1.4, reset() { h.upd(); }, upd() {
    h.x = BON.x0 + x + amp * Math.sin(bonus.clock * sp + ph);
    g.position.set(h.x, 0, z); giro.rotation.y = bonus.clock * 5 + ph; g.rotation.z = 0.04 * Math.sin(bonus.clock * 4 + ph);
    if (Math.hypot(sof.x - h.x, sof.z - z) < R - 0.05 && sof.y < 0.38) sofiaBump(sof.x - h.x, sof.z - z);
  } };
  bonus.hz.push(h); return h;
}
function sofiaHazards() {
  // redes baixas (em fileiras com vãos), bolas de vôlei quicando e discos de vinil girando: do mais simples ao mais cheio
  sRede(32, -2.8, 2.0); sRede(32, 2.8, 2.0);
  sRede(46, -3.4, 2.2); sRede(46, 0, 2.2); sRede(46, 3.4, 2.2);
  sRede(60, -3.6, 1.8); sRede(60, -1.2, 1.8); sRede(60, 1.2, 1.8); sRede(60, 3.6, 1.8);
  sRede(74, -2.4, 2.4); sRede(74, 2.4, 2.4);
  sBola(92, -2.0, 0.0, 1.2); sBola(100, 2.2, 0.4, 1.2);
  sBola(112, -3.0, 0.0, 1.0); sBola(112, 1.0, 0.5, 1.0);
  sBola(124, -3.0, 0.0, 0.8); sBola(124, 0, 0.33, 0.8); sBola(124, 3.0, 0.66, 0.8);
  sDisco(140, 0, 2.6, 1.3, 0, '#ff5fa2');
  sDisco(152, -2.4, 1.6, 1.5, 0, '#ffd23f'); sDisco(152, 2.4, 1.6, 1.5, Math.PI, '#3ddcff');
  sDisco(166, 0, 3.0, 1.6, 1, '#a45ee0');
  sDisco(178, -2.0, 1.8, 1.7, 0, '#ff8a3d'); sDisco(178, 2.0, 1.8, 1.7, Math.PI, '#3ddc97');
  sDisco(194, 0, 2.8, 1.2, 0, '#ff5fa2');
  sDisco(204, -2.0, 1.9, 1.5, 0, '#3ddcff'); sDisco(204, 2.0, 1.9, 1.5, Math.PI, '#ffd23f');
  sDisco(214, 0, 3.0, 1.4, 1, '#a45ee0'); sBola(214, -3.0, 0.2, 0.8);
  sDisco(226, -2.4, 1.6, 1.6, 0, '#3ddc97'); sDisco(226, 2.4, 1.6, 1.6, Math.PI, '#ff8a3d');
  sRede(240, -3.6, 1.8); sRede(240, -1.2, 1.8); sRede(240, 1.2, 1.8); sRede(240, 3.6, 1.8);
  flushRedes();
}
/* notas musicais para coletar: uma fila ondulada pelo meio da quadra e arcos altos sobre as redes e os discos (a ponta do arco só pulando) */
const NOTA_COR = ['#ff3cac', '#3ddcff', '#ffd23f', '#a45ee0', '#3ddc97'];
function sofiaNotas() {
  const lista = [], linhas = [32, 46, 60, 74, 92, 100, 112, 124, 140, 152, 166, 178, 194, 204, 214, 226, 240];
  for (let d = 12; d <= 252; d += 9) if (!linhas.some(p => Math.abs(p - d) < 2.4)) lista.push([d, 2.8 * Math.sin(d * 0.07), 1.25]);
  for (const d of [46, 74, 124, 152, 178, 204, 226, 240]) lista.push([d + 1.7, 0, 2.1], [d, 0, 3.0], [d - 1.7, 0, 2.1]);
  const geos = [notaGeo(false), notaGeo(true)];
  lista.forEach(([d, x, y], k) => {
    const cor = NOTA_COR[k % NOTA_COR.length];
    const m = new THREE.Mesh(geos[k % 2], new THREE.MeshLambertMaterial({ color: new THREE.Color(cor), emissive: new THREE.Color(cor).multiplyScalar(0.4) }));
    const g = new THREE.Group(); g.add(m); m.scale.set(0.5, 0.5, 0.5); m.position.set(k % 2 ? -0.5 : -0.25, -0.5, 0); scene.add(g);
    bonus.notes.push({ g, x: BON.x0 + x, y, z: -d, got: false, pop: 0, ph: k * 0.7 });
  });
}

/* a Sofia: 11 anos, uniforme de vôlei, joelheiras, rabo de cavalo e fone no pescoço */
function buildSofia() {
  if (PERSONAGENS_LIGADOS) {
    const rig = criaGente('sofia'); if (!PERSONAGENS_NOVOS) rig.g.scale.set(0.84, 0.84, 0.84); rig.g.visible = false; scene.add(rig.g);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.66, 28), new THREE.MeshBasicMaterial({ color: new THREE.Color('#e84393'), transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
    ring.rotation.x = -Math.PI / 2; ring.renderOrder = 5; ring.visible = false; scene.add(ring);
    bonus.char = Object.assign(rig, { ring }); return;
  }
  const g = new THREE.Group(), skin = lam('#ffd2ac'), cabelo = lam('#4a2a12'), camisa = lam('#13b5a6'), calcao = lam('#1b2a5e'), branco = lam('#ffffff'), preto = lam('#1b1b2f');
  const add = (m, x, y, z, p) => { m.position.set(x, y, z); m.castShadow = true; (p || g).add(m); return m; };
  const S = (r, w, h) => new THREE.SphereGeometry(r, w || 18, h || 14);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.36, 0.3, 20), calcao), 0, 0.64, 0);                    // calção com friso amarelo
  add(new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.03, 6, 20), lam('#ffd23f')), 0, 0.5, 0).rotation.x = Math.PI / 2;
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.31, 0.46, 20), camisa), 0, 1.0, 0);                     // camisa do time, com gola e número nas costas
  add(new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.03, 6, 20), branco), 0, 1.24, 0).rotation.x = Math.PI / 2;
  const num = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.MeshBasicMaterial({ map: numeroTex(), transparent: true, fog: false })); num.position.set(0, 1.02, -0.305); num.rotation.y = Math.PI; g.add(num);
  add(new THREE.Mesh(S(0.36, 24, 18), skin), 0, 1.38, 0);                                                      // cabeça
  add(new THREE.Mesh(new THREE.SphereGeometry(0.385, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), cabelo), 0, 1.42, -0.04);   // cabelo
  add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.1), cabelo), 0, 1.58, 0.28);                           // franja
  const eg = S(0.055, 10, 8), em = lam('#1b1b2f');
  add(new THREE.Mesh(eg, em), -0.13, 1.38, 0.33); add(new THREE.Mesh(eg, em), 0.13, 1.38, 0.33);
  add(new THREE.Mesh(S(0.05, 8, 6), lam('#f0a77c')), 0, 1.3, 0.36);
  add(new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.016, 6, 10, Math.PI), lam('#c24a4a')), 0, 1.24, 0.34).rotation.z = Math.PI;   // sorriso
  [-1, 1].forEach(s => add(new THREE.Mesh(S(0.06, 8, 6), lam('#ff9fb8')), s * 0.24, 1.28, 0.28));             // bochechas
  const tail = new THREE.Group(); tail.position.set(0, 1.58, -0.3); g.add(tail);                               // rabo de cavalo alto, preso por uma liga rosa
  add(new THREE.Mesh(S(0.085, 10, 8), lam('#ff5fa2')), 0, 0, 0, tail);
  add(new THREE.Mesh(S(0.15, 12, 10), cabelo), 0, -0.22, -0.07, tail).scale.set(1, 1.9, 1);
  add(new THREE.Mesh(S(0.1, 10, 8), cabelo), 0, -0.55, -0.1, tail).scale.set(1, 1.6, 1);
  add(new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.045, 8, 24), preto), 0, 1.07, 0).rotation.x = Math.PI / 2;      // fone no pescoço: arco e as duas conchas
  [-1, 1].forEach(s => { add(new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.1, 14), lam('#ff5fa2')), s * 0.33, 1.02, 0.12).rotation.z = Math.PI / 2; add(new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.12, 12), preto), s * 0.345, 1.02, 0.12).rotation.z = Math.PI / 2; });
  const mkArm = sx => {
    const a = new THREE.Group(); a.position.set(sx * 0.34, 1.12, 0);
    add(new THREE.Mesh(S(0.12, 12, 10), camisa), 0, -0.14, 0, a); add(new THREE.Mesh(S(0.1, 12, 10), skin), 0, -0.36, 0, a);
    g.add(a); return a;
  };
  const armL = mkArm(-1), armR = mkArm(1);
  const mkLeg = sx => {                                                                                      // perna: coxa, joelheira preta, meia e tênis branco
    const l = new THREE.Group(); l.position.set(sx * 0.13, 0.52, 0);
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.075, 0.3, 10), skin), 0, -0.15, 0, l);
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.17, 12), preto), 0, -0.3, 0.01, l);
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.17, 10), branco), 0, -0.42, 0, l);
    add(new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.09, 0.31), branco), 0, -0.5, 0.05, l); add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.03, 0.32), lam('#ff5fa2')), 0, -0.545, 0.05, l);
    g.add(l); return l;
  };
  const legL = mkLeg(-1), legR = mkLeg(1);
  const lab = makeLabel(SOFIA.nome, '#e84393', 1.7, 0.43); lab.position.y = 2.2; g.add(lab);
  g.scale.set(0.92, 0.92, 0.92); g.visible = false; scene.add(g);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.66, 28), new THREE.MeshBasicMaterial({ color: new THREE.Color('#e84393'), transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
  ring.rotation.x = -Math.PI / 2; ring.renderOrder = 5; ring.visible = false; scene.add(ring);
  bonus.char = { g, armL, armR, legL, legR, tail, ring };
}

/* o último bloco (cópia do bloco do mundo principal) preso por 8 balões; as cortadas são bolas de vôlei que voam até eles */
function sofiaFinale() {
  const X0 = BON.x0, pal = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 7.5, 0.2, 40), lam('#2f7fd6'));
  pal.position.set(X0, 0.1, BON.zb + 1); pal.receiveShadow = true; scene.add(pal);
  const anel = new THREE.Mesh(new THREE.TorusGeometry(7.5, 0.22, 8, 48), lam('#ffffff')); anel.rotation.x = Math.PI / 2; anel.position.set(X0, 0.2, BON.zb + 1); scene.add(anel);
  const blk = CHAVES_LIGADAS ? new THREE.Mesh(eggGeo(EGG_Y0, EGG_Y1, 26), eggMat()) : new THREE.Mesh(new THREE.BoxGeometry(BS, BS, BS), blockMats(TEX.locked, '#000000'));
  blk.scale.set(1.8, 1.8, 1.8); blk.position.set(X0, 0.2 + BS * 0.9, BON.zb); blk.castShadow = true; scene.add(blk); bonus.blk = blk;
  for (let k = 0; k < BON.n; k++) {
    const g = new THREE.Group(), col = BCOL[k % BCOL.length];
    mesh3(new THREE.SphereGeometry(0.95, 16, 12), col, 0, 0, 0, g).scale.y = 1.2;
    mesh3(new THREE.ConeGeometry(0.16, 0.3, 8), col, 0, -1.2, 0, g).rotation.x = Math.PI;
    g.visible = false; scene.add(g);
    const str = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 4), lam('#ffffff')); str.visible = false; scene.add(str);
    bonus.balloons.push({ g, str, col, k, popped: false, fly: 0 });
  }
  VOLEI_TEX = VOLEI_TEX || voleiTex();
  for (let k = 0; k < 3; k++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.4, 14, 10), new THREE.MeshLambertMaterial({ map: VOLEI_TEX })); m.visible = false; m.castShadow = false; scene.add(m);
    bonus.balls.push({ m, on: false, t: 0, d: 0.3, k: 0, from: new THREE.Vector3(), to: new THREE.Vector3() });
  }
}
function buildBonus() {
  if (!BONUS_LIGADO) return;
  sofiaWorld(); sofiaHazards(); sofiaNotas(); buildSofia(); sofiaFinale();
}

/* entrada da Sofia: analógico esquerdo (ou direcional) anda, ✕ pula; vale qualquer controle ligado. O teclado também serve (setas/WASD + Espaço/Enter). */
function sofiaInput() {
  const o = { ax: 0, ay: 0, jump: false, edge: false, act: false };
  const gp = navigator.getGamepads ? navigator.getGamepads() : [];
  let best = 0;
  for (const pad of gp) {
    if (!pad || !pad.connected) continue;
    const b = i => !!(pad.buttons[i] && pad.buttons[i].pressed);
    let ax = pad.axes[0] || 0, ay = pad.axes[1] || 0; const m = Math.hypot(ax, ay);
    if (m < 0.22) { ax = 0; ay = 0; } else { const k = Math.min(1, ((m - 0.22) / 0.78) * 1.15); ax = ax / m * k; ay = ay / m * k; }
    if (b(14)) ax = -1; if (b(15)) ax = 1; if (b(12)) ay = -1; if (b(13)) ay = 1;
    if (Math.hypot(ax, ay) > best) { best = Math.hypot(ax, ay); o.ax = ax; o.ay = ay; }
    const d = b(0), k = 'p' + pad.index;
    if (d) o.jump = true; if (d && !bonus.prev[k]) o.edge = true; bonus.prev[k] = d;
    if (pad.buttons.some(x => x && x.pressed)) o.act = true;
  }
  const kb = c => keys.has(c);
  const kx = (kb('KeyD') || kb('ArrowRight') ? 1 : 0) - (kb('KeyA') || kb('ArrowLeft') ? 1 : 0), ky = (kb('KeyS') || kb('ArrowDown') ? 1 : 0) - (kb('KeyW') || kb('ArrowUp') ? 1 : 0);
  if (kx || ky) { o.ax = kx; o.ay = ky; }
  for (const c of ['Space', 'Enter']) { const d = kb(c); if (d) o.jump = true; if (d && !bonus.prev[c]) o.edge = true; bonus.prev[c] = d; }
  if (o.ax || o.ay || o.jump || kb('KeyE') || kb('ShiftRight')) o.act = true;
  return o;
}
function sofiaThreat() {                               // tem algo vindo na frente dela, perto o bastante para pular agora?
  for (const h of bonus.hz) {
    const ahead = sof.z - h.z;
    if (ahead > 0.3 && ahead < 2.5 && Math.abs(h.x - sof.x) < h.rad + 0.7) return true;
  }
  return false;
}
function bonusStart() {
  bonus.on = true; bonus.fin = false; bonus.ph = 'run'; bonus.t = 0; bonus.clock = 0; bonus.idle = 0; bonus.auto = false; bonus.popped = 0; bonus.bursts = 0; bonus.autoT = 0; bonus.endT = 0; bonus.bumps = 0; bonus.jumps = 0; bonus.prog = 0; bonus.got = 0;
  bonus.balloons.forEach(b => { b.popped = false; b.fly = 0; });
  bonus.balls.forEach(q => { q.on = false; q.m.visible = false; });
  bonus.notes.forEach(n => { n.got = false; n.pop = 0; n.g.visible = true; });
  bonus.order = bonus.balloons.map((_, i) => i); for (let i = bonus.order.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0, t = bonus.order[i]; bonus.order[i] = bonus.order[j]; bonus.order[j] = t; }
  bonus.prev = {}; sofiaInput();                        // anota o que já está apertado, para não pular nem estourar sem querer
  Object.assign(sof, { x: BON.x0, y: 0, z: 1.5, vx: 0, vy: 0, vz: 0, ground: true, coyote: 0, jbuf: 0, jumped: false, stun: 0, invul: 0, face: Math.PI, anim: 0, wob: 0, hop: 0 });
  bonus.hz.forEach(h => h.reset());
  blkEstado(false); if (bonus.blk) bonus.blk.position.y = 0.2 + BS * 0.9;
  const zp = blocks[5].z + 4.5;                         // quando voltarem, os dois já estão perto do último bloco
  players.forEach((p, i) => { p.x = i ? 3 : -3; p.z = zp; p.y = 0.4; p.vx = p.vy = p.vz = 0; p.px = p.x; p.pz = p.z; p.ground = null; p.stun = 0; p.invul = 0; p.safe = { x: p.x, y: 0, z: zp }; });
  snapCamera(); flash = 0.6; sfx.open(); aviso('Agora é a vez da ' + SOFIA.nome + ', a irmã mais velha!', 3.4);
  musicStart();
}
function popNext() {                                     // a cortada: a bola sai da mão da Sofia e voa até o balão, que estoura quando ela chega (a conta já vale na hora)
  const k = bonus.order.find(i => !bonus.balloons[i].popped); if (k === undefined) return;
  const b = bonus.balloons[k]; b.popped = true; b.fly = 0.3; bonus.popped++;
  const q = bonus.balls.find(o => !o.on) || bonus.balls[0];
  q.on = true; q.t = 0; q.d = 0.3; q.k = k; q.from.set(sof.x, sof.y + 2.3, sof.z - 0.2); q.to.copy(b.g.position); q.m.visible = true; q.m.position.copy(q.from);
  sfx.spike(); rumbleAll(0.25, 0.4, 90);
}
function burstBalloon(k) {
  const b = bonus.balloons[k]; b.fly = 0; b.g.visible = b.str.visible = false; bonus.bursts++;
  const { x, y, z } = b.g.position, cols = [b.col, '#ffffff', '#ffe066'];
  for (let j = 0; j < 36; j++) {
    const a = Math.random() * 6.283, e = Math.random() * 3.14 - 1.57, sp = 3 + Math.random() * 5;
    emit(x, y, z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 2, Math.sin(a) * Math.cos(e) * sp, cols[j % 3], 0.9, 1.3 + Math.random() * 0.8, 6);
  }
  sfx.pop(); rumbleAll(0.3, 0.6, 110);
  if (bonus.bursts >= BON.n) {
    bonus.fin = true; bonus.endT = 2.0; sfx.open(); sfx.fanfare();
    blkEstado(true); if (bonus.blk) sparkle(bonus.blk.position.x, bonus.blk.position.y, bonus.blk.position.z, 50);
    if (CHAVES_LIGADAS) darChave(2, 'A Sofia ganhou a chave!'); else aviso('O último bloco foi liberado!', 2.4);
  }
}
function bonusFinish() {
  bonus.on = false; bonus.fin = false; bonus.ph = 'off'; bonus.done = true; bonus.pending = false;
  bonus.balloons.forEach(b => { b.popped = true; b.fly = 0; b.g.visible = b.str.visible = false; });
  bonus.balls.forEach(q => { q.on = false; q.m.visible = false; });
  if (bonus.char) { bonus.char.g.visible = false; bonus.char.ring.visible = false; }
  musicStop(); snapCamera(); flash = 0.7; sfx.fanfare();
  if (CHAVES_LIGADAS) { ovoStart(); return; }                                   // com as chaves: a câmera vai ao ovo
  say('Papai e Mamãe voltaram! Agora o último bloco!', 3);
}
function bonusSkip() {                                   // ensaio (N) e atalho de emergência
  if (bonus.pending) { bonus.pending = false; bonus.done = true; if (CHAVES_LIGADAS) ovoStart(); return; }
  if (bonus.on) bonusFinish();
}
function coletaNotas() {                                 // tocou numa nota (na altura do corpo): coleta; é só um bônus, ninguém perde por não pegar
  for (const n of bonus.notes) {
    if (n.got || Math.abs(sof.z - n.z) > 1.0 || Math.abs(sof.x - n.x) > 1.15 || Math.abs(n.y - (sof.y + 1.0)) > 1.15) continue;
    n.got = true; n.pop = 0.35; bonus.got++; sfx.nota(bonus.got); sparkle(n.x, n.y, n.z, 8);
  }
}
function sofiaStep(dt) {
  const s = sof, I = sofiaInput(), fase = bonus.ph;
  if (I.act) bonus.idle = 0; else bonus.idle += dt;
  bonus.auto = bonus.idle >= BON.idle;
  let mx = I.ax, mz = I.ay, jump = I.edge, hold = I.jump;
  const carry = fase === 'run' && bonus.t > BON.cap;     // rede de segurança: passou de 1 minuto, ela é levada até o fim
  if (fase === 'run' && (bonus.auto || carry)) {
    mx = clamp((BON.x0 - s.x) * 0.7, -1, 1); mz = -(carry ? 1.6 : BON.auto / BON.run);
    hold = true;                                         // o piloto automático sempre faz o pulo inteiro
    if (s.ground && !carry && sofiaThreat()) jump = true;
  } else if (fase !== 'run') {                           // 'walk' e 'pop': vai sozinha até o bloco
    const dx = BON.x0 - s.x, dz = BON.stand - s.z, l = Math.hypot(dx, dz);
    mx = l > 0.25 ? dx / l * 0.8 : 0; mz = l > 0.25 ? dz / l * 0.8 : 0; jump = false; hold = false;
    if (fase === 'walk' && l <= 0.3) { bonus.ph = 'pop'; bonus.autoT = 1.0; }
  }
  const stunned = s.stun > 0; if (stunned) s.stun -= dt;
  if (s.invul > 0) s.invul -= dt; if (s.wob > 0) s.wob -= dt;
  const len = Math.hypot(mx, mz); if (len > 1) { mx /= len; mz /= len; }
  const spd = carry ? BON.run * 1.7 : BON.run;
  if (!stunned) { const k = 1 - Math.exp(-(s.ground ? 16 : 6) * dt); s.vx += (mx * spd - s.vx) * k; s.vz += (mz * spd - s.vz) * k; }
  else { const f = Math.exp(-5 * dt); s.vx *= f; s.vz *= f; }
  if (jump && !stunned && fase === 'run') s.jbuf = 0.13; else s.jbuf = Math.max(0, s.jbuf - dt);
  s.coyote = s.ground ? 0.1 : Math.max(0, s.coyote - dt);
  if (s.jbuf > 0 && s.coyote > 0 && !stunned) { s.vy = JUMP; s.jbuf = 0; s.coyote = 0; s.ground = false; s.jumped = true; sfx.jump(); dust(s); bonus.jumps++; }
  if (!hold && s.vy > 3.5 && s.jumped && !stunned) s.vy = 3.5;
  s.vy = Math.max(-26, s.vy - GRAV * dt);
  s.x = clamp(s.x + s.vx * dt, BON.x0 - BON.hw, BON.x0 + BON.hw); s.z = Math.min(s.z + s.vz * dt, 3);   // sem buracos: o chão é contínuo
  s.y += s.vy * dt;
  if (s.y <= 0) { if (!s.ground && s.vy < -7) { sfx.land(); dust(s); } s.y = 0; s.vy = 0; s.ground = true; s.jumped = false; } else s.ground = false;
  bonus.prog = clamp(-s.z / BON.len, 0, 1);
  if (fase === 'run') {
    if (!carry) bonus.hz.forEach(h => h.upd());
    coletaNotas();
    if (s.z <= -BON.len) { bonus.ph = 'walk'; sfx.letter(2); sparkle(s.x, 1.5, s.z, 40); aviso('Chegou! Hora das cortadas!', 2.2); }
  } else if (fase === 'pop' && !bonus.fin) {
    if (s.hop > 0) s.hop -= dt;
    if (I.edge) { popNext(); s.hop = 0.35; if (s.ground) { s.vy = 5.5; s.ground = false; } }
    else if (bonus.auto) { bonus.autoT -= dt; if (bonus.autoT <= 0) { popNext(); s.hop = 0.35; if (s.ground) { s.vy = 5.5; s.ground = false; } bonus.autoT = 0.6; } }
  }
}
function bonusUpdate(dt) {
  if (bonus.pending) { bonus.t -= dt; if (bonus.t <= 0) { bonus.pending = false; bonusStart(); } return; }
  if (!bonus.on) return;
  bonus.t += dt;
  if (bonus.ph === 'run') bonus.clock += dt;
  musicTick();
  for (const q of bonus.balls) if (q.on) {                // as bolas das cortadas voam até o balão
    q.t += dt; const u = Math.min(1, q.t / q.d), b = bonus.balloons[q.k]; q.to.copy(b.g.position);
    q.m.position.lerpVectors(q.from, q.to, u); q.m.rotation.x += 0.5; q.m.rotation.z += 0.3;
    if (u >= 1) { q.on = false; q.m.visible = false; burstBalloon(q.k); }
  }
  if (bonus.fin) { bonus.endT -= dt; if (bonus.endT <= 0) { bonusFinish(); return; } }
  sofiaStep(dt);
}
function bonusHint() {
  if (bonus.fin) return CHAVES_LIGADAS ? 'Os balões estouraram! A Sofia ganhou a chave dourada.' : 'O último bloco foi liberado!';
  if (bonus.ph === 'walk') return 'Chegou! Agora é só dar as cortadas nos balões.';
  if (bonus.ph === 'pop') return SOFIA.nome + ': aperte ✕ para dar uma cortada e estourar os balões! (' + bonus.popped + '/' + BON.n + ')';
  if (bonus.auto) return SOFIA.nome + ' segue sozinha! Mexa o analógico para assumir.';
  return SOFIA.nome + ': analógico anda, ✕ pula. Pegue as notas ♪! Bater só empurra um pouco.';
}
function bonusFrame(dt) {                                // Sofia, palco, luzes, notas e balões (só desenho; a lógica está em bonusUpdate)
  const c = bonus.char; if (!c) return;
  const s = sof, g = c.g, on = bonus.on, beat = musicBeat(), kick = Math.pow(1 - (beat % 1), 4), vis = on || ovo.sofia;
  if (c.roupa) c.roupa(on ? 'esporte' : 'festa');                          // uniforme de vôlei só na fase dela; depois, a roupa da festa
  g.visible = vis && !(s.invul > 0 && Math.floor(T * 14) % 2); c.ring.visible = on;
  if (vis) {
    g.position.set(s.x, s.y, s.z);
    const sp = Math.hypot(s.vx, s.vz);
    if (bonus.ph === 'pop' || bonus.fin || (ovo.sofia && Math.hypot(s.vx, s.vz) < 0.8)) { let d = Math.PI - g.rotation.y; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; g.rotation.y += d * Math.min(1, 8 * dt); }
    else if (sp > 0.8 && s.stun <= 0) {
      const ty = Math.atan2(s.vx, s.vz); let d = ty - g.rotation.y;
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      g.rotation.y += d * Math.min(1, 14 * dt);
    }
    s.anim += sp * dt * 1.7;
    const air = !s.ground, sw = air ? 0.5 : Math.sin(s.anim * 2.6) * Math.min(1, sp / 4);
    if (PERSONAGENS_LIGADOS) {
      poseHuman(c, { ph: s.anim * 2.6, sp, air, vy: s.vy, hold: false, cel: ovo.sofia && state === 'reveal' && revealed, t: T });
      if (bonus.ph === 'pop' || bonus.fin) {                                                               // cortada: braço esquerdo levanta a bola, o direito desce batendo
        const bat = s.hop > 0 ? (1 - s.hop / 0.35) : 0;
        c.shoL.rotation.x = -2.8; c.elbL.rotation.x = -0.2; c.shoL.rotation.z = 0.12; c.shoR.rotation.z = -0.12;
        c.shoR.rotation.x = s.hop > 0 ? -3.0 + bat * 2.5 : -2.9; c.elbR.rotation.x = s.hop > 0 ? -0.1 - bat * 0.9 : -0.3; c.torso.rotation.x = s.hop > 0 ? 0.05 + bat * 0.3 : -0.05;
      }
    } else {
      c.legL.rotation.x = air ? -0.7 : sw * 0.9; c.legR.rotation.x = air ? 0.35 : -sw * 0.9;
      c.armL.rotation.x = air ? -2.4 : -sw * 0.9; c.armR.rotation.x = air ? -2.4 : sw * 0.9;
      if (bonus.ph === 'pop' || bonus.fin) {                                                               // cortada: braço esquerdo levanta a bola, o direito desce batendo
        c.armL.rotation.x = -2.8; c.armR.rotation.x = s.hop > 0 ? -3.0 + (1 - s.hop / 0.35) * 2.5 : -2.9;
      }
      c.tail.rotation.x = 0.3 + Math.min(0.7, sp * 0.06) + sw * 0.18 + (air ? 0.35 : 0); c.tail.rotation.z = Math.sin(T * 7) * 0.08 * Math.min(1, sp / 3);   // o rabo de cavalo balança
    }
    const st = clamp(s.vy * 0.012, -0.1, 0.12), k = PERSONAGENS_LIGADOS ? (PERSONAGENS_NOVOS ? 1 : 0.84) : 0.92;
    g.scale.set(k * (1 - st * 0.6), k * (1 + st), k * (1 - st * 0.6));
    g.rotation.z = s.wob > 0 ? Math.sin(s.wob * 30) * 0.25 * Math.min(1, s.wob * 3) : 0;                  // balança ao bater num obstáculo
    if (!PERSONAGENS_LIGADOS) g.position.y += air ? 0 : Math.abs(Math.sin(s.anim * 2.6)) * 0.05 * Math.min(1, sp / 4);
    if (ovo.sofia) ovoPoseSofia(c, s, dt);
    c.ring.position.set(s.x, 0.04, s.z); const rk = clamp(1 - s.y * 0.08, 0.55, 1); c.ring.scale.set(rk, rk, rk);
  }
  const sh = bonus.show;
  if (sh) {
    sh.luzes.forEach(l => { l.piv.rotation.z = l.sg * (0.3 + Math.sin(T * 0.9 + l.ph) * 0.35); l.piv.rotation.x = Math.cos(T * 0.7 + l.ph) * (l.palco ? 0.5 : 0.25); });
    sh.woofers.forEach(w => { const e = 1 + 0.16 * kick; w.scale.set(e, e, 1 + 0.5 * kick); });
    sh.bolaEsp.rotation.y = T * 0.6;
  }
  bonus.notes.forEach(n => {                             // as notas giram e balançam; ao coletar, sobem e somem
    if (n.got) { if (n.pop > 0) { n.pop -= dt; n.g.position.set(n.x, n.y + (0.35 - n.pop) * 3, n.z); n.g.scale.setScalar(Math.max(0.01, n.pop / 0.35)); } else n.g.visible = false; return; }
    n.g.visible = on; n.g.scale.setScalar(1); n.g.position.set(n.x, n.y + Math.sin(T * 2.4 + n.ph) * 0.12, n.z); n.g.rotation.y = T * 2.2 + n.ph;
  });
  const blk = bonus.blk;
  bonus.balloons.forEach(b => {
    if (!on || (b.popped && b.fly <= 0) || !blk) { b.g.visible = false; b.str.visible = false; return; }
    if (b.fly > 0) b.fly -= dt;
    const a = b.k * (Math.PI * 2 / BON.n) + 0.3 + Math.sin(T * 0.4 + b.k) * 0.12, r = 4.4 + (b.k % 2) * 1.6;
    const x = blk.position.x + Math.cos(a) * r, y = blk.position.y + 3.0 + (b.k % 3) * 1.0 + Math.sin(T * 1.3 + b.k * 1.7) * 0.35, z = blk.position.z + Math.sin(a) * r * 0.6;
    b.g.position.set(x, y, z); b.g.visible = true;
    bV1.set(blk.position.x, blk.position.y + BS * 0.9 - 0.1, blk.position.z); bV2.set(x, y - 1.2, z); bV3.subVectors(bV2, bV1);
    const len = bV3.length(); b.str.position.copy(bV1).addScaledVector(bV3, 0.5); b.str.scale.set(1, len, 1);
    b.str.quaternion.setFromUnitVectors(V_UP, bV3.normalize()); b.str.visible = true;
  });
}
function uiSofia() {
  const on = bonus.on;
  $('sprog').classList.toggle('on', on);
  if (on) { $('sprogf').style.width = Math.round(bonus.prog * 100) + '%'; setText($('snotas'), '♪ ' + bonus.got + '/' + bonus.notes.length); }
}

/* ---------- 3) TRÊS CHAVES E O OVO DOURADO (CHAVES_LIGADAS) ----------
   "Jogadores prontos? Três chaves abrem o ovo dourado." O Papai ganha a chave no fim da pista dele, a Mamãe no fim da dela e a Sofia
   no fim da fase dela. O ovo dourado ocupa o lugar do último bloco (mesma colisão e mesma mecânica de quebra do selo).
   Ordem no ovo: (a) a câmera vai ao ovo e a Sofia aperta ✕ (qualquer controle) para colocar a chave dela; (b) "Devolva o controle ao papai
   e à mamãe"; (c) o Papai e a Mamãe apertam ✕, cada um no seu controle; (d) os dois quebram o selo como antes (pulo juntos + segurar ○),
   o ovo racha e sai o O ou o A. Em (a) e (c), sem ninguém apertar por 15 s a chave entra sozinha.
   Antes da revelação não há azul nem rosa no ovo nem nas chaves: ouro (Sofia), cobre (Papai) e prata (Mamãe). */
const OVO_T = 15;                                                      // segundos sem apertar: a chave entra sozinha
const ABERTURA = 'Jogadores prontos? Três chaves abrem o ovo dourado.';
const CHAVE_COR = ['#ff9a3c', '#f4f1e4', '#ffd23f'];                  // cobre (Papai), prata (Mamãe) e ouro (Sofia)
const CHAVE_NOME = ['PAPAI', 'MAMÃE', 'SOFIA'];
const EGG_Y0 = -0.8, EGG_Y1 = 1.1, EGG_CUT = 0.15;                      // o ovo vai de EGG_Y0 a EGG_Y1 (relativo ao centro do bloco); racha em EGG_CUT
const EGG_HOLES = [[-0.42, -0.3], [0.42, -0.3], [0, 0.42]];            // onde entram as chaves do Papai, da Mamãe e da Sofia (x, y na frente do ovo)
const ovo = { pending: false, wait: 0, on: false, ph: 'off', t: 0, avisado: false, done: false, keys: [], egg: null, lane: [], sofia: false, tx: 0, tz: 0, nSeg: 0, hud: null };
const chEls = []; ovo.hud = chEls;
(function mkChaves() {
  const box = $('chaves'); if (!box || !CHAVES_LIGADAS) return;
  for (let i = 0; i < 3; i++) {
    const d = document.createElement('div'); d.className = 'ch';
    d.innerHTML = '<svg viewBox="0 0 44 26" aria-hidden="true"><circle cx="9" cy="13" r="7"/><path d="M16 13h25M33 13v8M39 13v6"/></svg><b>' + CHAVE_NOME[i] + '</b>';
    if (d.style && d.style.setProperty) d.style.setProperty('--c', CHAVE_COR[i]);
    box.appendChild(d); chEls.push(d);
  }
})();
function buildChaves(pop) {
  if (!CHAVES_LIGADAS) return;
  chEls.forEach((el, i) => {
    const k = ovo.keys[i], tem = !!(k && k.have), dentro = !!(k && k.inside);
    el.className = 'ch' + (tem ? ' on' : '') + (dentro ? ' in' : '') + (pop === i ? ' pop' : '');
  });
}
function eggPts(a, b, n) {                                              // perfil do ovo: mais largo embaixo, mais fino em cima
  const pts = [];
  for (let k = 0; k <= n; k++) {
    const y = a + (b - a) * k / n, u = ((y - EGG_Y0) / (EGG_Y1 - EGG_Y0)) * 2 - 1;
    pts.push(new THREE.Vector2(Math.max(0.0001, 0.78 * Math.sqrt(Math.max(0, 1 - u * u)) * (1 - 0.18 * u)), y));
  }
  return pts;
}
const eggR = y => { const u = ((y - EGG_Y0) / (EGG_Y1 - EGG_Y0)) * 2 - 1; return 0.78 * Math.sqrt(Math.max(0, 1 - u * u)) * (1 - 0.18 * u); };
function eggGeo(a, b, n) {
  const ge = new THREE.LatheGeometry(eggPts(a, b, n), 40), pos = ge.attributes.position, uv = ge.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, (pos.getY(i) - EGG_Y0) / (EGG_Y1 - EGG_Y0));      // a textura continua certinha entre as duas metades
  return ge;
}
let EGG_TEX = null;
function eggTex() {                                                    // ouro com faixas, losangos e pontinhos (arte própria; só tons de ouro e creme)
  if (EGG_TEX) return EGG_TEX;
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d'), W = c.width, H = c.height, N = 8, P = W / N;
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#fff3b8'); gr.addColorStop(0.5, '#ffd23f'); gr.addColorStop(1, '#d9980b');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const faixa = (v, h, cor) => { g.fillStyle = cor; g.fillRect(0, (1 - v) * H - h / 2, W, h); };
  faixa(0.8, 20, '#c58a0a'); faixa(0.8, 6, '#fff3b8'); faixa(0.2, 20, '#c58a0a'); faixa(0.2, 6, '#fff3b8');
  for (let i = 0; i < N; i++) {
    const x = (i + 0.5) * P;
    g.fillStyle = '#a56d00'; g.beginPath(); g.moveTo(x, (1 - 0.7) * H - 24); g.lineTo(x + 20, (1 - 0.7) * H); g.lineTo(x, (1 - 0.7) * H + 24); g.lineTo(x - 20, (1 - 0.7) * H); g.closePath(); g.fill();
    g.fillStyle = '#fff3b8'; g.beginPath(); g.arc(x, (1 - 0.7) * H, 5, 0, 7); g.fill();
    g.fillStyle = '#a56d00'; g.beginPath(); g.moveTo(x - 20, (1 - 0.3) * H - 8); g.lineTo(x, (1 - 0.3) * H + 22); g.lineTo(x + 20, (1 - 0.3) * H - 8); g.closePath(); g.fill();
    g.fillStyle = '#fffbe6'; g.beginPath(); g.arc(x + P / 2, (1 - 0.88) * H, 4, 0, 7); g.arc(x + P / 2, (1 - 0.12) * H, 4, 0, 7); g.fill();
  }
  EGG_TEX = new THREE.CanvasTexture(c); EGG_TEX.anisotropy = MAXANI; return EGG_TEX;
}
const eggMat = () => new THREE.MeshLambertMaterial({ map: eggTex(), emissive: new THREE.Color(0x2a1c00), side: THREE.DoubleSide });
function chaveObj(cor) {                                               // chave: argola, haste e dentes (a argola fica para cima; a ponta aponta para baixo)
  const g = new THREE.Group(), spin = new THREE.Group(); g.add(spin);
  const m = new THREE.MeshLambertMaterial({ color: new THREE.Color(cor), emissive: new THREE.Color(cor).multiplyScalar(0.4) }), parts = [];
  parts.push(new THREE.TorusGeometry(0.17, 0.055, 8, 20).translate(0, 0.34, 0));
  parts.push(new THREE.BoxGeometry(0.075, 0.62, 0.075).translate(0, -0.02, 0));
  parts.push(new THREE.BoxGeometry(0.2, 0.07, 0.07).translate(0.1, -0.24, 0), new THREE.BoxGeometry(0.15, 0.07, 0.07).translate(0.075, -0.1, 0));
  const mesh = new THREE.Mesh(BufferGeometryUtils.mergeBufferGeometries(parts), m); parts.forEach(q => q.dispose());
  mesh.castShadow = true; spin.add(mesh); g.visible = false; scene.add(g);
  const og = [new THREE.TorusGeometry(0.17, 0.095, 6, 20).translate(0, 0.34, 0), new THREE.BoxGeometry(0.15, 0.7, 0.15).translate(0, -0.02, 0), new THREE.BoxGeometry(0.28, 0.15, 0.15).translate(0.1, -0.24, 0), new THREE.BoxGeometry(0.23, 0.15, 0.15).translate(0.075, -0.1, 0)];
  const rim = new THREE.Mesh(BufferGeometryUtils.mergeBufferGeometries(og), new THREE.MeshBasicMaterial({ color: 0x2a2010, side: THREE.BackSide })); og.forEach(q => q.dispose()); spin.add(rim);   // contorno escuro: a chave prata aparece até no piso branco
  return { g, spin, mat: m };
}
function buildOvo() {
  if (!CHAVES_LIGADAS) return;
  const b5 = blocks[5], g = new THREE.Group(), mat = eggMat();
  g.position.set(b5.x, b5.y, b5.z); scene.add(g);
  const lower = new THREE.Mesh(eggGeo(EGG_Y0, EGG_CUT, 12), mat), upper = new THREE.Mesh(eggGeo(EGG_CUT, EGG_Y1, 14), mat);
  lower.castShadow = upper.castShadow = true; g.add(lower, upper);
  const N = 20, geos = [], dm = new THREE.Object3D(), pt = i => { const a = i * Math.PI * 2 / N, y = EGG_CUT + (i % 2 ? 0.11 : -0.11), r = eggR(y) + 0.015; return new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r); };
  for (let i = 0; i < N; i++) {                                         // a rachadura em zigue-zague em volta do ovo (cresce enquanto carrega)
    const A = pt(i), B = pt(i + 1), ge = new THREE.BoxGeometry(0.06, 0.06, A.distanceTo(B) + 0.03);
    dm.position.copy(A).add(B).multiplyScalar(0.5); dm.lookAt(B.x, B.y, B.z); dm.updateMatrix(); ge.applyMatrix4(dm.matrix); geos.push(ge);
  }
  const crack = new THREE.Mesh(BufferGeometryUtils.mergeBufferGeometries(geos), new THREE.MeshBasicMaterial({ color: 0xfffbe0, fog: false })); geos.forEach(q => q.dispose());
  crack.visible = false; g.add(crack); ovo.nSeg = N;
  const holes = EGG_HOLES.map(([x, y], k) => {                          // três fechaduras na frente: acendem com a cor da chave
    const z = Math.sqrt(Math.max(0, eggR(y) ** 2 - x * x)) + 0.015, grp = new THREE.Group(), n = new THREE.Vector3(x, 0.2 * (y - EGG_CUT), z).normalize();
    const ringM = new THREE.MeshBasicMaterial({ color: 0x6b5320, fog: false });
    grp.add(new THREE.Mesh(new THREE.CircleGeometry(0.14, 20), new THREE.MeshBasicMaterial({ color: 0x1a1100, fog: false })), new THREE.Mesh(new THREE.RingGeometry(0.14, 0.2, 24), ringM));
    grp.children[1].position.z = 0.004; grp.position.set(x, y, z); grp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n); g.add(grp);
    return { grp, ringM, pos: new THREE.Vector3(x, y, z) };
  });
  ovo.egg = { g, lower, upper, crack, mat, holes };
  b5.mesh.visible = false;                                              // o ovo substitui o último bloco (o bloco com O/A só aparece quando o ovo racha)
  ovo.keys = [0, 1, 2].map(i => ({ have: false, inside: false, u: -1, coleta: 0, ...chaveObj(CHAVE_COR[i]), from: new THREE.Vector3(), to: new THREE.Vector3() }));
  [0, 1].forEach(i => {                                                 // a chave que espera no fim de cada pista
    const o = chaveObj(CHAVE_COR[i]); o.g.scale.setScalar(2.2); o.g.visible = PISTAS_LIGADAS;
    const x0 = LANE.x0[i]; o.g.position.set(x0, 2.1, LANE.finZ + 6);
    const halo = new THREE.Mesh(new THREE.CircleGeometry(1.3, 28), new THREE.MeshBasicMaterial({ color: 0xfff0a0, transparent: true, opacity: 0.45, depthWrite: false, fog: false })); halo.rotation.x = -Math.PI / 2; halo.position.set(x0, 0.06, LANE.finZ + 6); scene.add(halo);
    ovo.lane.push({ o, halo });
  });
  buildChaves();
}
function ovoHolePos(i, out) { const E1 = ovo.egg; return out.copy(E1.holes[i].pos).add(E1.g.position); }
function darChave(i, txt) {                                             // a chave é de quem chegou ao fim da pista (ou terminou a fase)
  const k = ovo.keys[i]; if (!k || k.have) return;
  k.have = true; k.coleta = 0.9; buildChaves(i);
  sfx.chave(); rumble(players[i === 2 ? 0 : i], 0.4, 0.6, 200);
  if (i === 2 && bonus.blk) sparkle(bonus.blk.position.x, bonus.blk.position.y + 2.6, bonus.blk.position.z, 18); else if (i < 2) sparkle(players[i].x, players[i].y + 1.6, players[i].z, 18);
  aviso(txt || NAMES[i] + ' ganhou a chave!', 2.4);
}
function ovoInsert(i) {                                                 // a chave voa da mão até a fechadura do ovo
  const k = ovo.keys[i]; if (k.u >= 0 || k.inside) return;
  const s = i === 2 ? sof : players[i];
  k.have = true; k.u = 0; k.from.set(s.x, s.y + 1.5, s.z); ovoHolePos(i, k.to);
  k.g.visible = true; k.g.position.copy(k.from); sfx.chave(); buildChaves(i);
}
function ovoDentro(i) {
  const k = ovo.keys[i]; k.inside = true; k.u = 1; buildChaves(i);
  sfx.chaveDentro(); shake = Math.max(shake, 2.5); rumbleAll(0.3, 0.5, 140);
  const p = ovoHolePos(i, bV1); sparkle(p.x, p.y, p.z + 0.2, 16);
}
function ovoStart() {
  ovo.pending = false; ovo.on = true; ovo.t = 0; ovo.done = false;
  const b5 = blocks[5], zp = b5.z + 4.5;
  players.forEach((p, i) => { p.x = i ? 3.4 : -3.4; p.z = zp; p.y = 0.4; p.vx = p.vy = p.vz = 0; p.px = p.x; p.pz = p.z; p.ground = null; p.stun = 0; p.invul = 0; p.flat = 0; p.safe = { x: p.x, y: 0, z: zp }; });
  [0, 1].forEach(i => { if (!ovo.keys[i].have) { ovo.keys[i].have = true; buildChaves(); } });     // sem pistas, a chave vem direto
  const temSofia = BONUS_LIGADO && !!bonus.char;
  if (temSofia) {
    Object.assign(sof, { x: 0, y: 0, z: zp - 0.6, vx: 0, vy: 0, vz: 0, ground: true, stun: 0, invul: 0, wob: 0, hop: 0 }); ovo.tx = 0; ovo.tz = zp - 0.6; ovo.sofia = true;
    bonus.prev = {}; sofiaInput();                                      // anota o que já está apertado, para não colocar a chave sem querer
    ovo.ph = 'sofia'; aviso('Sofia, coloque sua chave!', 3.4);
  } else { const k = ovo.keys[2]; k.have = k.inside = true; k.u = 1; k.g.visible = false; ovo.ph = 'pais'; aviso('Papai e Mamãe, coloquem suas chaves!', 3.4); }
  buildChaves(); snapCamera(); flash = 0.6; sfx.open();
}
function ovoUpdate(dt) {
  if (!CHAVES_LIGADAS || !ovo.egg) return;
  if (ovo.pending) { ovo.wait -= dt; if (ovo.wait <= 0) ovoStart(); return; }
  ovo.keys.forEach((k, i) => { if (k.u >= 0 && !k.inside) { k.u += dt / 0.9; if (k.u >= 1) ovoDentro(i); } });
  if (!ovo.on) return;
  ovo.t += dt;
  if (ovo.ph === 'sofia') {
    if (sofiaInput().edge || ovo.t >= OVO_T) { ovoInsert(2); ovo.ph = 'volta'; ovo.t = 0; ovo.avisado = false; }
  } else if (ovo.ph === 'volta') {
    if (!ovo.avisado && ovo.keys[2].inside) { ovo.avisado = true; ovo.t = 0; aviso('Devolva o controle ao papai e à mamãe', 3.4); }       // a chave dela já entrou: hora de passar o controle
    else if (ovo.avisado && ovo.t >= 2.4) { ovo.ph = 'pais'; ovo.t = 0; }
  } else if (ovo.ph === 'pais') {
    players.forEach((p, i) => { if (p.jedge && ovo.keys[i].u < 0 && !ovo.keys[i].inside) { ovoInsert(i); ovo.t = 0; } });
    if (ovo.t >= OVO_T) { [0, 1].forEach(ovoInsert); }
    if (ovo.keys[0].inside && ovo.keys[1].inside) { ovo.ph = 'pronto'; ovo.on = false; ovo.done = true; sfx.fanfare(); flash = 0.5; aviso('As três chaves estão no ovo!', 2.6); }
  }
}
function ovoSofiaStep(dt) {                                             // a Sofia anda sozinha até o lugar dela (na frente do ovo; na revelação, ao lado dos pais)
  if (!ovo.sofia) return;
  if (state === 'reveal' || fin.unlocked) { ovo.tx = 0; ovo.tz = blocks[5].z - 3.4; }
  else if (ovo.done) { ovo.tx = 7; ovo.tz = blocks[5].z + 2.5; }          // com as chaves no ovo ela sai da frente: os pais precisam pular embaixo dele e a câmera precisa ver o ovo
  else { ovo.tx = 0; ovo.tz = blocks[5].z + 3.9; }
  const dx = ovo.tx - sof.x, dz = ovo.tz - sof.z, l = Math.hypot(dx, dz);
  if (l > 0.15) { const v = Math.min(3.8, l * 3); sof.vx = dx / l * v; sof.vz = dz / l * v; sof.x += sof.vx * dt; sof.z += sof.vz * dt; } else { sof.vx = sof.vz = 0; }
}
function ovoSkip() {                                                    // ensaio (N) e atalho de emergência: as chaves entram na hora
  if (ovo.pending) ovoStart();
  ovo.keys.forEach((k, i) => { k.have = true; if (!k.inside) { k.inside = true; k.u = 1; } });
  buildChaves(); ovo.on = false; ovo.ph = 'pronto'; ovo.done = true;
}
function blkEstado(on) {                                                // o ovo (ou o bloco) preso aos balões na fase da Sofia: apagado até estourarem todos
  const b = bonus.blk; if (!b) return;
  if (CHAVES_LIGADAS) b.material.emissive.set(on ? 0xffb020 : 0x2a1c00).multiplyScalar(on ? 0.5 : 1);
  else b.material = on ? blockMats(TEX.active, '#3a2a00') : blockMats(TEX.locked, '#000000');
}
function ovoPoseSofia(c, s, dt) {                                       // a Sofia no mundo principal: coloca a chave e comemora na revelação
  const g = c.g;
  if (state === 'reveal' && revealed) { if (!PERSONAGENS_LIGADOS) c.armL.rotation.x = c.armR.rotation.x = -2.6 + Math.sin(T * 9) * 0.25; g.position.y += Math.abs(Math.sin(T * 5 + 1)) * 0.4; }
  else if (ovo.keys[2] && ovo.keys[2].u >= 0 && ovo.keys[2].u < 0.6) { c.armR.rotation.x = PERSONAGENS_LIGADOS ? -1.6 : -2.0; if (PERSONAGENS_LIGADOS) c.elbR.rotation.x = -0.5; }
}
function ovoHint() {
  if (ovo.ph === 'sofia') return 'Sofia, coloque sua chave! Aperte ✕ em qualquer controle.';
  if (ovo.ph === 'volta') return 'Devolva o controle ao papai e à mamãe.';
  const f = ovo.keys.findIndex((k, i) => i < 2 && !k.inside && k.u < 0);
  if (ovo.ph === 'pais') return f < 0 ? 'As chaves estão entrando no ovo…' : 'Papai e Mamãe: cada um aperta ✕ no seu controle para colocar a chave.' + (ovo.keys[0].u >= 0 || ovo.keys[1].u >= 0 ? ' Falta ' + (f ? 'a ' : 'o ') + NAMES[f] + '!' : '');
  return '';
}
function ovoFrame(dt) {                                                 // ovo, chaves voando, chaves das pistas, rachadura e a abertura do ovo
  const egg = ovo.egg; if (!egg) return;
  const b5 = blocks[5], bm = b5.mesh, rev = state === 'reveal' && revealed, u = rev ? Math.max(0, rt - 1) : 0;
  egg.g.position.copy(bm.position); egg.g.rotation.y = rev ? 0 : bm.rotation.y;
  const charge = state === 'reveal' ? 1 : state === 'play' ? fin.charge : 0, pronto = ovo.done && state === 'play';
  const sc = rev ? Math.max(0, 1 - Math.max(0, u - 0.9) * 2.5) : 1;
  if (rev) {                                                            // o ovo se abre: a metade de cima sobe e cai de lado, a de baixo despenca
    egg.upper.position.set(1.4 * u, 3.4 * u - 5.5 * u * u, 0.3 * u); egg.upper.rotation.set(0.3 * u, 0, -1.4 * u);
    egg.lower.position.set(-1.1 * u, -4.2 * u * u, 0.2 * u); egg.lower.rotation.set(0.2 * u, 0, 0.9 * u);
  } else { egg.upper.position.set(0, 0, 0); egg.lower.position.set(0, 0, 0); egg.upper.rotation.set(0, 0, 0); egg.lower.rotation.set(0, 0, 0); }
  egg.upper.scale.setScalar(sc); egg.lower.scale.setScalar(sc);
  egg.g.visible = !(rev && sc <= 0.001);
  const n = Math.floor(clamp(charge * 1.15, 0, 1) * ovo.nSeg);
  egg.crack.visible = n > 0 && !(rev && u > 0.2); egg.crack.geometry.setDrawRange(0, n * 36);
  egg.mat.emissive.set(0xffb020).multiplyScalar(0.14 + (pronto ? 0.22 + 0.1 * Math.sin(T * 3) : 0) + charge * 0.5);
  egg.holes.forEach((h, k) => { h.ringM.color.set(ovo.keys[k].inside ? CHAVE_COR[k] : 0x6b5320); h.grp.visible = !rev; });
  ovo.keys.forEach((k, i) => {
    k.coleta = Math.max(0, k.coleta - dt);
    if (k.u >= 0 && !k.inside) {                                       // em voo: sobe em arco, vira a ponta para dentro do ovo e gira
      ovoHolePos(i, k.to); const e = ease(k.u);
      k.g.position.lerpVectors(k.from, k.to, e); k.g.position.y += Math.sin(Math.PI * e) * 1.3;
      k.g.rotation.set(Math.PI / 2 * ease(Math.min(1, k.u * 1.7)), 0, 0); k.spin.rotation.y = k.u * 7; k.g.scale.setScalar(0.9 + 0.4 * Math.sin(Math.PI * e)); k.g.visible = true;
    } else if (k.inside) {
      ovoHolePos(i, k.to); k.g.position.set(k.to.x, k.to.y, k.to.z + 0.05); k.g.rotation.set(Math.PI / 2, 0, 0); k.spin.rotation.y = Math.min(1.57, (k.spin.rotation.y || 0) + dt * 4); k.g.scale.setScalar(0.9); k.g.visible = !rev && !(egg.g.visible === false);
    } else if (i === 2 && k.have && bonus.on && bonus.blk) {           // a chave da Sofia aparece em cima do ovo dela quando os balões acabam
      k.g.position.set(bonus.blk.position.x, bonus.blk.position.y + 3.4 + Math.sin(T * 3) * 0.15, bonus.blk.position.z + 0.5); k.g.rotation.set(0, 0, 0); k.spin.rotation.y = T * 2.4; k.g.scale.setScalar(1.6); k.g.visible = true;
    } else k.g.visible = false;
  });
  ovo.lane.forEach((L, i) => {                                         // chave esperando no fim da pista: gira; quando pegam, sobe e some
    const k = ovo.keys[i], o = L.o;
    if (!PISTAS_LIGADAS) { o.g.visible = false; L.halo.visible = false; return; }
    o.spin.rotation.y = T * 2; o.g.position.y = 1.5 + Math.sin(T * 2 + i) * 0.15;
    if (k.have) { o.g.position.y += (0.9 - k.coleta) * 3; o.g.scale.setScalar(Math.max(0.01, 2.2 * (k.coleta / 0.9))); o.g.visible = k.coleta > 0; L.halo.visible = false; }
    else { o.g.scale.setScalar(2.2); o.g.visible = true; L.halo.visible = true; }
  });
}
function ovoReset() {
  ovo.pending = ovo.on = ovo.done = false; ovo.ph = 'off'; ovo.t = 0; ovo.wait = 0; ovo.sofia = false;
  if (!ovo.egg) return;
  ovo.keys.forEach(k => { k.have = k.inside = false; k.u = -1; k.coleta = 0; k.g.visible = false; });
  ovo.egg.g.visible = true; ovo.egg.crack.visible = false; blocks[5].mesh.visible = false;
  ovo.lane.forEach(L => { L.o.g.visible = PISTAS_LIGADAS; L.halo.visible = PISTAS_LIGADAS; L.o.g.scale.setScalar(2.2); });
  buildChaves();
}

function abertura() { if (CHAVES_LIGADAS) aviso(ABERTURA, 3.6); }

function novidadesReset() {                              // resetGame (R depois da revelação, novo jogo)
  pistas.pending = pistas.on = pistas.done = false; pistas.ph = 'off'; pistas.t = 0; pistas.k = 1; pistas.wait = 0;
  lanes.forEach(laneReset);
  bonus.pending = bonus.on = bonus.done = bonus.fin = false; bonus.ph = 'off'; bonus.t = 0; bonus.clock = 0; bonus.idle = 0; bonus.auto = false; bonus.popped = 0; bonus.bumps = 0; bonus.jumps = 0; bonus.prog = 0;
  bonus.got = 0; bonus.bursts = 0; musicStop();
  bonus.balloons.forEach(b => { b.popped = false; b.fly = 0; b.g.visible = b.str.visible = false; });
  bonus.balls.forEach(q => { q.on = false; q.m.visible = false; });
  bonus.notes.forEach(n => { n.got = false; n.pop = 0; n.g.visible = false; });
  bonus.hz.forEach(h => h.reset());
  if (bonus.char) { bonus.char.g.visible = false; bonus.char.ring.visible = false; }
  ovoReset();
  avisoT = 0; $('aviso').classList.remove('on'); $('split').classList.remove('on');
}

/* ---- desenho: jogo normal = 1 câmera; pistas = 2 câmeras lado a lado; transição = 3 áreas (as telas se abrem/juntam) ---- */

/* =========================================================
   ENTARDECER (ENTARDECER_LIGADO): céu em degradê com o brilho no horizonte, luz quente, silhueta de cidade ao fundo e detalhes de neon.
   Só muda a cena de fundo e as cores das luzes; placas, obstáculos e física ficam como estavam. Sem rosa nem azul no ovo e nas chaves
   (o ovo e as chaves são ouro, cobre e prata); a pele dos personagens tem luz própria e não muda de tom com a luz laranja.
   ========================================================= */
function buildSkyline() {
  if (!ENTARDECER_LIGADO) return;
  const rnd = (() => { let q = 99; return () => (q = (q * 1664525 + 1013904223) % 4294967296) / 4294967296; })();
  const geos = [], cor = (geo, hex) => { const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); geos.push(geo); };
  const Y0 = -18, NEON = ['#35e6ff', '#ff9a2e', '#9dff4f', '#a77bff', '#ffd23f'], JAN = ['#ffd27a', '#fff0b0', '#7ff0ff'];
  const fileira = (z, x0, x1, hMin, hMax, tom, luz) => {
    for (let x = x0; x < x1;) {
      const w = 9 + rnd() * 16, h = hMin + rnd() * (hMax - hMin), zf = z + 6.05;
      cor(new THREE.BoxGeometry(w, h, 12).translate(x + w / 2, Y0 + h / 2, z), tom(rnd()));
      if (luz) {
        const cols = Math.max(1, Math.floor((w - 2) / 2.8)), rows = Math.min(11, Math.floor((h - 6) / 3.6));
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (rnd() < 0.32) cor(new THREE.PlaneGeometry(1.1, 1.6).translate(x + 1.2 + c * 2.8 + (w - 2 - cols * 2.8) / 2 + 1.4, Y0 + 4 + r * 3.6, zf), JAN[Math.floor(rnd() * JAN.length)]);
        if (rnd() < 0.4) cor(new THREE.PlaneGeometry(w * 0.82, 0.55).translate(x + w / 2, Y0 + h - 1.3, zf + 0.02), NEON[Math.floor(rnd() * NEON.length)]);          // faixa de neon no topo
        if (rnd() < 0.14) cor(new THREE.PlaneGeometry(0.9, h * 0.45).translate(x + w - 1.3, Y0 + h * 0.6, zf + 0.02), NEON[Math.floor(rnd() * NEON.length)]);        // letreiro vertical de neon
        if (rnd() < 0.18) cor(new THREE.BoxGeometry(0.5, 9, 0.5).translate(x + w / 2, Y0 + h + 4.5, z), '#241a4a');                                                // antena
      }
      x += w + rnd() * 2;
    }
  };
  fileira(-376, -840, 840, 34, 95, u => new THREE.Color('#5a4585').lerp(new THREE.Color('#6b4f8a'), u), false);                  // fileira de trás: mais clara, enevoada
  fileira(-345, -840, 840, 16, 52, u => new THREE.Color('#251b4b').lerp(new THREE.Color('#33265f'), u), true);                   // fileira da frente: silhueta escura com janelas e neon
  const m = new THREE.Mesh(BufferGeometryUtils.mergeBufferGeometries(geos), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  geos.forEach(q => q.dispose()); m.frustumCulled = false; m.userData.skyline = true; scene.add(m);
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);      // brilho do sol baixo atrás da cidade, um para cada mundo
  gr.addColorStop(0, 'rgba(255,236,170,1)'); gr.addColorStop(0.25, 'rgba(255,190,100,.75)'); gr.addColorStop(0.6, 'rgba(255,140,70,.25)'); gr.addColorStop(1, 'rgba(255,120,60,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const sm = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
  [-150, 0, 150, BON.x0].forEach(x => { const s = new THREE.Sprite(sm); s.scale.set(300, 300, 1); s.position.set(x, 8, -392); s.renderOrder = -1; scene.add(s); });
}
const _horiz = new THREE.Vector3();
function ceuPara(cam) {                                   // o brilho do pôr do sol fica sempre no horizonte, qualquer que seja a inclinação da câmera
  if (!ENTARDECER_LIGADO) return;
  cam.getWorldDirection(_horiz); _horiz.y = 0; if (_horiz.lengthSq() < 1e-6) _horiz.set(0, 0, -1);
  _horiz.normalize().multiplyScalar(2000).add(cam.position); _horiz.y = cam.position.y; _horiz.project(cam);
  const yh = clamp((1 - _horiz.y) / 2, -0.6, 1.6), k = 1.5;
  scene.background.repeat.set(1, k); scene.background.offset.set(0, 0.5 - k * (1 - yh));
}
function paneRender(cam, x, w, H, foco) {
  if (w < 2) return;
  cam.aspect = w / H; cam.updateProjectionMatrix();
  renderer.setViewport(x, 0, w, H); renderer.setScissor(x, 0, w, H);
  sun.position.set(foco.x + 20, 42, foco.z + 16); sun.target.position.set(foco.x, 0, foco.z);     // a sombra do sol acompanha quem aparece nessa área
  ceuPara(cam); renderer.render(scene, cam);
}
/* com a tela dividida o sol desenha o mapa de sombras uma vez por área: um mapa menor mantém o fps (medido: 36 -> 44 fps numa placa integrada) */
function shadowRes(n) {
  if (sun.shadow.mapSize.x === n) return;
  sun.shadow.mapSize.set(n, n);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }       // o three recria o mapa no tamanho novo na próxima passada
}
function renderFrame() {
  const W = window.innerWidth, H = window.innerHeight, k = pistas.on ? pistas.k : 1;
  shadowRes(k >= 1 ? 2048 : 1024);
  if (k >= 1) {
    renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    ceuPara(camera); renderer.render(scene, camera); return;
  }
  renderer.setScissorTest(true);
  const lado = (1 - k) * W / 2, a = players[0], b = players[1];
  paneRender(camL, 0, lado, H, a);
  paneRender(camR, W - lado, lado, H, b);
  if (k > 0) paneRender(camera, lado, W - 2 * lado, H, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
}

/* =========================================================
   CÂMERA, SINCRONIA VISUAL E INTERFACE
   ========================================================= */
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
function camTargets(out) {
  const a = players[0], b = players[1];
  const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, my = (Math.max(a.y, 0) + Math.max(b.y, 0)) / 2;
  const sep = Math.hypot(a.x - b.x, a.z - b.z) + Math.abs(a.y - b.y) * 0.6;
  const height = 5.6 + sep * 0.5, back = 9.2 + sep * 0.85;
  let px = mx * 0.85, py = my + height, pz = mz + back, lx = mx, ly = my + 1, lz = mz - 3;
  const b5 = blocks[5];
  if (state === 'play' && fin.unlocked) {
    const k = fin.charge; px = (px) * (1 - 0.4 * k); py = py - 2.5 * k; pz = lz + (pz - lz) * (1 - 0.35 * k); ly += 1.5 * k; lx = lx * (1 - k); lz = lz + (b5.z - lz) * 0.3 * k;
  }
  if (state === 'reveal') {
    const ang = rt * 0.28 + 0.4, e = clamp(rt / 1.2, 0, 1);
    px = b5.x + Math.sin(ang) * 15 * e + px * (1 - e) * 0.5; pz = b5.z + Math.cos(ang) * 15 * e + (pz - b5.z) * (1 - e);
    py = 6.5 + 1.5 * Math.sin(rt * 0.4); lx = b5.x; ly = b5.y + 1.5 - 1.5 * e; lz = b5.z;
  }
  if (ovo.on) { px = 0; py = b5.y + 0.4; pz = b5.z + 10.5; lx = 0; ly = b5.y - 0.8; lz = b5.z; }   // a câmera vai ao ovo: ele em cima e as três pessoas embaixo
  if (bonus.on) {                                   // bônus da Sofia: câmera só dela, no cenário dela (longe do mundo principal)
    const s = sof, X0 = BON.x0, sy = Math.max(s.y, 0);
    if (bonus.ph === 'run') { px = X0 + (s.x - X0) * 0.55; py = sy + 5.8; pz = s.z + 10.5; lx = X0 + (s.x - X0) * 0.8; ly = sy + 1; lz = s.z - 4; }
    else { px = X0; py = 9.4; pz = BON.zb + 21; lx = X0; ly = 3.4; lz = BON.zb + 2; }   // no fim, o bloco e os balões ocupam a tela
  }
  out.p.set(px, py, pz); out.l.set(lx, ly, lz);
}
const ct = { p: new THREE.Vector3(), l: new THREE.Vector3() };
function snapCamera() { camTargets(ct); camPos.copy(ct.p); camLook.copy(ct.l); }

/* A placa grande do início ("Menino ou menina?") fica no alto, à frente de quem sobe pela primeira fase. Quando a câmera subia (os dois
   separados, pulos) ela passava a ficar entre a câmera e os jogadores e cobria a tela. Agora ela some, com folga, sempre que entra no
   campo de visão da câmera (testado com um campo de visão 45% maior) e volta quando sai. */
let startBanner = null, placaA = 1;
const placaCam = new THREE.PerspectiveCamera(48 * 1.45, 1, 0.1, 70), placaFr = new THREE.Frustum(), placaM = new THREE.Matrix4();
function placaGuard(dt) {
  const b = startBanner; if (!b) return;
  placaCam.aspect = camera.aspect; placaCam.position.copy(camera.position); placaCam.quaternion.copy(camera.quaternion);
  placaCam.updateProjectionMatrix(); placaCam.updateMatrixWorld();
  placaM.multiplyMatrices(placaCam.projectionMatrix, placaCam.matrixWorldInverse); placaFr.setFromProjectionMatrix(placaM);
  b.updateMatrixWorld();
  const quer = placaFr.intersectsObject(b) ? 0 : 1;
  placaA += (quer - placaA) * (1 - Math.exp(-(quer < placaA ? 14 : 3) * dt));
  b.material.opacity = placaA; b.visible = placaA > 0.02;
}

let lastFrame = performance.now();
function frame(dt) {
  /* personagens */
  players.forEach((p, i) => {
    const o = p.o, g = o.g;
    g.position.set(p.x, p.y, p.z);
    const sp = Math.hypot(p.vx, p.vz);
    if (ovo.on && sp < 0.8) { let d = Math.PI - g.rotation.y; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; g.rotation.y += d * Math.min(1, 8 * dt); }   // de frente para o ovo
    if (sp > 0.8 && p.stun <= 0) {
      const ty = Math.atan2(p.vx, p.vz); let d = ty - g.rotation.y;
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      g.rotation.y += d * Math.min(1, 14 * dt);
    }
    p.anim += sp * dt * 1.7;
    const air = !p.ground, sw = air ? 0.5 : Math.sin(p.anim * 2.6) * Math.min(1, sp / 4);
    if (PERSONAGENS_LIGADOS) poseHuman(o, { ph: p.anim * 2.6, sp, air, vy: p.vy, hold: !!p.inp.hold, cel: state === 'reveal' && revealed, t: T });      // andar, pular, segurar e comemorar
    else {
      o.footL.position.z = sw * 0.25; o.footR.position.z = -sw * 0.25;
      o.armL.rotation.x = air ? -2.4 : -sw * 0.9; o.armR.rotation.x = air ? -2.4 : sw * 0.9;
      if (state === 'reveal' && revealed) { o.armL.rotation.x = o.armR.rotation.x = -2.6; }   // comemorando
    }
    const st = clamp(p.vy * 0.012, -0.1, 0.12);
    g.scale.set(1 - st * 0.6, 1 + st, 1 - st * 0.6);
    if (p.flat > 0) { p.flat -= dt; const f = Math.min(1, p.flat * 3); g.scale.set(1 + 0.35 * f, 1 - 0.6 * f, 1 + 0.35 * f); }   // amassado por um obstáculo grande
    if (!PERSONAGENS_LIGADOS) g.position.y += air ? 0 : Math.abs(Math.sin(p.anim * 2.6)) * 0.05 * Math.min(1, sp / 4);
    g.visible = !bonus.on && !(p.invul > 0 && Math.floor(T * 14) % 2);   // no bônus da Sofia os pais saem de cena
    // anel no chão
    let gy = null;
    for (const s of solids) {
      if (s.block !== null || s.off) continue;
      if (Math.abs(p.x - s.x) < s.hx + 0.2 && Math.abs(p.z - s.z) < s.hz + 0.2) { const tp = s.y + s.hy; if (tp <= p.y + 0.05 && (gy === null || tp > gy)) gy = tp; }
    }
    p.ring.visible = gy !== null && !!state && state !== 'secret' && !bonus.on;
    if (gy !== null) { p.ring.position.set(p.x, gy + 0.04, p.z); const k = clamp(1 - (p.y - gy) * 0.08, 0.55, 1); p.ring.scale.set(k, k, k); }
  });
  /* fio de contas entre os dois */
  const a = players[0], b = players[1], dist = Math.hypot(a.x - b.x, a.z - b.z), ten = clamp((dist - 8) / (LEASH - 8), 0, 1);
  beads.forEach((m, k) => {
    const u = (k + 0.5) / beads.length, sag = Math.max(0, (LEASH - dist)) * 0.07 * 4 * u * (1 - u) * 1.0;
    m.position.set(a.x + (b.x - a.x) * u, a.y + 0.9 + (b.y - a.y) * u - Math.min(sag, 1.6), a.z + (b.z - a.z) * u);
    m.material.color.set(ten > 0.55 ? (k % 2 ? '#ff5252' : '#ffffff') : PCOL[k % 2].color);
    m.visible = (state === 'play' || state === 'countdown') && !pistas.on && !bonus.on;
  });
  /* blocos */
  blocks.forEach(bk => {
    const want = bk.revealed ? bk.vis : (bk.active ? 'active' : 'locked');
    if (want !== bk.vis && !bk.revealed) { bk.vis = want; bk.mesh.material = blockMats(want === 'active' ? TEX.active : TEX.locked, want === 'active' ? '#3a2a00' : '#000000'); }
    let off = 0;
    if (bk.bump > 0) { bk.bump -= dt; off = Math.sin(clamp(bk.bump / 0.28, 0, 1) * Math.PI) * 0.4; }
    let sx = 0, sz = 0;
    if (bk.i === 5 && !bk.revealed && ((state === 'play' && fin.unlocked) || (state === 'reveal'))) {
      const amp = state === 'reveal' ? 0.05 + rt * 0.12 : 0.02 + fin.charge * 0.16; sx = (Math.random() - .5) * amp; sz = (Math.random() - .5) * amp;
    }
    bk.mesh.position.set(bk.x + sx, bk.y + off, bk.z + sz);
    bk.mesh.rotation.y = bk.active ? Math.sin(T * 2) * 0.12 : 0;
    if (bk.i === 5 && bk.revealed) { const s0 = CHAVES_LIGADAS ? 0.35 : 1, s = s0 + (1.6 - s0) * clamp((rt - 1) * 2.5, 0, 1); bk.mesh.scale.set(s, s, s); bk.mesh.rotation.y += dt * 0.8; }
    const showM = state === 'play' && bk.active && !(bk.i === 5 && fin.unlocked);
    bk.marker.visible = showM;
    if (showM) bk.marker.position.set(bk.x, bk.y + BS / 2 + 1.5 + Math.sin(T * 3) * 0.25, bk.z);
  });
  ovoFrame(dt);
  /* feixe de luz, luz pontual e vinheta */
  const b5 = blocks[5];
  const charge = state === 'play' ? fin.charge : (state === 'reveal' && !revealed ? Math.min(1, 0.6 + rt * 0.4) : 0);
  fin.beam.material.opacity = state === 'reveal' && revealed ? Math.max(0, 0.5 - (rt - 1) * 0.25) : charge * 0.5 * (0.85 + 0.15 * Math.sin(T * 30));
  fin.beam.scale.set(1 + charge * 0.8, 1, 1 + charge * 0.8);
  glow.position.set(b5.x, b5.y + 1, b5.z); glow.intensity = charge * 2.2 * (0.8 + 0.2 * Math.sin(T * 25));
  hemi.intensity = HEMI_I * (1 - 0.45 * charge);
  sun.intensity = SUN_I * (1 - 0.45 * charge);
  $('vig').style.opacity = String(state === 'reveal' && revealed ? 0 : charge * 0.85);
  $('flash').style.opacity = String(flash);
  /* decoração viva */
  decor.forEach(g => {
    if (g.userData.ph !== undefined) g.position.y = g.userData.base + Math.sin(T * 0.8 + g.userData.ph) * 0.5;
    else { g.position.x = g.userData.base + Math.sin(T * 0.05 * g.userData.sp * 4) * 6; }
  });
  /* sol e câmera */
  const a2 = players[0], b2 = players[1];
  const mx = (a2.x + b2.x) / 2, mz = (a2.z + b2.z) / 2;
  const fx = bonus.on ? sof.x : mx, fz = bonus.on ? sof.z : mz;       // a sombra do sol acompanha quem aparece na tela
  sun.position.set(fx + 20, 42, fz + 16); sun.target.position.set(fx, 0, fz);
  if (!(pistas.on && pistas.ph !== 'merge')) {          // nas pistas a câmera principal fica parada até as telas se juntarem
    camTargets(ct);
    const k = 1 - Math.exp(-3.2 * dt);
    camPos.lerp(ct.p, k); camLook.lerp(ct.l, 1 - Math.exp(-4.5 * dt));
  }
  camera.position.copy(camPos);
  if (shake > 0.05) camera.position.add(new THREE.Vector3((Math.random() - .5) * shake * 0.07, (Math.random() - .5) * shake * 0.07, (Math.random() - .5) * shake * 0.07));
  camera.lookAt(camLook);
  placaGuard(dt);
  laneCamsFrame(dt);
  bonusFrame(dt);
  updateParticles(dt);
  ui();
}

/* ---- interface (DOM) ---- */
const slotEls = [];
(function mkSlots() {
  const box = $('slots');
  for (let i = 0; i < 6; i++) { const d = document.createElement('div'); d.className = 'slot q'; d.textContent = '?'; box.appendChild(d); slotEls.push(d); }
})();
function buildSlots(pop) {
  slotEls.forEach((el, i) => {
    let cls = 'slot q', txt = '?';
    if (i < 5 && i < cur) { cls = 'slot on'; txt = LETTERS[i]; }
    if (i === 5 && state === 'reveal' && revealed) { cls = 'slot ' + (SECRET === 'o' ? 'fin-o' : 'fin-a'); txt = SECRET === 'o' ? 'O' : 'A'; }
    el.className = cls; el.textContent = txt;
    el.style.animation = pop === i ? '' : 'none';
  });
}
function setText(el, v) { if (el._v !== v) { el.textContent = v; el._v = v; } }
function stageHint() {
  const lost = players.find(p => !p.src);
  if (lost) return { t: 'Controle do ' + NAMES[lost.i] + ' sumiu! Aperte um botão para voltar.', w: true };
  if (msg.t > 0) return { t: msg.text, w: false };
  if (pistas.pending) return { t: 'Letra E! Preparem-se: agora cada um corre na sua pista.', w: false };
  if (pistas.on) return { t: pistasHint(), w: false };
  if (bonus.pending) return { t: 'Última letra! Mas ainda falta uma surpresa…', w: false };
  if (bonus.on) return { t: bonusHint(), w: false };
  if (ovo.pending) return { t: 'Última letra! Agora as três chaves abrem o ovo dourado…', w: false };
  if (ovo.on) return { t: ovoHint(), w: false };
  if (leashHit > 0) return { t: 'Esperem um pelo outro! Vocês estão muito longe.', w: true };
  const L = i => 'Vez ' + (i ? 'da ' : 'do ') + NAMES[i];
  switch (cur) {
    case 0:
      if (players.every(p => p.z > -20)) return { t: 'Sigam em frente!', w: false };
      return { t: stage1.open ? L(0) + ': pule embaixo do bloco brilhante!' : 'Cada um em um botão colorido! Fiquem juntos até a porta abrir.', w: false };
    case 1: return { t: 'Atravessem as plataformas. ' + L(1) + ' acerta o bloco no fim!', w: false };
    case 2: return { t: 'Um segura o botão amarelo, o outro sobe no elevador. ' + L(0) + ' acerta o bloco!', w: false };
    case 3: return { t: 'Pulem por cima das vassouras! ' + L(1) + ' acerta o bloco no fim.', w: false };
    case 4:
      if (simon.state === 'wait') return { t: 'Memória! Cheguem nos botões coloridos.', w: false };
      if (simon.state === 'pause' || simon.state === 'show') return { t: 'Olhem a sequência com atenção…', w: false };
      if (simon.state === 'input') return { t: 'Agora repitam pisando nos botões! (' + simon.idx + '/' + simon.seq.length + ')', w: false };
      if (simon.state === 'retry') return { t: 'Vamos de novo…', w: false };
      return { t: L(0) + ': acerte o bloco brilhante!', w: false };
    default:
      return { t: fin.unlocked ? 'Cada um em um círculo: segurem ○ juntos até o fim!' : CHAVES_LIGADAS ? 'As três chaves estão no ovo! Os dois pulem embaixo dele ao mesmo tempo.' : 'O último bloco! Os dois pulem embaixo dele ao mesmo tempo.', w: false };
  }
}
function ui() {
  uiSofia();
  const showHud = state === 'play' || state === 'reveal' || state === 'countdown';
  $('hud').classList.toggle('on', showHud);
  $('tag').classList.toggle('on', REHEARSAL && state !== 'secret');
  $('lobby').classList.toggle('on', state === 'lobby');
  for (let i = 0; i < 2; i++) {
    const p = players[i], ok = !!p.src;
    setText($('st' + i), ok ? 'Pronto! ' + srcName(p.src) : 'Aperte um botão…');
    $('p' + i + 'box').classList.toggle('ok', ok);
  }
  const c = $('count');
  if (state === 'countdown') { const n = String(Math.max(1, Math.ceil(cdT))); if (c._v !== n) { c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); c.textContent = n; c._v = n; } c.classList.add('on'); }
  else if (state === 'play' && goT > 0) { if (c._v !== 'JÁ!') { c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); c.textContent = 'JÁ!'; c._v = 'JÁ!'; } }
  else { c.classList.remove('on'); c._v = ''; }
  if (state === 'play') { const h = stageHint(); setText($('hint'), h.t); $('hint').classList.toggle('warn', h.w); $('hint').style.display = h.t ? '' : 'none'; }
  else if (state === 'countdown') { setText($('hint'), CHAVES_LIGADAS ? ABERTURA : 'Preparem-se!'); $('hint').style.display = ''; }
  else if (state === 'reveal') { $('hint').style.display = 'none'; }
  const s = Math.floor(playT), tm = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  setText($('timer'), tm);
  uiPistas();
}

/* =========================================================
   TELA DO SEGREDO: ligações
   ========================================================= */
function showErr(m) { $('err').textContent = m; }
function clearFields() { ['s1', 's2', 'nm', 'nm2', 'code'].forEach(id => { const el = $(id); if (el) el.value = ''; }); }
function startGame(msgText) {
  $('secret').hidden = true; showErr('');
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  initAudio(); resetGame('lobby'); toast(msgText);
}

// Cada build usa só um modo de entrada; o bloco do outro sai do DOM.
if (OFFLINE) {
  $('byCode').remove();
  $('go').textContent = 'Guardar segredo e começar';
  $('warn').textContent = 'O que for digitado fica só na memória desta aba e não aparece em nenhuma tela. Não recarregue a página depois de guardar.';
} else {
  $('manual').remove();
  $('go').textContent = 'Entrar';
  $('warn').textContent = 'O resultado só aparece na revelação final. Se a página recarregar, é só digitar o código de novo.';
}

/* --- build:single (offline): digitação manual, o sexo nunca sai da memória --- */
function submitSecret() {
  const a = parseSecret($('s1').value), b = parseSecret($('s2').value);
  const n1 = limparNome($('nm').value), n2 = limparNome($('nm2').value);
  clearFields();
  if (!a || !b) { showErr('Não entendi. Digite menino ou menina nos dois campos.'); $('s1').focus(); return; }
  if (a !== b) { showErr('Os dois campos não batem. Digite de novo.'); $('s1').focus(); return; }
  if (!n1 || n1 !== n2) { showErr('Confira o nome: só letras, igual nos dois campos.'); $('s1').focus(); return; }
  SECRET = a; NOME = n1; REHEARSAL = false; $('keys').textContent = 'F: tela cheia';
  startGame('Segredo guardado. Pode devolver o notebook!');
}

/* --- build web: código secreto validado no servidor; depois disso o jogo não usa mais a rede --- */
const normCode = v => String(v).toUpperCase().replace(/[\s-]+/g, '');
let entrando = false;
async function submitCode() {
  if (entrando) return;
  const codigo = normCode($('code').value);
  if (codigo.length !== 6) { showErr('O código tem 6 letras e números. Confira e digite de novo.'); $('code').focus(); return; }
  entrando = true; $('go').disabled = true; $('go').textContent = 'Conferindo…'; showErr('');
  try {
    let res = null, corpo = null;
    const ctl = new AbortController(), limite = setTimeout(() => ctl.abort(), 10000);
    try {
      res = await fetch('/api/entrar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify({ codigo }), signal: ctl.signal });
      if (res.ok) corpo = await res.json();
    } catch (e) { res = null; } finally { clearTimeout(limite); }
    if (!res) { showErr('Sem conexão com o servidor. Confira a internet do notebook e tente de novo.'); return; }
    if (res.status === 404) { showErr('Código não encontrado. Confira as letras e os números e tente de novo.'); $('code').focus(); $('code').select(); return; }
    if (res.status === 429) { showErr('Muitas tentativas seguidas. Espere alguns minutos e tente de novo.'); return; }
    if (res.status >= 500) { showErr('O servidor está com problema. Tente de novo em instantes.'); return; }
    const sexo = res.ok && corpo && corpo.ok ? decodeSexo(corpo.r) : null;
    if (!sexo) { showErr('O servidor respondeu algo inesperado. Tente de novo.'); return; }
    const nome = decodeNome(corpo.n);
    if (nome === null) { showErr('O servidor respondeu algo inesperado. Tente de novo.'); return; }
    clearFields();
    SECRET = sexo; NOME = nome; REHEARSAL = false; $('keys').textContent = 'F: tela cheia';
    startGame('Código aceito. Boa sorte!');
  } finally { entrando = false; $('go').disabled = false; $('go').textContent = 'Entrar'; }
}

if (OFFLINE) {
  $('go').addEventListener('click', submitSecret);
  $('s1').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('s2').focus(); } });
  $('s2').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('nm').focus(); } });
  $('nm').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('nm2').focus(); } });
  $('nm2').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitSecret(); } });
} else {
  $('go').addEventListener('click', submitCode);
  $('code').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitCode(); } });
}
$('rehearsal').addEventListener('click', () => {
  clearFields();
  SECRET = Math.random() < 0.5 ? 'o' : 'a'; NOME = 'Nome do Bebê'; REHEARSAL = true; $('keys').textContent = 'F: tela cheia · N: pular fase (só no ensaio)';
  startGame('Modo ensaio: resultado sorteado, não vale.');
});
setTimeout(() => $(OFFLINE ? 's1' : 'code').focus(), 50);

/* =========================================================
   INÍCIO
   ========================================================= */
buildWorld();
buildPistas();
buildBonus();
buildOvo();
buildSkyline();
snapCamera();
buildSlots();
let acc = 0;
function loop(t) {
  const dt = Math.min(0.1, (t - lastFrame) / 1000); lastFrame = t; acc += dt;
  let guard = 0;
  while (acc >= 1 / 60 && guard++ < 6) { update(1 / 60); acc -= 1 / 60; }
  frame(dt);
  renderFrame();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
// DEV-HOOK-START
// Atalho para depurar no console do navegador (só no `npm run dev`): window.__game
// Também usado pelos testes automatizados (tests/simulate.mjs).
if (import.meta.env && import.meta.env.DEV) {
  window.__game = {
    players, blocks, solids, stage1, elev, simon, fin, pads, sweepers, plates, scene, camera,
    pistas, lanes, LANE, bonus, BON,            // novidades: pistas em tela dividida e fase bônus (ver PISTAS_LIGADAS e BONUS_LIGADO)
    musica: MUS,                                // trilha gerada da fase da Sofia (estado)
    ovo,                                        // três chaves e ovo dourado (ver CHAVES_LIGADAS)
    humano: { buildHuman: criaGente, buildHumanAntigo: buildHuman, buildHumanNovo, poseHuman, HUM, novos: PERSONAGENS_NOVOS },     // personagens com cara de gente (ver PERSONAGENS_LIGADOS)
    keys,
    update, frame, renderFrame,
    get state()    { return state; },
    get cur()      { return cur; },
    get SECRET()   { return SECRET; },
    get NOME()     { return NOME; },
    get revealed() { return revealed; },
    skip: debugSkip
  };
}
// DEV-HOOK-END
