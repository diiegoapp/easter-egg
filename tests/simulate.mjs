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
  setPixelRatio() {} setSize() {} render() {} }\n`);

// modo: 'development' (build web, login por código) ou 'single' (arquivo único offline, digitação manual)
const empacotar = (modo, outfile) => build({
  entryPoints: [path.join(root, 'src', 'main.js')], bundle: true, format: 'esm', platform: 'node', target: 'esnext',
  outfile, logLevel: 'silent',
  loader: { '.css': 'empty', '.woff2': 'empty', '.woff': 'empty' },
  define: { 'import.meta.env': `{"DEV":true,"MODE":"${modo}"}`, 'import.meta.env.DEV': 'true', 'import.meta.env.MODE': `"${modo}"` },
  plugins: [{ name: 'three-shim', setup(b) { b.onResolve({ filter: /^three$/ }, () => ({ path: shim })); } }]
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
const step = n => { for (let i = 0; i < n; i++) { G.update(dt); G.frame(dt); } };
let falhas = 0;
const check = (ok, msg) => { out_((ok ? 'OK    ' : 'FALHA ') + msg); if (!ok) falhas++; };
const key = (type, code) => win.listeners[type]({ code, target: { tagName: 'BODY' }, preventDefault() {} });
const tp = (p, x, z, y = 0) => { p.x = x; p.z = z; p.y = y; p.vx = p.vy = p.vz = 0; p.px = x; p.pz = z; };
const press = (codes, frames) => { codes.forEach(c => G.keys.add(c)); step(frames); codes.forEach(c => G.keys.delete(c)); };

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
for (let i = 0; i < 3; i++) { press(['ShiftLeft', 'KeyN'], 130); step(2); }
check(G.cur === 5 && G.state === 'play', 'pula até o bloco final');
press(['ShiftLeft', 'KeyN'], 130); step(2);
check(G.cur === 5 && G.state === 'play', 'no bloco final o atalho já não pula');

// ensaio: continua igual (N pula na hora) e não precisa de rede
els.rehearsal.listeners.click();
check(G.state === 'lobby' && ['o', 'a'].includes(G.SECRET), 'botão de ensaio continua funcionando');
step(200); key('keydown', 'KeyN'); key('keyup', 'KeyN');
check(G.state === 'play' && G.cur === 1, 'no ensaio a tecla N pula a fase na hora');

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
