// Marcação e estilo do painel. Fica num shadow DOM para não misturar com o CSS do Overleaf.
(() => {
  const PTEN = (globalThis.PTEN ||= {});
  PTEN.PANEL_HTML = `
<style>
  :host { all: initial; color-scheme: dark; }
  * { box-sizing: border-box; font-family: "Segoe UI", system-ui, sans-serif; }
  [hidden] { display: none !important; }
  button, input, textarea { font-size: 13px; color: inherit; text-shadow: inherit; }
  button { cursor: pointer; border: 0; background: none; border-radius: 5px; padding: 4px 8px; }
  button:hover:not(:disabled) { background: #ffffff1c; }
  button:disabled { opacity: .45; cursor: default; }
  :focus-visible { outline: 2px solid #6fd49b; outline-offset: 1px; }
  #launcher { position: fixed; right: 18px; bottom: 18px; z-index: 2147483000; background: #17362a; color: #e9f5ee; padding: 8px 13px; border-radius: 8px; font-weight: 600; box-shadow: 0 2px 10px #0005; }
  #launcher:hover { background: #1f4a39 !important; }
  #notice { position: fixed; left: 18px; bottom: 18px; z-index: 2147483001; max-width: min(400px, 92vw); background: #17362a; color: #e9f5ee; padding: 8px 13px; font-size: 13px; line-height: 1.4; text-align: left; box-shadow: 0 2px 10px #0005; }
  #notice:hover { background: #1f4a39 !important; }
  #notice.error { background: #7d2c21; color: #fff; }
  #notice.error:hover { background: #93362a !important; }
  #panel { position: fixed; z-index: 2147483000; width: 440px; height: 330px; min-width: 330px; min-height: 240px; max-width: 96vw; max-height: 94vh; resize: both; overflow: hidden;
    display: flex; flex-direction: column; color: #eef4f0; background: rgb(20 33 28 / var(--alpha, .7)); backdrop-filter: blur(4px); text-shadow: 0 0 3px #000c, 0 1px 1px #000a;
    border: 1px solid #ffffff2b; border-radius: 10px; box-shadow: 0 10px 34px #0007; }
  header { display: flex; align-items: center; gap: 4px; padding: 6px 6px 6px 12px; cursor: move; user-select: none; }
  header b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 13px; }
  #direction { font-weight: 600; white-space: nowrap; }
  label.switch { display: flex; align-items: center; gap: 5px; font-size: 12px; padding: 4px 6px; cursor: pointer; }
  input[type=checkbox] { accent-color: #45b97c; margin: 0; }
  #main { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  textarea { flex: 1; min-height: 0; resize: none; border: 0; background: transparent; padding: 8px 12px; font-size: 14px; line-height: 1.5; }
  textarea:focus-visible { outline: 0; box-shadow: inset 3px 0 #6fd49b; }
  textarea::placeholder { color: #d3e0d8; }
  #output { transition: opacity .15s; }
  #output.stale { opacity: .55; }
  #output { background: #00000038; border-top: 1px solid #ffffff1f; }
  #voice { display: flex; flex-wrap: wrap; gap: 4px; padding: 0 8px 4px; }
  #voice button { font-size: 12px; color: #c6d5cc; }
  #voice button.on { background: #a63d2f; color: #fff; }
  #diff { flex: 1; min-height: 0; overflow: auto; padding: 8px 12px; background: #00000038; border-top: 1px solid #ffffff1f; font-size: 14px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  #diff del { color: #ffc2b3; background: #a63d2f55; }
  #diff ins { color: #b5f2cf; background: #2f956266; text-decoration: none; }
  #diff button { display: block; margin-top: 8px; font-size: 12px; }
  #choices { flex: 1; min-height: 0; overflow: auto; padding: 6px 8px; background: #00000038; border-top: 1px solid #ffffff1f; }
  #choices button { display: block; width: 100%; text-align: left; overflow-wrap: anywhere; }
  footer { display: flex; align-items: center; gap: 4px; padding: 6px 8px 8px 12px; border-top: 1px solid #ffffff1f; }
  #foot { flex: 1; min-width: 0; }
  #spend { font-size: 11px; color: #b4c4bb; }
  #status { font-size: 12px; line-height: 1.35; color: #e0ebe4; }
  #status.error, #ctxStatus.error { color: #ffd3c8; }
  .primary { background: #2f9562; color: #fff; font-weight: 600; padding: 6px 12px; }
  .primary:hover:not(:disabled) { background: #37a86f; }
  #drawer { flex: 1; min-height: 0; overflow: auto; padding: 4px 12px 12px; font-size: 13px; }
  h2 { font-size: 13px; margin: 12px 0 4px; }
  p { margin: 0 0 8px; font-size: 12px; line-height: 1.4; color: #c6d5cc; }
  .row { display: flex; gap: 6px; align-items: center; margin: 5px 0; }
  .row input:not([type=checkbox]) { flex: 1; min-width: 0; background: #00000038; border: 1px solid #ffffff2b; border-radius: 5px; padding: 5px 8px; }
  .row span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .row small { color: #b4c4bb; }
  #instructions { display: block; width: 100%; height: 58px; flex: none; resize: vertical; background: #00000038; border: 1px solid #ffffff2b; border-radius: 5px; padding: 6px 8px; font-size: 13px; line-height: 1.4; }
  #otherGlossary { width: 100%; margin: 5px 0; padding: 5px 6px; font-size: 13px; color: inherit; background: #1b2b24; border: 1px solid #ffffff2b; border-radius: 5px; }
  #keepRow { padding: 0 12px 6px; }
  #selLabel { font-size: 12px; color: #c6d5cc; margin-bottom: 6px; }
  #selRow { display: flex; flex-wrap: wrap; align-items: center; gap: 0 5px; padding: 0 12px; }
  #selRow button { flex: 1 1 auto; margin-bottom: 6px; padding: 6px 4px; font-weight: 600; white-space: nowrap; }
  #review { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  #suggestionsList { flex: 1; min-height: 0; overflow: auto; padding: 0 6px; }
  #reviewStatus { flex: 1; font-size: 12px; line-height: 1.35; color: #c6d5cc; }
  #reviewStatus.error { color: #ffc2b3; }
  #review:focus-visible { outline: 0; }
  .card { padding: 9px 6px; border-bottom: 1px solid #ffffff1f; font-size: 13px; line-height: 1.45; }
  .card:focus { outline: 0; background: #ffffff14; box-shadow: inset 3px 0 #6fd49b; }
  .card .change { display: block; width: 100%; padding: 2px 0; text-align: left; overflow-wrap: anywhere; white-space: pre-wrap; user-select: text; }
  .card del { color: #ffc2b3; }
  .card ins { color: #9be8bd; text-decoration: none; font-weight: 600; }
  .card p { margin: 3px 0 5px; }
  .card .row { margin: 0; }
  .line { background: #ffffff17; }
</style>
<button id="launcher" title="Abrir o Traduleaf (Alt+T)">PT → EN</button>
<button id="notice" role="status" title="Fechar o aviso" hidden></button>
<section id="panel" role="dialog" aria-label="Traduleaf" hidden>
  <header id="drag">
    <b id="title">Traduleaf</b>
    <button id="direction" title="Trocar o sentido da tradução"></button>
    <label class="switch" title="Sem conferência: o que você escreve, muda ou apaga aqui vale no Overleaf"><input type="checkbox" id="direct">Direto</label>
    <button id="tools">Contexto</button>
    <button id="options" title="Opções">Opções</button>
    <button id="close" aria-label="Fechar">✕</button>
  </header>
  <div id="main">
    <div id="selRow"><span id="selLabel" hidden>Seleção:</span><button id="useSelection" class="line" title="Traduzir a seleção (Alt+T)" hidden>Traduzir</button><button id="reviewSelection" class="line" title="Revisar a seleção (Alt+R)" hidden>Revisar</button><button id="editSelection" class="line" title="Alterar a seleção com um comando" hidden>Alterar</button><button class="line" id="shorten" title="Encurtar o trecho selecionado" hidden>Encurtar</button><button class="line" id="formal" title="Deixar o trecho selecionado mais formal" hidden>Mais formal</button></div>
    <label id="keepRow" class="switch" hidden><input type="checkbox" id="keep">Manter o original como comentário (%)</label>
    <textarea id="input" lang="pt-BR" aria-label="Texto em português"></textarea>
    <div id="voice"><button id="dictate" title="Alt+V"></button><button id="dictateCommand" title="Alt+C"></button><button id="reviewParagraph" title="Revisar o parágrafo onde está o cursor do Overleaf (Alt+R)">Revisar parágrafo</button><button id="another" title="Traduzir ou gerar de outro jeito" hidden>↻ Outra versão</button><button id="previous" title="Alternar entre esta versão e a anterior" hidden>↶ Anterior</button></div>
    <textarea id="output" lang="en" aria-label="Tradução em inglês" placeholder="A tradução aparece aqui"></textarea>
    <div id="diff" hidden></div>
    <div id="choices" hidden></div>
    <footer>
      <div id="foot"><div id="status" role="status"></div><div id="spend" hidden></div></div>
      <button id="addTerm" title="Selecione o termo nos dois campos e clique para fixar a tradução">+ Termo</button>
      <button id="clear" title="Esvazia só a janela. O Overleaf não muda.">Limpar</button>
      <button id="insert" class="primary" disabled>Inserir</button>
    </footer>
  </div>
  <div id="review" tabindex="-1" hidden>
    <div id="suggestionsList"></div>
    <footer>
      <div id="reviewStatus" role="status"></div>
      <button id="acceptAll" class="line">Aceitar todas</button>
      <button id="reviewBack">Voltar</button>
    </footer>
  </div>
  <div id="drawer" hidden>
    <h2>Instruções para este projeto</h2>
    <p>Preferências que a IA deve seguir. Vão junto com cada pedido.</p>
    <textarea id="instructions" maxlength="2000" aria-label="Instruções para este projeto" placeholder="Ex.: inglês britânico; use “we”; siga o estilo da IEEE"></textarea>
    <h2>Arquivos de contexto</h2>
    <p>Ajudam a IA a manter termos e tom. Os arquivos marcados são enviados junto com cada tradução.</p>
    <div class="row"><button id="load" class="primary">Usar este projeto</button></div>
    <div class="row"><input id="other" placeholder="ou cole o link de outro projeto seu" aria-label="Link de outro projeto"><button id="loadOther" class="line">Usar</button></div>
    <p id="ctxStatus" role="status"></p>
    <p id="ctxCost" hidden></p>
    <div id="files"></div>
    <h2>Glossário</h2>
    <p>Traduções fixas para este projeto.</p>
    <div id="terms"></div>
    <select id="otherGlossary" aria-label="Copiar termos de outro projeto" hidden></select>
    <form id="termForm" class="row"><input id="pt" placeholder="português" aria-label="Termo em português"><input id="en" placeholder="inglês" aria-label="Termo em inglês"><button class="line">Adicionar</button></form>
    <div class="row"><button id="suggest" class="line">Sugerir termos a partir dos arquivos</button></div>
    <div id="suggestions"></div>
  </div>
</section>`;
})();
