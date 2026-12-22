import { cronometro, horaMinuto, paraMarkdown, relogioDe } from './nota.js';

const TAXA = 16000;
const CORES = ['#93c5fd', '#fdba74', '#86efac', '#f9a8d4', '#fde047', '#5eead4', '#fca5a5', '#d8b4fe'];
const $ = (id) => document.getElementById(id);

let trabalhador;
let captura = null; // { contexto, fluxo, no }
let gravando = false;
let segundos = 0; // áudio gravado até agora
let marcos = [];
let falas = [];
let nomes = {};
let trava = null;

const nomeDe = (p) => (nomes[p] ?? '').trim() || `Pessoa ${p + 1}`;
const corDe = (p) => CORES[p % CORES.length];

function avisar(texto) {
  $('aviso').textContent = texto ?? '';
  $('aviso').hidden = !texto;
}

function situacao(texto) {
  $('estado').textContent = texto;
  document.body.classList.toggle('gravando', gravando);
}

// ---------- falas e vozes na tela ----------

function preencherPessoas(select, fala) {
  const n = Math.max(...falas.map((f) => f.pessoa)) + 1;
  select.replaceChildren(...Array.from({ length: n }, (_, p) => new Option(nomeDe(p), p, false, p === fala.pessoa)), new Option('Outra pessoa', n));
  select.style.setProperty('--cor', corDe(fala.pessoa));
}

function mostrarFala(fala) {
  const li = document.createElement('li');
  const hora = document.createElement('div');
  hora.className = 'hora';
  const tempo = document.createElement('small');
  tempo.textContent = cronometro(fala.inicio);
  hora.append(horaMinuto(relogioDe(marcos, fala.inicio)), tempo);
  const corpo = document.createElement('div');
  const quem = document.createElement('select');
  quem.ariaLabel = 'Quem disse esta fala';
  quem.addEventListener('change', () => {
    fala.pessoa = Number(quem.value);
    fala.corrigida = true;
    atualizarPessoas();
  });
  const texto = document.createElement('p');
  texto.textContent = fala.texto;
  corpo.append(quem, texto);
  li.append(hora, corpo);
  fala.select = quem;
  const noFim = window.innerHeight + window.scrollY >= document.body.scrollHeight - 80;
  $('falas').append(li);
  $('vazio').hidden = true;
  if (noFim) window.scrollTo(0, document.body.scrollHeight);
}

function atualizarPessoas() {
  for (const f of falas) preencherPessoas(f.select, f);
  const presentes = [...new Set(falas.map((f) => f.pessoa))].sort((a, b) => a - b);
  $('sem-vozes').hidden = presentes.length > 0;
  const linhas = new Map([...$('vozes').children].map((l) => [Number(l.dataset.pessoa), l]));
  for (const [p, l] of linhas) if (!presentes.includes(p)) l.remove();
  for (const p of presentes) {
    if (linhas.has(p)) continue;
    const l = document.createElement('label');
    l.dataset.pessoa = p;
    l.style.setProperty('--cor', corDe(p));
    const campo = document.createElement('input');
    campo.placeholder = `Pessoa ${p + 1}`;
    campo.value = nomes[p] ?? '';
    campo.addEventListener('input', () => {
      nomes[p] = campo.value;
      for (const f of falas) preencherPessoas(f.select, f);
    });
    l.append(`Voz ${p + 1}`, campo);
    const depois = [...$('vozes').children].find((x) => Number(x.dataset.pessoa) > p);
    $('vozes').insertBefore(l, depois ?? null);
  }
}

/** A revisão pode renumerar as vozes: leva junto os nomes que a pessoa já deu. */
function aplicarRevisao(pessoas) {
  const votos = {};
  falas.forEach((f, i) => {
    if (f.corrigida) return;
    const chave = `${pessoas[i]}>${f.pessoa}`;
    votos[chave] = (votos[chave] ?? 0) + 1;
  });
  const destino = {}; // número da revisão -> número que já estava na tela
  const usados = new Set();
  for (const [chave] of Object.entries(votos).sort((a, b) => b[1] - a[1])) {
    const [nova, antiga] = chave.split('>').map(Number);
    if (nova in destino || usados.has(antiga)) continue;
    destino[nova] = antiga;
    usados.add(antiga);
  }
  let livre = Math.max(-1, ...falas.map((f) => f.pessoa)) + 1;
  falas.forEach((f, i) => {
    if (f.corrigida) return;
    if (!(pessoas[i] in destino)) destino[pessoas[i]] = livre++;
    f.pessoa = destino[pessoas[i]];
  });
  atualizarPessoas();
}

// ---------- motor de voz ----------

function receber({ data }) {
  if (data.tipo === 'progresso') {
    $('barra').value = data.fracao;
    $('porcento').textContent = data.fracao < 0.999 ? `${Math.floor(data.fracao * 100)}% pronto` : 'Quase lá, ligando os modelos…';
  } else if (data.tipo === 'pronto') {
    $('preparo').hidden = true;
    $('controles').hidden = false;
    $('ritmo').textContent = 'Tudo pronto. O áudio fica só neste computador.';
    document.body.dataset.threads = data.threads;
  } else if (data.tipo === 'fala') {
    falas.push(data.fala);
    mostrarFala(data.fala);
    atualizarPessoas();
  } else if (data.tipo === 'ritmo') {
    const folga = data.audio / data.segundos;
    $('ritmo').textContent = `Transcrevendo ${folga.toFixed(1).replace('.', ',')} vezes mais rápido que a fala.` + (data.espera > 1 ? ` ${data.espera} trechos na fila.` : '');
    if (folga < 1) $('ritmo').textContent = `Este computador está mais lento que a fala. ${data.espera} trechos na fila; nada se perde, mas o texto atrasa.`;
  } else if (data.tipo === 'revisao') {
    aplicarRevisao(data.pessoas);
    situacao('Encerrada');
    $('ritmo').textContent = falas.length ? 'Revisão das vozes concluída.' : 'Não ouvi nenhuma fala nesta gravação.';
    $('baixar').hidden = !falas.length;
    $('gravar').hidden = false;
    $('gravar').textContent = 'Nova gravação';
    $('rotulo-arquivo').hidden = false;
  } else if (data.tipo === 'erro') {
    avisar(`Algo deu errado: ${data.mensagem}`);
    $('preparar').disabled = false;
    $('andamento').hidden = true;
  }
}

function criarTrabalhador() {
  trabalhador?.terminate();
  trabalhador = new Worker(new URL('./motor/trabalhador.js', import.meta.url), { type: 'module' });
  trabalhador.onmessage = receber;
  trabalhador.onerror = (e) => receber({ data: { tipo: 'erro', mensagem: e.message || 'o motor de voz não abriu' } });
}

function mandar(amostras) {
  segundos += amostras.length / TAXA;
  $('tempo').textContent = cronometro(segundos);
  trabalhador.postMessage({ tipo: 'audio', amostras }, [amostras.buffer]);
}

$('preparar').addEventListener('click', () => {
  avisar();
  $('preparar').disabled = true;
  $('andamento').hidden = false;
  $('barra').value = 0;
  $('porcento').textContent = 'Começando…';
  navigator.storage?.persist?.();
  criarTrabalhador();
  trabalhador.postMessage({ tipo: 'carregar' });
});

// ---------- gravação ----------

function novaReuniao() {
  falas = [];
  nomes = {};
  marcos = [];
  segundos = 0;
  avisar();
  $('falas').replaceChildren();
  $('vozes').replaceChildren();
  $('vazio').hidden = false;
  $('sem-vozes').hidden = false;
  $('reuniao').hidden = false;
  $('baixar').hidden = true;
  $('gravar').hidden = true;
  $('rotulo-arquivo').hidden = true;
  $('tempo').textContent = cronometro(0);
  $('ritmo').textContent = '';
  trabalhador.postMessage({ tipo: 'comecar' });
}

async function abrirMicrofone() {
  const fluxo = await navigator.mediaDevices.getUserMedia({
    // Os filtros do navegador são feitos para chamada e apagam quem fala longe do microfone.
    audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true },
  });
  const contexto = new AudioContext({ sampleRate: TAXA });
  await contexto.audioWorklet.addModule(new URL('./motor/microfone.js', import.meta.url));
  const no = new AudioWorkletNode(contexto, 'microfone', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
  no.port.onmessage = ({ data }) => { if (gravando) mandar(data); };
  contexto.createMediaStreamSource(fluxo).connect(no);
  fluxo.getAudioTracks()[0].addEventListener('ended', () => {
    if (!captura) return;
    avisar('O microfone foi desconectado. A gravação foi encerrada e o que já foi dito está salvo na tela.');
    encerrar();
  });
  return { contexto, fluxo };
}

async function manterTelaLigada() {
  trava = await navigator.wakeLock?.request('screen').catch(() => null);
}
document.addEventListener('visibilitychange', () => { if (gravando && document.visibilityState === 'visible') manterTelaLigada(); });

$('gravar').addEventListener('click', async () => {
  $('gravar').disabled = true;
  avisar();
  try {
    captura = await abrirMicrofone();
  } catch (e) {
    avisar(e.name === 'NotAllowedError' ? 'O navegador bloqueou o microfone. Libere no cadeado ao lado do endereço e tente de novo.' : `Não consegui abrir o microfone: ${e.message}`);
    return;
  } finally {
    $('gravar').disabled = false;
  }
  novaReuniao();
  marcos.push({ audio: 0, relogio: Date.now() });
  gravando = true;
  $('pausar').hidden = $('encerrar').hidden = false;
  $('pausar').textContent = 'Pausar';
  situacao('Gravando');
  manterTelaLigada();
});

$('pausar').addEventListener('click', () => {
  gravando = !gravando;
  if (gravando) marcos.push({ audio: segundos, relogio: Date.now() });
  else trabalhador.postMessage({ tipo: 'pausar' });
  $('pausar').textContent = gravando ? 'Pausar' : 'Retomar';
  situacao(gravando ? 'Gravando' : 'Pausada');
});

function encerrar() {
  gravando = false;
  $('pausar').hidden = $('encerrar').hidden = true;
  situacao('Terminando de transcrever…');
  const c = captura;
  captura = null;
  c?.fluxo.getTracks().forEach((t) => t.stop());
  c?.contexto.close();
  trava?.release();
  trava = null;
  trabalhador.postMessage({ tipo: 'encerrar' });
}
$('encerrar').addEventListener('click', encerrar);

$('arquivo').addEventListener('change', async () => {
  const [arquivo] = $('arquivo').files;
  $('arquivo').value = '';
  if (!arquivo) return;
  let som;
  try {
    som = await new OfflineAudioContext(1, 1, TAXA).decodeAudioData(await arquivo.arrayBuffer());
  } catch {
    avisar('Não consegui abrir esse arquivo. Tente um MP3, M4A ou WAV.');
    return;
  }
  const mono = new Float32Array(som.length);
  for (let c = 0; c < som.numberOfChannels; c++) som.getChannelData(c).forEach((x, i) => { mono[i] += x / som.numberOfChannels; });
  novaReuniao();
  marcos.push({ audio: 0, relogio: Date.now() });
  for (let i = 0; i < mono.length; i += TAXA) mandar(mono.slice(i, i + TAXA));
  encerrar();
});

$('baixar').addEventListener('click', () => {
  const md = paraMarkdown({ evento: 'Teste', reuniao: 'Teste de voz', falas, marcos, nomeDe });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
  a.download = 'Teste de voz.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
});

window.addEventListener('beforeunload', (e) => { if (captura) e.preventDefault(); });

// ---------- vários núcleos (ver sw.js) ----------

if (!self.crossOriginIsolated && 'serviceWorker' in navigator && self.isSecureContext) {
  await navigator.serviceWorker.register('sw.js').catch(() => null);
  if (!sessionStorage.getItem('tilibra-recarregou')) {
    sessionStorage.setItem('tilibra-recarregou', '1');
    await navigator.serviceWorker.ready;
    location.reload();
  }
}
