"""Teste de ponta a ponta: python tests/e2e.py [--firefox] [pasta_para_capturas]
Carrega a extensão num Chrome, ou Firefox, descartável. overleaf.com, api.anthropic.com e api.openai.com apontam para um servidor local falso.
Precisa de internet só para baixar o CodeMirror da página falsa."""
import base64, http.server, json, msvcrt, os, shutil, ssl, subprocess, sys, tempfile, threading, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from run import ROOT, find_browser, project_zip
import firefox

PID, OTHER = "0123456789abcdef01234567", "aaaaaaaaaaaaaaaaaaaaaaaa"
api_requests = []
FIREFOX = "--firefox" in sys.argv
if FIREFOX: sys.argv.remove("--firefox")
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
HOSTS = ("www.overleaf.com", "api.anthropic.com", "api.openai.com")


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def reply(self, code, data, ctype):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == f"/project/{PID}":
            self.reply(200, (ROOT / "tests/fake-overleaf.html").read_bytes(), "text/html; charset=utf-8")
        elif self.path == f"/project/{PID}/entities":
            paths = ["/figuras/erro_teste.png", "/figuras/erro_treino.png", "/figuras/resultado.png", "/main.tex"]
            self.reply(200, json.dumps({"project_id": PID, "entities": [{"path": x, "type": "file"} for x in paths]}).encode(), "application/json")
        elif self.path == f"/project/{PID}/download/zip":
            self.reply(200, project_zip(), "application/zip")
        else:
            self.reply(200, b"<html>login</html>", "text/html")

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        api_requests.append({"headers": {k.lower(): v for k, v in self.headers.items()}, "body": body})
        if self.headers["Host"] == "api.openai.com": return self.openai(body)
        if self.headers.get("x-api-key") != "sk-teste":
            return self.reply(401, json.dumps({"type": "error", "error": {"type": "authentication_error", "message": "invalid x-api-key"}}).encode(), "application/json")
        user = body["messages"][0]["content"]
        stop = "end_turn"
        if "<passage>" in user and "<command>" in user:
            src = user.split("<passage>\n")[1].split("\n</passage>")[0]
            text = src if "nada" in user.split("<command>")[1] else src.replace("[h]", "[ht]")
        elif "format" in body["output_config"] and "<passage>" not in user:
            text = json.dumps({"terms": [{"pt": "erro quadrático médio", "en": "mean squared error"}, {"pt": "rede", "en": "network"}]})
        elif "<passage>" in user:
            s = lambda o, r, k="error": {"original": o, "replacement": r, "reason": "Motivo de teste.", "kind": k}
            found = [] if "perfeito" in user.split("<passage>")[1] else [s("This are", "This is"), s("very ", "", "improvement"), s("a example", "an example"), s("inventado", "x")]
            text = json.dumps({"suggestions": found})
        elif "<command>" in user:
            fig = user.split("<figure_path>")[1].split("</figure_path>")[0] if "<figure_path>" in user else ""
            text = "```latex\n\\begin{table}\n\\end{table}\n```" if not fig else f"\\begin{{figure}}\n{fig}\n\\end{{figure}}"
        else:
            src = user.split("<source>\n")[1].split("\n</source>")[0]
            text = f"{'PT' if 'into Brazilian Portuguese:' in user else 'EN'}[{src}]"
            if "RECUSA" in src:
                text, stop = "Par", "refusal"
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        try:
            for i in range(0, len(text), 7):
                self.event({"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": text[i:i + 7]}})
                time.sleep(0.02)
            self.event({"type": "message_delta", "delta": {"stop_reason": stop}, "usage": {"output_tokens": 9}})
            self.event({"type": "message_stop"})
        except OSError:
            pass  # o painel cancelou o pedido

    def openai(self, body):
        """Como a API real: a resposta 401 vem sem cabeçalhos de CORS."""
        if self.path != "/v1/responses" or self.headers.get("authorization") != "Bearer sk-openai":
            return self.reply(401, json.dumps({"error": {"type": "invalid_request_error", "code": "invalid_api_key", "message": "x"}}).encode(), "text/plain")
        user = body["input"][-1]["content"][0]["text"]
        if "<passage>" in user:
            text = json.dumps({"suggestions": [{"original": "This are", "replacement": "This is", "reason": "Motivo de teste.", "kind": "error"}]})
        else:
            text = f"GPT[{user.split('<source>' + chr(10))[1].split(chr(10) + '</source>')[0]}]"
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        self.event({"type": "response.created", "response": {}})
        for i in range(0, len(text), 7):
            self.event({"type": "response.output_text.delta", "delta": text[i:i + 7]})
        self.event({"type": "response.completed", "response": {}})

    def event(self, o):
        self.wfile.write(f"event: {o['type']}\ndata: {json.dumps(o)}\n\n".encode())
        self.wfile.flush()


class Chrome:
    """Conversa com o Chrome pelo protocolo DevTools via pipe."""
    def __init__(self, profile, port):
        r1, w1 = os.pipe(); r2, w2 = os.pipe()
        child = [msvcrt.get_osfhandle(r1), msvcrt.get_osfhandle(w2)]
        for h in child: os.set_handle_inheritable(h, True)
        si = subprocess.STARTUPINFO(lpAttributeList={"handle_list": child})
        rules = ",".join(f"MAP {h}:443 127.0.0.1:{port}" for h in HOSTS)
        self.proc = subprocess.Popen([find_browser(), "--headless=new", "--no-first-run", f"--user-data-dir={profile}",
            "--remote-debugging-pipe", f"--remote-debugging-io-pipes={child[0]},{child[1]}", "--enable-unsafe-extension-debugging",
            "--ignore-certificate-errors", f"--host-resolver-rules={rules}", "--window-size=1200,760", "about:blank"],
            startupinfo=si, close_fds=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        os.close(r1); os.close(w2)
        self.w, self.r = w1, r2
        self.n, self.replies, self.cv, self.errors, self.worlds = 0, {}, threading.Condition(), [], {}
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        buf = b""
        while True:
            try: chunk = os.read(self.r, 65536)
            except OSError: return
            if not chunk: return
            buf += chunk
            while b"\0" in buf:
                raw, buf = buf.split(b"\0", 1)
                m = json.loads(raw)
                if m.get("method") == "Runtime.executionContextCreated":
                    ctx = m["params"]["context"]
                    if ctx["origin"].startswith("chrome-extension://"): self.worlds[m["sessionId"]] = ctx["id"]
                if m.get("method") == "Runtime.exceptionThrown":
                    d = m["params"]["exceptionDetails"]
                    self.errors.append(d.get("exception", {}).get("description") or d["text"])
                with self.cv:
                    if "id" in m: self.replies[m["id"]] = m
                    self.cv.notify_all()

    def call(self, method, session=None, **params):
        self.n += 1; i = self.n
        msg = {"id": i, "method": method, "params": params}
        if session: msg["sessionId"] = session
        os.write(self.w, json.dumps(msg).encode() + b"\0")
        with self.cv:
            if not self.cv.wait_for(lambda: i in self.replies, 30): raise TimeoutError(method)
            m = self.replies.pop(i)
        if "error" in m: raise RuntimeError(f"{method}: {m['error']}")
        return m["result"]

    def open(self, url):
        t = self.call("Target.createTarget", url=url)["targetId"]
        s = self.call("Target.attachToTarget", targetId=t, flatten=True)["sessionId"]
        self.call("Runtime.enable", s)
        return Page(self, s)

    def install(self, path): return self.call("Extensions.loadUnpacked", path=path)["id"]

    def close(self): self.proc.terminate(); self.proc.wait()


class Page:
    def __init__(self, c, s): self.c, self.s = c, s

    def js(self, expr, world=False):
        """world=True roda no mundo isolado da extensão, onde fica o reconhecimento de voz."""
        extra = {"contextId": self.c.worlds[self.s]} if world else {}
        r = self.c.call("Runtime.evaluate", self.s, expression=expr, awaitPromise=True, returnByValue=True, **extra)
        if "exceptionDetails" in r: raise RuntimeError(r["exceptionDetails"].get("exception", {}).get("description", "erro js"))
        return r["result"].get("value")

    def until(self, expr, what, t=10):
        end = time.time() + t
        while time.time() < end:
            try:
                if self.js(expr): return
            except RuntimeError: pass
            time.sleep(0.05)
        raise AssertionError(f"não aconteceu: {what}")

    def type(self, text): self.c.call("Input.insertText", self.s, text=text)

    def key(self, key, code, vk, text=None, modifiers=0):
        extra = {"text": text} if text else {}
        self.c.call("Input.dispatchKeyEvent", self.s, type="keyDown", key=key, code=code, windowsVirtualKeyCode=vk, modifiers=modifiers, **extra)
        self.c.call("Input.dispatchKeyEvent", self.s, type="keyUp", key=key, code=code, windowsVirtualKeyCode=vk)

    def enter(self): self.key("Enter", "Enter", 13, "\r")

    def gesture(self, expr):
        """Roda expr como se viesse de um clique da pessoa."""
        self.c.call("Runtime.evaluate", self.s, userGesture=True, expression=expr)

    def reload(self): self.c.call("Page.reload", self.s)

    def close(self): self.c.call("Target.closeTarget", targetId=self.c.call("Target.getTargetInfo", self.s)["targetInfo"]["targetId"])

    def png(self): return base64.b64decode(self.c.call("Page.captureScreenshot", self.s, format="png")["data"])

    def shot(self, name):
        if SHOTS: (SHOTS / f"{name}.png").write_bytes(self.png())


firefox.Page.shot = Page.shot


ROOTJS = "document.querySelector('pten-panel').shadowRoot"
def el(id): return f"{ROOTJS}.getElementById('{id}')"
DOC = "view.state.doc.toString()"


FAKE_MIC = """globalThis.webkitSpeechRecognition = globalThis.SpeechRecognition = class {
  start() { globalThis.mic = this; setTimeout(() => this.onstart?.(), 20); }
  stop() { setTimeout(() => this.onend(), 20); }
  abort() { this.aborted = true; setTimeout(() => this.onend(), 20); }
}; 1"""


def scenario(c, ext):
    def check(name, cond, detail=""):
        assert cond, f"{name}: {detail}"
        print("ok    " + name)

    opt = c.open(f"chrome-extension://{ext}/options.html")
    opt.until("!!document.getElementById('key') && document.body.dataset.ready==='1'", "opções carregadas")
    p = c.open(f"https://www.overleaf.com/project/{PID}")
    p.until("!!window.view", "editor falso carregado", 20)
    check("a extensão se liga ao editor pelo gancho do Overleaf", p.js("window.hooked") == 1)
    p.until("!!document.querySelector('pten-panel')", "painel presente")

    p.js("view.focus(); view.dispatch({selection:{anchor: view.state.doc.line(2).to}})")
    p.js(el("launcher") + ".click()")
    p.until(el("panel") + ".hidden === false", "painel aberto")
    p.until(el("status") + ".textContent.includes('chave')", "avisa que falta a chave")
    check("a janela abre com a transparência padrão", p.js(el("panel") + ".style.getPropertyValue('--alpha')") == "0.7")
    check("sem chave, o painel avisa e não chama a API", not api_requests)

    opt.js("document.getElementById('key').value='sk-teste'; document.getElementById('form').requestSubmit()")
    opt.until("document.getElementById('saved').textContent.includes('autorizar')", "opções avisam que falta autorizar")
    p.js("window.dispatchEvent(new Event('focus'))"); time.sleep(.3)
    p.js(el("input") + ".focus()"); p.type("Sem autorização."); time.sleep(1.2)
    check("sem autorizar o envio, nada vai para a IA", not api_requests and "autorizar" in p.js(el("status") + ".textContent"), p.js(el("status") + ".textContent"))
    p.js(el("clear") + ".click()")
    check("a autorização não vem marcada", opt.js("document.getElementById('consent').checked") is False)
    opt.js("document.getElementById('consent').click(); document.getElementById('form').requestSubmit()")
    opt.until("document.getElementById('saved').textContent === 'Salvo.'", "autorização salva")
    opt.until("document.getElementById('saved').textContent !== ''", "opções salvas")
    opt.shot("opcoes")
    p.js("window.dispatchEvent(new Event('focus'))")
    p.until("!" + el("status") + ".textContent.includes('chave')", "painel percebe a chave")

    before = p.js(DOC)
    p.js(el("input") + ".focus()")
    keys0 = p.js("window.pageKeys")
    p.type("O método reduz o erro.")
    p.until(el("output") + ".value === 'EN[O método reduz o erro.]'", "tradução aparece após a pausa")
    p.until(el("insert") + ".disabled === false", "pronto para inserir")
    check("a tradução aparece para conferência sem tocar no documento", p.js(DOC) == before)
    p.shot("conferencia")
    p.enter()
    p.until(DOC + ".includes('measured. EN[O método reduz o erro.]\\n')", "texto inserido no cursor")
    check("Enter insere no cursor com o espaço certo", True)
    check("os campos são limpos e o foco continua no painel", p.js(el("input") + ".value") == "" and p.js(ROOTJS + ".activeElement.id") == "input")
    check("as teclas do painel não vazam para os atalhos do Overleaf", p.js("window.pageKeys") == keys0)
    h, b = api_requests[-1]["headers"], api_requests[-1]["body"]
    check("o pedido leva versão, fallback e o texto ao redor do cursor", h["anthropic-version"] == "2026-10-21" and b["fallbacks"] == "default"
          and "The error was measured." in b["messages"][0]["content"], b)
    check("a chave não fica acessível na página", "sk-teste" not in p.js("document.documentElement.outerHTML + " + ROOTJS + ".innerHTML"))

    p.type("Primeira frase.")
    p.until(el("insert") + ".disabled === false", "segunda tradução")
    p.js(el("output") + ".focus()")
    p.js(el("output") + ".value='Edited by hand.'; " + el("output") + ".dispatchEvent(new Event('input'))")
    p.enter()
    p.until(DOC + ".includes('Edited by hand.')", "edição manual inserida")
    check("o inglês editado à mão é o que entra", "EN[Primeira" not in p.js(DOC))

    p.js(f"{{const i={DOC}.indexOf('Texto já'); view.dispatch({{selection:{{anchor:i, head:i+'Texto já em português.'.length}}}})}}")
    p.js(el("close") + ".click()"); p.js(el("launcher") + ".click()")
    p.until(el("insert") + ".disabled === false", "seleção traduzida")
    p.shot("substituir")
    p.js(el("input") + ".focus()"); p.enter()
    p.until(DOC + ".includes('\\n% Texto já em português.\\nEN[Texto já em português.]\\n')", "original comentado")
    p.until("view.hasFocus", "cursor de volta ao editor", 2)
    p.type("X"); p.until(DOC + ".includes('EN[Texto já em português.]X\\n')", "digitação logo após a tradução", 2)
    p.key("Backspace", "Backspace", 8)
    p.until(DOC + ".includes('EN[Texto já em português.]\\n')", "X apagado", 2)
    check("depois da troca, o cursor volta ao editor, no fim da tradução", True)
    check("por padrão, comenta o original e insere a tradução abaixo", "\nTexto já" not in p.js(DOC))

    p.js(f"{{const i={DOC}.indexOf('The error'); view.dispatch({{selection:{{anchor:i, head:i+9}}}})}}")
    p.js(el("close") + ".click()"); p.js(el("launcher") + ".click()")
    p.until(el("insert") + ".disabled === false", "seleção traduzida")
    p.js("view.dispatch({selection:{anchor:0}})"); d0 = p.js(DOC)
    p.js(el("input") + ".focus()"); p.enter()
    p.until(el("status") + ".textContent.includes('seleção')", "aviso de seleção perdida")
    check("se a seleção mudou, avisa em vez de escrever no lugar errado", p.js(DOC) == d0)
    p.js(el("clear") + ".click()")

    def select(word):
        p.js(f"{{const i={DOC}.indexOf({json.dumps(word)}); view.dispatch({{selection:{{anchor:i, head:i+{len(word)}}}}})}}")
    toggle = "chrome.tabs.query({}).then(ts => Promise.all(ts.map(t => chrome.tabs.sendMessage(t.id, {type:'toggle'}).catch(() => {}))))"
    p.until(el("useSelection") + ".hidden", "botão escondido sem seleção", 2)
    check("sem seleção, o botão de traduzir seleção fica escondido", True)
    d0, n = p.js(DOC), len(api_requests)
    p.type("rascunho pendente"); p.until(el("insert") + ".disabled === false", "prévia do rascunho")
    n = len(api_requests)
    select("measured")
    p.until("!" + el("useSelection") + ".hidden", "botão aparece com a janela aberta")
    time.sleep(1)
    check("selecionar não gasta pedido nem muda a janela", len(api_requests) == n and p.js(el("input") + ".value") == "rascunho pendente")
    p.shot("selecao")
    p.js(el("useSelection") + ".click()")
    p.until(el("output") + ".value === 'EN[measured]' && !" + el("insert") + ".disabled", "seleção traduzida")
    check("a opção de manter o original aparece ligada", p.js(el("keep") + ".checked && !" + el("keepRow") + ".hidden") is True)
    p.shot("comentar")
    p.js(el("keep") + ".click()")
    check("o botão traduz a seleção sem digitar nada", p.js(DOC) == d0 and p.js(el("useSelection") + ".hidden") is True)
    p.enter(); p.until(DOC + ".includes('was EN[measured].')", "seleção trocada")
    p.until(el("input") + ".value === 'rascunho pendente'", "rascunho devolvido")
    check("com a opção desligada, troca o trecho sem deixar comentário", "% measured" not in p.js(DOC))
    check("o que estava sendo escrito volta depois da troca", p.js(el("keepRow") + ".hidden") is True)
    p.js(el("clear") + ".click()")
    select("EN[measured]"); time.sleep(.4); opt.js(toggle)
    p.until(el("output") + ".value === 'EN[EN[measured]]'", "atalho com a janela aberta")
    check("o atalho com a janela aberta traduz a seleção em vez de fechar", p.js(el("panel") + ".hidden") is False)
    opt.js(toggle); p.until(el("panel") + ".hidden", "segundo atalho fecha")
    p.until(el("launcher") + ".textContent === 'Traduzir seleção'", "botão flutuante reconhece a seleção")
    check("com a janela fechada, o botão flutuante oferece traduzir a seleção", True)
    p.js(el("launcher") + ".click()"); p.until("!" + el("panel") + ".hidden", "janela aberta"); p.js(el("clear") + ".click()")
    p.js("view.dispatch({selection:{anchor:0}})"); p.until(el("useSelection") + ".hidden", "botão some")

    p.js("view.dispatch({selection:{anchor: view.state.doc.length}})")
    d0, n = p.js(DOC), len(api_requests)
    p.type("/tabela 3 colunas."); time.sleep(1.1)
    check("comando só roda com Enter", len(api_requests) == n and "Enter" in p.js(el("status") + ".textContent"))
    p.enter(); p.until("!" + el("insert") + ".disabled", "LaTeX da tabela")
    check("o LaTeX aparece para conferência, sem cercas de código", p.js(el("output") + ".value") == "\\begin{table}\n\\end{table}" and p.js(DOC) == d0)
    p.enter(); p.until(DOC + ".endsWith('\\\\begin{table}\\n\\\\end{table}')", "tabela inserida")
    ver = json.loads((ROOT / "extension/manifest.json").read_text("utf-8"))["version"]
    about = "document.getElementById('about')"
    check("Sobre mostra a versão do manifesto, a licença e o aviso de independência",
          all(t in opt.js(about + "?.innerText || ''") for t in (ver, "MIT", "sem vínculo")), opt.js(about + "?.innerText || ''"))
    opt.js("renderAbout({ author: '', authorUrl: '', repo: '' })")
    check("sem autor e repositório definidos, as linhas não aparecem", opt.js("document.getElementById('authorRow').hidden && document.getElementById('repoRow').hidden") is True)
    opt.js("renderAbout({ author: 'Ana <b>', authorUrl: 'https://github.com/ana', repo: 'https://github.com/ana/x' })")
    check("com autor e repositório, mostra os nomes e links", "Ana <b>" in opt.js(about + ".innerText")
          and opt.js("[...document.querySelectorAll('#about a')].map(a => a.href).join()") == "https://github.com/ana,https://github.com/ana/x,https://github.com/ana/x/issues")
    opt.js("renderAbout()"); opt.js(about + ".scrollIntoView()"); opt.shot("sobre")
    lic = (ROOT / "LICENSE").read_text("utf-8")
    check("Sobre traz os links do projeto", "https://github.com/reneveloso/tradutor-overleaf/issues" in opt.js("[...document.querySelectorAll('#about a')].map(a => a.href)"))
    check("Sobre e licença trazem o autor e o contato", "Renê Rodrigues Veloso" in opt.js(about + ".innerText") and "Renê Rodrigues Veloso" in lic
          and opt.js("document.querySelector('#email a')?.href || ''") == "mailto:rene.veloso@unimontes.br")
    check("o título da janela informa a versão", ver in p.js(el("title") + "?.title || ''"))
    check("a janela sugere o /latex, sem exemplo", p.js(el("input") + ".placeholder").endswith("/latex <pedido>"))
    p.type("/latex figura resultados"); p.enter()
    p.until(el("output") + ".value.includes('figuras/resultado.png')", "figura encontrada")
    p.js(el("clear") + ".click()"); n = len(api_requests)
    p.type("/figura erro"); p.enter()
    p.until(el("choices") + ".querySelectorAll('button').length === 2", "opções de figura")
    check("figura ambígua: pergunta qual, sem chamar a IA", len(api_requests) == n)
    p.shot("figura")
    p.js(el("choices") + ".querySelectorAll('button')[1].click()")
    p.until(el("output") + ".value.includes('figuras/erro_treino.png') && !" + el("insert") + ".disabled", "figura escolhida")
    p.js(el("clear") + ".click()"); n = len(api_requests)
    p.type("/figura arquitetura"); p.enter()
    p.until(el("status") + ".textContent.includes('Não achei')", "aviso de figura inexistente")
    check("figura inexistente: avisa e mostra as que existem, sem inventar", len(api_requests) == n and p.js(el("choices") + ".querySelectorAll('button').length") == 3)
    p.js(el("clear") + ".click()")
    check("Limpar fecha a lista de figuras", p.js(el("choices") + ".hidden") is True)

    p.js("view.dispatch({changes:{from:view.state.doc.length, insert:'\\n\\\\begin{table}[h]\\n  a & b\\n\\\\end{table}'}})")
    TAB = "\\begin{table}[h]\n  a & b\n\\end{table}"
    p.type("meu rascunho"); p.until("!" + el("insert") + ".disabled", "prévia"); d0 = p.js(DOC)
    p.js(f"{{const i={DOC}.lastIndexOf({json.dumps(TAB)}); view.dispatch({{selection:{{anchor:i, head:i+{len(TAB)}}}}})}}")
    p.until("!" + el("editSelection") + ".hidden", "botão de alterar"); p.js(el("editSelection") + ".click()")
    check("Alterar preenche /latex e diz o que escrever", p.js(el("input") + ".value") == "/latex " and "Escreva o que mudar" in p.js(el("status") + ".textContent"))
    n = len(api_requests); p.enter(); time.sleep(.4)
    check("Enter sem pedido não chama a IA e orienta", len(api_requests) == n and "Escreva" in p.js(el("status") + ".textContent"))
    p.js(el("direct") + ".click()"); p.js(el("clear") + ".click()"); p.js(el("editSelection") + ".click()")
    p.type("permita no topo"); p.enter()
    p.until("!" + el("diff") + ".hidden && !" + el("insert") + ".disabled", "alteração no modo direto")
    check("no modo direto, Alterar espera a conferência e não insere o rascunho", p.js(DOC) == d0)
    p.enter(); p.until(f"{DOC} === {json.dumps(d0.replace('[h]', '[ht]'))}", "trecho alterado no modo direto")
    p.until(el("input") + ".value === 'meu rascunho'", "rascunho devolvido no modo direto", 2)
    p.js(f"{{const i={DOC}.lastIndexOf('[ht]'); view.dispatch({{changes:{{from:i, to:i+4, insert:'[h]'}}}})}}")
    p.js(f"{{const i={DOC}.lastIndexOf({json.dumps(TAB)}); view.dispatch({{selection:{{anchor:i, head:i+{len(TAB)}}}}})}}")
    p.js(el("direct") + ".click()"); p.js(el("editSelection") + ".click()")
    p.type("permita no topo"); p.enter()
    p.until("!" + el("diff") + ".hidden && !" + el("insert") + ".disabled", "alteração pronta")
    check("a conferência destaca só o que mudou, sem mexer no documento", p.js(DOC) == d0
          and p.js(el("diff") + ".querySelector('del').textContent + '>' + " + el("diff") + ".querySelector('ins').textContent") == "h>ht")
    check("o pedido leva o trecho selecionado", TAB in api_requests[-1]["body"]["messages"][0]["content"])
    p.shot("alterar"); p.enter()
    p.until(f"{DOC} === {json.dumps(d0.replace('[h]', '[ht]'))}", "trecho alterado")
    p.until("view.hasFocus", "cursor no editor", 2)
    check("Enter troca só o trecho, sem comentar o original, e devolve o rascunho", p.js(el("input") + ".value") == "meu rascunho")
    p.js(el("clear") + ".click()"); select("a & b"); time.sleep(.3)
    p.js(el("editSelection") + ".click()"); p.type("nada"); p.enter()
    p.until(el("status") + ".textContent.includes('não mudou')", "sem mudança")
    check("se a IA não muda nada, avisa e não deixa trocar", p.js(el("insert") + ".disabled") is True)
    p.js(el("clear") + ".click()"); d0 = p.js(DOC)
    select("[ht]"); time.sleep(.3); p.type("/x"); p.enter(); p.until(el("status") + ".textContent.includes('não mudou')", "sem mudança")
    p.js(el("clear") + ".click()")
    p.js(f"{{const i={DOC}.lastIndexOf('\\n\\\\begin{{table}}[ht]'); view.dispatch({{changes:{{from:i, to:view.state.doc.length}}}})}}")

    rev = lambda: p.js(DOC).split("\n")[-1]
    p.js("view.dispatch({changes:{from:view.state.doc.length, insert:'\\nThis are a very good text with a example.'}})")
    p.type("meu rascunho"); select("This are a very good text with a example.")
    p.until("!" + el("reviewSelection") + ".hidden", "botão de revisar"); p.js(el("reviewSelection") + ".click()")
    cards = el("suggestionsList") + ".querySelectorAll('.card')"
    p.until(cards + ".length === 3", "sugestões da revisão")
    check("a revisão lista as sugestões sem mexer no texto", rev() == "This are a very good text with a example.")
    check("sugestão que não bate com o texto é descartada", "inventado" not in p.js(el("suggestionsList") + ".textContent"))
    p.shot("revisao")
    p.js(cards + "[2].querySelector('.accept').click()")
    p.until(DOC + ".endsWith('with an example.')", "sugestão aceita")
    check("aceitar uma sugestão muda só aquele ponto", rev() == "This are a very good text with an example.", rev())
    p.js(cards + "[0].querySelector('.ignore').click()")
    p.js(cards + "[0].querySelector('.accept').click()")
    p.until(DOC + ".endsWith('This are a good text with an example.')", "remoção aceita")
    check("ignorar não muda o texto, e sugestão de cortar palavra funciona", p.js(cards + ".length") == 0)
    p.until("!" + el("main") + ".hidden && view.hasFocus", "volta sozinha", 3)
    check("resolvida a última sugestão, a janela volta sozinha, com o resultado e o cursor no editor", "1 mudança feita" in p.js(el("status") + ".textContent"))
    check("o rascunho continua na janela depois da revisão", p.js(el("input") + ".value") == "meu rascunho")
    p.js(f"{{const i={DOC}.lastIndexOf('This are'); view.dispatch({{changes:{{from:i, to:view.state.doc.length, insert:'This are a very good text with a example.'}}}})}}")
    select("This are a very good text with a example."); p.until("!" + el("reviewSelection") + ".hidden", "botão de revisar")
    p.js(el("reviewSelection") + ".click()"); p.until(cards + ".length === 3", "sugestões de novo")
    p.js(f"{{const i={DOC}.lastIndexOf('are'); view.dispatch({{changes:{{from:i, to:i+3, insert:'was'}}}})}}")
    p.js(el("acceptAll") + ".click()")
    p.until("!" + el("main") + ".hidden && " + el("status") + ".textContent.includes('mudou')", "aviso de trecho alterado", 3)
    check("aceitar todas pula o que você mudou à mão", rev() == "This was a good text with an example.", rev())
    p.js(el("clear") + ".click()")
    p.js("view.dispatch({changes:{from:view.state.doc.length, insert:'\\nTexto perfeito.'}})")
    select("Texto perfeito."); time.sleep(.4)
    opt.js(toggle.replace("'toggle'", "'review'"))
    p.until("!" + el("main") + ".hidden && " + el("status") + ".textContent.includes('Nada')", "sem sugestões", 3)
    check("texto bom: diz que não há o que corrigir", True)
    p.js(f"{{const i={DOC}.indexOf('\\nThis was'); view.dispatch({{changes:{{from:i, to:view.state.doc.length}}, selection:{{anchor:i}}}})}}")
    p.js(el("input") + ".focus()")

    check("o navegador oferece reconhecimento de voz à extensão nesta página", p.js("typeof webkitSpeechRecognition", True) == "function")
    keys = opt.js("chrome.commands.getAll().then(cs => cs.map(c => c.shortcut).sort().join())")
    check("os quatro atalhos ficam registrados", all(k in keys for k in ("Alt+T", "Alt+V", "Alt+C", "Alt+R")), keys)
    p.js(FAKE_MIC, True)
    hear = lambda *parts: p.js(f"mic.onresult({{results: {json.dumps(parts)}.map(t => [{{transcript: t}}])}})", True)
    d0, n = p.js(DOC), len(api_requests)
    p.js(el("dictate") + ".click()")
    p.until(el("status") + ".textContent.includes('Ouvindo')", "ouvindo")
    check("o ditado pede português do Brasil", p.js("mic.lang", True) == "pt-BR")
    hear("o método"); hear("o método reduz", " o erro")
    p.until(el("input") + ".value === 'o método reduz o erro'", "texto ditado aparece")
    p.shot("voz"); time.sleep(.8)
    check("enquanto a pessoa fala, não gasta pedido", len(api_requests) == n)
    p.until("!" + el("insert") + ".disabled", "pausa na fala traduz", 4)
    check("a pausa na fala traduz sem pontuação nem Enter, e continua ouvindo", p.js("!mic.aborted", True) is True and "Parar" in p.js(el("dictate") + ".textContent"))
    hear("o método reduz", " o erro")
    check("resultado repetido não refaz a tradução", p.js(el("insert") + ".disabled") is False)
    hear("o método reduz", " o erro", " médio")
    check("voltar a falar invalida a tradução anterior", p.js(el("insert") + ".disabled") is True)
    p.until(el("output") + ".value === 'EN[o método reduz o erro médio]' && !" + el("insert") + ".disabled", "tradução atualizada", 4)
    n = len(api_requests); p.js("mic.stop()", True); time.sleep(.3)
    check("se o navegador encerrar depois da pausa, a tradução pronta continua", len(api_requests) == n and p.js(el("insert") + ".disabled") is False)
    check("o ditado fica para conferir, sem inserir", p.js(DOC) == d0 and "dictated" in api_requests[-1]["body"]["messages"][0]["content"])
    p.js(el("clear") + ".click()")
    p.type("rascunho meu"); p.js(el("dictateCommand") + ".click()"); hear("tabela com duas colunas")
    p.until(el("input") + ".value === '/tabela com duas colunas'", "comando ditado")
    p.js("mic.stop()", True); p.until("!" + el("insert") + ".disabled", "LaTeX do comando ditado")
    check("comando ditado gera LaTeX para conferir, sem inserir", p.js(el("output") + ".value").startswith("\\begin{table}") and p.js(DOC) == d0)
    p.js(el("clear") + ".click()")
    check("o rascunho volta depois do comando ditado", p.js(el("input") + ".value") == "rascunho meu")
    p.js(el("dictate") + ".click()"); p.js("mic.onerror({error:'not-allowed'}); mic.onend()", True)
    p.until(el("status") + ".textContent.includes('microfone')", "aviso de permissão")
    check("microfone bloqueado: avisa e mantém o texto", p.js(el("input") + ".value") == "rascunho meu")
    p.js(el("dictate") + ".click()"); hear("mais isto"); p.type("!")
    check("digitar encerra o ditado sem perder o texto", p.js("mic.aborted", True) is True and "mais isto" in p.js(el("input") + ".value"), p.js(el("input") + ".value"))
    p.js(el("clear") + ".click()")

    saved = p.js(DOC)
    notice = el("notice")
    def fresh(text, at=None):
        """Troca o documento por text, sem evento de usuário, e põe o cursor no fim (ou em at)."""
        p.js(f"view.dispatch({{changes:{{from:0, to:view.state.doc.length, insert:{json.dumps(text)}}}, selection:{{anchor:{len(text) if at is None else at}}}}}); view.focus()")
    def full(text, what):
        try: p.until(f"{DOC} === {json.dumps(text)}", what, 5)
        except AssertionError as e: raise AssertionError(f"{e}; documento: {p.js(DOC)!r}; aviso: {p.js(notice + '?.textContent')!r}")
    end_of = lambda word: p.js(f"{{const i={DOC}.indexOf({json.dumps(word)})+{len(word)}; view.dispatch({{selection:{{anchor:i}}}}); view.focus()}}")
    fresh("Antes.\n")
    p.type("%[pt-en] Olá mundo"); n = len(api_requests); time.sleep(1)
    check("o comando no texto espera o Enter", len(api_requests) == n)
    p.enter(); p.type("sigo")
    full("Antes.\n%[pt-en] Olá mundo\nEN[Olá mundo]\nsigo", "tradução sob o comentário")
    check("%[pt-en] insere a tradução abaixo do comentário, sem atrapalhar quem continua escrevendo", True)
    u = api_requests[-1]["body"]["messages"][0]["content"]
    check("o comando no texto leva o contexto em volta", "Antes." in u and "<source>\nOlá mundo\n</source>" in u, u)
    end_of("Olá mundo"); p.type(" novo"); p.enter()
    full("Antes.\n%[pt-en] Olá mundo novo\nEN[Olá mundo novo]\nsigo", "tradução trocada")
    check("corrigir o português e teclar Enter troca a tradução, sem linha em branco sobrando", True)
    p.type("X"); full("Antes.\n%[pt-en] Olá mundo novo\nEN[Olá mundo novo]X\nsigo", "cursor no fim da tradução")
    end_of("mundo novo"); p.type("?"); p.enter()
    full("Antes.\n%[pt-en] Olá mundo novo?\nEN[Olá mundo novo?]X\nsigo", "acréscimo preservado")
    check("o que foi escrito depois da tradução fica quando ela é trocada", True)
    end_of("EN[Olá"); p.type("Y")
    n = len(api_requests); end_of("mundo novo?"); p.type("!"); p.enter()
    p.until(notice + "?.hidden === false && " + notice + ".textContent.includes('mantido')", "aviso de texto editado")
    check("tradução mexida à mão não é apagada", "EN[OláY mundo novo?]X" in p.js(DOC) and len(api_requests) == n)
    p.shot("comando-no-texto")

    fresh("  "); p.type("%[LaTeX] tabela com 2 colunas"); p.enter()
    full("  %[LaTeX] tabela com 2 colunas\n  \\begin{table}\n  \\end{table}\n  ", "LaTeX sob o comentário")
    check("%[latex] insere o LaTeX com o recuo do comentário", True)
    fresh(""); p.type("%[latex] figura resultados"); p.enter()
    p.until(DOC + ".includes('figuras/resultado.png')", "figura no texto", 5)
    n = len(api_requests); fresh(""); p.type("%[latex] figura erro"); p.enter()
    p.until(notice + ".textContent.includes('erro_treino.png')", "aviso de figura ambígua", 5)
    check("%[latex] com figura ambígua avisa e não escreve nada", len(api_requests) == n and p.js(DOC) == "%[latex] figura erro\n")

    fresh(""); p.type("%[en-pt] Hello world"); p.enter()
    full("%[en-pt] Hello world\nPT[Hello world]\n", "tradução para o português")
    end_of("Hello world"); p.type(" again"); p.enter()
    full("%[en-pt] Hello world again\nPT[Hello world again]\n", "tradução para o português trocada")
    check("%[en-pt] traduz do inglês para o português e também troca o resultado", True)
    n = len(api_requests); old = "%[pt-en] Antigo\nOld one."
    fresh(old, 15); p.enter()
    p.until(notice + ".textContent.includes('Já há texto')", "aviso de comentário antigo", 5)
    check("comentário que já estava no arquivo não ganha tradução duplicada", len(api_requests) == n and p.js(DOC) == "%[pt-en] Antigo\n\nOld one.")
    p.js("view.dispatch({selection:{anchor:15}})"); p.enter()
    p.until(DOC + ".startsWith('%[pt-en] Antigo\\nEN[Antigo]\\n')", "segundo Enter confirma", 5)
    check("um segundo Enter confirma e traduz", True)
    fresh("\nTexto seguinte.", 0); p.type("%[pt-en] Novo"); p.enter()
    full("%[pt-en] Novo\nEN[Novo]\n\nTexto seguinte.", "comentário novo sobre texto existente")
    check("comentário digitado agora traduz mesmo com texto abaixo", True)

    n = len(api_requests)
    fresh("%[pt-en] Coautor"); p.js("view.dispatch({changes:{from:view.state.doc.length, insert:'\\n'}})")
    fresh("%[pt-en] Colado"); p.js("view.dispatch({changes:{from:view.state.doc.length, insert:'\\n'}, userEvent:'input.paste'})")
    fresh("%[pt-en] Meio da linha", 12); p.enter()
    fresh("Isto custa 5\\%[pt-en] x"); p.enter()
    fresh(""); p.type("%[pt-en]"); p.enter(); time.sleep(.5)
    check("edição de coautor, colagem, Enter no meio, \\% e comando vazio não disparam nada", len(api_requests) == n)
    fresh(""); p.type("%[pt-en] RECUSA"); p.enter()
    p.until(notice + ".textContent.includes('recusou')", "erro no aviso", 5)
    check("se a IA falha, avisa e não escreve no texto", p.js(DOC) == "%[pt-en] RECUSA\n")
    fresh(""); p.type("%[pt-en] Some logo"); p.enter(); fresh("limpo")
    p.until(notice + ".textContent.includes('Nada foi inserido')", "comentário apagado", 5)
    check("comentário apagado durante a espera não recebe nada", p.js(DOC) == "limpo")
    fresh(""); p.type("%[pt-en] Desfaz"); p.enter(); full("%[pt-en] Desfaz\nEN[Desfaz]\n", "antes de desfazer")
    p.key("z", "KeyZ", 90, modifiers=2)
    full("%[pt-en] Desfaz\n", "tradução desfeita")
    check("Ctrl+Z desfaz só o que foi inserido", True)
    fresh(saved); p.js(el("input") + ".focus()")

    p.type("RECUSA isto.")
    p.until(el("status") + ".textContent.includes('recusou')", "erro de recusa")
    check("tradução incompleta não pode ser inserida", p.js(el("insert") + ".disabled") is True)
    p.js(el("clear") + ".click()")

    p.js(el("tools") + ".click()"); p.js(el("load") + ".click()")
    p.until(el("files") + ".querySelectorAll('input').length === 2", "arquivos .tex do projeto")
    p.js(el("other") + f".value='https://www.overleaf.com/project/{OTHER}'; " + el("loadOther") + ".click()")
    p.until(el("ctxStatus") + ".textContent.includes('acesso')", "erro de projeto sem acesso")
    check("projeto sem acesso gera aviso e mantém o contexto anterior", p.js(el("files") + ".querySelectorAll('input').length") == 2)
    p.js(el("suggest") + ".click()")
    p.until(el("suggestions") + ".querySelectorAll('button.accept').length === 2", "sugestões de glossário")
    p.js(el("suggestions") + ".querySelector('button.accept').click()")
    p.until(el("terms") + ".textContent.includes('mean squared error')", "termo aceito")
    p.shot("contexto")
    p.js(el("tools") + ".click()"); p.js(el("input") + ".focus()")
    p.type("Nova frase.")
    p.until(el("insert") + ".disabled === false", "tradução com contexto")
    s = "".join(x["text"] for x in api_requests[-1]["body"]["system"])
    check("rascunho e glossário aprovado vão junto no pedido", "O método proposto reduz" in s and "mean squared error" in s and "rede => network" not in s)
    p.js(el("clear") + ".click()")

    p.js("view.dispatch({selection:{anchor: view.state.doc.length}})")
    p.js(el("direct") + ".click()"); p.js(el("input") + ".focus()")
    p.type("Frase sem fim"); time.sleep(1.3)
    check("no modo direto, frase incompleta espera", "Frase sem fim" not in p.js(DOC))
    p.type(" agora.")
    p.until(DOC + ".endsWith('EN[Frase sem fim agora.]')", "inserção direta")
    check("no modo direto, a frase completa entra sozinha e continua na janela", p.js(el("input") + ".value") == "Frase sem fim agora.")

    def edit(value):
        p.js(el("input") + f".value={json.dumps(value)}; " + el("input") + ".dispatchEvent(new Event('input'))")
    base = p.js(DOC).removesuffix("EN[Frase sem fim agora.]")
    def doc_is(tail, what):
        try: p.until(f"{DOC} === {json.dumps(base + tail)}", what, 5)
        except AssertionError as e: raise AssertionError(f"{e}; documento: {p.js(DOC)!r}")
    edit("Frase sem fim agora. Dois."); doc_is("EN[Frase sem fim agora.] EN[Dois.]", "segunda frase")
    edit("Frase sem fim agora. Dois. Três."); doc_is("EN[Frase sem fim agora.] EN[Dois.] EN[Três.]", "terceira frase")
    n = len(api_requests)
    edit("Frase sem fim agora. Três."); doc_is("EN[Frase sem fim agora.] EN[Três.]", "frase do meio apagada")
    check("apagar uma frase na janela apaga só ela no Overleaf, sem chamar a IA", len(api_requests) == n)
    p.shot("direto")
    edit("Frase nova. Três."); doc_is("EN[Frase nova.] EN[Três.]", "frase trocada")
    check("alterar uma frase troca só a tradução dela", True)
    edit("Frase no"); time.sleep(1.2)
    doc_is("EN[Frase nova.] EN[Três.]", "frase incompleta preservada")
    check("frase pela metade não altera o Overleaf", True)
    edit("Frase nova. Três. Quatro."); doc_is("EN[Frase nova.] EN[Três.] EN[Quatro.]", "continua no fim")
    p.js(f"{{const i={DOC}.indexOf('EN[Três'); view.dispatch({{changes:{{from:i, to:i+2, insert:'MANUAL'}}}})}}")
    edit("Frase nova. Quatro."); p.until(el("status") + ".textContent.includes('mudou')", "aviso de edição manual")
    check("frase corrigida à mão no Overleaf não é apagada", "MANUAL[Três.]" in p.js(DOC))
    edit("Quatro."); doc_is("MANUAL[Três.] EN[Quatro.]", "primeira frase apagada")
    check("apagar a primeira frase não deixa espaço sobrando", True)
    edit(""); doc_is("MANUAL[Três.]", "tudo apagado")
    edit("Fica."); doc_is("MANUAL[Três.] EN[Fica.]", "nova frase")
    edit("Fica. /tabela 2 colunas."); time.sleep(1.2)
    doc_is("MANUAL[Três.] EN[Fica.]", "comando espera no modo direto")
    p.js(el("input") + ".focus()"); p.enter(); p.until("!" + el("insert") + ".disabled", "LaTeX no modo direto")
    doc_is("MANUAL[Três.] EN[Fica.]", "conferência no modo direto")
    check("no modo direto, comando também passa pela conferência", True)
    p.enter(); doc_is("MANUAL[Três.] EN[Fica.]\n\\begin{table}\n\\end{table}", "tabela no modo direto")
    check("depois do comando, as frases continuam na janela", p.js(el("input") + ".value") == "Fica.")
    p.js(f"{{const i={DOC}.lastIndexOf('\\n\\\\begin{{table}}'); view.dispatch({{changes:{{from:i, to:view.state.doc.length}}}})}}")
    p.js(el("clear") + ".click()"); time.sleep(.6)
    doc_is("MANUAL[Três.] EN[Fica.]", "Limpar não apaga")
    check("Limpar esvazia a janela sem apagar no Overleaf", p.js(el("input") + ".value") == "")
    p.js(el("input") + ".focus()"); p.type("Velha."); doc_is("MANUAL[Três.] EN[Fica.] EN[Velha.]", "antes de trocar de arquivo")
    p.js(FAKE_MIC, True); p.js(el("dictate") + ".click()"); hear("frase errada")
    p.until("!" + el("insert") + ".disabled", "ditado no modo direto", 4); time.sleep(.3)
    edit("Velha. frase falada")
    p.until(el("output") + ".value === 'EN[frase falada]' && !" + el("insert") + ".disabled", "correção sem pontuação", 4)
    doc_is("MANUAL[Três.] EN[Fica.] EN[Velha.]", "ditado espera conferência")
    p.enter(); doc_is("MANUAL[Três.] EN[Fica.] EN[Velha.] EN[frase falada]", "ditado inserido")
    edit("Velha."); doc_is("MANUAL[Três.] EN[Fica.] EN[Velha.]", "ditado apagado")
    check("no modo direto, o ditado passa pela conferência e depois fica ligado ao Overleaf", True)
    p.js("view.setState(EditorState.create({doc:'outro', extensions:[pluginExtensions]}))")
    edit(""); time.sleep(.8)
    check("depois de trocar de arquivo, apagar na janela não mexe no arquivo novo", p.js(DOC) == "outro")
    check("e a janela não diz que apagou", "Apagado" not in p.js(el("status") + ".textContent"), p.js(el("status") + ".textContent"))
    p.js(el("clear") + ".click()"); p.js(el("input") + ".focus()")

    p.js("view.setState(EditorState.create({doc:'x', extensions:[EditorState.readOnly.of(true), pluginExtensions]}))")
    p.js(el("dictate") + ".click()"); hear("ditado em leitura"); p.enter()
    p.until("!" + el("insert") + ".disabled", "ditado traduzido"); p.enter()
    p.until(el("status") + ".textContent.includes('leitura')", "inserção recusada"); p.enter()
    p.until(el("status") + ".textContent.includes('Confira')", "nova tentativa volta à conferência")
    check("ditado que falhou ao entrar volta para a conferência", True)
    p.js(el("clear") + ".click()")
    p.type("Somente leitura."); p.until(el("status") + ".textContent.includes('leitura')", "aviso de leitura")
    check("projeto somente leitura não é alterado e o texto não se perde", p.js(DOC) == "x" and p.js(el("input") + ".value") == "Somente leitura.")

    p.reload(); time.sleep(1)
    p.until("!!(window.view && document.querySelector('pten-panel'))", "página recarregada", 20)
    p.js(el("launcher") + ".click()")
    p.until(el("terms") + ".textContent.includes('mean squared error')", "glossário lembrado")
    check("contexto, glossário e modo direto são lembrados", p.js(el("direct") + ".checked") is True and p.js(el("keep") + ".checked") is False and p.js(el("files") + ".querySelectorAll('input').length") == 2)
    # ---------- OpenAI ----------
    def save(**fields):
        """Preenche as opções, salva e devolve o aviso."""
        for k, v in fields.items():
            opt.js(f"{{ const e = document.getElementById('{k}'); " + (f"e.checked = {json.dumps(v)}" if isinstance(v, bool) else f"e.value = {json.dumps(v)}") + " }")
        # Como um clique de verdade: o Chrome só aceita o pedido de permissão nesse caso.
        opt.gesture("document.getElementById('saved').textContent = ''; document.getElementById('form').requestSubmit()")
        opt.until("document.getElementById('saved').textContent !== ''", "opções respondem")
        p.js("window.dispatchEvent(new Event('focus'))"); time.sleep(.3)
        return opt.js("document.getElementById('saved').textContent")

    if p.js(el("direct") + ".checked"): p.js(el("direct") + ".click()")
    sent = len(api_requests)
    msg = save(model="gpt-6.2-sol")
    check("modelo da OpenAI sem chave: as opções avisam", "falta a chave da OpenAI" in msg, msg)
    msg = save(openaiKey="sk-ant-trocada", openaiConsent=True)
    check("chave da Anthropic no campo da OpenAI não é salva", "Troque de campo" in msg
          and opt.js("chrome.storage.local.get('openaiKey').then((s) => !s.openaiKey)"), msg)
    msg = save(openaiKey="sk-openai", openaiConsent=False)
    check("a autorização da Anthropic não vale para a OpenAI", "autorizar" in msg and "OpenAI" in msg, msg)
    p.js(el("input") + ".focus()"); p.type("Sem permissão."); time.sleep(1.2)
    check("sem autorizar a OpenAI, nada vai para nenhuma das duas", len(api_requests) == sent, api_requests[sent:])
    p.js(el("clear") + ".click()")
    opt.js("window.realRequest = chrome.permissions.request; chrome.permissions.request = async () => false; 1")
    msg = save(openaiConsent=True)
    check("se o navegador não recebe a permissão, as opções explicam", "permissão" in msg, msg)
    opt.js("chrome.permissions.request = window.realRequest; 1")
    msg = save(openaiKey="sk-errada")
    check("com a permissão aceita, as opções salvam", msg == "Salvo.", msg)
    p.js(el("input") + ".focus()"); p.type("Olá mundo.")
    p.until(el("status") + ".textContent.includes('Chave de API inválida')", "chave inválida da OpenAI")
    check("chave inválida da OpenAI é explicada", True)
    p.js(el("clear") + ".click()")
    save(openaiKey="sk-openai")
    opt.shot("opcoes-openai")
    p.js(el("input") + ".focus()"); p.type("Olá mundo.")
    p.until(el("output") + ".value === 'GPT[Olá mundo.]' && !" + el("insert") + ".disabled", "tradução pela OpenAI")
    h, b = api_requests[-1]["headers"], api_requests[-1]["body"]
    check("a tradução vem da OpenAI, sem armazenar", h["host"] == "api.openai.com" and b["model"] == "gpt-6.2-sol" and b["store"] is False, b)
    check("a chave da Anthropic não vai para a OpenAI", "sk-teste" not in json.dumps(api_requests[-1]) and "x-api-key" not in h, h)
    p.enter(); p.until(DOC + ".includes('GPT[Olá mundo.]')", "tradução da OpenAI inserida")
    p.js("view.dispatch({changes:{from:0, to:view.state.doc.length, insert:'This are fine.'}}); view.focus(); view.dispatch({selection:{anchor:0, head:view.state.doc.length}})")
    p.until("!" + el("reviewSelection") + ".hidden", "botão de revisar"); p.js(el("reviewSelection") + ".click()")
    p.until(el("suggestionsList") + ".querySelectorAll('.card').length === 1", "sugestão da OpenAI")
    check("a revisão também funciona pela OpenAI", api_requests[-1]["body"]["text"]["format"]["strict"] is True)
    save(model="claude-opus-5-6"); p.js(el("reviewBack") + ".click()")
    p.js(el("input") + ".focus()"); p.type("De volta."); p.until(el("output") + ".value === 'EN[De volta.]'", "volta à Anthropic")
    check("trocar o modelo volta para a Anthropic", api_requests[-1]["headers"]["host"] == "api.anthropic.com" and "sk-openai" not in json.dumps(api_requests[-1]))
    check("nenhum erro de JavaScript", not c.errors, c.errors)


def run(handler, work, optional=False, prefs={}):
    """Abre o navegador descartável com a extensão, contra o servidor falso, e chama work(navegador, id)."""
    openssl = shutil.which("openssl") or r"C:\Program Files\Git\mingw64\bin\openssl.exe"
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        subprocess.run([openssl, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=teste",
                        "-keyout", f"{tmp}/k.pem", "-out", f"{tmp}/c.pem"], check=True, capture_output=True, env={**os.environ, "MSYS_NO_PATHCONV": "1"})
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain(f"{tmp}/c.pem", f"{tmp}/k.pem")
        srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
        srv.handle_error = lambda *a: None
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        c = firefox.Firefox(f"{tmp}/perfil", srv.server_port, HOSTS, prefs) if FIREFOX else Chrome(f"{tmp}/perfil", srv.server_port)
        try:
            # No Chrome sem janela, o pedido de permissão não aparece: na cópia de teste, o acesso opcional já vem concedido.
            ext = Path(tmp) / "extension"; shutil.copytree(ROOT / "extension", ext)
            m = json.loads((ext / "manifest.json").read_text("utf-8"))
            if not optional: m["host_permissions"] += m.pop("optional_host_permissions")
            (ext / "manifest.json").write_text(json.dumps(m), "utf-8")
            work(c, c.install(str(ext)))
        except Exception as e:
            print(f"\nFALHA: {e}\nerros da página: {c.errors}"); sys.exitcode = 1
            raise SystemExit(1)
        finally:
            c.close()


def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    run(Handler, scenario)
    print("\ntudo passou")


if __name__ == "__main__":
    main()
