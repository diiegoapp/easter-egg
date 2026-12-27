// Teste de fumaça: joga o jogo inteiro "por baixo dos panos" (sem navegador e sem GPU).
// Empacota src/main.js com esbuild, troca só o WebGLRenderer por um falso e simula as 5 fases + final,
// com login por código (fetch falso) e, no fim, o plano B offline (build:single). Uso: npm test
import { build } from 'esbuild';
import * as THREE from 'three';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { encodeSexo, encodeNome } from '../shared/codec.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cache = path.join(root, 'node_modules', '.cache', 'sim');
fs.mkdirSync(cache, { recursive: true });

// 1) "three" real, exceto o renderer (que precisa de GPU)
const realThree = path.join(root, 'node_modules', 'three', 'build', 'three.module.js').replace(/\\/g, '/');
const shim = path.join(cache, 'three-shim.mjs');
fs.writeFileSync(shim, `export * from '${realThree}';
export class WebGLRenderer { constructor() { this.shadowMap = {}; this.capabilities = { getMaxAnisotropy: () => 8 }; }
  setPixelRatio() {} setSize() {} render(sc, cam) { (globalThis.__desenhos ||= []).push(cam); } setViewport() {} setScissor() {} setScissorTest() {} }\n`);

// modo: 'development' (build web, login por código) ou 'single' (arquivo único offline, digitação manual)
const empacotar = (modo, outfile, chaves = {}) => build({
  entryPoints: [path.join(root, 'src', 'main.js')], bundle: true, format: 'esm', platform: 'node', target: 'esnext',
  outfile, logLevel: 'silent',
  loader: { '.css': 'empty', '.woff2': 'empty', '.woff': 'empty' },
  define: { 'import.meta.env': `{"DEV":true,"MODE":"${modo}"}`, 'import.meta.env.DEV': 'true', 'import.meta.env.MODE': `"${modo}"` },
  plugins: [{ name: 'three-shim', setup(b) { b.onResolve({ filter: /^three$/ }, () => ({ path: shim })); } },
    // troca o valor das chaves PISTAS_LIGADAS / BONUS_LIGADO no código-fonte, para testar o jogo com cada novidade desligada
    { name: 'chaves', setup(b) { b.onLoad({ filter: /src[\\/]main\.js$/ }, async a => { let t = await fs.promises.readFile(a.path, 'utf8'); for (const [k, v] of Object.entries(chaves)) { const r = new RegExp('const ' + k + ' = (true|false);'); if (!r.test(t)) throw new Error('chave não achada: ' + k); t = t.replace(r, 'const ' + k + ' = ' + v + ';'); } return { contents: t, loader: 'js', resolveDir: path.dirname(a.path) }; }); } }]
});
const out = path.join(cache, 'game.mjs');
await empacotar('development', out);

// 2) DOM e navegador falsos
const mkEl = () => {
  const cs = new Set(), filhos = {};
  return {
    style: { setProperty() {} }, children: [], className: '', textContent: '', value: '', hidden: false,
    classList: { add(...a) { a.forEach(x => cs.add(x)); }, remove(...a) { a.forEach(x => cs.delete(x)); },
      toggle(x, f) { const on = f === undefined ? !cs.has(x) : !!f; if (on) cs.add(x); else cs.delete(x); return on; }, contains: x => cs.has(x) },
    listeners: {},
    addEventListener(n, f) { this.listeners[n] = f; }, appendChild() {}, setAttribute() {}, focus() {}, blur() {}, select() {},
    remove() { this.removed = true; }, disabled: false,
    querySelector(s) { return filhos[s] || (filhos[s] = mkEl()); }, get offsetWidth() { return 0; }
  };
};
const els = {};
const ctx2d = new Proxy({}, {
  get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient') ? () => ({ addColorStop() {} }) : () => {}),
  set: (t, k, v) => { t[k] = v; return true; }
});
const win = { listeners: {}, innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
  addEventListener(n, f) { this.listeners[n] = f; } };
// observadores das regras fixas: o segredo não pode ir para console, cookie nem storage; depois do login não pode haver rede
const logsDoJogo = [];
for (const m of ['log', 'info', 'warn', 'error', 'debug']) console[m] = (...a) => { logsDoJogo.push(a.map(String).join(' ')); };
const out_ = s => process.stdout.write(s + '\n');
let toquesStorage = 0, escritasCookie = 0;
const storageFalso = new Proxy({}, { get: () => { toquesStorage++; return () => null; }, set: () => { toquesStorage++; return true; } });
win.localStorage = win.sessionStorage = storageFalso;
Object.defineProperty(globalThis, 'localStorage', { value: storageFalso, configurable: true });
Object.defineProperty(globalThis, 'sessionStorage', { value: storageFalso, configurable: true });

// fetch falso: o servidor "de mentira" conhece só o código K7M2PX (menina)
const CODIGO = 'K7M2PX';
const chamadas = []; let modoRede = 'ok';
globalThis.fetch = async (url, init = {}) => {
  chamadas.push({ url, body: init.body ? JSON.parse(init.body) : null });
  if (modoRede === 'rede') throw new TypeError('Failed to fetch');
  const resp = (status, obj) => ({ ok: status >= 200 && status < 300, status, json: async () => obj });
  if (modoRede === '404') return resp(404, { ok: false });
  if (modoRede === '429') return resp(429, { erro: 'muitas_tentativas' });
  if (modoRede === '500') return resp(500, { erro: 'erro_interno' });
  if (modoRede === 'lixo') return resp(200, { ok: true, r: 'isto-nao-e-valido' });
  const c = init.body ? JSON.parse(init.body).codigo : '';
  if (c !== CODIGO) return resp(404, { ok: false });
  const rnd = q => Array.from({ length: q }, () => (Math.random() * 256) | 0);
  return resp(200, { ok: true, r: encodeSexo('a', rnd(9)), n: encodeNome('Maria José', rnd(4)) });
};

// áudio falso: conta o que o jogo agenda (osciladores, ruído, ganhos) e deixa o relógio do áudio andar junto com o do teste
const audio = { osc: 0, gain: 0, fonte: 0, buf: 0, comp: 0, filtro: 0 }, relogios = [];
class ParamFalso { constructor(v = 0) { this.value = v; } setValueAtTime() { return this; } linearRampToValueAtTime() { return this; } exponentialRampToValueAtTime() { return this; } cancelScheduledValues() { return this; } }
const noFalso = () => ({ connect() {}, disconnect() {} });
win.AudioContext = class { constructor() { this.currentTime = 0; this.sampleRate = 8000; this.state = 'running'; this.destination = noFalso(); relogios.push(this); }
  resume() {} createOscillator() { audio.osc++; return { ...noFalso(), type: '', frequency: new ParamFalso(), start() {}, stop() {} }; }
  createGain() { audio.gain++; return { ...noFalso(), gain: new ParamFalso(1) }; }
  createBuffer(c, n) { audio.buf++; return { getChannelData: () => new Float32Array(n) }; }
  createBufferSource() { audio.fonte++; return { ...noFalso(), buffer: null, start() {}, stop() {} }; }
  createBiquadFilter() { audio.filtro++; return { ...noFalso(), type: '', frequency: { value: 0 } }; }
  createDynamicsCompressor() { audio.comp++; return noFalso(); } };
globalThis.window = win;
globalThis.document = {
  getElementById: id => els[id] || (els[id] = mkEl()),
  createElement: t => (t === 'canvas' ? { width: 0, height: 0, getContext: () => ctx2d } : mkEl()),
  activeElement: null, fonts: { load() {} },
  get cookie() { return ''; }, set cookie(v) { escritasCookie++; }
};
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [] }, configurable: true });
globalThis.requestAnimationFrame = () => {};
globalThis.setTimeout = () => 0;

await import(pathToFileURL(out).href);
const G = win.__game;
if (!G) { process.stderr.write('window.__game não foi exposto (veja o contrato no fim de src/main.js).'); process.exit(1); }

// 3) utilitários de teste
const dt = 1 / 60;
let frames = 0;                                                  // quadros simulados até agora (para medir tempos)
const step = n => { for (let i = 0; i < n; i++) { relogios.forEach(r => { r.currentTime += dt; }); G.update(dt); G.frame(dt); frames++; } };
let falhas = 0;
const check = (ok, msg) => { out_((ok ? 'OK    ' : 'FALHA ') + msg); if (!ok) falhas++; };
const key = (type, code) => win.listeners[type]({ code, target: { tagName: 'BODY' }, preventDefault() {} });
const tp = (p, x, z, y = 0) => { p.x = x; p.z = z; p.y = y; p.vx = p.vy = p.vz = 0; p.px = x; p.pz = z; };
const press = (codes, frames) => { codes.forEach(c => G.keys.add(c)); step(frames); codes.forEach(c => G.keys.delete(c)); };
// avança até a condição valer (ou até estourar o limite de quadros) e devolve se valeu
const ate = (cond, max = 600) => { for (let i = 0; i < max && !cond(); i++) step(1); return cond(); };
// quantas áreas (câmeras) o jogo desenha num quadro: 1 normal, 2 tela dividida, 3 nas transições
const desenhos = () => { globalThis.__desenhos = []; G.renderFrame(); return globalThis.__desenhos.length; };
const LANE_FIN = G.LANE.finZ;

// 4) cenário completo
check(G.state === 'secret' && els.manual.removed === true && !(els.byCode && els.byCode.removed), 'build web: tela inicial pede o código (campos de senha saem do DOM)');
const tentar = async v => { els.code.value = v; await els.go.listeners.click(); };
await tentar('K7M');
check(G.state === 'secret' && chamadas.length === 0 && /6 letras/.test(els.err.textContent), 'código curto é recusado sem chamar o servidor');
modoRede = 'rede'; await tentar(CODIGO);
check(G.state === 'secret' && /conex/i.test(els.err.textContent) && els.go.disabled === false, 'falha de conexão: mensagem clara e a tela continua');
modoRede = '404'; await tentar('ZZZZZ2');
check(G.state === 'secret' && /não encontrado/i.test(els.err.textContent), 'código errado (404): mensagem clara');
modoRede = '429'; await tentar(CODIGO);
check(G.state === 'secret' && /tentativas/i.test(els.err.textContent), 'limite de tentativas (429): mensagem clara');
modoRede = '500'; await tentar(CODIGO);
check(G.state === 'secret' && /servidor/i.test(els.err.textContent), 'erro do servidor (500): mensagem clara');
modoRede = 'lixo'; await tentar(CODIGO);
check(G.state === 'secret' && /inesperado/i.test(els.err.textContent) && G.SECRET === null, 'resposta fora do formato é recusada');
modoRede = 'ok'; const antes = chamadas.length;
els.code.value = ' k7m-2px ';
await Promise.all([els.go.listeners.click(), els.go.listeners.click()]);   // duplo clique
check(G.state === 'lobby' && G.SECRET === 'a', 'código certo (minúsculas, espaço e hífen) leva ao lobby com o sexo decodificado');
check(chamadas.length === antes + 1 && chamadas[antes].url === '/api/entrar' && chamadas[antes].body.codigo === CODIGO, 'chama /api/entrar uma vez só, com o código normalizado');
check(els.code.value === '', 'campo do código é apagado depois da validação');
check(G.NOME === 'Maria José', 'o nome do bebê chega decodificado, com acento');
const chamadasNoLogin = chamadas.length; modoRede = 'rede';                  // dali em diante a rede "cai": o jogo não pode depender dela
key('keydown', 'KeyA'); key('keyup', 'KeyA'); key('keydown', 'ArrowLeft'); key('keyup', 'ArrowLeft');
step(3);
check(G.state === 'countdown' && /Jogadores prontos\? Três chaves abrem o ovo dourado\./.test(els.aviso.textContent) && els.hint.textContent === 'Jogadores prontos? Três chaves abrem o ovo dourado.', 'abertura: "Jogadores prontos? Três chaves abrem o ovo dourado." no aviso e na dica');
step(197);
check(G.state === 'play', 'contagem regressiva leva ao jogo');
check(G.ovo.keys.length === 3 && G.ovo.hud.length === 3 && G.ovo.keys.every(k => !k.have) && G.ovo.hud.every(h => !/\bon\b/.test(h.className)), 'três espaços de chave na tela, todos vazios no começo');
check(G.blocks[5].mesh.visible === false && G.ovo.egg && G.ovo.egg.g.visible, 'o ovo dourado ocupa o lugar do último bloco');
{
  const matiz = c => { const h = { h: 0, s: 0, l: 0 }; c.getHSL(h); return h.s < 0.15 ? -1 : h.h * 360; };
  const cores = [G.ovo.egg.mat.color, G.ovo.egg.mat.emissive, ...G.ovo.keys.flatMap(k => [k.mat.color, k.mat.emissive]), ...G.ovo.egg.holes.map(h => h.ringM.color)];
  check(cores.every(c => { const m = matiz(c); return m < 0 || m < 190 || m > 345; }), 'antes da revelação nada de azul ou rosa no ovo e nas chaves (cores do material)');
}
const [P, M] = G.players;

press(['KeyW'], 60);
check(P.z < -5 && Math.abs(P.y) < 0.01, 'Papai anda para frente no chão');
press(['Space'], 8); check(P.y > 0.3, 'Papai pula'); step(60);
check(!!P.ground && Math.abs(P.y) < 0.01, 'Papai aterrissa');

tp(P, 0, -30); tp(M, 2, -29); step(5); press(['KeyW'], 180);
check(P.z > -33.5, 'a porta bloqueia a passagem');
tp(P, -6, -26); tp(M, 6, -26); step(200);
check(G.stage1.open, 'dois botões abrem a porta');
tp(P, -3, -41); tp(M, 3, -41); step(10);
check(G.blocks[0].active, 'bloco 0 fica ativo depois da porta');
tp(M, 0, -41); step(3); press(['Enter'], 14); step(40);
check(G.cur === 0, 'Mamãe não revela a letra do Papai');
tp(P, 0, -41); tp(M, 3, -38); step(3); press(['Space'], 14); step(40);
check(G.cur === 1 && G.blocks[0].revealed, 'Papai bate no bloco M');

const m1 = G.solids.find(s => s.moving && Math.abs(s.z + 57) < 0.1);
tp(P, 0, -57); step(2); P.x = m1.x; P.z = m1.z; P.y = m1.y + m1.hy; step(30);
check(P.ground === m1, 'Papai sobe na plataforma móvel');
const x0 = P.x - m1.x; step(90);
check(Math.abs(P.x - m1.x - x0) < 0.3, 'a plataforma carrega o jogador');
tp(P, 20, -60); P.y = -8.9; step(10);
check(P.y > -5, 'cair no vazio faz voltar ao último trecho firme');
tp(P, 0, -70); tp(M, 0, -52); step(5); press(['KeyW'], 120);
check(Math.hypot(P.x - M.x, P.z - M.z) <= 15.2, 'a corda limita a distância entre os dois');
tp(P, 2, -76); tp(M, 0, -80); step(5); press(['Enter'], 14); step(40);
check(G.cur === 2, 'Mamãe bate no bloco E');

// ---- novidade 1: pistas em tela dividida (entre a fase 2 e a fase 3) ----
const LN = G.lanes, L0 = LN[0], L1 = LN[1];
const solta = () => step(150);                                   // espera o tombo e a invulnerabilidade passarem
check(G.pistas.pending && !G.pistas.on && G.cur === 2, 'depois da letra E o trecho das pistas fica agendado');
check(ate(() => G.pistas.on, 400) && G.pistas.ph === 'enter', 'as pistas começam logo depois da letra');
check(Math.abs(P.x - L0.x0) < 5 && Math.abs(M.x - L1.x0) < 5 && P.x < -100 && M.x > 100, 'Papai vai para a pista da esquerda e Mamãe para a da direita');
const zIni = P.z; press(['KeyW'], 20);
check(Math.abs(P.z - zIni) < 0.3, 'enquanto as telas se abrem os jogadores esperam parados');
step(20);
check(desenhos() === 3, 'as telas se abrindo: 3 áreas desenhadas (mundo no meio, uma pista de cada lado)');
check(ate(() => G.pistas.ph === 'run', 200) && G.pistas.k === 0, 'depois da abertura o jogo valendo em tela dividida');
check(desenhos() === 2 && globalThis.__desenhos[0] !== globalThis.__desenhos[1], 'tela dividida: duas câmeras diferentes, uma para cada jogador');
press(['KeyW'], 60);
check(P.z < zIni - 3 && P.x < -100, 'na pista o Papai corre para frente');
check(Math.hypot(P.x - M.x, P.z - M.z) > 100 && P.x < -100, 'a corda entre os dois não vale nas pistas');
check(L0.hz.length >= 14 && L1.hz.length >= 14, 'as duas pistas têm obstáculos de verdade');
const tipos = L => new Set(L.hz.map(h => h.type));
check(['bug', 'cable', 'bsod'].every(t => tipos(L0).has(t)) && ['stamp', 'papers', 'clip', 'clock'].every(t => tipos(L1).has(t)), 'Papai: bugs, cabos e telas azuis. Mamãe: carimbos, pilhas de malas, malas/carrinhos rolando e relógio de embarque');

// obstáculos do Papai
const bug = L0.hz.find(h => h.type === 'bug');
tp(P, bug.x, bug.z, 1.5); step(2);
check(P.stun === 0, 'pular por cima do bug evita o tombo');
tp(P, bug.x, bug.z, 0); step(2);
check(P.stun > 0 && G.state === 'play', 'o bug derruba o Papai (e não existe game over)'); solta();
const cabo = L0.hz.find(h => h.type === 'cable');
let tombo = false; for (let i = 0; i < 900 && !tombo; i++) { tp(P, cabo.tx, cabo.z, 0); step(1); tombo = P.stun > 0; }
check(tombo, 'o cabo que balança derruba quem fica no caminho'); solta();
const tela = L0.hz.find(h => h.type === 'bsod'), q = tela.ps[0];
tp(P, L0.x0, tela.z); q.st = 'fall'; q.age = 1.4; q.x = P.x; q.z = P.z; q.g.visible = true; step(1);
check(q.dec.material.opacity > 0.4 && q.g.position.y > 0.3, 'a sombra de aviso aparece antes da tela azul chegar ao chão');
step(8);
check(P.stun >= 0.9 && P.flat > 0, 'a tela azul que cai amassa quem não saiu da sombra'); solta();

// ponto de retorno
tp(P, L0.x0, L0.cps[2] - 1); step(3);
check(L0.cp === 2 && P.safe.z === L0.cps[2] - 2, 'passar de um arco salva o ponto de retorno');
tp(P, L0.x0 + 30, L0.cps[2] - 5, -8.9); step(10);
check(P.y > -5 && Math.abs(P.z - (L0.cps[2] - 2)) < 1.5 && Math.abs(P.x - L0.x0) < 2, 'quem cai da pista volta ao último ponto de retorno'); solta();

// obstáculos da Mamãe
check(L1.hz.some(h => h.type === 'stamp' && h.kind === 'passaporte') && L1.hz.some(h => h.type === 'stamp' && h.kind === 'atrasado'), 'pista da Mamãe: carimbos de passaporte e placas "Voo atrasado"');
check(L1.hz.some(h => h.type === 'clip' && h.kind === 'mala') && L1.hz.some(h => h.type === 'clip' && h.kind === 'carrinho') && L1.hz.some(h => h.type === 'papers'), 'pista da Mamãe: malas com rodinhas, carrinhos de bagagem e pilhas de malas');
const carimbo = L1.hz.find(h => h.type === 'stamp');
L1.clock = 2.7 - carimbo.ph + carimbo.per * 3; tp(M, carimbo.sx, carimbo.z); step(2);
check(M.stun >= 0.9 && M.flat > 0, 'o carimbo gigante que bate amassa quem está embaixo'); solta();
const pilha = L1.hz.find(h => h.type === 'papers');
L1.clock = 5.2 - pilha.ph + pilha.per * 3; tp(M, pilha.sx, pilha.z); step(2);
check(M.stun > 0, 'a pilha de malas que desaba derruba quem está no caminho'); solta();
const clipe = L1.hz.find(h => h.type === 'clip');
tp(M, clipe.x, clipe.z); step(2);
check(M.stun > 0, 'o clipe que rola derruba a Mamãe'); solta();
const rel = L1.hz.find(h => h.type === 'clock');
L1.clock = -rel.ph / rel.sp; tp(M, L1.x0 + 1.7, rel.z); step(2);
check(M.stun > 0, 'o ponteiro do relógio de prazo derruba quem não pula'); solta();
check(G.state === 'play' && G.pistas.on, 'depois de todos os tombos o jogo segue, sem game over');

// chegada: quem chega primeiro segura ○ para deixar os obstáculos do outro mais lentos
G.keys.add('ShiftRight'); step(60); const lentaSemChegar = L0.slow; G.keys.delete('ShiftRight');
check(!L1.helping && lentaSemChegar > 0.95, 'segurar ○ antes de chegar não ajuda ninguém');
tp(P, L0.x0, LANE_FIN); step(3);
check(L0.arrived && !L1.arrived && L0.prog === 1, 'Papai chega ao fim da pista primeiro');
check(G.ovo.keys[0].have && !G.ovo.keys[1].have && /\bon\b/.test(G.ovo.hud[0].className) && !/\bon\b/.test(G.ovo.hud[1].className) && /Papai ganhou a chave/.test(els.aviso.textContent), 'o Papai ganha a chave no fim da pista dele (e a Mamãe ainda não)');
G.keys.add('KeyE'); step(90);
check(L0.helping && L1.slow < 0.6 && L0.slow > 0.95, 'Papai segura ○ no círculo: os obstáculos da Mamãe ficam mais lentos');
G.keys.delete('KeyE'); step(150);
check(!L0.helping && L1.slow > 0.95, 'soltou ○: os obstáculos voltam à velocidade normal');
tp(M, L1.x0, LANE_FIN); step(3);
check(L1.arrived, 'Mamãe chega ao fim da pista');
check(G.ovo.keys[1].have && /\bon\b/.test(G.ovo.hud[1].className) && !G.ovo.keys[2].have, 'a Mamãe ganha a chave no fim da pista dela (a da Sofia só no fim da fase dela)');
check(ate(() => G.pistas.ph === 'merge', 300), 'quando os dois chegam as telas começam a se juntar');
step(30);
check(desenhos() === 3 && G.pistas.k > 0 && G.pistas.k < 1, 'as telas se juntando: 3 áreas desenhadas (mundo crescendo no meio)');
check(ate(() => !G.pistas.on, 200) && G.pistas.done && G.pistas.k === 1, 'as telas se juntaram');
check(desenhos() === 1 && Math.abs(P.x) < 6 && Math.abs(P.z - (-89)) < 3 && Math.abs(M.x) < 6, 'os dois voltam juntos ao mundo, no começo da fase 3');
step(5); check(G.cur === 2 && Math.hypot(P.x - M.x, P.z - M.z) < 15.5, 'a corda volta a valer e a fase 3 segue de onde parou');


tp(M, 7, -89); tp(P, -4, -94, 0.65); step(5); step(240);
check(G.elev.h > 0.99, 'elevador sobe com o botão pressionado');
check(P.y > 4.5, 'Papai subiu no elevador');
tp(P, -4, -100, 4.65); step(5); press(['Space'], 14); step(40);
check(G.cur === 3, 'Papai bate no bloco N da saliência');

tp(P, 0, -114); tp(M, 2, -114); step(5);
let bateu = false; tp(P, 3, -120);
for (let i = 0; i < 400 && !bateu; i++) { step(1); if (P.stun > 0) bateu = true; }
check(bateu, 'a vassoura acerta e derruba o jogador');
step(120);
tp(P, 0, -141); tp(M, 3, -142.5); step(40); // fora do alcance da vassoura (raio 7); espera o atordoamento passar
check(G.blocks[3].active, 'bloco 3 fica ativo');
tp(M, 0, -141); step(3); press(['Enter'], 14); step(40);
check(G.cur === 4, 'Mamãe bate no bloco I');

tp(P, -4, -150); tp(M, 4, -150); step(5); step(120);
check(G.simon.state === 'show' || G.simon.state === 'pause', 'memória começa a mostrar a sequência');
step(480);
check(G.simon.state === 'input', 'memória espera os jogadores');
const seq = G.simon.seq.slice();
const errado = [0, 1, 2, 3].find(k => k !== seq[0]);
tp(M, 0, -150); step(2); tp(M, G.pads[errado].x, -156); step(3);
check(G.simon.state === 'retry', 'pad errado reinicia a sequência');
step(600);
check(G.simon.state === 'input', 'memória volta a pedir depois do replay');
for (const k of G.simon.seq.slice()) { tp(P, 0, -150); step(2); tp(P, G.pads[k].x, -156); step(3); }
check(G.simon.state === 'done', 'sequência certa conclui a fase');
tp(P, 0, -172); tp(M, 3, -170); step(5); press(['Space'], 14); step(40);
check(G.cur === 5, 'Papai bate no último N');

// ---- novidade 2: fase bônus da Sofia (depois da memória, antes do bloco final) ----
check(G.bonus.pending && !G.bonus.on && !G.bonus.done, 'depois da última letra o bônus fica agendado');
const osc0 = audio.osc;
check(ate(() => G.bonus.on, 400), 'o bônus da Sofia começa logo depois da letra');
check(G.bonus.char.tag === 'esporte' && !G.bonus.char.saia, 'na fase dela a Sofia usa o uniforme de vôlei');
check(G.musica.on && G.bonus.notes.length >= 30 && G.bonus.got === 0 && els.snotas.textContent === '♪ 0/' + G.bonus.notes.length, 'começa a trilha da Sofia e o contador de notas aparece zerado (♪ 0/' + G.bonus.notes.length + ')');
const S = G.bonus.s, X0 = G.BON.x0;
step(2);
check(/Sofia/.test(els.aviso.textContent) && /irmã mais velha/.test(els.aviso.textContent), 'aparece o aviso "Agora é a vez da Sofia, a irmã mais velha!"');
check(Math.abs(S.x - X0) < 0.5 && S.z > 0 && S.z < 3 && Math.abs(P.x) < 20, 'a Sofia começa no cenário dela (longe do mundo principal), no começo do percurso');
check(Math.abs(G.camera.position.x - X0) < 12 && Math.abs(G.camera.position.z - S.z) < 20, 'a câmera é só dela, em tela cheia, no cenário dela');
check(P.o.g.visible === false && M.o.g.visible === false && G.bonus.char.g.visible === true, 'Papai e Mamãe saem de cena e a Sofia aparece');
check(!G.blocks[5].active, 'o último bloco do mundo principal continua travado durante o bônus');
const zP = P.z, xP = P.x;
press(['KeyE', 'ShiftRight'], 10);
check(Math.abs(P.z - zP) < 0.01 && Math.abs(P.x - xP) < 0.01, 'os controles dos pais não movem ninguém no bônus');
const padS = { connected: true, index: 3, buttons: Array.from({ length: 16 }, () => ({ pressed: false })), axes: [0, 0, 0, 0] };
navigator.getGamepads = () => [null, null, null, padS];                                    // um controle qualquer, mesmo um terceiro
let minY = 0; const passo = n => { for (let i = 0; i < n; i++) { step(1); minY = Math.min(minY, S.y); } };
let zz = S.z; padS.axes[1] = -1; passo(30);
check(S.z < zz - 2, 'analógico para frente: a Sofia anda');
zz = S.z; const xx = S.x; padS.axes[1] = 0; padS.axes[0] = 1; passo(20);
check(S.x > xx + 1 && Math.abs(S.z - zz) < 0.5, 'analógico para o lado: a Sofia vai para o lado');
padS.axes[0] = 0; passo(30);
padS.buttons[1].pressed = true; passo(6); padS.buttons[1].pressed = false; passo(10);
check(G.bonus.jumps === 0 && S.y === 0, 'só o ✕ pula: o ○ não faz nada');
padS.buttons[0].pressed = true; passo(8);
check(S.y > 0.3 && G.bonus.jumps === 1, '✕ pula');
padS.buttons[0].pressed = false; passo(60);
// notas musicais: tocar numa nota (na altura do corpo) coleta; o contador sobe; sem som de perda e sem obrigação
const nota = G.bonus.notes.find(n => !n.got && n.z < -20), gN = G.bonus.got;
Object.assign(S, { x: nota.x, z: nota.z, y: Math.max(0, nota.y - 1.0), vx: 0, vy: 0, vz: 0, stun: 0, invul: 0 }); passo(1);
check(nota.got && G.bonus.got >= gN + 1 && els.snotas.textContent === '♪ ' + G.bonus.got + '/' + G.bonus.notes.length, 'tocar numa nota musical coleta e o contador sobe (♪ ' + G.bonus.got + '/' + G.bonus.notes.length + ')');
passo(30); check(!nota.g.visible, 'a nota coletada some');
const gN2 = G.bonus.got; Object.assign(S, { x: nota.x, z: nota.z, y: 0, vx: 0, vy: 0, vz: 0 }); passo(2);
check(G.bonus.got === gN2, 'a mesma nota não conta duas vezes');
const alta = G.bonus.notes.find(n => !n.got && n.y > 2.5 && n.z < -20);
if (alta) { Object.assign(S, { x: alta.x, z: alta.z, y: 0, vx: 0, vy: 0, vz: 0, stun: 0, invul: 0 }); const g3 = G.bonus.got; passo(1); check(!alta.got && G.bonus.got === g3, 'as notas altas (dos arcos) só se pega pulando'); }
// bater numa rede de vôlei só empurra um pouco: sem perder, sem game over
const tijolo = G.bonus.hz.find(h => h.type === 'rede');
Object.assign(S, { x: tijolo.x, z: tijolo.z + 3, y: 0, vx: 0, vy: 0, vz: 0, stun: 0, invul: 0 });
const b0 = G.bonus.bumps; padS.axes[1] = -1;
check(ate(() => G.bonus.bumps > b0, 120), 'andar de frente numa rede de vôlei dá uma batida');
check(S.vz > 1 && S.stun > 0, 'a batida só empurra a Sofia um pouco para trás');
step(15); padS.axes[1] = 0; passo(40);
check(S.z > tijolo.z + 0.9 && G.state === 'play' && G.bonus.on, 'depois da batida ela segue no jogo (nada de perder)');
Object.assign(S, { x: tijolo.x, z: tijolo.z + 4, y: 0, vx: 0, vy: 0, vz: 0, stun: 0, invul: 0 });
const b1 = G.bonus.bumps; padS.axes[1] = -1; let pulou = false;
for (let i = 0; i < 90 && S.z > tijolo.z - 2.5; i++) { const pular = S.z - tijolo.z < 2.4 && S.ground && !pulou; if (pular) pulou = true; padS.buttons[0].pressed = pular || (pulou && S.y > 0); passo(1); }
padS.buttons[0].pressed = false; padS.axes[1] = 0; passo(20);
check(pulou && G.bonus.bumps === b1 && S.z < tijolo.z - 1, 'pulando com o ✕ na hora certa ela passa por cima da rede sem bater');
// 5 segundos sem comando: ela segue e pula sozinha
Object.assign(S, { x: X0, z: -41, y: 0, vx: 0, vy: 0, vz: 0, stun: 0, invul: 0 });
G.bonus.idle = 0; const j0 = G.bonus.jumps, b2 = G.bonus.bumps; passo(60 * 4);
check(!G.bonus.auto && Math.abs(S.z + 41) < 0.5, 'antes dos 5 segundos sem comando a Sofia fica parada');
passo(60 * 2);
check(G.bonus.auto && S.z < -41.5, 'depois de 5 s sem comando ela segue sozinha');
passo(60 * 2);
check(G.bonus.jumps > j0 && G.bonus.bumps === b2 && S.z < -48, 'sozinha ela também pula na frente dos obstáculos (pulos ' + (G.bonus.jumps - j0) + ', batidas ' + (G.bonus.bumps - b2) + ', z ' + S.z.toFixed(1) + ')');
check(minY >= 0, 'não há buracos: a Sofia nunca cai abaixo do chão');
// fim do percurso: vai até os balões; só o ✕ estoura, um por apertada
Object.assign(S, { x: X0 + 1, z: -G.BON.len + 1, y: 0, vx: 0, vy: 0, vz: 0, stun: 0, invul: 0 });
check(ate(() => G.bonus.ph === 'walk', 200), 'ao cruzar a linha de chegada ela vai até os balões');
check(ate(() => G.bonus.ph === 'pop', 60 * 8), 'e para diante do último bloco para estourar os balões');
check(G.bonus.balloons.filter(b => b.g.visible).length === G.BON.n, 'os 8 balões aparecem presos ao bloco');
check(G.musica.on && G.musica.step > 100 && audio.osc - osc0 > 100, 'a trilha gerada toca durante a fase (' + G.musica.step + ' passos, ' + (audio.osc - osc0) + ' osciladores agendados)');
G.bonus.idle = 0; padS.buttons[1].pressed = true; passo(8); padS.buttons[1].pressed = false; passo(8);
check(G.bonus.popped === 0, 'cortada: o ○ não faz nada');
press(['Space'], 8); check(G.bonus.popped === 1, 'o ✕ (Espaço) dá uma cortada: a bola sai da Sofia rumo a um balão');
check(G.bonus.balls.some(q => q.on && q.m.visible) && G.bonus.bursts === 0, 'a bola da cortada está voando e o balão ainda não estourou');
step(30); check(G.bonus.bursts === 1 && G.bonus.balloons.filter(b => b.g.visible).length === G.BON.n - 1, 'a bola chega e o balão estoura');
press(['Enter'], 8); check(G.bonus.popped === 2, 'Enter dá outra cortada');
press(['Space'], 120); check(G.bonus.popped === 3, 'segurar o botão não dá mais de uma cortada');
padS.buttons[0].pressed = true; passo(6); padS.buttons[0].pressed = false; passo(40);
check(G.bonus.popped === 4 && G.bonus.bursts === 4 && G.bonus.balloons.filter(b => b.popped).length === 4 && G.bonus.balloons.filter(b => b.g.visible).length === 4, 'o ✕ de um controle estoura um; os estourados somem e os outros continuam');
navigator.getGamepads = () => [];
check(G.bonus.got > 0 && G.bonus.got < G.bonus.notes.length, 'as notas são só bônus: terminar não exige pegar todas (' + G.bonus.got + '/' + G.bonus.notes.length + ')');
check(ate(() => G.bonus.done, 60 * 30) && !G.bonus.on && G.bonus.popped === G.BON.n && G.bonus.bursts === G.BON.n, 'sem comando ela dá as cortadas que faltam sozinha, todos os balões estouram e o bônus termina');
check(!G.musica.on && !G.bonus.balls.some(q => q.m.visible), 'a trilha para no fim da fase');
step(3); P.invul = M.invul = 0; step(2);
check(P.o.g.visible && M.o.g.visible && Math.abs(G.camera.position.x) < 80, 'Papai e Mamãe voltam à cena e a câmera volta ao mundo principal');
check(G.cur === 5 && G.state === 'play' && !G.blocks[5].active, 'o bônus não perde nem avança nenhuma letra; o último bloco (ovo) ainda espera as chaves');

// ---- três chaves e ovo dourado: a) Sofia, b) devolver o controle, c) Papai e Mamãe, d) quebrar o selo ----
const OV = G.ovo, ovoZ = G.blocks[5].z;
check(OV.keys[2].have && !OV.keys[2].inside && OV.on && OV.ph === 'sofia', 'a Sofia ganhou a chave no fim da fase dela; (a) agora é a vez dela colocar a chave');
check(/\bon\b/.test(OV.hud[2].className) && !/\bin\b/.test(OV.hud[2].className), 'o espaço da chave da Sofia acende na tela');
check(Math.abs(G.camera.position.x) < 6 && Math.abs(G.camera.position.z - (ovoZ + 10.5)) < 3.5 && G.camera.position.y > 3, 'a câmera vai ao ovo (z ' + G.camera.position.z.toFixed(1) + ')');
check(/Sofia, coloque sua chave!/.test(els.aviso.textContent), 'aviso "Sofia, coloque sua chave!"');
step(60);
check(G.bonus.char.g.visible && Math.abs(G.bonus.s.x) < 1 && G.bonus.s.z > ovoZ + 2 && G.bonus.s.z < ovoZ + 6 && P.o.g.visible && M.o.g.visible, 'a Sofia aparece em frente ao ovo, entre o Papai e a Mamãe');

press(['KeyE', 'ShiftRight'], 8); press(['Space', 'Enter'].slice(0, 0), 1);
check(OV.ph === 'sofia' && OV.keys[0].u < 0 && OV.keys[1].u < 0, 'nessa etapa só a Sofia coloca chave (o ○ dos pais não faz nada)');
const padO = { connected: true, index: 3, buttons: Array.from({ length: 16 }, () => ({ pressed: false })), axes: [0, 0, 0, 0] };
navigator.getGamepads = () => [null, null, null, padO];
padO.buttons[1].pressed = true; step(4); padO.buttons[1].pressed = false; step(4);
check(OV.ph === 'sofia', 'só o ✕ coloca a chave: o ○ não');
padO.buttons[0].pressed = true; step(3); padO.buttons[0].pressed = false; step(10);
check(OV.keys[2].u >= 0 && OV.keys[2].u < 1 && OV.keys[2].g.visible && OV.ph === 'volta', '✕ em qualquer controle: a chave da Sofia sai voando até o ovo');
check(ate(() => OV.keys[2].inside, 90) && /\bin\b/.test(OV.hud[2].className) && OV.egg.holes[2].ringM.color.getHexString() === 'ffd23f', 'a chave da Sofia entra no ovo e a fechadura acende (ouro)');
step(10);
check(/Devolva o controle ao papai e à mamãe/.test(els.aviso.textContent), '(b) aviso "Devolva o controle ao papai e à mamãe"');
check(ate(() => OV.ph === 'pais', 300) && OV.on && !G.blocks[5].active, '(c) agora é a vez do Papai e da Mamãe; o ovo continua trancado');
press(['Space'], 4); step(4);
check(OV.keys[0].u >= 0 && OV.keys[1].u < 0 && /Falta a Mamãe/.test(els.hint.textContent), 'o Papai aperta ✕ (Espaço) no controle dele: a chave dele voa; falta a da Mamãe');
check(ate(() => OV.keys[0].inside, 90) && !OV.done && !G.blocks[5].active, 'a chave do Papai entra e o ovo ainda espera a Mamãe');
press(['Enter'], 4);
check(ate(() => OV.keys[1].inside, 90) && OV.egg.holes[1].ringM.color.getHexString() === 'f4f1e4' && OV.egg.holes[0].ringM.color.getHexString() === 'ff9a3c', 'a Mamãe aperta ✕ (Enter): a chave dela entra (prata) e a do Papai está lá (cobre)');
check(ate(() => OV.done, 30) && !OV.on && OV.ph === 'pronto' && OV.hud.every(h => /\bin\b/.test(h.className)), 'as três chaves estão no ovo e os três espaços acendem');
check(ate(() => G.blocks[5].active, 5) && /Os dois pulem embaixo/.test(els.hint.textContent), '(d) o ovo fica ativo: os dois quebram o selo com a mecânica de sempre');
navigator.getGamepads = () => [];

const toastAntes = els.toast.textContent;
press(['ShiftLeft', 'KeyN'], 150);
check(G.cur === 5 && G.state === 'play' && !G.fin.unlocked, 'atalho de emergência não vale no bloco final');

tp(P, -0.4, -196); tp(M, 0.4, -196); step(5); press(['Space', 'Enter'], 14); step(40);
check(G.fin.unlocked, 'pulo sincronizado quebra o selo');
tp(P, -4.5, -199); tp(M, 4.5, -199); step(5); press(['KeyE', 'ShiftRight'], 190);
check(G.state === 'reveal', 'segurar juntos por 3s inicia a revelação');
check(G.ovo.egg.crack.visible && G.ovo.egg.crack.geometry.drawRange.count > 0, 'ao segurar juntos o ovo racha (a rachadura em zigue-zague aparece)');
step(114);
check(G.revealed && G.blocks[5].mesh.visible && G.ovo.egg.upper.position.x > 0.5 && G.ovo.egg.lower.position.x < -0.3, 'a revelação acontece: o ovo se abre (as metades se separam) e sai o ' + (G.SECRET === 'o' ? 'O' : 'A') + ' (resultado: ' + (G.SECRET === 'o' ? 'menino' : 'menina') + ')');
check(G.bonus.char.g.visible && Math.abs(G.bonus.s.x) < 2 && G.bonus.s.z < ovoZ - 2, 'a Sofia aparece ao lado dos pais na revelação');
step(66);
const letreiro = els.banner, cl = c => letreiro.classList.contains(c);
check(cl('on') && !cl('nome') && !cl('mini') && letreiro.querySelector('.b2').textContent === 'MENINA!' && letreiro.querySelector('.b1').textContent === 'É uma', 'revelação: primeiro só "É uma menina!" aparece grande');
check(letreiro.querySelector('.bn').textContent === 'Maria José', 'o nome do bebê já está no letreiro (escondido até o segundo tempo)');
step(60);
check(cl('on') && cl('nome') && !cl('mini'), 'cerca de 3 s depois o sexo encolhe e o nome entra como o maior elemento');
step(60 * 6);
check(cl('on') && cl('nome') && cl('mini'), 'depois o letreiro sobe e encolhe (no topo o nome continua maior que o sexo)');
press(['ShiftLeft', 'KeyN'], 150);
check(G.state === 'reveal' && G.cur === 5, 'atalho de emergência não vale na revelação');

step(60); key('keydown', 'KeyR');
check(G.state === 'countdown', 'R reinicia o jogo depois da revelação (sem pedir o código de novo)');
step(2);
check(Math.abs(G.camera.position.x) < 8 && G.camera.position.z > -6 && G.camera.position.z < 25, 'depois do R a câmera volta ao começo do jogo, atrás dos jogadores (z ' + G.camera.position.z.toFixed(1) + ')');
const faixaR = G.scene.children.find(o => o.userData && o.userData.placaInicio);
check(G.camera.position.y < 10 && (!faixaR.visible || faixaR.material.opacity < 0.1 || G.camera.position.z > 0), 'depois do R a câmera está na altura normal e a faixa do início não tapa a tela');
step(200);
check(G.state === 'play' && G.cur === 0, 'o jogo reiniciado volta a jogar');
check(!G.pistas.done && !G.pistas.on && !G.pistas.pending && !G.bonus.done && !G.bonus.on && !G.bonus.pending, 'ao reiniciar, as pistas e o bônus voltam ao começo');

// atalho de emergência (jogo real): Shift esquerdo + N por 2 s
press(['ShiftLeft', 'KeyN'], 90); step(2);
check(G.cur === 0, 'segurar Shift esquerdo + N por menos de 2 s não pula');
press(['KeyN'], 150); step(2);
check(G.cur === 0, 'só o N (sem Shift esquerdo) não pula');
press(['ShiftLeft', 'KeyN'], 130); step(2);
check(G.cur === 1 && G.blocks[0].revealed, 'segurar Shift esquerdo + N por 2 s pula a fase atual');
check(els.toast.textContent === toastAntes, 'o atalho de emergência não mostra aviso na tela');
press(['ShiftLeft', 'KeyN'], 400); step(2);
check(G.cur === 2, 'segurar sem soltar pula uma fase só (precisa soltar para repetir)');
check(G.pistas.pending || G.pistas.on, 'depois da letra E vêm as pistas (mesmo sem ninguém jogar)');
press(['ShiftLeft', 'KeyN'], 130); step(2);
check(G.cur === 2 && !G.pistas.pending && (G.pistas.done || G.pistas.ph === 'merge'), 'o atalho de emergência também pula as pistas, sem avançar a fase');
ate(() => !G.pistas.on, 200);
for (let i = 0; i < 3; i++) { press(['ShiftLeft', 'KeyN'], 130); step(2); }
check(G.cur === 5 && G.state === 'play' && G.bonus.pending, 'pula até a última letra; vem o bônus da irmã mais velha');
press(['ShiftLeft', 'KeyN'], 130); step(2);
check(G.cur === 5 && G.bonus.done && !G.bonus.pending && !G.bonus.on && G.ovo.on, 'o atalho de emergência também pula o bônus (e vão para as chaves)');
press(['ShiftLeft', 'KeyN'], 130); step(2);
check(G.cur === 5 && G.ovo.done && !G.ovo.on && G.ovo.keys.every(k => k.inside), 'o atalho de emergência também pula a colocação das chaves');
press(['ShiftLeft', 'KeyN'], 130); step(2);
check(G.cur === 5 && G.state === 'play', 'no bloco final o atalho já não pula');

// ensaio: continua igual (N pula na hora) e não precisa de rede
els.rehearsal.listeners.click();
check(G.state === 'lobby' && ['o', 'a'].includes(G.SECRET), 'botão de ensaio continua funcionando');
step(200); key('keydown', 'KeyN'); key('keyup', 'KeyN');
check(G.state === 'play' && G.cur === 1, 'no ensaio a tecla N pula a fase na hora');

// ensaio com as novidades: N pula as pistas e o bônus; sem apertar nada o bônus termina sozinho
const tN = () => { key('keydown', 'KeyN'); key('keyup', 'KeyN'); step(2); };
tN(); check(G.cur === 2 && G.pistas.pending, 'ensaio: depois da letra E vêm as pistas');
tN(); check(G.cur === 2 && G.pistas.done && !G.pistas.pending, 'ensaio: N pula as pistas');
tN(); tN(); tN(); check(G.cur === 5 && G.bonus.pending, 'ensaio: depois da última letra vem o bônus');
check(ate(() => G.bonus.on, 400), 'ensaio: o bônus começa');
const fbE = frames; let minYE = 0;
check(ate(() => { minYE = Math.min(minYE, G.bonus.s.y); return G.bonus.ph === 'walk'; }, 60 * 90), 'ensaio: sem ninguém mexer a Sofia chega ao fim do percurso sozinha');
const tRun = (frames - fbE) / 60;
check(tRun >= 45 && tRun <= 62, 'ensaio: o percurso dura de 45 a 60 s mesmo sem ninguém mexer (' + tRun.toFixed(1) + ' s, ' + G.bonus.bumps + ' batidas, ' + G.bonus.jumps + ' pulos)');
check(minYE >= 0, 'ensaio: sem buracos (a Sofia nunca passa do chão)');
check(ate(() => G.bonus.done, 60 * 40) && G.bonus.bursts === G.BON.n && !G.musica.on, 'ensaio: ela estoura os balões sozinha, a música para e o bônus termina (' + ((frames - fbE) / 60).toFixed(1) + ' s no total)');
check(G.ovo.on && G.ovo.ph === 'sofia' && !G.blocks[5].active, 'ensaio: terminado o bônus a câmera vai ao ovo e o último bloco continua trancado');
const fo = frames;
check(ate(() => G.ovo.ph === 'volta', 60 * 17) && (frames - fo) / 60 > 14.5 && (frames - fo) / 60 < 16.5, 'ensaio: se ninguém apertar em 15 s a chave da Sofia entra sozinha (' + ((frames - fo) / 60).toFixed(1) + ' s)');
check(ate(() => G.ovo.ph === 'pais', 60 * 8), 'ensaio: depois da Sofia vem a vez do Papai e da Mamãe');
const fo2 = frames;
check(ate(() => G.ovo.done, 60 * 20) && (frames - fo2) / 60 > 14.5 && (frames - fo2) / 60 < 17.5 && G.ovo.keys.every(k => k.inside), 'ensaio: se ninguém apertar em 15 s as chaves do Papai e da Mamãe entram sozinhas (' + ((frames - fo2) / 60).toFixed(1) + ' s)');
check(ate(() => G.blocks[5].active, 5), 'ensaio: com as três chaves no ovo o último bloco (ovo) fica ativo');

// chaves das novidades: com cada uma desligada o jogo volta ao fluxo anterior
let variante = 0;
async function jogoComChaves(chaves) {
  const arq = path.join(cache, 'game-chaves.mjs'); await empacotar('development', arq, chaves);
  await import(pathToFileURL(arq).href + '?v=' + (++variante));            // a "?v=" faz cada import ser uma cópia nova do jogo
  const g = win.__game, passo = n => { for (let i = 0; i < n; i++) { g.update(dt); g.frame(dt); } };
  els.rehearsal.listeners.click();
  key('keydown', 'KeyA'); key('keyup', 'KeyA'); key('keydown', 'ArrowLeft'); key('keyup', 'ArrowLeft');
  passo(200);
  let pistas = false, bonus = false, ovo = false;
  for (let i = 0; i < 5; i++) {
    g.skip(); passo(2);
    if (g.pistas.pending) { pistas = true; g.skip(); passo(2); }
    if (g.bonus.pending) { bonus = true; g.skip(); passo(2); }
    if (g.ovo.pending || g.ovo.on) { ovo = true; g.skip(); passo(2); }
  }
  passo(5);
  return { g, pistas, bonus, ovo, cur: g.cur, final: g.blocks[5].active, naTela: g.pistas.on || g.bonus.on || g.ovo.on };
}
const semNada = await jogoComChaves({ PISTAS_LIGADAS: false, BONUS_LIGADO: false });
check(!semNada.pistas && !semNada.bonus && semNada.ovo && semNada.cur === 5 && semNada.final && !semNada.naTela, 'com PISTAS_LIGADAS e BONUS_LIGADO desligadas ficam as 5 fases e o ovo (as chaves entram) antes do bloco final');
check(semNada.g.ovo.keys.every(k => k.inside) && semNada.g.ovo.done, 'sem o bônus a chave da Sofia é entregue sozinha e entra no ovo junto com as outras');
const tudoOff = await jogoComChaves({ PISTAS_LIGADAS: false, BONUS_LIGADO: false, CHAVES_LIGADAS: false });
check(!tudoOff.pistas && !tudoOff.bonus && !tudoOff.ovo && tudoOff.cur === 5 && tudoOff.final && !tudoOff.naTela, 'com as três chaves desligadas o jogo volta ao fluxo antigo (5 fases e bloco final direto)');
check(tudoOff.g.ovo.keys.length === 0 && tudoOff.g.ovo.egg === null && tudoOff.g.ovo.hud.length === 0 && tudoOff.g.blocks[5].mesh.visible === true, 'sem CHAVES_LIGADAS não há ovo, nem chaves, nem espaços na tela: o último bloco é o cubo de sempre');
check(semNada.g.lanes[0].hz.length === 0 && semNada.g.solids.length === G.solids.length - 10, 'com PISTAS_LIGADAS desligada as pistas nem são construídas');
const tiposSofia = new Set(G.bonus.hz.map(h => h.type));
check(['rede', 'bola', 'disco'].every(t => tiposSofia.has(t)) && tiposSofia.size === 3, 'obstáculos da Sofia: redes baixas, bolas de vôlei quicando e discos de vinil girando');
const soBonus = await jogoComChaves({ PISTAS_LIGADAS: false });
check(!soBonus.pistas && soBonus.bonus && soBonus.ovo && soBonus.cur === 5 && soBonus.final, 'só PISTAS_LIGADAS desligada: o bônus e o ovo continuam e as pistas somem');
const soPistas = await jogoComChaves({ BONUS_LIGADO: false });
check(soPistas.pistas && !soPistas.bonus && soPistas.ovo && soPistas.cur === 5 && soPistas.final, 'só BONUS_LIGADO desligada: as pistas e o ovo continuam e o bônus some');
const soChaves = await jogoComChaves({ CHAVES_LIGADAS: false });
check(soChaves.pistas && soChaves.bonus && !soChaves.ovo && soChaves.cur === 5 && soChaves.final && soChaves.g.ovo.keys.length === 0, 'só CHAVES_LIGADAS desligada: pistas e bônus continuam e o bloco final volta ao cubo');
check(soPistas.g.bonus.hz.length === 0 && soPistas.g.bonus.char === null && soPistas.g.scene.children.length < G.scene.children.length, 'com BONUS_LIGADO desligada o cenário da Sofia nem é construído');

// personagens com cara de gente (PERSONAGENS_LIGADOS), modelo anterior (PERSONAGENS_NOVOS desligada): proporção, rosto, cores, cabelo e as animações
{
  const arq = path.join(cache, 'game-gente.mjs'); await empacotar('development', arq, { PERSONAGENS_NOVOS: false });
  await import(pathToFileURL(arq).href + '?v=' + (++variante));
  const g = win.__game, passoH = n => { for (let i = 0; i < n; i++) { g.update(dt); g.frame(dt); } };
  els.rehearsal.listeners.click(); key('keydown', 'KeyA'); key('keyup', 'KeyA'); key('keydown', 'ArrowLeft'); key('keyup', 'ArrowLeft');
  passoH(200);
  const Pp = g.players[0], Mm = g.players[1], rp = Pp.o, rm = Mm.o, rs = g.bonus.char;
  const lum = hex => { const n = parseInt(hex.slice(1), 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
  check(rp.human && rm.human && rs.human && !rp.novo && !rs.novo && rp.kind === 'papai' && rm.kind === 'mamae' && rs.kind === 'sofia', 'PERSONAGENS_NOVOS desligada: os três usam a rig de gente anterior (Papai, Mamãe e Sofia)');
  check([rp, rm, rs].every(r => r.hipL && r.hipR && r.kneeL && r.kneeR && r.ankleL && r.ankleR && r.shoL && r.shoR && r.elbL && r.elbR && r.torso && r.head && r.pelvis), 'braços e pernas articulados: ombro, cotovelo, quadril, joelho e tornozelo, mais tronco e cabeça');
  check([rp, rm, rs].every(r => r.head.children.length >= 5 && r.eyes.children.length >= 1 && r.brows.children.length >= 1 && r.mouth.children.length >= 1), 'rosto com olhos, sobrancelhas, nariz e boca');
  check([rp, rm, rs].every(r => r.dim.cabeca / r.dim.altura < 0.24 && r.dim.altura > 1.3), 'proporção de gente: a cabeça é menos de um quarto da altura (' + [rp, rm, rs].map(r => (r.dim.cabeca / r.dim.altura).toFixed(2)).join(' / ') + '; antes era 0,46)');
  const altS = rs.dim.altura * rs.g.scale.y;
  check(rp.dim.altura > rm.dim.altura && rm.dim.altura > altS && altS < rm.dim.altura * 0.9, 'a Sofia é menor que os pais (' + rp.dim.altura.toFixed(2) + ' / ' + rm.dim.altura.toFixed(2) + ' / ' + altS.toFixed(2) + ')');
  check(lum(rp.info.pele) < lum(rm.info.pele) && lum(rp.info.pele) < lum(rs.info.pele) && lum(rm.info.pele) > 0.35 && lum(rp.info.pele) > 0.3, 'pele: Papai morena média, Mamãe e Sofia mais claras (' + [rp, rm, rs].map(r => r.info.pele).join(' ') + ')');
  check(lum(rp.info.cabelo) < 0.13 && rp.info.barba === true && !rm.info.barba && !rs.info.barba, 'Papai: cabelo castanho quase preto (' + rp.info.cabelo + ') e barba cheia escura; os outros dois não têm barba');
  check(rm.info.cachos >= 60 && rm.info.luzes >= 6 && lum(rm.info.cabelo) > 0.18 && lum(rm.info.cabelo) < 0.35, 'Mamãe: cabelo cacheado castanho com luzes douradas (' + rm.info.cachos + ' cachos, ' + rm.info.luzes + ' dourados)');
  check(!!rs.tail && !rp.tail && !rm.tail && lum(rs.info.cabelo) < 0.16, 'Sofia: rabo de cavalo e cabelo castanho-escuro');
  check(rm.info.cachos > 0 && new THREE.Box3().setFromObject(rm.head).getSize(new THREE.Vector3()).x > 0.38 && new THREE.Box3().setFromObject(rp.head).getSize(new THREE.Vector3()).y > 0.32, 'cachos e barba dão volume visível à cabeça (reconhecíveis de longe)');

  const pe = r => { r.g.updateMatrixWorld(true); const v = new THREE.Vector3(); return Math.min(r.ankleL.getWorldPosition(v).y, r.ankleR.getWorldPosition(v.clone()).y) - HUM_T - r.g.position.y; };
  const HUM_T = g.humano.HUM.tornozelo;
  check(Math.abs(pe(rp)) < 0.03 && Math.abs(pe(rm)) < 0.03, 'parados, os pés tocam o chão (' + pe(rp).toFixed(3) + ')');
  // andar
  g.keys.add('KeyW'); passoH(26);
  const a1 = { l: rp.hipL.rotation.x, r: rp.hipR.rotation.x, bl: rp.shoL.rotation.x, br: rp.shoR.rotation.x, p: pe(rp) };
  check(Math.abs(a1.l) > 0.15 && Math.sign(a1.l) !== Math.sign(a1.r) && Math.sign(a1.bl) !== Math.sign(a1.l), 'andar: pernas se alternam e os braços balançam ao contrário das pernas');
  check(Math.abs(a1.p) < 0.03, 'andando, o pé de baixo continua no chão (' + a1.p.toFixed(3) + ')');
  let kmax = 0, pmin = 9, pmax = -9; for (let i = 0; i < 40; i++) { passoH(1); kmax = Math.max(kmax, rp.kneeL.rotation.x, rp.kneeR.rotation.x); pmin = Math.min(pmin, rp.pelvis.position.y); pmax = Math.max(pmax, rp.pelvis.position.y); }
  check(kmax > 0.5 && pmax - pmin > 0.03, 'andar: os joelhos dobram (' + kmax.toFixed(2) + ' rad) e o quadril sobe e desce (' + (pmax - pmin).toFixed(2) + ')');
  g.keys.delete('KeyW'); passoH(40);
  // pular
  g.keys.add('Space'); passoH(10);
  check(!Pp.ground && rp.shoL.rotation.x < -2 && rp.shoR.rotation.x < -2 && Math.abs(rp.kneeL.rotation.x) > 0.3, 'pular: no ar os braços sobem e um joelho dobra');
  g.keys.delete('Space'); passoH(70);
  // segurar (○)
  g.keys.add('KeyE'); passoH(8);
  check(Pp.ground && Math.abs(rp.shoL.rotation.x + 1.15) < 0.12 && rp.elbL.rotation.x < -0.7 && rp.kneeL.rotation.x > 0.4 && rp.pelvis.position.y < HUM_T + 0.7, 'segurar ○: agacha e estica os braços firmes à frente');
  g.keys.delete('KeyE'); passoH(10);
  g.keys.add('ShiftRight'); passoH(8);
  check(Math.abs(rm.shoL.rotation.x + 1.15) < 0.12, 'segurar ○ também com a Mamãe (cada um com o seu controle)'); g.keys.delete('ShiftRight'); passoH(10);
  // comemorar (função da pose) e piscar
  g.humano.poseHuman(rm, { ph: 0, sp: 0, air: false, vy: 0, hold: false, cel: true, t: 1.2 });
  check(rm.shoL.rotation.x < -2.3 && rm.shoR.rotation.x < -2.3 && rm.shoL.rotation.z < -0.2 && rm.shoR.rotation.z > 0.2 && rm.mouth.scale.y > 2, 'comemorar: braços para o alto abertos em V e boca aberta');
  let piscou = false, aberto = 0; for (let i = 0; i < 60 * 5; i++) { passoH(1); if (rp.eyes.scale.y < 0.3) piscou = true; else aberto++; }
  check(piscou && aberto > 200, 'os olhos piscam de vez em quando e ficam abertos o resto do tempo (' + aberto + ' de 300 quadros abertos)');
  check(Math.abs(g.players[0].o.g.scale.y - 1) < 0.2 && Number.isFinite(rp.pelvis.position.y) && Number.isFinite(rs.pelvis.position.y), 'a pose não gera valores inválidos');
}
// personagens novos (PERSONAGENS_NOVOS): animação 3D simpática, cabeça maior, rosto com sorriso e dentes, cabelo e roupas de cada um
{
  const arq = path.join(cache, 'game-novos.mjs'); await empacotar('development', arq);
  await import(pathToFileURL(arq).href + '?v=' + (++variante));
  const g = win.__game, passoN = n => { for (let i = 0; i < n; i++) { g.update(dt); g.frame(dt); } };
  els.rehearsal.listeners.click(); key('keydown', 'KeyA'); key('keyup', 'KeyA'); key('keydown', 'ArrowLeft'); key('keyup', 'ArrowLeft');
  passoN(200);
  const Pp = g.players[0], rp = Pp.o, rm = g.players[1].o, rs = g.bonus.char, todos = [rp, rm, rs];
  const lum = hex => { const n = parseInt(hex.slice(1), 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
  const altura = r => { r.g.updateMatrixWorld(true); return new THREE.Box3().setFromObject(r.body).getSize(new THREE.Vector3()).y; };
  const visivel = (o, raiz) => { for (let q = o; q && q !== raiz; q = q.parent) if (!q.visible) return false; return true; };       // visível dentro do personagem (a Sofia fica escondida fora da fase dela)
  const coresVisiveis = r => { const s = new Set(); r.g.traverse(o => { if (o.isMesh && o.material && o.material.color && visivel(o, r.g)) s.add(o.material.color.getHex()); }); return s; };
  check(g.humano.novos === true && todos.every(r => r.human && r.novo) && rp.kind === 'papai' && rm.kind === 'mamae' && rs.kind === 'sofia', 'PERSONAGENS_NOVOS: os três usam o modelo novo (Diego, Jéssica e Sofia)');
  check(todos.every(r => r.hipL && r.hipR && r.kneeL && r.kneeR && r.ankleL && r.ankleR && r.shoL && r.shoR && r.elbL && r.elbR && r.handL && r.handR && r.torso && r.head && r.pelvis && r.D && r.armL === r.shoL && r.legL === r.hipL), 'mesma rig de antes (ombro, cotovelo, quadril, joelho, tornozelo, tronco, cabeça) mais as mãos; os nomes que o resto do jogo usa continuam');
  const alt = todos.map(altura), razao = todos.map((r, i) => r.dim.cabeca / alt[i]);
  check(razao.every(q => q > 0.205 && q < 0.235), 'cabeça maior: cerca de 1/4,5 da altura (' + razao.map(q => '1/' + (1 / q).toFixed(2)).join(', ') + '; antes era 1/5)');
  check(alt[0] > alt[1] && alt[1] > alt[2] && alt[1] / alt[0] > 0.88 && alt[1] / alt[0] < 0.97, 'Diego o mais alto e Jéssica um pouco mais baixa (' + alt.map(q => q.toFixed(2)).join(' / ') + ')');
  check(alt[2] / alt[0] > 0.69 && alt[2] / alt[0] < 0.78, 'a Sofia bate no peito do Diego (' + (alt[2] / alt[0] * 100).toFixed(0) + '% da altura dele)');
  const larg = r => { r.g.updateMatrixWorld(true); const b = new THREE.Box3(); [r.shoL, r.shoR].forEach(s => b.expandByObject(s)); return b.getSize(new THREE.Vector3()).x; };
  check(larg(rp) > larg(rm) * 1.15, 'Diego tem o corpo largo e Jéssica é esguia (ombro a ombro ' + larg(rp).toFixed(2) + ' / ' + larg(rm).toFixed(2) + ')');
  // rosto
  const mats = grp => { const s = new Set(); grp.traverse(o => { if (o.isMesh) s.add(o.material.color.getHex()); }); return s; };
  check(todos.every(r => r.eyes.children.length >= 4 && r.brows.children.length >= 1 && r.mouth.children.length >= 4), 'rosto: olhos (com íris, pupila e brilho), sobrancelhas e boca com várias partes');
  check(todos.every(r => { const s = mats(r.mouth); return s.has(0xfffaf0) && s.size >= 4; }), 'sorriso aberto com dentes nos três (dentes, interior da boca, lábios e língua)');
  const olho = r => { const b = new THREE.Box3().setFromObject(r.eyes); r.g.updateMatrixWorld(true); const cab = new THREE.Box3().setFromObject(r.head); return (b.getSize(new THREE.Vector3()).x / 2) / cab.getSize(new THREE.Vector3()).x; };
  check(todos.every(r => olho(r) > 0.22), 'olhos grandes (os dois juntos ocupam mais da metade da largura da cabeça: ' + todos.map(r => (olho(r) * 2).toFixed(2)).join(' / ') + ')');
  // mãos, braços e ombros contínuos
  const mesh = o => { let n = 0; o.traverse(q => { if (q.isMesh) n++; }); return n; };
  check(todos.every(r => mesh(r.handL) >= 1 && r.handL.children.length >= 1), 'mãos modeladas (palma, dedos e polegar), não bolas');
  const geoPalma = r => { const b = new THREE.Box3(); r.handL.children.forEach(m => { m.geometry.computeBoundingBox(); b.union(m.geometry.boundingBox); }); return b.getSize(new THREE.Vector3()); };
  check(todos.every(r => { const s = geoPalma(r); return s.y > s.x * 1.2 && s.y > 0.09; }), 'a mão é mais comprida que larga (dedos)');
  { // ombro redondo e braço presos ao corpo: o ombro fica dentro da silhueta do tronco
    const ok = r => { r.g.updateMatrixWorld(true); const tr = new THREE.Box3().setFromObject(r.torso), v = new THREE.Vector3(); r.shoL.getWorldPosition(v); const dentro = v.x > tr.min.x - 0.001 && v.x < tr.max.x + 0.001; const bb = new THREE.Box3().setFromObject(r.shoL); return dentro && bb.min.x < tr.min.x + 0.05; };
    check(todos.every(ok), 'ombros e braços presos ao tronco (o ombro nasce dentro da silhueta do corpo)');
  }
  // cabelos e barba
  const corVertices = (obj, f) => { let n = 0; obj.traverse(o => { if (o.isMesh && o.geometry.attributes.color) { const c = o.geometry.attributes.color; for (let i = 0; i < c.count; i++) { const h = ((c.getX(i) * 255) << 16) | ((c.getY(i) * 255) << 8) | (c.getZ(i) * 255); if (f(h, c.getX(i), c.getY(i), c.getZ(i))) n++; } } }); return n; };
  const hex = (r, g_, b) => ((r * 255) << 16) | ((g_ * 255) << 8) | (b * 255);
  check(rp.info.barba === true && !rm.info.barba && !rs.info.barba && corVertices(rp.head, (h, r_, g_, b_) => lum(rp.info.cabelo) < 0.1 && (0.2126 * r_ + 0.7152 * g_ + 0.0722 * b_) < 0.09) > 1500, 'Diego: cabelo preto curto e barba cheia preta (casca de cor por vértice)');
  check(rp.head.children.some(o => o.isMesh && o.geometry.attributes.color && o.geometry.attributes.position.count > 4000) && rp.head.children.filter(o => o.isMesh && o.geometry.attributes.color).length >= 3, 'Diego: cabelo (com o topo penteado para cima) e barba são malhas próprias na cabeça');
  { const bx = r => { r.g.updateMatrixWorld(true); return new THREE.Box3().setFromObject(r.head); }; const bp = bx(rp), bm = bx(rm);
    check(bp.getSize(new THREE.Vector3()).y > bp.getSize(new THREE.Vector3()).x * 1.0 && bp.getSize(new THREE.Vector3()).y / rp.dim.cabeca > 1.12, 'Diego: o topo do cabelo sobe acima da cabeça (volume penteado para cima)'); }
  check(rm.info.mechas >= 24 && rm.info.cachos >= 24 && rm.hairB && rm.hairB.children.length >= 1, 'Jéssica: cachos em mechas contínuas (' + rm.info.mechas + ' mechas) e uma parte do cabelo que balança');
  { let escuro = 0, caramelo = 0; rm.g.traverse(o => { if (o.isMesh && o.geometry.attributes.color) { const c = o.geometry.attributes.color; for (let i = 0; i < c.count; i++) { const L = 0.2126 * c.getX(i) + 0.7152 * c.getY(i) + 0.0722 * c.getZ(i); if (L < 0.1) escuro++; if (c.getX(i) > 0.65 && c.getY(i) > 0.4 && c.getY(i) < 0.62 && c.getZ(i) < 0.35) caramelo++; } } });
    check(escuro > 1000 && caramelo > 200, 'Jéssica: raiz escura e pontas caramelo (' + escuro + ' vértices escuros, ' + caramelo + ' caramelo)'); }
  { rm.g.updateMatrixWorld(true); const v = new THREE.Vector3(); rm.shoL.getWorldPosition(v); const alt_ = new THREE.Box3().setFromObject(rm.hairB).min.y;
    check(alt_ < v.y - 0.05, 'Jéssica: o cabelo comprido desce até abaixo dos ombros (' + alt_.toFixed(2) + ' < ' + v.y.toFixed(2) + ')'); }
  check(!rs.tail && rs.info.mechas >= 20 && rs.hairB && corVertices(rs.hairB, (h, r_, g_, b_) => (0.2126 * r_ + 0.7152 * g_ + 0.0722 * b_) > 0.15) === 0, 'Sofia: cabelo preto longo, liso e solto (sem rabo de cavalo)');
  { rs.g.updateMatrixWorld(true); const v = new THREE.Vector3(); rs.shoL.getWorldPosition(v); const hb = new THREE.Box3().setFromObject(rs.hairB).min.y; check(hb < v.y - 0.03, 'Sofia: o cabelo solto passa dos ombros'); }
  // roupas
  const cor = (...q) => q.map(h => parseInt(h.slice(1), 16));
  const [CAMISA, CALCAO, BLUSA, SAIA] = cor('#13b5a6', '#1b2a5e', '#ffd23a', '#ffd23a');
  rs.roupa('esporte');
  check(rs.tag === 'esporte' && coresVisiveis(rs).has(CAMISA) && coresVisiveis(rs).has(CALCAO) && !coresVisiveis(rs).has(BLUSA), 'Sofia na fase dela: uniforme de vôlei (camisa do time, calção e joelheiras)');
  rs.roupa('festa');
  check(rs.tag === 'festa' && rs.saia && !coresVisiveis(rs).has(CAMISA) && !coresVisiveis(rs).has(CALCAO) && coresVisiveis(rs).has(BLUSA), 'Sofia na revelação: blusa de alça com babado e saia longa amarelas, tênis branco');
  { rs.g.updateMatrixWorld(true); const sb = new THREE.Box3(); rs.pelvis.traverse(o => { if (o.isMesh && o.material.color.getHex() === SAIA && visivel(o, rs.g)) sb.expandByObject(o); }); const base = new THREE.Box3().setFromObject(rs.body).min.y; check(sb.min.y - base < 0.3 && sb.min.y - base > 0.05, 'a saia é longa (a barra fica logo acima do tênis: ' + (sb.min.y - base).toFixed(2) + ' m)'); }
  rs.roupa('esporte');
  { const c = coresVisiveis(rm), b = coresVisiveis(rp); check(c.has(parseInt('1f3066', 16)) && c.has(parseInt('c9ab7f', 16)) && c.has(parseInt('e6bd4a', 16)), 'Jéssica: camisa azul-marinho, calça bege, colar fino dourado'); check(b.has(parseInt('f6f4ee', 16)) && b.has(parseInt('6d7078', 16)) && b.has(parseInt('d9d6cd', 16)), 'Diego: polo branca, calça cinza e tênis branco'); }
  // animações (a mesma poseHuman dos dois modelos)
  const HT = r => r.D.tornozelo * r.esc, pe = r => { r.g.updateMatrixWorld(true); const v = new THREE.Vector3(); return Math.min(r.ankleL.getWorldPosition(v).y, r.ankleR.getWorldPosition(v.clone()).y) - HT(r) - r.g.position.y; };
  check(todos.every(r => Math.abs(pe(r)) < 0.03), 'parados, os pés tocam o chão (' + todos.map(r => pe(r).toFixed(3)).join(' / ') + ')');
  g.keys.add('KeyW'); passoN(26);
  const a1 = { l: rp.hipL.rotation.x, r: rp.hipR.rotation.x, bl: rp.shoL.rotation.x };
  check(Math.abs(a1.l) > 0.15 && Math.sign(a1.l) !== Math.sign(a1.r) && Math.sign(a1.bl) !== Math.sign(a1.l) && Math.abs(pe(rp)) < 0.03, 'andar: pernas alternadas, braços ao contrário e o pé de baixo no chão');
  g.keys.delete('KeyW'); passoN(40);
  g.keys.add('Space'); passoN(10);
  check(!Pp.ground && rp.shoL.rotation.x < -2 && rp.shoR.rotation.x < -2 && Math.abs(rp.kneeL.rotation.x) > 0.3, 'pular: no ar os braços sobem e um joelho dobra');
  g.keys.delete('Space'); passoN(70);
  g.keys.add('KeyE'); passoN(8);
  check(Pp.ground && Math.abs(rp.shoL.rotation.x + 1.15) < 0.12 && rp.elbL.rotation.x < -0.7 && rp.kneeL.rotation.x > 0.4 && rp.pelvis.position.y < rp.D.quadril - 0.02, 'segurar ○: agacha e estica os braços firmes à frente');
  g.keys.delete('KeyE'); passoN(10);
  g.humano.poseHuman(rm, { ph: 0, sp: 0, air: false, vy: 0, hold: false, cel: true, t: 1.2 });
  check(rm.shoL.rotation.x < -2.3 && rm.shoR.rotation.x < -2.3 && rm.shoL.rotation.z < -0.2 && rm.shoR.rotation.z > 0.2 && rm.mouth.scale.y > 1.3, 'comemorar: braços para o alto abertos em V e sorriso mais aberto');
  rs.roupa('festa'); g.humano.poseHuman(rs, { ph: 1.3, sp: 5, air: false, vy: 0, hold: false, cel: false, t: 1 });
  check(Math.abs(rs.hipL.rotation.x) < 0.55 * 0.62 + 0.02 && Number.isFinite(rs.pelvis.position.y), 'com a saia longa os passos são mais curtos (sem atravessar a saia)'); rs.roupa('esporte');
  let piscou = false, aberto = 0; for (let i = 0; i < 60 * 5; i++) { passoN(1); if (rp.eyes.scale.y < 0.3) piscou = true; else aberto++; }
  check(piscou && aberto > 200, 'os olhos piscam de vez em quando e ficam abertos o resto do tempo');
  check(todos.every(r => Number.isFinite(r.pelvis.position.y) && Number.isFinite(r.hairB ? r.hairB.rotation.x : 0)) && Math.abs(g.players[0].o.g.scale.y - 1) < 0.2, 'a pose não gera valores inválidos');
  const tri = o => { let n = 0; o.traverse(q => { if (q.isMesh) n += (q.geometry.index ? q.geometry.index.count : q.geometry.attributes.position.count) / 3; }); return n; };
  check(todos.every(r => tri(r.g) < 40000) && todos.every(r => { let m = 0; r.g.traverse(o => { if (o.isMesh) m++; }); return m < 110; }), 'peso razoável para a tela dividida (' + todos.map(r => Math.round(tri(r.g) / 1000) + ' mil triângulos').join(', ') + ')');
}
{ // a Sofia só usa o uniforme na fase dela; depois dela (chaves e revelação) vem a roupa da festa
  check(G.bonus.char.tag === 'festa' && G.bonus.char.saia, 'depois da fase dela (chaves e revelação) a Sofia aparece com a roupa da festa');
}
const semNovos = await jogoComChaves({ PERSONAGENS_NOVOS: false });
check(semNovos.g.players[0].o.human && !semNovos.g.players[0].o.novo && !semNovos.g.bonus.char.novo && semNovos.g.humano.novos === false && semNovos.cur === 5 && semNovos.final && semNovos.pistas && semNovos.bonus && semNovos.ovo, 'com PERSONAGENS_NOVOS desligada voltam os personagens anteriores e o jogo segue igual (pistas, bônus, ovo)');
const semGente = await jogoComChaves({ PERSONAGENS_LIGADOS: false });
check(!semGente.g.players[0].o.human && !!semGente.g.players[0].o.footL && !semGente.g.bonus.char.human && !!semGente.g.bonus.char.legL && semGente.cur === 5 && semGente.ovo, 'com PERSONAGENS_LIGADOS desligada voltam os bonequinhos de antes e o jogo segue igual (pistas, bônus e ovo)');
const tudoOff4 = await jogoComChaves({ PISTAS_LIGADAS: false, BONUS_LIGADO: false, CHAVES_LIGADAS: false, PERSONAGENS_LIGADOS: false });
check(!tudoOff4.g.players[0].o.human && tudoOff4.cur === 5 && tudoOff4.final && !tudoOff4.naTela, 'com todas as chaves desligadas o jogo é o de antes das novidades');

// cenário de entardecer (ENTARDECER_LIGADO): vem desligado por causa do fps; ligado muda só o fundo, as luzes e a silhueta da cidade
const temCidade = g => g.scene.children.some(c => c.userData && c.userData.skyline);
check(!temCidade(G) && G.scene.fog.color.getHex() === 0xd4efff, 'ENTARDECER_LIGADO vem desligada: céu claro e nenhuma silhueta de cidade na cena');
{
  const ent = await jogoComChaves({ ENTARDECER_LIGADO: true });
  const g = ent.g;
  check(temCidade(g) && g.scene.fog.color.getHex() === 0xf2a572 && g.scene.background && g.scene.background.isTexture, 'ENTARDECER_LIGADO: céu em degradê, névoa quente e a silhueta da cidade entram na cena');
  const cid = g.scene.children.find(c => c.userData && c.userData.skyline);
  check(cid.geometry.attributes.position.count > 5000 && cid.material.vertexColors === true && cid.material.fog === false && g.scene.children.filter(c => c.isSprite && c.renderOrder === -1).length === 4, 'a cidade é uma malha só (prédios, janelas e neon) mais um brilho de sol baixo em cada mundo (' + cid.geometry.attributes.position.count + ' vértices)');
  const xs = new THREE.Box3().setFromObject(cid);
  check(xs.min.x < -700 && xs.max.x > 700 && xs.max.z < -300, 'a cidade cobre o fundo do mundo, das pistas (x = ±150) e da fase da Sofia, sempre atrás do jogo');
  let ok = true; for (const [pos, alvo] of [[[0, 6, 14], [0, 2, 0]], [[0, 30, 5], [0, 0, 0]], [[0, 2, 0], [0, 90, -1]], [[-150, 6, 14], [-150, 2, 0]], [[420, 5, 10], [420, 2, 0]]]) {
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500); cam.position.set(...pos); cam.lookAt(...alvo); cam.updateMatrixWorld(true);
    g.renderFrame(); g.scene.background.offset.set(0, 0);
    for (let i = 0; i < 2; i++) { g.camera.position.copy(cam.position); g.camera.quaternion.copy(cam.quaternion); g.camera.updateMatrixWorld(true); g.renderFrame(); }
    const o = g.scene.background.offset, r = g.scene.background.repeat; if (![o.x, o.y, r.x, r.y].every(Number.isFinite)) ok = false;
  }
  check(ok, 'o céu acompanha o horizonte de qualquer câmera (de cima, de baixo, nas pistas e na fase da Sofia) sem valores inválidos');
  check(ent.cur === 5 && ent.final && ent.pistas && ent.bonus && ent.ovo && ent.g.players[0].o.human, 'com o entardecer ligado o jogo é o mesmo: pistas, bônus, ovo e bloco final');
  check(Number.isFinite(g.scene.background.offset.y) && g.scene.children.length > G.scene.children.length, 'o entardecer só acrescenta cenário (a cidade e os brilhos), não tira nada do jogo');
}

// jogador de verdade no bônus: analógico sempre para frente e ✕ na frente dos obstáculos; o percurso dura de 45 a 60 s
{
  const arq = path.join(cache, 'game-jogador.mjs'); await empacotar('development', arq);
  await import(pathToFileURL(arq).href + '?v=' + (++variante));
  const g = win.__game, passoJ = n => { for (let i = 0; i < n; i++) { g.update(dt); g.frame(dt); } };
  els.rehearsal.listeners.click(); key('keydown', 'KeyA'); key('keyup', 'KeyA'); key('keydown', 'ArrowLeft'); key('keyup', 'ArrowLeft');
  passoJ(200);
  for (let i = 0; i < 8 && !g.bonus.on; i++) { g.skip(); passoJ(2); if (g.bonus.pending) { for (let q = 0; q < 400 && !g.bonus.on; q++) passoJ(1); } }
  const pad = { connected: true, index: 0, buttons: Array.from({ length: 16 }, () => ({ pressed: false })), axes: [0, 0, 0, 0] };
  navigator.getGamepads = () => [pad];
  const s = g.bonus.s; let n = 0, minJ = 0;
  while (g.bonus.on && g.bonus.ph === 'run' && n < 60 * 90) {
    let pular = false; for (const h of g.bonus.hz) { const ahead = s.z - h.z; if (ahead > 0.3 && ahead < 2.4 && Math.abs(h.x - s.x) < h.rad + 0.7) pular = true; }
    pad.axes[0] = Math.max(-1, Math.min(1, (g.BON.x0 - s.x) * 0.7)); pad.axes[1] = -1; pad.buttons[0].pressed = pular && s.ground;
    passoJ(1); n++; minJ = Math.min(minJ, s.y);
  }
  navigator.getGamepads = () => [];
  const tJ = n / 60;
  check(g.bonus.ph === 'walk' && tJ >= 45 && tJ <= 62, 'jogador de verdade: o percurso leva de 45 a 60 s (' + tJ.toFixed(1) + ' s, ' + g.bonus.bumps + ' batidas)');
  check(minJ >= 0 && g.bonus.hz.length >= 25, 'jogador de verdade: sem buracos e com ' + g.bonus.hz.length + ' obstáculos (redes, bolas e discos)');
}

// a faixa grande "Chá Revelação / Menino ou menina?" nunca fica entre a câmera e os jogadores: o jogo some com ela quando ela entra no campo de visão
{
  const arq = path.join(cache, 'game-placa.mjs'); await empacotar('development', arq);
  await import(pathToFileURL(arq).href + '?v=' + (++variante));
  const g = win.__game, passoP = n => { for (let i = 0; i < n; i++) { g.update(dt); g.frame(dt); } };
  els.rehearsal.listeners.click(); key('keydown', 'KeyA'); key('keyup', 'KeyA'); key('keydown', 'ArrowLeft'); key('keyup', 'ArrowLeft');
  passoP(200);
  const [P2, M2] = g.players, faixa = g.scene.children.find(o => o.userData && o.userData.placaInicio);
  const op = () => faixa.visible ? faixa.material.opacity : 0;
  check(!!faixa && g.state === 'play', 'a faixa do início existe e está marcada (placaInicio)');
  const posicoes = [];
  for (const [zp, zm] of [[-3, -2], [-17, -3], [-20, -5], [-14, -1], [-30, -30], [-60, -50]]) {
    tp(P2, -0.5, zp); tp(M2, 0.5, zm); passoP(150);
    posicoes.push({ zp, zm, y: g.camera.position.y, z: g.camera.position.z, op: op() });
  }
  const sob = posicoes.filter(p => p.y > 8), sem = sob.every(p => p.op < 0.1);
  check(sob.length > 0 && sem, 'quando um jogador corre na frente do outro e a câmera sobe, a faixa some e não cobre a tela (' + posicoes.map(p => 'y=' + p.y.toFixed(1) + ' op=' + p.op.toFixed(2)).join('; ') + ')');
  check(posicoes[0].op < 0.1 || posicoes[0].y < 8, 'no começo (juntos) a faixa não tampa a câmera');
  check(posicoes.every(p => p.op < 0.1 || p.z - -12 > 20 || p.y < 8) , 'a faixa só aparece quando está longe do campo de visão');
}

// a trilha é gerada pelo próprio jogo: nenhum arquivo de áudio nem música de terceiros
const codigoFonte = fs.readFileSync(path.join(root, 'src', 'main.js'), 'utf8');
check(!/\.(mp3|ogg|wav|m4a|flac|aac)\b/i.test(codigoFonte) && !/new Audio\(|<audio|createMediaElementSource|decodeAudioData/.test(codigoFonte), 'a trilha é sintetizada (osciladores e ruído): nenhum arquivo de áudio, nenhuma música de artista');
check(audio.osc > 200 && audio.comp >= 1, 'o áudio gerado usou osciladores e um compressor (' + audio.osc + ' osciladores no teste todo)');
check(chamadas.length === chamadasNoLogin, 'depois do login o jogo não faz nenhuma chamada de rede');
check(toquesStorage === 0 && escritasCookie === 0, 'nada é gravado em localStorage, sessionStorage nem cookie');
check(!logsDoJogo.some(l => /menin|K7M/i.test(l)), 'nada do segredo nem do código vai para o console');

// plano B: build:single (offline) mantém a digitação manual e nunca usa a rede
const outSingle = path.join(cache, 'game-single.mjs');
await empacotar('single', outSingle);
els.manual.removed = false; els.s1.value = els.s2.value = els.code.value = '';
await import(pathToFileURL(outSingle).href);
const G2 = win.__game;
check(G2 !== G && G2.state === 'secret' && els.byCode && els.byCode.removed === true && !els.manual.removed, 'build:single: tela de digitação manual (o campo de código sai do DOM)');
els.s1.value = 'menino'; els.s2.value = 'menina'; await els.go.listeners.click();
check(G2.state === 'secret' && /não batem/.test(els.err.textContent), 'build:single: campos diferentes são recusados');
els.s1.value = 'menino'; els.s2.value = 'menino'; els.nm.value = 'Theo'; els.nm2.value = 'Teo'; await els.go.listeners.click();
check(G2.state === 'secret' && /nome/i.test(els.err.textContent), 'build:single: nomes diferentes são recusados');
els.s1.value = 'Menino'; els.s2.value = ' menino '; els.nm.value = els.nm2.value = 'Theo'; await els.go.listeners.click();
check(G2.state === 'lobby' && G2.SECRET === 'o', 'build:single: digitação manual guarda o segredo e leva ao lobby');
check(els.s1.value === '' && els.s2.value === '' && els.nm.value === '' && G2.NOME === 'Theo', 'build:single: campos apagados logo após a leitura e nome guardado');
check(chamadas.length === chamadasNoLogin, 'build:single: não usa a rede');

out_(falhas ? `\n${falhas} verificação(ões) falharam.` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
