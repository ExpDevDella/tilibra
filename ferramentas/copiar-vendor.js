// Copia as bibliotecas do node_modules para o site (npm run vendor).
import { copyFileSync } from 'node:fs';
import { build } from 'esbuild';

const raiz = (p) => new URL(`../${p}`, import.meta.url).pathname;
for (const f of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) copyFileSync(raiz(`node_modules/onnxruntime-web/dist/${f}`), raiz(`site/vendor/${f}`));
await build({ stdin: { contents: "export { createClient } from '@supabase/supabase-js';", resolveDir: raiz('') }, bundle: true, minify: true, format: 'esm', platform: 'browser', target: 'es2022', outfile: raiz('site/vendor/supabase.mjs') });
copyFileSync(raiz('node_modules/qrcode-generator/dist/qrcode.mjs'), raiz('site/vendor/qrcode.mjs'));
// A função do Supabase é publicada sozinha, então leva a própria cópia do formato da nota.
copyFileSync(raiz('site/nota.js'), raiz('supabase/functions/tilibra-git/nota.js'));
