import * as banco from './banco.js';
import { Fila } from './fila.js';
import { Gravador } from './gravador.js';
import { desenharResumo } from './imagem.js';
import { comNomes, cronometro, dataDe, horaMinuto, juntarVozes, LISTAS, nomeDaVoz, nomeValido, paraMarkdown, quemEPrazo, relogioDe } from './nota.js';
import { casarRevisao } from './revisao.js';
import qrcode from './vendor/qrcode.mjs';

const CORES = ['#93c5fd', '#fdba74', '#86efac', '#f9a8d4', '#fde047', '#5eead4', '#fca5a5', '#d8b4fe'];
const NOME_RUIM = 'Use até 80 letras, sem ponto no começo ou no fim e sem estes sinais: / \\ : * ? " < > | # ^ [ ]';
const $ = (id) => document.getElementById(id);
const corDe = (p) => CORES[p % CORES.length];
function el(tag, props = {}, ...filhos) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...filhos);
  return e;
}

let eu;
let fila;
let eventos = [];
let reunioes = []; // mais nova primeiro; .falas só existe depois de abrir
let aberta = null; // reunião na tela
let ativa = null; // reunião sendo gravada ou terminando de transcrever
let fase = ''; // da ativa: gravando, pausada, terminando
let pastaAtual = null;
let erroGit = '';

const minha = (r) => r.dono === eu.id;
const pastaDe = (r) => eventos.find((e) => e.id === r.evento_id);
const achar = (id) => reunioes.find((r) => r.id === id);
const marcosDe = (r) => (r.marcos.length ? r.marcos : [{ audio: 0, relogio: Date.parse(r.criada_em) }]);

// ---------- ao vivo ----------

/** Alguém está gravando agora: o computador que grava dá sinal a cada 30 segundos. */
const viva = (r) => r === ativa ? fase !== 'terminando' : r.estado !== 'encerrada' && performance.now() - (r.sinal ?? -Infinity) < 120000;
/** O tempo segue sozinho entre um sinal e outro. */
const tempoDe = (r) => (r !== ativa && r.estado === 'gravando' && viva(r) ? r.duracao + (performance.now() - r.sinal) / 1000 : r.duracao);
/** Quem grava sabe mais que o banco; o mesmo vale para o que ainda está na fila. */
const mandoEu = (r) => r === ativa || (minha(r) && fila.pendentes > 0);

/** Junta o que veio do banco. Usa o relógio só deste computador, porque o dos outros pode estar errado. */
function receberReuniao(r, nova) {
  const { tilibra_sinal_ha: ha, ...linha } = nova;
  if (ha !== undefined) r.sinal = ha === null ? -Infinity : performance.now() - ha * 1000;
  else if (Date.parse(linha.viva_em) !== Date.parse(r.viva_em)) r.sinal = performance.now(); // chegou ao vivo: o sinal é de agora
  return Object.assign(r, linha);
}

const canais = new Map(); // id da reunião: canal. Só a que está na tela e a que está sendo gravada.
function ajustarCanais() {
  const querer = new Set([aberta, ativa].filter((r) => r?.falas));
  for (const [r, canal] of canais) if (!querer.has(r)) { canal.sair(); canais.delete(r); r.presentes = []; }
  for (const r of querer) {
    if (canais.has(r)) continue;
    canais.set(r, banco.acompanhar(r.id, eu, {
      aoLigar: () => buscar(r),
      aoMudar: (tabela, linha) => chegou(r, { [tabela]: [linha] }),
      aoPresentes: (lista) => { r.presentes = lista; if (aberta === r) mostrarPresentes(); },
    }));
  }
}

/** Busca tudo de novo: ao conectar e, sem conexão ao vivo, de tempos em tempos. */
async function buscar(r) {
  try {
    const [reuniao, falas, anotacoes, tarefas] = await Promise.all([r === ativa ? null : banco.lerReuniao(r.id), r === ativa ? [] : banco.listarFalas(r.id), banco.listarAnotacoes(r.id), banco.listarTarefas(r.id)]);
    chegou(r, { tilibra_reunioes: reuniao ? [reuniao] : [], tilibra_falas: falas, tilibra_anotacoes: anotacoes, tilibra_tarefas: tarefas });
  } catch { /* tenta de novo no próximo ciclo */ }
}
setInterval(() => {
  if (document.visibilityState !== 'visible') return;
  for (const [r, canal] of canais) if (!canal.ligado) buscar(r);
}, 15000);

/** Junta por um instante o que chega, para desenhar uma vez só. */
function chegou(r, novidades) {
  r.chegando ??= {};
  for (const [tabela, linhas] of Object.entries(novidades)) (r.chegando[tabela] ??= []).push(...linhas);
  r.relogioChegada ??= setTimeout(() => {
    const { tilibra_reunioes: reuniao = [], tilibra_falas: falas = [], tilibra_anotacoes: anotacoes = [], tilibra_tarefas: tarefas = [] } = r.chegando;
    r.chegando = r.relogioChegada = undefined;
    receber(r, reuniao.at(-1), falas, anotacoes, tarefas);
  }, 60);
}

function receber(r, reuniao, falas, anotacoes, tarefas) {
  if (!r.falas) return;
  const naTela = aberta === r;
  const noFim = pertoDoFim();
  let pessoas = false;
  let notas = false;
  if (reuniao && !mandoEu(r)) {
    const acabou = r.estado !== 'encerrada' && reuniao.estado === 'encerrada';
    pessoas = JSON.stringify(reuniao.nomes) !== JSON.stringify(r.nomes);
    receberReuniao(r, reuniao);
    // Um comentário feito no último instante pode ter ficado fora do .md que quem gravou mandou.
    if (acabou && r.mudou) { r.mudou = false; gitDepois(r, 10000); }
    if (naTela) { mostrarNome(); mostrarSalvo(); }
    mostrarPastas();
  }
  if (!mandoEu(r)) for (const l of falas) pessoas = receberFala(r, l, naTela) || pessoas;
  for (const l of anotacoes) notas = receberAnotacao(r, l) || notas;
  // As minhas mudanças que ainda estão na fila são mais novas que as do banco.
  if (!fila.pendentes) for (const t of tarefas) receberTarefa(r, t);
  if (notas && r === ativa) r.mudou = true;
  if (!naTela) return;
  if (pessoas) mostrarPessoas();
  if (reuniao || tarefas.length) mostrarResumo();
  if (pessoas || notas) mostrarAnotacoes();
  mostrarAlvo();
  mostrarEstado();
  if (pessoas && noFim) irAoFim();
}

function receberFala(r, l, naTela) {
  const f = r.falas.find((x) => x.id === l.id);
  if (f) {
    if (f.texto === l.texto && f.pessoa === l.pessoa) return false;
    Object.assign(f, { texto: l.texto, pessoa: l.pessoa, corrigida: l.corrigida });
    if (naTela) f.dito.textContent = f.texto;
    return true;
  }
  const nova = { id: l.id, inicio: l.inicio, texto: l.texto, pessoa: l.pessoa, corrigida: l.corrigida };
  const depois = r.falas.findLastIndex((x) => x.inicio <= nova.inicio) + 1;
  r.falas.splice(depois, 0, nova);
  if (naTela) $('falas').insertBefore(cardDaFala(nova), $('falas').children[depois] ?? null);
  return true;
}

function receberAnotacao(r, l) {
  // As minhas que ainda estão na fila são mais novas que as do banco.
  if (l.autor === eu.id && fila.pendentes) return false;
  const i = r.anotacoes.findIndex((a) => a.id === l.id);
  if (l.apagada) return i >= 0 && !!r.anotacoes.splice(i, 1);
  if (i >= 0) return false;
  r.anotacoes.push(l);
  r.anotacoes.sort((a, b) => Date.parse(a.criada_em) - Date.parse(b.criada_em));
  return true;
}

function receberTarefa(r, t) {
  const minhaCopia = r.tarefas.find((x) => x.id === t.id);
  if (minhaCopia) Object.assign(minhaCopia, t);
  else r.tarefas.push(t);
  r.tarefas = r.tarefas.filter((x) => !x.apagada).sort((a, b) => a.ordem - b.ordem);
}

function mostrarPresentes() {
  const nomes = (aberta?.presentes ?? []).map((p) => (p.id === eu.id ? `${eu.nome} (você)` : p.nome)).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  $('presentes').hidden = nomes.length < 2;
  $('presentes').textContent = `Com a reunião aberta: ${new Intl.ListFormat('pt-BR').format(nomes)}`;
}

// ---------- tela encaixada no celular ----------

// Durante a reunião, no celular, tudo cabe num bloco acima do teclado e só a lista de falas rola.
// O bloco tem a mesma altura com o teclado aberto ou fechado, para a tela não pular.
let encaixado = false;
let telaCheia = 0;
let comTeclado = 0;
let seguindo = true; // a lista acompanha a última fala

const rolagem = () => (encaixado ? $('falas') : document.scrollingElement);
const pertoDoFim = () => { const s = rolagem(); return s.clientHeight + s.scrollTop >= s.scrollHeight - 80; };
const irAoFim = () => { rolagem().scrollTop = rolagem().scrollHeight; };

function encaixar() {
  const celular = innerWidth <= 860 && screen.height > screen.width;
  const antes = encaixado;
  encaixado = celular && !!aberta && (aberta === ativa || viva(aberta));
  if (encaixado !== antes) {
    document.body.classList.toggle('encaixado', encaixado);
    $('abrir-teclado').hidden = !encaixado;
    if (encaixado) irAoFim();
    else $('comentario').blur();
  }
  if (!encaixado) return;
  const { height: altura, offsetTop: topo } = visualViewport;
  telaCheia = Math.max(telaCheia, altura);
  if (altura < telaCheia * 0.8) comTeclado = altura;
  document.body.style.setProperty('--altura', `${Math.round(Math.min(altura, comTeclado || telaCheia * 0.6))}px`);
  document.body.style.setProperty('--topo', `${Math.round(topo)}px`);
}
visualViewport.addEventListener('resize', encaixar);
visualViewport.addEventListener('scroll', encaixar);
$('falas').addEventListener('scroll', () => { seguindo = pertoDoFim(); });
new ResizeObserver(() => { if (encaixado && seguindo) irAoFim(); }).observe($('falas'));

// Tocar num botão ou nas falas não fecha o teclado, e tocar fora dos botões abre.
document.addEventListener('mousedown', (e) => {
  if (encaixado && document.activeElement === $('comentario') && !e.target.closest('input, select, a, dialog')) e.preventDefault();
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('#pessoas, #abrir-pessoas')) abrirPessoas(false);
  if (encaixado && !e.target.closest('button, a, input, select, label, #pessoas, dialog')) $('comentario').focus({ preventScroll: true });
});
$('abrir-teclado').addEventListener('click', () => {
  // Se o campo já estava com o cursor, só um foco novo chama o teclado de volta.
  $('comentario').blur();
  $('comentario').focus({ preventScroll: true });
});

function abrirPessoas(abrir) {
  document.body.classList.toggle('pessoas-abertas', abrir);
  $('abrir-pessoas').ariaExpanded = String(abrir);
  $('abrir-pessoas').textContent = abrir ? 'Fechar' : 'Quem está falando';
}
$('abrir-pessoas').addEventListener('click', () => abrirPessoas(!document.body.classList.contains('pessoas-abertas')));

/** Avisa que a gravação continua de pé. */
const darSinal = (r) => guardarReuniao(r, 'estado', 'duracao');
setInterval(() => { if (ativa?.noMicrofone && ativa.estado) darSinal(ativa); }, 30000);
setInterval(() => { if (aberta && aberta !== ativa && aberta.estado !== 'encerrada') mostrarEstado(); }, 1000);

/** A tela inicial procura reuniões em andamento sozinha. */
async function procurarAgora() {
  if (!fila || aberta || document.visibilityState !== 'visible') return;
  const linhas = await banco.listarAbertas().catch(() => null);
  if (!linhas) return;
  if (linhas.some((l) => !achar(l.id))) await atualizarListas().catch(() => {});
  else for (const r of reunioes) {
    const l = linhas.find((x) => x.id === r.id);
    if (l && !mandoEu(r)) receberReuniao(r, l);
    else if (!l) r.sinal = -Infinity;
  }
  mostrarPastas();
  if (!aberta) mostrarInicio();
}
setInterval(procurarAgora, 15000);

function avisar(texto = '') {
  $('aviso').textContent = texto;
  $('aviso').hidden = !texto;
}

// ---------- salvar ----------

function mostrarSalvo(pendentes = fila.pendentes, erro = null) {
  $('salvo').textContent = erro ? 'Sem conexão com o servidor. Está guardado neste aparelho e será enviado depois.'
    : pendentes ? 'Salvando…'
    : erroGit === 'sem_chave' ? 'Salvo. O envio ao Git espera a chave do repositório.'
    : erroGit ? 'Salvo. O Git não respondeu; tento de novo na próxima mudança.'
    : aberta?.salva_em ? `Salvo no Git às ${horaMinuto(new Date(aberta.salva_em))}`
    : aberta ? 'Salvo' : '';
}

const guardarFala = (r, f) => fila.por('tilibra_falas', { id: f.id, reuniao_id: r.id, inicio: f.inicio, texto: f.texto, pessoa: f.pessoa, corrigida: !!f.corrigida });
const guardarReuniao = (r, ...campos) => fila.por('tilibra_reunioes', { id: r.id, ...Object.fromEntries(campos.map((c) => [c, r[c]])) });

async function mandarAoGit(r) {
  if (!(await fila.esvaziar())) return;
  let png;
  try {
    if (minha(r) && r.estado === 'encerrada' && r.resumo && r.falas) png = await emBase64(await pngDoResumo(r));
  } catch (e) { console.warn('O PNG do resumo não foi desenhado; a nota vai sem ele.', e); }
  const resposta = await banco.salvarNoGit(r.id, png);
  erroGit = resposta.erro ?? '';
  if (!resposta.erro) Object.assign(r, resposta);
  mostrarSalvo();
  if (aberta === r) mostrarResumo();
}

const relogiosGit = new Map();
/** Depois de uma mudança, espera a pessoa terminar de mexer e manda o .md uma vez só. */
function gitDepois(r, espera = 4000) {
  clearTimeout(relogiosGit.get(r.id));
  relogiosGit.set(r.id, setTimeout(() => { relogiosGit.delete(r.id); mandarAoGit(r); }, espera));
}
setInterval(() => { if (ativa?.mudou) { ativa.mudou = false; mandarAoGit(ativa); } }, 5 * 60 * 1000);

// ---------- resumo e tarefas ----------

/** Depois de encerrar: a IA lê as falas e os comentários e devolve o resumo e os dois checklists. */
async function gerarResumo(r) {
  if (r.gerando || !r.falas.length) return;
  r.gerando = true;
  r.erroResumo = '';
  mostrarResumo();
  if (aberta === r) scrollTo({ top: 0, behavior: 'smooth' });
  const falas = [...r.falas];
  const posicao = new Map(falas.map((f, i) => [f.id, i + 1]));
  const ata = await banco.resumir({
    falas: falas.map((f) => ({ quem: nomeDaVoz(r.nomes, f.pessoa), texto: f.texto })),
    comentarios: r.anotacoes.map((a) => ({ fala: posicao.get(a.fala_id), quem: a.autor_nome, texto: a.texto })),
  });
  r.gerando = false;
  if (!ata.resumo) {
    r.erroResumo = ata.erro === 'cota' ? 'O limite grátis de hoje acabou. Ele volta às 21h, e aí é só gerar de novo.' : 'Não consegui gerar o resumo. A reunião está salva; tente de novo.';
    mostrarResumo();
    return;
  }
  const antigas = r.tarefas;
  r.resumo = ata.resumo;
  r.tarefas = [];
  for (const t of antigas) guardarTarefa({ ...t, apagada: true });
  for (const [origem, itens] of [['comentario', ata.comentarios], ['fala', ata.falas]]) {
    for (const { fala, ...t } of itens) {
      const nova = { id: crypto.randomUUID(), reuniao_id: r.id, origem, fala_id: falas[fala - 1]?.id ?? null, ordem: r.tarefas.length, ...t };
      r.tarefas.push(nova);
      fila.por('tilibra_tarefas', nova);
      // Ao gerar de novo, o que já estava feito continua feito.
      if (antigas.some((a) => a.feita && a.origem === origem && a.texto === t.texto)) { nova.feita = true; guardarTarefa(nova); }
    }
  }
  guardarReuniao(r, 'resumo');
  mostrarResumo();
  gitDepois(r, 0);
}

const guardarTarefa = ({ id, feita = false, apagada = false }) => fila.por('tilibra_tarefas', { id, feita, apagada });

function mostrarResumo() {
  const r = aberta;
  if (!r) return;
  const pronta = r.estado === 'encerrada' && r !== ativa && r.falas?.length > 0;
  $('resumo').hidden = !pronta || (!r.resumo && !minha(r));
  $('titulo-falas').hidden = $('resumo').hidden;
  if ($('resumo').hidden) return;
  $('ver-imagem').hidden = $('baixar-png').hidden = !r.resumo;
  $('baixar-png').textContent = `Baixar ${nomeDoPng(r)}`;
  $('gerar').hidden = !minha(r) || !!r.gerando;
  $('gerar').textContent = r.resumo ? 'Gerar de novo' : r.erroResumo ? 'Tentar de novo' : 'Gerar resumo';
  $('estado-resumo').textContent = r.gerando ? 'Lendo a reunião e escrevendo o resumo. Leva alguns segundos.'
    : r.erroResumo || (r.resumo ? '' : 'Esta reunião ainda não tem resumo.');
  $('estado-resumo').hidden = !$('estado-resumo').textContent;
  $('topicos').replaceChildren(...(r.resumo ?? []).map((t) => el('li', { textContent: comNomes(t, r.nomes) })));
  $('listas').replaceChildren(...(r.resumo ? LISTAS : []).map(([origem, titulo]) => {
    const itens = r.tarefas.filter((t) => t.origem === origem);
    return el('div', { className: 'caixa' },
      el('div', { className: 'cabecalho' }, el('h2', { textContent: titulo }), ...(itens.length ? [el('span', { className: 'selo', textContent: `${itens.filter((t) => t.feita).length} de ${itens.length}` })] : [])),
      itens.length ? el('ul', { className: 'tarefas' }, ...itens.map((t) => linhaDaTarefa(r, t))) : el('p', { className: 'suave', textContent: origem === 'comentario' ? 'Nenhum comentário pediu alguma coisa.' : 'Ninguém combinou tarefas nas falas.' }));
  }));
}

function linhaDaTarefa(r, t) {
  const texto = comNomes(t.texto, r.nomes);
  const detalhe = quemEPrazo(t, r.nomes);
  const fala = r.falas.find((f) => f.id === t.fala_id);
  const mudar = (mudanca) => {
    Object.assign(t, mudanca);
    guardarTarefa(t);
    r.tarefas = r.tarefas.filter((x) => !x.apagada);
    mostrarResumo();
    gitDepois(r);
  };
  const caixa = el('input', { type: 'checkbox', checked: !!t.feita, onchange: () => {
    mudar({ feita: caixa.checked });
    document.querySelector(`[data-tarefa="${t.id}"] input`)?.focus({ preventScroll: true });
  } });
  const li = el('li', { className: t.feita ? 'feita' : '' },
    el('label', {}, caixa, el('span', {}, el('span', { className: 'texto-tarefa', textContent: texto }), ...(detalhe ? [el('small', { textContent: detalhe })] : []))),
    ...(fala ? [el('button', { className: 'texto', textContent: horaMinuto(relogioDe(marcosDe(r), fala.inicio)), ariaLabel: `Ver a fala desta tarefa: ${texto}`, onclick: () => irAFala(fala) })] : []),
    el('button', { className: 'texto tirar', textContent: '×', ariaLabel: `Tirar da lista: ${texto}`, onclick: () => mudar({ apagada: true }) }));
  li.dataset.tarefa = t.id;
  return li;
}

const irAFala = (f) => f.card.scrollIntoView({ block: 'center', behavior: 'smooth' });
$('gerar').addEventListener('click', () => gerarResumo(aberta));

// ---------- resumo em imagem ----------

const nomeDoPng = (r) => `Resumo - ${r.nome}.png`;
async function pngDoResumo(r, tela = document.createElement('canvas')) {
  const d = new Date(marcosDe(r)[0].relogio);
  await desenharResumo(tela, {
    evento: pastaDe(r)?.nome ?? '', reuniao: r.nome, resumo: r.resumo, tarefas: r.tarefas, nomes: r.nomes,
    quando: `${dataDe(d).split('-').reverse().join('/')} às ${horaMinuto(d)}, ${Math.max(1, Math.round(r.duracao / 60))} min`,
  });
  return new Promise((ok) => tela.toBlob(ok, 'image/png'));
}
const emBase64 = (blob) => new Promise((ok, erro) => {
  const f = new FileReader();
  f.onload = () => ok(f.result.split(',')[1]);
  f.onerror = () => erro(f.error);
  f.readAsDataURL(blob);
});
function baixarArquivo(blob, nome) {
  const a = el('a', { href: URL.createObjectURL(blob), download: nome });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

$('baixar-png').addEventListener('click', async () => {
  const r = aberta;
  $('baixar-png').disabled = true;
  try {
    // Sem a cópia do Git (ainda subindo, ou o Git fora do ar), desenha a mesma imagem aqui.
    const png = await (r.imagem ? banco.baixarImagem(r.id) : pngDoResumo(r)).catch(() => pngDoResumo(r));
    baixarArquivo(new Blob([png], { type: 'image/png' }), nomeDoPng(r));
  } catch {
    if (aberta === r) avisar('Não consegui baixar a imagem. Confira a internet e tente de novo.');
  } finally {
    $('baixar-png').disabled = false;
  }
});

let arquivoImagem = null;
$('ver-imagem').addEventListener('click', async () => {
  const r = aberta;
  arquivoImagem = null;
  $('aviso-imagem').hidden = true;
  $('compartilhar-imagem').disabled = $('baixar-imagem').disabled = true;
  $('janela-imagem').showModal();
  try {
    const png = await pngDoResumo(r, $('imagem'));
    // Pronto antes do toque: o celular só deixa compartilhar logo depois dele.
    arquivoImagem = new File([png], nomeDoPng(r), { type: 'image/png' });
    $('compartilhar-imagem').hidden = !navigator.canShare?.({ files: [arquivoImagem] });
    $('compartilhar-imagem').disabled = $('baixar-imagem').disabled = false;
  } catch {
    $('aviso-imagem').textContent = 'Não consegui montar a imagem. Confira a internet e tente de novo.';
    $('aviso-imagem').hidden = false;
  }
});
$('compartilhar-imagem').addEventListener('click', async () => {
  try {
    await navigator.share({ files: [arquivoImagem], title: 'Resumo da reunião' });
  } catch (e) {
    if (e.name === 'AbortError') return; // a pessoa desistiu
    $('aviso-imagem').textContent = 'Este celular não deixou compartilhar. Use Baixar PNG.';
    $('aviso-imagem').hidden = false;
  }
});
$('baixar-imagem').addEventListener('click', () => baixarArquivo(arquivoImagem, arquivoImagem.name));
$('fechar-imagem').addEventListener('click', () => $('janela-imagem').close());

// ---------- pastas e início ----------

/** No celular, as pastas ficam numa gaveta. */
function abrirMenu(abrir) {
  document.body.classList.toggle('menu-aberto', abrir);
  $('abrir-menu').ariaExpanded = String(abrir);
}
$('abrir-menu').addEventListener('click', () => abrirMenu(true));
document.addEventListener('click', (e) => { if (!e.target.closest('#menu, #abrir-menu, dialog') || e.target.closest('#menu a')) abrirMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') abrirMenu(false); });

function mostrarPastas() {
  $('pastas').replaceChildren(...eventos.map((e) => {
    const notas = reunioes.filter((r) => r.evento_id === e.id).reverse();
    return el('section', {},
      el('div', { className: 'pasta' }, el('h2', { textContent: e.nome }), el('button', { className: 'texto mais', textContent: '+', ariaLabel: `Nova anotação em ${e.nome}`, onclick: () => novaAnotacao(e.id) })),
      ...notas.map((r) => {
        const a = el('a', { href: `#${r.id}`, textContent: r.nome });
        if (r === aberta) a.ariaCurrent = 'page';
        if (r === ativa || viva(r)) a.classList.add('ativa');
        return a;
      }));
  }));
}

const dataLonga = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: 'numeric', month: 'long' });

function mostrarInicio() {
  $('saudacao').textContent = `${eu.nome.split(' ')[0]} · ${dataLonga.format(new Date())}`;
  const agora = reunioes.filter(viva);
  $('agora').hidden = !agora.length;
  $('lista-agora').replaceChildren(...agora.map((r) => {
    const minutos = Math.floor(tempoDe(r) / 60);
    const quem = r === ativa || minha(r) ? 'Você' : r.dono_nome;
    return el('li', {}, el('span', {}, `${pastaDe(r)?.nome ?? ''}, ${r.nome}`,
      el('small', { textContent: `${quem} ${r.estado === 'pausada' ? 'pausou a gravação' : 'está gravando'}, ${minutos ? `${minutos} min` : 'começou agora'}` })),
      el('a', { className: 'botao', href: `#${r.id}`, textContent: minha(r) ? 'Abrir' : 'Participar', ariaLabel: `${minha(r) ? 'Abrir' : 'Participar de'} ${r.nome}` }));
  }));
  $('sem-reunioes').hidden = reunioes.length > 0;
  $('recentes').replaceChildren(...reunioes.slice(0, 15).map((r) => {
    const d = new Date(marcosDe(r)[0].relogio);
    const [, mes, dia] = dataDe(d).split('-');
    return el('li', {}, el('a', { href: `#${r.id}` },
      el('span', {}, r.nome, el('small', { textContent: `${pastaDe(r)?.nome ?? ''}, por ${r.dono_nome}` })),
      el('span', { className: 'suave', textContent: `${dia}/${mes}, ${horaMinuto(d)}` })));
  }));
}

async function atualizarListas() {
  const [es, rs] = await Promise.all([banco.listarEventos(), banco.listarReunioes()]);
  eventos = es.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  reunioes = rs.map((nova) => {
    const atual = achar(nova.id);
    if (!atual) return receberReuniao({}, nova);
    // O que está na tela ou esperando envio é mais novo que o banco.
    return atual === ativa || (minha(atual) && fila.pendentes) ? atual : receberReuniao(atual, nova);
  });
  if (ativa && !reunioes.includes(ativa)) reunioes.unshift(ativa);
}

// ---------- nota ----------

/** Os cards mostram uma pessoa só para vozes com o mesmo nome. */
function mostrarNomes() {
  const r = aberta;
  const total = Math.max(-1, ...r.falas.map((f) => f.pessoa)) + 1;
  const grupos = juntarVozes(r.nomes, Array.from({ length: total }, (_, p) => p));
  const primeira = Object.fromEntries(grupos.flatMap((g) => g.map((p) => [p, g[0]])));
  for (const { quem, pessoa } of r.falas) {
    quem.style.setProperty('--cor', corDe(primeira[pessoa]));
    if (quem.tagName !== 'SELECT') quem.textContent = nomeDaVoz(r.nomes, pessoa);
    else {
      // Redesenha só quando algo mudou, para a lista não piscar a cada fala.
      const chave = JSON.stringify([primeira[pessoa], total, grupos.map(([p]) => nomeDaVoz(r.nomes, p))]);
      if (quem.chave === chave) continue;
      quem.chave = chave;
      quem.replaceChildren(...grupos.map(([p]) => new Option(nomeDaVoz(r.nomes, p), p, false, p === primeira[pessoa])),
        ...(total < 100 ? [new Option('Outra pessoa', total)] : []));
    }
  }
  mostrarResumo();
}

function cardDaFala(f) {
  const r = aberta;
  let quem;
  if (minha(r)) {
    quem = el('select', { ariaLabel: 'Quem disse esta fala', className: 'quem', onchange: () => {
      f.pessoa = Number(quem.value);
      f.corrigida = true;
      guardarFala(r, f);
      mostrarPessoas();
      if (r !== ativa) gitDepois(r);
    } });
  } else quem = el('div', { className: 'quem' });
  f.quem = quem;
  f.comentar = el('button', { className: 'texto comentar', onclick: () => {
    r.alvo = f;
    mostrarAlvo();
    $('comentario').focus();
  } });
  f.notas = el('div', { className: 'notas' });
  f.dito = el('p', { textContent: f.texto });
  const fala = el('div', { className: 'fala' },
    el('div', { className: 'hora' }, horaMinuto(relogioDe(marcosDe(r), f.inicio)), el('small', { textContent: cronometro(f.inicio) })),
    el('div', {}, quem, f.dito), f.comentar);
  f.card = el('li', {}, fala, f.notas);
  return f.card;
}

// ---------- anotações ----------

/** Sem escolha, o comentário vai para a última fala. */
const alvoDe = (r) => r.alvo ?? r.falas?.at(-1);

function mostrarAlvo() {
  const r = aberta;
  const alvo = alvoDe(r);
  $('rotulo-alvo').textContent = !alvo ? 'Aguardando a primeira fala' : `${r.alvo ? 'Na fala' : 'Na última fala'}, ${horaMinuto(relogioDe(marcosDe(r), alvo.inicio))}`;
  $('texto-alvo').textContent = alvo?.texto ?? 'O comentário fica preso à fala selecionada.';
  for (const f of r.falas ?? []) {
    f.card.classList.toggle('alvo', f === alvo);
    f.comentar.textContent = f === alvo ? 'Selecionada' : 'Comentar';
    f.comentar.ariaPressed = String(f === alvo);
  }
}

function guardarAnotacao(r, a, apagada = false) {
  fila.por('tilibra_anotacoes', { id: a.id, reuniao_id: r.id, fala_id: a.fala_id, texto: a.texto, criada_em: a.criada_em, apagada });
  // Durante a reunião, só o computador que grava manda o .md, para dois não escreverem juntos.
  if (r === ativa || viva(r)) r.mudou = true;
  else gitDepois(r);
}

function mostrarAnotacoes() {
  const r = aberta;
  $('bloco-anotacoes').hidden = !r.anotacoes.length;
  $('filtro').hidden = r.anotacoes.every((a) => a.autor === eu.id) || r.anotacoes.every((a) => a.autor !== eu.id);
  const visiveis = r.anotacoes.filter((a) => a.autor === eu.id || $('filtro').hidden || !$('so-minhas').checked);
  const daFala = Map.groupBy(visiveis, (a) => a.fala_id);
  for (const f of r.falas) {
    const chave = (daFala.get(f.id) ?? []).map((a) => a.id).join();
    if (f.notas.chave === chave || (!chave && !f.notas.chave)) continue;
    f.notas.chave = chave;
    f.notas.replaceChildren(...(daFala.get(f.id) ?? []).map((a) => el('div', { className: 'nota' },
      el('small', { textContent: a.autor === eu.id ? 'Minha anotação' : a.autor_nome }), el('p', { textContent: a.texto }),
      ...(a.autor === eu.id ? [el('button', { className: 'texto', textContent: 'Apagar', ariaLabel: `Apagar a anotação: ${a.texto}`, onclick: () => {
        r.anotacoes = r.anotacoes.filter((x) => x !== a);
        guardarAnotacao(r, a, true);
        mostrarAnotacoes();
      } })] : []))));
  }
  $('anotacoes').replaceChildren(...r.falas.flatMap((f) => (daFala.get(f.id) ?? []).map((a) => el('li', {},
    el('button', { className: 'texto', onclick: () => irAFala(f) },
      el('span', { className: 'hora', textContent: horaMinuto(relogioDe(marcosDe(r), f.inicio)) }),
      el('span', {}, ...(a.autor === eu.id ? [] : [el('small', { textContent: a.autor_nome })]), a.texto))))));
}
$('so-minhas').addEventListener('change', mostrarAnotacoes);

$('comentario').addEventListener('input', () => {
  // Começou a escrever: o comentário fica nesta fala, mesmo que outras cheguem.
  const r = aberta;
  if (!r.rascunho && !r.alvo) { r.alvo = alvoDe(r); r.alvoAutomatico = true; }
  r.rascunho = $('comentario').value;
  if (!r.rascunho && r.alvoAutomatico) r.alvo = null;
  if (!r.rascunho) r.alvoAutomatico = false;
  mostrarAlvo();
});
// É um formulário porque o teclado do Android não avisa a tecla Enter; ele só envia formulários.
$('anotar').addEventListener('submit', (e) => {
  e.preventDefault();
  const r = aberta;
  const alvo = alvoDe(r);
  const texto = $('comentario').value.trim();
  if (!texto || !alvo) return;
  const a = { id: crypto.randomUUID(), fala_id: alvo.id, autor: eu.id, autor_nome: eu.nome, texto, criada_em: new Date().toISOString() };
  r.anotacoes.push(a);
  guardarAnotacao(r, a);
  $('comentario').value = r.rascunho = '';
  r.alvo = null;
  r.alvoAutomatico = false;
  mostrarAnotacoes();
  mostrarAlvo();
  $('comentario').focus();
  alvo.notas.lastElementChild?.scrollIntoView({ block: 'nearest' });
});

function linhaDaVoz(r) {
  const linha = el('div', { className: 'voz' });
  const mudou = () => {
    guardarReuniao(r, 'nomes');
    if (r === ativa) r.mudou = true;
    else gitDepois(r);
  };
  const campo = el('input', { maxLength: 60, readOnly: !minha(r), autocomplete: 'off', enterKeyHint: 'done',
    oninput: () => {
      r.nomes = { ...r.nomes, ...Object.fromEntries(linha.vozes.map((p) => [p, campo.value])) };
      mudou();
      mostrarNomes();
    },
    // Só junta quando a pessoa termina de escrever: "Ana" pode ser o começo de "Anabela".
    onchange: () => {
      const grupo = juntarVozes(r.nomes, r.falas.map((f) => f.pessoa)).find((g) => g.includes(linha.vozes[0]));
      if (grupo && grupo.length > linha.vozes.length) {
        const nome = nomeDaVoz(r.nomes, grupo.find((p) => !linha.vozes.includes(p)));
        r.nomes = { ...r.nomes, ...Object.fromEntries(grupo.map((p) => [p, nome])) };
        mudou();
      }
      campo.blur();
      mostrarPessoas();
    },
    onkeydown: (e) => { if (e.key === 'Enter') campo.blur(); } });
  const rotulo = el('span');
  const juntas = el('span', { className: 'suave' });
  const separar = el('button', { className: 'texto', textContent: 'Separar', onclick: () => {
    r.nomes = { ...r.nomes, ...Object.fromEntries(linha.vozes.slice(1).map((p) => [p, ''])) };
    mudou();
    mostrarPessoas();
  } });
  const disse = el('p', { className: 'disse suave' });
  linha.append(el('label', {}, rotulo, campo), disse, el('div', { className: 'juntas' }, juntas, separar));
  linha.mostrar = (vozes) => {
    linha.vozes = vozes;
    linha.style.setProperty('--cor', corDe(vozes[0]));
    rotulo.textContent = `Voz ${vozes[0] + 1}`;
    campo.placeholder = `Pessoa ${vozes[0] + 1}`;
    if (document.activeElement !== campo) campo.value = r.nomes[vozes[0]] ?? '';
    juntas.textContent = `Junto com a voz ${vozes.slice(1).map((p) => p + 1).join(', ')}`;
    juntas.parentElement.hidden = vozes.length === 1;
    separar.hidden = !minha(r);
    disse.textContent = r.falas.findLast((f) => vozes.includes(f.pessoa))?.texto ?? '';
  };
  return linha;
}

function mostrarPessoas() {
  const r = aberta;
  mostrarNomes();
  const presentes = r.falas.map((f) => f.pessoa);
  $('sem-vozes').hidden = presentes.length > 0;
  const linhas = [...$('vozes').children];
  const escrevendo = linhas.find((l) => l.contains(document.activeElement) && document.activeElement.tagName === 'INPUT');
  // Enquanto alguém escreve um nome, a voz desse campo fica separada das outras.
  const outras = presentes.filter((p) => !escrevendo?.vozes.includes(p));
  const grupos = [...juntarVozes(r.nomes, outras), ...(escrevendo ? [escrevendo.vozes] : [])].sort((a, b) => a[0] - b[0]);
  const novas = grupos.map((g) => {
    const linha = linhas.find((l) => l.vozes[0] === g[0]) ?? linhaDaVoz(r);
    linha.mostrar(g);
    return linha;
  });
  for (const l of linhas) if (!novas.includes(l)) l.remove();
  // Só mexe no que está fora de lugar, para não tirar o cursor de quem está escrevendo.
  novas.forEach((l, i) => { if ($('vozes').children[i] !== l) $('vozes').insertBefore(l, $('vozes').children[i] ?? null); });
}

function mostrarEstado() {
  const r = aberta;
  $('voltar-gravacao').hidden = !ativa || ativa === r;
  $('voltar-gravacao').textContent = ativa ? `${fase === 'terminando' ? 'Terminando de transcrever' : 'Gravando'}: ${ativa.nome}. Voltar para ela` : '';
  document.body.classList.toggle('gravando', !!ativa && fase === 'gravando' && ativa === r || !!r && r !== ativa && r.estado === 'gravando' && viva(r));
  encaixar();
  if (!r) return;
  const aoVivo = r === ativa;
  const interrompida = !aoVivo && r.estado !== 'encerrada' && !viva(r);
  $('estado').textContent = aoVivo ? { gravando: 'Gravando', pausada: 'Pausada', terminando: 'Terminando de transcrever…' }[fase]
    : r.estado === 'encerrada' ? 'Encerrada' : interrompida ? 'Interrompida'
    : `${minha(r) ? 'Você' : r.dono_nome} ${r.estado === 'pausada' ? 'pausou a gravação' : 'está gravando'}`;
  $('pausar').hidden = !aoVivo || fase === 'terminando';
  $('pausar').textContent = fase === 'pausada' ? 'Retomar' : 'Pausar';
  mostrarResumo();
  $('encerrar').hidden = !((interrompida && minha(r)) || (aoVivo && fase !== 'terminando'));
  $('convidar').hidden = aoVivo && !r.estado;
  $('baixar').hidden = aoVivo || viva(r) || !r.falas?.length;
  $('tempo').textContent = cronometro(tempoDe(r));
  $('preparo').hidden = !aoVivo;
  if (aoVivo) mostrarPreparo();
  $('vazio').hidden = !r.falas || r.falas.length > 0;
  $('vazio').textContent = aoVivo ? 'O cronômetro começou. A primeira fala aparece aqui alguns segundos depois de dita.' : viva(r) ? 'As falas aparecem aqui alguns segundos depois de ditas.' : 'Esta reunião não tem falas.';
}

/** O card do topo: preparo da transcrição e, depois, o andamento e o acerto. */
const andamento = { fracao: 0, erro: '', atraso: '', acertos: 0, palavras: 0 };
function mostrarPreparo() {
  const { fracao, erro, atraso, acertos, palavras } = andamento;
  const gravando = fase === 'gravando';
  $('barra').hidden = gravador.pronto || !!erro;
  $('barra').value = fracao;
  $('tentar').hidden = !erro;
  const texto = gravador.pronto
    ? [atraso || { gravando: 'Transcrevendo.', pausada: 'Gravação pausada.', terminando: 'Terminando de transcrever.' }[fase], palavras ? `Acerto estimado: ${Math.round((100 * acertos) / palavras)}%.` : ''].join(' ')
    : erro ? `A transcrição não abriu: ${erro} O áudio continua guardado nesta página. Não feche; confira a internet e tente de novo.`
    : `${fracao < 0.999 ? `Preparando a transcrição: ${Math.floor(fracao * 100)}%.` : 'Quase lá, ligando a transcrição.'} ${gravando ? 'Já estou gravando, e o texto aparece' : 'O texto aparece'} quando terminar. No primeiro uso são cerca de 700 MB.`;
  if ($('texto-preparo').textContent !== texto) $('texto-preparo').textContent = texto;
}

function mostrarNome() {
  const r = aberta;
  document.title = `${r.nome} · Tilibra`;
  if (document.activeElement !== $('titulo')) $('titulo').value = r.nome;
}

async function abrir(r) {
  aberta = r;
  abrirMenu(false);
  for (const d of [$('convite'), $('janela-imagem')]) if (d.open) d.close();
  abrirPessoas(false);
  document.body.dataset.tela = r ? 'nota' : 'inicio';
  $('inicio').hidden = !!r;
  $('nota').hidden = $('lado').hidden = !r;
  document.title = r ? `${r.nome} · Tilibra` : 'Tilibra';
  mostrarPastas();
  mostrarSalvo();
  if (!r) {
    mostrarInicio();
    mostrarEstado();
    ajustarCanais();
    procurarAgora();
    return;
  }
  pastaAtual = r.evento_id;
  $('pasta-da-nota').textContent = pastaDe(r)?.nome ?? '';
  $('titulo').value = r.nome;
  $('titulo').readOnly = !minha(r);
  $('quem-gravou').textContent = minha(r) ? '' : `Gravada por ${r.dono_nome}`;
  $('falas').replaceChildren();
  $('vozes').replaceChildren();
  $('sem-vozes').hidden = true;
  $('comentario').value = r.rascunho ?? '';
  $('comentario').disabled = !r.falas;
  $('bloco-anotacoes').hidden = $('resumo').hidden = $('titulo-falas').hidden = true;
  mostrarPresentes();
  mostrarEstado();
  // Quem já abriu continua entrando se depois a reunião ficar só para quem tem o link.
  if (!minha(r) && !r.entrei) banco.entrarNaReuniao(r.id).then(() => { r.entrei = true; }, () => {});
  if (!r.falas || (r !== ativa && !fila.pendentes)) {
    try {
      const [falas, todas, tarefas] = await Promise.all([banco.listarFalas(r.id), banco.listarAnotacoes(r.id), banco.listarTarefas(r.id)]);
      const anotacoes = todas.filter((a) => !a.apagada);
      Object.assign(r, { falas, anotacoes, tarefas: tarefas.filter((t) => !t.apagada), alvo: falas.find((f) => f.id === r.alvo?.id) ?? null });
    } catch {
      if (!r.falas) {
        if (aberta === r) avisar('Não consegui abrir esta reunião. Confira a internet e clique nela de novo.');
        return;
      }
    }
    if (aberta !== r) return;
  }
  $('comentario').disabled = false;
  $('falas').replaceChildren(...r.falas.map(cardDaFala));
  mostrarPessoas();
  mostrarAnotacoes();
  mostrarAlvo();
  mostrarEstado();
  if (encaixado) {
    irAoFim();
    $('comentario').focus({ preventScroll: true });
  }
  ajustarCanais();
  // A página pode ter sido fechada antes de o PNG do resumo chegar ao Git.
  if (minha(r) && r !== ativa && r.resumo && !r.imagem) gitDepois(r);
}

async function seguirEndereco() {
  avisar();
  const id = location.hash.slice(1);
  let r = achar(id);
  if (id && !r) {
    // Pelo link: pode ser nova, ou só para quem tem o link.
    try {
      if (/^[0-9a-f-]{36}$/i.test(id) && await banco.entrarNaReuniao(id)) {
        await atualizarListas();
        r = achar(id);
      }
      if (!r) avisar('Não encontrei essa reunião.');
    } catch {
      avisar('Não consegui abrir esta reunião. Confira a internet e abra o link de novo.');
    }
    if (location.hash.slice(1) !== id) return;
  }
  abrir(r ?? null);
}
window.addEventListener('hashchange', seguirEndereco);
const irPara = (r) => { if (location.hash === `#${r.id}`) abrir(r); else location.hash = r.id; };

$('titulo').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('titulo').blur(); });
$('titulo').addEventListener('change', async () => {
  const r = aberta;
  const nome = $('titulo').value.trim();
  if (nome === r.nome) { $('titulo').value = nome; return; }
  try {
    if (!nomeValido(nome)) throw new Error(NOME_RUIM);
    await banco.renomearReuniao(r.id, nome);
  } catch (e) {
    avisar(banco.repetido(e) ? `Já existe uma reunião chamada ${nome} nesta pasta.` : e.message === NOME_RUIM ? NOME_RUIM : 'Não consegui trocar o nome. Confira a internet e tente de novo.');
    if (aberta === r) $('titulo').value = r.nome;
    return;
  }
  avisar();
  r.nome = nome;
  if (aberta === r) mostrarNome();
  mostrarPastas();
  mostrarEstado();
  gitDepois(r);
});

$('baixar').addEventListener('click', () => {
  const r = aberta;
  const md = paraMarkdown({ evento: pastaDe(r).nome, reuniao: r.nome, falas: r.falas, marcos: marcosDe(r), nomes: r.nomes, anotacoes: r.anotacoes, resumo: r.resumo, tarefas: r.tarefas });
  baixarArquivo(new Blob([md], { type: 'text/markdown' }), `${r.nome}.md`);
});

// ---------- convidar ----------

const linkDe = (r) => `${location.origin}${location.pathname}#${r.id}`;
$('convidar').addEventListener('click', () => {
  const r = aberta;
  const link = linkDe(r);
  const qr = qrcode(0, 'M');
  qr.addData(link);
  qr.make();
  const n = qr.getModuleCount();
  const pontos = Array.from({ length: n * n }, (_, i) => [Math.floor(i / n), i % n]).filter(([l, c]) => qr.isDark(l, c));
  const desenho = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  desenho.setAttribute('d', pontos.map(([l, c]) => `M${c + 4} ${l + 4}h1v1h-1z`).join(''));
  $('qr').setAttribute('viewBox', `0 0 ${n + 8} ${n + 8}`);
  $('qr').setAttribute('shape-rendering', 'crispEdges');
  $('qr').replaceChildren(desenho);
  $('titulo-convite').textContent = `Convidar para ${r.nome}`;
  $('link-convite').textContent = link;
  $('whatsapp').href = `https://wa.me/?text=${encodeURIComponent(`${r.nome} (${pastaDe(r)?.nome ?? ''}): acompanhe e anote por aqui. ${link}`)}`;
  $('copiar').textContent = 'Copiar link';
  $('visibilidade').disabled = !minha(r);
  $('visibilidade').querySelector(`[value="${r.visibilidade}"]`).checked = true;
  $('convite').showModal();
});
$('copiar').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(linkDe(aberta));
    $('copiar').textContent = 'Link copiado';
  } catch {
    getSelection().selectAllChildren($('link-convite'));
    $('copiar').textContent = 'Copie o link selecionado';
  }
});
$('visibilidade').addEventListener('change', (e) => {
  aberta.visibilidade = e.target.value;
  guardarReuniao(aberta, 'visibilidade');
});
$('fechar-convite').addEventListener('click', () => $('convite').close());

// ---------- nova pasta ----------

/** Abre a janela e devolve a pasta criada, ou null se a pessoa desistir. */
function pedirPasta() {
  $('nome-pasta').value = '';
  $('erro-pasta').hidden = true;
  $('dialogo').returnValue = '';
  $('dialogo').showModal();
  return new Promise((ok) => { $('dialogo').onclose = () => ok(eventos.find((e) => e.id === $('dialogo').returnValue) ?? null); });
}
$('cancelar-pasta').addEventListener('click', () => $('dialogo').close(''));
$('dialogo').querySelector('form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const nome = $('nome-pasta').value.trim();
  $('criar-pasta').disabled = true;
  try {
    if (!nomeValido(nome)) throw new Error(NOME_RUIM);
    const e = await banco.criarEvento(nome);
    eventos.push(e);
    eventos.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
    pastaAtual = e.id;
    mostrarPastas();
    $('dialogo').close(e.id);
  } catch (e) {
    $('erro-pasta').textContent = banco.repetido(e) ? 'Já existe uma pasta com esse nome.' : e.message === NOME_RUIM ? NOME_RUIM : 'Não consegui criar a pasta. Confira a internet e tente de novo.';
    $('erro-pasta').hidden = false;
  } finally {
    $('criar-pasta').disabled = false;
  }
});
$('nova-pasta').addEventListener('click', pedirPasta);

// ---------- gravação ----------

const gravador = new Gravador({
  preparando(fracao) {
    Object.assign(andamento, { fracao, erro: '' });
    mostrarEstado();
  },
  pronto: () => mostrarEstado(),
  semPreparo(mensagem) {
    andamento.erro = mensagem;
    mostrarEstado();
  },
  fala(dados, acertos) {
    if (!ativa) return;
    andamento.palavras += acertos.length;
    andamento.acertos += acertos.reduce((a, b) => a + b, 0);
    if (aberta === ativa) mostrarPreparo();
    const f = { id: crypto.randomUUID(), corrigida: false, ...dados };
    const r = ativa;
    r.falas.push(f);
    r.mudou = true;
    guardarFala(r, f);
    if (aberta !== r) return;
    const noFim = pertoDoFim();
    $('falas').append(cardDaFala(f));
    $('vazio').hidden = true;
    mostrarPessoas();
    mostrarAlvo();
    if (noFim) irAoFim();
  },
  perdido: (inicio) => avisar(`Não consegui transcrever um trecho perto de ${cronometro(inicio)}. O resto continua normal.`),
  ritmo({ audio, segundos, espera }) {
    andamento.atraso = audio < segundos || espera > 3 ? `Transcrição atrasada, com ${espera} trechos na fila. Nada se perde.` : '';
    if (aberta === ativa) mostrarPreparo();
  },
  tempo(segundos) {
    if (!ativa) return;
    ativa.duracao = segundos;
    if (aberta === ativa) $('tempo').textContent = cronometro(segundos);
  },
  semMicrofone() {
    avisar('O microfone foi desconectado. Encerrei a gravação, e o que já foi dito está salvo.');
    encerrarAtiva();
  },
  revisao(pessoas) {
    if (!ativa) return;
    const r = ativa;
    casarRevisao(r.falas, pessoas).forEach((p, i) => {
      if (r.falas[i].pessoa === p) return;
      r.falas[i].pessoa = p;
      guardarFala(r, r.falas[i]);
    });
    ativa = null;
    fase = '';
    fechar(r);
    if (aberta === r) mostrarPessoas();
    mostrarEstado();
    mostrarPastas();
  },
});

function fechar(r) {
  r.estado = 'encerrada';
  r.mudou = false;
  guardarReuniao(r, 'estado', 'duracao', 'marcos');
  ajustarCanais();
  mandarAoGit(r).then(() => gerarResumo(r));
}

function encerrarAtiva() {
  fase = 'terminando';
  // Para os outros, o cronômetro para já; "Encerrada" vem quando a última fala estiver escrita.
  ativa.estado = 'pausada';
  darSinal(ativa);
  gravador.encerrar();
  mostrarEstado();
}

/** Cria a reunião com o próximo número livre da pasta. */
async function criarReuniao({ id, evento_id, marcos }) {
  const nomes = new Set(reunioes.filter((r) => r.evento_id === evento_id).map((r) => r.nome.toLowerCase()));
  for (let n = 1; ; n++) {
    const nome = `Reunião ${n}`;
    if (nomes.has(nome.toLowerCase())) continue;
    try {
      return await banco.criarReuniao({ id, evento_id, nome, marcos });
    } catch (e) {
      if (!banco.repetido(e)) throw e; // outra pessoa acabou de usar este nome: tenta o próximo
    }
  }
}

let abrindo = false;
async function comecar(evento_id, arquivo = null) {
  if (abrindo) return;
  if (ativa) {
    avisar(fase === 'terminando' ? 'Ainda estou terminando de transcrever a reunião anterior. Espere só um pouco.' : 'Já existe uma gravação em andamento. Encerre ela antes de começar outra.');
    return;
  }
  abrindo = true;
  avisar();
  try {
    evento_id ??= pastaAtual ?? reunioes[0]?.evento_id ?? eventos[0]?.id ?? (await pedirPasta())?.id;
    if (!evento_id) return;
    let transcrever;
    if (arquivo) {
      try {
        transcrever = await gravador.comArquivo(arquivo);
      } catch {
        avisar('Não consegui abrir esse arquivo. Tente um MP3, M4A ou WAV.');
        return;
      }
    }
    // O microfone vem antes da nota: assim nada do começo se perde e, se ele falhar, não sobra nota vazia.
    const r = { id: crypto.randomUUID(), evento_id, dono: eu.id, nomes: {}, duracao: 0, marcos: [], falas: [], anotacoes: [], tarefas: [], noMicrofone: !arquivo };
    ativa = r;
    Object.assign(andamento, { atraso: '', acertos: 0, palavras: 0 });
    fase = arquivo ? 'terminando' : 'gravando';
    if (!arquivo) {
      try {
        await gravador.comMicrofone();
      } catch (e) {
        ativa = null;
        gravador.cancelar();
        avisar(e.name === 'NotAllowedError' ? 'O navegador bloqueou o microfone. Libere no cadeado ao lado do endereço e tente de novo.' : `Não consegui abrir o microfone: ${e.message}`);
        return;
      }
    }
    r.marcos = [{ audio: 0, relogio: Date.now() }];
    try {
      const { nomes, duracao, marcos, ...linha } = await criarReuniao(r);
      Object.assign(r, linha);
    } catch {
      ativa = null;
      gravador.cancelar();
      avisar('Não consegui criar a reunião. Confira a internet e tente de novo.');
      return;
    }
    transcrever?.();
    reunioes.unshift(r);
    if (!arquivo) darSinal(r);
    irPara(r);
  } finally {
    abrindo = false;
  }
}
const novaAnotacao = (evento_id) => comecar(evento_id);
$('nova').addEventListener('click', () => comecar());
$('arquivo').addEventListener('change', () => {
  const [arquivo] = $('arquivo').files;
  $('arquivo').value = '';
  if (arquivo) comecar(undefined, arquivo);
});
$('tentar').addEventListener('click', () => gravador.preparar());
$('voltar-gravacao').addEventListener('click', () => irPara(ativa));
$('pausar').addEventListener('click', () => {
  if (fase === 'gravando') {
    gravador.pausar();
    fase = ativa.estado = 'pausada';
    darSinal(ativa);
  } else {
    ativa.marcos.push({ audio: gravador.segundos, relogio: Date.now() });
    guardarReuniao(ativa, 'marcos');
    gravador.retomar();
    fase = ativa.estado = 'gravando';
    darSinal(ativa);
  }
  mostrarEstado();
});
$('encerrar').addEventListener('click', () => {
  if (aberta === ativa) { encerrarAtiva(); return; }
  if (aberta.falas?.length) aberta.duracao = Math.max(aberta.duracao, aberta.falas.at(-1).inicio);
  fechar(aberta);
  mostrarEstado();
});
window.addEventListener('beforeunload', (e) => { if (ativa || fila?.pendentes || reunioes.some((r) => r.gerando)) e.preventDefault(); });

// ---------- entrar ----------

$('google').addEventListener('click', async () => {
  sessionStorage.setItem('tilibra-destino', location.hash);
  try {
    await banco.entrarComGoogle();
  } catch {
    $('aviso-entrar').textContent = 'Não consegui abrir o login do Google. Confira a internet e tente de novo.';
    $('aviso-entrar').hidden = false;
  }
});
$('sair').addEventListener('click', async () => {
  if (ativa) { avisar('Encerre a gravação antes de sair.'); return; }
  await fila.esvaziar();
  await banco.sair();
});

async function iniciar() {
  // Vários núcleos (ver sw.js). Vem antes do login, porque recarrega a página uma vez.
  if (!self.crossOriginIsolated && 'serviceWorker' in navigator && self.isSecureContext) {
    await navigator.serviceWorker.register('sw.js').catch(() => null);
    if (!sessionStorage.getItem('tilibra-recarregou')) {
      sessionStorage.setItem('tilibra-recarregou', '1');
      await navigator.serviceWorker.ready;
      location.reload();
      return;
    }
  }
  const recusado = new URLSearchParams(location.search).has('error');
  const { usuario, fora } = await banco.quemSou();
  if (!usuario) {
    if (fora || recusado) {
      $('aviso-entrar').textContent = fora ? 'Essa conta não é da EXP. Entre com uma conta @exp.rec.br.' : 'O login não foi concluído. Tente de novo.';
      $('aviso-entrar').hidden = false;
    }
    document.body.dataset.tela = 'entrar';
    return;
  }
  eu = usuario;
  $('eu').textContent = eu.nome;
  banco.aoSair(() => { if (!ativa) location.reload(); });
  // Volta para o link que a pessoa abriu antes do login e tira o código do endereço.
  const destino = sessionStorage.getItem('tilibra-destino');
  sessionStorage.removeItem('tilibra-destino');
  if (location.search || destino) history.replaceState(null, '', location.pathname + (destino ?? location.hash));

  fila = new Fila({ usuario: eu.id, tabelas: ['tilibra_reunioes', 'tilibra_falas', 'tilibra_anotacoes', 'tilibra_tarefas'], enviar: banco.enviar, aoMudar: mostrarSalvo });
  window.addEventListener('online', () => fila.esvaziar());
  await fila.esvaziar();
  try {
    await atualizarListas();
  } catch {
    document.body.dataset.tela = 'inicio';
    avisar('Não consegui carregar as reuniões. Confira a internet e recarregue a página.');
    return;
  }
  seguirEndereco();
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    await atualizarListas().then(() => { mostrarPastas(); if (!aberta) mostrarInicio(); }, () => {});
  });
}
iniciar();
