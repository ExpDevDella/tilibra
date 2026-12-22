// Roda o motor de voz fora da tela, para a página não travar.
import * as ort from '../vendor/ort.wasm.min.mjs';
import { BYTES_TOTAIS, obter } from './modelos.js';
import { Escuta } from './escuta.js';
import { Motor } from './falas.js';
import { Transcritor, lerVocabulario } from './transcritor.js';
import { ImpressaoDeVoz, Pessoas, SeparadorDeTurnos, reagrupar } from './vozes.js';

ort.env.wasm.wasmPaths = new URL('../vendor/', import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
ort.env.logLevel = 'error';

let partes;
let motor;
let escuta;
let falas = [];
let trechos = [];
let transcrevendo = Promise.resolve();
let fila = Promise.resolve();

const enviar = (tipo, dados = {}) => self.postMessage({ tipo, ...dados });
const falhou = (e) => enviar('erro', { mensagem: e?.message ?? String(e) });

// Os modelos dividem a mesma memória: dois rodando juntos corrompem o resultado um do outro.
let vez = Promise.resolve();
function umPorVez(sessao) {
  return {
    inputNames: sessao.inputNames,
    outputNames: sessao.outputNames,
    run(entradas) {
      const r = vez.then(() => sessao.run(entradas));
      vez = r.catch(() => {});
      return r;
    },
  };
}

async function carregar() {
  let baixados = 0;
  const contar = (n) => {
    baixados += n;
    enviar('progresso', { fracao: baixados / BYTES_TOTAIS });
  };
  const sessao = async (nome) => umPorVez(await ort.InferenceSession.create(await obter(nome, contar), { executionProviders: ['wasm'], logSeverityLevel: 3 }));
  // Um por vez, do maior para o menor, para não estourar a memória.
  const s = {};
  for (const nome of ['encoder', 'decoder', 'joiner', 'turnos', 'voz', 'vad']) s[nome] = await sessao(nome);
  const vocab = lerVocabulario(new TextDecoder().decode(await obter('vocab', contar)));
  partes = {
    vad: s.vad,
    transcritor: new Transcritor(ort, { encoder: s.encoder, decoder: s.decoder, joiner: s.joiner, vocab }),
    separador: new SeparadorDeTurnos(ort, s.turnos),
    impressao: new ImpressaoDeVoz(ort, s.voz),
  };
  enviar('pronto', { threads: ort.env.wasm.numThreads });
}

function comecar() {
  falas = [];
  trechos = [];
  motor = new Motor({ ...partes, pessoas: new Pessoas() });
  escuta = new Escuta(ort, partes.vad, (trecho) => {
    trechos.push(trecho);
    transcrevendo = transcrevendo.then(transcreverProximo).catch(falhou);
  });
}

async function transcreverProximo() {
  const trecho = trechos.shift();
  const t0 = performance.now();
  let novas;
  try {
    novas = await motor.processar(trecho).catch(() => motor.processar(trecho));
  } catch (e) {
    enviar('perdido', { inicio: trecho.inicio, mensagem: e?.message ?? String(e) });
    return;
  }
  for (const f of novas) {
    falas.push(f);
    enviar('fala', { fala: { inicio: f.inicio, texto: f.texto, pessoa: f.pessoa }, acertos: f.acertos });
  }
  enviar('ritmo', { segundos: (performance.now() - t0) / 1000, audio: trecho.audio.length / 16000, espera: trechos.length });
}

async function encerrar() {
  await escuta.encerrar();
  await transcrevendo;
  enviar('revisao', { pessoas: reagrupar(falas) });
}

const acoes = {
  carregar: () => carregar().catch((e) => enviar('sem-preparo', { mensagem: e?.message ?? String(e) })),
  comecar,
  audio: ({ amostras }) => escuta.ouvir(amostras),
  pausar: () => escuta.encerrar(),
  encerrar,
};
self.onmessage = ({ data }) => {
  fila = fila.then(() => acoes[data.tipo](data)).catch(falhou);
};
