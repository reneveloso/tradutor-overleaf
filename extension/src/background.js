// Única parte da extensão que conhece a chave de API e que fala com a Anthropic.
importScripts('core.js');
const { PTEN } = globalThis;

// Impede que os scripts injetados na página leiam o armazenamento (e a chave) diretamente.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

const DEFAULTS = { model: 'claude-opus-5-6', effort: 'low', opacity: PTEN.OPACITY, direct: false, keepOriginal: true, box: null };
const PROJECT = { source: null, updated: null, files: [], glossary: [] };

const getPrefs = async () => ({ ...DEFAULTS, ...(await chrome.storage.local.get('prefs')).prefs });
const getKey = async () => (await chrome.storage.local.get('apiKey')).apiKey || '';
const hasConsent = async () => (await chrome.storage.local.get('consent')).consent === true;
const getProject = async (id) => ({ ...PROJECT, ...(await chrome.storage.local.get(`project:${id}`))[`project:${id}`] });

const handlers = {
  async state({ projectId }) {
    return { hasKey: !!(await getKey()) && (await hasConsent()), prefs: await getPrefs(), project: await getProject(projectId) };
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

async function callClaude({ body, betas }, signal, onText) {
  if (!(await hasConsent())) throw new Error('Abra Opções para autorizar o envio dos textos à IA.');
  // fetch direto porque a extensão não tem etapa de build para embutir o SDK oficial.
  const headers = {
    'content-type': 'application/json',
    'x-api-key': await getKey(),
    'anthropic-version': '2026-10-21',
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  if (betas.length) headers['anthropic-beta'] = betas.join(',');
  let res;
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers, body: JSON.stringify(body), signal });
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
        send({ done: true, text: await callClaude(req, abort.signal, (text) => send({ text })) });
      } else if (port.name === 'command') {
        const { before, after, preamble, command, figure, dictated } = msg;
        const req = PTEN.buildCommandRequest({ model, effort, files, glossary, before, after, preamble, command, figure, dictated });
        send({ done: true, text: PTEN.stripFences(await callClaude(req, abort.signal, (text) => send({ text }))) });
      } else if (port.name === 'edit') {
        const { before, after, preamble, command, passage, figures, dictated } = msg;
        const req = PTEN.buildEditRequest({ model, effort, files, glossary, before, after, preamble, command, passage, figures, dictated });
        send({ done: true, text: PTEN.stripFences(await callClaude(req, abort.signal, (text) => send({ text }))) });
      } else if (port.name === 'review') {
        const { before, after, passage } = msg;
        const req = PTEN.buildReviewRequest({ model, effort: 'medium', files, glossary, before, after, passage });
        send({ done: true, ...PTEN.placeSuggestions(passage, JSON.parse(await callClaude(req, abort.signal, () => {})).suggestions) });
      } else if (port.name === 'glossary') {
        const text = await callClaude(PTEN.buildGlossaryRequest({ model, files, glossary }), abort.signal, () => {});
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
