// Teste de ponta a ponta no Chrome, com login e banco de mentira e a transcrição de verdade.
// "node ferramentas/navegador.mjs" transcreve test/reuniao.wav; com "microfone", o som entra pelo microfone.
// Precisa da pasta grande/ (modelos do Parakeet), do npm start e do Playwright (variável PLAYWRIGHT).
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
import { criarFalso } from './supabase-falso.mjs';
const raiz = new URL('..', import.meta.url).pathname;
const modo = process.argv[2] ?? 'arquivo';
const endereco = process.env.ENDERECO ?? 'http://localhost:5600/';
const foto = (nome) => ({ path: `${process.env.FOTOS ?? '/tmp'}/${modo}-${nome}.png` });

const nav = await chromium.launch({
  channel: process.env.CHROME ? undefined : 'chrome',
  executablePath: process.env.CHROME,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${raiz}test/reuniao.wav%noloop`],
});
const contexto = await nav.newContext({ viewport: { width: 1360, height: 844 } });
const erros = [];
const t0 = Date.now();
const passou = () => ((Date.now() - t0) / 1000).toFixed(1);

const { tabelas, git, rede, resumos, instalar, sessao, EU } = criarFalso();
await instalar(contexto);

let voltou = 0; // um pedido cortado pode aparecer no console logo depois que a conexão volta
const p = await contexto.newPage();
p.on('console', (m) => m.type() === 'error' && !rede.foraDoAr && Date.now() - voltou > 1500 && erros.push(m.text().slice(0, 300)));
p.on('pageerror', (e) => erros.push(`EXCEÇÃO ${e.message.slice(0, 300)}`));
p.on('dialog', (d) => d.accept());

// ---------- login ----------
await p.goto(endereco);
await p.waitForSelector('#google');
assert.ok(await p.evaluate(() => self.crossOriginIsolated));
await p.screenshot(foto('1-entrar'));
await p.evaluate((s) => localStorage.setItem('tilibra-sessao', s), sessao(EU, 'Ana', 'ana@outra.com'));
await p.reload();
await p.getByText('Essa conta não é da EXP').waitFor();
await p.evaluate((s) => localStorage.setItem('tilibra-sessao', s), sessao(EU, 'Ana'));
await p.reload();
await p.waitForSelector('#sem-reunioes:not([hidden])');

// ---------- pasta e nota ----------
await p.click('#nova-pasta');
await p.fill('#nome-pasta', 'a/b');
await p.click('#criar-pasta');
await p.waitForSelector('#erro-pasta:not([hidden])');
await p.fill('#nome-pasta', 'Evento 1');
await p.click('#criar-pasta');
await p.getByRole('heading', { name: 'Evento 1' }).waitFor();
if (modo === 'arquivo') await p.setInputFiles('#arquivo', raiz + 'test/reuniao.wav');
else await p.click('#nova');
await p.waitForSelector('#nota:not([hidden])');
let recargas = 0;
p.on('load', () => { recargas += 1; });
await p.screenshot(foto('2-preparando'));
await p.waitForFunction(() => document.body.dataset.threads, null, { timeout: 70000 });
console.log('pronto', passou(), 'threads', await p.evaluate(() => document.body.dataset.threads));
if (modo === 'microfone') {
  await p.waitForSelector('#falas li:nth-child(2)', { timeout: 30000 });
  // Sem internet no meio da reunião: nada pode se perder.
  rede.foraDoAr = true;
  await p.waitForSelector('#falas li:nth-child(4)', { timeout: 30000 });
  assert.match(await p.textContent('#salvo'), /Sem conexão/);
  // Começa a escrever, chega outra fala, e o comentário fica na fala em que começou.
  await p.focus('#comentario');
  const antes = await p.textContent('#texto-alvo');
  await p.keyboard.type('Pedir');
  const quantas = await p.locator('#falas li').count();
  await p.waitForSelector(`#falas li:nth-child(${quantas + 1})`, { timeout: 30000 });
  await p.keyboard.type(' orçamento');
  await p.screenshot(foto('3-gravando'));
  await p.keyboard.press('Enter');
  assert.equal(await p.locator('#falas li:has(.nota) .fala p').first().textContent(), antes);
  assert.equal(await p.inputValue('#comentario'), '');
  rede.foraDoAr = false;
  voltou = Date.now();
  await p.click('#pausar');
  await p.waitForFunction(() => document.querySelector('#estado').textContent === 'Pausada');
  await p.click('#pausar');
  await p.waitForTimeout(3000);
  await p.click('#encerrar');
}
await p.waitForFunction(() => document.querySelector('#estado').textContent === 'Encerrada', null, { timeout: 80000 });
console.log('fim', passou());
await p.waitForFunction(() => document.querySelector('#salvo').textContent.startsWith('Salvo no Git'), null, { timeout: 20000 });
// O resumo sai sozinho ao encerrar, com os dois checklists separados.
await p.waitForSelector('#topicos li', { timeout: 20000 });
assert.equal(resumos.length, 1);
assert.equal(resumos[0].comentarios.length, modo === 'microfone' ? 1 : 0);
const listas = () => p.locator('#listas .caixa').allInnerTexts();
assert.match((await listas())[0], modo === 'microfone' ? /pelos comentários[^]*Pedir orçamento/ : /pelos comentários[^]*Nenhum comentário/);
assert.match((await listas())[1], /pela transcrição[^]*0 de 1[^]*Falar com o fornecedor[^]*Pessoa 1, até quinta-feira/);
await p.waitForFunction(() => scrollY === 0); // a tela sobe até o resumo
await p.screenshot(foto('11-resumo'));
await p.locator('#vozes input').first().fill('Bia');
assert.match(await p.textContent('#topicos'), /Bia vai falar/, 'o nome dado à voz entra no resumo');
await p.locator('#listas .caixa').nth(1).getByRole('checkbox').check();
assert.match((await listas())[1], /1 de 1[^]*Bia, até quinta-feira/);
await p.fill('#titulo', 'Local do evento');
await p.press('#titulo', 'Enter');
await p.waitForSelector('nav a[aria-current]:has-text("Local do evento")');
const ler = () => p.$$eval('#falas li', (ls) => ls.map((l) => `${l.querySelector('.hora').innerText.replace(/\s+/g, ' ')} | ${l.querySelector('.quem').selectedOptions[0].text} | ${l.querySelector('.fala p').textContent}`));
// Duas vozes com o mesmo nome viram uma pessoa; dá para separar; depois junta de novo.
const quem = async () => new Set((await ler()).map((f) => f.split(' | ')[1]));
const vozes = await p.locator('.voz').count();
await p.locator('#vozes input').nth(1).fill('bia');
assert.equal(await p.locator('.voz').count(), vozes, 'não junta enquanto escreve');
await p.press('#vozes .voz:nth-child(2) input', 'Enter');
assert.equal(await p.locator('.voz').count(), vozes - 1);
assert.ok(!(await quem()).has('Pessoa 2') && !(await quem()).has('bia'));
await p.screenshot(foto('9-juntas'));
await p.getByRole('button', { name: 'Separar' }).click();
assert.equal(await p.locator('.voz').count(), vozes);
assert.ok((await quem()).has('Pessoa 2'));
await p.locator('#vozes input').nth(1).fill('Caio');
await p.locator('#vozes input').nth(0).click();
assert.equal(await p.evaluate(() => document.activeElement === document.querySelector('#vozes input')), true, 'o clique em outra voz não perde o cursor');
const falas = await ler();
console.log(falas.join('\n'));
assert.ok(falas.length >= (modo === 'arquivo' ? 13 : 4), `só ${falas.length} falas`);
assert.ok(falas.some((f) => f.includes('| Bia |')));
// Comentário numa fala escolhida e outro na última; apaga um.
await p.locator('#falas li').nth(1).getByRole('button', { name: 'Comentar' }).click();
await p.keyboard.type('Ver capacidade');
await p.keyboard.press('Enter');
await p.fill('#comentario', 'Marcar na agenda');
await p.press('#comentario', 'Enter');
await p.fill('#comentario', 'Errado');
await p.press('#comentario', 'Enter');
await p.getByRole('button', { name: 'Apagar a anotação: Errado' }).click();
assert.equal(await p.locator('#falas li').nth(1).locator('.nota p').textContent(), 'Ver capacidade');
assert.equal(await p.locator('#falas li').last().locator('.nota p').textContent(), 'Marcar na agenda');
const notas = await p.locator('#anotacoes li').allInnerTexts();
assert.equal(notas.length, modo === 'arquivo' ? 2 : 3);
assert.equal(recargas, 0, 'comentar não pode recarregar a página, porque pararia a gravação');
assert.equal(await p.getAttribute('#anotar', 'method'), 'dialog', 'sem o app.js, o formulário também não pode recarregar');
const [d] = await Promise.all([p.waitForEvent('download'), p.click('#baixar')]);
assert.equal(d.suggestedFilename(), 'Local do evento.md');
await p.waitForTimeout(5000);
assert.deepEqual(git.at(-1), { nome: 'Local do evento', estado: 'encerrada', nomes: { 0: 'Bia', 1: 'Caio' }, falas: falas.length });
await p.screenshot(foto('4-nota'));

// ---------- abrir de novo, em outra visita e no celular ----------
await p.reload();
await p.waitForSelector('#falas li');
assert.deepEqual(await ler(), falas);
assert.deepEqual(await p.locator('#anotacoes li').allInnerTexts(), notas);
assert.ok(await p.locator('#listas .caixa').nth(1).getByRole('checkbox').isChecked());
// Gerar de novo lê os comentários feitos depois e mantém o que já estava feito.
await p.click('#gerar');
await p.waitForFunction((n) => document.querySelectorAll('#listas .caixa:first-child li').length === n, notas.length);
assert.ok(await p.locator('#listas .caixa').nth(1).getByRole('checkbox').isChecked());
await p.getByRole('button', { name: 'Tirar da lista: Marcar na agenda' }).click();
assert.equal(await p.locator('#listas .caixa').first().locator('li').count(), notas.length - 1);
await p.waitForFunction(() => document.querySelector('#salvo').textContent.startsWith('Salvo'));
assert.equal(tabelas.tilibra_tarefas.filter((t) => !t.apagada).length, notas.length);
// Sem cota: avisa e não perde o resumo que já existe.
rede.semResumo = true;
await p.click('#gerar');
await p.waitForFunction(() => /limite grátis/.test(document.querySelector('#estado-resumo').textContent));
assert.equal(await p.locator('#topicos li').count(), 2);
rede.semResumo = false;
await p.setViewportSize({ width: 390, height: 844 });
await p.screenshot(foto('5-celular'));
assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'a página passa da largura do celular');
// No celular o comentário vai pelo botão Enviar, e o card dele aparece acima do campo, que fica fixo embaixo.
await p.locator('#falas li').nth(2).getByRole('button', { name: 'Comentar' }).click();
await p.fill('#comentario', 'Pelo celular');
await p.getByRole('button', { name: 'Enviar', exact: true }).click();
const nova = p.locator('#falas li').nth(2).locator('.nota');
await p.waitForFunction(() => { const n = [...document.querySelectorAll('.nota')].find((x) => x.textContent.includes('Pelo celular')).getBoundingClientRect(); return n.top >= 0 && n.bottom <= document.querySelector('#anotar').getBoundingClientRect().top; });
await p.screenshot(foto('10-comentario-celular'));
await nova.getByRole('button', { name: 'Apagar' }).click();
await p.evaluate(() => scrollTo(0, 0));
await p.click('.voltar');
await p.waitForSelector('#recentes li');
await p.screenshot(foto('6-inicio-celular'));
await p.setViewportSize({ width: 1360, height: 844 });
await p.screenshot(foto('7-inicio'));
// Reunião de outra pessoa: só leitura.
tabelas.tilibra_reunioes[0].dono = 'outra';
Object.assign(tabelas.tilibra_anotacoes[0], { autor: 'outra', autor_nome: 'Bruno' });
await p.reload();
await p.click('#recentes a');
await p.waitForSelector('#falas li');
assert.equal(await p.locator('#falas select').count(), 0);
assert.ok(await p.locator('#topicos').isVisible() && await p.locator('#gerar').isHidden());
assert.ok(await p.evaluate(() => document.querySelector('#titulo').readOnly));
assert.equal(await p.locator('.nota').count(), notas.length);
await p.screenshot(foto('8-de-outra-pessoa'));
await p.check('#so-minhas');
assert.equal(await p.locator('.nota').count(), notas.length - 1);
await p.fill('#comentario', 'Eu também posso');
await p.press('#comentario', 'Enter');
await p.waitForFunction(() => document.querySelector('#salvo').textContent.startsWith('Salvo'));
assert.equal(tabelas.tilibra_anotacoes.at(-1).texto, 'Eu também posso');
assert.ok(await p.locator('#aviso').isHidden(), await p.locator('#aviso').textContent());
assert.deepEqual(erros, []);
console.log('tudo certo', passou());
await nav.close();
