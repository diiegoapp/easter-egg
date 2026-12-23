import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// npm run dev           -> servidor de desenvolvimento (http://localhost:5173); /api vai para o servidor (npm start)
// npm run build         -> pasta dist/ (para hospedar; o servidor server/index.js serve esta pasta)
// npm run build:single  -> dist-single/index.html (arquivo ÚNICO e offline, para o dia da festa)
const API = process.env.API_URL || 'http://localhost:3000';
const proxy = { '/api': { target: API } };

// /segredo -> public/segredo.html (em produção quem faz isso é o server/index.js)
const rotaSegredo = () => {
  const mw = (req, res, next) => { if (/^\/segredo\/?(\?.*)?$/.test(req.url || '')) req.url = '/segredo.html'; next(); };
  return {
    name: 'rota-segredo',
    configureServer: s => { s.middlewares.use(mw); },
    configurePreviewServer: s => { s.middlewares.use(mw); }
  };
};

export default defineConfig(({ mode }) => ({
  plugins: [rotaSegredo(), ...(mode === 'single' ? [viteSingleFile()] : [])],
  // o arquivo único não usa nada de public/ (nem a página /segredo): sai só o index.html
  publicDir: mode === 'single' ? false : 'public',
  server: { host: true, port: 5173, open: true, proxy },
  preview: { proxy },
  build: {
    target: 'esnext',
    outDir: mode === 'single' ? 'dist-single' : 'dist'
  }
}));
