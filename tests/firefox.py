"""Firefox descartável para os testes de ponta a ponta, controlado pelo protocolo Marionette.
Tem a mesma interface da classe Chrome de e2e.py: as suítes rodam nos dois com --firefox."""
import base64, glob, http.server, json, os, select, shutil, socket, subprocess, sys, threading, time
from pathlib import Path

ADDON = json.loads((Path(__file__).resolve().parent.parent / "extension/manifest.json").read_text("utf-8"))["browser_specific_settings"]["gecko"]["id"]
UUID = "7ad0c0de-0000-4000-8000-000000000001"
KEYS = {"Enter": "\ue007", "Escape": "\ue00c", "Backspace": "\ue003", "Delete": "\ue017", "ArrowUp": "\ue013", "ArrowDown": "\ue015", "Tab": "\ue004"}
MODIFIERS = {1: "\ue00a", 2: "\ue009", 8: "\ue008"}  # Alt, Ctrl, Shift, com os números do Chrome


def find_firefox():
    local = os.environ.get("LOCALAPPDATA", "")
    for f in (r"C:\Program Files\Mozilla Firefox\firefox.exe", rf"{local}\Mozilla Firefox\firefox.exe", rf"{local}\Microsoft\WindowsApps\firefox.exe"):
        if os.path.lexists(f): return f
    sys.exit("Firefox não encontrado")


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def proxy(hosts, port):
    """Leva os endereços simulados ao servidor de teste. Só o CodeMirror vem da internet; o resto é recusado."""
    class P(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a): pass

        def do_CONNECT(self):
            host = self.path.rsplit(":", 1)[0]
            target = ("127.0.0.1", port) if host in hosts else ("esm.sh", 443) if host == "esm.sh" else None
            if not target: return self.send_error(403)
            try: other = socket.create_connection(target, 15)
            except OSError: return self.send_error(502)
            self.send_response(200); self.end_headers()
            pair = [self.connection, other]
            try:
                while True:
                    ready = select.select(pair, [], [], 120)[0]
                    if not ready: break
                    for s in ready:
                        data = s.recv(65536)
                        if not data: return
                        pair[s is pair[0]].sendall(data)
            except OSError: pass
            finally: other.close(); self.close_connection = True

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), P)
    srv.handle_error = lambda *a: None
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv.server_port


class Firefox:
    def __init__(self, profile, port, hosts, prefs={}):
        Path(profile).mkdir()
        marionette = free_port()
        prefs = {
            "marionette.port": marionette, "network.proxy.type": 1, "network.proxy.ssl": "127.0.0.1", "network.proxy.ssl_port": proxy(hosts, port),
            "extensions.webextensions.uuids": json.dumps({ADDON: UUID}), "focusmanager.testmode": True,
            "browser.startup.page": 0, "browser.shell.checkDefaultBrowser": False, "datareporting.policy.dataSubmissionEnabled": False,
            "app.normandy.enabled": False, "browser.aboutwelcome.enabled": False, "intl.accept_languages": "pt-BR, pt, en", **prefs,
        }
        (Path(profile) / "user.js").write_text("".join(f"user_pref({json.dumps(k)}, {json.dumps(v)});\n" for k, v in prefs.items()), "utf-8")
        self.proc = subprocess.Popen([find_firefox(), "--headless", "--no-remote", "--profile", str(profile), "--marionette", "--width", "1200", "--height", "760"],
                                     env={**os.environ, "MOZ_REMOTE_ALLOW_SYSTEM_ACCESS": "1"}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.lock, self.n, self.buf, self.at = threading.RLock(), 0, b"", None
        end = time.time() + 40
        while True:
            try: self.sock = socket.create_connection(("127.0.0.1", marionette), 5); break
            except OSError:
                if time.time() > end: raise TimeoutError("o Firefox não respondeu")
                time.sleep(.2)
        self.sock.settimeout(60)
        self._read()
        self.version = self.cmd("WebDriver:NewSession", {"acceptInsecureCerts": True})["capabilities"]["browserVersion"]
        self.cmd("WebDriver:SetTimeouts", {"script": 30000, "pageLoad": 30000})

    def _read(self):
        while b":" not in self.buf: self.buf += self._chunk()
        size, self.buf = self.buf.split(b":", 1)
        while len(self.buf) < int(size): self.buf += self._chunk()
        data, self.buf = self.buf[:int(size)], self.buf[int(size):]
        return json.loads(data)

    def _chunk(self):
        data = self.sock.recv(65536)
        if not data: raise ConnectionError("o Firefox fechou a conexão")
        return data

    def cmd(self, name, params={}):
        with self.lock:
            self.n += 1
            data = json.dumps([0, self.n, name, params]).encode()
            self.sock.sendall(str(len(data)).encode() + b":" + data)
            _, _, error, result = self._read()
        if error: raise RuntimeError(f"{name}: {error.get('error')}: {error.get('message')}")
        return result

    def chrome(self, script, *args):
        """Roda no processo principal do Firefox, com acesso ao navegador."""
        with self.lock:
            self.cmd("Marionette:SetContext", {"value": "chrome"})
            try: return self.cmd("WebDriver:ExecuteScript", {"script": script, "args": list(args)})["value"]
            finally: self.cmd("Marionette:SetContext", {"value": "content"})

    def install(self, path):
        self.path = str(path)
        return self.cmd("Addon:Install", {"path": self.path, "temporary": True})["value"]

    def uninstall(self):
        self.cmd("Addon:Uninstall", {"id": ADDON})
        self.chrome("Services.prefs.setStringPref('extensions.webextensions.uuids', arguments[0])", json.dumps({ADDON: UUID})) # o mesmo endereço na próxima instalação

    def open(self, url):
        with self.lock:
            handle = self.cmd("WebDriver:NewWindow", {"type": "window", "focus": True})["handle"]
            page = Page(self, handle)
            page.front()
            # O Firefox não deixa o controle remoto abrir páginas de extensão direto.
            if url.startswith("chrome-extension:"):
                url = f"moz-extension://{UUID}/" + url.split("/", 3)[3]
                self.chrome("""const w = Services.wm.getMostRecentWindow('navigator:browser');
                    w.gBrowser.selectedBrowser.fixupAndLoadURIString(arguments[0], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });""", url)
                time.sleep(.5)
            else: self.cmd("WebDriver:Navigate", {"url": url})
        return page

    @property
    def errors(self):
        """Erros dos scripts da extensão."""
        return self.chrome("""return Services.console.getMessageArray().filter((m) => m instanceof Ci.nsIScriptError && !(m.flags & Ci.nsIScriptError.warningFlag)
            && /moz-extension:/.test(m.sourceName + m.errorMessage)).map((m) => `${m.errorMessage} (${m.sourceName}:${m.lineNumber})`)""")

    def close(self):
        try: self.cmd("Marionette:Quit", {"flags": ["eForceQuit"]})
        except (OSError, RuntimeError, ValueError): pass
        try: self.proc.wait(10)
        except subprocess.TimeoutExpired: self.proc.kill(); self.proc.wait()


# Avalia como o console: aceita comandos soltos, devolve o último valor e espera promessas.
EVAL = """
const [source, isolated, gesture, addon, done] = arguments, { utils: Cu } = Components;
const page = window.wrappedJSObject || window;
let scope;
if (isolated) scope = ChromeUtils.importESModule('resource://gre/modules/ExtensionContent.sys.mjs').ExtensionContent.getContextByExtensionId(addon, window).cloneScope;
else scope = Cu.Sandbox(window, { sandboxPrototype: page, wantXrays: false, sameZoneAs: window });
const wrap = Cu.evalInSandbox("(v) => Promise.resolve(v).then((x) => JSON.stringify(x) ?? 'null')", scope);
const input = gesture && window.windowUtils.setHandlingUserInput(true);
try { wrap(Cu.evalInSandbox(source, scope)).then((v) => done({ v }), (e) => done({ e: String(e) })); } catch (e) { done({ e: String(e) }); }
if (input) input.destruct();
"""


class Page:
    def __init__(self, c, handle): self.c, self.handle = c, handle

    def front(self):
        if self.c.at != self.handle:
            self.c.cmd("WebDriver:SwitchToWindow", {"handle": self.handle, "focus": True})
            self.c.at = self.handle

    def js(self, expr, world=False, gesture=False):
        with self.c.lock:
            self.front()
            r = self.c.cmd("WebDriver:ExecuteAsyncScript", {"script": EVAL, "args": [expr, world, gesture, ADDON], "sandbox": "system", "newSandbox": False})["value"]
        if "e" in r: raise RuntimeError(r["e"])
        return json.loads(r["v"])

    def until(self, expr, what, t=10):
        end = time.time() + t
        while time.time() < end:
            try:
                if self.js(expr): return
            except RuntimeError: pass
            time.sleep(0.05)
        raise AssertionError(f"não aconteceu: {what}")

    def type(self, text): self.js(f"document.execCommand('insertText', false, {json.dumps(text)})")

    def key(self, key, code="", vk=0, text=None, modifiers=0):
        held = [v for k, v in MODIFIERS.items() if modifiers & k]
        press = [*held, KEYS.get(key, key)]
        actions = [{"type": "keyDown", "value": v} for v in press] + [{"type": "keyUp", "value": v} for v in reversed(press)]
        with self.c.lock:
            self.front()
            self.c.cmd("WebDriver:PerformActions", {"actions": [{"type": "key", "id": "teclado", "actions": actions}]})

    def enter(self): self.key("Enter")

    def shortcut(self, letter):
        """Alt+letra pelo navegador, como no teclado: só assim o Firefox aciona os atalhos da extensão."""
        with self.c.lock:
            self.front()
            self.c.chrome("""const win = Services.wm.getMostRecentWindow('navigator:browser');
                const tip = Cc['@mozilla.org/text-input-processor;1'].createInstance(Ci.nsITextInputProcessor);
                tip.beginInputTransactionForTests(win);
                const alt = new win.KeyboardEvent('', { key: 'Alt', code: 'AltLeft', keyCode: 18 });
                const key = new win.KeyboardEvent('', { key: arguments[0], code: 'Key' + arguments[0].toUpperCase(), keyCode: arguments[0].toUpperCase().charCodeAt(0) });
                tip.keydown(alt); tip.keydown(key); tip.keyup(key); tip.keyup(alt);""", letter)

    def gesture(self, expr):
        """Roda expr como se viesse de um clique da pessoa."""
        self.js(f"{expr}; 1", gesture=True)

    def reload(self):
        with self.c.lock:
            self.front()
            self.c.chrome("Services.wm.getMostRecentWindow('navigator:browser').gBrowser.selectedBrowser.reload()")

    def close(self):
        with self.c.lock:
            self.front()
            self.c.cmd("WebDriver:CloseWindow")
            self.c.at = None

    def png(self):
        with self.c.lock:
            self.front()
            return base64.b64decode(self.c.cmd("WebDriver:TakeScreenshot", {"full": False})["value"])
