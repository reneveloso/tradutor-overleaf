const $ = (id) => document.getElementById(id);
const { PTEN } = globalThis;
const FIELDS = ['model', 'effort', 'opacity'];
// Campo da chave e da autorização de cada empresa.
const ACCESS = { anthropic: { key: 'key', consent: 'consent' }, openai: { key: 'openaiKey', consent: 'openaiConsent' } };

// Dados da seção Sobre. O que estiver vazio não aparece.
const ABOUT = { author: 'Renê Rodrigues Veloso', authorUrl: 'https://github.com/reneveloso', email: 'rene.veloso@unimontes.br', repo: 'https://github.com/reneveloso/tradutor-overleaf' };

function renderAbout({ author, authorUrl, email, repo } = ABOUT) {
  const link = (href, textContent) => Object.assign(document.createElement('a'), { href, textContent, target: '_blank', rel: 'noreferrer' });
  $('version').textContent = chrome.runtime.getManifest().version;
  $('authorRow').hidden = !author;
  $('author').replaceChildren(authorUrl ? link(authorUrl, author) : author);
  $('emailRow').hidden = !email;
  $('email').replaceChildren(email ? link(`mailto:${email}`, email) : '');
  $('repoRow').hidden = !repo;
  $('repo').replaceChildren(...(repo ? [link(repo, 'Código no GitHub'), ' · ', link(`${repo}/issues`, 'Relatar um problema')] : []));
}
renderAbout();

async function renderSpend() {
  const { spend } = await chrome.storage.local.get('spend');
  const day = PTEN.dayOf(new Date()), month = PTEN.sumSpend(spend, day.slice(0, 7));
  const total = ({ usd, count }) => `${PTEN.usd(usd)} em ${count} ${count === 1 ? 'pedido' : 'pedidos'}`;
  const rows = [
    ['Hoje', total(PTEN.sumSpend(spend, day))],
    ['Este mês', total(month)],
    ...Object.entries(month.models).sort(([, a], [, b]) => b - a).map(([id, usd]) => [`• ${PTEN.MODELS[id]?.name || id}`, PTEN.usd(usd)]),
    ['Mês passado', total(PTEN.sumSpend(spend, PTEN.monthBefore(day)))],
  ];
  $('spendRows').replaceChildren(...rows.map(([name, value]) => {
    const div = document.createElement('div');
    div.append(Object.assign(document.createElement('dt'), { textContent: name }), Object.assign(document.createElement('dd'), { textContent: value }));
    return div;
  }));
}
renderSpend();
chrome.storage.onChanged.addListener((changes) => { if (changes.spend) renderSpend(); });

if (chrome.runtime.getURL('').startsWith('moz-')) { // o Firefox tem outra tela de atalhos
  const open = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Trocar os atalhos' });
  open.addEventListener('click', () => chrome.commands.openShortcutSettings());
  $('shortcuts').replaceChildren('Atalhos: Alt+T, Alt+R, Alt+V e Alt+C.', document.createElement('br'), open);
}

const showOpacity = () => { $('opacityValue').textContent = $('opacity').value; };

(async () => {
  const { apiKey, consent, openaiKey, openaiConsent } = await chrome.storage.local.get(['apiKey', 'consent', 'openaiKey', 'openaiConsent']);
  const { data } = await chrome.runtime.sendMessage({ type: 'state', projectId: '' });
  $('key').value = apiKey || '';
  $('consent').checked = consent === true;
  $('openaiKey').value = openaiKey || '';
  $('openaiConsent').checked = openaiConsent === true;
  for (const f of FIELDS) $(f).value = data.prefs[f];
  showOpacity();
  document.body.dataset.ready = '1';
})();

$('opacity').addEventListener('input', showOpacity);
$('form').addEventListener('input', () => { $('saved').textContent = ''; });
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const say = (text) => { $('saved').textContent = text; };
  const key = (provider) => $(ACCESS[provider].key).value.trim();
  const allowed = (provider) => $(ACCESS[provider].consent).checked;
  const problem = PTEN.keyProblem('anthropic', key('anthropic')) || PTEN.keyProblem('openai', key('openai'));
  if (problem) { say(problem); return; }
  // Precisa vir antes de qualquer await: o navegador só aceita o pedido logo depois do clique.
  const granted = !key('openai') || !allowed('openai')
    || await chrome.permissions.request({ origins: ['https://api.openai.com/*'] }).catch(() => false);
  await chrome.storage.local.set({
    apiKey: key('anthropic'), consent: allowed('anthropic'), openaiKey: key('openai'), openaiConsent: allowed('openai'),
  });
  await chrome.runtime.sendMessage({
    type: 'savePrefs',
    prefs: { model: $('model').value, effort: $('effort').value, opacity: Number($('opacity').value) },
  });
  const provider = PTEN.providerOf($('model').value), company = PTEN.COMPANY[provider];
  say(!key(provider) ? `Salvo, mas falta a chave da ${company}, que o modelo escolhido usa.`
    : !allowed(provider) ? `Salvo, mas falta autorizar o envio dos textos à ${company}.`
    : !granted ? 'Salvo, mas o navegador não recebeu a permissão de acesso à OpenAI. Clique em Salvar de novo e aceite o pedido.'
    : 'Salvo.');
});
