// Ponto de entrada: PORT (padrão 3000), DATA_DIR (padrão /data), PROXY_HOPS (padrão 1).
import { startServer } from './app.js';

const porta = Number.parseInt(process.env.PORT ?? '', 10);
let app;
try {
  app = await startServer({ port: Number.isInteger(porta) && porta >= 0 && porta < 65536 ? porta : 3000 });
} catch (e) {
  console.error('[erro] não foi possível iniciar (porta ocupada ou pasta de dados sem permissão de escrita):', e.code || e.name);
  process.exit(1);
}
console.log(`[servidor] ouvindo na porta ${app.port}; dados em ${app.dataDir}`);

let saindo = false;
async function encerrar() {
  if (saindo) return;
  saindo = true;
  setTimeout(() => process.exit(1), 5000).unref();
  await app.close();
  process.exit(0);
}
process.on('SIGTERM', encerrar);
process.on('SIGINT', encerrar);
