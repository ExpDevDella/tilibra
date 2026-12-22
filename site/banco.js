// Login e dados no Supabase.
import { createClient } from './vendor/supabase.mjs';
import { DOMINIO, SUPABASE_CHAVE, SUPABASE_URL } from './config.js';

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
export const listarReunioes = () => todas(() => supabase.from('tilibra_reunioes').select('*').order('criada_em', { ascending: false }).order('id'));
export const listarFalas = (reuniao) => todas(() => supabase.from('tilibra_falas').select('id, inicio, texto, pessoa, corrigida').eq('reuniao_id', reuniao).order('inicio').order('id'));
export const listarAnotacoes = (reuniao) => todas(() => supabase.from('tilibra_anotacoes').select('id, fala_id, autor, autor_nome, texto, criada_em').eq('reuniao_id', reuniao).eq('apagada', false).order('criada_em').order('id'));

export const repetido = (e) => e?.code === '23505';
export const criarEvento = async (nome) => certo(await supabase.from('tilibra_eventos').insert({ nome }).select('id, nome').single());
export const criarReuniao = async (linha) => certo(await supabase.from('tilibra_reunioes').insert(linha).select('*').single());
export const renomearReuniao = async (id, nome) => certo(await supabase.from('tilibra_reunioes').update({ nome }).eq('id', id).select('id').single());

/** Usado pela Fila. */
export async function enviar(tabela, linhas) {
  if (tabela !== 'tilibra_reunioes') return certo(await supabase.from(tabela).upsert(linhas));
  for (const { id, ...mudanca } of linhas) certo(await supabase.from(tabela).update(mudanca).eq('id', id).select('id').single());
}

/** Manda o .md para o Git. Devolve { salva_em } ou { erro }. */
export async function salvarNoGit(reuniao) {
  const { data, error } = await supabase.functions.invoke('tilibra-git', { body: { reuniao } });
  if (!error) return data;
  return error.context?.json ? error.context.json().catch(() => ({ erro: 'falhou' })) : { erro: 'falhou' };
}
