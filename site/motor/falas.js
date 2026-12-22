// Junta transcrição e vozes: de um trecho de áudio, tira as falas com horário e pessoa.

const TAXA = 16000;

/** Reparte as palavras entre os turnos, pelo turno mais próximo do meio da palavra. */
export function repartir(palavras, turnos) {
  if (!turnos.length) return palavras.length ? [{ turno: null, palavras }] : [];
  const partes = [];
  for (const p of palavras) {
    const meio = (p.inicio + p.fim) / 2;
    let melhor = 0;
    let dist = Infinity;
    turnos.forEach((t, i) => {
      const d = meio < t.inicio ? t.inicio - meio : meio > t.fim ? meio - t.fim : 0;
      if (d < dist) [melhor, dist] = [i, d];
    });
    const u = partes[partes.length - 1];
    if (u && u.indice === melhor) u.palavras.push(p);
    else partes.push({ indice: melhor, turno: turnos[melhor], palavras: [p] });
  }
  return partes;
}

export class Motor {
  constructor({ transcritor, separador, impressao, pessoas }) {
    Object.assign(this, { transcritor, separador, impressao, pessoas });
    this.ultima = 0;
  }

  /** Devolve [{ inicio, fim, texto, pessoa, duracao, impressao, acertos }], em segundos de reunião. */
  async processar({ audio, inicio }) {
    const palavras = await this.transcritor.transcrever(audio);
    if (!palavras.length) return [];
    const turnos = await this.separador.separar(audio);
    const falas = [];
    for (const { turno, palavras: ditas } of repartir(palavras, turnos)) {
      const t = turno ?? { inicio: 0, fim: audio.length / TAXA };
      const duracao = t.fim - t.inicio;
      const impressao = await this.impressao.calcular(audio.subarray(Math.floor(t.inicio * TAXA), Math.floor(t.fim * TAXA)));
      const pessoa = this.pessoas.identificar(impressao, duracao, this.ultima);
      this.ultima = pessoa;
      const texto = ditas.map((p) => p.texto).join(' ');
      const acertos = ditas.map((p) => p.acerto);
      const u = falas[falas.length - 1];
      if (u && u.pessoa === pessoa && ditas[0].inicio + inicio - u.fim < 0.8) {
        u.texto += ' ' + texto;
        u.acertos.push(...acertos);
        u.fim = inicio + t.fim;
        if (u.duracao < duracao) Object.assign(u, { impressao, duracao });
      } else falas.push({ inicio: inicio + ditas[0].inicio, fim: inicio + t.fim, texto, pessoa, duracao, impressao, acertos });
    }
    return falas;
  }
}
