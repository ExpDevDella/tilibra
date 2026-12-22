// Entrega o som do microfone em blocos de 0,1 s.
class Microfone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bloco = new Float32Array(1600);
    this.n = 0;
  }

  process([entrada]) {
    const canal = entrada[0];
    if (!canal) return true;
    for (const x of canal) {
      this.bloco[this.n++] = x;
      if (this.n === this.bloco.length) {
        this.port.postMessage(this.bloco, [this.bloco.buffer]);
        this.bloco = new Float32Array(1600);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('microfone', Microfone);
