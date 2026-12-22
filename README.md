# Tilibra

Anotação de reuniões: ouve, transcreve, separa quem falou e marca a hora de cada frase.

Esta é a **etapa 1**, uma página de teste de voz. Tudo roda no navegador: não há servidor de transcrição nem serviço pago, e o áudio não sai do computador.

## Usar

1. Abra a página no Chrome do computador e clique em **Baixar e preparar**. No primeiro uso são cerca de 700 MB.
2. Clique em **Começar a gravar** e converse.
3. Clique em **Encerrar**. A página revisa as vozes; troque "Pessoa 1" pelo nome e baixe o `.md`.

## Desenvolver

```
npm install
npm start        # http://localhost:5600
npm test
```

Para não baixar os modelos grandes da internet, coloque `encoder.int8.onnx`, `decoder.int8.onnx` e `joiner.int8.onnx` em `grande/` (fora do Git).

`ferramentas/navegador.mjs arquivo` e `ferramentas/navegador.mjs microfone` testam a página inteira num Chrome, com a reunião sintética de `test/`. Precisam do Playwright (`PLAYWRIGHT=caminho/index.mjs`).

## Como funciona

| Passo | Modelo | Arquivo |
|---|---|---|
| Achar onde há fala | Silero VAD | `site/motor/escuta.js` |
| Transcrever | Parakeet TDT 0.6b v3 | `site/motor/transcritor.js` |
| Achar a troca de pessoa | pyannote segmentation 3.0 | `site/motor/vozes.js` |
| Reconhecer a voz | WeSpeaker ResNet34-LM | `site/motor/vozes.js` |

Os modelos rodam um de cada vez (`umPorVez` em `trabalhador.js`): dois ao mesmo tempo dão erro de memória e perdem falas.

O `sw.js` acrescenta os cabeçalhos que liberam o uso de vários núcleos do processador, porque o GitHub Pages não permite configurá-los.

## Publicação

O que entra na `main` é testado e publicado no GitHub Pages por `.github/workflows/site.yml`. Em *Settings > Pages*, a origem precisa ser **GitHub Actions**.

Licenças de terceiros: [site/LICENCAS.md](site/LICENCAS.md).
