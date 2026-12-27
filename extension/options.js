const $ = (id) => document.getElementById(id);
const FIELDS = ['model', 'effort', 'opacity'];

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
  const { apiKey, consent } = await chrome.storage.local.get(['apiKey', 'consent']);
  const { data } = await chrome.runtime.sendMessage({ type: 'state', projectId: '' });
  $('key').value = apiKey || '';
  $('consent').checked = consent === true;
  for (const f of FIELDS) $(f).value = data.prefs[f];
  showOpacity();
  document.body.dataset.ready = '1';
})();

$('opacity').addEventListener('input', showOpacity);
$('form').addEventListener('input', () => { $('saved').textContent = ''; });
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await chrome.storage.local.set({ apiKey: $('key').value.trim(), consent: $('consent').checked });
  await chrome.runtime.sendMessage({
    type: 'savePrefs',
    prefs: { model: $('model').value, effort: $('effort').value, opacity: Number($('opacity').value) },
  });
  $('saved').textContent = $('consent').checked ? 'Salvo.' : 'Salvo, mas falta autorizar o envio dos textos.';
});
