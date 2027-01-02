// Controla o painel: digitação, tradução, conferência e inserção.
(() => {
  const { PTEN } = globalThis;
  const projectId = PTEN.projectIdFrom(location.href);
  const FIREFOX = chrome.runtime.getURL('').startsWith('moz-');
  // O Firefox põe a extensão também nas páginas já abertas. Se ela foi recarregada, a janela de antes ainda está lá, mas não responde mais.
  const old = document.querySelector('pten-panel');
  if (!projectId || (old && (!FIREFOX || !old.dispatchEvent(new Event('pten:alive', { cancelable: true }))))) return;
  old?.remove();

  const PAUSE = 800; // ms sem digitar antes de traduzir
  const SPEECH_PAUSE = 1500; // ms sem falar antes de traduzir o ditado
  const host = document.createElement('pten-panel');
  host.addEventListener('pten:alive', (e) => e.preventDefault());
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
  let pieces = []; // conferência: o que já foi traduzido no campo, para traduzir só o que mudar
  const history = []; // últimos textos e comandos, só nesta página: { text, pieces, to }
  let recalled = null; // posição em history do texto que está no campo, enquanto ele não muda
  let to = 'en'; // idioma de destino do que está no campo
  let typedTo = 'en'; // o escolhido para o que se digita; numa seleção, o texto decide
  let redo = null; // como refazer o que está na tela: { name, message, options, show, seen, other }
  let freshening = null; // atualização do contexto em andamento: { done, dropped }
  let triedAt = 0; // última tentativa de atualizar o contexto
  let citeAsked = ''; // citação à espera do aceite para enviar as referências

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
  let saves = 0, saving = 0; // gravações já pedidas, e as que ainda não terminaram
  async function background(type, data = {}) {
    if (!chrome.runtime?.id) throw new Error(STALE);
    const save = type.startsWith('save');
    if (save) { saves++; saving++; }
    try {
      const res = await chrome.runtime.sendMessage({ type, projectId, ...data });
      if (res.error) throw new Error(res.error);
      return res.data;
    } finally { if (save) saving--; }
  }
  function askAI(name, message, on) {
    if (!chrome.runtime?.id) { on({ error: STALE }); return null; }
    const port = chrome.runtime.connect({ name });
    if (name !== 'glossary') state.asked = Date.now();
    port.onMessage.addListener((m) => {
      if (m.done || m.error) { port.disconnect(); renderSpend(m.spend); }
      on(m);
    });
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
    if (voice && !voice.on) say('Se o Firefox pedir, aceite o microfone e o download do reconhecimento de voz, feito uma vez só. A fala é transcrita no seu computador.');
    else if (voice) {
      say(voice.isCommand ? 'Ouvindo… Enter encerra.' : ready ? 'Enter insere, ou continue falando.' : 'Ouvindo… Faça uma pausa para traduzir.');
    }
    else if (!state.hasKey) say('Abra Opções para informar a chave de API e autorizar o envio dos textos.', true);
    else if (replacing !== null) say(state.prefs.keepOriginal ? 'Enter comenta o original e insere a tradução.' : 'Enter troca o trecho pela tradução.');
    else if (state.prefs.direct) say('Modo direto: o que você escreve, muda ou apaga aqui vale no Overleaf.');
    else say(`Enter insere. Tab edita o ${to === 'en' ? 'inglês' : 'português'}.`);
  }
  function setReady(value) {
    ready = value;
    $('insert').disabled = !value;
    $('insert').textContent = replacing !== null || editing !== null ? 'Trocar' : 'Inserir';
    renderSelection();
  }
  function setDirection(value) {
    to = value;
    const [from, target] = to === 'en' ? ['português', 'inglês'] : ['inglês', 'português'];
    $('direction').textContent = to === 'en' ? 'PT → EN ⇄' : 'EN → PT ⇄';
    input.lang = to === 'en' ? 'pt-BR' : 'en';
    output.lang = to === 'en' ? 'en' : 'pt-BR';
    input.placeholder = `Escreva em ${from}, ou peça LaTeX: /latex <pedido>`;
    input.setAttribute('aria-label', `Texto em ${from}`);
    output.setAttribute('aria-label', `Tradução em ${target}`);
  }
  function renderSelection() {
    $('useSelection').hidden = !hasSelection || replacing !== null;
    $('selLabel').hidden = $('reviewSelection').hidden = $('editSelection').hidden = !hasSelection;
    $('another').hidden = !ready || !redo;
    $('previous').hidden = !ready || !redo?.other;
    $('reviewParagraph').hidden = hasSelection || replacing !== null || !$('another').hidden;
    $('shorten').hidden = $('formal').hidden = !hasSelection || replacing !== null;
    $('keepRow').hidden = replacing === null;
    $('launcher').textContent = hasSelection ? 'Traduzir seleção' : 'PT → EN';
  }
  function renderSpend(spend) {
    if (!spend) return;
    $('spend').hidden = !spend.month;
    $('spend').textContent = `Hoje: ${PTEN.usd(spend.today)}`;
    $('spend').title = `Gasto estimado pelos preços de tabela. Este mês: ${PTEN.usd(spend.month)}. Detalhes em Opções.`;
  }
  function applyPrefs() {
    $('direct').checked = state.prefs.direct;
    $('keep').checked = state.prefs.keepOriginal;
    $('panel').style.setProperty('--alpha', state.prefs.opacity / 100);
  }
  async function refresh() {
    try {
      const seen = saves, busy = saving, { prefs, project } = state, now = await background('state');
      // Se algo mudou aqui enquanto a resposta vinha, ela já chega velha: vale o que está na janela.
      state = busy || seen !== saves ? { ...now, prefs, project } : now;
      applyPrefs();
      renderSpend(state.spend);
      renderContext();
      const name = projectName(); // para reconhecer o projeto ao copiar o glossário dele
      if (state.project.glossary.length && state.project.name !== name) background('saveProject', { patch: { name } }).catch(() => {});
      if (!job && !input.value.trim()) idleHint();
    } catch (e) { say(e.message, true); }
  }

  // ---------- tradução ----------
  const isDirect = () => state.prefs.direct && replacing === null;

  function cancelJob() {
    clearTimeout(timer);
    const old = job;
    job = null;
    redo = null;
    command = '';
    editing = null;
    review = null;
    old?.port?.disconnect();
    output.readOnly = false;
    output.classList.remove('stale');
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
    pieces = [];
    recalled = null;
    setDirection(typedTo);
    setReady(false);
    idleHint();
  }

  // near: frase já inserida em volta da qual ler o contexto. onDone recebe a tradução completa.
  // plan: partes do campo que já têm tradução e ficam como estão.
  function translate(source, onDone, { near, unit, plan } = {}) {
    cancelJob();
    setReady(false);
    if (!source.trim()) { output.value = ''; idleHint(); return; }
    ask('translate', { source: source.trim(), dictated: voiced, to }, to === 'en' ? 'Traduzindo…' : 'Traduzindo para o português…', onDone, { near, unit, plan });
  }

  // carry: o que já foi mostrado, quando se pede outra versão.
  async function ask(name, message, label, onDone, options = {}) {
    const { near, unit, plan, carry } = options;
    if (!state.hasKey) { idleHint(); return; }
    const mine = (job = { unit, port: null });
    const head = plan ? PTEN.joinPieces(plan.head) : '', foot = plan ? PTEN.joinPieces(plan.foot) : '';
    const shown = (text) => (plan ? PTEN.joinPieces([...plan.head, { en: text, gap: plan.gap }, ...plan.foot]) : text);
    // Sem nada a aproveitar, a tradução anterior fica esmaecida até a nova começar a chegar.
    const stale = !!plan && !head && !foot && !!output.value;
    output.classList.toggle('stale', stale);
    if (!stale) output.value = shown('');
    output.readOnly = true;
    say(label);
    await fresh();
    if (job !== mine) return;
    const around = await editor('read', { nearby: PTEN.NEARBY, near, preamble: name !== 'translate' });
    const preamble = name === 'translate' ? '' : around.preamble || await projectPreamble();
    if (job !== mine) return;
    const before = [around.before, head].filter(Boolean).join(/\s$/.test(around.before) ? '' : ' ');
    const after = [foot, around.after].filter(Boolean).join(/^\s/.test(around.after) ? '' : ' ');
    mine.port = askAI(name, { ...message, before, after, preamble }, (m) => {
      if (job !== mine) return;
      if (m.error) {
        job = null;
        if (output.classList.contains('stale')) output.value = '';
        output.classList.remove('stale');
        output.readOnly = false;
        if (carry) { // a versão que estava na tela volta
          redo = { name, message, options, show: onDone, seen: carry.seen, other: null };
          output.value = carry.other;
          onDone(carry.other);
        }
        say(m.error, true);
        return;
      }
      if (!m.text && !m.done) return;
      output.classList.remove('stale');
      output.value = shown(m.text);
      if (!m.done) return;
      job = null;
      output.readOnly = false;
      redo = { name, message, options, show: onDone, seen: carry?.seen || [], other: carry?.other || null };
      onDone(m.text);
    });
  }

  // ---------- outra versão ----------
  function another() {
    if (!ready || !redo || job) return;
    dropVoice();
    const { name, message, options, show: display, seen } = redo, now = output.value;
    const avoid = [...seen.filter((v) => v !== now), now].slice(-3);
    setReady(false);
    $('diff').hidden = true;
    output.hidden = false;
    ask(name, { ...message, avoid }, 'Procurando outra versão…', display, { ...options, carry: { seen: avoid, other: now } });
  }
  function swapVersion() {
    if (!ready || !redo?.other) return;
    const now = output.value;
    output.value = redo.other;
    redo.other = now;
    redo.show(output.value);
  }
  $('another').addEventListener('click', () => { another(); input.focus(); });
  $('previous').addEventListener('click', () => { swapVersion(); input.focus(); });

  $('direction').addEventListener('click', () => {
    setDirection(to === 'en' ? 'pt' : 'en');
    if (replacing === null) typedTo = to;
    pieces = [];
    input.focus();
    if (typedCommand() || isDirect()) return;
    if (input.value.trim()) preview();
    else idleHint();
  });

  // ---------- arquivos do projeto ----------
  // Lidos para o contexto e quando um comando precisa dos pacotes do arquivo principal ou das referências.
  const downloads = new Map(); // id do projeto: { at, files: promessa }
  // Com await, e não com then: no Firefox, a promessa do fetch é da página, e um erro nosso lançado nela chega ilegível.
  async function download(id) {
    const res = await fetch(`/project/${id}/download/zip`, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`O Overleaf não liberou o projeto (erro ${res.status}).`);
    return PTEN.readZipText(await res.arrayBuffer(), (n) => /\.(tex|bib|md|txt)$/i.test(n));
  }
  function readProject(id, maxAge = -1) {
    if (Date.now() - (downloads.get(id)?.at || 0) > maxAge) downloads.set(id, { at: Date.now(), files: download(id) });
    return downloads.get(id).files;
  }
  const forContext = (files) => files.filter((f) => /\.(tex|md|txt)$/i.test(f.name));

  // Troca a cópia dos arquivos de contexto pela versão atual, se isso não encarecer o próximo pedido.
  function freshen() {
    const { files, source, updated } = state.project;
    if (freshening || !source || !files.some((f) => f.on)) return;
    if (!PTEN.shouldRefresh({ now: Date.now(), updated: Math.max(updated, triedAt), asked: state.asked, model: state.prefs.model })) return;
    triedAt = Date.now();
    const mine = (freshening = { dropped: false, done: null });
    mine.done = readProject(source).then(async (all) => {
      const texts = forContext(all), { project } = state;
      if (mine.dropped || project.source !== source || !texts.length) return;
      const old = new Map(project.files.map((f) => [f.name, f.on])), every = project.files.every((f) => f.on);
      // Um arquivo novo só entra sozinho se a pessoa não tinha deixado nenhum de fora.
      await storeProject({ updated: Date.now(), files: texts.map((f) => ({ ...f, on: old.get(f.name) ?? every })) });
    }).catch(() => {}).finally(() => { freshening = null; });
  }
  // Antes de um pedido: espera um pouco pela versão atual. Se ela demorar, vale a cópia antiga até a próxima pausa.
  async function fresh() {
    freshen();
    const mine = freshening;
    if (!mine || mine.dropped) return;
    await Promise.race([mine.done, new Promise((done) => { setTimeout(done, 4000); })]);
    mine.dropped = true;
  }

  // Os pacotes ajudam, mas não são indispensáveis: num projeto pesado, o pedido segue sem eles e o próximo já os encontra.
  const projectPreamble = () => Promise.race([
    readProject(projectId, 600000).then((files) => PTEN.preambleFrom(files.filter((f) => /\.tex$/i.test(f.name)))).catch(() => ''),
    new Promise((done) => { setTimeout(done, 6000, ''); }),
  ]);
  async function findReferences(text) {
    const files = await readProject(projectId, 60000).catch(() => { downloads.delete(projectId); throw new Error('Não consegui ler o projeto para buscar as referências. Tente de novo.'); });
    const bibs = files.filter((f) => /\.bib$/i.test(f.name)), all = bibs.flatMap((f) => PTEN.parseBib(f.text));
    if (!all.length) throw new Error(bibs.length ? 'O arquivo .bib deste projeto está vazio.' : 'Para citar, preciso das referências, e este projeto não tem um arquivo .bib.');
    return { all, picked: PTEN.pickReferences(all, text, 150) };
  }
  const NO_MATCH = 'Não achei essa referência no .bib. Tente com o autor, o ano ou palavras do título.';
  const noMatch = (text) => /^%\s*NO MATCH\b/i.test(text.trim());
  const unknownKeys = (text, refs, passage = '') => {
    const known = new Set([...refs.all.map((r) => r.key), ...PTEN.citedKeys(passage)]);
    return PTEN.citedKeys(text).filter((k) => !known.has(k));
  };
  // Mostra o resultado de um comando com citação: qual referência é, ou o que está errado nela.
  function sayCitation(text, refs, passage, fallback) {
    const wrong = unknownKeys(text, refs, passage);
    if (wrong.length) { say(`Atenção: ${wrong.join(', ')} não está no .bib. Confira antes de inserir.`, true); return; }
    const old = PTEN.citedKeys(passage || '');
    const found = PTEN.citedKeys(text).filter((k) => !old.includes(k)).map((k) => refs.all.find((r) => r.key === k));
    const names = found.map((r) => `${r.author.split(/[;,]/)[0] || r.key} (${r.year || 's.d.'}), ${r.title}`).join('; ');
    say(names ? `${names.length > 160 ? `${names.slice(0, 160)}…` : names}. Enter ${passage ? 'troca o trecho' : 'insere'}.` : fallback);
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
    let refs = null;
    if (PTEN.wantsCitation(text)) {
      const company = PTEN.providerOf(state.prefs.model);
      if (state.prefs.citeOk !== company && citeAsked !== text) {
        job = null;
        citeAsked = text;
        say(`Para citar, autores, títulos e anos do seu .bib vão para a ${PTEN.COMPANY[company]}. Enter confirma.`);
        return;
      }
      if (state.prefs.citeOk !== company) {
        state.prefs.citeOk = company;
        background('savePrefs', { prefs: { citeOk: company } }).catch(() => {});
      }
      say('Lendo as referências do projeto…');
      try { refs = await findReferences(text); } catch (e) {
        if (job === mine) { job = null; say(e.message, true); }
        return;
      }
      if (job !== mine) return;
    }
    const { selected } = await editor('read', { nearby: 1 });
    if (job !== mine) return;
    if (selected?.trim()) { editSelected(text, selected, mine, refs); return; }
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
    ask('command', { command: text, figure, references: refs?.picked, dictated: voiced }, 'Gerando o LaTeX…', (result) => {
      if (refs && noMatch(result)) { output.value = ''; say(NO_MATCH, true); return; }
      setReady(true);
      if (refs) { sayCitation(result, refs, '', 'Confira o LaTeX. Enter insere.'); return; }
      say(figure ? `Figura: ${figure}. Enter insere.` : 'Confira o LaTeX. Enter insere.');
    });
  }

  // Com um trecho selecionado, o comando altera o trecho em vez de inserir algo novo.
  async function editSelected(text, selected, mine, refs) {
    editing = selected;
    say('Alterando o trecho selecionado…');
    const figures = selected.includes('\\includegraphics') ? await listFigures().catch(() => []) : [];
    if (job !== mine) return;
    const passage = selected.trim();
    ask('edit', { command: text, passage, figures, references: refs?.picked, dictated: voiced }, 'Alterando o trecho selecionado…', (result) => {
      if (refs && noMatch(result)) { output.value = ''; say(NO_MATCH, true); return; }
      if (result.trim() === passage) { say('O trecho não mudou. Tente explicar o pedido de outro jeito.', true); return; }
      showDiff(passage, result);
      setReady(true);
      if (refs) sayCitation(result, refs, passage, 'Confira a alteração. Enter troca o trecho.');
      else say('Confira a alteração. Enter troca o trecho.');
    });
  }

  // Ações prontas: o mesmo que Alterar, com o pedido já escrito.
  const QUICK = {
    shorten: '/latex encurte este trecho em cerca de um terço, sem perder informações, dados nem citações',
    formal: '/latex reescreva este trecho em tom acadêmico mais formal, sem mudar o sentido',
  };
  for (const [id, request] of Object.entries(QUICK)) {
    $(id).addEventListener('click', () => {
      if (typedCommand()) { remember(typedCommand()); input.value = ''; }
      startEdit();
      input.value = input.value.replace(/\/latex $/, request);
      runCommand(request);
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
    editor('back'); // se uma sugestão foi mostrada no texto, o cursor volta para onde estava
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
    const anchor = ++nextLink;
    let at = await editor('read', { nearby: PTEN.NEARBY });
    const whole = !at.error && !at.selected.trim(); // sem seleção, vale o parágrafo do cursor
    if (whole && !(await editor('paragraph', { id: anchor })).error) at = await editor('read', { nearby: PTEN.NEARBY, near: anchor });
    if (!at.selected?.trim()) {
      view('main');
      if (at.error) sayProblem(at.error);
      else say('Ponha o cursor num parágrafo do Overleaf, ou selecione o trecho que quer revisar.', true);
      return;
    }
    if (replacing !== null) reset();
    if (!whole) await editor('anchor', { id: anchor });
    renderSuggestions();
    view('review');
    $('review').focus();
    reviewSay(whole ? 'Revisando o parágrafo do cursor…' : 'Revisando…');
    const turn = (reviewPort = { disconnect() {} }); // a vez desta revisão, até o pedido sair
    await fresh();
    if (reviewPort !== turn) return;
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
      const here = $('review').contains(root.activeElement); // se a pessoa voltou a escrever no editor, não tira o foco de lá
      if (items.length) reviewSay(`${items.length} ${items.length > 1 ? 'sugestões' : 'sugestão'}.${left}${here ? ' Enter aceita, Delete ignora.' : ''}`);
      if (items.length && here) showCard(0);
      else if (!items.length) endReview(`Nada a corrigir neste trecho.${left}`);
    });
    reviewPort = port;
  }

  const cards = () => [...$('suggestionsList').children];
  const currentCard = () => cards().findIndex((c) => c.contains(root.activeElement));
  function showCard(i) {
    const at = Math.max(0, Math.min(i, suggestions.length - 1));
    (cards()[at] || $('review')).focus();
    if (suggestions[at]) editor('reveal', { id: suggestions[at].id });
  }
  function ignore(s) {
    suggestions = suggestions.filter((x) => x !== s);
    renderSuggestions();
    if (!suggestions.length) endReview('Revisão concluída.');
  }
  $('review').addEventListener('keydown', (e) => {
    if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || !suggestions.length) return;
    const i = currentCard(), step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (step) showCard(i < 0 ? 0 : i + step);
    else if (i < 0 || e.repeat) return;
    else if (e.key === 'Enter' && e.target.classList.contains('card')) accept([suggestions[i]]); // num botão, Enter é o clique dele
    else if (e.key === 'Delete' || e.key === 'Backspace') ignore(suggestions[i]);
    else return;
    e.preventDefault();
  });

  function renderSuggestions() {
    const focused = currentCard();
    $('acceptAll').hidden = !suggestions.length;
    $('suggestionsList').replaceChildren(...suggestions.map((s) => {
      const card = make('div', { className: 'card', tabIndex: 0 });
      const change = make('button', { className: 'change', title: 'Mostrar no texto' });
      change.append(make('del', { textContent: s.original }), ' → ',
        s.replacement ? make('ins', { textContent: s.replacement }) : make('ins', { textContent: '(cortar)' }));
      change.addEventListener('click', () => editor('reveal', { id: s.id }));
      const yes = make('button', { className: 'accept line', textContent: 'Aceitar' });
      const no = make('button', { className: 'ignore', textContent: 'Ignorar' });
      yes.addEventListener('click', () => accept([s]));
      no.addEventListener('click', () => ignore(s));
      card.append(change, make('p', { textContent: `${s.kind === 'error' ? 'Correção' : 'Melhoria'}: ${s.reason}` }), row(yes, no));
      return card;
    }));
    if (focused >= 0 && suggestions.length) showCard(focused); // segue para a próxima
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
  for (const id of ['reviewSelection', 'reviewParagraph']) $(id).addEventListener('click', startReview);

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
    if (!Recognition) { say(FIREFOX ? 'O ditado precisa do Firefox 160 ou mais novo.' : 'Este navegador não oferece reconhecimento de voz.', true); return; }
    if (replacing !== null) reset();
    cancelJob();
    setReady(false);
    output.value = '';
    const isCommand = id === 'dictateCommand';
    const rec = new Recognition();
    const mine = { id, rec, isCommand, heard: '', error: '', original: input.value, before: '', after: '', on: !FIREFOX };
    if (!isCommand) {
      mine.before = input.value.slice(0, input.selectionStart);
      mine.after = input.value.slice(input.selectionEnd);
    } else mine.before = isDirect() && input.value.trim() ? `${input.value.trimEnd()}\n/` : '/';

    rec.lang = to === 'pt' && !isCommand ? 'en-US' : 'pt-BR';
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
    rec.onstart = () => { mine.on = true; if (voice === mine) idleHint(); };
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

  function finishVoice({ heard, sent, error, isCommand, original, on }) {
    voice = null;
    renderVoice();
    if (sent && sent === heard && (job || ready)) { // já traduzido na pausa
      if (ready) say('Confira o que foi ditado. Enter insere.');
      return;
    }
    if (!heard.trim()) {
      input.value = original;
      say(VOICE_ERRORS[error] || (on ? 'Não ouvi nada. Tente de novo.'
        : 'O ditado não começou. Ele precisa do microfone e do reconhecimento de voz do Firefox: tente de novo e aceite os dois.'), true);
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
    if (!$('review').hidden) await editor('back'); // o trecho mostrado pela revisão não é uma seleção da pessoa
    const { selected, error } = await editor('read', { nearby: 1 });
    if (error && state.hasKey) sayProblem(error); // como numa página aberta antes de a extensão ser instalada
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
    setDirection(PTEN.isEnglish(selected) ? 'pt' : 'en');
    renderSelection();
    preview();
    return true;
  }
  function preview() {
    const plan = PTEN.planTranslation(pieces, input.value);
    const done = (text) => {
      pieces = [...plan.head, ...(plan.source ? [{ pt: plan.source, en: text, gap: plan.gap }] : []), ...plan.foot];
      output.value = PTEN.joinPieces(pieces);
      // Outra versão refaz o campo inteiro, não só a última frase.
      const whole = PTEN.planTranslation([], input.value);
      redo = {
        name: 'translate', message: { source: whole.source, dictated: voiced, to }, options: { plan: whole }, seen: [], other: null,
        show: (version) => { pieces = [{ pt: whole.source, en: version, gap: '' }]; setReady(true); idleHint(); },
      };
      setReady(true);
      idleHint();
    };
    if (plan.source || !input.value.trim()) translate(plan.source, done, { plan });
    else { cancelJob(); done(); } // só saiu texto: o resto já está traduzido
  }

  // ---------- recuperar o que foi escrito ----------
  function remember(text) {
    recalled = null;
    if (!text || replacing !== null) return;
    const old = history.findIndex((h) => h.text === text);
    if (old >= 0) history.splice(old, 1);
    history.push({ text, pieces, to });
    if (history.length > 20) history.shift();
  }

  // Setas no campo vazio, ou num texto recuperado que não mudou. Devolve false se a seta deve só mover o cursor.
  function recall(step) {
    if (replacing !== null || (recalled === null ? input.value.trim() : input.value !== history[recalled].text)) return false;
    const i = (recalled ?? history.length) + step;
    if (i < 0) return true;
    if (i >= history.length && recalled === null) return false;
    dropVoice();
    voiced = false;
    cancelJob();
    setReady(false);
    recalled = i < history.length ? i : null;
    const entry = history[i] || { text: '', pieces: [] };
    input.value = entry.text;
    input.setSelectionRange(entry.text.length, entry.text.length);
    output.value = '';
    pieces = entry.pieces;
    if (entry.to) setDirection(typedTo = entry.to);
    if (!entry.text) idleHint();
    else if (typedCommand()) say(commandHint());
    else if (isDirect()) say('Enter insere de novo.');
    else if (PTEN.planTranslation(pieces, entry.text).source) say('Enter traduz.');
    else preview();
    return true;
  }

  function onInput() {
    recalled = null;
    dropVoice(); // quem digita assume o texto
    if (!input.value.trim()) voiced = false;
    if (input.value.trim()) freshen(); // enquanto a pessoa escreve, para o pedido não esperar
    if (isDirect()) { syncDirect(); return; }
    cancelJob();
    setReady(false);
    if (!input.value.trim()) { output.value = ''; idleHint(); return; }
    if (typedCommand()) { output.value = ''; say(commandHint()); return; }
    if (!PTEN.planTranslation(pieces, input.value).source) { preview(); return; }
    output.classList.add('stale');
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
    remember(command || input.value.trim());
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
    say(!swapped && history.length === 1 ? `${done} A seta para cima traz o texto de volta.` : done);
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
      state = await background('state');
      const { hasKey, prefs } = state;
      if (!hasKey) throw new Error('Abra Opções para informar a chave de API e autorizar o envio dos textos.');
      const command = `/latex ${source.replace(/^\/\s*(?:latex\s+)?/i, '')}`;
      const figure = isLatex ? await inlineFigure(command) : undefined;
      const cites = isLatex && PTEN.wantsCitation(command);
      if (cites && prefs.citeOk !== PTEN.providerOf(prefs.model)) throw new Error('Para citar, as referências do seu .bib vão para a IA. Confirme uma vez pela janela: abra-a e peça, por exemplo, /cite Silva 2020.');
      const refs = cites ? await findReferences(command) : null;
      await fresh();
      if (!active()) return;
      const around = await editor('read', { nearby: PTEN.NEARBY, near: id, preamble: isLatex });
      const preamble = isLatex ? around.preamble || await projectPreamble() : '';
      if (!active()) return;
      const context = { before: around.before || '', after: around.after || '', preamble };
      mine.port = askAI(isLatex ? 'command' : 'translate', { ...(isLatex ? { command, figure, references: refs?.picked } : { source, to: kind === 'en-pt' ? 'pt' : 'en' }), ...context }, async (m) => {
        if (!active()) return;
        if (m.error) { fail(m.error); return; }
        if (!m.done) return;
        if (!m.text) { fail('A IA não devolveu texto. Nada foi inserido.'); return; }
        if (refs && noMatch(m.text)) { fail(NO_MATCH); return; }
        const { error } = await editor('inline', { id, source, text: m.text });
        if (error) { fail(INLINE_ERRORS[error] || `Não consegui alterar o documento: ${error}`); return; }
        if (!active()) return;
        inlineJobs.delete(id);
        const wrong = refs ? unknownKeys(m.text, refs) : [];
        if (wrong.length) notice(`Atenção: ${wrong.join(', ')} não está no .bib. Confira a citação.`, true);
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
  output.addEventListener('input', () => {
    if (isDirect() || job || command) return;
    if (!output.value.trim()) { pieces = []; return; } // apagar o inglês permite traduzir tudo de novo
    const { head, source } = PTEN.planTranslation(pieces, input.value);
    if (!source && head.length === pieces.length) pieces = PTEN.editPieces(head, output.value);
  });
  output.addEventListener('input', () => setReady(!job && (!!command || !!review || !isDirect()) && !!output.value.trim()));
  for (const field of [input, output]) {
    field.addEventListener('keydown', (e) => {
      const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (step && field === input && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && recall(step)) { e.preventDefault(); return; }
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
  $('panel').addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.isComposing) show(false); });
  $('clear').addEventListener('click', () => { remember(input.value.trim()); reset(); input.focus(); });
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
      editor('focus');
      return;
    }
    await refresh();
    freshen();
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
  setDirection('en');
  $('title').title = `Traduleaf, versão ${chrome.runtime.getManifest().version}`;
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
  async function act(type) {
    if (type !== 'toggle' && type !== 'icon') {
      if ($('panel').hidden) await show(true, { selection: false });
      if (type === 'review') { startReview(); return; }
      if (type === 'edit') { startEdit(); return; }
      closeReview();
      view('main');
      startVoice(type);
      return;
    }
    if (!$('panel').hidden && !$('useSelection').hidden) useSelection();
    else if (!$('panel').hidden && type === 'toggle' && document.activeElement !== host) { // o cursor estava no editor
      if (!$('review').hidden) { showCard(0); return; }
      view('main');
      input.focus();
    }
    else show($('panel').hidden);
  }
  chrome.runtime.onMessage.addListener((m) => { act(m.type); });
  // No Firefox, Alt+letra abre um menu se alguma letra dele coincidir, antes de chegar aos atalhos da extensão. A página recebe a tecla primeiro.
  if (FIREFOX) {
    let keys = {};
    const readKeys = () => background('keys').then((k) => { keys = k; }).catch(() => {});
    readKeys();
    window.addEventListener('focus', readKeys); // a pessoa pode ter trocado os atalhos em outra aba
    window.addEventListener('keydown', (e) => {
      const type = e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && !e.getModifierState('AltGraph') && keys[e.key.toUpperCase()];
      if (!type || !e.isTrusted) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) act(type);
    }, true);
  }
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
    if (open) loadGlossaries();
  });
  function ctxSay(text, error = false) {
    $('ctxStatus').textContent = text;
    $('ctxStatus').classList.toggle('error', error);
  }
  const projectName = () => document.title.replace(/\s+-\s+(?:Online LaTeX Editor\b|Overleaf\b).*$/i, '').trim();
  async function storeProject(values) {
    const patch = { ...values, name: projectName() };
    Object.assign(state.project, patch);
    renderContext();
    await background('saveProject', { patch }).catch((e) => ctxSay(e.message, true));
  }
  function saveProject(values) {
    pieces = []; // com outros termos ou arquivos, a tradução pode mudar
    return storeProject(values);
  }
  function row(...children) {
    const div = document.createElement('div');
    div.className = 'row';
    div.append(...children);
    return div;
  }
  function make(tag, props) { return Object.assign(document.createElement(tag), props); }

  function renderContext() {
    const { files, glossary, source, updated, instructions } = state.project;
    if (root.activeElement !== $('instructions')) $('instructions').value = instructions;
    $('files').replaceChildren(...files.map((f, i) => {
      const box = make('input', { type: 'checkbox', checked: f.on, id: `file${i}` });
      box.addEventListener('change', () => saveProject({ files: files.map((x, j) => (j === i ? { ...x, on: box.checked } : x)) }));
      const label = make('label', { htmlFor: `file${i}`, textContent: f.name });
      const name = make('span', {});
      name.append(label);
      return row(box, name, make('small', { textContent: `${Math.ceil(f.text.length / 1000)} mil caracteres` }));
    }));
    if (files.length) {
      const { skipped, chars } = PTEN.packFiles(files, PTEN.CONTEXT_LIMIT), { model } = state.prefs;
      const { first, next } = PTEN.contextCost(model, chars);
      $('ctxCost').hidden = !chars;
      $('ctxCost').textContent = `Custo estimado com o ${PTEN.MODELS[model].name}: ${PTEN.usd(first)} no primeiro pedido e ${PTEN.usd(next)} em cada um dos seguintes, sem pausas de mais de ${PTEN.CACHE_MINUTES[PTEN.providerOf(model)]} minutos.`;
      const from = source === projectId ? 'deste projeto' : 'de outro projeto';
      const total = `${Math.ceil(chars / 1000)} mil caracteres ${from}, lidos em ${new Date(updated).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}. Eles se atualizam sozinhos depois de uma pausa sua.`;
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
      const texts = forContext(await readProject(id));
      if (!texts.length) throw new Error('Não encontrei arquivos .tex nesse projeto.');
      const old = new Map(state.project.files.map((f) => [f.name, f.on]));
      await saveProject({ source: id, updated: Date.now(), files: texts.map((f) => ({ ...f, on: old.get(f.name) ?? true })) });
    } catch (e) { ctxSay(e.message, true); }
  }
  $('load').addEventListener('click', () => loadFrom(projectId));
  $('loadOther').addEventListener('click', () => loadFrom(PTEN.projectIdFrom($('other').value)));

  let instructionsTimer = 0;
  $('instructions').addEventListener('input', () => {
    clearTimeout(instructionsTimer);
    instructionsTimer = setTimeout(() => saveProject({ instructions: $('instructions').value.trim() }), 500);
  });

  // Glossários de outros projetos: os termos são copiados, e os que já existem aqui ficam como estão.
  let glossaries = [];
  async function loadGlossaries() {
    glossaries = await background('glossaries').catch(() => []);
    $('otherGlossary').hidden = !glossaries.length;
    $('otherGlossary').replaceChildren(make('option', { value: '', textContent: 'Copiar termos de outro projeto…' }), ...glossaries.map(({ id, name, glossary }) => {
      const sample = name ? '' : `: ${glossary.slice(0, 3).map((t) => t.pt).join(', ')}${glossary.length > 3 ? '…' : ''}`;
      return make('option', { value: id, textContent: `${name || 'Projeto sem nome'} (${glossary.length} ${glossary.length > 1 ? 'termos' : 'termo'}${sample})` });
    }));
  }
  $('otherGlossary').addEventListener('change', (e) => {
    const from = glossaries.find((g) => g.id === e.target.value);
    e.target.value = '';
    if (!from) return;
    const own = new Set(state.project.glossary.map((t) => t.pt.toLowerCase()));
    addTerms(from.glossary.filter((t) => !own.has(t.pt.toLowerCase())));
  });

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
    $('pt').value = picked(to === 'en' ? input : output);
    $('en').value = picked(to === 'en' ? output : input);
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
