// Teste de fumaça: joga o jogo inteiro "por baixo dos panos" (sem navegador e sem GPU).
// Empacota src/main.js com esbuild, troca só o WebGLRenderer por um falso e simula as 5 fases + final,
// com login por código (fetch falso) e, no fim, o plano B offline (build:single). Uso: npm test
import { build } from 'esbuild';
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
const mkEl = () => ({
  style: { setProperty() {} }, children: [], className: '', textContent: '', value: '', hidden: false,
  classList: { add() {}, remove() {}, toggle() {} }, listeners: {},
  addEventListener(n, f) { this.listeners[n] = f; }, appendChild() {}, setAttribute() {}, focus() {}, blur() {}, select() {},
  remove() { this.removed = true; }, disabled: false,
  querySelector() { return mkEl(); }, get offsetWidth() { return 0; }
});
const els = {};
const ctx2d = new Proxy({}, {
  get: (t, k) => (k in t ? t[k] : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}),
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
const step = n => { for (let i = 0; i < n; i++) { G.update(dt); G.frame(dt); frames++; } };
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
step(200);
check(G.state === 'play', 'contagem regressiva leva ao jogo');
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
check(['bug', 'cable', 'bsod'].every(t => tipos(L0).has(t)) && ['stamp', 'papers', 'clip', 'clock'].every(t => tipos(L1).has(t)), 'Papai: bugs, cabos e telas azuis. Mamãe: carimbos, papéis, clipes e relógio de prazo');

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
const carimbo = L1.hz.find(h => h.type === 'stamp');
L1.clock = 2.7 - carimbo.ph + carimbo.per * 3; tp(M, carimbo.sx, carimbo.z); step(2);
check(M.stun >= 0.9 && M.flat > 0, 'o carimbo gigante que bate amassa quem está embaixo'); solta();
const pilha = L1.hz.find(h => h.type === 'papers');
L1.clock = 5.2 - pilha.ph + pilha.per * 3; tp(M, pilha.sx, pilha.z); step(2);
check(M.stun > 0, 'a pilha de papéis que desaba derruba quem está no caminho'); solta();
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
G.keys.add('KeyE'); step(90);
check(L0.helping && L1.slow < 0.6 && L0.slow > 0.95, 'Papai segura ○ no círculo: os obstáculos da Mamãe ficam mais lentos');
G.keys.delete('KeyE'); step(150);
check(!L0.helping && L1.slow > 0.95, 'soltou ○: os obstáculos voltam à velocidade normal');
tp(M, L1.x0, LANE_FIN); step(3);
check(L1.arrived, 'Mamãe chega ao fim da pista');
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

// ---- novidade 2: fase bônus da irmã mais velha (depois da memória, antes do bloco final) ----
check(G.bonus.pending && !G.bonus.on && !G.bonus.done, 'depois da última letra o bônus fica agendado');
check(ate(() => G.bonus.on, 400), 'o bônus começa logo depois da letra');
const fb0 = frames;                                              // o relógio de 30 s começa no aviso
check(Math.abs(P.z - (G.blocks[5].z + 4.5)) < 1.5 && Math.abs(M.z - P.z) < 1.5, 'os dois são levados para perto do último bloco');
check(!G.blocks[5].active, 'o último bloco continua travado durante o bônus');
const zb = P.z; press(['KeyW', 'Space', 'ArrowUp'], 20);
check(Math.abs(P.z - zb) < 0.2 && G.bonus.popped === 1, 'os controles dos pais não movem ninguém no bônus (e o Espaço já valeu como ✕)');
press(['KeyE', 'ShiftRight', 'KeyA', 'ArrowLeft'], 12);
check(G.bonus.popped === 1, 'só o ✕ conta: segurar ○ ou apertar outros botões não estoura balão');
press(['Enter'], 6);
check(G.bonus.popped === 2, 'Enter (✕ do teclado 2) estoura um balão por apertada');
press(['Space'], 120);
check(G.bonus.popped === 3, 'segurar o botão não estoura mais de um balão');
const pad = { connected: true, index: 3, buttons: Array.from({ length: 16 }, () => ({ pressed: false })), axes: [0, 0, 0, 0] };
navigator.getGamepads = () => [null, null, null, pad];
pad.buttons[1].pressed = true; step(4); pad.buttons[1].pressed = false; step(2);
check(G.bonus.popped === 3, 'o ○ do controle não estoura balão');
pad.buttons[0].pressed = true; step(4); pad.buttons[0].pressed = false; step(2);
check(G.bonus.popped === 4, 'o ✕ de um controle (mesmo um terceiro, só da irmã) estoura um balão');
navigator.getGamepads = () => [];
check(G.bonus.balloons.filter(b => b.popped).length === 4 && G.bonus.balloons.filter(b => b.g.visible).length === 4, 'os balões estourados somem e os outros continuam flutuando');
check(ate(() => G.bonus.done, 60 * 35) && !G.bonus.on && G.bonus.popped === G.BON.n, 'sem ninguém apertar, o bônus termina sozinho com todos os balões estourados');
check((frames - fb0) / 60 < 30, 'do aviso ao fim a fase leva menos de 30 segundos (' + ((frames - fb0) / 60).toFixed(1) + ' s)');
check(G.cur === 5 && G.state === 'play', 'o bônus não perde nem avança nenhuma letra');

const toastAntes = els.toast.textContent;
press(['ShiftLeft', 'KeyN'], 150);
check(G.cur === 5 && G.state === 'play' && !G.fin.unlocked, 'atalho de emergência não vale no bloco final');

tp(P, -0.4, -196); tp(M, 0.4, -196); step(5); press(['Space', 'Enter'], 14); step(40);
check(G.fin.unlocked, 'pulo sincronizado quebra o selo');
tp(P, -4.5, -199); tp(M, 4.5, -199); step(5); press(['KeyE', 'ShiftRight'], 190);
check(G.state === 'reveal', 'segurar juntos por 3s inicia a revelação');
step(180);
check(G.revealed, 'a revelação acontece (resultado: ' + (G.SECRET === 'o' ? 'menino' : 'menina') + ')');
press(['ShiftLeft', 'KeyN'], 150);
check(G.state === 'reveal' && G.cur === 5, 'atalho de emergência não vale na revelação');

step(60); key('keydown', 'KeyR');
check(G.state === 'countdown', 'R reinicia o jogo depois da revelação (sem pedir o código de novo)');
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
check(G.cur === 5 && G.bonus.done && !G.bonus.pending && !G.bonus.on, 'o atalho de emergência também pula o bônus');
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
const fbE = frames;
check(ate(() => G.bonus.done, 60 * 35) && G.bonus.popped === G.BON.n && (frames - fbE) / 60 < 30, 'ensaio: sem apertar nada o bônus termina sozinho em menos de 30 s (' + ((frames - fbE) / 60).toFixed(1) + ' s)');
check(ate(() => G.blocks[5].active, 5), 'ensaio: terminado o bônus o último bloco fica ativo');

// chaves das novidades: com cada uma desligada o jogo volta ao fluxo anterior
let variante = 0;
async function jogoComChaves(chaves) {
  const arq = path.join(cache, 'game-chaves.mjs'); await empacotar('development', arq, chaves);
  await import(pathToFileURL(arq).href + '?v=' + (++variante));            // a "?v=" faz cada import ser uma cópia nova do jogo
  const g = win.__game, passo = n => { for (let i = 0; i < n; i++) { g.update(dt); g.frame(dt); } };
  els.rehearsal.listeners.click();
  key('keydown', 'KeyA'); key('keyup', 'KeyA'); key('keydown', 'ArrowLeft'); key('keyup', 'ArrowLeft');
  passo(200);
  let pistas = false, bonus = false;
  for (let i = 0; i < 5; i++) {
    g.skip(); passo(2);
    if (g.pistas.pending) { pistas = true; g.skip(); passo(2); }
    if (g.bonus.pending) { bonus = true; g.skip(); passo(2); }
  }
  passo(5);
  return { g, pistas, bonus, cur: g.cur, final: g.blocks[5].active, naTela: g.pistas.on || g.bonus.on };
}
const semNada = await jogoComChaves({ PISTAS_LIGADAS: false, BONUS_LIGADO: false });
check(!semNada.pistas && !semNada.bonus && semNada.cur === 5 && semNada.final && !semNada.naTela, 'com as duas chaves desligadas o jogo volta ao fluxo anterior (5 fases e bloco final direto)');
check(semNada.g.lanes[0].hz.length === 0 && semNada.g.solids.length === G.solids.length - 10, 'com PISTAS_LIGADAS desligada as pistas nem são construídas');
const soBonus = await jogoComChaves({ PISTAS_LIGADAS: false });
check(!soBonus.pistas && soBonus.bonus && soBonus.cur === 5 && soBonus.final, 'só PISTAS_LIGADAS desligada: o bônus continua e as pistas somem');
const soPistas = await jogoComChaves({ BONUS_LIGADO: false });
check(soPistas.pistas && !soPistas.bonus && soPistas.cur === 5 && soPistas.final, 'só BONUS_LIGADO desligada: as pistas continuam e o bônus some');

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
