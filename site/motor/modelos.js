// Lista dos modelos e download com progresso. Depois do primeiro uso, saem do cache do navegador.

const CACHE = 'tilibra-modelos-v1';
const local = ['localhost', '127.0.0.1'].includes(self.location.hostname);
const PARAKEET = local
  ? new URL('../../grande/', import.meta.url).href
  : 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/main/';
const AQUI = new URL('../modelos/', import.meta.url).href;

export const MODELOS = {
  encoder: { url: PARAKEET + 'encoder.int8.onnx', bytes: 653312901, sha256: '269c3819b33395c9a85b68afa6378d76cb52ccb2f38cb9e657285c23e0a1ebe8' },
  decoder: { url: PARAKEET + 'decoder.int8.onnx', bytes: 11845274, sha256: '0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5' },
  joiner: { url: PARAKEET + 'joiner.int8.onnx', bytes: 6355277, sha256: 'cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98' },
  vocab: { url: AQUI + 'parakeet-tokens.txt', bytes: 93939, sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
  turnos: { url: AQUI + 'pyannote-segmentation-3.0.onnx', bytes: 5992913, sha256: '220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079' },
  voz: { url: AQUI + 'wespeaker_en_voxceleb_resnet34_LM.onnx', bytes: 26530589, sha256: 'ce2c5db3fb2c438f1d58de35577c951bc27ea0d41ef74968de4a480a1a59e39b' },
  vad: { url: AQUI + 'silero_vad.onnx', bytes: 643854, sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6' },
};
export const BYTES_TOTAIS = Object.values(MODELOS).reduce((s, m) => s + m.bytes, 0);

const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

/** Baixa (ou lê do cache) um modelo e confere se é exatamente o arquivo esperado. */
export async function obter(nome, aoReceber) {
  const { url, bytes, sha256 } = MODELOS[nome];
  const cache = await caches.open(CACHE).catch(() => null);
  const guardado = await cache?.match(url);
  if (guardado) {
    const dados = new Uint8Array(await guardado.arrayBuffer());
    if (dados.length === bytes) {
      aoReceber(bytes);
      return dados;
    }
    await cache.delete(url);
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Não consegui baixar ${nome} (erro ${r.status}).`);
  const dados = new Uint8Array(bytes);
  let lidos = 0;
  const leitor = r.body.getReader();
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    if (lidos + value.length > bytes) throw new Error(`O arquivo ${nome} veio com tamanho errado.`);
    dados.set(value, lidos);
    lidos += value.length;
    aoReceber(value.length);
  }
  if (lidos !== bytes || hex(await crypto.subtle.digest('SHA-256', dados)) !== sha256) {
    throw new Error(`O arquivo ${nome} veio incompleto ou diferente do esperado. Tente de novo.`);
  }
  // Sem espaço para guardar, o sistema funciona do mesmo jeito, só baixa de novo na próxima vez.
  await cache?.put(url, new Response(dados)).catch(() => {});
  return dados;
}
