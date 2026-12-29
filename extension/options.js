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
  // Precisa vir antes de qualquer await: o Chrome só aceita o pedido logo depois do clique.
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
