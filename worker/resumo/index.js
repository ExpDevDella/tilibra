// Gera o resumo e as tarefas de uma reunião com a IA da Cloudflare (Workers AI).
// Só atende quem tem login do Google da EXP. Nada é guardado nem escrito em registro: o texto entra, a ata sai.
import { lerReuniao, lerResposta, MODELO, montarPedido } from './pedido.js';

const SUPABASE_URL = 'https://yhholpjhwvkvmmgewxjz.supabase.co';
const SUPABASE_CHAVE = 'sb_publishable_a5fwKvg8Q5PNdx-JGrSSYA_yJkb-INQ'; // pública, a mesma do site
const ORIGENS = ['https://expdevdella.github.io', 'http://localhost:5600'];

async function daExp(autorizacao) {
  if (!autorizacao) return false;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: autorizacao, apikey: SUPABASE_CHAVE } });
  if (!r.ok) return false;
  const { email = '', app_metadata: m } = await r.json();
  return email.toLowerCase().endsWith('@exp.rec.br') && !!m?.providers?.includes('google');
}

export default {
  async fetch(req, env) {
    const origem = req.headers.get('Origin') ?? '';
    const cabecalhos = {
      'Access-Control-Allow-Origin': ORIGENS.includes(origem) ? origem : ORIGENS[0],
      'Access-Control-Allow-Headers': 'authorization, content-type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
      'Content-Type': 'application/json',
    };
    const responder = (status, corpo) => new Response(JSON.stringify(corpo), { status, headers: cabecalhos });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cabecalhos });
    if (req.method !== 'POST') return responder(405, { erro: 'metodo' });
    try {
      if (!(await daExp(req.headers.get('Authorization')))) return responder(401, { erro: 'sem_login' });
      const reuniao = lerReuniao(await req.json().catch(() => null));
      if (!reuniao) return responder(400, { erro: 'pedido' });
      for (let tentativa = 1; ; tentativa++) {
        const resposta = await env.AI.run(MODELO, montarPedido(reuniao));
        try {
          return responder(200, lerResposta(resposta, reuniao));
        } catch (e) {
          if (tentativa === 2) throw e;
        }
      }
    } catch (e) {
      // 3036: acabou a cota grátis do dia, que volta às 21h de Brasília.
      const cota = /\b3036\b|daily free allocation/i.test(`${e?.message}`);
      console.error(cota ? 'cota' : e?.name);
      return responder(cota ? 429 : 502, { erro: cota ? 'cota' : 'falhou' });
    }
  },
};
