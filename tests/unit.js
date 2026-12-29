// Testes da lógica pura. Rodam num navegador de verdade (ver tests/run.py).
const results = [];
const C = globalThis.PTEN || {};
async function test(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (e) { results.push({ name, ok: false, error: String(e && e.message || e) }); }
}
function eq(actual, expected) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(`esperado ${b}, veio ${a}`);
}
function ok(v, msg) { if (!v) throw new Error(msg || 'esperado verdadeiro'); }

(async () => {
  const ID = '0123456789abcdef01234567';

  await test('extrai o id do projeto de um link do Overleaf', () => {
    eq(C.projectIdFrom(`https://www.overleaf.com/project/${ID}#x`), ID);
  });
  await test('aceita o id puro e recusa texto sem id', () => {
    eq(C.projectIdFrom(` ${ID} `), ID);
    eq(C.projectIdFrom('https://www.overleaf.com/project'), null);
  });
  await test('não extrai id de outro site', () => {
    eq(C.projectIdFrom(`https://exemplo.com/project/${ID}`), null);
  });

  await test('separa por espaço quando o cursor está colado numa palavra', () => {
    eq(C.joinInsertion('word.', 'New text.', 'next'), ' New text. ');
  });
  await test('não duplica espaço nem separa de parêntese ou til', () => {
    eq(C.joinInsertion('word. ', 'New.', '\n'), 'New.');
    eq(C.joinInsertion('(', 'see', ')'), 'see');
    eq(C.joinInsertion('Figure~', 'one', '.'), 'one');
    eq(C.joinInsertion('', 'Start', ''), 'Start');
  });
  await test('ao substituir, mantém os espaços das pontas da seleção', () => {
    eq(C.keepEdges('  olá mundo\n', 'hello world'), '  hello world\n');
  });

  await test('reconhece fim de frase, mas não abreviação', () => {
    ok(C.endsSentence('O método funciona.'));
    ok(C.endsSentence('Funciona? '));
    ok(!C.endsSentence('Conforme a Fig.'));
    ok(!C.endsSentence('Silva et al.'));
    ok(!C.endsSentence('O método'));
  });

  await test('contexto respeita o limite e informa o que ficou fora', () => {
    const files = [
      { name: 'a.tex', text: 'x'.repeat(60), on: true },
      { name: 'b.tex', text: 'y'.repeat(60), on: true },
      { name: 'c.tex', text: 'z'.repeat(30), on: true },
      { name: 'd.tex', text: 'w', on: false },
    ];
    const p = C.packFiles(files, 100);
    eq(p.used.map(f => f.name), ['a.tex', 'c.tex']);
    eq(p.skipped, ['b.tex']);
    eq(p.chars, 90);
  });

  const base = { model: 'claude-opus-5-6', effort: 'low', files: [], glossary: [], before: '', after: '', source: 'Olá.' };
  await test('pedido de tradução usa streaming, effort e fallback', () => {
    const { body, betas } = C.buildTranslateRequest(base);
    eq(body.model, 'claude-opus-5-6');
    eq(body.stream, true);
    eq(body.output_config, { effort: 'low' });
    eq(body.fallbacks, 'default');
    eq(betas, ['server-side-fallback-2026-07-01']);
  });
  await test('Haiku não recebe o parâmetro fallbacks', () => {
    const { body, betas } = C.buildTranslateRequest({ ...base, model: 'claude-haiku-5-5' });
    ok(!('fallbacks' in body)); eq(betas, []);
  });
  await test('contexto do projeto fica no prefixo em cache, e o texto fora dele', () => {
    const { body } = C.buildTranslateRequest({
      ...base, files: [{ name: 'main.tex', text: 'RASCUNHO', on: true }],
      glossary: [{ pt: 'erro', en: 'error' }], before: 'ANTES', after: 'DEPOIS',
    });
    const last = body.system[body.system.length - 1];
    eq(last.cache_control, { type: 'ephemeral' });
    const sys = body.system.map(b => b.text).join('');
    ok(sys.includes('RASCUNHO') && sys.includes('erro') && !sys.includes('ANTES'));
    const user = body.messages[0].content;
    ok(user.includes('ANTES') && user.includes('DEPOIS') && user.includes('Olá.') && !user.includes('RASCUNHO'));
  });
  await test('prefixo é idêntico entre duas frases diferentes', () => {
    const a = C.buildTranslateRequest({ ...base, source: 'Um.' }).body.system;
    const b = C.buildTranslateRequest({ ...base, source: 'Dois.', before: 'x' }).body.system;
    eq(a, b);
  });

  const sse = (o) => `event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`;
  const delta = (t) => sse({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } });
  await test('lê eventos SSE cortados em qualquer ponto', () => {
    const p = C.createSseParser(); const raw = delta('Olá ') + delta('mundo');
    const got = [];
    for (const ch of raw) got.push(...p.feed(ch));
    eq(got.map(e => e.delta.text), ['Olá ', 'mundo']);
  });
  await test('aceita CRLF e ignora comentários no SSE', () => {
    const p = C.createSseParser();
    eq(p.feed(': ping\r\n\r\ndata: {"type":"ping"}\r\n\r\n'), [{ type: 'ping' }]);
  });
  const run = (...ev) => ev.reduce(C.reduceEvent, C.initialResult());
  const d = (t) => ({ type: 'content_block_delta', delta: { type: 'text_delta', text: t } });
  await test('junta só o texto e ignora raciocínio', () => {
    const r = run({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hm' } }, d('Hello'), d('.'),
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' });
    eq([r.text, r.done, r.error], ['Hello.', true, null]);
  });
  await test('recusa, corte e erro no meio viram erro, nunca tradução pronta', () => {
    for (const s of ['refusal', 'max_tokens']) {
      const r = run(d('Hal'), { type: 'message_delta', delta: { stop_reason: s } }, { type: 'message_stop' });
      ok(r.error, s); 
    }
    ok(run(d('Hal'), { type: 'error', error: { type: 'overloaded_error', message: 'x' } }).error);
  });
  await test('explica os erros comuns em português', () => {
    ok(/chave/i.test(C.describeApiError(401, {})));
    ok(/limite/i.test(C.describeApiError(429, {})));
    ok(/crédito/i.test(C.describeApiError(400, { error: { message: 'Your credit balance is too low' } })));
    ok(C.describeApiError(400, { error: { message: 'campo X' } }).includes('campo X'));
  });

  await test('glossário: termo repetido é atualizado, vazio é ignorado', () => {
    eq(C.mergeGlossary([{ pt: 'Erro', en: 'mistake' }], [{ pt: 'erro ', en: 'error' }, { pt: '', en: 'x' }, { pt: 'rede', en: 'network' }]),
      [{ pt: 'erro', en: 'error' }, { pt: 'rede', en: 'network' }]);
  });
  await test('pedido de glossário usa saída estruturada', () => {
    const { body } = C.buildGlossaryRequest({ model: 'claude-opus-5-6', files: [{ name: 'a', text: 'T', on: true }], glossary: [] });
    eq(body.output_config.format.type, 'json_schema');
    eq(body.output_config.format.schema.additionalProperties, false);
  });

  await test('abre um zip real (comprimido e sem compressão, com acentos)', async () => {
    const buf = await (await fetch('/fixture.zip')).arrayBuffer();
    const files = await C.readZipText(buf, n => n.endsWith('.tex'));
    eq(files.map(f => f.name), ['main.tex', 'cap/introdução.tex']);
    ok(files[0].text.startsWith('\\section{Introdução}'));
    eq(files[1].text, 'sem compressão');
  });
  await test('página de login no lugar do zip gera erro claro', async () => {
    let msg = '';
    try { await C.readZipText(new TextEncoder().encode('<html>login</html>').buffer, () => true); } catch (e) { msg = e.message; }
    ok(/não é um zip/i.test(msg), msg);
  });

  const segs = ['Um.', 'Dois.', 'Três.'].map((pt, id) => ({ id, pt }));
  const m = (text, tail = '') => { const r = C.matchSegments(segs, text, tail); return [r.removed.map(s => s.id), r.index, r.edit, r.tail]; };
  await test('frases: texto novo no fim não mexe nas anteriores', () => eq(m('Um. Dois. Três. Quat'), [[], 3, '', 'Quat']));
  await test('frases: apagar do meio, do começo, do fim e tudo', () => {
    eq(m('Um. Três.'), [[1], 1, '', '']);
    eq(m('Dois. Três.'), [[0], 0, '', '']);
    eq(m('Um. Dois.'), [[2], 2, '', '']);
    eq(m(''), [[0, 1, 2], 0, '', '']);
  });
  await test('frases: alterar uma marca só ela', () => eq(m('Um. Dois mil. Três.'), [[1], 1, 'Dois mil.', '']));
  await test('frases: inserir entre duas não remove nenhuma', () => eq(m('Um. Novo. Dois. Três.'), [[], 1, 'Novo.', '']));
  await test('frases: apagar preserva o texto ainda não traduzido', () => eq(m('Um. Dois. rascunho', 'rascunho'), [[2], 2, '', 'rascunho']));
  await test('frases: mudar só espaços e linhas não altera nada', () => eq(m('Um.\n\nDois.  Três. '), [[], 3, '', '']));

  await test('comentar: linha inteira vira comentário com a tradução abaixo', () =>
    eq(C.commentOut('', 'Olá.', 'Hi.'), '% Olá.\nHi.'));
  await test('comentar: vários parágrafos e recuo', () => {
    eq(C.commentOut('', 'Um.\n\nDois.\n', 'One.\n\nTwo.'), '% Um.\n%\n% Dois.\nOne.\n\nTwo.\n');
    eq(C.commentOut('  ', 'Um.\n  Dois.', 'One.\nTwo.'), '% Um.\n  % Dois.\n  One.\nTwo.');
  });
  await test('comentar: no meio da linha não engole o que vem antes nem cria espaço', () => {
    eq(C.commentOut('Antes ', 'meio', 'middle'), '\n% meio\nmiddle');
    eq(C.commentOut('\\section{', 'Título', 'Title'), '%\n% Título\nTitle');
  });
  await test('comentar: trecho que já está em comentário não é comentado de novo', () => {
    eq(C.commentOut('% nota: ', 'olá', 'hi'), null);
    eq(C.commentOut('sobe 5\\% ', 'olá', 'hi'), '\n% olá\nhi');
  });

  await test('figura: reconhece o pedido e isola o nome', () => {
    eq(C.figureQuery('/figura resultados com legenda Evolução do erro'), 'resultados');
    eq(C.figureQuery('/adicione a figura mapa_final.png'), 'mapa_final.png');
    eq(C.figureQuery('/figura'), '');
    eq(C.figureQuery('/latex insira a figura resultados'), 'resultados');
    eq(C.figureQuery('/latex lista com três itens'), null);
    eq(C.figureQuery('/tabela 3 colunas'), null);
    eq(C.figureQuery('/tabela com a figura de mérito'), null);
  });
  const figs = ['figuras/resultado.png', 'figuras/erro_treino.png', 'figuras/erro_teste.png', 'img/Mapa Região.pdf'];
  await test('figura: acha pelo nome, com plural e acento', () => {
    eq(C.findFigures('resultados', figs), ['figuras/resultado.png']);
    eq(C.findFigures('mapa da regiao', figs), ['img/Mapa Região.pdf']);
    eq(C.findFigures('erro_teste.png', figs), ['figuras/erro_teste.png']);
    eq(C.findFigures('erro de teste', figs), ['figuras/erro_teste.png']);
  });
  await test('figura: ambígua devolve todas; inexistente, nenhuma', () => {
    eq(C.findFigures('erro', figs), ['figuras/erro_treino.png', 'figuras/erro_teste.png']);
    eq(C.findFigures('arquitetura', figs), []);
    eq(C.findFigures('', figs), []);
  });
  await test('comando: pedido leva preâmbulo e figura, e reaproveita o cache da tradução', () => {
    const cmd = C.buildCommandRequest({ ...base, command: '/figura x', figure: 'figuras/x.png', preamble: '\\usepackage{booktabs}' }).body;
    const user = cmd.messages[0].content;
    ok(user.includes('figuras/x.png') && user.includes('booktabs') && user.includes('/figura x'));
    eq(cmd.system, C.buildTranslateRequest(base).body.system);
  });
  await test('comando: tira cercas de código que a IA tenha posto', () => {
    eq(C.stripFences('```latex\n\\begin{a}\n\\end{a}\n```'), '\\begin{a}\n\\end{a}');
    eq(C.stripFences('\\cite{a}'), '\\cite{a}');
  });
  await test('comando: ambiente ocupa linhas próprias; trecho curto entra na frase', () => {
    eq(C.joinCommand('Texto.', '\\begin{table}\n\\end{table}', 'x'), '\n\\begin{table}\n\\end{table}\n');
    eq(C.joinCommand('  ', '\\begin{a}\n\\end{a}', '\n'), '\\begin{a}\n\\end{a}');
    eq(C.joinCommand('Ver', '\\ref{a}', '.'), ' \\ref{a}');
  });
  await test('comando depois de uma frase é separado dela', () => {
    eq(C.splitCommand('Uma frase. /tabela 2 colunas'), ['Uma frase.', '/tabela 2 colunas']);
    eq(C.splitCommand('Velocidade em m / s.'), ['Velocidade em m / s.', '']);
    eq(C.splitCommand('/figura x. y'), ['', '/figura x. y']);
  });

  await test('comando em linha própria é reconhecido mesmo sem ponto antes', () =>
    eq(C.splitCommand('frase sem ponto\n/tabela 2'), ['frase sem ponto', '/tabela 2']));
  await test('texto ditado avisa a IA para pontuar; digitado, não', () => {
    const t = (o) => C.buildTranslateRequest({ ...base, ...o }).body.messages[0].content;
    ok(/dictated/.test(t({ dictated: true }))); ok(!/dictated/.test(t({})));
    ok(/dictated/.test(C.buildCommandRequest({ ...base, command: '/x', dictated: true }).body.messages[0].content));
  });
  await test('ditado: junta o que foi ouvido no ponto do cursor', () => {
    eq(C.placeDictation('Antes', 'o  erro caiu ', 'depois'), { value: 'Antes o erro caiu depois', caret: 17 });
    eq(C.placeDictation('', 'oi', ''), { value: 'oi', caret: 2 });
    eq(C.placeDictation('a\n/', 'barra tabela dois', '', true), { value: 'a\n/tabela dois', caret: 14 });
  });

  const sug = (original, replacement) => ({ original, replacement, reason: 'r', kind: 'error' });
  await test('revisão: localiza cada sugestão e ordena pelo texto', () => {
    const { items, dropped } = C.placeSuggestions('This are a test of text.', [sug('text', 'prose'), sug('This are', 'This is')]);
    eq(items.map((i) => [i.start, i.end, i.replacement]), [[0, 8, 'This is'], [19, 23, 'prose']]);
    eq(dropped, 0);
  });
  await test('revisão: descarta o que não existe, é ambíguo, se sobrepõe ou não muda nada', () => {
    const { items, dropped } = C.placeSuggestions('a cat and a dog', [sug('bird', 'x'), sug('a ', 'the '), sug('cat and', 'cat or'), sug('and a dog', 'z'), sug('dog', 'dog')]);
    eq(items.map((i) => i.original), ['cat and']);
    eq(dropped, 3);
  });
  await test('revisão: pedido estruturado, com o trecho e o mesmo prefixo da tradução', () => {
    const { body } = C.buildReviewRequest({ ...base, passage: 'This are.' });
    eq(body.output_config.format.type, 'json_schema');
    ok(body.messages[0].content.includes('<passage>\nThis are.\n</passage>'));
    eq(body.system, C.buildTranslateRequest(base).body.system);
  });

  await test('diferença: mostra só o que mudou', () => {
    const d = (a, b) => C.diffWords(a, b).map((p) => [p.type, p.text]);
    eq(d('\\begin{table}[h]', '\\begin{table}[ht]'), [['same', '\\begin{table}['], ['del', 'h'], ['add', 'ht'], ['same', ']']]);
    eq(d('a b c', 'a c'), [['same', 'a '], ['del', 'b '], ['same', 'c']]);
    eq(d('igual', 'igual'), [['same', 'igual']]);
    eq(d('', 'novo'), [['add', 'novo']]);
  });
  await test('diferença: remontar as partes devolve os dois textos', () => {
    const a = 'x & 1 \\\\\ny & 2 \\\\\n', b = 'x & 1 & 0 \\\\\nz & 2 & 0 \\\\\n';
    const p = C.diffWords(a, b);
    eq(p.filter((x) => x.type !== 'add').map((x) => x.text).join(''), a);
    eq(p.filter((x) => x.type !== 'del').map((x) => x.text).join(''), b);
  });
  await test('diferença: texto enorme não trava', () => {
    const t = performance.now(), big = (w) => Array.from({ length: 20000 }, (_, i) => w + i).join(' ');
    C.diffWords(big('a'), big('b')); ok(performance.now() - t < 1500);
  });
  await test('tradução para o português: pede o idioma, inverte o glossário e mantém o cache', () => {
    const user = (r) => r.body.messages[0].content;
    const pt = C.buildTranslateRequest({ ...base, to: 'pt' }), en = C.buildTranslateRequest(base);
    ok(user(pt).includes('into Brazilian Portuguese:') && user(pt).includes('right to left'));
    ok(!user(en).includes('Portuguese'));
    eq(pt.body.system, en.body.system);
  });
  await test('atualização: troca só a opacidade padrão antiga, uma única vez', () => {
    eq(C.upgradePrefs({ opacity: 88, direct: true }, '0.11.0'), { opacity: 70, direct: true });
    eq(C.upgradePrefs({ opacity: 88 }, '0.9.2'), { opacity: 70 });
    eq(C.upgradePrefs({ opacity: 95 }, '0.11.0'), { opacity: 95 });
    eq(C.upgradePrefs({ opacity: 88 }, '0.11.1'), { opacity: 88 });
    eq(C.upgradePrefs({ opacity: 88 }, '0.12.0'), { opacity: 88 });
  });
  await test('alteração: pedido leva trecho, comando e figuras, no mesmo prefixo', () => {
    const { body } = C.buildEditRequest({ ...base, command: '/centralize', passage: '\\begin{table}', figures: ['a.png'], preamble: '' });
    const user = body.messages[0].content;
    ok(user.includes('<passage>\n\\begin{table}\n</passage>') && user.includes('/centralize') && user.includes('a.png'));
    eq(body.system, C.buildTranslateRequest(base).body.system);
  });

  // ---------- OpenAI ----------
  const gpt = { ...base, model: 'gpt-6.2-sol' };
  await test('OpenAI: o modelo escolhido define a empresa', () => {
    eq(['claude-opus-5-6', 'claude-haiku-5-5', 'gpt-6.3-astra', 'gpt-6-luna'].map(C.providerOf), ['anthropic', 'anthropic', 'openai', 'openai']);
    eq([C.buildTranslateRequest(base).provider, C.buildTranslateRequest(gpt).provider], ['anthropic', 'openai']);
  });
  await test('OpenAI: pedido sem armazenamento e só com campos da Responses API', () => {
    const { body, betas } = C.buildTranslateRequest(gpt);
    eq(Object.keys(body).sort(), ['input', 'max_output_tokens', 'model', 'prompt_cache_options', 'reasoning', 'store', 'stream']);
    eq([body.model, body.stream, body.store, body.reasoning, betas], ['gpt-6.2-sol', true, false, { effort: 'low' }, []]);
  });
  await test('OpenAI: leva as mesmas instruções e o mesmo texto, com cache só na parte fixa', () => {
    const o = { files: [{ name: 'main.tex', text: 'RASCUNHO', on: true }], glossary: [{ pt: 'erro', en: 'error' }], before: 'ANTES' };
    const a = C.buildTranslateRequest({ ...base, ...o }).body, b = C.buildTranslateRequest({ ...gpt, ...o }).body;
    eq(b.input.map((m) => m.role), ['developer', 'user']);
    eq(b.input[0].content.map((c) => c.text), a.system.map((c) => c.text));
    eq(b.input[1].content.map((c) => c.text), [a.messages[0].content]);
    eq(b.input[0].content.map((c) => c.prompt_cache_breakpoint || null), [null, { mode: 'explicit' }]);
    eq(b.prompt_cache_options, { mode: 'explicit' });
    ok(b.input[1].content.every((c) => !c.prompt_cache_breakpoint));
  });
  await test('OpenAI: revisão e glossário usam saída estruturada estrita', () => {
    const r = C.buildReviewRequest({ ...gpt, passage: 'x' }).body.text.format;
    eq([r.type, r.strict, typeof r.name, r.schema.required], ['json_schema', true, 'string', ['suggestions']]);
    const g = C.buildGlossaryRequest({ model: 'gpt-6-luna', files: [], glossary: [] }).body;
    eq([g.text.format.schema.required, g.input.map((m) => m.role)], [['terms'], ['user']]);
  });
  const od = (delta) => ({ type: 'response.output_text.delta', delta });
  await test('OpenAI: junta o texto e só termina com response.completed', () => {
    const r = run({ type: 'response.created', response: {} }, od('Hel'), od('lo.'), { type: 'response.output_text.done', text: 'Hello.' });
    eq([r.text, r.done, r.error], ['Hello.', false, null]);
    eq(C.reduceEvent(r, { type: 'response.completed', response: {} }).done, true);
  });
  await test('OpenAI: recusa, corte e falha no meio viram erro', () => {
    ok(/recusou/.test(run(od('H'), { type: 'response.refusal.delta', delta: 'I' }, { type: 'response.completed' }).error));
    const cut = (reason) => run(od('H'), { type: 'response.incomplete', response: { incomplete_details: { reason } } }).error;
    ok(/longo/.test(cut('max_output_tokens'))); ok(/recusou/.test(cut('content_filter')));
    ok(/sobrecarregado/.test(run({ type: 'response.failed', response: { error: { code: 'server_is_overloaded', message: 'x' } } }).error));
    ok(/campo Y/.test(run({ type: 'error', code: 'invalid', message: 'campo Y' }).error));
  });
  await test('OpenAI: falta de crédito e limite de gasto não viram "espere um pouco"', () => {
    const e = (code) => C.describeApiError(429, { error: { code, message: 'x' } });
    ok(/crédito/.test(e('credit_balance_exhausted')) && /OpenAI/.test(e('credit_balance_exhausted')));
    ok(/crédito/.test(e('insufficient_quota')));
    ok(/limite de gasto/i.test(e('project_spend_limit_exceeded')));
    ok(/Espere/.test(e('rate_limit_exceeded')));
  });
  await test('chave colada no campo da outra empresa é recusada', () => {
    ok(C.keyProblem('openai', 'sk-ant-abc')); ok(C.keyProblem('anthropic', 'sk-proj-abc'));
    eq([C.keyProblem('anthropic', 'sk-ant-abc'), C.keyProblem('openai', 'sk-proj-abc'), C.keyProblem('openai', 'sk-abc'), C.keyProblem('openai', '')], [null, null, null, null]);
  });

  document.getElementById('out').textContent = results.map(r => `${r.ok ? 'ok  ' : 'FALHA'} ${r.name}${r.error ? ' — ' + r.error : ''}`).join('\n');
  await fetch('/results', { method: 'POST', body: JSON.stringify(results) });
})();
