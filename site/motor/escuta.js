// Corta o áudio contínuo em trechos de fala, com o Silero VAD.

const TAXA = 16000;
const BLOCO = 512;
const LIMIAR_INICIO = 0.5;
const LIMIAR_FIM = 0.35;
const SILENCIO = 0.6; // segundos de silêncio que encerram o trecho
const MAXIMO = 15; // segundos; fala mais longa é cortada para não atrasar a tela
const MINIMO = 0.3;
const FOLGA = 0.25; // áudio guardado antes e depois da fala

export class Escuta {
  /** aoFechar({ audio, inicio }) recebe cada trecho; inicio em segundos desde o começo. */
  constructor(ort, sessao, aoFechar) {
    Object.assign(this, { ort, sessao, aoFechar });
    const zero = () => new ort.Tensor('float32', new Float32Array(128), [2, 1, 64]);
    this.h = zero();
    this.c = zero();
    this.resto = new Float32Array(0);
    this.blocos = [];
    this.lidos = 0; // blocos já analisados
    this.falando = false;
    this.silencio = 0;
    this.comFala = 0;
  }

  async ouvir(amostras) {
    const x = new Float32Array(this.resto.length + amostras.length);
    x.set(this.resto);
    x.set(amostras, this.resto.length);
    let i = 0;
    for (; i + BLOCO <= x.length; i += BLOCO) await this.#bloco(x.slice(i, i + BLOCO));
    this.resto = x.slice(i);
  }

  async #bloco(bloco) {
    const r = await this.sessao.run({ x: new this.ort.Tensor('float32', bloco, [1, BLOCO]), h: this.h, c: this.c });
    this.h = r.new_h;
    this.c = r.new_c;
    const p = r.prob.data[0];
    const s = BLOCO / TAXA;
    this.blocos.push(bloco);
    this.lidos++;
    if (!this.falando) {
      if (p >= LIMIAR_INICIO) {
        this.falando = true;
        this.silencio = 0;
        this.comFala = s;
      } else if (this.blocos.length * s > FOLGA) this.blocos.shift();
      return;
    }
    if (p < LIMIAR_FIM) this.silencio += s;
    else {
      this.silencio = 0;
      this.comFala += s;
    }
    const duracao = this.blocos.length * s;
    // Perto do limite, aproveita a primeira pausa curta para não cortar palavra no meio.
    const pausaBoa = duracao > MAXIMO * 0.6 && this.silencio >= 0.2;
    if (this.silencio >= SILENCIO || pausaBoa || duracao >= MAXIMO) await this.#fechar();
  }

  async #fechar() {
    const s = BLOCO / TAXA;
    const sobra = Math.max(0, Math.floor((this.silencio - FOLGA) / s));
    const usados = this.blocos.slice(0, this.blocos.length - sobra);
    const inicio = (this.lidos - this.blocos.length) * s;
    const valido = this.comFala >= MINIMO;
    this.blocos = sobra ? this.blocos.slice(-Math.min(sobra, Math.ceil(FOLGA / s))) : [];
    this.falando = false;
    this.silencio = 0;
    this.comFala = 0;
    if (!valido) return;
    const audio = new Float32Array(usados.length * BLOCO);
    usados.forEach((b, i) => audio.set(b, i * BLOCO));
    await this.aoFechar({ audio, inicio });
  }

  /** Fim da gravação: entrega o que ainda estava aberto. */
  async encerrar() {
    if (this.falando) await this.#fechar();
  }
}
