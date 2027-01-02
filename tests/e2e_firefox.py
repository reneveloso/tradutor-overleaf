"""O que só existe no Firefox: python tests/e2e_firefox.py [pasta_para_capturas]
Atalhos que disputam com os menus, ditado local, pedido de permissão e as regras de segurança (CSP) do Overleaf."""
import subprocess, sys, time
if "--firefox" not in sys.argv: sys.argv.append("--firefox")
import e2e
from e2e import PID, ROOT, ROOTJS, api_requests, el
from e2e_fluidez import check, start


class Handler(e2e.Handler):
    """A página falsa com os cabeçalhos que o Overleaf enviava em janeiro de 2027."""
    def do_GET(self):
        if self.path != f"/project/{PID}": return super().do_GET()
        html = (ROOT / "tests/fake-overleaf.html").read_text("utf-8").replace('<script type="module">', '<script type="module" nonce="abc">').encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(html)))
        self.send_header("Content-Security-Policy", "script-src 'nonce-abc' 'unsafe-inline' 'strict-dynamic' https: 'report-sample'; object-src 'none'; base-uri 'none'")
        self.send_header("Permissions-Policy", "camera=(), display-capture=(), on-device-speech-recognition=(self)")
        self.end_headers()
        self.wfile.write(html)


WIN = "const wins = [...Services.wm.getEnumerator('navigator:browser')], notes = wins.flatMap((w) => [...w.PopupNotifications._currentNotifications || []]);"


def scenario(c, ext):
    opt, p = start(c, ext)
    status, opened = el("status") + ".textContent", "!" + el("panel") + ".hidden"
    click = lambda id: p.js(el(id) + ".click()")
    menu = lambda: c.chrome(WIN + "return wins.flatMap((w) => [...w.document.querySelectorAll('menu[open]')].map((m) => m.id))")
    notes = lambda: c.chrome(WIN + "return notes.map((n) => n.id)")
    def answer(id, yes):
        """Responde a um aviso do Firefox, como um clique nele."""
        c.chrome(WIN + """for (const w of wins) { const n = (w.PopupNotifications._currentNotifications || []).find((x) => x.id === arguments[0]);
            if (n) { (arguments[1] ? n.mainAction : n.secondaryActions[0]).callback({ source: 'button' }); w.PopupNotifications.remove(n); } }""", id, yes)
    def until(cond, what, t=10):
        end = time.time() + t
        while not cond():
            assert time.time() < end, f"não aconteceu: {what}"
            time.sleep(.1)

    check("a janela e a ligação com o editor funcionam com as regras de segurança do Overleaf", p.js("window.hooked") == 1
          and p.js(f"getComputedStyle({el('launcher')}).backgroundColor") == "rgb(23, 54, 42)")

    # ---------- atalhos ----------
    p.js("view.focus()"); p.shortcut("t"); p.until(opened, "Alt+T abre"); time.sleep(.6)
    check("Alt+T abre a janela uma vez só, com o cursor nela", p.js(opened) and p.js(ROOTJS + ".activeElement?.id") == "input" and not menu(), menu())
    p.shortcut("t"); p.until(el("panel") + ".hidden", "Alt+T fecha")
    p.js("window.dispatchEvent(new Event('focus'))"); time.sleep(.3)

    # ---------- ditado ----------
    p.js("view.focus()"); p.shortcut("v"); time.sleep(1)
    check("Alt+V dita em vez de abrir um menu do Firefox", p.js(opened) and "Parar" in p.js(el("dictate") + ".textContent") and not menu(), (menu(), p.js(status)))
    until(lambda: "speech-recognition-model-download" in notes(), "o Firefox oferece baixar o reconhecimento de voz")
    check("enquanto o Firefox pede o download, a janela explica, em vez de dizer que já ouve", "download" in p.js(status) and "Ouvindo" not in p.js(status), p.js(status))
    p.shot("firefox-ditado")
    answer("speech-recognition-model-download", False); p.until(el("dictate") + ".textContent.includes('Ditar')", "ditado encerrado")
    check("se a pessoa recusa o download, a janela diz do que o ditado precisa", "reconhecimento de voz" in p.js(status) and "error" in p.js(el("status") + ".className"), p.js(status))
    p.js(e2e.FAKE_MIC, True); click("dictate"); p.until(status + ".includes('Ouvindo')", "ouvindo")
    check("quando o microfone começa a ouvir, a janela avisa", True)
    p.shortcut("v"); p.until(el("dictate") + ".textContent.includes('Ditar')", "segundo Alt+V encerra"); time.sleep(.3)
    p.js("view.focus()"); p.shortcut("c"); p.until(el("dictateCommand") + ".textContent.includes('Parar')", "Alt+C dita um comando"); p.shortcut("c"); time.sleep(.3)
    click("clear"); p.js("view.focus(); view.dispatch({selection: {anchor: view.state.doc.line(2).from, head: view.state.doc.line(2).to}})"); time.sleep(.3)
    n = len(api_requests); p.shortcut("r"); until(lambda: len(api_requests) > n, "Alt+R revisa"); time.sleep(.5)
    check("Alt+C e Alt+R também valem, sem repetir o pedido", len(api_requests) == n + 1 and not menu(), (len(api_requests) - n, menu()))
    opt.js("browser.commands.update({name: 'dictate', shortcut: 'Alt+Shift+V'}).then(() => 1)")
    p.js("window.dispatchEvent(new Event('focus'))"); time.sleep(.4); click("close"); p.js("view.focus()"); p.shortcut("v"); time.sleep(.6)
    check("se a pessoa troca o atalho, o antigo volta a ser do Firefox", p.js(el("panel") + ".hidden") is True)
    c.chrome(WIN + "wins.forEach((w) => w.document.querySelectorAll('menu[open]').forEach((m) => { m.open = false; }))")

    # ---------- opções ----------
    check("as opções levam à tela de atalhos do Firefox", "chrome://" not in opt.js("document.getElementById('shortcuts').innerText") and opt.js("!!document.querySelector('#shortcuts button')"))
    opt.js("document.getElementById('key').value = 'sk-teste'; document.getElementById('consent').checked = true; document.getElementById('openaiKey').value = 'sk-openai'; document.getElementById('openaiConsent').checked = true; 1")
    save = lambda: opt.gesture("document.getElementById('saved').textContent = ''; document.getElementById('form').requestSubmit()")
    allowed = "chrome.permissions.contains({origins: ['https://api.openai.com/*']})"
    save(); until(lambda: "addon-webext-permissions" in notes(), "pedido de acesso à OpenAI")
    check("ao salvar uma chave da OpenAI, o Firefox pede a permissão", opt.js(allowed) is False)
    answer("addon-webext-permissions", True); opt.until("document.getElementById('saved').textContent === 'Salvo.'", "salvo")
    check("com a permissão aceita, as opções salvam", opt.js(allowed) is True)
    opt.js("document.getElementById('spend').scrollIntoView()"); opt.shot("firefox-opcoes")
    check("nenhum erro de JavaScript", not c.errors, c.errors)


def late(c, ext):
    """Ao instalar, o Firefox põe a extensão também nas páginas já abertas, que não têm a ligação com o editor."""
    _, old = start(c, ext)
    c.uninstall(); time.sleep(.5)
    p = c.open(f"https://www.overleaf.com/project/{PID}"); p.until("!!window.view", "editor sem a extensão", 20)
    c.install(c.path)
    opt = c.open(f"chrome-extension://{ext}/options.html"); opt.until("document.body?.dataset.ready === '1'", "opções")
    opt.js("chrome.storage.local.set({apiKey: 'sk-teste', consent: true}).then(() => 1)")
    status, output, text = el("status") + ".textContent", el("output") + ".value", "Texto já em português."
    def translate(page):
        page.js("view.focus(); view.dispatch({selection: {anchor: view.state.doc.line(4).from, head: view.state.doc.line(4).to}})"); time.sleep(.3)
        page.shortcut("t"); page.until("!" + el("panel") + ".hidden", "janela aberta"); time.sleep(1)

    p.until("!!document.querySelector('pten-panel')", "extensão na página já aberta"); translate(p)
    check("se o Overleaf já estava aberto ao instalar, Alt+T avisa que é preciso recarregar", "recarregue a página" in p.js(status), p.js(status))
    p.js("window.before = 1"); p.reload(); p.until("!window.before && !!window.view && !!document.querySelector('pten-panel')", "página recarregada", 20); translate(p)
    check("depois de recarregar, Alt+T traduz a seleção", p.js(output) == f"EN[{text}]", (p.js(output), p.js(status)))

    translate(old)
    check("se a extensão é carregada de novo, a janela nova toma o lugar da antiga e funciona", old.js("document.querySelectorAll('pten-panel').length") == 1
          and old.js(output) == f"EN[{text}]", (old.js("document.querySelectorAll('pten-panel').length"), old.js(output)))
    old.js(el("close") + ".click()")
    old.js("""{ const extensions = [], { EditorView, ViewPlugin } = window.CM;
        window.dispatchEvent(new CustomEvent('UNSTABLE_editor:extensions', { detail: { CodeMirror: { EditorView, ViewPlugin }, extensions } }));
        view.setState(EditorState.create({ doc: '', extensions })); view.focus(); }""")
    n = len(api_requests); old.type("%[pt-en] Olá mundo"); old.enter(); time.sleep(2)
    doc = old.js("view.state.doc.toString()")
    check("e um comando no texto de outro arquivo é atendido uma vez só", len(api_requests) == n + 1 and doc.count("EN[Olá mundo]") == 1, (len(api_requests) - n, doc))
    old.js("view.dispatch({changes: {from: 0, to: view.state.doc.length, insert: ''}})"); old.js(el("launcher") + ".click()"); old.until("!" + el("panel") + ".hidden", "janela aberta")
    old.js(el("direct") + ".click()"); old.js(el("input") + ".focus()"); old.type("Uma frase."); time.sleep(2.5); old.type(" Outra frase."); time.sleep(2.5)
    doc = old.js("view.state.doc.toString()")
    check("e o modo direto insere cada frase uma vez só", doc.count("EN[Uma frase.]") == 1 and doc.count("EN[Outra frase.]") == 1, doc)
    check("nenhum erro de JavaScript", not c.errors, c.errors)


if __name__ == "__main__":
    if "reinstalar" in sys.argv: e2e.run(Handler, late)
    else:
        if e2e.SHOTS: e2e.SHOTS.mkdir(parents=True, exist_ok=True)
        other = subprocess.Popen([sys.executable, __file__, "--firefox", "reinstalar"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        try: e2e.run(Handler, scenario, optional=True, prefs={"browser.ml.enable": True})
        finally: print(other.communicate()[0].decode("utf-8", "replace").strip())
        if other.returncode: sys.exit(other.returncode)
        print("\ntudo passou")
