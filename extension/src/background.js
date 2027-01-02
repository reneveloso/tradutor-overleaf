// Única parte da extensão que conhece a chave de API e que fala com a Anthropic ou a OpenAI.
if (globalThis.importScripts) importScripts('core.js'); // no Firefox, o manifesto já carrega core.js antes
const { PTEN } = globalThis;

// Impede que os scripts injetados na página leiam o armazenamento (e a chave) diretamente. O Firefox ainda não oferece isso.
chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });

const DEFAULTS = { model: 'claude-opus-5-6', effort: 'low', opacity: PTEN.OPACITY, direct: false, keepOriginal: true, citeOk: '', box: null };
const PROJECT = { source: null, updated: null, name: '', instructions: '', files: [], glossary: [] };

const getPrefs = async () => ({ ...DEFAULTS, ...(await chrome.storage.local.get('prefs')).prefs });
// Chave e autorização são separadas por empresa: autorizar uma não autoriza a outra.
const STORED = { anthropic: { key: 'apiKey', consent: 'consent' }, openai: { key: 'openaiKey', consent: 'openaiConsent' } };
const getAccess = async (provider) => {
  const names = STORED[provider], saved = await chrome.storage.local.get([names.key, names.consent]);
  // O acesso à OpenAI é opcional no manifesto: sem ele, nem os erros da API dá para ler.
  const allowed = provider !== 'openai' || await chrome.permissions.contains({ origins: ['https://api.openai.com/*'] });
  return { key: saved[names.key] || '', consent: allowed && saved[names.consent] === true };
};
const getProject = async (id) => ({ ...PROJECT, ...(await chrome.storage.local.get(`project:${id}`))[`project:${id}`] });

// Gasto estimado. A fila evita que dois pedidos simultâneos gravem um por cima do outro.
let spending = Promise.resolve();
const addSpend = (model, usd) => (spending = spending.then(async () => {
  const { spend } = await chrome.storage.local.get('spend');
  await chrome.storage.local.set({ spend: PTEN.addSpend(spend, PTEN.dayOf(new Date()), model, usd) });
}).catch(() => {}));
const getSpend = async () => {
  const { spend } = await chrome.storage.local.get('spend'), day = PTEN.dayOf(new Date());
  return { today: PTEN.sumSpend(spend, day).usd, month: PTEN.sumSpend(spend, day.slice(0, 7)).usd };
};
// Hora do último pedido de cada projeto: diz se o cache da IA ainda vale.
const askedKey = (id) => `asked:${id}`;

const handlers = {
  async state({ projectId }) {
    const prefs = await getPrefs(), { key, consent } = await getAccess(PTEN.providerOf(prefs.model));
    const asked = (await chrome.storage.session.get(askedKey(projectId)))[askedKey(projectId)] || 0;
    return { hasKey: !!key && consent, prefs, project: await getProject(projectId), asked, spend: await getSpend() };
  },
  async savePrefs({ prefs }) {
    await chrome.storage.local.set({ prefs: { ...(await getPrefs()), ...prefs } });
  },
  async saveProject({ projectId, patch }) {
    await chrome.storage.local.set({ [`project:${projectId}`]: { ...(await getProject(projectId)), ...patch } });
  },
  // Glossários dos outros projetos, para copiar os termos.
  async glossaries({ projectId }) {
    return Object.entries(await chrome.storage.local.get(null))
      .filter(([k, v]) => k.startsWith('project:') && k !== `project:${projectId}` && v.glossary?.length)
      .map(([k, v]) => ({ id: k.slice(8), name: v.name || '', glossary: v.glossary }));
  },
  async openOptions() { await chrome.runtime.openOptionsPage(); },
  // Atalhos do tipo Alt+letra, como estão configurados: { T: 'toggle' }.
  async keys() {
    const simple = (await chrome.commands.getAll()).filter((c) => /^Alt\+[A-Z]$/.test(c.shortcut));
    return Object.fromEntries(simple.map((c) => [c.shortcut.slice(4), COMMANDS[c.name]]));
  },
};

chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
  handlers[msg.type](msg).then((data) => respond({ data }), (e) => respond({ error: e.message }));
  return true;
});

// fetch direto porque a extensão não tem etapa de build para embutir os SDKs oficiais.
const ENDPOINTS = {
  anthropic: {
    url: 'https://api.anthropic.com/v1/messages',
    headers: (key, betas) => ({
      'x-api-key': key,
      'anthropic-version': '2026-10-21',
      'anthropic-dangerous-direct-browser-access': 'true',
      ...(betas.length ? { 'anthropic-beta': betas.join(',') } : {}),
    }),
  },
  openai: { url: 'https://api.openai.com/v1/responses', headers: (key) => ({ authorization: `Bearer ${key}` }) },
};

async function callAI({ provider, body, betas }, signal, onText) {
  const { key, consent } = await getAccess(provider);
  if (!key || !consent) throw new Error(`Abra Opções para informar a chave da ${PTEN.COMPANY[provider]} e autorizar o envio dos textos a ela.`);
  const { url, headers } = ENDPOINTS[provider];
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers(key, betas) }, body: JSON.stringify(body), signal });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new Error('Não consegui falar com a API. Confira sua conexão.');
  }
  if (!res.ok) throw new Error(PTEN.describeApiError(res.status, await res.json().catch(() => ({}))));

  const parser = PTEN.createSseParser();
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let result = PTEN.initialResult();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      result = parser.feed(value).reduce(PTEN.reduceEvent, result);
      if (result.error) throw new Error(result.error);
      onText(result.text);
    }
  } finally { // recusas e pedidos cancelados também podem ser cobrados
    const usd = PTEN.costOf(body.model, result);
    if (usd) await addSpend(body.model, usd);
  }
  if (!result.done) throw new Error('A conexão caiu antes do fim da resposta. Tente de novo.');
  return result.text.trim();
}

// Cada pedido à IA usa uma porta própria: fechar a porta cancela o pedido.
chrome.runtime.onConnect.addListener((port) => {
  const abort = new AbortController();
  port.onDisconnect.addListener(() => abort.abort());
  const send = (m) => { if (!abort.signal.aborted) port.postMessage(m); };
  const finish = async (m) => send({ ...m, spend: await getSpend() });
  port.onMessage.addListener(async (msg) => {
    // O Chrome desliga a extensão depois de 30 s sem eventos, mesmo no meio de um pedido. Uma chamada qualquer zera a contagem.
    const awake = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
    abort.signal.addEventListener('abort', () => clearInterval(awake));
    try {
      const { model, effort } = await getPrefs();
      const { files, glossary, instructions } = await getProject(msg.projectId);
      const ctx = { model, effort, files, glossary, instructions, before: msg.before, after: msg.after };
      if (port.name !== 'glossary') await chrome.storage.session.set({ [askedKey(msg.projectId)]: Date.now() });
      if (port.name === 'translate') {
        const req = PTEN.buildTranslateRequest({ ...ctx, source: msg.source, dictated: msg.dictated, to: msg.to, avoid: msg.avoid });
        await finish({ done: true, text: await callAI(req, abort.signal, (text) => send({ text })) });
      } else if (port.name === 'command') {
        const { preamble, command, figure, references, avoid, dictated } = msg;
        const req = PTEN.buildCommandRequest({ ...ctx, preamble, command, figure, references, avoid, dictated });
        await finish({ done: true, text: PTEN.stripFences(await callAI(req, abort.signal, (text) => send({ text }))) });
      } else if (port.name === 'edit') {
        const { preamble, command, passage, figures, references, avoid, dictated } = msg;
        const req = PTEN.buildEditRequest({ ...ctx, preamble, command, passage, figures, references, avoid, dictated });
        await finish({ done: true, text: PTEN.stripFences(await callAI(req, abort.signal, (text) => send({ text }))) });
      } else if (port.name === 'review') {
        const req = PTEN.buildReviewRequest({ ...ctx, effort: 'medium', passage: msg.passage });
        await finish({ done: true, ...PTEN.placeSuggestions(msg.passage, JSON.parse(await callAI(req, abort.signal, () => {})).suggestions) });
      } else if (port.name === 'glossary') {
        const text = await callAI(PTEN.buildGlossaryRequest({ model, files, glossary }), abort.signal, () => {});
        await finish({ done: true, terms: PTEN.mergeGlossary([], JSON.parse(text).terms) });
      }
    } catch (e) {
      await finish({ error: e.message });
    } finally { clearInterval(awake); }
  });
});

const tell = (tab, type) => tab?.id && chrome.tabs.sendMessage(tab.id, { type }).catch(() => {});
chrome.action.onClicked.addListener((tab) => tell(tab, 'icon')); // só abre e fecha; o atalho também leva o cursor à janela
const COMMANDS = { 'toggle-panel': 'toggle', dictate: 'dictate', 'dictate-command': 'dictateCommand', review: 'review', 'edit-selection': 'edit' };
chrome.commands.onCommand.addListener((name, tab) => tell(tab, COMMANDS[name]));
chrome.runtime.onInstalled.addListener(async ({ reason, previousVersion }) => {
  if (reason === 'install') chrome.runtime.openOptionsPage();
  if (reason !== 'update') return;
  const { prefs } = await chrome.storage.local.get('prefs');
  if (prefs) await chrome.storage.local.set({ prefs: PTEN.upgradePrefs(prefs, previousVersion) });
});
