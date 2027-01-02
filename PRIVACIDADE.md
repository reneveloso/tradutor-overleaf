# Política de privacidade

**Traduleaf: Tradutor e Revisor LaTeX para Overleaf** · Atualizada em 2 de janeiro de 2027

A extensão traduz, revisa e altera textos do Overleaf com inteligência artificial. O autor não tem servidor e **não recebe, não coleta e não vende nenhum dado seu**. Não há anúncios, estatísticas de uso nem rastreamento.

## O que é enviado, e para quem

Nada é enviado antes de você autorizar na página de Opções e informar a sua própria chave de API.

A **empresa escolhida** é a do modelo que você seleciona em Opções: Anthropic ou OpenAI. Cada uma tem a própria chave e a própria autorização, e só a do modelo selecionado recebe os dados. A extensão não passa de uma para a outra sozinha.

| Dado | Destino | Quando |
|---|---|---|
| Texto que você escreve, seleciona ou dita (depois de transcrito) para traduzir, revisar ou alterar, o parágrafo do cursor quando você pede a revisão sem selecionar nada, e os comandos | API da empresa escolhida | Quando você usa cada função. A tradução começa sozinha depois de uma pausa na digitação ou na fala. Os comandos `%[pt-en]`, `%[en-pt]` e `%[latex]`, escritos num comentário do documento, são enviados quando você aperta Enter no fim da linha |
| Trechos do documento perto do cursor | API da empresa escolhida | Junto com cada pedido de tradução, revisão ou comando, para dar contexto |
| Preâmbulo do LaTeX, do arquivo aberto ou do arquivo principal do projeto, e nomes de figuras | API da empresa escolhida | Nos comandos e alterações; os nomes de figuras, só quando o pedido envolve figuras |
| Autores, títulos, anos e chaves das referências dos arquivos `.bib` do projeto, até 150 por pedido | API da empresa escolhida | Só quando você pede uma citação. Na primeira vez com cada empresa, a janela avisa e espera a sua confirmação |
| Arquivos de contexto marcados, glossário e instruções do projeto | API da empresa escolhida | Junto com os pedidos, se você os adicionou |
| Chave de API | Só a empresa que a emitiu | Em cada pedido a ela, para identificar a sua conta |
| Áudio do microfone | Serviço de voz do navegador: Google no Chrome, Microsoft no Edge. No Firefox, a fala é transcrita no próprio computador | Só durante o ditado, que você inicia. A extensão recebe apenas o texto e não grava o áudio |

As conexões com as duas APIs usam HTTPS. O acesso à da OpenAI é uma permissão opcional, que o navegador só pede quando você salva uma chave dela com a autorização marcada. Para listar figuras, carregar arquivos de contexto e consultar o preâmbulo principal e as referências, a extensão também lê seus projetos no próprio Overleaf, com a sessão que você já tem aberta.

O tratamento dos dados segue os termos da empresa escolhida, aplicáveis à sua conta de API:

- **Anthropic:** [termos e políticas](https://www.anthropic.com/legal). O modelo padrão, Claude Opus 5.6, exige que ela retenha os dados por 30 dias.
- **OpenAI:** [termos e políticas](https://openai.com/policies) e [controles de dados da API](https://developers.openai.com/api/docs/guides/your-data). A extensão pede que as respostas não sejam armazenadas. Por padrão, a OpenAI ainda pode guardar registros com o conteúdo por até 30 dias para monitorar abuso, ou por mais tempo se a lei exigir ou para proteger os serviços dela ou terceiros.

O áudio do ditado segue as políticas do fornecedor do seu navegador.

## O que fica no seu computador

No armazenamento da extensão, neste navegador:

- as chaves de API, **sem criptografia**, fora do alcance das páginas da web;
- as autorizações de envio e as suas preferências;
- por projeto, o nome dele, o glossário, as suas instruções e uma cópia dos arquivos de contexto que você carregou, atualizada sozinha depois de uma pausa no uso;
- o gasto estimado e o número de pedidos por dia e por modelo, deste mês e do anterior, sem nenhum texto;
- até você fechar o navegador, a hora do último pedido de cada projeto.

Os últimos 20 textos e comandos, que a seta para cima recupera, e a cópia dos arquivos `.tex` e `.bib` usada nos comandos ficam só na memória da página e somem quando você a recarrega ou fecha.

## Como apagar

- **Chave e autorização:** apague a chave ou desmarque a autorização em Opções e salve.
- **Glossário e instruções:** remova os termos e apague as instruções em Contexto, na janela da extensão.
- **Tudo:** remova a extensão do navegador.
- **Dados já enviados:** consulte a Anthropic, a OpenAI ou o fornecedor do navegador. Você também pode revogar a chave no [Claude Console](https://platform.claude.com/settings/keys) ou na [plataforma da OpenAI](https://platform.openai.com/api-keys).

## Uso limitado

O uso das informações recebidas pela extensão segue a [Política de Dados do Usuário da Chrome Web Store](https://developer.chrome.com/docs/webstore/program-policies/policies), incluindo os requisitos de Uso Limitado. Os dados servem apenas às funções descritas aqui. Não são vendidos nem usados para publicidade ou análise de crédito, e o autor não tem acesso a eles.

*The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.*

## Mudanças e contato

Mudanças nesta política aparecem no histórico deste arquivo. Se a extensão passar a tratar dados de outra forma, isso será informado nela antes.

Contato: Renê Rodrigues Veloso, rene.veloso@unimontes.br. Projeto independente, sem vínculo com o Overleaf, a Anthropic ou a OpenAI.
