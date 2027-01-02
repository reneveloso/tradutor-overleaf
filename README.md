# Traduleaf: Tradutor e Revisor LaTeX para Overleaf

Extensão para Chrome, Edge e Firefox. Você escreve em português numa janelinha sobre o Overleaf, confere a tradução e ela entra no ponto do cursor.

## Instalar

1. Abra a [página da extensão na Chrome Web Store](https://chromewebstore.google.com/detail/aibpeadepgiiffifhcochpcfbcnpkmin) e clique em **Usar no Chrome**. No Edge, permita antes extensões de outras lojas, se ele pedir.
2. Na página de opções que se abre, leia o que é enviado, cole sua chave de API da Anthropic ([Claude Console](https://platform.claude.com/settings/keys)) ou da OpenAI ([plataforma da OpenAI](https://platform.openai.com/api-keys)), marque a autorização dessa empresa e escolha um modelo dela.
3. Recarregue as páginas do Overleaf que já estavam abertas.

A loja analisa cada atualização, então a versão de lá pode estar um pouco atrás da descrita aqui.

### Instalar a versão mais recente pelo GitHub

1. Baixe o projeto em **Code → Download ZIP** e extraia numa pasta que você não vá apagar.
2. Abra `chrome://extensions` (ou `edge://extensions`) e ligue o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e escolha a pasta `extension`.
4. Siga os passos 2 e 3 acima. Se também tiver a versão da loja, deixe só uma das duas ativada.

Precisa do Chrome ou Edge 140, ou mais novo.

### Experimentar no Firefox

A extensão ainda não está na loja da Mozilla, então por enquanto a instalação é temporária: ela sai quando você fecha o Firefox. Precisa do Firefox 140 ou mais novo, no computador.

1. Baixe o projeto em **Code → Download ZIP** e extraia.
2. Abra `about:debugging`, clique em **Este Firefox** e em **Carregar extensão temporária…**.
3. Escolha o arquivo `manifest.json` da pasta `extension`.
4. Na página de opções que se abre, informe a chave e autorize o envio, como acima. Depois recarregue as páginas do Overleaf que já estavam abertas, e repita isso sempre que carregar a extensão de novo.

O que muda no Firefox:

- O ditado precisa do Firefox 160 ou mais novo. No primeiro uso, ele pede para baixar o reconhecimento de voz, de uns 800 MB, e depois transcreve tudo no seu computador.
- `Alt+T`, `Alt+R`, `Alt+V` e `Alt+C` valem com o cursor na página do Overleaf. Para trocá-los, use **Opções → Trocar os atalhos**.

Cada pessoa usa a própria chave, e o uso é cobrado na conta dela. O projeto não tem servidor.

### Anthropic ou OpenAI

Você pode guardar as duas chaves. O modelo escolhido em **Opções** define qual empresa recebe os textos, e cada uma tem a própria autorização. A extensão nunca passa um texto de uma para a outra sozinha.

| | Anthropic | OpenAI |
|---|---|---|
| Melhor qualidade | Claude Opus 5.6 (padrão) | GPT-6.3 Astra |
| Intermediário | Claude Sonnet 5.6 | GPT-6.2 Sol |
| Mais barato | Claude Haiku 5.5 | GPT-6 Luna |

Ao salvar uma chave da OpenAI, o navegador pede permissão de acesso a `api.openai.com`. As assinaturas do ChatGPT não incluem o uso da API.

## Usar

| Ação | Como |
|---|---|
| Abrir a janela | Botão **PT → EN** no canto da página, ícone da extensão ou `Alt+T` |
| Ir do Overleaf para a janela já aberta | `Alt+T` |
| Fechar e voltar ao editor | `Esc`, ou `Alt+T` de dentro da janela |
| Traduzir | Escreva e pare por um instante, ou aperte `Enter` |
| Inserir no cursor | `Enter` de novo, depois de conferir |
| Corrigir a tradução antes | `Tab` e edite; `Enter` insere |
| Traduzir do inglês para o português | Clique em **PT → EN ⇄** no alto da janela. Num trecho selecionado, o sentido é reconhecido pelo texto, e um clique corrige se ele errar |
| Ver outra tradução ou outro LaTeX | **↻ Outra versão**; **↶ Anterior** volta à que estava antes |
| Quebrar linha | `Shift+Enter` |
| Recuperar um texto ou comando anterior | `↑` com o campo vazio; `↑` e `↓` percorrem os últimos 20 |
| Traduzir um trecho que já está no Overleaf | Selecione o trecho e clique em **Traduzir** (ou `Alt+T`); confira e aperte `Enter`. O original vira comentário (`%`) e a tradução entra abaixo; desmarque **Manter o original como comentário** para só trocar. O cursor volta ao editor |
| Revisar um trecho, em português ou inglês | Selecione e clique em **Revisar** (ou `Alt+R`); aceite ou ignore cada sugestão |
| Revisar o parágrafo em que você está | `Alt+R` sem nada selecionado, ou **Revisar parágrafo** |
| Alterar um trecho com LaTeX | Selecione, clique em **Alterar**, complete o `/latex` com o pedido (por exemplo, `adicione uma coluna de desvio padrão`) e aperte `Enter` |
| Encurtar um trecho ou deixá-lo mais formal | Selecione e clique em **Encurtar** ou **Mais formal**; confira e aperte `Enter` |
| Citar uma referência do projeto | `/cite Silva 2020` ou `/latex cite o artigo do Silva sobre redes` |
| Inserir sem conferir | Ligue **Direto**: cada frase completa entra sozinha e continua na janela |
| Apagar ou mudar uma frase no modo direto | Apague ou altere em português: o Overleaf acompanha |
| Esvaziar a janela sem mexer no Overleaf | **Limpar** |
| Dar um comando | Comece com `/` e aperte `Enter`, confira o LaTeX e aperte `Enter` de novo |
| Traduzir ou pedir LaTeX sem sair do texto | Num comentário, escreva `%[pt-en] texto`, `%[en-pt] text` ou `%[latex] pedido` e aperte `Enter` |
| Ditar texto | **Ditar texto** ou `Alt+V`; fale e faça uma pausa: a tradução aparece, e `Enter` insere |
| Ditar um comando | **Ditar comando** ou `Alt+C`, e diga, por exemplo, "tabela com três colunas" |
| Mudar a transparência da janela | **Opções → Opacidade da janela** |
| Desfazer | Clique no editor do Overleaf e use `Ctrl+Z` |

### Comandos

- `/latex` seguido de qualquer pedido: `/latex lista com os três objetivos`, `/latex equação do erro quadrático médio`
- `/tabela 3 colunas com método, erro e tempo`
- `/figura resultados com legenda Evolução do erro`: procura a imagem no projeto. Se houver mais de uma parecida, ou nenhuma, mostra uma lista para escolher.
- A palavra `latex` é opcional: `/equação do erro quadrático médio` também funciona.

Com um trecho selecionado no Overleaf, o comando **altera o trecho** em vez de inserir algo novo. A conferência mostra em vermelho o que sai e em verde o que entra. Para inserir algo novo, desfaça a seleção antes.

Comandos só rodam com `Enter` e sempre passam pela conferência, mesmo no modo direto. Se o LaTeX precisar de um pacote que não aparece no preâmbulo, a IA é instruída a avisar num comentário na primeira linha. Num capítulo em arquivo separado, o preâmbulo usado é o do arquivo principal do projeto.

### Citações

Peça com palavras como "cite" ou "citação", e diga o autor, o ano ou o assunto: `/cite Silva 2020`, `/latex parágrafo sobre redes profundas, citando Souza`. A extensão lê os arquivos `.bib` do projeto e envia à IA autores, títulos, anos e chaves; na primeira vez, avisa e espera o seu `Enter`. Antes de inserir, a janela mostra qual referência foi escolhida, e avisa se aparecer uma chave que não está no `.bib`. Com mais de 150 referências, vão as que mais combinam com o pedido.

### Comandos dentro do texto

Escreva o comando num comentário do próprio arquivo e aperte `Enter` no fim da linha. O resultado entra logo abaixo, e você pode continuar escrevendo enquanto espera:

```latex
%[pt-en] Este é um texto a ser traduzido.
This is a text to be translated.
```

- `%[en-pt] This is a text to be translated.` faz o caminho inverso, do inglês para o português.
- `%[latex] tabela com método, erro e tempo` gera LaTeX do mesmo jeito.
- O resultado entra **sem conferência**, porque o original fica logo acima. `Ctrl+Z` desfaz.
- Para refazer, mude o comentário e aperte `Enter` no fim dele: o resultado anterior é trocado. Se você já o tiver alterado, ele é mantido e um aviso aparece.
- Cada comando ocupa uma linha. Só o seu `Enter` o aciona: abrir o arquivo, colar ou receber a edição de um coautor não faz nada.
- Depois de recarregar a página ou trocar de arquivo, a extensão não sabe mais qual resultado é de qual comentário. Nesse caso, ela avisa antes de inserir outro.

### O que é retraduzido

Ao conferir antes de inserir, só as frases novas ou alteradas vão para a IA; as outras ficam como estão, inclusive com as correções que você fez no inglês. Uma frase ainda sem ponto final é retraduzida inteira quando continua. Para refazer tudo, apague o inglês e aperte `Enter` no campo em português.

### Revisão

Cada sugestão mostra o trecho, a proposta e o motivo, e diz se é correção ou melhoria. Clique no trecho para vê-lo no texto. Pelo teclado, `↑` e `↓` passam pelas sugestões, `Enter` aceita e `Delete` ignora; no fim, o cursor volta ao ponto em que você estava. Nada muda no Overleaf até você aceitar. O idioma é mantido, e a IA é instruída a não alterar o sentido, os dados nem as citações.

### Ditado

Na primeira vez, o navegador pede acesso ao microfone para o Overleaf, e o Firefox pede também para baixar o reconhecimento de voz. Ao ditar texto, uma pausa de cerca de um segundo e meio já inicia a tradução, e a extensão continua ouvindo: se você voltar a falar, ela se atualiza. Ao ditar um comando, aperte `Enter` para encerrar. O reconhecimento não coloca pontuação: a IA faz isso ao traduzir. Você também pode dizer "vírgula", "ponto final" ou "novo parágrafo". O que é ditado sempre passa pela conferência, mesmo no modo direto.

### Contexto, instruções e glossário

Em **Contexto**, escreva as instruções do projeto, como "inglês britânico; use *we*; siga o estilo da IEEE". Elas valem para traduções, revisões, comandos e alterações. Os termos do glossário podem ser copiados de outro projeto seu; os que já existem no atual não mudam.

Use também os arquivos deste projeto ou de outro projeto seu como referência, e mantenha o glossário. A extensão guarda uma cópia deles e a atualiza sozinha quando você volta de uma pausa (mais de 5 minutos sem pedidos à Anthropic, ou 30 à OpenAI). Enquanto você trabalha sem parar, a cópia fica como está, porque trocá-la encareceria o pedido seguinte; para atualizar na hora, clique de novo em **Usar este projeto**. Um arquivo novo entra sozinho se todos os outros estiverem marcados; se você deixou algum de fora, ele aparece desmarcado.

Abaixo dos arquivos, a janela estima quanto eles custam no primeiro pedido e nos seguintes.

### Modo direto

Uma frase que você corrigiu à mão no Overleaf não é mais alterada pela janela no modo direto. A ligação vale até usar **Limpar**, desligar o modo direto, trocar de arquivo ou recarregar a página.

## Privacidade e custo

Nada é enviado antes de você autorizar em Opções. Veja a [política de privacidade](PRIVACIDADE.md).

- O texto traduzido, os trechos perto do cursor, os arquivos marcados, o glossário e as instruções do projeto vão direto do navegador para a API da empresa do modelo escolhido, Anthropic ou OpenAI. A extensão não usa outro servidor.
- O Claude Opus 5.6, modelo padrão, exige que a Anthropic retenha os dados por 30 dias. Considere isso para textos sigilosos.
- À OpenAI, a extensão pede que as respostas não sejam armazenadas. Mesmo assim, por padrão, ela pode guardar registros por até 30 dias para monitorar abuso.
- No ditado, o áudio vai para o serviço de voz do navegador: Google no Chrome, Microsoft no Edge. No Firefox, ele não sai do seu computador.
- As chaves ficam no armazenamento da extensão, sem criptografia, fora do alcance da página do Overleaf.
- Cada pausa na digitação pode gerar um pedido pago, só com as frases que mudaram. O contexto usa cache, então as frases seguintes, com poucos minutos de intervalo, custam bem menos que a primeira.

### Gasto estimado

O rodapé da janela mostra o gasto estimado do dia; passe o mouse para ver o do mês. Em **Opções** aparecem também o mês passado e a divisão por modelo.

A conta é feita no seu navegador, com o consumo que a API informa em cada resposta e os preços de tabela de janeiro de 2027. Ela pode diferir da cobrança: pedidos interrompidos entram só em parte (na OpenAI, não entram), e os preços podem mudar. O valor que vale é o da sua conta na Anthropic ou na OpenAI.

## Limites conhecidos

- A ligação com o editor usa um gancho que o Overleaf oferece a extensões, mas sem garantia de estabilidade. Se ele mudar, `extension/src/page-bridge.js` é o arquivo a ajustar.
- O contexto aceita até 300 mil caracteres. O que não couber é listado na janela, nunca cortado em silêncio.
- O ditado depende do reconhecimento de voz do navegador e, no Chrome e no Edge, de internet.

## Autor e licença

Criado por Renê Rodrigues Veloso (rene.veloso@unimontes.br). Licença [MIT](LICENSE). Projeto independente, sem vínculo com o Overleaf, a Anthropic ou a OpenAI. A versão instalada aparece em **Opções**, na seção **Sobre**.

## Problemas e sugestões

Use as [issues](https://github.com/reneveloso/tradutor-overleaf/issues). Não inclua sua chave de API nem trechos sigilosos do seu artigo.

## Testes

```
python tests/run.py    # lógica
python tests/e2e.py    # extensão num Chrome descartável, com Overleaf e API simulados
python tests/e2e_fluidez.py    # atalhos, retradução parcial, histórico e revisão pelo teclado
python tests/e2e_recursos.py   # dois sentidos, outra versão, citações, instruções e glossário
python tests/e2e_custo.py      # gasto estimado e atualização do contexto
python tests/e2e_firefox.py    # o que só existe no Firefox: atalhos, ditado local e permissões
```

Os quatro do meio também rodam no Firefox, com `--firefox`. Todos usam um navegador descartável, sem tocar no seu perfil.

Precisam de Python e Chrome ou Edge no Windows, e do Firefox para os testes dele. Todos, menos o primeiro, usam também o `openssl` do Git e internet.
