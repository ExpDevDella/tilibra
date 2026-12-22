// Login, banco, Git e Realtime de mentira para os testes no navegador.
// Guarda tudo na memória e imita as permissões que os testes usam; as de verdade são testadas em test/banco.
export function criarFalso() {
  const EU = '00000000-0000-0000-0000-00000000000a';
  const tabelas = { tilibra_eventos: [], tilibra_reunioes: [], tilibra_falas: [], tilibra_anotacoes: [], tilibra_tarefas: [] };
  const resumos = []; // o que foi pedido à IA
  const git = [];
  const pngs = new Map(); // id da reunião: PNG guardado no Git
  const rede = { foraDoAr: false };
  const participantes = new Set(); // "usuário reunião"
  const conexoes = new Set();
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const quemE = (autorizacao) => JSON.parse(Buffer.from(autorizacao.split('.')[1], 'base64url'));

  const veReuniao = (r, usuario) => !!r && (r.visibilidade === 'equipe' || r.dono === usuario || participantes.has(`${usuario} ${r.id}`));
  const ve = (nome, l, usuario) => nome === 'tilibra_eventos' || veReuniao(nome === 'tilibra_reunioes' ? l : tabelas.tilibra_reunioes.find((r) => r.id === l.reuniao_id), usuario);
  const comSinal = (nome, l) => (nome === 'tilibra_reunioes' ? { ...l, tilibra_sinal_ha: l.estado !== 'encerrada' && l.viva_em ? (Date.now() - Date.parse(l.viva_em)) / 1000 : null } : l);

  function anunciar(tabela, type, linha) {
    for (const c of conexoes) for (const [topico, canal] of c.canais) {
      const ids = canal.pedidos.filter((p) => p.table === tabela && p.filter === `${tabela === 'tilibra_reunioes' ? 'id' : 'reuniao_id'}=eq.${linha.reuniao_id ?? linha.id}`).map((p) => p.id);
      if (ids.length && ve(tabela, linha, canal.usuario)) c.mandar(topico, 'postgres_changes', { ids, data: { type, schema: 'public', table: tabela, commit_timestamp: new Date().toISOString(), columns: [], record: { ...linha }, old_record: {}, errors: null } });
    }
  }

  async function instalar(contexto) {
    // A IA de mentira: um tópico, uma tarefa por comentário e uma para a primeira voz.
    await contexto.route('https://tilibra-resumo.thiago-2dd.workers.dev/**', async (rota) => {
      const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type' };
      if (rota.request().method() === 'OPTIONS') return rota.fulfill({ status: 200, headers });
      if (rede.semResumo) return rota.fulfill({ status: 200, headers, json: { erro: 'cota' } });
      const { falas, comentarios } = rota.request().postDataJSON();
      resumos.push({ falas, comentarios });
      await new Promise((ok) => setTimeout(ok, 500));
      return rota.fulfill({ status: 200, headers, json: {
        resumo: [`A reunião teve ${falas.length} falas sobre o local do evento.`, 'Pessoa 1 vai falar com o fornecedor do ano passado.'],
        comentarios: comentarios.map((c) => ({ texto: c.texto, quem: '', prazo: '', fala: c.fala })),
        falas: [{ texto: 'Falar com o fornecedor do ano passado', quem: 'Pessoa 1', prazo: 'até quinta-feira', fala: 1 }],
      } });
    });
    await contexto.route('https://yhholpjhwvkvmmgewxjz.supabase.co/**', async (rota) => {
      const req = rota.request();
      const url = new URL(req.url());
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
      const responder = (status, corpo) => rota.fulfill({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: corpo === undefined ? '' : JSON.stringify(corpo) });
      if (req.method() === 'OPTIONS') return responder(200, {});
      if (rede.foraDoAr) return rota.abort();
      if (url.pathname === '/functions/v1/tilibra-git') {
        const { reuniao, imagem, baixar } = req.postDataJSON();
        const r = tabelas.tilibra_reunioes.find((x) => x.id === reuniao);
        if (baixar) return pngs.has(r.id) ? rota.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'application/octet-stream' }, body: pngs.get(r.id) }) : responder(404, { erro: 'sem_imagem' });
        if (imagem && r.dono === quemE(req.headers().authorization).sub) {
          pngs.set(r.id, Buffer.from(imagem, 'base64'));
          r.imagem = `x/${r.nome}.png`;
          anunciar('tilibra_reunioes', 'UPDATE', r);
        }
        git.push({ nome: r.nome, estado: r.estado, nomes: r.nomes, falas: tabelas.tilibra_falas.filter((f) => f.reuniao_id === r.id).length });
        return responder(200, { arquivo: `x/${r.nome}.md`, salva_em: new Date().toISOString(), ...(r.imagem && { imagem: r.imagem }) });
      }
      if (!url.pathname.startsWith('/rest/v1/')) return responder(204);
      const { sub: usuario, nome: meuNome } = quemE(req.headers().authorization);
      const nome = url.pathname.split('/').pop();
      if (nome === 'tilibra_entrar') {
        const { reuniao } = req.postDataJSON();
        const existe = tabelas.tilibra_reunioes.some((r) => r.id === reuniao);
        if (existe) participantes.add(`${usuario} ${reuniao}`);
        return responder(200, existe);
      }
      const linhas = tabelas[nome];
      const filtros = [...url.searchParams].filter(([, v]) => /^n?eq\./.test(v)).map(([k, v]) => [k, v.startsWith('eq.'), v.split('.').slice(1).join('.')]);
      const bate = (l) => ve(nome, l, usuario) && filtros.every(([k, igual, v]) => (String(l[k]) === v) === igual);
      const um = req.headers().accept?.includes('pgrst.object');
      const dar = (r) => responder(200, um ? r[0] : r);
      if (req.method() === 'GET') {
        const ordem = nome === 'tilibra_reunioes' ? (a, b) => Date.parse(b.criada_em) - Date.parse(a.criada_em) : (a, b) => (a.inicio ?? a.ordem ?? 0) - (b.inicio ?? b.ordem ?? 0);
        return dar(linhas.filter(bate).sort(ordem).slice(Number(url.searchParams.get('offset') ?? 0)).slice(0, 1000).map((l) => comSinal(nome, l)));
      }
      const agora = new Date().toISOString();
      if (req.method() === 'PATCH') {
        const mudanca = req.postDataJSON();
        return dar(linhas.filter((l) => bate(l) && (nome === 'tilibra_tarefas' || l.dono === usuario)).map((l) => {
          Object.assign(l, mudanca, 'duracao' in mudanca && l.estado !== 'encerrada' && { viva_em: agora });
          anunciar(nome, 'UPDATE', l);
          return l;
        }));
      }
      return dar([req.postDataJSON()].flat().map((l) => {
        const velha = linhas.find((x) => x.id === l.id);
        if (velha && nome === 'tilibra_tarefas') return velha;
        if (velha) { Object.assign(velha, l); anunciar(nome, 'UPDATE', velha); return velha; }
        const nova = { id: crypto.randomUUID(), ...l };
        if (nome === 'tilibra_reunioes') Object.assign(nova, { dono: usuario, dono_nome: meuNome, estado: 'gravando', visibilidade: 'equipe', viva_em: null, nomes: {}, resumo: null, imagem: null, duracao: 0, criada_em: agora, arquivo: null, salva_em: null });
        if (nome === 'tilibra_anotacoes') Object.assign(nova, { autor: usuario, autor_nome: meuNome });
        if (nome === 'tilibra_tarefas') Object.assign(nova, { feita: false, apagada: false });
        linhas.push(nova);
        anunciar(nome, 'INSERT', nova);
        return nova;
      }));
    });

    // Realtime: o mínimo do protocolo Phoenix que o supabase-js usa.
    await contexto.routeWebSocket(/supabase\.co\/realtime/, (ws) => {
      const c = { canais: new Map(), mandar: (topico, evento, payload, ref = null, entrada = null) => ws.send(JSON.stringify([entrada, ref, topico, evento, payload])) };
      if (rede.semAoVivo) { ws.close(); return; }
      conexoes.add(c);
      const presentes = (topico) => [...conexoes].map((x) => x.canais.get(topico)).filter((x) => x?.meta);
      const todosDo = (topico, evento, payload) => { for (const x of conexoes) if (x.canais.has(topico)) x.mandar(topico, evento, payload); };
      const sair = (topico) => {
        const canal = c.canais.get(topico);
        c.canais.delete(topico);
        if (canal?.meta) todosDo(topico, 'presence_diff', { joins: {}, leaves: { [canal.usuario]: { metas: [canal.meta] } } });
      };
      ws.onMessage((texto) => {
        const [entrada, ref, topico, evento, dados] = JSON.parse(texto);
        const ok = (response = {}, status = 'ok') => c.mandar(topico, 'phx_reply', { status, response }, ref, entrada);
        if (evento === 'phx_join') {
          const usuario = quemE(dados.access_token).sub;
          if (!dados.config.private || !veReuniao(tabelas.tilibra_reunioes.find((r) => `realtime:tilibra:${r.id}` === topico), usuario)) { ok({ reason: 'Unauthorized' }, 'error'); return; }
          const pedidos = dados.config.postgres_changes.map((p, i) => ({ ...p, id: i + 1 }));
          c.canais.set(topico, { usuario, pedidos });
          ok({ postgres_changes: pedidos });
          c.mandar(topico, 'presence_state', Object.fromEntries(presentes(topico).map((x) => [x.usuario, { metas: [x.meta] }])));
        } else if (evento === 'presence' && dados.event === 'track') {
          const canal = c.canais.get(topico);
          canal.meta = { phx_ref: crypto.randomUUID(), ...dados.payload };
          ok();
          todosDo(topico, 'presence_diff', { joins: { [canal.usuario]: { metas: [canal.meta] } }, leaves: {} });
        } else {
          if (evento === 'phx_leave') sair(topico);
          ok();
        }
      });
      ws.onClose(() => { for (const t of [...c.canais.keys()]) sair(t); conexoes.delete(c); });
    });
  }

  /** O que o supabase-js guarda no navegador depois do login. */
  const sessao = (id, nome, email = `${nome.toLowerCase()}@exp.rec.br`) => {
    const exp = Math.floor(Date.now() / 1000) + 86400;
    return JSON.stringify({ access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: id, exp, email, nome })}.x`, refresh_token: 'x', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: { id, email, user_metadata: { full_name: nome }, app_metadata: {} } });
  };
  return { EU, tabelas, git, pngs, rede, resumos, instalar, sessao };
}
