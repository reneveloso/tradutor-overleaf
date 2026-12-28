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
  header b { font-size: 13px; margin-right: auto; }
  label.switch { display: flex; align-items: center; gap: 5px; font-size: 12px; padding: 4px 6px; cursor: pointer; }
  input[type=checkbox] { accent-color: #45b97c; margin: 0; }
  #main { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  textarea { flex: 1; min-height: 0; resize: none; border: 0; background: transparent; padding: 8px 12px; font-size: 14px; line-height: 1.5; }
  textarea:focus-visible { outline: 0; box-shadow: inset 3px 0 #6fd49b; }
  textarea::placeholder { color: #d3e0d8; }
  #output { background: #00000038; border-top: 1px solid #ffffff1f; }
  #voice { display: flex; gap: 4px; padding: 0 8px 4px; }
  #voice button { font-size: 12px; color: #c6d5cc; }
  #voice button.on { background: #a63d2f; color: #fff; }
  #diff { flex: 1; min-height: 0; overflow: auto; padding: 8px 12px; background: #00000038; border-top: 1px solid #ffffff1f; font-size: 14px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  #diff del { color: #ffc2b3; background: #a63d2f55; }
  #diff ins { color: #b5f2cf; background: #2f956266; text-decoration: none; }
  #diff button { display: block; margin-top: 8px; font-size: 12px; }
  #choices { flex: 1; min-height: 0; overflow: auto; padding: 6px 8px; background: #00000038; border-top: 1px solid #ffffff1f; }
  #choices button { display: block; width: 100%; text-align: left; overflow-wrap: anywhere; }
  footer { display: flex; align-items: center; gap: 4px; padding: 6px 8px 8px 12px; border-top: 1px solid #ffffff1f; }
  #status { flex: 1; font-size: 12px; line-height: 1.35; color: #e0ebe4; }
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
  #keepRow { padding: 0 12px 6px; }
  #selLabel { font-size: 12px; color: #c6d5cc; margin-bottom: 6px; }
  #selRow { display: flex; align-items: center; gap: 6px; padding: 0 12px; }
  #selRow button { flex: 1; margin-bottom: 6px; padding: 6px; font-weight: 600; }
  #review { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  #suggestionsList { flex: 1; min-height: 0; overflow: auto; padding: 0 12px; }
  #reviewStatus { flex: 1; font-size: 12px; line-height: 1.35; color: #c6d5cc; }
  #reviewStatus.error { color: #ffc2b3; }
  .card { padding: 9px 0; border-bottom: 1px solid #ffffff1f; font-size: 13px; line-height: 1.45; }
  .card .change { display: block; width: 100%; padding: 2px 0; text-align: left; overflow-wrap: anywhere; white-space: pre-wrap; user-select: text; }
  .card del { color: #ffc2b3; }
  .card ins { color: #9be8bd; text-decoration: none; font-weight: 600; }
  .card p { margin: 3px 0 5px; }
  .card .row { margin: 0; }
  .line { background: #ffffff17; }
</style>
<button id="launcher" title="Abrir o tradutor (Alt+T)">PT → EN</button>
<button id="notice" role="status" title="Fechar o aviso" hidden></button>
<section id="panel" role="dialog" aria-label="Tradutor PT para EN" hidden>
  <header id="drag">
    <b id="title">PT → EN</b>
    <label class="switch" title="Sem conferência: o que você escreve, muda ou apaga aqui vale no Overleaf"><input type="checkbox" id="direct">Direto</label>
    <button id="tools">Contexto</button>
    <button id="options" title="Opções">Opções</button>
    <button id="close" aria-label="Fechar">✕</button>
  </header>
  <div id="main">
    <div id="selRow"><span id="selLabel" hidden>Seleção:</span><button id="useSelection" class="line" title="Traduzir a seleção (Alt+T)" hidden>Traduzir</button><button id="reviewSelection" class="line" title="Revisar a seleção (Alt+R)" hidden>Revisar</button><button id="editSelection" class="line" title="Alterar a seleção com um comando" hidden>Alterar</button></div>
    <label id="keepRow" class="switch" hidden><input type="checkbox" id="keep">Manter o original como comentário (%)</label>
    <textarea id="input" lang="pt-BR" aria-label="Texto em português" placeholder="Escreva em português, ou peça LaTeX: /latex &lt;pedido&gt;"></textarea>
    <div id="voice"><button id="dictate" title="Alt+V"></button><button id="dictateCommand" title="Alt+C"></button></div>
    <textarea id="output" lang="en" aria-label="Tradução em inglês" placeholder="A tradução aparece aqui"></textarea>
    <div id="diff" hidden></div>
    <div id="choices" hidden></div>
    <footer>
      <div id="status" role="status"></div>
      <button id="addTerm" title="Selecione o termo nos dois campos e clique para fixar a tradução">+ Termo</button>
      <button id="clear" title="Esvazia só a janela. O Overleaf não muda.">Limpar</button>
      <button id="insert" class="primary" disabled>Inserir</button>
    </footer>
  </div>
  <div id="review" hidden>
    <div id="suggestionsList"></div>
    <footer>
      <div id="reviewStatus" role="status"></div>
      <button id="acceptAll" class="line">Aceitar todas</button>
      <button id="reviewBack">Voltar</button>
    </footer>
  </div>
  <div id="drawer" hidden>
    <h2>Arquivos de contexto</h2>
    <p>Ajudam a IA a manter termos e tom. Os arquivos marcados são enviados junto com cada tradução.</p>
    <div class="row"><button id="load" class="primary">Usar este projeto</button></div>
    <div class="row"><input id="other" placeholder="ou cole o link de outro projeto seu" aria-label="Link de outro projeto"><button id="loadOther" class="line">Usar</button></div>
    <p id="ctxStatus" role="status"></p>
    <div id="files"></div>
    <h2>Glossário</h2>
    <p>Traduções fixas para este projeto.</p>
    <div id="terms"></div>
    <form id="termForm" class="row"><input id="pt" placeholder="português" aria-label="Termo em português"><input id="en" placeholder="inglês" aria-label="Termo em inglês"><button class="line">Adicionar</button></form>
    <div class="row"><button id="suggest" class="line">Sugerir termos a partir dos arquivos</button></div>
    <div id="suggestions"></div>
  </div>
</section>`;
})();
