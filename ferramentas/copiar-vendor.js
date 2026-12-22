// Copia o ONNX Runtime do node_modules para o site (npm run vendor).
import { copyFileSync } from 'node:fs';
for (const f of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  copyFileSync(new URL(`../node_modules/onnxruntime-web/dist/${f}`, import.meta.url), new URL(`../site/vendor/${f}`, import.meta.url));
}
