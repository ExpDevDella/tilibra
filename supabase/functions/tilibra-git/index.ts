// Grava uma reunião em .md no repositório privado de notas, com o PNG do resumo ao lado, e entrega esse PNG.
// Lê com o login de quem chamou (as permissões do banco valem) e qualquer pessoa da EXP pode pedir,
// porque o texto vem sempre do banco. O PNG é desenhado no navegador, então só é aceito de quem gravou.
// Segredo usado: TILIBRA_GITHUB_TOKEN, uma chave que só acessa o repositório de notas.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { baixar, gravar, lerPng } from './git.js';
import { paraMarkdown } from './nota.js';

const REPOSITORIO = 'ExpDevDella/tilibra-notas';
const ORIGENS = ['https://expdevdella.github.io', 'http://localhost:5600'];

Deno.serve(async (req: Request) => {
  const origem = req.headers.get('Origin') ?? '';
  const cabecalhos = {
    'Access-Control-Allow-Origin': ORIGENS.includes(origem) ? origem : ORIGENS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Vary': 'Origin',
    'Content-Type': 'application/json',
  };
  const responder = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: cabecalhos });
  if (req.method === 'OPTIONS') return new Response(null, { headers: cabecalhos });
  if (req.method !== 'POST') return responder(405, { erro: 'metodo' });

  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const autorizacao = req.headers.get('Authorization') ?? '';
    const banco = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: autorizacao } }, auth: { persistSession: false } });
    const { data: { user } } = await banco.auth.getUser(autorizacao.replace(/^Bearer /i, ''));
    if (!user) return responder(401, { erro: 'sem_login' });

    const { reuniao: id, imagem, baixar: querPng } = await req.json().catch(() => ({}));
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return responder(400, { erro: 'pedido' });
    const { data: reuniao, error } = await banco.from('tilibra_reunioes').select('*, evento:tilibra_eventos(nome)').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!reuniao) return responder(404, { erro: 'nao_existe' });

    const token = Deno.env.get('TILIBRA_GITHUB_TOKEN');
    if (!token) return responder(503, { erro: 'sem_chave' });

    if (querPng) {
      const png = reuniao.imagem && await baixar({ repositorio: REPOSITORIO, token, caminho: reuniao.imagem });
      if (!png) return responder(404, { erro: 'sem_imagem' });
      return new Response(png, { headers: { ...cabecalhos, 'Content-Type': 'application/octet-stream' } });
    }

    // O Supabase devolve no máximo 1000 linhas por vez.
    const todas = async (consulta: () => any) => {
      const linhas: any[] = [];
      for (;;) {
        const r = await consulta().range(linhas.length, linhas.length + 999);
        if (r.error) throw r.error;
        linhas.push(...r.data);
        if (r.data.length < 1000) return linhas;
      }
    };
    const [falas, anotacoes, tarefas] = await Promise.all([
      todas(() => banco.from('tilibra_falas').select('id, inicio, texto, pessoa').eq('reuniao_id', id).order('inicio').order('id')),
      todas(() => banco.from('tilibra_anotacoes').select('fala_id, autor_nome, texto').eq('reuniao_id', id).eq('apagada', false).order('criada_em').order('id')),
      todas(() => banco.from('tilibra_tarefas').select('origem, texto, quem, prazo, feita').eq('reuniao_id', id).eq('apagada', false).order('ordem').order('id')),
    ]);

    const caminho = `${reuniao.evento.nome}/${reuniao.nome}.md`;
    const marcos = reuniao.marcos.length ? reuniao.marcos : [{ audio: 0, relogio: Date.parse(reuniao.criada_em) }];
    const texto = paraMarkdown({ evento: reuniao.evento.nome, reuniao: reuniao.nome, falas, marcos, nomes: reuniao.nomes, anotacoes, resumo: reuniao.resumo, tarefas });
    await gravar({ repositorio: REPOSITORIO, token, caminho, anterior: reuniao.arquivo, conteudo: texto });
    const mudanca: Record<string, string> = { arquivo: caminho, salva_em: new Date().toISOString() };
    const png = imagem && reuniao.dono === user.id && reuniao.resumo ? lerPng(imagem) : null;
    if (png) {
      mudanca.imagem = caminho.replace(/\.md$/, '.png');
      await gravar({ repositorio: REPOSITORIO, token, caminho: mudanca.imagem, anterior: reuniao.imagem, conteudo: png });
    }

    const servico = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const r = await servico.from('tilibra_reunioes').update(mudanca).eq('id', id);
    if (r.error) throw r.error;
    return responder(200, mudanca);
  } catch (e) {
    console.error(e);
    return responder(502, { erro: 'falhou' });
  }
});
