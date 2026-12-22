// Servidor local de testes: npm start e abrir http://localhost:5600
// Se a pasta grande/ existir, os modelos do Parakeet saem dela em vez da internet.
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const raiz = new URL('.', import.meta.url).pathname;
const tipos = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
createServer((req, res) => {
  const caminho = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const arquivo = caminho.startsWith('/grande/') ? join(raiz, caminho) : join(raiz, 'site', caminho.endsWith('/') ? caminho + 'index.html' : caminho);
  try {
    const { size } = statSync(arquivo);
    res.writeHead(200, { 'Content-Type': tipos[extname(arquivo)] ?? 'application/octet-stream', 'Content-Length': size });
    createReadStream(arquivo).pipe(res);
  } catch {
    res.writeHead(404).end();
  }
}).listen(5600, () => console.log('http://localhost:5600'));
