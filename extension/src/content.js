// Controla o painel: digitação, tradução, conferência e inserção.
(() => {
  const { PTEN } = globalThis;
  const projectId = PTEN.projectIdFrom(location.href);
  if (!projectId || document.querySelector('pten-panel')) return;

  const PAUSE = 800; // ms sem digitar antes de traduzir
  const SPEECH_PAUSE = 1500; // ms sem falar antes de traduzir o ditado
  const host = document.createElement('pten-panel');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = PTEN.PANEL_HTML;
  document.body.append(host);
  const $ = (id) => root.getElementById(id);
  const input = $('input'), output = $('output');

  // Evita que o Overleaf trate o que é digitado aqui como atalho dele.
  for (const type of ['keydown', 'keyup', 'keypress', 'paste', 'copy', 'cut']) host.addEventListener(type, (e) => e.stopPropagation());

  let state = { hasKey: false, prefs: { direct: false, opacity: PTEN.OPACITY }, project: { files: [], glossary: [] } };
  let timer = 0;
  let job = null; // tradução em andamento: { port, unit }
  let command = ''; // comando que está sendo executado ou conferido
  let voice = null; // ditado em andamento
  let voiced = false; // o texto do campo foi ditado, ao menos em parte
  let review = null; // modo direto: trecho ditado à espera de conferência
  let editing = null; // trecho selecionado que o comando está alterando
  let ready = false; // há uma tradução completa na tela
  let replacing = null; // texto selecionado no editor que será trocado
  let stash = ''; // texto que estava no campo antes de traduzir uma seleção
  let hasSelection = false; // há texto selecionado no editor
  let segs = []; // modo direto: frases já inseridas, na ordem do campo: { id, pt }
  let tail = ''; // modo direto: texto do campo ainda não inserido
  let nextLink = 0;
  let applying = false; // modo direto: alteração no documento em andamento

  // ---------- comunicação ----------
  const pending = new Map();
  let nextId = 0;
  document.addEventListener('pten:response', (evt) => {
    const { id, result } = JSON.parse(evt.detail);
    pending.get(id)?.(result);
    pending.delete(id);
  });
  const editor = (op, args) => new Promise((resolve) => {
    const id = ++nextId;
    pending.set(id, resolve);
    document.dispatchEvent(new CustomEvent('pten:request', { detail: JSON.stringify({ id, op, args }) }));
    setTimeout(() => { if (pending.delete(id)) resolve({ error: 'no-editor' }); }, 1000);
  });

  const STALE = 'A extensão foi atualizada. Recarregue esta página.';
  async function background(type, data = {}) {
    if (!chrome.runtime?.id) throw new Error(STALE);
    const res = await chrome.runtime.sendMessage({ type, projectId, ...data });
    if (res.error) throw new Error(res.error);
    return res.data;
  }
  function askAI(name, message, on) {
    if (!chrome.runtime?.id) { on({ error: STALE }); return null; }
    const port = chrome.runtime.connect({ name });
    port.onMessage.addListener((m) => { if (m.done || m.error) port.disconnect(); on(m); });
    port.onDisconnect.addListener(() => on({ error: 'A conexão com a extensão caiu. Tente de novo.' }));
    port.postMessage({ projectId, ...message });
    return port;
  }

  // ---------- estado visível ----------
  function say(text, error = false) {
    $('status').textContent = text;
    $('status').classList.toggle('error', error);
  }
  function idleHint() {
    if (voice) {
      say(voice.isCommand ? 'Ouvindo… Enter encerra.' : ready ? 'Enter insere, ou continue falando.' : 'Ouvindo… Faça uma pausa para traduzir.');
    }
    else if (!state.hasKey) say('Abra Opções para informar a chave de API e autorizar o envio dos textos.', true);
    else if (replacing !== null) say(state.prefs.keepOriginal ? 'Enter comenta o original e insere a tradução.' : 'Enter troca o trecho pela tradução.');
    else if (state.prefs.direct) say('Modo direto: o que você escreve, muda ou apaga aqui vale no Overleaf.');
    else say('Enter insere. Tab edita o inglês.');
  }
  function setReady(value) {
    ready = value;
    $('insert').disabled = !value;
    $('insert').textContent = replacing !== null || editing !== null ? 'Trocar' : 'Inserir';
  }
  function renderSelection() {
    $('useSelection').hidden = !hasSelection || replacing !== null;
    $('selLabel').hidden = $('reviewSelection').hidden = $('editSelection').hidden = !hasSelection;
    $('keepRow').hidden = replacing === null;
    $('launcher').textContent = hasSelection ? 'Traduzir seleção' : 'PT → EN';
  }
  function applyPrefs() {
    $('direct').checked = state.prefs.direct;
    $('keep').checked = state.prefs.keepOriginal;
    $('panel').style.setProperty('--alpha', state.prefs.opacity / 100);
  }
  async function refresh() {
    try {
      state = await background('state');
      applyPrefs();
      renderContext();
      if (!job && !input.value.trim()) idleHint();
    } catch (e) { say(e.message, true); }
  }

  // ---------- tradução ----------
  const isDirect = () => state.prefs.direct && replacing === null;

  function cancelJob() {
    clearTimeout(timer);
    const old = job;
    job = null;
    command = '';
    editing = null;
    review = null;
    old?.port?.disconnect();
    output.readOnly = false;
    showChoices([]);
    $('diff').hidden = true;
  }
  function reset() {
    dropVoice();
    voiced = false;
    cancelJob();
    output.value = '';
    input.value = stash;
    stash = '';
    replacing = null;
    segs = [];
    tail = '';
    setReady(false);
    renderSelection();
    idleHint();
  }

  // near: frase já inserida em volta da qual ler o contexto. onDone recebe a tradução completa.
  function translate(source, onDone, { near, unit } = {}) {
    cancelJob();
    setReady(false);
    if (!source.trim()) { output.value = ''; idleHint(); return; }
    ask('translate', { source: source.trim(), dictated: voiced }, 'Traduzindo…', onDone, { near, unit });
  }

  async function ask(name, message, label, onDone, { near, unit } = {}) {
    if (!state.hasKey) { idleHint(); return; }
    const mine = (job = { unit, port: null });
    output.value = '';
    output.readOnly = true;
    say(label);
    const around = await editor('read', { nearby: PTEN.NEARBY, near, preamble: name === 'command' });
    if (job !== mine) return;
    mine.port = askAI(name, { ...message, before: around.before || '', after: around.after || '', preamble: around.preamble || '' }, (m) => {
      if (job !== mine) return;
      if (m.error) {
        job = null;
        output.readOnly = false;
        say(m.error, true);
        return;
      }
      output.value = m.text;
      if (!m.done) return;
      job = null;
      output.readOnly = false;
      onDone(m.text);
    });
  }
  // ---------- comandos ----------
  const EMPTY_COMMAND = /(?:^|\n)\s*\/\s*(?:latex)?\s*$/i; // só a barra ou /latex, sem o pedido
  const commandHint = () => (EMPTY_COMMAND.test(input.value)
    ? (hasSelection ? 'Escreva o que mudar no trecho selecionado e aperte Enter.' : 'Escreva o pedido e aperte Enter.')
    : hasSelection
    ? 'Comando: Enter altera o trecho selecionado.' : 'Comando: aperte Enter para gerar o LaTeX.');
  const typedCommand = () => (replacing === null && input.value.trim().startsWith('/') ? input.value.trim() : '');

  function showChoices(paths) {
    $('choices').hidden = !paths.length;
    output.hidden = !!paths.length;
    $('choices').replaceChildren(...paths.map((path) => {
      const b = make('button', { textContent: path });
      const text = command;
      b.addEventListener('click', () => { runCommand(text, path); input.focus(); });
      return b;
    }));
  }

  async function listFigures() {
    const res = await fetch(`/project/${projectId}/entities`);
    if (!res.ok) throw new Error();
    return (await res.json()).entities.map((e) => e.path.replace(/^\//, '')).filter(PTEN.isFigure);
  }

  async function runCommand(text, figure) {
    cancelJob();
    setReady(false);
    output.value = '';
    if (!state.hasKey) { idleHint(); return; }
    if (EMPTY_COMMAND.test(text)) { say(commandHint()); return; }
    command = text;
    const mine = (job = { port: null });
    const { selected } = await editor('read', { nearby: 1 });
    if (job !== mine) return;
    if (selected?.trim()) { editSelected(text, selected, mine); return; }
    job = null;
    const query = figure ? null : PTEN.figureQuery(text);
    if (query !== null) {
      job = mine;
      say('Procurando a figura no projeto…');
      const paths = await listFigures().catch(() => null);
      if (job !== mine) return;
      job = null;
      if (!paths) { say('Não consegui listar os arquivos do projeto.', true); return; }
      if (!paths.length) { say('Este projeto não tem figuras. Envie a imagem ao Overleaf primeiro.', true); return; }
      const found = PTEN.findFigures(query, paths);
      if (found.length !== 1) {
        showChoices(found.length ? found : paths);
        if (found.length) say('Mais de uma figura combina. Escolha uma.');
        else say(query ? `Não achei uma figura "${query}". Estas são as do projeto.` : 'Qual figura?', !!query);
        return;
      }
      [figure] = found;
    }
    ask('command', { command: text, figure, dictated: voiced }, 'Gerando o LaTeX…', () => {
      setReady(true);
      say(figure ? `Figura: ${figure}. Enter insere.` : 'Confira o LaTeX. Enter insere.');
    });
  }

  // Com um trecho selecionado, o comando altera o trecho em vez de inserir algo novo.
  async function editSelected(text, selected, mine) {
    editing = selected;
    say('Alterando o trecho selecionado…');
    const figures = selected.includes('\\includegraphics') ? await listFigures().catch(() => []) : [];
    if (job !== mine) return;
    const passage = selected.trim();
    ask('edit', { command: text, passage, figures, dictated: voiced }, 'Alterando o trecho selecionado…', (result) => {
      if (result.trim() === passage) { say('O trecho não mudou. Tente explicar o pedido de outro jeito.', true); return; }
      showDiff(passage, result);
      setReady(true);
      say('Confira a alteração. Enter troca o trecho.');
    });
  }

  function showDiff(before, after) {
    const edit = make('button', { className: 'line', textContent: 'Editar o resultado' });
    edit.addEventListener('click', () => { $('diff').hidden = true; output.hidden = false; output.focus(); });
    $('diff').replaceChildren(...PTEN.diffWords(before, after)
      .map(({ type, text }) => (type === 'same' ? text : make(type === 'del' ? 'del' : 'ins', { textContent: text }))), edit);
    output.hidden = true;
    $('diff').hidden = false;
    $('diff').querySelector('del, ins')?.scrollIntoView({ block: 'center' });
  }

  // Botão "Alterar": abre um comando no campo, guardando o que estava escrito.
  function startEdit() {
    if (replacing !== null) reset();
    closeReview();
    view('main');
    dropVoice();
    cancelJob();
    setReady(false);
    output.value = '';
    const text = input.value.trim();
    if (EMPTY_COMMAND.test(text)) input.value = text.replace(/\/\s*(?:latex)?$/i, '/latex ');
    else if (isDirect()) {
      const unit = nextUnit();
      if (!unit?.text.startsWith('/')) {
        // A frase ainda não inserida espera a alteração terminar.
        const cut = unit?.kind === 'tail' ? text.lastIndexOf(unit.text) : -1;
        if (cut >= 0) stash = text.slice(cut);
        const kept = cut >= 0 ? text.slice(0, cut).trimEnd() : text;
        input.value = kept ? `${kept}\n/latex ` : '/latex ';
      }
    } else if (!text.startsWith('/')) { stash = text; input.value = '/latex '; }
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    say(commandHint());
  }
  $('editSelection').addEventListener('click', startEdit);

  // ---------- revisão ----------
  let reviewPort = null;
  let suggestions = []; // { id, original, replacement, reason, kind }

  function view(name) {
    for (const id of ['main', 'review', 'drawer']) $(id).hidden = id !== name;
    $('tools').textContent = name === 'drawer' ? 'Voltar' : 'Contexto';
  }
  function reviewSay(text, error = false) {
    $('reviewStatus').textContent = text;
    $('reviewStatus').classList.toggle('error', error);
  }
  function closeReview() {
    const port = reviewPort;
    reviewPort = null;
    port?.disconnect();
    suggestions = [];
    if (!$('review').hidden) view('main');
  }

  // Sem sugestões pendentes, volta à tela principal e devolve o cursor ao editor.
  function endReview(text, error = false) {
    closeReview();
    say(text, error);
    editor('focus');
  }

  async function startReview() {
    closeReview();
    dropVoice();
    if (!state.hasKey) { view('main'); idleHint(); return; }
    const at = await editor('read', { nearby: PTEN.NEARBY });
    if (!at.selected?.trim()) {
      view('main');
      if (at.error) sayProblem(at.error);
      else say('Selecione no Overleaf o trecho que quer revisar.', true);
      return;
    }
    if (replacing !== null) reset();
    const anchor = ++nextLink;
    await editor('anchor', { id: anchor });
    renderSuggestions();
    view('review');
    reviewSay('Revisando…');
    const port = askAI('review', { passage: at.selected, before: at.before, after: at.after }, async (m) => {
      if (reviewPort !== port || (!m.done && !m.error)) return;
      if (m.error) { reviewPort = null; reviewSay(m.error, true); return; }
      const items = m.items.map((s) => ({ ...s, id: ++nextLink }));
      const tracked = await editor('track', { anchor, items: items.map(({ id, start, end }) => ({ id, start, end })) });
      if (reviewPort !== port) return;
      reviewPort = null;
      if (tracked.error) { reviewSay('O trecho mudou durante a revisão. Selecione e revise de novo.', true); return; }
      suggestions = items;
      renderSuggestions();
      const left = m.dropped ? ` ${m.dropped} não pude localizar no texto.` : '';
      if (items.length) reviewSay(`${items.length} ${items.length > 1 ? 'sugestões' : 'sugestão'}.${left}`);
      else endReview(`Nada a corrigir neste trecho.${left}`);
    });
    reviewPort = port;
  }

  function renderSuggestions() {
    $('acceptAll').hidden = !suggestions.length;
    $('suggestionsList').replaceChildren(...suggestions.map((s) => {
      const card = make('div', { className: 'card' });
      const change = make('button', { className: 'change', title: 'Mostrar no texto' });
      change.append(make('del', { textContent: s.original }), ' → ',
        s.replacement ? make('ins', { textContent: s.replacement }) : make('ins', { textContent: '(cortar)' }));
      change.addEventListener('click', () => editor('reveal', { id: s.id }));
      const yes = make('button', { className: 'accept line', textContent: 'Aceitar' });
      const no = make('button', { className: 'ignore', textContent: 'Ignorar' });
      yes.addEventListener('click', () => accept([s]));
      no.addEventListener('click', () => {
        suggestions = suggestions.filter((x) => x !== s);
        renderSuggestions();
        if (!suggestions.length) endReview('Revisão concluída.');
      });
      card.append(change, make('p', { textContent: `${s.kind === 'error' ? 'Correção' : 'Melhoria'}: ${s.reason}` }), row(yes, no));
      return card;
    }));
  }

  async function accept(list) {
    let done = 0, changed = 0;
    suggestions = suggestions.filter((s) => !list.includes(s)); // evita aceitar duas vezes
    renderSuggestions();
    for (const s of list) {
      const { error } = await editor('relink', { ids: [s.id], text: s.replacement, link: ++nextLink, exact: true });
      if (!error) done++;
      else if (['edited', 'gone', 'missing'].includes(error)) changed++;
      else {
        suggestions = [...suggestions, ...list.slice(list.indexOf(s))];
        renderSuggestions();
        reviewSay(INSERT_ERRORS[error] || error, true);
        return;
      }
    }
    const what = `${done} ${done === 1 ? 'mudança feita' : 'mudanças feitas'} no Overleaf.`;
    (suggestions.length ? reviewSay : endReview)(changed ? `${what} Fora, porque o trecho mudou: ${changed}.` : what, changed > 0);
  }
  $('acceptAll').addEventListener('click', () => accept(suggestions));
  $('reviewBack').addEventListener('click', () => { closeReview(); input.focus(); });
  $('reviewSelection').addEventListener('click', startReview);

  // ---------- ditado ----------
  // O áudio é reconhecido pelo serviço de voz do próprio navegador.
  const VOICE_ERRORS = {
    'not-allowed': 'O microfone está bloqueado para o Overleaf. Libere no ícone ao lado do endereço da página.',
    'service-not-allowed': 'O reconhecimento de voz está desativado neste navegador.',
    'audio-capture': 'Não encontrei um microfone.',
    network: 'O reconhecimento de voz precisa de internet e não respondeu.',
    'language-not-supported': 'Este navegador não reconhece português por voz.',
  };

  function renderVoice() {
    for (const [id, label] of [['dictate', '🎤 Ditar texto'], ['dictateCommand', '🎤 Ditar comando']]) {
      const on = voice?.id === id;
      $(id).textContent = on ? '■ Parar' : label;
      $(id).classList.toggle('on', on);
    }
  }

  function dropVoice() {
    const old = voice;
    voice = null;
    old?.rec.abort();
    renderVoice();
  }

  function startVoice(id) {
    if (voice) { voice.rec.stop(); return; }
    if (!state.hasKey) { idleHint(); return; }
    const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    if (!Recognition) { say('Este navegador não oferece reconhecimento de voz.', true); return; }
    if (replacing !== null) reset();
    cancelJob();
    setReady(false);
    output.value = '';
    const isCommand = id === 'dictateCommand';
    const rec = new Recognition();
    const mine = { id, rec, isCommand, heard: '', error: '', original: input.value, before: '', after: '' };
    if (!isCommand) {
      mine.before = input.value.slice(0, input.selectionStart);
      mine.after = input.value.slice(input.selectionEnd);
    } else mine.before = isDirect() && input.value.trim() ? `${input.value.trimEnd()}\n/` : '/';

    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      if (voice !== mine) return;
      const heard = Array.from(e.results, (r) => r[0].transcript).join(' ');
      if (heard === mine.heard) return;
      mine.heard = heard;
      const { value, caret } = PTEN.placeDictation(mine.before, mine.heard, mine.after, isCommand);
      input.value = value;
      input.setSelectionRange(caret, caret);
      input.scrollTop = input.scrollHeight;
      if (isCommand) return;
      cancelJob();
      setReady(false);
      output.value = '';
      idleHint();
      timer = setTimeout(() => translateSpeech(mine), SPEECH_PAUSE);
    };
    rec.onerror = (e) => { mine.error = e.error; };
    rec.onend = () => { if (voice === mine) finishVoice(mine); };
    voice = mine;
    renderVoice();
    idleHint();
    input.focus();
    try { rec.start(); } catch (e) { dropVoice(); say(`Não consegui iniciar o ditado: ${e.message}`, true); }
  }

  // A pessoa parou de falar: traduz o que já foi dito, mas continua ouvindo.
  function translateSpeech(mine) {
    if (!mine.heard.trim()) return;
    mine.sent = mine.heard;
    voiced = true;
    if (isDirect()) syncDirect(true);
    else preview();
  }

  function finishVoice({ heard, sent, error, isCommand, original }) {
    voice = null;
    renderVoice();
    if (sent && sent === heard && (job || ready)) { // já traduzido na pausa
      if (ready) say('Confira o que foi ditado. Enter insere.');
      return;
    }
    if (!heard.trim()) {
      input.value = original;
      say(VOICE_ERRORS[error] || 'Não ouvi nada. Tente de novo.', true);
      return;
    }
    voiced = true;
    if (isDirect()) syncDirect(true);
    else if (isCommand) {
      if (original.trim() && !original.trim().startsWith('/')) stash = original.trim(); // volta depois do comando
      runCommand(typedCommand());
    } else preview();
  }

  // Traduz o trecho selecionado no editor. Devolve false se não houver seleção.
  async function useSelection() {
    const { selected } = await editor('read', { nearby: 1 });
    if (!selected?.trim()) return false;
    closeReview();
    view('main');
    input.focus();
    if (replacing === selected && input.value.trim()) return true;
    if (state.prefs.direct && replacing === null) nextUnit();
    const keep = replacing !== null ? stash : state.prefs.direct ? tail : input.value.trim();
    reset();
    stash = keep;
    replacing = selected;
    input.value = selected.trim();
    renderSelection();
    preview();
    return true;
  }
  const preview = () => translate(input.value, () => { setReady(true); idleHint(); });

  function onInput() {
    dropVoice(); // quem digita assume o texto
    if (!input.value.trim()) voiced = false;
    if (isDirect()) { syncDirect(); return; }
    cancelJob();
    setReady(false);
    if (!input.value.trim()) { output.value = ''; idleHint(); return; }
    if (typedCommand()) { output.value = ''; say(commandHint()); return; }
    timer = setTimeout(preview, PAUSE);
  }

  const INSERT_ERRORS = {
    readonly: 'Este projeto está em modo somente leitura.',
    moved: 'O cursor se moveu durante a inserção. Tente de novo.',
    edited: 'Você mudou essa frase no Overleaf, então não mexi nela.',
    missing: 'Essa frase já não estava no arquivo aberto. Nada mudou no Overleaf.',
    gone: 'Não achei no Overleaf as frases vizinhas a esta.',
    'no-editor': 'Não encontrei o editor. Abra um arquivo .tex ou recarregue a página.',
  };
  const sayProblem = (problem) => say(INSERT_ERRORS[problem] || `Não consegui alterar o documento: ${problem}`, true);

  // Conferência: insere (ou troca) o que está na tela.
  async function commit() {
    if (!ready || !output.value.trim()) return;
    dropVoice();
    if (review) {
      const unit = review, text = output.value.trim();
      cancelJob();
      setReady(false);
      output.value = '';
      await apply(unit, text);
      if (!nextUnit()) voiced = false; // se algo ficou por inserir, continua exigindo conferência
      return;
    }
    ready = false; // evita inserção dupla
    const at = await editor('read', { nearby: 1 });
    let problem = at.error, done = '';
    const target = editing ?? replacing;
    if (!problem && target !== null && at.selected !== target) {
      setReady(true);
      say('A seleção no editor mudou. Selecione o trecho de novo ou use Limpar.', true);
      return;
    }
    if (!problem) {
      const commented = replacing !== null && state.prefs.keepOriginal
        ? PTEN.commentOut(at.linePrefix, replacing, output.value) : null;
      const line = `${at.linePrefix}${at.selected}`.split('\n').pop();
      const text = editing !== null ? PTEN.keepEdges(editing, output.value) : command ? PTEN.joinCommand(line, output.value, at.after) : commented ?? (replacing !== null ? PTEN.keepEdges(replacing, output.value) : joined(at, output.value));
      done = commented !== null ? 'Original comentado e tradução inserida.' : target !== null ? 'Trecho trocado.' : 'Inserido.';
      problem = (await editor('insert', { ...at, text, replace: target !== null })).error;
    }
    if (problem) {
      setReady(true);
      sayProblem(problem);
      return;
    }
    const swapped = target !== null;
    if (command && isDirect()) {
      // As frases já ligadas ao documento continuam na janela; só o comando sai.
      const typed = command;
      voiced = false;
      cancelJob();
      input.value = [input.value.slice(0, input.value.lastIndexOf(typed)).trimEnd(), stash].filter(Boolean).join(' ');
      stash = '';
      tail = '';
      output.value = '';
      setReady(false);
    } else reset();
    say(done);
    if (swapped) editor('focus'); // pronto para selecionar o próximo trecho
    else input.focus();
  }
  const joined = (at, text) => PTEN.joinInsertion(at.selected ? at.selected.slice(-1) : at.before, text, at.after);

  // ---------- comandos dentro do texto ----------
  // O aviso fica fora do painel porque quem usa o comando está escrevendo no editor, talvez com a janela fechada.
  const inlineJobs = new Map(); // comentário -> pedido em andamento
  let noticeTimer = 0;
  function notice(text, error = false) {
    clearTimeout(noticeTimer);
    $('notice').textContent = text;
    $('notice').hidden = !text;
    $('notice').classList.toggle('error', error);
    if (error) noticeTimer = setTimeout(() => notice(''), 15000);
  }
  $('notice').addEventListener('click', () => notice(''));

  const INLINE_ERRORS = {
    edited: 'Você mudou o texto gerado, então ele foi mantido. Para gerar de novo, apague-o e aperte Enter no fim do comentário.',
    unknown: 'Já há texto abaixo deste comentário. Se for uma tradução antiga, apague-a. Para continuar, aperte Enter de novo no fim do comentário.',
    gone: 'O comentário não está mais no arquivo aberto. Nada foi inserido.',
    readonly: INSERT_ERRORS.readonly,
    'no-editor': INSERT_ERRORS['no-editor'],
  };

  async function runInline({ id, kind, source, problem }) {
    inlineJobs.get(id)?.port?.disconnect();
    const mine = { port: null };
    inlineJobs.set(id, mine);
    const active = () => inlineJobs.get(id) === mine;
    const fail = (text) => { if (active()) { inlineJobs.delete(id); notice(text, true); } };
    if (problem) { fail(INLINE_ERRORS[problem]); return; }
    const isLatex = kind === 'latex';
    notice(isLatex ? 'Gerando o LaTeX…' : 'Traduzindo…');
    try {
      if (!(await background('state')).hasKey) throw new Error('Abra Opções para informar a chave de API e autorizar o envio dos textos.');
      const command = `/latex ${source.replace(/^\/\s*(?:latex\s+)?/i, '')}`;
      const figure = isLatex ? await inlineFigure(command) : undefined;
      const around = await editor('read', { nearby: PTEN.NEARBY, near: id, preamble: isLatex });
      if (!active()) return;
      const context = { before: around.before || '', after: around.after || '', preamble: around.preamble || '' };
      mine.port = askAI(isLatex ? 'command' : 'translate', { ...(isLatex ? { command, figure } : { source, to: kind === 'en-pt' ? 'pt' : 'en' }), ...context }, async (m) => {
        if (!active()) return;
        if (m.error) { fail(m.error); return; }
        if (!m.done) return;
        if (!m.text) { fail('A IA não devolveu texto. Nada foi inserido.'); return; }
        const { error } = await editor('inline', { id, source, text: m.text });
        if (error) { fail(INLINE_ERRORS[error] || `Não consegui alterar o documento: ${error}`); return; }
        if (!active()) return;
        inlineJobs.delete(id);
        if (!inlineJobs.size && !$('notice').classList.contains('error')) notice('');
      });
    } catch (e) { fail(e.message); }
  }

  // No texto não há lista para escolher: ou a figura é uma só, ou o aviso diz quais existem.
  async function inlineFigure(command) {
    const query = PTEN.figureQuery(command);
    if (query === null) return undefined;
    const paths = await listFigures().catch(() => { throw new Error('Não consegui listar os arquivos do projeto.'); });
    if (!paths.length) throw new Error('Este projeto não tem figuras. Envie a imagem ao Overleaf primeiro.');
    const found = PTEN.findFigures(query, paths);
    if (found.length === 1) return found[0];
    const list = found.length ? found : paths;
    throw new Error(`${found.length ? 'Mais de uma figura combina' : 'Não achei essa figura'}. Escreva no comentário o nome de uma destas: ${list.slice(0, 6).join(', ')}${list.length > 6 ? '…' : ''}`);
  }
  document.addEventListener('pten:inline', (evt) => runInline(JSON.parse(evt.detail)));

  // ---------- modo direto ----------
  // O campo fica ligado ao documento: frase nova entra, frase alterada é retraduzida, frase apagada some.
  const sameUnit = (u, v) => u && v && u.kind === v.kind && u.index === v.index
    && u.ids.join() === v.ids.join() && (u.kind === 'tail' ? v.text.startsWith(u.text) : u.text === v.text);

  function nextUnit() {
    const m = PTEN.matchSegments(segs, input.value, tail);
    tail = m.tail;
    const unit = { index: m.index, ids: m.removed.map((s) => s.id) };
    if (m.edit) return { ...unit, kind: 'edit', text: m.edit };
    if (unit.ids.length) return { ...unit, kind: 'delete', text: '' };
    if (!m.tail) return null;
    const [text, cmd] = PTEN.splitCommand(m.tail);
    return text ? { ...unit, kind: 'tail', text } : { ...unit, kind: 'command', text: cmd };
  }

  function syncDirect(force = false) {
    const unit = nextUnit();
    if (applying || (job && sameUnit(job.unit, unit))) return; // ao terminar, verifica de novo
    cancelJob();
    setReady(false);
    output.value = '';
    if (!unit) { idleHint(); return; }
    if (unit.kind === 'command') {
      if (force) runCommand(unit.text);
      else say(commandHint());
    } else if (unit.text.startsWith('/')) say('Escreva comandos no fim do texto.', true);
    else if (unit.kind === 'delete') timer = setTimeout(() => apply(unit), 300);
    else if (force) translateUnit(unit);
    else if (voiced || PTEN.endsSentence(unit.text)) timer = setTimeout(() => translateUnit(unit), PAUSE);
    else say(unit.ids.length ? 'O Overleaf muda quando você terminar ou apagar a frase.' : 'Termine a frase ou aperte Enter.');
  }

  function translateUnit(unit) {
    const near = unit.kind === 'edit' ? unit.ids[0] ?? segs[unit.index - 1]?.id ?? segs[unit.index]?.id : undefined;
    translate(unit.text, (text) => {
      if (!voiced) { apply(unit, text); return; }
      review = unit;
      setReady(true);
      say('Confira o que foi ditado. Enter insere.');
    }, { near, unit });
  }

  async function apply(unit, text) {
    applying = true;
    const link = ++nextLink;
    let problem;
    if (unit.kind === 'tail') {
      const at = await editor('read', { nearby: 1 });
      problem = at.error || (await editor('insert', { ...at, text: joined(at, text), replace: false, link })).error;
    } else {
      problem = (await editor('relink', {
        ids: unit.ids, text, link, after: segs[unit.index - 1]?.id, before: segs[unit.index + unit.ids.length]?.id,
      })).error;
    }
    applying = false;
    if (problem && problem !== 'edited' && problem !== 'missing') { sayProblem(problem); return; }
    segs.splice(unit.index, unit.ids.length, ...(unit.text ? [{ id: link, pt: unit.text }] : []));
    if (unit.kind === 'tail') tail = '';
    const next = nextUnit();
    if (next) syncDirect();
    if (problem) sayProblem(problem);
    else if (!next) say(unit.kind === 'tail' ? 'Frase inserida.' : unit.kind === 'edit' ? 'Frase trocada no Overleaf.' : 'Apagado também no Overleaf.');
  }

  // Se nenhuma frase da janela existe mais no arquivo aberto (outro arquivo, por exemplo), tira-as do campo.
  input.addEventListener('focus', async () => {
    if (!segs.length || applying || job) return;
    const before = input.value;
    const alive = await editor('alive', { ids: segs.map((s) => s.id) });
    if (!Array.isArray(alive) || alive.length || input.value !== before) return;
    nextUnit();
    segs = [];
    input.value = tail;
  });

  input.addEventListener('input', onInput);
  output.addEventListener('input', () => dropVoice()); // quem corrige o inglês encerra o ditado
  output.addEventListener('input', () => setReady(!job && (!!command || !!review || !isDirect()) && !!output.value.trim()));
  for (const field of [input, output]) {
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { show(false); return; }
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      if (ready) commit();
      else if (voice) voice.rec.stop();
      else if (job && command) return;
      else if (isDirect()) syncDirect(true);
      else if (typedCommand()) runCommand(typedCommand());
      else if (!job) preview();
    });
  }
  $('insert').addEventListener('click', () => commit());
  $('clear').addEventListener('click', () => { reset(); input.focus(); });
  $('keep').addEventListener('change', async (e) => {
    state.prefs.keepOriginal = e.target.checked;
    if (ready) idleHint();
    await background('savePrefs', { prefs: { keepOriginal: e.target.checked } }).catch((err) => say(err.message, true));
  });
  $('direct').addEventListener('change', async (e) => {
    dropVoice();
    voiced = false;
    cancelJob();
    nextUnit();
    input.value = segs.length ? tail : input.value; // o que já foi inserido não entra de novo
    segs = [];
    tail = '';
    state.prefs.direct = e.target.checked;
    idleHint();
    if (input.value.trim()) onInput();
    await background('savePrefs', { prefs: { direct: e.target.checked } }).catch((err) => say(err.message, true));
  });

  // ---------- abrir, fechar, mover ----------
  function place(box) {
    const p = $('panel');
    const w = Math.min(box?.w || 440, innerWidth - 16), h = Math.min(box?.h || 330, innerHeight - 16);
    p.style.width = `${w}px`;
    p.style.height = `${h}px`;
    p.style.left = `${Math.max(8, Math.min(box?.x ?? innerWidth - w - 24, innerWidth - w - 8))}px`;
    p.style.top = `${Math.max(8, Math.min(box?.y ?? innerHeight - h - 24, innerHeight - h - 8))}px`;
  }
  function saveBox() {
    const r = $('panel').getBoundingClientRect();
    const box = { x: r.left, y: r.top, w: r.width, h: r.height };
    if (!r.width || JSON.stringify(box) === JSON.stringify(state.prefs.box)) return;
    state.prefs.box = box;
    background('savePrefs', { prefs: { box } }).catch(() => {});
  }
  async function show(open, { selection = true } = {}) {
    if (!open) {
      dropVoice();
      saveBox();
      $('panel').hidden = true;
      $('launcher').hidden = false;
      return;
    }
    await refresh();
    $('panel').hidden = false;
    $('launcher').hidden = true;
    place(state.prefs.box);
    input.focus();
    if (selection && !(await useSelection()) && replacing !== null) reset();
  }
  $('launcher').addEventListener('click', () => show(true));
  $('close').addEventListener('click', () => show(false));
  $('options').addEventListener('click', () => background('openOptions').catch((e) => say(e.message, true)));
  $('useSelection').addEventListener('click', useSelection);
  for (const id of ['dictate', 'dictateCommand']) $(id).addEventListener('click', () => startVoice(id));
  renderVoice();
  $('title').title = `Tradutor PT → EN, versão ${chrome.runtime.getManifest().version}`;
  let selectionTimer = 0;
  document.addEventListener('pten:selection', (evt) => {
    const selected = Number(evt.detail) > 0;
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => {
      hasSelection = selected;
      renderSelection();
      if (typedCommand() && !job && !ready && !voice && $('choices').hidden) say(commandHint());
    }, 150);
  });
  chrome.runtime.onMessage.addListener(async (m) => {
    if (m.type !== 'toggle') {
      if ($('panel').hidden) await show(true, { selection: false });
      if (m.type === 'review') { startReview(); return; }
      if (m.type === 'edit') { startEdit(); return; }
      closeReview();
      view('main');
      startVoice(m.type);
      return;
    }
    if (!$('panel').hidden && !$('useSelection').hidden) useSelection();
    else show($('panel').hidden);
  });
  window.addEventListener('focus', () => { if (!$('panel').hidden) refresh(); });
  window.addEventListener('resize', () => { if (!$('panel').hidden) place(state.prefs.box); });

  $('drag').addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, label')) return;
    const r = $('panel').getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => place({ x: ev.clientX - dx, y: ev.clientY - dy, w: r.width, h: r.height });
    $('drag').setPointerCapture(e.pointerId);
    $('drag').addEventListener('pointermove', move);
    $('drag').addEventListener('pointerup', () => $('drag').removeEventListener('pointermove', move), { once: true });
  });
  $('panel').addEventListener('pointerup', saveBox);

  // ---------- contexto e glossário ----------
  $('tools').addEventListener('click', () => {
    const open = $('drawer').hidden;
    closeReview();
    view(open ? 'drawer' : 'main');
  });
  function ctxSay(text, error = false) {
    $('ctxStatus').textContent = text;
    $('ctxStatus').classList.toggle('error', error);
  }
  async function saveProject(patch) {
    Object.assign(state.project, patch);
    renderContext();
    await background('saveProject', { patch }).catch((e) => ctxSay(e.message, true));
  }
  function row(...children) {
    const div = document.createElement('div');
    div.className = 'row';
    div.append(...children);
    return div;
  }
  function make(tag, props) { return Object.assign(document.createElement(tag), props); }

  function renderContext() {
    const { files, glossary, source, updated } = state.project;
    $('files').replaceChildren(...files.map((f, i) => {
      const box = make('input', { type: 'checkbox', checked: f.on, id: `file${i}` });
      box.addEventListener('change', () => saveProject({ files: files.map((x, j) => (j === i ? { ...x, on: box.checked } : x)) }));
      const label = make('label', { htmlFor: `file${i}`, textContent: f.name });
      const name = make('span', {});
      name.append(label);
      return row(box, name, make('small', { textContent: `${Math.ceil(f.text.length / 1000)} mil caracteres` }));
    }));
    if (files.length) {
      const { skipped, chars } = PTEN.packFiles(files, PTEN.CONTEXT_LIMIT);
      const from = source === projectId ? 'deste projeto' : 'de outro projeto';
      const total = `${Math.ceil(chars / 1000)} mil caracteres ${from}, lidos em ${new Date(updated).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.`;
      ctxSay(skipped.length ? `${total} Não couberam no limite: ${skipped.join(', ')}.` : total, skipped.length > 0);
    }
    $('suggest').disabled = !files.some((f) => f.on);
    $('terms').replaceChildren(...glossary.map((t) => {
      const del = make('button', { textContent: 'Remover' });
      del.addEventListener('click', () => saveProject({ glossary: glossary.filter((x) => x !== t) }));
      return row(make('span', { textContent: `${t.pt} → ${t.en}` }), del);
    }));
  }

  async function loadFrom(id) {
    if (!id) { ctxSay('Esse link não parece ser de um projeto do Overleaf.', true); return; }
    ctxSay('Lendo o projeto…');
    try {
      const res = await fetch(`/project/${id}/download/zip`);
      if (!res.ok) throw new Error(`O Overleaf não liberou o projeto (erro ${res.status}).`);
      const texts = await PTEN.readZipText(await res.arrayBuffer(), (n) => /\.(tex|md|txt)$/i.test(n));
      if (!texts.length) throw new Error('Não encontrei arquivos .tex nesse projeto.');
      const old = new Map(state.project.files.map((f) => [f.name, f.on]));
      await saveProject({ source: id, updated: Date.now(), files: texts.map((f) => ({ ...f, on: old.get(f.name) ?? true })) });
    } catch (e) { ctxSay(e.message, true); }
  }
  $('load').addEventListener('click', () => loadFrom(projectId));
  $('loadOther').addEventListener('click', () => loadFrom(PTEN.projectIdFrom($('other').value)));

  const addTerms = (terms) => saveProject({ glossary: PTEN.mergeGlossary(state.project.glossary, terms) });
  $('termForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!$('pt').value.trim() || !$('en').value.trim()) return;
    addTerms([{ pt: $('pt').value, en: $('en').value }]);
    $('pt').value = $('en').value = '';
    $('pt').focus();
  });
  $('addTerm').addEventListener('click', () => {
    const picked = (f) => f.value.slice(f.selectionStart, f.selectionEnd).trim();
    $('pt').value = picked(input);
    $('en').value = picked(output);
    $('tools').click();
    ($('pt').value ? $('en') : $('pt')).focus();
  });
  $('suggest').addEventListener('click', () => {
    const box = $('suggestions');
    box.textContent = 'Procurando termos…';
    $('suggest').disabled = true;
    let finished = false;
    askAI('glossary', {}, (m) => {
      if (finished) return;
      finished = true;
      $('suggest').disabled = false;
      if (m.error) { box.textContent = m.error; return; }
      box.replaceChildren(...m.terms.map((t) => {
        const yes = make('button', { textContent: 'Aceitar', className: 'accept line' });
        const no = make('button', { textContent: 'Ignorar' });
        const line = row(make('span', { textContent: `${t.pt} → ${t.en}` }), yes, no);
        yes.addEventListener('click', () => { addTerms([t]); line.remove(); });
        no.addEventListener('click', () => line.remove());
        return line;
      }));
      if (!m.terms.length) box.textContent = 'Nenhum termo novo encontrado.';
    });
  });
})();
