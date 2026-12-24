// Regra única para o nome do bebê (usada pelo servidor, pelo jogo offline e copiada em public/segredo.html).
// Letras (com acento), espaço, hífen e apóstrofo; de 2 a 24 caracteres. Devolve o nome limpo ou ''.
export function limparNome(v) {
  if (typeof v !== 'string' || v.length > 100) return '';
  const n = v.normalize('NFC').replace(/\s+/g, ' ').trim();
  return n.length >= 2 && n.length <= 24 && /^\p{L}[\p{L} '\u2019-]*$/u.test(n) ? n : '';
}
