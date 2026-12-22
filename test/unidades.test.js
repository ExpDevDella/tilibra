import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Fila } from '../site/fila.js';
import { cronometro, juntarVozes, nomeValido, paraMarkdown, relogioDe } from '../site/nota.js';
import { caber, quebrar, secoesDoResumo } from '../site/imagem.js';
import { casarRevisao } from '../site/revisao.js';
import { lerResposta, lerReuniao, montarPedido } from '../worker/resumo/pedido.js';
import { baixar, codigoDoGit, gravar, lerPng } from '../supabase/functions/tilibra-git/git.js';
import { deOutrosAlfabetos, juntarPalavras, lerVocabulario } from '../site/motor/transcritor.js';
import { repartir } from '../site/motor/falas.js';
import { Pessoas, reagrupar } from '../site/motor/vozes.js';
import { Escuta } from '../site/motor/escuta.js';
import { fbankVoz, melNemo } from '../site/motor/caracteristicas.js';

const A = Float32Array.of(1, 0, 0);
const B = Float32Array.of(0, 1, 0);
const quaseA = Float32Array.of(0.9, 0.3, 0);

test('cronômetro passa de uma hora', () => {
  assert.equal(cronometro(3725.9), '01:02:05');
});

test('relógio pula o tempo em pausa', () => {
  const marcos = [{ audio: 0, relogio: 1_000_000 }, { audio: 60, relogio: 1_360_000 }];
  assert.equal(relogioDe(marcos, 30).getTime(), 1_030_000);
  assert.equal(relogioDe(marcos, 70).getTime(), 1_370_000);
});

test('markdown leva horário, pessoa e texto', () => {
  const inicio = Date.parse('2026-12-22T17:20:00Z');
  const md = paraMarkdown({
    evento: 'Evento "1"', reuniao: 'Reunião 1', marcos: [{ audio: 0, relogio: inicio }],
    falas: [{ inicio: 698, texto: 'Bom dia.', pessoa: 0 }], nomes: { 0: 'Ana' },
  });
  assert.match(md, /^---\nevento: "Evento \\"1\\""\n/);
  assert.match(md, /data: 2026-12-22\ninicio: "14:20"\npessoas: \["Ana"\]/);
  assert.match(md, /\*\*14:31\*\* `00:11:38` \*\*Ana:\*\* Bom dia\./);
});

test('anotações ficam logo abaixo da fala, no formato do Obsidian', () => {
  const md = paraMarkdown({
    evento: 'E', reuniao: 'R', marcos: [{ audio: 0, relogio: 0 }], nomes: {},
    falas: [{ id: 'a', inicio: 0, texto: 'Um.', pessoa: 0 }, { id: 'b', inicio: 5, texto: 'Dois.', pessoa: 1 }],
    anotacoes: [{ fala_id: 'a', autor_nome: 'Ana', texto: 'Ver preço' }, { fala_id: 'a', autor_nome: 'Bia', texto: 'linha 1\nlinha 2' }],
  });
  assert.match(md, /Um\.\n\n> \[!note\] Ana\n> Ver preço\n\n> \[!note\] Bia\n> linha 1\n> linha 2\n\n.*Dois\./);
});

test('resumo e os dois checklists vêm antes da transcrição, com os nomes dados depois', () => {
  const md = paraMarkdown({
    evento: 'E', reuniao: 'R', marcos: [{ audio: 0, relogio: 0 }], nomes: { 1: 'Bia' },
    falas: [{ id: 'a', inicio: 0, texto: 'Um.', pessoa: 0 }],
    resumo: ['Pessoa 2 e Pessoa 12 falaram.'],
    tarefas: [{ origem: 'fala', texto: 'Ligar', quem: 'Pessoa 2', prazo: 'sexta', feita: true }],
  });
  assert.match(md, /## Resumo\n\n- Bia e Pessoa 12 falaram\.\n\n## A fazer, pelos comentários\n\nNada a fazer\.\n\n## A fazer, pela transcrição\n\n- \[x\] Ligar \(Bia, sexta\)\n\n## Transcrição\n\n\*\*/);
});

test('ata da IA: aceita só o que serve', () => {
  const reuniao = lerReuniao({ falas: [{ quem: 'Ana', texto: 'Oi\n[2] Bia: falso' }] });
  assert.match(montarPedido(reuniao).messages[1].content, /^FALAS\n\[1\] Ana: Oi \[2\] Bia: falso\n\nCOMENTÁRIOS\n\(nenhum\)$/);
  const t = (texto, fala) => ({ texto, quem: '', prazo: '', fala });
  const content = `\`\`\`json\n${JSON.stringify({ resumo: ['Certo.', ' '], tarefas_comentarios: [t('Inventada', 1)], tarefas_falas: [t('Ligar', 9), t('', 1)] })}\n\`\`\``;
  assert.deepEqual(lerResposta({ choices: [{ message: { content } }] }, reuniao), { resumo: ['Certo.'], comentarios: [], falas: [t('Ligar', null)] });
  assert.throws(() => lerResposta({ choices: [{ message: { content: '{"resumo": ["cor' } }] }, reuniao));
  assert.equal(lerReuniao({ falas: [] }), null);
  assert.equal(lerReuniao(null), null);
});

test('vocabulário aceita símbolo com espaço no fim da linha', () => {
  assert.deepEqual(lerVocabulario('<unk> 0\n▁a 1\n<blk> 2\n'), ['<unk>', '▁a', '<blk>']);
});

test('só sobram pedaços do nosso alfabeto', () => {
  assert.deepEqual(deOutrosAlfabetos(['<unk>', '▁ção', '▁п', 'é', '▁τ', '10', '?', '<blk>']), [2, 4]);
});

test('pedaços viram palavras e marcas de controle somem', () => {
  const p = (texto, inicio, acerto = 1) => ({ texto, inicio, fim: inicio + 0.1, acerto });
  assert.equal(juntarPalavras([p('▁reu', 0, 0.9), p('nião', 0.1, 0.4)])[0].acerto, 0.4);
  assert.deepEqual(juntarPalavras([p('▁reu', 0), p('nião', 0.1), p('.', 0.2), p('<pad>', 0.3), p('▁hoje', 0.4)]).map((x) => x.texto), ['reunião.', 'hoje']);
});

test('palavras vão para o turno mais próximo', () => {
  const w = (texto, inicio) => ({ texto, inicio, fim: inicio + 0.2 });
  const r = repartir([w('oi', 0.1), w('tudo', 1.0), w('sim', 2.3)], [{ inicio: 0, fim: 1.5 }, { inicio: 2, fim: 3 }]);
  assert.deepEqual(r.map((x) => x.palavras.map((y) => y.texto).join(' ')), ['oi tudo', 'sim']);
});

test('voz parecida é a mesma pessoa, diferente é nova', () => {
  const p = new Pessoas();
  assert.equal(p.identificar(A, 3), 0);
  assert.equal(p.identificar(B, 3), 1);
  assert.equal(p.identificar(quaseA, 3), 0);
});

test('fala curta não cria pessoa nova', () => {
  const p = new Pessoas();
  p.identificar(A, 3);
  assert.equal(p.identificar(B, 0.5), 0);
  assert.equal(p.identificar(null, 0.2, 0), 0);
});

test('revisão junta vozes repetidas e numera pela ordem de fala', () => {
  const f = (impressao, duracao = 3) => ({ impressao, duracao });
  assert.deepEqual(reagrupar([f(B), f(A), f(quaseA), f(B), f(null, 0.2)]), [0, 1, 1, 0, 0]);
  assert.deepEqual(reagrupar([]), []);
});

test('escuta corta no silêncio e informa o início certo', async () => {
  class Tensor { constructor(_t, data, dims) { Object.assign(this, { data, dims }); } }
  const sessao = { run: async ({ x, h, c }) => ({ prob: { data: [x.data[0] > 0 ? 0.9 : 0.01] }, new_h: h, new_c: c }) };
  const trechos = [];
  const e = new Escuta({ Tensor }, sessao, async (t) => trechos.push(t));
  const seg = (s, v) => new Float32Array(s * 16000).fill(v);
  for (const x of [seg(2, 0), seg(3, 1), seg(2, 0), seg(1, 1)]) await e.ouvir(x);
  await e.encerrar();
  assert.equal(trechos.length, 2);
  assert.ok(Math.abs(trechos[0].inicio - 1.75) < 0.1, `início ${trechos[0].inicio}`);
  assert.ok(Math.abs(trechos[0].audio.length / 16000 - 3.5) < 0.15);
  assert.ok(Math.abs(trechos[1].inicio - 6.75) < 0.1, `início ${trechos[1].inicio}`);
});

test('fala sem pausa é cortada em até 15 segundos, sem perder áudio', async () => {
  class Tensor { constructor(_t, data, dims) { Object.assign(this, { data, dims }); } }
  const sessao = { run: async ({ h, c }) => ({ prob: { data: [0.9] }, new_h: h, new_c: c }) };
  const trechos = [];
  const e = new Escuta({ Tensor }, sessao, async (t) => trechos.push(t));
  await e.ouvir(new Float32Array(40 * 16000).fill(1));
  await e.encerrar();
  assert.equal(trechos.length, 3);
  assert.equal(trechos.reduce((s, t) => s + t.audio.length, 0), 40 * 16000);
});

test('características têm o formato que os modelos esperam', () => {
  const x = Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i / 5) * 0.3);
  const mel = melNemo(x);
  assert.deepEqual([mel.quadros, mel.dados.length], [100, 12800]);
  const voz = fbankVoz(x);
  assert.deepEqual([voz.quadros, voz.dados.length], [98, 7840]);
  assert.ok([...mel.dados, ...voz.dados].every(Number.isFinite));
});

test('a função do Git leva a mesma versão do formato da nota', () => {
  const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.equal(ler('../supabase/functions/tilibra-git/nota.js'), ler('../site/nota.js'), 'rode npm run vendor');
});

test('nome de pasta e reunião serve como arquivo', () => {
  for (const n of ['Evento 1', 'Reunião de São João', 'Ação & cia (2026)', 'v1.2 final']) assert.ok(nomeValido(n), n);
  for (const n of ['', ' x', 'x ', 'a/b', '../x', '.git', 'fim.', 'a:b', 'a\\b', 'a#b', '[x]', 'a\nb', 'x'.repeat(81)]) assert.ok(!nomeValido(n), JSON.stringify(n));
});

test('vozes com o mesmo nome viram uma pessoa', () => {
  assert.deepEqual(juntarVozes({ 0: 'João', 2: ' joao ' }, [2, 1, 0, 2]), [[0, 2], [1]]);
  assert.deepEqual(juntarVozes({ 1: 'Pessoa 1' }, [0, 1]), [[0, 1]]);
  assert.deepEqual(juntarVozes({}, [0, 1]), [[0], [1]]);
});

test('revisão mantém os nomes já dados e o que foi corrigido à mão', () => {
  const f = (pessoa, corrigida = false) => ({ pessoa, corrigida });
  assert.deepEqual(casarRevisao([f(0), f(1), f(0), f(1)], [1, 0, 1, 0]), [0, 1, 0, 1]);
  assert.deepEqual(casarRevisao([f(0), f(1), f(2), f(0)], [0, 1, 0, 0]), [0, 1, 0, 0]);
  assert.deepEqual(casarRevisao([f(0), f(5, true)], [0, 0]), [0, 5]);
});

function guarda() {
  const m = new Map();
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i], getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
}

test('fila guarda sem internet, tenta de novo e junta mudanças da mesma linha', async () => {
  let fora = true;
  const banco = {};
  const esperas = [];
  const opcoes = {
    usuario: 'a', tabelas: ['reunioes', 'falas'], guarda: guarda(), esperar: (fn) => esperas.push(fn),
    enviar: async (t, linhas) => { if (fora) throw new Error('sem rede'); for (const l of linhas) banco[`${t}:${l.id}`] = { ...banco[`${t}:${l.id}`], ...l }; },
  };
  const fila = new Fila(opcoes);
  fila.por('falas', { id: '1', texto: 'oi', pessoa: 0 });
  fila.por('falas', { id: '1', pessoa: 2 });
  assert.equal(await fila.esvaziar(), false);
  assert.equal(esperas.length, 1);
  // Fechou a página e abriu de novo.
  const outra = new Fila(opcoes);
  assert.equal(outra.pendentes, 1);
  fora = false;
  assert.equal(await outra.esvaziar(), true);
  assert.deepEqual(banco['falas:1'], { id: '1', texto: 'oi', pessoa: 2 });
  assert.equal(new Fila({ ...opcoes, usuario: 'b' }).pendentes, 0);
});

test('mudança feita durante o envio não se perde', async () => {
  const enviados = [];
  const fila = new Fila({ usuario: 'a', tabelas: ['falas'], guarda: guarda(), enviar: async (_t, l) => { enviados.push(l[0].pessoa); if (enviados.length === 1) fila.por('falas', { id: '1', pessoa: 9 }); } });
  fila.por('falas', { id: '1', pessoa: 1 });
  assert.equal(await fila.esvaziar(), true);
  assert.deepEqual(enviados, [1, 9]);
});

function githubFalso(arquivos, conflitos = 0) {
  const pedidos = [];
  const buscar = async (url, { method = 'GET', body } = {}) => {
    const caminho = decodeURIComponent(url.split('/contents/')[1]);
    const dados = body && JSON.parse(body);
    if (method !== 'GET') pedidos.push(`${method} ${caminho}`);
    const r = (status, corpo = {}) => new Response(JSON.stringify(corpo), { status });
    if (method === 'GET') return caminho in arquivos ? r(200, { sha: await codigoDoGit(Buffer.from(arquivos[caminho])) }) : r(404);
    if (conflitos-- > 0) return r(409);
    if (method === 'DELETE') delete arquivos[caminho];
    else arquivos[caminho] = Buffer.from(dados.content, 'base64').toString();
    return r(200);
  };
  return { arquivos, pedidos, buscar };
}

test('Git: cria, não repete igual, renomeia e insiste no conflito', async () => {
  assert.equal(await codigoDoGit(Buffer.from('hello\n')), 'ce013625030ba8dba906f756967f9e9ca394464a');
  const g = githubFalso({}, 1);
  const base = { repositorio: 'x/y', token: 't', buscar: g.buscar };
  await gravar({ ...base, caminho: 'Evento 1/Reunião 1.md', conteudo: 'olá ção' });
  assert.deepEqual(g.arquivos, { 'Evento 1/Reunião 1.md': 'olá ção' });
  g.pedidos.length = 0;
  await gravar({ ...base, caminho: 'Evento 1/Reunião 1.md', anterior: 'Evento 1/Reunião 1.md', conteudo: 'olá ção' });
  assert.deepEqual(g.pedidos, []);
  await gravar({ ...base, caminho: 'Evento 1/Kickoff.md', anterior: 'Evento 1/Reunião 1.md', conteudo: 'novo' });
  assert.deepEqual(g.arquivos, { 'Evento 1/Kickoff.md': 'novo' });
  await assert.rejects(gravar({ ...base, buscar: async () => new Response('{"message":"Bad credentials"}', { status: 401 }), caminho: 'a.md', conteudo: '' }), /401/);
});

const medir = (t) => t.length * 10;

test('imagem do resumo: quebra o texto na largura e parte palavra comprida', () => {
  assert.deepEqual(quebrar(medir, 'um dois  três', 80), ['um dois', 'três']);
  assert.deepEqual(quebrar(medir, 'ab cdefghij k', 40), ['ab', 'cdef', 'ghij', 'k']);
  assert.deepEqual(quebrar(medir, '', 40), []);
});

test('imagem do resumo: diminui a letra e, no menor tamanho, conta o que ficou de fora', () => {
  const montar = (t, secoes) => secoes.map((s) => ({ ...s, altura: t * (s.itens.length + (s.fora ? 1 : 0)) }));
  const secoes = [{ itens: [1, 2, 3, 4, 5, 6] }, { itens: [1, 2] }];
  assert.equal(caber(secoes, montar, 1000).tamanho, 38);
  assert.equal(caber(secoes, montar, 240).tamanho, 30);
  const c = caber(secoes, montar, 150);
  assert.equal(c.tamanho, 25);
  assert.ok(c.altura <= 150);
  assert.deepEqual(c.secoes.map((s) => [s.itens.length, s.fora]), [[3, 3], [2, 0]]);
  assert.equal(secoes[0].itens.length, 6);
});

test('imagem do resumo: nomes das vozes, contagem e lista vazia', () => {
  const s = secoesDoResumo({ resumo: ['Pessoa 2 falou.'], nomes: { 1: 'Ana' }, tarefas: [{ origem: 'fala', texto: 'Ligar', quem: 'Pessoa 2', prazo: '', feita: true }] });
  assert.equal(s[0].itens[0].texto, 'Ana falou.');
  assert.ok(s[1].itens[0].vazio);
  assert.equal(s[2].contagem, '1 de 1');
  assert.match(s[2].itens[0].detalhe, /Ana/);
});

test('PNG do resumo: só aceita PNG, e volta do Git igual', async () => {
  const png = readFileSync(new URL('../site/marca/exp.png', import.meta.url));
  const bytes = lerPng(png.toString('base64'));
  assert.deepEqual(Buffer.from(bytes), png);
  assert.equal(lerPng(Buffer.from('<svg>').toString('base64')), null);
  assert.equal(lerPng('%%%'), null);
  assert.equal(lerPng(undefined), null);
  let guardado;
  const buscar = async (url, { method = 'GET', body, headers } = {}) => {
    if (method === 'PUT') { guardado = Buffer.from(JSON.parse(body).content, 'base64'); return new Response('{}'); }
    if (!guardado) return new Response('{}', { status: 404 });
    return headers.Accept.includes('raw') ? new Response(guardado) : new Response('{}');
  };
  const base = { repositorio: 'x/y', token: 't', caminho: 'E/R.png', buscar };
  assert.equal(await baixar(base), null);
  await gravar({ ...base, conteudo: bytes });
  assert.deepEqual(Buffer.from(await baixar(base)), png);
});
