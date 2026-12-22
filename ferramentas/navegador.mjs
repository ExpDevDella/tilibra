// Teste de ponta a ponta no Chrome: prepara os modelos e transcreve test/reuniao.wav.
// "node ferramentas/navegador.mjs" usa o arquivo; com "microfone", o som entra pelo microfone.
// Precisa da pasta grande/ (modelos do Parakeet), do npm start e do Playwright (variável PLAYWRIGHT).
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const raiz = new URL('..', import.meta.url).pathname;
const modo = process.argv[2] ?? 'arquivo';
const nav = await chromium.launch({
  channel: process.env.CHROME ? undefined : 'chrome',
  executablePath: process.env.CHROME,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${raiz}test/reuniao.wav%noloop`],
});
const p = await nav.newPage({ viewport: { width: 1280, height: 900 } });
p.on('console', (m) => m.type() === 'error' && console.log('ERRO', m.text().slice(0, 300)));
p.on('pageerror', (e) => console.log('EXCEÇÃO', e.message.slice(0, 300)));
const t0 = Date.now();
const passou = () => ((Date.now() - t0) / 1000).toFixed(1);
await p.goto(process.env.ENDERECO ?? 'http://localhost:5600/');
await p.waitForFunction(() => self.crossOriginIsolated, null, { timeout: 15000 });
await p.screenshot({ path: '/tmp/t1.png' });
await p.click('#preparar');
await p.waitForSelector('#controles:not([hidden])', { timeout: 60000 });
console.log('pronto', passou(), 'threads', await p.evaluate(() => document.body.dataset.threads));
if (modo === 'arquivo') await p.setInputFiles('#arquivo', raiz + 'test/reuniao.wav');
else {
  await p.click('#gravar');
  await p.waitForTimeout(24000);
  await p.screenshot({ path: '/tmp/t2.png' });
  await p.click('#encerrar');
}
await p.waitForFunction(() => document.querySelector('#estado').textContent === 'Encerrada', null, { timeout: 60000 });
console.log('fim', passou());
await p.locator('#vozes input').first().fill('Ana');
console.log((await p.$$eval('#falas li', (ls) => ls.map((l) => `${l.querySelector('.hora').innerText.replace(/\s+/g, ' ')} | ${l.querySelector('select').selectedOptions[0].text} | ${l.querySelector('p').textContent}`))).join('\n'));
const [d] = await Promise.all([p.waitForEvent('download'), p.click('#baixar')]);
await d.saveAs('/tmp/nota.md');
await p.screenshot({ path: '/tmp/t3.png', fullPage: true });
console.log('aviso:', await p.locator('#aviso').textContent());
await nav.close();
