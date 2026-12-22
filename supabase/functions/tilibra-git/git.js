// Cria, atualiza e renomeia arquivos num repositório pela API do GitHub.
const base64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};

/** Código que o Git dá a este conteúdo. Igual ao que já está lá: não precisa gravar de novo. */
export async function codigoDoGit(bytes) {
  const topo = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const tudo = new Uint8Array(topo.length + bytes.length);
  tudo.set(topo);
  tudo.set(bytes, topo.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', tudo))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function gravar({ repositorio, token, caminho, anterior, texto, buscar = fetch }) {
  const pedir = async (arquivo, opcoes = {}) => {
    const r = await buscar(`https://api.github.com/repos/${repositorio}/contents/${arquivo.split('/').map(encodeURIComponent).join('/')}`, {
      ...opcoes,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'tilibra' },
    });
    const corpo = await r.json().catch(() => ({}));
    return { status: r.status, ok: r.ok, corpo };
  };
  const falha = (r) => new Error(`GitHub respondeu ${r.status}: ${r.corpo.message ?? ''}`);
  const codigoAtual = async (arquivo) => {
    const r = await pedir(arquivo);
    if (r.status === 404) return null;
    if (!r.ok) throw falha(r);
    return r.corpo.sha;
  };
  // Outra gravação pode chegar no meio (409 ou 422): lê o código novo e tenta de novo.
  const insistir = async (tentar) => {
    for (let vez = 1; ; vez++) {
      const r = await tentar();
      if (!r || r.ok) return;
      if (vez === 4 || ![409, 422].includes(r.status)) throw falha(r);
      await new Promise((ok) => setTimeout(ok, 300 * vez));
    }
  };

  const bytes = new TextEncoder().encode(texto);
  const novo = await codigoDoGit(bytes);
  await insistir(async () => {
    const sha = await codigoAtual(caminho);
    if (sha === novo) return null;
    return pedir(caminho, { method: 'PUT', body: JSON.stringify({ message: `${sha ? 'Atualiza' : 'Cria'} ${caminho}`, content: base64(bytes), ...(sha && { sha }) }) });
  });
  // Mudou de nome: o arquivo antigo só sai depois que o novo está salvo.
  if (anterior && anterior !== caminho) {
    await insistir(async () => {
      const sha = await codigoAtual(anterior);
      return sha && pedir(anterior, { method: 'DELETE', body: JSON.stringify({ message: `Renomeia ${anterior} para ${caminho}`, sha }) });
    });
  }
}
