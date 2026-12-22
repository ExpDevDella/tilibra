// Formatação de horários e o arquivo .md da reunião.
const dois = (n) => String(n).padStart(2, '0');

export const cronometro = (s) => `${dois(Math.floor(s / 3600))}:${dois(Math.floor(s / 60) % 60)}:${dois(Math.floor(s) % 60)}`;
export const horaMinuto = (d) => `${dois(d.getHours())}:${dois(d.getMinutes())}`;

/** Horário do relógio de um instante da gravação. marcos: [{ audio, relogio }], um a cada início ou retomada. */
export function relogioDe(marcos, segundos) {
  let m = marcos[0];
  for (const x of marcos) if (x.audio <= segundos + 0.05) m = x;
  return new Date(m.relogio + (segundos - m.audio) * 1000);
}

/** Texto do arquivo .md. falas: [{ inicio, texto, pessoa }]; nomeDe(pessoa) devolve o nome. */
export function paraMarkdown({ evento, reuniao, falas, marcos, nomeDe }) {
  const d = new Date(marcos[0].relogio);
  const texto = (s) => JSON.stringify(s);
  const nomes = [...new Set(falas.map((f) => nomeDe(f.pessoa)))];
  const topo = [
    '---',
    `evento: ${texto(evento)}`,
    `reuniao: ${texto(reuniao)}`,
    `data: ${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`,
    `inicio: "${horaMinuto(d)}"`,
    `pessoas: [${nomes.map(texto).join(', ')}]`,
    '---',
  ].join('\n');
  const corpo = falas.map((f) => `**${horaMinuto(relogioDe(marcos, f.inicio))}** \`${cronometro(f.inicio)}\` **${nomeDe(f.pessoa)}:** ${f.texto}`);
  return [topo, ...corpo].join('\n\n') + '\n';
}
