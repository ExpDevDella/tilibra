// O que ainda não chegou ao banco fica guardado neste aparelho e é reenviado até dar certo.
// Cada linha ocupa uma chave própria do armazenamento, para duas abas não apagarem o trabalho uma da outra.
export class Fila {
  /** enviar(tabela, linhas) grava no banco e lança erro se falhar. aoMudar(pendentes, erro) atualiza a tela. */
  constructor({ usuario, tabelas, enviar, aoMudar = () => {}, guarda = localStorage, esperar = (fn, ms) => setTimeout(fn, ms) }) {
    Object.assign(this, { prefixo: `tilibra-fila:${usuario}:`, tabelas, enviar, aoMudar, guarda, esperar });
    this.falhas = 0;
    this.andando = null;
  }

  #chaves(tabela = '') {
    const inicio = this.prefixo + (tabela && `${tabela}:`);
    return Array.from({ length: this.guarda.length }, (_, i) => this.guarda.key(i)).filter((k) => k.startsWith(inicio));
  }

  get pendentes() { return this.#chaves().length; }

  /** Junta com o que já estava esperando para a mesma linha. */
  por(tabela, linha) {
    const chave = `${this.prefixo}${tabela}:${linha.id}`;
    this.guarda.setItem(chave, JSON.stringify({ ...JSON.parse(this.guarda.getItem(chave) ?? '{}'), ...linha }));
    this.aoMudar(this.pendentes, null);
    this.esvaziar();
  }

  /** Devolve true quando não sobra nada para enviar. */
  esvaziar() {
    this.andando ??= this.#enviarTudo().finally(() => { this.andando = null; });
    return this.andando;
  }

  async #enviarTudo() {
    try {
      while (this.pendentes) {
        for (const tabela of this.tabelas) {
          const lote = this.#chaves(tabela).slice(0, 200).map((k) => [k, this.guarda.getItem(k)]);
          if (!lote.length) continue;
          await this.enviar(tabela, lote.map(([, v]) => JSON.parse(v)));
          // Se mudou durante o envio, continua na fila com o valor novo.
          for (const [k, v] of lote) if (this.guarda.getItem(k) === v) this.guarda.removeItem(k);
        }
      }
      this.falhas = 0;
      this.aoMudar(0, null);
      return true;
    } catch (e) {
      this.falhas += 1;
      this.aoMudar(this.pendentes, e);
      if (!this.marcado) {
        this.marcado = true;
        this.esperar(() => { this.marcado = false; this.esvaziar(); }, Math.min(60000, 2000 * 2 ** (this.falhas - 1)));
      }
      return false;
    }
  }
}
