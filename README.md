# Tilibra

Anotação de reuniões: ouve, transcreve, separa quem falou e marca a hora de cada frase.

A transcrição roda no navegador: não há serviço pago, e o áudio não sai do computador de quem grava nem é guardado. O texto fica no Supabase da EXP e, em `.md`, no repositório privado `tilibra-notas`. Ao encerrar, o texto (nunca o áudio) passa pela IA da Cloudflare para gerar o resumo.

Prontas: voz, login com pastas e notas, comentários presos a cada fala reunião compartilhada ao vivo e resumo com checklists. Falta terminar o celular.

## Usar

1. Entre com a conta Google @exp.rec.br, no Chrome do computador.
2. Crie uma pasta para o evento e clique em **Nova anotação**. A gravação começa na hora; no primeiro uso, o navegador baixa cerca de 700 MB antes de mostrar o texto.
3. Clique em **Encerrar**. A página revisa as vozes, salva a nota e escreve o resumo com dois checklists: o que fazer pelos comentários e o que fazer pela transcrição. Quem tem a reunião aberta marca as tarefas; quem gravou pode clicar em **Gerar de novo**. Troque "Pessoa 1" pelo nome (vozes com o mesmo nome viram uma pessoa só) e clique no título para renomear.
4. Para comentar, escreva no painel **Anotar** e aperte Enter ou **Enviar**. O comentário vai para a última fala, ou para a que você escolher em **Comentar**.
5. Em **Convidar**, mande o link por QR code, WhatsApp ou copiando. Quem abre acompanha as falas ao vivo e comenta no próprio computador. Com **Só quem tem o link**, a reunião não aparece para o resto da equipe.

## Desenvolver

```
npm install
npm start        # http://localhost:5600
npm test
test/banco/testar.sh   # permissões do banco, num PostgreSQL descartável
npm run vendor         # depois de mudar site/nota.js ou atualizar bibliotecas
```

Para não baixar os modelos grandes da internet, coloque `encoder.int8.onnx`, `decoder.int8.onnx` e `joiner.int8.onnx` em `grande/` (fora do Git).

`ferramentas/navegador.mjs arquivo` e `ferramentas/navegador.mjs microfone` testam a página inteira num Chrome, com a reunião sintética de `test/` e um login e um banco de mentira. `ferramentas/compartilhada.mjs` testa duas pessoas na mesma reunião. `ferramentas/celular.mjs` testa a tela de gravação num celular simulado. Precisam do Playwright (`PLAYWRIGHT=caminho/index.mjs`).

## Como funciona

| Passo | Modelo | Arquivo |
|---|---|---|
| Achar onde há fala | Silero VAD | `site/motor/escuta.js` |
| Transcrever | Parakeet TDT 0.6b v3 | `site/motor/transcritor.js` |
| Achar a troca de pessoa | pyannote segmentation 3.0 | `site/motor/vozes.js` |
| Reconhecer a voz | WeSpeaker ResNet34-LM | `site/motor/vozes.js` |

O "acerto estimado" no card do topo é a confiança média que o próprio Parakeet dá a cada palavra. Não é uma medida contra o que foi dito de verdade.

Os modelos rodam um de cada vez (`umPorVez` em `trabalhador.js`): dois ao mesmo tempo dão erro de memória e perdem falas.

O `sw.js` acrescenta os cabeçalhos que liberam o uso de vários núcleos do processador, porque o GitHub Pages não permite configurá-los.

## Resumo

Ao encerrar, o resumo também vira um PNG, guardado no repositório de notas ao lado do `.md`. Toda reunião com resumo mostra o link para baixar esse arquivo; como o repositório é privado, quem o entrega é a função `tilibra-git`, só para quem pode ver a reunião. A cópia do Git é refeita quando quem gravou muda algo.

O botão **Imagem** mostra o resumo e os dois checklists em uma página de 1080 × 1920, para baixar ou compartilhar (`site/imagem.js`, no desenho da imagem da lista de frete do Backstage). A letra diminui até caber; se nem assim couber, a imagem diz quantos itens ficaram de fora.

`worker/resumo` é um Worker da Cloudflare (`tilibra-resumo`) na mesma conta do Backstage. Só atende quem tem login do Google da EXP, não guarda nem registra o texto, e usa o modelo Gemma 4 26B do Workers AI, sem chave nenhuma. No plano grátis são 10.000 neurons por dia; quando acabam, o pedido falha sem cobrar e a página avisa. Pela [política da Cloudflare](https://developers.cloudflare.com/workers-ai/platform/data-usage/), o texto não é guardado nem usado em treino.

O resumo usa os nomes que as vozes têm ao encerrar. Onde ficou "Pessoa 2", a tela e o `.md` mostram o nome dado depois.

O visual segue o Backstage (`app/css/tokens.css`, tema Roxo). A logo do Backstage é sempre a imagem de `site/marca/`, nunca texto.

## Dados

- `supabase/migrations/`: tabelas `tilibra_*`, no mesmo Supabase do Backstage. Quem entra com o Google da EXP lê tudo, menos as reuniões marcadas "só quem tem o link", que exigem abrir o link uma vez (`tilibra_participantes`); só quem gravou muda a reunião. Todos podem anotar, e cada um só apaga as próprias anotações. As tarefas (`tilibra_tarefas`) nascem de quem gravou, e quem vê a reunião marca ou tira. `supabase/desfazer_tilibra.sql` remove tudo.
- `site/fila.js`: o que ainda não chegou ao banco fica guardado no aparelho e é reenviado.
- Ao vivo: as falas e os comentários chegam pelo Realtime do Supabase, num canal por reunião. Sem ele, a página busca as novidades a cada 15 segundos. Quem grava dá sinal a cada 30 segundos; sem sinal por 2 minutos, a reunião aparece como interrompida.
- `supabase/functions/tilibra-git`: grava o `.md` e o PNG do resumo no Git e entrega o PNG. Usa o segredo `TILIBRA_GITHUB_TOKEN`, uma chave do GitHub que só acessa `tilibra-notas` (*Contents: Read and write*). A chave fica só no Supabase, nunca neste repositório.
- No Supabase, em *Authentication > URL Configuration*, o endereço `https://expdevdella.github.io/tilibra/` precisa estar em *Redirect URLs*.

## Publicação

O que entra na `main` é testado e publicado no GitHub Pages por `.github/workflows/site.yml`. Em *Settings > Pages*, a origem precisa ser **GitHub Actions**.

Licenças de terceiros: [site/LICENCAS.md](site/LICENCAS.md).
