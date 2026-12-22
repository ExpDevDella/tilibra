// Resumo da reunião em uma imagem só, de 1080 × 1920, no mesmo desenho da imagem da lista de frete do Backstage.
// É desenhada em canvas, e não a partir do HTML, para sair igual em qualquer celular.
import { comNomes, LISTAS, quemEPrazo } from './nota.js';

export const LARGURA = 1080;
export const ALTURA = 1920;
const X = 84;
const UTIL = LARGURA - 2 * X;
const COR = { fundo: '#121016', texto: '#f3f3f3', suave: '#b3adbd', apagado: '#8d8698', linha: '#352f40', laranja: '#f1613a' };
const TITULO = '"Barlow Condensed"';
const MONO = '"JetBrains Mono"';

/** Quebra o texto em linhas que cabem na largura. Uma palavra maior que a linha é partida. */
export function quebrar(medir, texto, largura) {
  const linhas = [];
  let linha = '';
  for (let palavra of texto.split(/\s+/).filter(Boolean)) {
    const junto = linha ? `${linha} ${palavra}` : palavra;
    if (medir(junto) <= largura) { linha = junto; continue; }
    if (linha) linhas.push(linha);
    while (medir(palavra) > largura && palavra.length > 1) {
      let n = palavra.length - 1;
      while (n > 1 && medir(palavra.slice(0, n)) > largura) n--;
      linhas.push(palavra.slice(0, n));
      palavra = palavra.slice(n);
    }
    linha = palavra;
  }
  if (linha) linhas.push(linha);
  return linhas;
}

/**
 * Escolhe o maior tamanho de letra em que tudo cabe. Se nem no menor couber, tira o fim da lista mais alta
 * e deixa em `fora` quantos ficaram. montar(tamanho, secoes) devolve as seções medidas, cada uma com altura.
 */
export function caber(secoes, montar, altura, { maior = 38, menor = 25 } = {}) {
  const total = (m) => m.reduce((s, x) => s + x.altura, 0);
  for (let t = maior; t >= menor; t--) {
    const m = montar(t, secoes);
    if (total(m) <= altura) return { tamanho: t, secoes: m, altura: total(m) };
  }
  const corte = secoes.map((s) => ({ ...s, itens: [...s.itens], fora: 0 }));
  for (;;) {
    const m = montar(menor, corte);
    const alta = corte.filter((s) => s.itens.length > 1).sort((a, b) => m[corte.indexOf(b)].altura - m[corte.indexOf(a)].altura)[0];
    if (total(m) <= altura || !alta) return { tamanho: menor, secoes: m, altura: total(m) };
    alta.itens.pop();
    alta.fora++;
  }
}

/** O que vai na imagem, já com os nomes dados às vozes. */
export function secoesDoResumo({ resumo, tarefas, nomes }) {
  return [
    { titulo: 'Resumo', contagem: '', itens: resumo.map((t) => ({ texto: comNomes(t, nomes) })), fora: 0 },
    ...LISTAS.map(([origem, titulo]) => {
      const itens = tarefas.filter((t) => t.origem === origem);
      return {
        titulo, caixas: true, fora: 0,
        contagem: itens.length ? `${itens.filter((t) => t.feita).length} de ${itens.length}` : '',
        itens: itens.length ? itens.map((t) => ({ texto: comNomes(t.texto, nomes), detalhe: quemEPrazo(t, nomes), feita: !!t.feita })) : [{ texto: 'Nada a fazer.', vazio: true }],
      };
    }),
  ];
}

const imagem = (src) => new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => erro(new Error(src)); i.src = src; });

function escrever(ctx, s, x, y, fonte, cor, { espaco = 0, alinhar = 'left' } = {}) {
  ctx.font = fonte;
  ctx.fillStyle = cor;
  const letras = [...s];
  const w = ctx.measureText(s).width + espaco * Math.max(0, letras.length - 1);
  let cx = alinhar === 'right' ? x - w : x;
  if (!espaco) ctx.fillText(s, cx, y);
  else for (const c of letras) { ctx.fillText(c, cx, y); cx += ctx.measureText(c).width + espaco; }
  return w;
}

/** Maior tamanho, até o pedido, em que o texto cabe na largura; no menor, corta com reticências. */
function ajustar(ctx, texto, fonte, tamanho, largura, menor) {
  let t = tamanho;
  const cabe = (s) => { ctx.font = fonte(t); return ctx.measureText(s).width <= largura; };
  while (!cabe(texto) && t > menor) t--;
  let s = texto;
  while (!cabe(s) && s.length > 2) s = `${s.slice(0, -2).trimEnd()}…`;
  return [s, t];
}

/** Fita com as pontas rasgadas. */
function fita(ctx, { x, y, w, h, giro, cor, semente }, dentro) {
  let s = semente;
  const acaso = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const n = 9;
  const pontos = [];
  for (let i = 0; i <= n; i++) pontos.push([w * (((i % 2 ? 1.2 : 0) + acaso() * 1.1) / 100), (h * i) / n]);
  for (let i = n; i >= 0; i--) pontos.push([w * ((100 - (i % 2 ? 1.2 : 0) - acaso() * 1.1) / 100), (h * i) / n]);
  const forma = new Path2D(`M${pontos.map((p) => p.join(' ')).join('L')}Z`);
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate((giro * Math.PI) / 180);
  ctx.translate(-w / 2, -h / 2);
  ctx.save();
  ctx.translate(3, 5);
  ctx.fillStyle = 'rgb(0 0 0 / .4)';
  ctx.fill(forma);
  ctx.restore();
  ctx.fillStyle = cor;
  ctx.fill(forma);
  dentro();
  ctx.restore();
}

function brilho(ctx, cx, cy, rx, ry, cor) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, cor);
  g.addColorStop(0.7, 'rgb(0 0 0 / 0)');
  ctx.fillStyle = g;
  ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
  ctx.restore();
}

/** dados: { evento, reuniao, quando, resumo, tarefas, nomes }. */
export async function desenharResumo(canvas, dados) {
  const [logo, exp] = await Promise.all([imagem('marca/backstage.svg'), imagem('marca/exp.png'),
    ...[`800 40px ${TITULO}`, `600 40px ${TITULO}`, `500 20px ${MONO}`, `700 20px ${MONO}`, '500 30px Inter'].map((f) => document.fonts.load(f))]);
  canvas.width = LARGURA;
  canvas.height = ALTURA;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, ALTURA);
  brilho(ctx, LARGURA * 0.18, ALTURA * -0.04, 900, 620, 'rgb(107 62 146 / .42)');
  brilho(ctx, LARGURA * 1.1, ALTURA * 1.04, 760, 520, 'rgb(241 97 58 / .16)');

  // Tilibra por Backstage
  let y = 84;
  const tw = escrever(ctx, 'TILIBRA', X, y + 82, `800 112px ${TITULO}`, COR.texto, { espaco: 2 });
  escrever(ctx, 'por', X + tw + 28, y + 78, '500 30px Inter', COR.suave);
  const lw = LARGURA - X - (X + tw + 92);
  const lh = (lw * 348) / 1692;
  ctx.drawImage(logo, LARGURA - X - lw, y + 84 - lh, lw, lh);
  y += 126;

  // fita, evento, reunião e data
  const fw = 306;
  const fh = 96;
  fita(ctx, { x: X, y, w: fw, h: fh, giro: -2, cor: COR.laranja, semente: 7 }, () => escrever(ctx, 'RESUMO', 48, 75, `800 76px ${TITULO}`, COR.fundo, { espaco: 1 }));
  const lado = X + fw + 36;
  const [evento, te] = ajustar(ctx, dados.evento.toUpperCase(), (t) => `700 ${t}px ${MONO}`, 24, LARGURA - X - lado, 18);
  escrever(ctx, evento, lado, y + 17, `700 ${te}px ${MONO}`, COR.laranja);
  const [nome, tn] = ajustar(ctx, dados.reuniao.toUpperCase(), (t) => `800 ${t}px ${TITULO}`, 48, LARGURA - X - lado, 32);
  escrever(ctx, nome, lado, y + 69, `800 ${tn}px ${TITULO}`, COR.texto);
  escrever(ctx, dados.quando, lado, y + 101, `500 21px ${MONO}`, COR.suave);
  y += fh + 46;

  // resumo e checklists, no maior tamanho que couber
  const fimDaLista = ALTURA - 178;
  const fonteDe = (t) => `500 ${t}px Inter`;
  const montar = (t, secoes) => secoes.map((s) => {
    const recuo = s.caixas ? t * 1.9 : t * 1.05;
    const itens = s.itens.map((i) => {
      ctx.font = fonteDe(t);
      const linhas = quebrar((x) => ctx.measureText(x).width, i.texto, UTIL - recuo);
      ctx.font = `500 ${t * 0.72}px ${MONO}`;
      const detalhes = i.detalhe ? quebrar((x) => ctx.measureText(x).width, i.detalhe, UTIL - recuo) : [];
      return { ...i, linhas, detalhes, altura: linhas.length * t * 1.34 + detalhes.length * t * 1.08 + t * 0.5 };
    });
    return { ...s, recuo, itens, altura: t * 2.3 + itens.reduce((n, i) => n + i.altura, 0) + (s.fora ? t * 1.5 : 0) + t * 0.6 };
  });
  const { tamanho: t, secoes, altura } = caber(secoesDoResumo(dados), montar, fimDaLista - y);
  // O que sobra vira respiro entre as seções.
  const respiro = Math.min(56, Math.max(0, fimDaLista - y - altura) / secoes.length);
  for (const s of secoes) {
    const tr = Math.max(20, t * 0.74);
    ctx.save();
    ctx.translate(X + 8, y + tr * 0.62);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = COR.laranja;
    ctx.fillRect(-8, -8, 16, 16);
    ctx.restore();
    const base = y + tr;
    const w = escrever(ctx, s.titulo.toUpperCase(), X + 34, base, `700 ${tr}px ${MONO}`, COR.laranja, { espaco: tr * 0.08 });
    const c = s.contagem ? escrever(ctx, s.contagem.toUpperCase(), LARGURA - X, base, `700 ${tr}px ${MONO}`, COR.apagado, { espaco: tr * 0.08, alinhar: 'right' }) + 18 : 0;
    ctx.fillStyle = COR.linha;
    ctx.fillRect(X + 34 + w + 18, y + tr * 0.62, Math.max(0, UTIL - 34 - w - 18 - c), 2);
    let ly = y + t * 2.3;
    for (const i of s.itens) {
      const primeira = ly + t * 0.36;
      if (i.vazio) { /* sem marca */ } else if (s.caixas) {
        const q = t * 1.05;
        const qy = primeira - t * 0.36 - q / 2;
        ctx.beginPath();
        ctx.roundRect(X + 2, qy, q, q, 7);
        ctx.fillStyle = i.feita ? COR.laranja : 'rgb(255 255 255 / .03)';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = i.feita ? COR.laranja : COR.apagado;
        ctx.stroke();
        if (i.feita) {
          ctx.beginPath();
          ctx.moveTo(X + 2 + q * 0.24, qy + q * 0.52);
          ctx.lineTo(X + 2 + q * 0.43, qy + q * 0.72);
          ctx.lineTo(X + 2 + q * 0.78, qy + q * 0.28);
          ctx.lineWidth = q * 0.13;
          ctx.strokeStyle = COR.fundo;
          ctx.stroke();
        }
      } else {
        ctx.beginPath();
        ctx.arc(X + 8, primeira - t * 0.36, t * 0.15, 0, Math.PI * 2);
        ctx.fillStyle = COR.laranja;
        ctx.fill();
      }
      const tx = i.vazio ? X : X + s.recuo;
      i.linhas.forEach((l, n) => escrever(ctx, l, tx, primeira + n * t * 1.34, fonteDe(t), i.vazio || i.feita ? COR.suave : COR.texto));
      const dy = primeira + (i.linhas.length - 1) * t * 1.34;
      i.detalhes.forEach((l, n) => escrever(ctx, l, tx, dy + (n + 1) * t * 1.08, `500 ${t * 0.72}px ${MONO}`, COR.apagado));
      ly += i.altura;
    }
    if (s.fora) escrever(ctx, `+ ${s.fora} no Tilibra`, X + s.recuo, ly + t * 0.36, `700 ${t * 0.8}px ${MONO}`, COR.laranja);
    y += s.altura + respiro;
  }

  // rodapé
  const meio = ALTURA - 100;
  escrever(ctx, 'DO CHECK AO EVENTO.', X, meio - 2, `800 34px ${TITULO}`, COR.suave, { espaco: 2.4 });
  escrever(ctx, 'RESUMO FEITO POR IA. CONFIRA ANTES DE USAR.', X, meio + 28, `500 17px ${MONO}`, COR.apagado);
  const ew = 190;
  const eh = (ew * exp.naturalHeight) / exp.naturalWidth;
  fita(ctx, { x: LARGURA - X - ew - 64, y: meio - (eh + 34) / 2, w: ew + 64, h: eh + 34, giro: -2.5, cor: '#f2efe9', semente: 11 }, () => ctx.drawImage(exp, 32, 17, ew, eh));
}
