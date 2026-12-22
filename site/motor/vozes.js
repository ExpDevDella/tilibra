// Quem está falando: acha as trocas de voz num trecho e compara cada voz com as já ouvidas.
import { fbankVoz } from './caracteristicas.js';

const TAXA = 16000;
const JANELA = 10 * TAXA;
const LIMIAR = 0.5; // semelhança mínima para ser a mesma pessoa
const DURACAO_CONFIAVEL = 1.2; // segundos; fala mais curta não cria pessoa nova

const escalar = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};
const normalizar = (v) => {
  const n = Math.sqrt(escalar(v, v)) || 1;
  return Float32Array.from(v, (x) => x / n);
};
export const semelhanca = (a, b) => escalar(a, b) / (Math.sqrt(escalar(a, a) * escalar(b, b)) || 1);

export class SeparadorDeTurnos {
  constructor(ort, sessao) {
    Object.assign(this, { ort, sessao });
  }

  /** Turnos de fala do trecho: [{ inicio, fim }], em segundos. */
  async separar(audio) {
    const turnos = [];
    for (let ini = 0; ini < audio.length; ini += JANELA) {
      const x = new Float32Array(JANELA);
      x.set(audio.subarray(ini, ini + JANELA));
      const r = await this.sessao.run({ x: new this.ort.Tensor('float32', x, [1, 1, JANELA]) });
      const [, n, classes] = r.y.dims;
      const passo = 10 / n;
      const base = ini / TAXA;
      let atual = null;
      for (let t = 0; t < n; t++) {
        let c = 0;
        for (let k = 1; k < classes; k++) if (r.y.data[t * classes + k] > r.y.data[t * classes + c]) c = k;
        if (atual && atual.classe === c) atual.fim = base + (t + 1) * passo;
        else {
          atual = { classe: c, inicio: base + t * passo, fim: base + (t + 1) * passo };
          if (c) turnos.push(atual);
        }
      }
    }
    // Une pausas curtas da mesma voz e joga fora estalos.
    const duracao = audio.length / TAXA;
    const juntos = [];
    for (const t of turnos) {
      const u = juntos[juntos.length - 1];
      if (u && u.classe === t.classe && t.inicio - u.fim < 0.35 && Math.floor(u.inicio / 10) === Math.floor(t.inicio / 10)) u.fim = t.fim;
      else juntos.push({ ...t });
    }
    return juntos
      .map((t) => ({ inicio: t.inicio, fim: Math.min(t.fim, duracao) }))
      .filter((t) => t.fim - t.inicio > 0.25);
  }
}

export class ImpressaoDeVoz {
  constructor(ort, sessao) {
    Object.assign(this, { ort, sessao });
  }

  async calcular(audio) {
    const { dados, quadros } = fbankVoz(audio);
    if (quadros < 10) return null;
    const r = await this.sessao.run({ feats: new this.ort.Tensor('float32', dados, [1, quadros, 80]) });
    return normalizar(r.embs.data);
  }
}

/** Guarda as vozes da reunião. Voz 0 é a "Pessoa 1". */
export class Pessoas {
  constructor(limiar = LIMIAR) {
    this.limiar = limiar;
    this.somas = [];
  }

  /** Diz de quem é a impressão. Sem impressão (fala curta demais), devolve a pessoa sugerida. */
  identificar(impressao, duracao, sugerida = 0) {
    if (!impressao) {
      if (this.somas.length === 0) return 0;
      return Math.min(sugerida, this.somas.length - 1);
    }
    let melhor = -1;
    let nota = -1;
    this.somas.forEach((s, i) => {
      const v = semelhanca(impressao, s);
      if (v > nota) [melhor, nota] = [i, v];
    });
    const confiavel = duracao >= DURACAO_CONFIAVEL;
    if (melhor < 0 || (nota <= this.limiar && confiavel)) {
      this.somas.push(Float32Array.from(impressao, (x) => x * duracao));
      return this.somas.length - 1;
    }
    if (confiavel) this.somas[melhor] = this.somas[melhor].map((x, i) => x + impressao[i] * duracao);
    return melhor;
  }
}

/**
 * Revisão no fim da reunião: reagrupa todas as falas de uma vez, sem depender da ordem.
 * Recebe [{ impressao, duracao }] e devolve o número da pessoa de cada fala, na ordem em que falaram.
 */
export function reagrupar(falas, limiar = LIMIAR) {
  let grupos = [];
  falas.forEach((f, i) => {
    if (f.impressao && f.duracao >= DURACAO_CONFIAVEL) grupos.push({ itens: [i], soma: f.impressao.map((x) => x * f.duracao) });
  });
  if (!grupos.length) return falas.map(() => 0);
  for (;;) {
    let par = null;
    let nota = limiar;
    for (let a = 0; a < grupos.length; a++) {
      for (let b = a + 1; b < grupos.length; b++) {
        const v = semelhanca(grupos[a].soma, grupos[b].soma);
        if (v > nota) [par, nota] = [[a, b], v];
      }
    }
    if (!par) break;
    const [a, b] = par;
    grupos[a] = { itens: grupos[a].itens.concat(grupos[b].itens), soma: grupos[a].soma.map((x, i) => x + grupos[b].soma[i]) };
    grupos.splice(b, 1);
  }
  grupos = grupos.sort((a, b) => Math.min(...a.itens) - Math.min(...b.itens));
  const dono = new Array(falas.length).fill(-1);
  grupos.forEach((g, n) => g.itens.forEach((i) => { dono[i] = n; }));
  falas.forEach((f, i) => {
    if (dono[i] >= 0) return;
    if (f.impressao) {
      const notas = grupos.map((g) => semelhanca(f.impressao, g.soma));
      dono[i] = notas.indexOf(Math.max(...notas));
    } else dono[i] = i > 0 ? dono[i - 1] : 0;
  });
  return dono;
}
