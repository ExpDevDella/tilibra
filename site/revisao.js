/**
 * A revisão final pode renumerar as vozes. Devolve a pessoa de cada fala mantendo os números que
 * já estavam na tela, para os nomes que alguém deu não trocarem de dono. Fala corrigida à mão não muda.
 * falas: [{ pessoa, corrigida }]; revisadas: [pessoa] na mesma ordem.
 */
export function casarRevisao(falas, revisadas) {
  const votos = {};
  falas.forEach((f, i) => {
    if (f.corrigida) return;
    const chave = `${revisadas[i]}>${f.pessoa}`;
    votos[chave] = (votos[chave] ?? 0) + 1;
  });
  const destino = {};
  const usados = new Set();
  for (const [chave] of Object.entries(votos).sort((a, b) => b[1] - a[1])) {
    const [nova, antiga] = chave.split('>').map(Number);
    if (nova in destino || usados.has(antiga)) continue;
    destino[nova] = antiga;
    usados.add(antiga);
  }
  let livre = Math.max(-1, ...falas.map((f) => f.pessoa)) + 1;
  return falas.map((f, i) => {
    if (f.corrigida) return f.pessoa;
    if (!(revisadas[i] in destino)) destino[revisadas[i]] = livre++;
    return destino[revisadas[i]];
  });
}
