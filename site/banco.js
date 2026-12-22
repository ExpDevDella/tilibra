// Login e dados no Supabase.
import { createClient } from './vendor/supabase.mjs';
import { DOMINIO, RESUMO_URL, SUPABASE_CHAVE, SUPABASE_URL } from './config.js';

const supabase = createClient(SUPABASE_URL, SUPABASE_CHAVE, { auth: { flowType: 'pkce', storageKey: 'tilibra-sessao' } });

const aqui = () => location.origin + location.pathname;
const certo = ({ data, error }) => { if (error) throw error; return data; };

export async function entrarComGoogle() {
  certo(await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: aqui(), queryParams: { hd: DOMINIO, prompt: 'select_account' } } }));
}
export const sair = () => supabase.auth.signOut({ scope: 'local' });
export const aoSair = (fn) => supabase.auth.onAuthStateChange((evento) => { if (evento === 'SIGNED_OUT') fn(); });

/** { usuario } com login válido; { fora: true } para conta de outro domínio; {} sem login. */
export async function quemSou() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return {};
  const { id, email = '', user_metadata: m = {} } = session.user;
  if (!email.toLowerCase().endsWith(`@${DOMINIO}`)) {
    await sair();
    return { fora: true };
  }
  return { usuario: { id, nome: m.full_name || email.split('@')[0] } };
}

/** O Supabase devolve no máximo 1000 linhas por vez. */
async function todas(consulta) {
  const linhas = [];
  for (;;) {
    const parte = certo(await consulta().range(linhas.length, linhas.length + 999));
    linhas.push(...parte);
    if (parte.length < 1000) return linhas;
  }
}

export const listarEventos = () => todas(() => supabase.from('tilibra_eventos').select('id, nome').order('nome').order('id'));
export const listarReunioes = () => todas(() => supabase.from('tilibra_reunioes').select('*, tilibra_sinal_ha').order('criada_em', { ascending: false }).order('id'));
export const listarFalas = (reuniao) => todas(() => supabase.from('tilibra_falas').select('id, inicio, texto, pessoa, corrigida').eq('reuniao_id', reuniao).order('inicio').order('id'));
export const listarAnotacoes = (reuniao) => todas(() => supabase.from('tilibra_anotacoes').select('id, fala_id, autor, autor_nome, texto, criada_em, apagada').eq('reuniao_id', reuniao).order('criada_em').order('id'));
export const listarTarefas = (reuniao) => todas(() => supabase.from('tilibra_tarefas').select('*').eq('reuniao_id', reuniao).order('ordem').order('id'));

export const repetido = (e) => e?.code === '23505';
export const criarEvento = async (nome) => certo(await supabase.from('tilibra_eventos').insert({ nome }).select('id, nome').single());
export const criarReuniao = async (linha) => certo(await supabase.from('tilibra_reunioes').insert(linha).select('*').single());
export const renomearReuniao = async (id, nome) => certo(await supabase.from('tilibra_reunioes').update({ nome }).eq('id', id).select('id').single());

/** As reuniões que ainda não foram encerradas; tilibra_sinal_ha diz há quantos segundos quem grava deu sinal. */
export const listarAbertas = async () => certo(await supabase.from('tilibra_reunioes').select('*, tilibra_sinal_ha').neq('estado', 'encerrada'));
export const lerReuniao = async (id) => certo(await supabase.from('tilibra_reunioes').select('*, tilibra_sinal_ha').eq('id', id).single());
/** Registra que a pessoa tem o link. Devolve false se a reunião não existe. */
export const entrarNaReuniao = async (reuniao) => certo(await supabase.rpc('tilibra_entrar', { reuniao }));

/**
 * Recebe ao vivo o que muda na reunião e quem está com ela aberta.
 * aoLigar roda a cada conexão, para buscar o que chegou antes dela.
 */
export function acompanhar(reuniao, eu, { aoLigar, aoMudar, aoPresentes }) {
  const canal = supabase.channel(`tilibra:${reuniao}`, { config: { private: true, presence: { key: eu.id } } });
  for (const [table, coluna] of [['tilibra_reunioes', 'id'], ['tilibra_falas', 'reuniao_id'], ['tilibra_anotacoes', 'reuniao_id'], ['tilibra_tarefas', 'reuniao_id']]) {
    canal.on('postgres_changes', { event: '*', schema: 'public', table, filter: `${coluna}=eq.${reuniao}` }, (m) => { if (m.eventType !== 'DELETE') aoMudar(table, m.new); });
  }
  canal.on('presence', { event: 'sync' }, () => aoPresentes(Object.entries(canal.presenceState()).map(([id, [p]]) => ({ id, nome: String(p?.nome ?? '') }))));
  const acompanhante = { ligado: false, sair: () => supabase.removeChannel(canal) };
  supabase.realtime.setAuth().then(() => canal.subscribe((estado) => {
    acompanhante.ligado = estado === 'SUBSCRIBED';
    if (!acompanhante.ligado) return;
    canal.track({ nome: eu.nome });
    aoLigar();
  }));
  return acompanhante;
}

/** Usado pela Fila. */
export async function enviar(tabela, linhas) {
  if (tabela === 'tilibra_tarefas') {
    // O texto entra uma vez só; depois, qualquer pessoa da reunião muda apenas feita e apagada.
    const novas = linhas.filter((l) => l.texto).map(({ feita, apagada, ...l }) => l);
    if (novas.length) certo(await supabase.from(tabela).upsert(novas, { ignoreDuplicates: true }));
    for (const { id, feita, apagada } of linhas) if (feita !== undefined || apagada !== undefined) certo(await supabase.from(tabela).update({ feita, apagada }).eq('id', id));
    return;
  }
  if (tabela !== 'tilibra_reunioes') return certo(await supabase.from(tabela).upsert(linhas));
  for (const { id, ...mudanca } of linhas) certo(await supabase.from(tabela).update(mudanca).eq('id', id).select('id').single());
}

/** Manda o .md para o Git e, se vier, o PNG do resumo em base64. Devolve { salva_em, imagem } ou { erro }. */
export async function salvarNoGit(reuniao, imagem) {
  const { data, error } = await supabase.functions.invoke('tilibra-git', { body: { reuniao, imagem } });
  if (!error) return data;
  return error.context?.json ? error.context.json().catch(() => ({ erro: 'falhou' })) : { erro: 'falhou' };
}

/** O PNG do resumo guardado no Git. O repositório é privado, então quem busca é a função, com o login de quem pede. */
export async function baixarImagem(reuniao) {
  return certo(await supabase.functions.invoke('tilibra-git', { body: { reuniao, baixar: true } }));
}

/** Pede à IA o resumo e as tarefas. Devolve { resumo, comentarios, falas } ou { erro }: "cota" quando acabou o limite grátis do dia. */
export async function resumir(reuniao) {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const r = await fetch(RESUMO_URL, { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(reuniao), signal: AbortSignal.timeout(180000) });
    return await r.json();
  } catch {
    return { erro: 'falhou' };
  }
}
