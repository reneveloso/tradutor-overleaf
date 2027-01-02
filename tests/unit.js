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

  // ---------- traduzir só o que mudou ----------
  const S = (pt, gap = '') => ({ pt, en: `[${pt}]`, gap });
  const plan = (pieces, text) => { const r = C.planTranslation(pieces, text); return [r.head.map((p) => p.pt), r.source, r.foot.map((p) => p.pt)]; };
  await test('frase nova no fim: só ela vai para a tradução', () => {
    eq(plan([S('Um.'), S('Dois.', ' ')], 'Um. Dois. Três.'), [['Um.', 'Dois.'], 'Três.', []]);
  });
  await test('frase mudada no meio: só ela vai, e as vizinhas ficam', () => {
    eq(plan([S('Um.'), S('Dois.', ' '), S('Três.', ' ')], 'Um. Dois mudou. Três.'), [['Um.'], 'Dois mudou.', ['Três.']]);
  });
  await test('frase apagada: nada a traduzir', () => {
    eq(plan([S('Um.'), S('Dois.', ' '), S('Três.', ' ')], 'Um. Três.'), [['Um.'], '', ['Três.']]);
    eq(plan([S('Um.'), S('Dois.', ' ')], ' Um. '), [['Um.'], '', []]);
  });
  await test('frase que ainda não terminou é retraduzida inteira', () => {
    eq(plan([S('O erro')], 'O erro caiu.'), [[], 'O erro caiu.', []]);
    eq(plan([S('Um.'), S('O erro', ' ')], 'Um. O erro caiu.'), [['Um.'], 'O erro caiu.', []]);
    eq(plan([S('Um.'), S('Dois.', ' ')], 'Um Dois.'), [[], 'Um Dois.', []]);
    eq(plan([S('Veja a Fig.')], 'Veja a Fig. 2.'), [[], 'Veja a Fig. 2.', []]);
  });
  await test('linha em branco separa, mesmo sem ponto', () => {
    eq(plan([S('Título')], 'Título\n\nTexto.'), [['Título'], 'Texto.', []]);
    eq(plan([S('Título')], 'Título\nTexto.'), [[], 'Título\nTexto.', []]);
  });
  await test('comando LaTeX aberto não é partido ao meio', () => {
    eq(plan([S('\\textbf{Um.')], '\\textbf{Um. Dois.}'), [[], '\\textbf{Um. Dois.}', []]);
    eq(plan([S('\\begin{itemize} \\item Um.')], '\\begin{itemize} \\item Um. \\item Dois. \\end{itemize}')[0], []);
    eq(plan([S('Custa \\{5.')], 'Custa \\{5. Fim.'), [['Custa \\{5.'], 'Fim.', []]);
    eq(plan([S('Se $x=1.')], 'Se $x=1. 5$ vale.')[0], []);
  });
  await test('frases repetidas não são contadas duas vezes', () => {
    eq(plan([S('Sim.'), S('Sim.', ' ')], 'Sim.'), [['Sim.'], '', []]);
  });
  await test('a tradução montada respeita os parágrafos do português', () => {
    const { head, source, gap, foot } = C.planTranslation([S('Um.'), S('Três.', ' ')], 'Um.\n\nDois. Três.');
    eq(C.joinPieces([...head, { pt: source, en: '[Dois.]', gap }, ...foot]), '[Um.]\n\n[Dois.] [Três.]');
  });
  await test('a correção feita à mão no inglês fica na frase certa', () => {
    const pieces = [S('Um.'), S('Dois.', ' '), S('Três.', ' ')];
    const edited = C.editPieces(pieces, '[Um.] [Two!] [Três.]');
    eq(edited.map((p) => p.en), ['[Um.]', '[Two!]', '[Três.]']);
    const r = C.planTranslation(edited, 'Um. Dois. Quatro.');
    eq([C.joinPieces(r.head), r.source], ['[Um.] [Two!]', 'Quatro.']);
  });
  await test('correção que junta frases, acrescenta ou apaga também é guardada', () => {
    const pieces = [S('Um.'), S('Dois.', ' '), S('Três.', ' ')];
    eq(C.editPieces(pieces, '[Um.] and [Três.]').map((p) => [p.pt, p.en]), [['Um.', '[Um.]'], ['Dois.', 'and'], ['Três.', '[Três.]']]);
    eq(C.joinPieces(C.editPieces(pieces, '[Um.] [Dois.] [Três.] More.')), '[Um.] [Dois.] [Três.] More.');
    eq(C.joinPieces(C.editPieces(pieces, 'Start [Um.] [Dois.] [Três.]')), 'Start [Um.] [Dois.] [Três.]');
    eq(C.joinPieces(C.editPieces(pieces, '[Um.] [Três.]')), '[Um.] [Três.]');
    eq(C.joinPieces(C.editPieces(pieces, 'tudo outro')), 'tudo outro');
    eq(C.planTranslation(C.editPieces(pieces, 'tudo outro'), 'Um. Dois. Três.').source, '');
  });

  // ---------- sentido, instruções, versões ----------
  await test('reconhece trecho em inglês, e na dúvida fica com o português', () => {
    const en = ['The error was small.', 'We propose a method for \\textbf{robust} training of networks.', 'The results of the \\ref{tab:x} are in the paper, from São Paulo.'];
    const pt = ['O erro foi pequeno.', 'measured', '', 'Propomos o uso de deep learning e de transfer learning com the best model.', '\\begin{table}[h] a & b \\end{table}', 'Resultados do método no conjunto de teste'];
    eq(en.map(C.isEnglish), [true, true, true]);
    eq(pt.map(C.isEnglish), [false, false, false, false, false, false]);
  });
  const ctx = { model: 'claude-opus-5-6', effort: 'low', files: [], glossary: [], before: '', after: '' };
  const userText = (r) => r.body.messages[0].content, fixed = (r) => r.body.system.map((s) => s.text).join('\n');
  await test('as instruções do projeto vão em todos os pedidos, na parte fixa', () => {
    const c = { ...ctx, instructions: 'Inglês britânico.' };
    for (const r of [C.buildTranslateRequest({ ...c, source: 'a' }), C.buildCommandRequest({ ...c, command: '/x' }), C.buildEditRequest({ ...c, command: '/x', passage: 'a' }), C.buildReviewRequest({ ...c, passage: 'a' })]) {
      ok(fixed(r).includes('<author_instructions>\nInglês britânico.\n</author_instructions>'));
      ok(!userText(r).includes('britânico'));
      ok(r.body.system.at(-1).cache_control);
    }
    ok(!/<author_instructions>\n/.test(fixed(C.buildTranslateRequest({ ...ctx, source: 'a', instructions: '  ' }))));
  });
  await test('outra versão: o pedido mostra as anteriores', () => {
    const r = [C.buildTranslateRequest({ ...ctx, source: 'a', avoid: ['One.', 'Two.'] }), C.buildCommandRequest({ ...ctx, command: '/x', avoid: ['One.'] }), C.buildEditRequest({ ...ctx, command: '/x', passage: 'a', avoid: ['One.'] })].map(userText);
    for (const t of r) ok(t.includes('<previous_version>\nOne.\n</previous_version>'));
    ok(r[0].includes('<previous_version>\nTwo.\n</previous_version>'));
    ok(!userText(C.buildTranslateRequest({ ...ctx, source: 'a' })).includes('previous_version'));
  });

  // ---------- citações ----------
  const BIB = `@string{ieee = "IEEE"}
@comment{ @article{fora, title={x}} }
@article{silva2020,
  author = {Silva, Jo{\\~a}o and Concei{\\c c}{\\~a}o, Ana and Lima, B. and Reis, C.},
  title = {{Redes} neurais profundas em {UTI}s},
  journal = ieee, year = 2020
}
@InProceedings{souza_19, title = "Um {\\"U}ber teste, com v{\\'\\i}rgula", author="Souza, Mar{\\'\\i}a", date = {2019-05-01}}
@book(knuth, title={The TeXbook}, author={Knuth, Donald E.}, year={1984})
@misc{semnada}`;
  await test('lê o .bib, com chaves aninhadas, aspas e acentos', () => {
    eq(C.parseBib(BIB), [
      { key: 'silva2020', author: 'Silva, João; Conceição, Ana; Lima, B. et al.', year: '2020', title: 'Redes neurais profundas em UTIs' },
      { key: 'souza_19', author: 'Souza, María', year: '2019', title: 'Um Über teste, com vírgula' },
      { key: 'knuth', author: 'Knuth, Donald E.', year: '1984', title: 'The TeXbook' },
      { key: 'semnada', author: '', year: '', title: '' },
    ]);
  });
  await test('.bib quebrado não trava nem perde as entradas boas', () => {
    eq(C.parseBib('@article{a, title={Sem fim').map((r) => r.key), ['a']);
    eq(C.parseBib('texto @ solto\n@article{b, title={B}}').map((r) => r.key), ['b']);
    eq(C.parseBib(''), []);
  });
  await test('sabe quando o comando pede uma citação', () => {
    for (const s of ['/latex cite o artigo do Silva sobre redes', '/citar Silva 2020', '/latex parágrafo sobre redes, citando Souza', '/latex mantenha o texto e cite Souza', '/latex sem alterar o sentido, cite Souza', '/citação do Knuth', '/latex \\cite Silva']) ok(C.wantsCitation(s), s);
    for (const s of ['/latex tabela com recitais', '/latex referência à figura 2', '/latex lista de cidades', '/figura explicitação', '/latex encurte sem perder dados nem citações', '/latex resuma sem mexer nas citações', '/latex mantenha as citações', '/latex não cite ninguém']) ok(!C.wantsCitation(s), s);
  });
  await test('com .bib grande, manda primeiro as que combinam com o pedido', () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ key: `k${i}`, author: 'Outro', year: '2001', title: `Tema ${i}` }));
    many[420] = { key: 'silva2020', author: 'Silva, João', year: '2020', title: 'Redes neurais' };
    const some = C.pickReferences(many, '/latex cite o Silva sobre redes', 100);
    eq([some.length, some[0].key], [100, 'silva2020']);
    eq(C.pickReferences(many.slice(0, 3), 'x', 100).length, 3);
  });
  await test('as referências vão no pedido, e as chaves citadas são conferidas', () => {
    const references = C.parseBib(BIB).slice(0, 1);
    for (const r of [C.buildCommandRequest({ ...ctx, command: '/cite Silva', references }), C.buildEditRequest({ ...ctx, command: '/cite Silva', passage: 'a', references })]) {
      ok(userText(r).includes('<references>\nsilva2020 | Silva, João; Conceição, Ana; Lima, B. et al. | 2020 | Redes neurais profundas em UTIs\n</references>'), userText(r));
    }
    eq(C.citedKeys('Veja \\citep[p.~2]{a, b} e \\citeonline{c}; \\textcite{a} \\ref{x}'), ['a', 'b', 'c']);
  });

  // ---------- projeto em vários arquivos ----------
  await test('acha os pacotes no arquivo principal, seguindo o que ele inclui', () => {
    const files = [
      { name: 'cap/um.tex', text: '\\chapter{Um}' },
      { name: 'modelo/exemplo.tex', text: '\\documentclass{book}\\usepackage{errado}\\begin{document}\\end{document}' },
      { name: 'tese.tex', text: '\\documentclass{abntex2}\n\\input{config/pacotes}\n\\input{falta}\n\\begin{document}\n\\include{cap/um}\n\\end{document}' },
      { name: 'config/pacotes.tex', text: '\\usepackage{booktabs}' },
    ];
    const p = C.preambleFrom(files);
    ok(p.includes('abntex2') && p.includes('\\usepackage{booktabs}') && p.includes('\\input{falta}') && !p.includes('errado') && !p.includes('\\begin{document}'), p);
    eq(C.preambleFrom(files.slice(0, 1)), '');
    eq(C.preambleFrom([]), '');
  });

  // ---------- gasto ----------
  const near = (a, b) => ok(Math.abs(a - b) < 1e-9, `esperado ${b}, veio ${a}`);
  const after = (...ev) => ev.reduce(C.reduceEvent, C.initialResult());
  const begun = { type: 'message_start', message: { model: 'claude-opus-5-6', usage: { input_tokens: 1000, cache_creation_input_tokens: 100000, cache_read_input_tokens: 0, output_tokens: 1 } } };
  await test('calcula o custo na Anthropic: entrada, cache gravado, cache lido e saída', () => {
    near(C.costOf('claude-opus-5-6', after(begun, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1000 } })), 0.004 + 0.5 + 0.02);
    near(C.costOf('claude-opus-5-6', after({ ...begun, message: { usage: { input_tokens: 1000, cache_read_input_tokens: 100000, output_tokens: 0 } } })), 0.004 + 0.02);
    near(C.costOf('claude-sonnet-5-6', after({ type: 'message_start', message: { usage: { input_tokens: 1e6 } } })), 2);
  });
  await test('no Haiku, pedido longo usa o preço maior, contando o cache', () => {
    const haiku = (read) => C.costOf('claude-haiku-5-5', after({ type: 'message_start', message: { usage: { input_tokens: 10000, cache_read_input_tokens: read, output_tokens: 0 } } }));
    near(haiku(90000), 0.001 + 0.0009);
    near(haiku(90001), 0.005 + 90001 * 0.05e-6);
  });
  await test('se outro modelo atendeu, cada tentativa entra pelo preço dela', () => {
    const r = after(begun, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 100, iterations: [
      { type: 'message', model: 'claude-opus-5-6', input_tokens: 1000, output_tokens: 0 },
      { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: 1000, output_tokens: 100 }] } });
    near(C.costOf('claude-opus-5-6', r), 0.004 + 0.005 + 0.0025);
    near(C.costOf('claude-opus-5-6', after({ type: 'message_start', message: { model: 'claude-opus-4-8', usage: { input_tokens: 1000 } } })), 0.005);
    near(C.costOf('claude-opus-5-6', after({ type: 'message_start', message: { model: 'modelo-novo', usage: { input_tokens: 1000 } } })), 0.004);
  });
  await test('calcula o custo na OpenAI, onde a entrada já inclui o cache', () => {
    const gpt = (usage, type = 'response.completed') => C.costOf('gpt-6.3-astra', after({ type, response: { usage, incomplete_details: { reason: 'max_output_tokens' } } }));
    near(gpt({ input_tokens: 12000, input_tokens_details: { cached_tokens: 4000, cache_write_tokens: 7000 }, output_tokens: 1000 }), 1000 * 8e-6 + 4000 * 0.4e-6 + 7000 * 10e-6 + 0.04);
    near(gpt({ input_tokens: 272001, output_tokens: 1000 }), 272001 * 16e-6 + 0.06);
    near(gpt({ input_tokens: 1000, output_tokens: 0 }, 'response.incomplete'), 0.008);
  });
  await test('pedido interrompido conta a entrada e o que já tinha chegado', () => {
    near(C.costOf('claude-opus-5-6', after(begun, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'x'.repeat(300) } })), 0.504 + 100 * 20e-6);
    eq(C.costOf('claude-opus-5-6', after()), 0);
    eq(C.costOf('gpt-6.3-astra', after({ type: 'response.output_text.delta', delta: 'abc' })), 0);
  });
  await test('soma o gasto por dia e por modelo, e guarda só este mês e o anterior', () => {
    let s = C.addSpend(undefined, '2026-10-31', 'a', 9);
    s = C.addSpend(s, '2026-12-31', 'a', 1);
    s = C.addSpend(s, '2027-01-01', 'a', 0.25);
    s = C.addSpend(s, '2027-01-01', 'a', 0.25);
    s = C.addSpend(s, '2027-01-02', 'b', 2);
    eq(Object.keys(s), ['2026-12-31', '2027-01-01', '2027-01-02']);
    eq(C.sumSpend(s, '2027-01-01'), { usd: 0.5, count: 2, models: { a: 0.5 } });
    eq(C.sumSpend(s, '2027-01'), { usd: 2.5, count: 3, models: { a: 0.5, b: 2 } });
    eq(C.sumSpend(s, C.monthBefore('2027-01-02')), { usd: 1, count: 1, models: { a: 1 } });
    eq(C.sumSpend(undefined, '2027-01'), { usd: 0, count: 0, models: {} });
    eq([C.dayOf(new Date(2027, 0, 5, 23, 59)), C.monthBefore('2027-03-31')], ['2027-01-05', '2027-02']);
  });
  await test('escreve valores em dólar', () => {
    eq([0, 0.004, 0.005, 0.524, 12.3].map(C.usd), ['US$ 0,00', 'menos de US$ 0,01', 'US$ 0,01', 'US$ 0,52', 'US$ 12,30']);
  });
  await test('estima quanto o contexto custa no primeiro pedido e nos seguintes', () => {
    const c = C.contextCost('claude-opus-5-6', 300000);
    near(c.first, 0.5); near(c.next, 0.02);
    near(C.contextCost('gpt-6-luna', 300000).first, 0.0125);
  });
  await test('só atualiza o contexto quando o cache já expirou', () => {
    const min = 60000, now = 100 * min, go = (updated, asked, model = 'claude-opus-5-6') => C.shouldRefresh({ now, updated: now - updated * min, asked: asked === null ? 0 : now - asked * min, model });
    eq([go(60, null), go(60, 6), go(60, 4), go(4, null)], [true, true, false, false]);
    eq([go(60, 20, 'gpt-6.3-astra'), go(60, 31, 'gpt-6.3-astra')], [false, true]);
  });

  document.getElementById('out').textContent = results.map(r => `${r.ok ? 'ok  ' : 'FALHA'} ${r.name}${r.error ? ' — ' + r.error : ''}`).join('\n');
  await fetch('/results', { method: 'POST', body: JSON.stringify(results) });
})();
