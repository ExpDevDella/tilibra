// Teste da reunião compartilhada: Ana grava pelo microfone e Bruno acompanha em outro navegador.
// Mesmos requisitos do navegador.mjs. A transcrição é de verdade; login, banco e Realtime são de mentira.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { criarFalso } from './supabase-falso.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const raiz = new URL('..', import.meta.url).pathname;
const endereco = process.env.ENDERECO ?? 'http://localhost:5600/';
const foto = (nome) => ({ path: `${process.env.FOTOS ?? '/tmp'}/compartilhada-${nome}.png` });
const falso = criarFalso();
const { tabelas, git, rede } = falso;
const nav = await chromium.launch({
  channel: process.env.CHROME ? undefined : 'chrome',
  executablePath: process.env.CHROME,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${raiz}test/reuniao.wav%noloop`],
});
const erros = [];
async function pessoa(id, nome, caminho = '') {
  const contexto = await nav.newContext({ viewport: { width: 1360, height: 844 }, permissions: ['clipboard-read', 'clipboard-write', 'microphone'] });
  await falso.instalar(contexto);
  await contexto.addInitScript(([k, s]) => localStorage.setItem(k, s), ['tilibra-sessao', falso.sessao(id, nome)]);
  const p = await contexto.newPage();
  p.on('console', (m) => m.type() === 'error' && !rede.semAoVivo && erros.push(`${nome}: ${m.text().slice(0, 300)}`));
  p.on('pageerror', (e) => erros.push(`${nome}: EXCEÇÃO ${e.message.slice(0, 300)}`));
  p.on('dialog', (d) => d.accept());
  await p.goto(endereco + caminho);
  await p.waitForSelector('[data-tela="inicio"], [data-tela="nota"]');
  return p;
}
const BRUNO = '00000000-0000-0000-0000-00000000000b';
const CARLA = '00000000-0000-0000-0000-00000000000c';
const ana = await pessoa(falso.EU, 'Ana');
const bruno = await pessoa(BRUNO, 'Bruno');

// ---------- Ana grava e convida; Bruno vê em "Acontecendo agora" ----------
await ana.click('#nova-pasta');
await ana.fill('#nome-pasta', 'Evento 1');
await ana.click('#criar-pasta');
await ana.click('#nova');
await ana.waitForSelector('#nota:not([hidden])');
await ana.click('#convidar');
const link = await ana.textContent('#link-convite');
assert.equal(link, `${endereco}#${tabelas.tilibra_reunioes[0].id}`);
assert.ok(decodeURIComponent(await ana.getAttribute('#whatsapp', 'href')).endsWith(link));
await ana.click('#copiar');
await ana.getByText('Link copiado').waitFor();
assert.equal(await ana.evaluate(() => navigator.clipboard.readText()), link);
await ana.locator('#convite').screenshot(foto('1-convite'));
await ana.click('#fechar-convite');
await bruno.getByRole('link', { name: 'Participar de Reunião 1' }).waitFor({ timeout: 20000 });
assert.match(await bruno.textContent('#lista-agora'), /Evento 1, Reunião 1Ana está gravando/);
await bruno.screenshot(foto('2-acontecendo-agora'));
await bruno.getByRole('link', { name: 'Participar de Reunião 1' }).click();
await bruno.getByText('Com a reunião aberta: Ana e Bruno (você)').waitFor();
await ana.getByText('Com a reunião aberta: Ana (você) e Bruno').waitFor();
assert.equal(await bruno.textContent('#estado'), 'Ana está gravando');

// ---------- falas e comentários ao vivo, nos dois sentidos ----------
await bruno.waitForSelector('#falas li:nth-child(3)', { timeout: 60000 });
await bruno.fill('#comentario', 'Pedir orçamento');
await bruno.press('#comentario', 'Enter');
await ana.locator('.nota', { hasText: 'Pedir orçamento' }).waitFor({ timeout: 5000 });
assert.equal(await ana.locator('.nota small').first().textContent(), 'Bruno');
await ana.fill('#comentario', 'Ver a agenda');
await ana.press('#comentario', 'Enter');
await bruno.locator('.nota', { hasText: 'Ver a agenda' }).waitFor({ timeout: 5000 });
await ana.locator('#vozes input').first().fill('Bia');
await bruno.locator('.quem', { hasText: 'Bia' }).first().waitFor({ timeout: 5000 });
const segundos = async (p) => (await p.textContent('#tempo')).split(':').reduce((t, x) => t * 60 + Number(x), 0);
const [tempoAna, tempoBruno] = await Promise.all([segundos(ana), segundos(bruno)]);
assert.ok(tempoAna > 3 && Math.abs(tempoAna - tempoBruno) <= 2, `cronômetros diferentes: ${tempoAna} e ${tempoBruno}`);
assert.equal(git.length, 0, 'quem acompanha não escreve no Git durante a reunião');
await bruno.screenshot(foto('3-participante'));
await ana.screenshot(foto('4-quem-grava'));
await bruno.locator('.nota', { hasText: 'Pedir orçamento' }).getByRole('button', { name: 'Apagar' }).click();
await ana.locator('.nota', { hasText: 'Pedir orçamento' }).waitFor({ state: 'detached', timeout: 5000 });

// ---------- só quem tem o link ----------
await ana.click('#convidar');
await ana.getByLabel('Só quem tem o link').check();
await ana.click('#fechar-convite');
await ana.waitForFunction(() => !Object.keys(localStorage).some((k) => k.startsWith('tilibra-fila:')));
const carla = await pessoa(CARLA, 'Carla');
await carla.waitForSelector('#sem-reunioes:not([hidden])');
assert.ok(await carla.locator('#agora').isHidden());
rede.semAoVivo = true; // sem a conexão ao vivo, a página busca de tempos em tempos
await carla.goto(link);
await carla.waitForSelector('#falas li');
const vistas = await carla.locator('#falas li').count();
await carla.waitForFunction((n) => document.querySelectorAll('#falas li').length > n, vistas, { timeout: 30000 });
await bruno.waitForSelector(`#falas li:nth-child(${vistas + 1})`); // Bruno já tinha entrado e continua recebendo

// ---------- pausa, fim ----------
await ana.click('#pausar');
await bruno.getByText('Ana pausou a gravação').waitFor({ timeout: 5000 });
await ana.click('#pausar');
await bruno.locator('#estado', { hasText: 'Ana está gravando' }).waitFor({ timeout: 5000 });
await ana.click('#encerrar');
await bruno.waitForFunction(() => document.querySelector('#estado').textContent === 'Encerrada', null, { timeout: 60000 });
const ler = (p) => p.$$eval('#falas li', (ls) => ls.map((l) => `${l.querySelector('.quem').selectedOptions?.[0].text ?? l.querySelector('.quem').textContent} | ${l.querySelector('.fala p').textContent}`));
await bruno.waitForTimeout(1500);
assert.deepEqual(await ler(bruno), await ler(ana));
// O PNG que Ana mandou ao Git aparece para Bruno, que baixa o mesmo arquivo.
await bruno.waitForSelector('#baixar-png:not([hidden])', { timeout: 20000 });
for (let i = 0; !falso.pngs.size && i < 100; i++) await bruno.waitForTimeout(100);
const [png] = await Promise.all([bruno.waitForEvent('download'), bruno.click('#baixar-png')]);
assert.ok(readFileSync(await png.path()).equals([...falso.pngs.values()][0]), 'baixa a cópia do Git');
await ana.click('#convidar');
await ana.setViewportSize({ width: 390, height: 844 });
await ana.screenshot(foto('5-convite-estreito'));
assert.ok(await ana.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await bruno.goto(`${endereco}#90000000-0000-0000-0000-000000000009`);
await bruno.getByText('Não encontrei essa reunião.').waitFor();
assert.deepEqual(erros, []);
console.log('tudo certo', (await ler(ana)).length, 'falas');
await nav.close();
