# Publicação na loja da Mozilla (Firefox)

Textos para copiar no [painel do desenvolvedor da Mozilla](https://addons.mozilla.org/pt-BR/developers/). O pacote é o mesmo da Chrome Web Store, gerado por `python loja/empacotar.py`. Regras conferidas em 2 de janeiro de 2027.

Os nomes dos botões estão em inglês, como no site original. Com o site em português, alguns podem aparecer traduzidos.

## Antes de começar

1. **Conta Mozilla**, com um e-mail permanente. Ative a **verificação em duas etapas**: sem ela, o site não aceita o envio de extensões.
2. **Site em português.** Envie por [este endereço](https://addons.mozilla.org/pt-BR/developers/addon/submit/), com `/pt-BR/` no meio. A loja usa o idioma em que o site está aberto como idioma padrão da extensão.
3. **Identificador.** O `traduleaf@reneveloso.github.io`, no `manifest.json`, identifica a extensão nas atualizações. Se quiser outro, troque antes do primeiro envio.
4. **Contas para a revisão.** As regras pedem acesso de teste quando a extensão depende de uma conta. Crie só para isso:
   - uma conta no Overleaf, com um projeto de exemplo;
   - uma chave de API da Anthropic ou da OpenAI, com limite de gasto baixo.

   Digite esses dados direto no painel, nunca neste arquivo. Mantenha-os ativos enquanto a extensão estiver na loja, porque a Mozilla pode revisá-la a qualquer momento, e acompanhe o gasto da chave.

## Envio

1. Entre, leia e aceite o contrato de distribuição e as políticas.
2. Em **How to Distribute this Version**, escolha **On this site** e clique em **Continue**.
3. Em **Select a file**, envie o `.zip` da pasta `dist`. O validador confere o pacote na hora. Erros impedem o envio; avisos, não. É provável que apareça um aviso sobre `innerHTML`, já explicado nas notas para a revisão.
4. Em compatibilidade, deixe só **Firefox** marcado. Não marque **Firefox for Android**: a extensão não foi feita nem testada no celular.
5. Em **Do You Need to Submit Source Code?**, responda **No**. O código do pacote é o original, sem minificação nem etapa de montagem.
6. Em **Describe Add-on**, preencha com os textos abaixo.
7. Confira tudo e clique em **Submit Version**.
8. Depois, em **Manage Listing** → **Edit Product Page** → **Images**, envie as capturas `1` a `5` da pasta `loja/imagens`, nessa ordem.

A assinatura automática pode levar até 24 horas. A extensão ainda pode passar por revisão humana, antes ou depois de aparecer na loja, e o resultado chega por e-mail.

## Textos de Describe Add-on

**Name:** já vem do pacote, `Traduleaf: Tradutor e Revisor LaTeX para Overleaf`. O limite é de 50 caracteres, e o nome tem 49.

**Add-on URL:** clique em **Edit** e use `traduleaf`.

**Summary** (até 250 caracteres, sem links):

```
Escreva em português e insira em inglês no Overleaf, conferindo antes. Também revisa, cria LaTeX a partir de um pedido, cita as suas referências e aceita ditado. Exige uma chave de API paga, da Anthropic ou da OpenAI.
```

**Description:**

```
Escreva em português e insira em inglês no seu artigo, sem sair do editor.

O Traduleaf abre uma pequena janela sobre o Overleaf. Você escreve em português, confere a tradução e aperta Enter: o texto entra no ponto do cursor. Acabou o vai e vem entre bloco de notas, tradutor e editor.

**O que ele faz**

- Traduz o que você escreve, ou um trecho já selecionado, do português para o inglês ou o contrário, guardando o original como comentário se você quiser
- Mostra outra versão da tradução quando a primeira não agrada
- Revisa trechos em português ou inglês, com sugestões e motivos para aceitar uma a uma
- Cria LaTeX a partir de um pedido, como "/latex tabela com método, erro e tempo"
- Atende comandos no próprio texto: escreva "%[pt-en] sua frase" num comentário, aperte Enter, e a tradução entra abaixo; "%[en-pt]" faz o inverso
- Altera o trecho selecionado e destaca o que mudou; encurtar e deixar mais formal estão a um clique
- Cita as referências do seu arquivo .bib a partir do autor, do ano ou do assunto
- Aceita ditado, de texto e de comandos, no Firefox 160 ou mais novo
- Segue as suas instruções para cada projeto, como "inglês britânico", e usa outros arquivos e um glossário para manter os termos consistentes

**Você no controle**

Na janela, por padrão, nada entra no documento antes da sua conferência. Os comandos escritos no próprio texto inserem o resultado logo abaixo. Se preferir, o modo direto insere cada frase assim que você a termina.

**O que é preciso**

- Uma chave de API sua, da Anthropic ou da OpenAI. O uso da API é pago e cobrado na sua conta; a janela mostra uma estimativa do gasto do dia
- Um projeto aberto no Overleaf, no editor de código (Code Editor)

**O que é enviado**

Para traduzir, revisar e gerar LaTeX, o texto que você usa e os trechos do documento perto dele vão direto do seu navegador para a API da empresa do modelo que você escolher, Anthropic ou OpenAI, depois que você autoriza. Se você pedir, vão também os arquivos de contexto e as referências do projeto. No ditado, a fala é transcrita no seu computador: o áudio não sai dele. O autor da extensão não recebe nenhum dado.

**Projeto livre**

O código é aberto, sob a licença MIT: [github.com/reneveloso/tradutor-overleaf](https://github.com/reneveloso/tradutor-overleaf)

Projeto independente, sem vínculo com o Overleaf, a Anthropic, a OpenAI ou a Mozilla.
```

**This add-on is experimental:** não marque. Ela funciona; marcar reduz a visibilidade na loja.

**This add-on requires payment, non-free services or software, or additional hardware:** marque, por causa da chave de API paga.

**Categories:** só **Suporte a idiomas** (Language Support). A Mozilla recomenda não usar uma segunda quando uma basta.

**Support email:** rene.veloso@unimontes.br (opcional; aparece na página)

**Support website:** https://github.com/reneveloso/tradutor-overleaf/issues

**License:** MIT

**This add-on has a privacy policy:** marque e cole o texto abaixo. É a [política completa](../PRIVACIDADE.md) sem a tabela, que o campo não aceita. Se uma mudar, atualize a outra.

```
**Política de privacidade do Traduleaf no Firefox** · 2 de janeiro de 2027

O autor da extensão não tem servidor e não recebe, não coleta e não vende nenhum dado seu. Não há anúncios, estatísticas de uso nem rastreamento.

**O que é enviado, e para quem**

Nada é enviado antes de você informar a sua própria chave de API e autorizar o envio na página de Opções. Os dados vão do seu navegador, por HTTPS, só para a empresa do modelo que você escolher: Anthropic (api.anthropic.com) ou OpenAI (api.openai.com).

- O texto que você escreve, seleciona ou dita para traduzir, revisar ou alterar, e os seus comandos. A tradução começa sozinha depois de uma pausa na digitação ou na fala. Os comandos %[pt-en], %[en-pt] e %[latex], escritos num comentário do documento, são enviados quando você aperta Enter.
- Trechos do documento perto do cursor, para dar contexto a cada pedido.
- O preâmbulo do LaTeX, nos comandos e alterações, e os nomes de figuras, quando o pedido envolve figuras.
- Autores, títulos, anos e chaves das referências do projeto, só quando você pede uma citação. Na primeira vez com cada empresa, a janela avisa e espera a sua confirmação.
- Os arquivos de contexto, o glossário e as instruções do projeto, se você os adicionou.
- A sua chave de API, só para a empresa que a emitiu, para identificar a sua conta.

No ditado, o Firefox transcreve a fala no seu computador. O áudio não sai dele, e a extensão recebe apenas o texto.

O tratamento dos dados enviados segue os termos da empresa escolhida, aplicáveis à sua conta de API. Ela pode guardá-los por um período, como 30 dias.

**O que fica no seu computador**

No armazenamento da extensão ficam as chaves de API, sem criptografia, as autorizações e preferências, o gasto estimado e, por projeto, o nome, o glossário, as instruções e uma cópia dos arquivos de contexto. A hora do último pedido fica só até você fechar o navegador. Para carregar o contexto, as figuras e as referências, a extensão lê os seus projetos no próprio Overleaf, com a sessão que você já tem aberta.

**Como apagar**

Apague a chave ou desmarque a autorização em Opções para interromper os envios. Remover a extensão apaga o que ela guardou neste navegador. Sobre dados já enviados, consulte a Anthropic ou a OpenAI.

**Texto completo e contato:** [política de privacidade no GitHub](https://github.com/reneveloso/tradutor-overleaf/blob/main/PRIVACIDADE.md)
```

**Notes to Reviewer** (só a Mozilla vê). Troque os trechos entre colchetes ao colar:

```
WHAT IT DOES
Traduleaf adds a small panel to Overleaf project pages. It translates between Portuguese and English, reviews text and generates LaTeX with the user's own Anthropic or OpenAI API key. The interface is in Portuguese. There is no developer server.

TEST ACCESS
Overleaf account: [e-mail] / [password]
Anthropic API key (low spending limit): [key]

HOW TO TEST (Firefox desktop)
1. Install the extension. The options page opens: paste the API key in "Chave de API da Anthropic", tick "Entendi e autorizo o envio à Anthropic" and click "Salvar".
2. Log in to overleaf.com and open the sample project, in the Code Editor. If it was already open before the installation, reload the page.
3. Click the "PT → EN" button in the corner of the page, or press Alt+T.
4. Type "O método proposto reduz o erro." Wait for the English preview and press Enter to insert it at the cursor.
5. Select a sentence in the editor and press Alt+R to get writing suggestions. "Aceitar" applies one, "Ignorar" skips it.
6. Type "/latex tabela com duas colunas" in the panel and press Enter to generate LaTeX.
7. Optional, Firefox 160+: press Alt+V to dictate. Firefox asks for the microphone and to download its on-device speech model (about 785 MB).

SOURCE CODE
Plain JavaScript, not minified, bundled or generated. No third-party libraries and no remote code. The package contains the same files as the "extension" folder of https://github.com/reneveloso/tradutor-overleaf, plus the LICENSE file.

NOTES ON THE CODE
- innerHTML is used once (src/content.js), with a constant string from src/panel-ui.js, to build the panel inside a shadow root. No page, user or API data goes through it.
- src/page-bridge.js runs in the MAIN world because Overleaf only exposes its CodeMirror editor to extensions through the "UNSTABLE_editor:extensions" page event. It reads the selection and nearby text and inserts the text the user approved.
- background.service_worker is there for Chrome, which uses the same package. Firefox uses background.scripts.

DATA
websiteContent: document text sent to the provider chosen by the user. authenticationInfo: the user's API key, sent only to the provider that issued it. Besides Firefox's own prompt, nothing is sent until the user ticks a consent box for that provider in the options page. api.openai.com is an optional permission, requested only when the user saves an OpenAI key.
```

## Depois de publicar

- **Trocar a instalação de teste pela da loja:** feche o Firefox, o que remove a temporária, abra de novo e instale pela página da extensão.
- **README:** troque a seção "Experimentar no Firefox" pelo link da loja.
- **Página do projeto:** em **Edit Product Page**, preencha também o endereço https://github.com/reneveloso/tradutor-overleaf.
- **Novas versões:** na página da extensão no painel, use **Upload New Version**, e não o botão de enviar uma extensão nova. O Firefox atualiza sozinho quem já instalou.
