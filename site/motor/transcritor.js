// Transcrição com o Parakeet v3 (transdutor TDT), rodando no próprio aparelho.
import { melNemo } from './caracteristicas.js';

const SEGUNDOS_POR_QUADRO = 0.08;
const MAX_POR_QUADRO = 5;

const maiorIndice = (v, ini, fim) => {
  let m = ini;
  for (let i = ini + 1; i < fim; i++) if (v[i] > v[m]) m = i;
  return m - ini;
};

/** Quanto o modelo confia no símbolo escolhido, de 0 a 1 (softmax). */
function confianca(v, escolhido, fim) {
  let soma = 0;
  for (let i = 0; i < fim; i++) soma += Math.exp(v[i] - v[escolhido]);
  return 1 / soma;
}

export function lerVocabulario(texto) {
  const vocab = [];
  for (const linha of texto.split('\n')) {
    const corte = linha.lastIndexOf(' ');
    if (corte >= 0) vocab[Number(linha.slice(corte + 1))] = linha.slice(0, corte);
  }
  return vocab;
}

/** O modelo entende 25 línguas e, em trechos curtos, às vezes escreve em cirílico ou grego. Aqui a conversa é em português. */
export const deOutrosAlfabetos = (vocab) => vocab.flatMap((s, i) => (/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(s) ? [i] : []));

/** Junta os pedaços em palavras: [{ texto, inicio, fim, acerto }], em segundos. O acerto é o do pedaço mais duvidoso. */
export function juntarPalavras(pedacos) {
  const palavras = [];
  for (const p of pedacos) {
    if (/^<.*>$/.test(p.texto)) continue;
    const nova = p.texto.startsWith('▁') || palavras.length === 0;
    const texto = p.texto.replaceAll('▁', '');
    if (nova) palavras.push({ texto, inicio: p.inicio, fim: p.fim, acerto: p.acerto });
    else {
      const ultima = palavras[palavras.length - 1];
      ultima.texto += texto;
      ultima.fim = Math.max(ultima.fim, p.fim);
      ultima.acerto = Math.min(ultima.acerto, p.acerto);
    }
  }
  return palavras.filter((p) => p.texto);
}

export class Transcritor {
  constructor(ort, { encoder, decoder, joiner, vocab }) {
    Object.assign(this, { ort, encoder, decoder, joiner, vocab });
    this.vazio = vocab.length - 1; // último símbolo: "nada dito aqui"
    this.outrosAlfabetos = deOutrosAlfabetos(vocab);
  }

  async #passoDecoder(simbolo, estados) {
    const { ort, decoder } = this;
    const [alvo, tam, e1, e2] = decoder.inputNames;
    const r = await decoder.run({
      [alvo]: new ort.Tensor('int32', Int32Array.of(simbolo), [1, 1]),
      [tam]: new ort.Tensor('int32', Int32Array.of(1), [1]),
      [e1]: estados[0],
      [e2]: estados[1],
    });
    const [saida, , n1, n2] = decoder.outputNames;
    return { saida: r[saida], estados: [r[n1], r[n2]] };
  }

  /** Devolve as palavras ditas no áudio, com o tempo de cada uma. */
  async transcrever(audio) {
    const { ort, encoder, joiner, vocab, vazio } = this;
    const { dados, quadros } = melNemo(audio);
    if (quadros < 10) return [];
    const r = await encoder.run({
      audio_signal: new ort.Tensor('float32', dados, [1, 128, quadros]),
      length: new ort.Tensor('int64', BigInt64Array.of(BigInt(quadros)), [1]),
    });
    const enc = r.outputs;
    const [, dim, passos] = enc.dims;
    const total = Math.min(Number(r.encoded_lengths.data[0]), passos);
    const zero = () => new ort.Tensor('float32', new Float32Array(2 * 640), [2, 1, 640]);
    let dec = await this.#passoDecoder(vazio, [zero(), zero()]);
    const pedacos = [];
    let noQuadro = 0;
    for (let t = 0; t < total; ) {
      const quadro = new Float32Array(dim);
      for (let d = 0; d < dim; d++) quadro[d] = enc.data[d * passos + t];
      const j = await joiner.run({
        encoder_outputs: new ort.Tensor('float32', quadro, [1, dim, 1]),
        decoder_outputs: dec.saida,
      });
      const logit = j.outputs.data;
      for (const i of this.outrosAlfabetos) logit[i] = -Infinity;
      const y = maiorIndice(logit, 0, vazio + 1);
      let salto = maiorIndice(logit, vazio + 1, logit.length);
      if (y !== vazio) {
        pedacos.push({
          texto: vocab[y],
          acerto: confianca(logit, y, vazio + 1),
          inicio: t * SEGUNDOS_POR_QUADRO,
          fim: (t + Math.max(salto, 1)) * SEGUNDOS_POR_QUADRO,
        });
        dec = await this.#passoDecoder(y, dec.estados);
        noQuadro++;
      }
      if (salto > 0) noQuadro = 0;
      if (noQuadro >= MAX_POR_QUADRO || (y === vazio && salto === 0)) {
        noQuadro = 0;
        salto = 1;
      }
      t += salto;
    }
    return juntarPalavras(pedacos);
  }
}
