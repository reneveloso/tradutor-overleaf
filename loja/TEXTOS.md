# Publicação na Chrome Web Store

Textos para copiar no [painel do desenvolvedor](https://chrome.google.com/webstore/devconsole). O pacote é gerado por `python loja/empacotar.py`, e as imagens por `python loja/imagens.py`.

## Passo a passo

1. Escolha a conta Google. **O e-mail da conta de desenvolvedor não pode ser trocado depois**, e a verificação em duas etapas precisa estar ativa.
2. No painel, aceite os termos e pague a taxa única de registro.
3. Em **Account**, preencha o nome do editor e verifique o e-mail de contato.
4. **Add new item** e envie o `.zip` da pasta `dist`.
5. Preencha as abas com os textos abaixo.
6. Em **Distribution**, escolha a visibilidade. **Unlisted** permite testar com o link antes de abrir a todos.
7. Confira tudo e clique em **Submit for review**.

## Aba Store listing

**Nome e resumo:** vêm do `manifest.json`.

**Idioma:** Português (Brasil) · **Categoria:** Ferramentas (Tools), ou a mais próxima de produtividade

**Descrição:**

```
Escreva em português e insira em inglês no seu artigo, sem sair do editor.

O Traduleaf abre uma pequena janela sobre o Overleaf. Você escreve em português, confere a tradução e aperta Enter: o texto entra no ponto do cursor. Acabou o vai e vem entre bloco de notas, tradutor e editor.

O QUE ELE FAZ
• Traduz o que você escreve, ou um trecho já selecionado, do português para o inglês ou o contrário, guardando o original como comentário se você quiser
• Mostra outra versão da tradução quando a primeira não agrada
• Revisa trechos em português ou inglês, com sugestões e motivos para aceitar uma a uma
• Cria LaTeX a partir de um pedido, como "/latex tabela com método, erro e tempo"
• Atende comandos no próprio texto: escreva "%[pt-en] sua frase" num comentário, aperte Enter, e a tradução entra abaixo; "%[en-pt]" faz o inverso
• Altera o trecho selecionado e destaca o que mudou; encurtar e deixar mais formal estão a um clique
• Cita as referências do seu .bib a partir do autor, do ano ou do assunto
• Aceita ditado, de texto e de comandos
• Segue as suas instruções para cada projeto, como "inglês britânico", e usa outros arquivos e um glossário para manter os termos consistentes

VOCÊ NO CONTROLE
Na janela, por padrão, nada entra no documento antes da sua conferência. Os comandos escritos no próprio texto inserem o resultado logo abaixo. Se preferir, o modo direto insere cada frase assim que você a termina.

O QUE É PRECISO
• Uma chave de API sua, da Anthropic ou da OpenAI. O uso da API é pago e cobrado na sua conta; a janela mostra uma estimativa do gasto do dia
• Um projeto aberto no Overleaf, no editor de código (Code Editor)

PRIVACIDADE
Os textos vão direto do seu navegador para a API da empresa do modelo que você escolher, Anthropic ou OpenAI, depois que você autoriza. No ditado, o áudio vai para o serviço de voz do navegador. O autor da extensão não recebe nenhum dado.

Projeto livre, com código aberto sob a licença MIT:
https://github.com/reneveloso/tradutor-overleaf

Projeto independente, sem vínculo com o Overleaf, a Anthropic ou a OpenAI.
```

**Imagens (pasta `loja/imagens`):** ícone `extension/icons/128.png`; capturas `1` a `5`, nessa ordem; bloco promocional pequeno `bloco-440x280.png`.

As capturas usam a extensão real sobre um editor de demonstração, com respostas de exemplo.

**Site:** https://github.com/reneveloso/tradutor-overleaf
**Suporte:** https://github.com/reneveloso/tradutor-overleaf/issues

## Aba Privacy

**Single purpose:**

```
Ajudar a escrever artigos em LaTeX no Overleaf com IA: traduzir entre português e inglês, revisar e gerar ou alterar LaTeX no ponto do documento escolhido pelo usuário.
```

**Justificativa de `storage`:**

```
Guarda neste navegador as chaves de API do usuário, as autorizações de envio, as preferências, o gasto estimado e, por projeto, o nome, o glossário, as instruções e os arquivos de contexto escolhidos.
```

**Justificativa do acesso a sites (host permission):**

```
https://api.anthropic.com: envia à API da Anthropic, com a chave do próprio usuário, os textos que ele pede para traduzir, revisar ou alterar.
https://api.openai.com (opcional, pedida só a quem salva uma chave da OpenAI): envia à API da OpenAI os mesmos textos, com a chave do próprio usuário, se ele escolher um modelo dela.
https://*.overleaf.com/project/*: mostra a janela da extensão na página do projeto, lê a seleção e os trechos perto do cursor, lista figuras, lê o preâmbulo e as referências do projeto nos comandos que precisam deles, carrega os arquivos de contexto que o usuário pede e insere o texto no editor.
```

**Remote code:** No, I am not using remote code.

**Data usage, marcar:**
- **Authentication information:** as chaves de API do usuário.
- **Website content:** os textos do documento.
- Se houver uma opção para **áudio ou voz**, marque também, por causa do ditado.

Marque as três declarações de conformidade (não vender, não usar para outros fins, não usar para crédito).

**Privacy policy URL:** https://github.com/reneveloso/tradutor-overleaf/blob/main/PRIVACIDADE.md

## Aba Test instructions

A revisão precisa de uma conta no Overleaf e de uma chave de API. Se for fornecer uma chave, crie uma só para isso, com limite de gasto baixo, digite-a diretamente no painel e revogue-a depois da aprovação. Nunca a coloque neste arquivo.

```
1. Install the extension. The options page opens: paste an Anthropic API key, tick the Anthropic consent box and click "Salvar". (Alternatively, use an OpenAI key: tick its consent box, choose a GPT model, click "Salvar" and accept the permission prompt.)
2. Open any project on overleaf.com, in the Code Editor.
3. Click the "PT → EN" button in the corner of the page.
4. Type a sentence in Portuguese, e.g. "O método proposto reduz o erro." Wait for the English preview and press Enter to insert it at the cursor.
5. Select a sentence in the editor and click "Revisar" to get writing suggestions.
6. Type "/latex tabela com duas colunas" and press Enter to generate LaTeX.
```
