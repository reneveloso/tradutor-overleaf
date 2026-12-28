# Política de privacidade

**Tradutor PT → EN para Overleaf** · Atualizada em 27 de dezembro de 2026

A extensão traduz, revisa e altera textos do Overleaf com inteligência artificial. O autor não tem servidor e **não recebe, não coleta e não vende nenhum dado seu**. Não há anúncios, estatísticas de uso nem rastreamento.

## O que é enviado, e para quem

Nada é enviado antes de você autorizar na página de Opções e informar a sua própria chave de API.

| Dado | Destino | Quando |
|---|---|---|
| Texto que você escreve, seleciona ou dita (depois de transcrito) para traduzir, revisar ou alterar, e os comandos | API da Anthropic | Quando você usa cada função. A tradução começa sozinha depois de uma pausa na digitação ou na fala. Os comandos `%[pt-en]`, `%[en-pt]` e `%[latex]`, escritos num comentário do documento, são enviados quando você aperta Enter no fim da linha |
| Trechos do documento perto do cursor | API da Anthropic | Junto com cada pedido de tradução, revisão ou comando, para dar contexto |
| Preâmbulo do LaTeX e nomes de figuras do projeto | API da Anthropic | Nos comandos e alterações que precisam deles |
| Arquivos de contexto marcados e glossário | API da Anthropic | Junto com os pedidos, se você os adicionou |
| Chave de API | API da Anthropic | Em cada pedido, para identificar a sua conta |
| Áudio do microfone | Serviço de voz do navegador: Google no Chrome, Microsoft no Edge | Só durante o ditado, que você inicia. A extensão recebe apenas o texto e não grava o áudio |

As conexões com a API da Anthropic usam HTTPS. Para listar figuras e carregar arquivos de contexto, a extensão também lê seus projetos no próprio Overleaf, com a sessão que você já tem aberta.

O tratamento dos dados pela Anthropic segue os [termos e políticas dela](https://www.anthropic.com/legal), aplicáveis à sua conta de API. O modelo padrão, Claude Opus 5.6, exige que a Anthropic retenha os dados por 30 dias. O áudio do ditado segue as políticas do fornecedor do seu navegador.

## O que fica no seu computador

No armazenamento da extensão, neste navegador:

- a chave de API, **sem criptografia**, fora do alcance das páginas da web;
- a autorização de envio e as suas preferências;
- por projeto, o glossário e uma cópia dos arquivos de contexto que você carregou.

## Como apagar

- **Chave e autorização:** apague a chave ou desmarque a autorização em Opções e salve.
- **Glossário:** remova os termos na janela da extensão.
- **Tudo:** remova a extensão do navegador.
- **Dados já enviados:** consulte a Anthropic ou o fornecedor do navegador. Você também pode revogar a chave no [Claude Console](https://platform.claude.com/settings/keys).

## Uso limitado

O uso das informações recebidas pela extensão segue a [Política de Dados do Usuário da Chrome Web Store](https://developer.chrome.com/docs/webstore/program-policies/policies), incluindo os requisitos de Uso Limitado. Os dados servem apenas às funções descritas aqui. Não são vendidos nem usados para publicidade ou análise de crédito, e o autor não tem acesso a eles.

*The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.*

## Mudanças e contato

Mudanças nesta política aparecem no histórico deste arquivo. Se a extensão passar a tratar dados de outra forma, isso será informado nela antes.

Contato: Renê Rodrigues Veloso, rene.veloso@unimontes.br. Projeto independente, sem vínculo com o Overleaf nem com a Anthropic.
