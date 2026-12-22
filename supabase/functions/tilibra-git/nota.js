// Formatação de horários e o arquivo .md da reunião.
const dois = (n) => String(n).padStart(2, '0');

export const cronometro = (s) => `${dois(Math.floor(s / 3600))}:${dois(Math.floor(s / 60) % 60)}:${dois(Math.floor(s) % 60)}`;

// Horário de Brasília sempre: o mesmo arquivo é gerado no navegador e no servidor, que roda em UTC.
const formato = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
const dataHora = (d) => formato.format(d).split(' ');
export const horaMinuto = (d) => dataHora(d)[1];
export const dataDe = (d) => dataHora(d)[0];

/** O nome vira pasta ou arquivo no Git e no Obsidian. A mesma regra está no banco (tilibra_nome_valido). */
export const nomeValido = (nome) => nome === nome.trim() && nome.length > 0 && nome.length <= 80 && !/[/\\:*?"<>|#^[\]\p{Cc}]|^\.|\.$/u.test(nome);

/** nomes: { "0": "Ana" }. Sem nome, a voz é "Pessoa N". */
export const nomeDaVoz = (nomes, pessoa) => (nomes?.[pessoa] ?? '').trim() || `Pessoa ${pessoa + 1}`;

/** Vozes com o mesmo nome são a mesma pessoa. Ignora maiúsculas e acentos. Devolve [[0, 2], [1]], na ordem das vozes. */
export function juntarVozes(nomes, pessoas) {
  const chave = (p) => nomeDaVoz(nomes, p).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return [...Map.groupBy([...new Set(pessoas)].sort((a, b) => a - b), chave).values()];
}

/** Horário do relógio de um instante da gravação. marcos: [{ audio, relogio }], um a cada início ou retomada. */
export function relogioDe(marcos, segundos) {
  let m = marcos[0];
  for (const x of marcos) if (x.audio <= segundos + 0.05) m = x;
  return new Date(m.relogio + (segundos - m.audio) * 1000);
}

/** O resumo é feito antes de a pessoa dar nome às vozes: onde ele diz "Pessoa 2", entra o nome dado depois. */
export const comNomes = (texto, nomes) => texto.replace(/\bPessoa (\d+)\b/g, (_, n) => nomeDaVoz(nomes, n - 1));

/** Os dois checklists, sempre separados: origem no banco e título na tela e no .md. */
export const LISTAS = [['comentario', 'A fazer, pelos comentários'], ['fala', 'A fazer, pela transcrição']];

/** "Ana, até sexta". */
export const quemEPrazo = (t, nomes) => [comNomes(t.quem, nomes), t.prazo].filter(Boolean).join(', ');

/**
 * Texto do arquivo .md. falas: [{ id, inicio, texto, pessoa }]; nomes: { "0": "Ana" }; anotacoes: [{ fala_id, autor_nome, texto }];
 * resumo: ["tópico"] ou null; tarefas: [{ origem, texto, quem, prazo, feita }].
 */
export function paraMarkdown({ evento, reuniao, falas, marcos, nomes: vozes, anotacoes = [], resumo = null, tarefas = [] }) {
  const d = new Date(marcos[0].relogio);
  const texto = (s) => JSON.stringify(s);
  const nomes = [...new Set(falas.map((f) => nomeDaVoz(vozes, f.pessoa)))];
  const topo = [
    '---',
    `evento: ${texto(evento)}`,
    `reuniao: ${texto(reuniao)}`,
    `data: ${dataDe(d)}`,
    `inicio: "${horaMinuto(d)}"`,
    `pessoas: [${nomes.map(texto).join(', ')}]`,
    '---',
  ].join('\n');
  const daFala = Map.groupBy(anotacoes, (a) => a.fala_id);
  const ata = resumo ? [
    `## Resumo\n\n${resumo.map((t) => `- ${comNomes(t, vozes)}`).join('\n')}`,
    ...LISTAS.map(([origem, titulo]) => {
      const itens = tarefas.filter((t) => t.origem === origem).map((t) => {
        const detalhe = quemEPrazo(t, vozes);
        return `- [${t.feita ? 'x' : ' '}] ${comNomes(t.texto, vozes)}${detalhe ? ` (${detalhe})` : ''}`;
      });
      return `## ${titulo}\n\n${itens.join('\n') || 'Nada a fazer.'}`;
    }),
    '## Transcrição',
  ] : [];
  const corpo = falas.flatMap((f) => [
    `**${horaMinuto(relogioDe(marcos, f.inicio))}** \`${cronometro(f.inicio)}\` **${nomeDaVoz(vozes, f.pessoa)}:** ${f.texto}`,
    ...(daFala.get(f.id) ?? []).map((a) => `> [!note] ${a.autor_nome}\n${a.texto.split('\n').map((l) => `> ${l}`).join('\n')}`),
  ]);
  return [topo, ...ata, ...corpo].join('\n\n') + '\n';
}
