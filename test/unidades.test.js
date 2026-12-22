import test from 'node:test';
import assert from 'node:assert/strict';
import { cronometro, paraMarkdown, relogioDe } from '../site/nota.js';
import { juntarPalavras, lerVocabulario } from '../site/motor/transcritor.js';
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
  const inicio = new Date(2026, 11, 22, 14, 20, 0).getTime();
  const md = paraMarkdown({
    evento: 'Evento "1"', reuniao: 'Reunião 1', marcos: [{ audio: 0, relogio: inicio }],
    falas: [{ inicio: 698, texto: 'Bom dia.', pessoa: 0 }], nomeDe: () => 'Ana',
  });
  assert.match(md, /^---\nevento: "Evento \\"1\\""\n/);
  assert.match(md, /data: 2026-12-22\ninicio: "14:20"\npessoas: \["Ana"\]/);
  assert.match(md, /\*\*14:31\*\* `00:11:38` \*\*Ana:\*\* Bom dia\./);
});

test('vocabulário aceita símbolo com espaço no fim da linha', () => {
  assert.deepEqual(lerVocabulario('<unk> 0\n▁a 1\n<blk> 2\n'), ['<unk>', '▁a', '<blk>']);
});

test('pedaços viram palavras e marcas de controle somem', () => {
  const p = (texto, inicio) => ({ texto, inicio, fim: inicio + 0.1 });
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
