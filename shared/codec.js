// Ofuscação (NÃO é criptografia) do campo `r` de POST /api/entrar.
// Serve só para o sexo não aparecer legível na aba Network do navegador: cada resposta sai
// diferente (nonce aleatório) e sem a palavra "menino"/"menina". Quem lê o código-fonte consegue
// decodificar; a proteção de verdade é o código aleatório + o limite de tentativas no servidor.
// Usado pelo servidor (encodeSexo) e pelo jogo (decodeSexo).

const MAGIC = [0x45, 0x47];             // "EG": confere se a decodificação deu certo
const SALT = 0x27122026;
const TAMANHO = 12;                      // 4 bytes de nonce + 8 de dados

function chave(nonce) {                  // mulberry32 semeado pelo nonce
  let a = (nonce[0] | (nonce[1] << 8) | (nonce[2] << 16) | (nonce[3] << 24)) ^ SALT;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) & 0xff);
  };
}

const paraB64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// sexo: 'o' (menino) ou 'a' (menina). rnd: 9 bytes aleatórios (4 de nonce + 5 de enchimento).
export function encodeSexo(sexo, rnd) {
  if (sexo !== 'o' && sexo !== 'a') throw new Error('sexo inválido');
  const nonce = Array.from(rnd.slice(0, 4));
  const claro = [...MAGIC, sexo.charCodeAt(0), ...Array.from(rnd.slice(4, 9))];
  const k = chave(nonce);
  return paraB64([...nonce, ...claro.map(b => b ^ k())]);
}

// Devolve 'o', 'a' ou null (resposta fora do formato).
export function decodeSexo(r) {
  if (typeof r !== 'string' || !/^[A-Za-z0-9_-]{16}$/.test(r)) return null;
  let bin;
  try { bin = atob(r.replace(/-/g, '+').replace(/_/g, '/')); } catch (e) { return null; }
  if (bin.length !== TAMANHO) return null;
  const bytes = Array.from(bin, c => c.charCodeAt(0));
  const nonce = bytes.slice(0, 4), k = chave(nonce);
  const claro = bytes.slice(4).map(b => b ^ k());
  if (claro[0] !== MAGIC[0] || claro[1] !== MAGIC[1]) return null;
  const s = String.fromCharCode(claro[2]);
  return s === 'o' || s === 'a' ? s : null;
}

// O nome do bebê entrega o sexo, então viaja ofuscado do mesmo jeito. Tamanho sempre igual
// (4 de nonce + 2 de marca + 96 de nome) para o comprimento da resposta não dar pista.
const NOME_BYTES = 96;
export function encodeNome(nome, rnd) {
  const dados = new TextEncoder().encode(String(nome));
  if (dados.length > NOME_BYTES) throw new Error('nome longo demais');
  const nonce = Array.from(rnd.slice(0, 4)), k = chave(nonce);
  const claro = [...MAGIC, ...dados, ...new Array(NOME_BYTES - dados.length).fill(0)];
  return paraB64([...nonce, ...claro.map(b => b ^ k())]);
}

// Devolve o nome ('' se não houver) ou null (resposta fora do formato).
export function decodeNome(n) {
  if (typeof n !== 'string' || !/^[A-Za-z0-9_-]{136}$/.test(n)) return null;
  const bytes = Array.from(atob(n.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const k = chave(bytes.slice(0, 4)), claro = bytes.slice(4).map(b => b ^ k());
  if (claro[0] !== MAGIC[0] || claro[1] !== MAGIC[1]) return null;
  return new TextDecoder().decode(new Uint8Array(claro.slice(2).filter(b => b !== 0)));
}
