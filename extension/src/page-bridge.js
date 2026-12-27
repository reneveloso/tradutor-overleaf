// Roda dentro da página do Overleaf. Guarda o editor aberto e atende pedidos de leitura e inserção do painel.
// Usa o gancho que o próprio Overleaf oferece a extensões (UNSTABLE_editor:extensions).
(() => {
  let current = null;
  // Frases inseridas pelo modo direto: id -> { from, to, text }. As posições acompanham as edições do documento.
  const links = new Map();
  const intact = (l) => current.state.doc.sliceString(l.from, l.to).trim() === l.text.trim();

  window.addEventListener('UNSTABLE_editor:extensions', (evt) => {
    const { CodeMirror, extensions } = evt.detail;
    extensions.push(CodeMirror.ViewPlugin.define((view) => {
      current = view;
      links.clear(); // outro arquivo foi aberto: as posições antigas não valem mais
      return {
        update({ docChanged, selectionSet, changes, state }) {
          if (docChanged || selectionSet) {
            const { from, to } = state.selection.main;
            document.dispatchEvent(new CustomEvent('pten:selection', { detail: String(to - from) }));
          }
          if (!docChanged) return;
          for (const [id, l] of links) {
            l.from = changes.mapPos(l.from, 1);
            l.to = changes.mapPos(l.to, -1);
            if (l.from >= l.to) links.delete(id);
          }
        },
        destroy() { if (current === view) current = null; },
      };
    }));
  });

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
      current.dispatch({ selection: { anchor: l.from, head: l.to }, scrollIntoView: true });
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
