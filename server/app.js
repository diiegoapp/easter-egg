// Servidor do chá revelação (Node puro, sem dependências).
//   POST /api/segredo {sexo,nome} -> {codigo} (cria um código de 6 caracteres)
//   POST /api/entrar  {codigo} -> {ok, r, n} (sexo e nome ofuscados; 404 se o código não existe)
//   GET  /api/health           -> {ok:true}
//   GET  /segredo              -> segredo.html (celular de quem sabe o segredo)
//   GET  /*                    -> arquivos de dist/
// Regras: nunca logar corpo de requisição, nem o sexo, nem o nome; nenhum endpoint lista códigos;
// o sexo só é gravado no arquivo de dados (DATA_DIR), nunca em outro lugar.
import http from 'node:http';
import fsp from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { encodeSexo, encodeNome } from '../shared/codec.js';
import { limparNome } from '../shared/nome.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';         // 31 símbolos, sem 0 O 1 I L
const CODIGO_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/;
const MAX_CORPO = 1024;                                      // 1 KB
const MAX_CODIGOS = 500;
const SEXOS = new Map([['menino', 'o'], ['menina', 'a']]);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json'
};

function gerarCodigo() {
  let c = '';
  for (let i = 0; i < 6; i++) c += ALFABETO[crypto.randomInt(ALFABETO.length)];
  return c;
}
function normalizarCodigo(v) {
  if (typeof v !== 'string' || v.length > 64) return '';
  return v.toUpperCase().replace(/[\s-]+/g, '');
}

/* ---------- armazenamento (arquivo JSON, escrita atômica) ---------- */
async function abrirArmazem(dir) {
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  const arquivo = path.join(dir, 'segredos.json');
  const codigos = new Map();                                 // código -> { s: 'o'|'a', t: epoch ms }
  let texto = null;
  try { texto = await fsp.readFile(arquivo, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (texto !== null) {
    try {
      const obj = JSON.parse(texto);
      for (const [k, v] of Object.entries((obj && obj.codigos) || {})) {
        if (CODIGO_RE.test(k) && v && (v.s === 'o' || v.s === 'a')) codigos.set(k, { s: v.s, n: limparNome(v.n), t: Number(v.t) || 0 });
      }
    } catch (e) {                                            // não logar e.message: o erro de JSON cita trecho do conteúdo
      await fsp.rename(arquivo, `${arquivo}.corrompido-${Date.now()}`);
      console.error('[dados] arquivo ilegível: movido para backup; começando vazio');
    }
  }

  let fila = Promise.resolve();
  function salvar() {
    const trabalho = fila.then(async () => {
      const json = JSON.stringify({ versao: 1, codigos: Object.fromEntries(codigos) });
      const tmp = `${arquivo}.${crypto.randomBytes(6).toString('hex')}.tmp`;
      try {
        const fh = await fsp.open(tmp, 'w', 0o600);
        try { await fh.writeFile(json); await fh.sync(); } finally { await fh.close(); }
        await fsp.rename(tmp, arquivo);                      // troca atômica
      } catch (e) { await fsp.rm(tmp, { force: true }).catch(() => {}); throw e; }
      try { const d = await fsp.open(dir, 'r'); try { await d.sync(); } finally { await d.close(); } } catch (e) { /* não suportado no Windows */ }
    });
    fila = trabalho.catch(() => {});
    return trabalho;
  }
  await salvar();                                            // falha já na subida se a pasta não for gravável

  return {
    achar: c => codigos.get(c),
    async criar(sexo, nome) {
      if (codigos.size >= MAX_CODIGOS) { const e = new Error('cheio'); e.status = 503; throw e; }
      let codigo;
      do { codigo = gerarCodigo(); } while (codigos.has(codigo));
      codigos.set(codigo, { s: sexo, n: nome, t: Date.now() });
      try { await salvar(); } catch (e) { codigos.delete(codigo); throw e; }
      return codigo;                                         // só devolve depois de gravado em disco
    },
    espera: () => fila
  };
}

/* ---------- limite de tentativas por IP ---------- */
function criarLimitador(max, janelaMs) {
  const mapa = new Map();                                    // ip -> { n, ate }
  const limpar = () => {
    const agora = Date.now();
    for (const [ip, v] of mapa) if (v.ate <= agora) mapa.delete(ip);
    while (mapa.size > 10000) mapa.delete(mapa.keys().next().value);
  };
  const timer = setInterval(limpar, 60000); timer.unref();
  return {
    // segundos até liberar, ou 0 se pode seguir
    bloqueado(ip) {
      const v = mapa.get(ip);
      if (!v || v.ate <= Date.now() || v.n < max) return 0;
      return Math.ceil((v.ate - Date.now()) / 1000);
    },
    registrar(ip) {
      const agora = Date.now(); let v = mapa.get(ip);
      if (!v || v.ate <= agora) { v = { n: 0, ate: agora + janelaMs }; mapa.set(ip, v); }
      v.n++;
    },
    parar: () => clearInterval(timer)
  };
}

function ipDoCliente(req, saltos) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff) {
    const partes = xff.split(',').map(s => s.trim()).filter(Boolean);
    const ip = partes[partes.length - saltos];               // conta a partir da direita: o que o proxy confiável anexou
    if (ip && ip.length <= 64) return ip.replace(/^::ffff:/, '');
  }
  return (req.socket.remoteAddress || 'desconhecido').replace(/^::ffff:/, '');
}

/* ---------- HTTP ---------- */
const CABECALHOS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };

function enviar(res, status, corpo, tipo, extra) {
  if (res.headersSent) return;
  res.writeHead(status, { ...CABECALHOS, 'Content-Type': tipo, 'Content-Length': Buffer.byteLength(corpo), ...extra });
  res.end(corpo);
}
function json(res, status, obj, extra) {
  enviar(res, status, JSON.stringify(obj), 'application/json; charset=utf-8', { 'Cache-Control': 'no-store', ...extra });
}
function erroHttp(status) { const e = new Error('http'); e.status = status; return e; }

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const tipo = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (tipo !== 'application/json') return reject(erroHttp(415));
    if (Number(req.headers['content-length']) > MAX_CORPO) return reject(erroHttp(413));
    const partes = []; let tam = 0, fim = false;
    req.on('data', c => {
      if (fim) return;
      tam += c.length;
      if (tam > MAX_CORPO) { fim = true; reject(erroHttp(413)); return; }
      partes.push(c);
    });
    req.on('end', () => {
      if (fim) return;
      try {
        const v = JSON.parse(Buffer.concat(partes).toString('utf8'));
        if (v === null || typeof v !== 'object' || Array.isArray(v)) throw 0;
        resolve(v);
      } catch (e) { reject(erroHttp(400)); }                 // sem logar: a mensagem do JSON.parse cita o conteúdo
    });
    req.on('error', () => reject(erroHttp(400)));
  });
}

async function arquivoEstatico(req, res, urlPath, dist) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch (e) { return json(res, 400, { erro: 'requisicao_invalida' }); }
  if (rel.includes('\0') || rel.includes('\\')) return json(res, 400, { erro: 'requisicao_invalida' });
  const limpo = path.posix.normalize('/' + rel);              // ".." nunca sobe acima da raiz
  if (limpo.split('/').some(seg => seg.startsWith('.'))) return enviar(res, 404, 'Não encontrado', 'text/plain; charset=utf-8');
  let arq = path.join(dist, limpo.endsWith('/') ? limpo + 'index.html' : limpo);
  if (arq !== dist && !arq.startsWith(dist + path.sep)) return enviar(res, 404, 'Não encontrado', 'text/plain; charset=utf-8');
  let st;
  try { st = await fsp.stat(arq); if (st.isDirectory()) { arq = path.join(arq, 'index.html'); st = await fsp.stat(arq); } }
  catch (e) { return enviar(res, 404, 'Não encontrado', 'text/plain; charset=utf-8'); }
  if (!st.isFile()) return enviar(res, 404, 'Não encontrado', 'text/plain; charset=utf-8');
  const ext = path.extname(arq).toLowerCase();
  const cache = ext === '.html' ? 'no-cache' : limpo.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';
  res.writeHead(200, { ...CABECALHOS, 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': cache });
  if (req.method === 'HEAD') return res.end();
  const fluxo = createReadStream(arq);
  fluxo.on('error', () => res.destroy());
  fluxo.pipe(res);
}

export async function startServer(opts = {}) {
  const dataDir = path.resolve(opts.dataDir ?? process.env.DATA_DIR ?? '/data');
  const dist = path.resolve(opts.distDir ?? path.join(AQUI, '..', 'dist'));
  const saltos = Number(opts.proxyHops ?? process.env.PROXY_HOPS ?? 1) || 1;
  const armazem = await abrirArmazem(dataDir);
  const falhasEntrar = criarLimitador(opts.maxFalhas ?? 8, opts.janelaFalhasMs ?? 10 * 60 * 1000);
  const criacoes = criarLimitador(opts.maxCriacoes ?? 10, opts.janelaCriacoesMs ?? 60 * 60 * 1000);

  async function tratar(req, res) {
    const rota = String(req.url).split('?')[0];
    const metodo = req.method;

    if (rota === '/api/health') {
      if (metodo !== 'GET' && metodo !== 'HEAD') return json(res, 405, { erro: 'metodo' }, { Allow: 'GET, HEAD' });
      return json(res, 200, { ok: true });
    }

    if (rota === '/api/segredo') {
      if (metodo !== 'POST') return json(res, 405, { erro: 'metodo' }, { Allow: 'POST' });
      const ip = ipDoCliente(req, saltos);
      const espera = criacoes.bloqueado(ip);
      if (espera) return json(res, 429, { erro: 'muitas_tentativas' }, { 'Retry-After': String(espera) });
      const corpo = await lerCorpo(req);
      const sexo = typeof corpo.sexo === 'string' ? SEXOS.get(corpo.sexo.toLowerCase()) : undefined;
      if (!sexo) return json(res, 400, { erro: 'sexo_invalido' });
      const nome = limparNome(corpo.nome);
      if (!nome) return json(res, 400, { erro: 'nome_invalido' });
      criacoes.registrar(ip);
      const codigo = await armazem.criar(sexo, nome);
      return json(res, 200, { codigo });
    }

    if (rota === '/api/entrar') {
      if (metodo !== 'POST') return json(res, 405, { erro: 'metodo' }, { Allow: 'POST' });
      const ip = ipDoCliente(req, saltos);
      const espera = falhasEntrar.bloqueado(ip);
      if (espera) return json(res, 429, { erro: 'muitas_tentativas' }, { 'Retry-After': String(espera) });
      const corpo = await lerCorpo(req);
      if (typeof corpo.codigo !== 'string') return json(res, 400, { erro: 'codigo_invalido' });
      const reg = CODIGO_RE.test(normalizarCodigo(corpo.codigo)) ? armazem.achar(normalizarCodigo(corpo.codigo)) : undefined;
      if (!reg) { falhasEntrar.registrar(ip); return json(res, 404, { ok: false, erro: 'codigo_nao_encontrado' }); }
      return json(res, 200, { ok: true, r: encodeSexo(reg.s, crypto.randomBytes(9)), n: encodeNome(reg.n || '', crypto.randomBytes(4)) });
    }

    if (rota.startsWith('/api/')) return json(res, 404, { erro: 'nao_encontrado' });

    if (metodo !== 'GET' && metodo !== 'HEAD') return enviar(res, 405, 'Método não permitido', 'text/plain; charset=utf-8', { Allow: 'GET, HEAD' });
    if (rota === '/segredo' || rota === '/segredo/') {
      return arquivoEstatico(req, res, '/segredo.html', dist);
    }
    return arquivoEstatico(req, res, rota, dist);
  }

  const server = http.createServer((req, res) => {
    tratar(req, res).catch(e => {
      const status = e && e.status ? e.status : 500;
      if (status >= 500 && !(e && e.status)) console.error('[erro] falha inesperada:', (e && e.code) || (e && e.name) || 'desconhecida');
      if (status === 413 || status === 415) res.shouldKeepAlive = false;
      json(res, status, { erro: status === 413 ? 'corpo_grande' : status === 415 ? 'tipo_invalido' : status === 400 ? 'requisicao_invalida' : status === 503 ? 'indisponivel' : 'erro_interno' },
        status === 413 || status === 415 ? { Connection: 'close' } : undefined);
    });
  });
  server.keepAliveTimeout = 120000;                          // maior que o idle do proxy (evita 502 em conexão reaproveitada)
  server.headersTimeout = 125000;
  server.requestTimeout = 30000;

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 3000, opts.host ?? '0.0.0.0', resolve);
  });
  return {
    server, dataDir,
    port: server.address().port,
    async close() {
      falhasEntrar.parar(); criacoes.parar();
      await new Promise(r => { server.close(() => r()); server.closeAllConnections(); });
      await armazem.espera();
    }
  };
}
