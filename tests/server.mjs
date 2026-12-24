// Testes do servidor (server/app.js e server/index.js), com pasta de dados temporária.
// Cobre: gerar código, entrar, código inválido, persistência após reiniciar, limite de tentativas,
// path traversal, ausência de endpoint de listagem e de vazamento do sexo em logs.
// Uso: npm test (roda depois do simulate.mjs) ou node tests/server.mjs
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/app.js';
import { decodeSexo, decodeNome } from '../shared/codec.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'easter-egg-test-'));
const dataDir = path.join(tmp, 'data');
const distDir = path.join(tmp, 'dist');
fs.mkdirSync(path.join(distDir, 'assets'), { recursive: true });
fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><title>jogo</title>PAGINA-JOGO');
fs.writeFileSync(path.join(distDir, 'segredo.html'), '<!doctype html><title>segredo</title>PAGINA-SEGREDO');
fs.writeFileSync(path.join(distDir, 'assets', 'app.js'), 'console.log("app")');
fs.writeFileSync(path.join(distDir, '.gitkeep'), '');
fs.writeFileSync(path.join(tmp, 'fora.txt'), 'CONTEUDO-FORA-DO-DIST');   // alvo dos testes de path traversal

let falhas = 0;
const check = (ok, msg) => { process.stdout.write((ok ? 'OK    ' : 'FALHA ') + msg + '\n'); if (!ok) falhas++; };

// captura tudo que o servidor (no mesmo processo) escreve em console
const logs = [];
for (const m of ['log', 'info', 'warn', 'error', 'debug']) console[m] = (...a) => { logs.push(a.map(String).join(' ')); };

// requisição "crua" (o fetch normaliza "/../" antes de enviar; aqui o caminho vai exatamente como escrito)
function req(porta, metodo, caminho, { headers = {}, corpo, json } = {}) {
  return new Promise((resolve, reject) => {
    const dados = json !== undefined ? JSON.stringify(json) : corpo;
    const h = { ...headers };
    if (json !== undefined && !h['Content-Type']) h['Content-Type'] = 'application/json';
    if (dados !== undefined) h['Content-Length'] = Buffer.byteLength(dados);
    const r = http.request({ host: '127.0.0.1', port: porta, method: metodo, path: caminho, headers: h, agent: false }, res => {
      const partes = []; res.on('data', c => partes.push(c));
      res.on('end', () => {
        const texto = Buffer.concat(partes).toString('utf8'); let j = null;
        try { j = JSON.parse(texto); } catch (e) { /* não é JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, texto, json: j });
      });
    });
    r.on('error', reject);
    if (dados !== undefined) r.write(dados);
    r.end();
  });
}
const criar = (porta, sexo, ip, nome = 'Zuleica') => req(porta, 'POST', '/api/segredo', { json: { sexo, nome }, headers: ip ? { 'X-Forwarded-For': ip } : {} });
const entrar = (porta, codigo, ip) => req(porta, 'POST', '/api/entrar', { json: { codigo }, headers: ip ? { 'X-Forwarded-For': ip } : {} });

let app = await startServer({ port: 0, dataDir, distDir });
let P = app.port;

/* ---------- básico ---------- */
let r = await req(P, 'GET', '/api/health');
check(r.status === 200 && r.json && r.json.ok === true, 'GET /api/health responde 200 {ok:true}');
r = await req(P, 'GET', '/');
check(r.status === 200 && r.texto.includes('PAGINA-JOGO'), 'GET / serve o index.html de dist/');
r = await req(P, 'GET', '/segredo');
check(r.status === 200 && r.texto.includes('PAGINA-SEGREDO') && /text\/html/.test(r.headers['content-type']), 'GET /segredo entrega segredo.html');
r = await req(P, 'GET', '/assets/app.js');
check(r.status === 200 && /immutable/.test(r.headers['cache-control']), 'arquivos de /assets/ saem com cache longo');

/* ---------- gerar código e entrar ---------- */
r = await criar(P, 'menina');
const codA = r.json && r.json.codigo;
check(r.status === 200 && /^[A-Z2-9]{6}$/.test(codA || '') && !/[01OIL]/.test(codA), 'POST /api/segredo devolve código de 6 caracteres sem 0, O, 1, I, L (' + (codA ? 'ok' : 'ausente') + ')');
check(r.headers['cache-control'] === 'no-store', 'respostas da API saem com Cache-Control: no-store');
r = await criar(P, 'MENINO');
const codO = r.json && r.json.codigo;
check(r.status === 200 && codO && codO !== codA, 'aceita MENINO em maiúsculas e gera outro código');

r = await entrar(P, codA);
check(r.status === 200 && r.json.ok === true && decodeSexo(r.json.r) === 'a', 'entrar com o código devolve ok e r decodificável (menina)');
check(decodeNome(r.json.n) === 'Zuleica' && !r.texto.includes('Zuleica'), 'o nome volta ofuscado e decodificável');
for (const ruim of ['', 'A', 'R2D2', '<b>x</b>', 'x'.repeat(30), 42]) {
  const x = await criar(P, 'menina', '10.9.0.1', ruim);
  check(x.status === 400, 'nome inválido é recusado: ' + JSON.stringify(ruim).slice(0, 20));
}
const r1 = r.json.r;
r = await entrar(P, codO);
check(r.status === 200 && decodeSexo(r.json.r) === 'o', 'entrar com o outro código devolve menino');
const todas = [r1, r.json.r];
for (let i = 0; i < 5; i++) todas.push((await entrar(P, codA)).json.r);
check(new Set(todas).size === todas.length, 'r muda a cada resposta (nonce aleatório)');
check(todas.every(x => /^[A-Za-z0-9_-]{16}$/.test(x) && !/menin|^o$|^a$/i.test(x) && !Buffer.from(x, 'base64url').toString('latin1').includes('menin')),
  'r não é legível a olho (sem menino/menina/o/a em claro)');
const variantes = [codA.toLowerCase(), codA.slice(0, 3) + '-' + codA.slice(3), ' ' + codA.slice(0, 3) + ' ' + codA.slice(3).toLowerCase() + ' ', codA.toLowerCase().split('').join(' ')];
const resV = await Promise.all(variantes.map(v => entrar(P, v)));
check(resV.every(x => x.status === 200 && decodeSexo(x.json.r) === 'a'), 'aceita minúsculas, espaços e hífen');
check((await entrar(P, codA)).status === 200, 'o código pode ser reusado (recarregar a página)');

/* ---------- inválidos ---------- */
r = await entrar(P, 'ZZZZZ2', '10.1.0.1');
check(r.status === 404 && r.json.ok === false, 'código inexistente retorna 404');
r = await entrar(P, 'abc', '10.1.0.1');
check(r.status === 404, 'código malformado também retorna 404');
r = await req(P, 'POST', '/api/entrar', { json: { codigo: 123 }, headers: { 'X-Forwarded-For': '10.1.0.1' } });
check(r.status === 400, 'codigo que não é texto retorna 400');
r = await criar(P, 'talvez', '10.1.0.2');
check(r.status === 400, 'sexo inválido retorna 400');
r = await criar(P, 'constructor', '10.1.0.2');
check(r.status === 400, 'sexo igual a nome de propriedade do objeto (constructor) retorna 400');
r = await req(P, 'POST', '/api/segredo', { corpo: '{"sexo":"menina"}', headers: { 'Content-Type': 'text/plain', 'X-Forwarded-For': '10.1.0.2' } });
check(r.status === 415, 'corpo que não é application/json retorna 415');
r = await req(P, 'POST', '/api/entrar', { corpo: '{sexo:menino', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.1.0.2' } });
check(r.status === 400 && !/menin/.test(r.texto), 'JSON quebrado retorna 400 sem repetir o conteúdo');
r = await req(P, 'POST', '/api/entrar', { json: { codigo: 'A'.repeat(2000) }, headers: { 'X-Forwarded-For': '10.1.0.2' } });
check(r.status === 413, 'corpo maior que 1 KB retorna 413');
r = await req(P, 'GET', '/api/entrar');
check(r.status === 405, 'GET em /api/entrar retorna 405');

/* ---------- nenhum endpoint lista códigos; sem path traversal ---------- */
const listagens = ['/api/codigos', '/api/segredos', '/api/lista', '/api/segredo', '/api/', '/api', '/data', '/data/segredos.json', '/segredos.json'];
const resL = await Promise.all(listagens.map(c => req(P, 'GET', c)));
check(resL.every(x => !x.texto.includes(codA) && !x.texto.includes(codO) && x.status !== 200), 'nenhuma rota lista códigos nem expõe o arquivo de dados');
const trav = ['/../fora.txt', '/%2e%2e/fora.txt', '/..%2ffora.txt', '/assets/../../fora.txt', '/assets/%2e%2e/%2e%2e/fora.txt',
  '/%2e%2e%5cfora.txt', '/..\\fora.txt', '/%00', '/assets/%00.js', '/%2e%2e%2f%2e%2e%2ffora.txt', '/....//fora.txt', '//fora.txt', '/segredo/../../fora.txt'];
const resT = await Promise.all(trav.map(c => req(P, 'GET', c)));
check(resT.every(x => !x.texto.includes('CONTEUDO-FORA-DO-DIST')), 'path traversal não alcança arquivos fora de dist/');
r = await req(P, 'GET', '/.gitkeep');
check(r.status === 404, 'arquivos ocultos (.nome) não são servidos');
r = await req(P, 'POST', '/', { json: {} });
check(r.status === 405, 'POST fora da API retorna 405');

/* ---------- limite de tentativas ---------- */
const IP = '10.2.0.1', st = [];
for (let i = 0; i < 9; i++) st.push((await entrar(P, 'KKKKK' + '234567'[i % 6], IP)).status);
check(st.slice(0, 8).every(s => s === 404) && st[8] === 429, 'após 8 códigos errados o IP é bloqueado (429) — ' + st.join(','));
r = await entrar(P, codA, IP);
check(r.status === 429 && Number(r.headers['retry-after']) > 0, 'IP bloqueado não entra nem com código certo, e recebe Retry-After');
r = await entrar(P, codA, '10.2.0.2');
check(r.status === 200, 'outro IP não é afetado pelo bloqueio');
r = await entrar(P, codA, '1.1.1.1, ' + IP);
check(r.status === 429, 'X-Forwarded-For forjado à esquerda não burla o limite (vale o IP que o proxy anexou)');
r = await entrar(P, codA, '10.2.0.3');
check(r.status === 200, 'acertar o código não gasta tentativas');
const cr = [];
for (let i = 0; i < 11; i++) cr.push((await criar(P, 'menino', '10.3.0.1')).status);
check(cr.slice(0, 10).every(s => s === 200) && cr[10] === 429, 'criar códigos também tem limite por IP (10 por hora) — ' + cr.join(','));

/* ---------- persistência ---------- */
const arq = path.join(dataDir, 'segredos.json');
check(fs.existsSync(arq), 'arquivo de dados criado em DATA_DIR');
check(fs.readdirSync(dataDir).every(n => !n.endsWith('.tmp')), 'escrita atômica não deixa arquivo temporário');
await app.close();
app = await startServer({ port: 0, dataDir, distDir }); P = app.port;
r = await entrar(P, codA);
check(r.status === 200 && decodeSexo(r.json.r) === 'a', 'depois de reiniciar o servidor o código da menina continua valendo');
r = await entrar(P, codO);
check(r.status === 200 && decodeSexo(r.json.r) === 'o', 'depois de reiniciar o servidor o código do menino continua valendo');
r = await entrar(P, 'ZZZZZ2', '10.4.0.1');
check(r.status === 404, 'continua rejeitando código inexistente depois de reiniciar');
r = await criar(P, 'menina', '10.4.0.1');
check(r.status === 200 && r.json.codigo !== codA, 'depois de reiniciar ainda cria códigos novos (sem repetir)');
await app.close();

// arquivo corrompido: vai para backup e o servidor sobe vazio (sem derrubar a festa)
fs.writeFileSync(arq, '{ isto nao e json menina');
app = await startServer({ port: 0, dataDir, distDir }); P = app.port;
r = await entrar(P, codA, '10.5.0.1');
check(r.status === 404 && fs.readdirSync(dataDir).some(n => n.includes('corrompido')), 'arquivo ilegível é guardado como backup e o servidor sobe vazio');
await app.close();

// pasta sem permissão de escrita: falha já na subida (e não só na primeira gravação)
let subiu = true;
try { const x = await startServer({ port: 0, dataDir: path.join(arq, 'dentro-de-arquivo'), distDir }); await x.close(); } catch (e) { subiu = false; }
check(!subiu, 'DATA_DIR inutilizável derruba a subida em vez de perder códigos em silêncio');

check(!logs.some(l => /menin/i.test(l) || l.includes(codA) || l.includes(codO)), 'nada de menino/menina nem de códigos nos logs do servidor');

/* ---------- ponto de entrada real: node server/index.js (PORT, DATA_DIR, reinício do processo) ---------- */
const livre = await new Promise(res => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const dir2 = path.join(tmp, 'data2'), saida = [];
const subir = () => new Promise((resolve, reject) => {
  const p = spawn(process.execPath, [path.join(raiz, 'server', 'index.js')], { env: { ...process.env, PORT: String(livre), DATA_DIR: dir2 }, stdio: ['ignore', 'pipe', 'pipe'], cwd: tmp });
  p.stdout.on('data', c => { saida.push(String(c)); if (String(c).includes('ouvindo')) resolve(p); });
  p.stderr.on('data', c => saida.push(String(c)));
  p.on('exit', () => reject(new Error('processo terminou antes de subir')));
  setTimeout(() => reject(new Error('o servidor não subiu em 10 s')), 10000).unref();
});
const parar = p => new Promise(res => { p.removeAllListeners('exit'); p.once('exit', res); p.kill(); });
let proc = await subir();
r = await req(livre, 'GET', '/api/health');
check(r.status === 200, 'node server/index.js sobe na porta de PORT');
r = await criar(livre, 'menino');
const codE = r.json && r.json.codigo;
check(r.status === 200 && /^[A-Z2-9]{6}$/.test(codE || ''), 'cria código pelo processo real');
await parar(proc);
proc = await subir();
r = await entrar(livre, codE);
check(r.status === 200 && decodeSexo(r.json.r) === 'o', 'o código continua valendo depois de reiniciar o processo (DATA_DIR)');
await parar(proc);
check(!saida.join('').match(/menin/i) && !saida.join('').includes(codE), 'o processo real também não loga sexo nem código');

fs.rmSync(tmp, { recursive: true, force: true });
process.stdout.write(falhas ? `\n${falhas} verificação(ões) do servidor falharam.\n` : '\nServidor: tudo certo.\n');
process.exit(falhas ? 1 : 0);
