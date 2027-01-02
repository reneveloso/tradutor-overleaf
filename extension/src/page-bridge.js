// Roda dentro da página do Overleaf. Guarda o editor aberto e atende pedidos de leitura e inserção do painel.
// Usa o gancho que o próprio Overleaf oferece a extensões (UNSTABLE_editor:extensions).
(() => {
  // No Firefox, recarregar a extensão a põe de novo nas páginas abertas; vale a ligação que já existe, que conhece o editor.
  const LINKED = Symbol.for('traduleaf');
  if (window[LINKED]) return;
  window[LINKED] = true;

  let current = null;
  // Frases inseridas pelo modo direto: id -> { from, to, text }. As posições acompanham as edições do documento.
  const links = new Map();
  // Onde estava o cursor antes de a revisão mostrar uma sugestão no texto.
  let bookmark = null, revealing = false;
  const intact = (l) => current.state.doc.sliceString(l.from, l.to).trim() === l.text.trim();

  // ---------- comandos dentro do texto ----------
  // "%[pt-en] texto", "%[en-pt] text" ou "%[latex] pedido", acionados pelo Enter no fim da linha.
  const MARK = /^(\s*)%+\s*\[\s*(pt-en|en-pt|latex)\s*\]\s*(.*?)\s*$/i;
  // Comentários com comando: id -> { source: último pedido atendido }. Em links, id é o comentário e outputId(id), o que ele gerou.
  const inlines = new Map();
  const outputId = (id) => `${id}:saida`;
  let nextInline = 0;

  // Roda durante a atualização do editor: só lê, e avisa o painel depois que ela termina.
  function watchInline({ transactions, changes, startState, state: { doc } }) {
    // Só o que a pessoa digita aqui conta; as edições de coautores não têm esse evento.
    if (!transactions.some((t) => t.isUserEvent('input'))) return;
    const edits = [];
    changes.iterChanges((fromA, _toA, fromB, _toB, inserted) => edits.push({ fromA, fromB, text: inserted.toString() }));
    if (edits.length !== 1) return;
    const [{ fromA, fromB, text }] = edits;
    const line = doc.lineAt(fromB), mark = line.text.match(MARK);
    if (!mark) return;
    let id = [...inlines.keys()].find((k) => links.has(k) && doc.lineAt(links.get(k).from).from === line.from);
    const track = () => {
      if (!id) inlines.set(id = `comando-${++nextInline}`, { source: null });
      links.set(id, { from: line.from + mark[1].length, to: line.to, text: line.text });
    };
    if (!text.includes('\n')) {
      // Marca digitada agora: o que houver abaixo dela não é uma tradução antiga.
      if (!id && !MARK.test(startState.doc.lineAt(fromA).text)) track();
      return;
    }
    if (!/^\n[ \t]*$/.test(text) || transactions.some((t) => t.isUserEvent('input.paste') || t.isUserEvent('input.drop'))) return;
    const [, , kind, source] = mark;
    if (!source || doc.line(line.number + 1).text.trim()) return; // sem pedido, ou Enter no meio da linha
    const old = id && links.get(outputId(id));
    if (old && inlines.get(id).source === source) return; // nada mudou: é só uma linha nova
    let problem = null;
    if (old && !intact(old)) problem = 'edited';
    else if (!id && line.number + 2 <= doc.lines && doc.line(line.number + 2).text.trim()) problem = 'unknown';
    track();
    const detail = JSON.stringify({ id, kind: kind.toLowerCase(), source, problem });
    queueMicrotask(() => document.dispatchEvent(new CustomEvent('pten:inline', { detail })));
  }

  window.addEventListener('UNSTABLE_editor:extensions', (evt) => {
    const { CodeMirror, extensions } = evt.detail;
    extensions.push(CodeMirror.ViewPlugin.define((view) => {
      current = view;
      links.clear(); // outro arquivo foi aberto: as posições antigas não valem mais
      inlines.clear();
      bookmark = null;
      return {
        update(update) {
          const { docChanged, selectionSet, changes, state } = update;
          if (docChanged || selectionSet) {
            const { from, to } = state.selection.main;
            document.dispatchEvent(new CustomEvent('pten:selection', { detail: String(to - from) }));
          }
          if (selectionSet && !revealing) bookmark = null; // a pessoa já foi para outro lugar
          if (!docChanged) return;
          if (bookmark) bookmark = { anchor: changes.mapPos(bookmark.anchor), head: changes.mapPos(bookmark.head) };
          for (const [id, l] of links) {
            l.from = changes.mapPos(l.from, 1);
            l.to = changes.mapPos(l.to, -1);
            if (l.from >= l.to) links.delete(id);
          }
          watchInline(update);
        },
        destroy() { if (current === view) current = null; },
      };
    }));
  });

  const EDGE = /^\s*(?:$|%|\\(?:documentclass|usepackage|begin|end|(?:sub)*section|chapter|part|label|caption|centering|includegraphics|maketitle|title|author|date|input|include|bibliography\w*|printbibliography)(?![a-z]))/i;
  const ops = {
    // near: lê em volta de uma frase já inserida, em vez do cursor.
    read({ nearby, near, preamble }) {
      const { doc, selection } = current.state;
      const { from, to } = links.get(near) || selection.main;
      return {
        from, to,
        selected: doc.sliceString(from, to),
        linePrefix: doc.sliceString(doc.lineAt(from).from, from),
        before: doc.sliceString(Math.max(0, from - nearby), from),
        after: doc.sliceString(to, Math.min(doc.length, to + nearby)),
        preamble: preamble ? doc.sliceString(0, Math.max(0, doc.sliceString(0, 30000).indexOf('\\begin{document}'))) : '',
      };
    },
    // Só escreve se a seleção ainda for a que o painel leu.
    insert({ from, to, selected, text, replace, link }) {
      const { state } = current;
      if (state.readOnly) return { error: 'readonly' };
      const sel = state.selection.main;
      if (sel.from !== from || sel.to !== to || state.doc.sliceString(from, to) !== selected) return { error: 'moved' };
      const start = replace ? from : to;
      current.dispatch({
        changes: { from: start, to, insert: text },
        selection: { anchor: start + text.length },
        scrollIntoView: true,
        userEvent: 'input',
      });
      if (link !== undefined) links.set(link, { from: start, to: start + text.length, text });
      return { ok: true };
    },
    focus() { current.focus(); return { ok: true }; },
    // Marca a seleção atual para acompanhar sua posição enquanto a IA revisa.
    anchor({ id }) {
      const { from, to } = current.state.selection.main;
      links.set(id, { from, to, text: current.state.doc.sliceString(from, to) });
      return { ok: true };
    },
    // Marca o parágrafo do cursor, sem selecioná-lo: linhas seguidas de texto, sem comentários nem comandos de estrutura.
    paragraph({ id }) {
      const { doc, selection } = current.state;
      let first = doc.lineAt(selection.main.head), last = first;
      if (!first.text.trim()) return { error: 'empty' };
      if (!EDGE.test(first.text)) {
        while (first.number > 1 && !EDGE.test(doc.line(first.number - 1).text)) first = doc.line(first.number - 1);
        while (last.number < doc.lines && !EDGE.test(doc.line(last.number + 1).text)) last = doc.line(last.number + 1);
      }
      links.set(id, { from: first.from, to: last.to, text: doc.sliceString(first.from, last.to) });
      return { ok: true };
    },
    // Marca partes de um trecho ancorado: items são { id, start, end } dentro dele.
    track({ anchor, items }) {
      const a = links.get(anchor);
      if (!a || current.state.doc.sliceString(a.from, a.to) !== a.text) return { error: 'changed' };
      for (const { id, start, end } of items) {
        links.set(id, { from: a.from + start, to: a.from + end, text: a.text.slice(start, end) });
      }
      return { ok: true };
    },
    reveal({ id }) {
      const l = links.get(id);
      if (!l) return { error: 'missing' };
      const { anchor, head } = current.state.selection.main;
      bookmark ||= { anchor, head };
      revealing = true;
      try { current.dispatch({ selection: { anchor: l.from, head: l.to }, scrollIntoView: true }); } finally { revealing = false; }
      return { ok: true };
    },
    back() {
      const selection = bookmark;
      bookmark = null;
      if (selection) current.dispatch({ selection });
      return { ok: true };
    },
    // Escreve o resultado de um comando do texto abaixo do comentário, ou no lugar do resultado anterior.
    inline({ id, source, text }) {
      const { state } = current, { doc } = state;
      if (state.readOnly) return { error: 'readonly' };
      const comment = links.get(id), line = comment && doc.lineAt(comment.from), mark = line?.text.match(MARK);
      if (!mark) return { error: 'gone' };
      const body = text.split('\n').map((l) => (l ? mark[1] + l : l)).join('\n');
      const old = links.get(outputId(id));
      if (old && !intact(old)) return { error: 'edited' };
      let from = line.to, to = line.to, insert = `\n${body}`;
      if (old) {
        to = old.to;
        // Some também a linha em branco que o Enter abriu; se algo foi escrito nela, fica.
        if (doc.sliceString(line.to, old.from).trim()) { from = old.from; insert = body; }
      }
      const { head } = state.selection.main;
      current.dispatch({
        changes: { from, to, insert },
        ...(old && head > from && head <= to ? { selection: { anchor: from + insert.length } } : {}),
        userEvent: 'input',
      });
      const end = from + insert.length;
      links.set(outputId(id), { from: end - body.length, to: end, text: body });
      inlines.get(id).source = source;
      return { ok: true };
    },
    alive: ({ ids }) => ids.filter((id) => links.has(id)),
    // Apaga as frases ids. Se houver text, ele entra no lugar delas (ou ao lado de after/before, se ids for vazio).
    relink({ ids, text, link, after, before, exact }) {
      const { state } = current;
      if (state.readOnly) return { error: 'readonly' };
      const old = ids.map((id) => links.get(id)).filter(Boolean).sort((a, b) => a.from - b.from);
      if (!old.every(intact)) return { error: 'edited' };
      const changes = [];
      let insert = '';
      if (text) {
        if (old.length) {
          const was = state.doc.sliceString(old[0].from, old[0].to);
          insert = exact ? text : was.match(/^\s*/)[0] + text + was.match(/\s*$/)[0];
          changes.push({ from: old[0].from, to: old[0].to, insert });
          old.shift();
        } else if (links.has(after)) {
          insert = ` ${text}`;
          changes.push({ from: links.get(after).to, insert });
        } else if (links.has(before)) {
          insert = `${text} `;
          changes.push({ from: links.get(before).from, insert });
        } else return { error: 'gone' };
      }
      for (const { from, to } of old) {
        // Sem a frase, o espaço seguinte sobraria no começo da linha ou ficaria duplicado.
        const extra = state.doc.sliceString(to, to + 1) === ' ' && /^\s?$/.test(state.doc.sliceString(from - 1, from));
        const start = Math.max(from, changes.at(-1)?.to ?? 0);
        changes.push({ from: start, to: Math.max(start, to + (extra ? 1 : 0)) });
      }
      if (!changes.length) return { error: 'missing' };
      const tr = state.update({ changes, userEvent: text ? 'input' : 'delete' });
      const at = tr.changes.mapPos(changes[0].from, -1);
      current.dispatch(tr);
      ids.forEach((id) => links.delete(id));
      if (text) links.set(link, { from: at, to: at + insert.length, text: insert });
      return { ok: true };
    },
  };

  document.addEventListener('pten:request', (evt) => {
    const { id, op, args } = JSON.parse(evt.detail);
    let result;
    try { result = current ? ops[op](args) : { error: 'no-editor' }; }
    catch (e) { result = { error: String(e.message || e) }; }
    document.dispatchEvent(new CustomEvent('pten:response', { detail: JSON.stringify({ id, result }) }));
  });
})();
