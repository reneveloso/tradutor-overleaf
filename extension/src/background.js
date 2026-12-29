// Única parte da extensão que conhece a chave de API e que fala com a Anthropic ou a OpenAI.
importScripts('core.js');
const { PTEN } = globalThis;

// Impede que os scripts injetados na página leiam o armazenamento (e a chave) diretamente.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

const DEFAULTS = { model: 'claude-opus-5-6', effort: 'low', opacity: PTEN.OPACITY, direct: false, keepOriginal: true, box: null };
const PROJECT = { source: null, updated: null, files: [], glossary: [] };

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

const handlers = {
  async state({ projectId }) {
    const prefs = await getPrefs(), { key, consent } = await getAccess(PTEN.providerOf(prefs.model));
    return { hasKey: !!key && consent, prefs, project: await getProject(projectId) };
  },
  async savePrefs({ prefs }) {
    await chrome.storage.local.set({ prefs: { ...(await getPrefs()), ...prefs } });
  },
  async saveProject({ projectId, patch }) {
    await chrome.storage.local.set({ [`project:${projectId}`]: { ...(await getProject(projectId)), ...patch } });
  },
  async openOptions() { await chrome.runtime.openOptionsPage(); },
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
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    result = parser.feed(value).reduce(PTEN.reduceEvent, result);
    if (result.error) throw new Error(result.error);
    onText(result.text);
  }
  if (!result.done) throw new Error('A conexão caiu antes do fim da resposta. Tente de novo.');
  return result.text.trim();
}

// Cada pedido à IA usa uma porta própria: fechar a porta cancela o pedido.
chrome.runtime.onConnect.addListener((port) => {
  const abort = new AbortController();
  port.onDisconnect.addListener(() => abort.abort());
  const send = (m) => { if (!abort.signal.aborted) port.postMessage(m); };
  port.onMessage.addListener(async (msg) => {
    try {
      const { model, effort } = await getPrefs();
      const { files, glossary } = await getProject(msg.projectId);
      if (port.name === 'translate') {
        const req = PTEN.buildTranslateRequest({ model, effort, files, glossary, before: msg.before, after: msg.after, source: msg.source, dictated: msg.dictated, to: msg.to });
        send({ done: true, text: await callAI(req, abort.signal, (text) => send({ text })) });
      } else if (port.name === 'command') {
        const { before, after, preamble, command, figure, dictated } = msg;
        const req = PTEN.buildCommandRequest({ model, effort, files, glossary, before, after, preamble, command, figure, dictated });
        send({ done: true, text: PTEN.stripFences(await callAI(req, abort.signal, (text) => send({ text }))) });
      } else if (port.name === 'edit') {
        const { before, after, preamble, command, passage, figures, dictated } = msg;
        const req = PTEN.buildEditRequest({ model, effort, files, glossary, before, after, preamble, command, passage, figures, dictated });
        send({ done: true, text: PTEN.stripFences(await callAI(req, abort.signal, (text) => send({ text }))) });
      } else if (port.name === 'review') {
        const { before, after, passage } = msg;
        const req = PTEN.buildReviewRequest({ model, effort: 'medium', files, glossary, before, after, passage });
        send({ done: true, ...PTEN.placeSuggestions(passage, JSON.parse(await callAI(req, abort.signal, () => {})).suggestions) });
      } else if (port.name === 'glossary') {
        const text = await callAI(PTEN.buildGlossaryRequest({ model, files, glossary }), abort.signal, () => {});
        send({ done: true, terms: PTEN.mergeGlossary([], JSON.parse(text).terms) });
      }
    } catch (e) {
      send({ error: e.message });
    }
  });
});

const tell = (tab, type) => tab?.id && chrome.tabs.sendMessage(tab.id, { type }).catch(() => {});
chrome.action.onClicked.addListener((tab) => tell(tab, 'toggle'));
const COMMANDS = { 'toggle-panel': 'toggle', dictate: 'dictate', 'dictate-command': 'dictateCommand', review: 'review', 'edit-selection': 'edit' };
chrome.commands.onCommand.addListener((name, tab) => tell(tab, COMMANDS[name]));
chrome.runtime.onInstalled.addListener(async ({ reason, previousVersion }) => {
  if (reason === 'install') chrome.runtime.openOptionsPage();
  if (reason !== 'update') return;
  const { prefs } = await chrome.storage.local.get('prefs');
  if (prefs) await chrome.storage.local.set({ prefs: PTEN.upgradePrefs(prefs, previousVersion) });
});
