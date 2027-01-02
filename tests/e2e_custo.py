"""Gasto estimado e contexto que se atualiza sozinho: python tests/e2e_custo.py [pasta_para_capturas]"""
import io, json, time, zipfile
import e2e
from e2e import DOC, PID, api_requests, el
from e2e_fluidez import check, start

OTHER = "b" * 24
project = {"main.tex": "Versao um.", "cap.tex": "Capitulo."}
downloads, net, hang = [], {"delay": 0, "code": 200}, []


class Handler(e2e.Handler):
    def do_GET(self):
        if not self.path.endswith("/download/zip"): return super().do_GET()
        downloads.append(self.path.split("/")[2]); delay, code = net["delay"], net["code"]
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            for name, text in project.items(): z.writestr(name, text, zipfile.ZIP_DEFLATED)
        time.sleep(delay)
        try: self.reply(code, buf.getvalue(), "application/zip")
        except OSError: pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"]))); api_requests.append(body)
        user = body["messages"][0]["content"]; review = "<source>" not in user
        reply = json.dumps({"suggestions": []}) if review else f"EN[{user.split('<source>' + chr(10))[1].split(chr(10) + '</source>')[0]}]"
        cached = len(api_requests) > 1
        self.send_response(200); self.send_header("Content-Type", "text/event-stream"); self.end_headers()
        try:
            self.event({"type": "message_start", "message": {"model": body["model"], "usage": {"input_tokens": 1000, "output_tokens": 1,
                "cache_creation_input_tokens": 0 if cached else 100000, "cache_read_input_tokens": 100000 if cached else 0}}})
            if hang: time.sleep(2)
            self.event({"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": reply}})
            self.event({"type": "message_delta", "delta": {"stop_reason": "end_turn"}, "usage": {"output_tokens": 1000}})
            self.event({"type": "message_stop"})
        except OSError: pass


def scenario(c, ext):
    opt, p = start(c, ext)
    out, inp, status, spend = el("output") + ".value", el("input") + ".value", el("status") + ".textContent", el("spend") + ".textContent"
    ready = lambda what, t=8: p.until("!" + el("insert") + ".disabled", what, t)
    click = lambda id: p.js(el(id) + ".click()")
    fixed = lambda: "\n".join(s["text"] for s in api_requests[-1]["system"])
    stored = lambda: opt.js(f"chrome.storage.local.get('project:{PID}').then(s => s['project:{PID}'])")
    total = lambda: opt.js("chrome.storage.local.get('spend').then(s => Object.values(s.spend || {}).flatMap(d => Object.values(d)).reduce((a, m) => a + m.usd, 0))")
    def write(text, what):
        click("clear"); p.js(el("input") + ".focus()"); p.type(text); ready(what)
    def pause():
        """Como voltar depois de uma hora: adianta o relógio que a janela da extensão enxerga."""
        p.js("{ const now = Date.now; Date.now = () => now() + 3600000 }", True)

    # ---------- gasto ----------
    click("launcher"); p.until("!" + el("panel") + ".hidden", "abre")
    check("sem nenhum gasto, não mostra nada", p.js(el("spend") + ".hidden") is True)
    p.type("Um."); ready("primeira tradução")
    check("depois do pedido, mostra o gasto estimado do dia", p.js(spend) == "Hoje: US$ 0,52" and p.js(el("spend") + ".hidden") is False, p.js(spend))
    check("e o do mês, ao passar o mouse", "Este mês: US$ 0,52" in p.js(el("spend") + ".title"), p.js(el("spend") + ".title"))
    write("Dois.", "segunda tradução"); check("o pedido com cache soma bem menos", p.js(spend) == "Hoje: US$ 0,57", p.js(spend)); p.shot("gasto")
    before = total(); hang.append(1); n = len(api_requests)
    p.js(el("input") + ".focus()"); p.type(" Tres."); 
    for _ in range(50):
        if len(api_requests) > n: break
        time.sleep(.1)
    time.sleep(.5); click("clear"); hang.clear(); time.sleep(.6)
    check("pedido cancelado no meio também entra na conta", abs(total() - before - 0.024) < .002, total() - before)
    before = total()
    opt.js("""Promise.all([1,2,3,4,5].map(i => new Promise(done => { const port = chrome.runtime.connect({name: 'translate'});
        port.onMessage.addListener(m => { if (m.done || m.error) done(m); }); port.postMessage({projectId: '%s', source: 'x', before: '', after: ''}); })))""" % PID)
    check("pedidos simultâneos não apagam a conta uns dos outros", abs(total() - before - 5 * 0.044) < 1e-6, total() - before)
    opt.js("""chrome.storage.local.get('spend').then(({spend}) => { const d = new Date(); const day = PTEN.monthBefore(PTEN.dayOf(d)) + '-15';
        return chrome.storage.local.set({spend: {[day]: {'claude-sonnet-5-6': {usd: 3.5, count: 7}}, ...spend}}) }).then(() => 1)""")
    opt.reload(); time.sleep(.5); opt.until("document.body?.dataset.ready === '1'", "opções recarregadas")
    text = opt.js("document.getElementById('spend').innerText")
    check("Opções mostra hoje, este mês, o mês passado e cada modelo", all(x in text for x in ("Hoje", "Este mês", "Claude Opus 5.6", "Mês passado", "US$ 3,50")), text)
    opt.js("document.getElementById('spend').scrollIntoView()"); opt.shot("gasto-opcoes")

    # ---------- contexto ----------
    click("tools"); click("load"); p.until(el("files") + ".querySelectorAll('input').length === 2", "arquivos carregados")
    check("mostra quanto os arquivos marcados custam", "US$" in p.js(el("ctxCost") + ".textContent") and "Claude Opus 5.6" in p.js(el("ctxCost") + ".textContent"), p.js(el("ctxCost") + ".textContent"))
    p.shot("contexto-custo"); click("tools")
    write("Quatro.", "com contexto"); check("o contexto vai no pedido", "Versao um." in fixed())
    project["main.tex"] = "Versao dois."; n = len(downloads)
    write("Cinco.", "em seguida"); check("com o cache ainda valendo, não troca os arquivos", "Versao um." in fixed() and len(downloads) == n, downloads)
    p.type(" Seis."); p.until(out + " === 'EN[Cinco.] EN[Seis.]'", "duas frases"); ready("duas frases prontas"); pause(); n = len(downloads)
    p.type(" Sete."); p.until(out + " === 'EN[Cinco.] EN[Seis.] EN[Sete.]'", "terceira frase"); ready("terceira pronta")
    check("depois de uma pausa, o pedido já leva a versão atual", "Versao dois." in fixed() and "Versao um." not in fixed() and len(downloads) == n + 1, (downloads, fixed()[-300:]))
    check("sem traduzir de novo o que já estava na janela", api_requests[-1]["messages"][0]["content"].split("<source>\n")[1].startswith("Sete."))
    check("e a cópia nova fica guardada", any(f["text"] == "Versao dois." for f in stored()["files"]))
    # Clicar direto numa opção, ao voltar de outra janela, dispara a releitura dos dados no mesmo instante.
    back = lambda what: (p.js(f"window.dispatchEvent(new Event('focus')); {what}.click()"), time.sleep(.4))
    click("tools"); back(el("files") + ".querySelectorAll('input')[1]")
    check("desmarcar um arquivo ao voltar de outra janela vale", p.js("[..." + el("files") + ".querySelectorAll('input')].map((x) => x.checked)") == [True, False])
    click("tools"); back(el("direct"))
    check("ligar o modo direto ao voltar de outra janela também", p.js(el("direct") + ".checked") is True); click("direct"); time.sleep(.2)
    project["novo.tex"] = "Arquivo novo."; project["main.tex"] = "Versao tres."; pause()
    write("Oito.", "com arquivo novo"); files = {f["name"]: f["on"] for f in stored()["files"]}
    check("arquivo desmarcado continua fora, e um novo não entra sem você marcar", files == {"main.tex": True, "cap.tex": False, "novo.tex": False} and "Arquivo novo." not in fixed(), files)
    net["code"] = 500; project["main.tex"] = "Versao quatro."; pause()
    write("Nove.", "sem conseguir atualizar"); check("se o Overleaf não responder, usa a cópia que tem", "Versao tres." in fixed() and "error" not in p.js(el("status") + ".className"))
    net["code"] = 200; net["delay"] = 6.5; pause(); t = time.time()
    write("Dez.", "com projeto lento"); took = time.time() - t
    check("projeto lento não prende a tradução", "Versao tres." in fixed() and took < 6.3, took)
    time.sleep(3)
    check("e a cópia que chegou tarde não troca o contexto no meio do trabalho", any(f["text"] == "Versao tres." for f in stored()["files"]))
    net["delay"] = 1.5; pause(); click("clear"); p.js(f"{{ const t = 'Uma frase.'; view.dispatch({{changes: {{from: 0, to: view.state.doc.length, insert: t}}, selection: {{anchor: 0, head: t.length}}}}) }}")
    p.until("!" + el("reviewSelection") + ".hidden", "seleção"); n = len(api_requests); click("reviewSelection"); time.sleep(.3); click("reviewBack"); time.sleep(2)
    check("dá para desistir da revisão enquanto o contexto se atualiza", p.js(el("review") + ".hidden") is True and len(api_requests) == n and not c.errors, c.errors)
    net["delay"] = 0; project["main.tex"] = "Versao revisada."; pause(); before = total(); click("reviewSelection"); p.until(status + ".includes('Nada a corrigir')", "revisão")
    check("a revisão também usa o contexto atual e entra na conta", "Versao revisada." in fixed() and total() > before, fixed()[-200:])
    p.js("view.dispatch({selection: {anchor: 0}})"); p.until(el("reviewSelection") + ".hidden", "sem seleção")
    click("tools"); p.js(el("other") + f".value = 'https://www.overleaf.com/project/{OTHER}'"); click("loadOther"); p.until(el("ctxStatus") + ".textContent.includes('outro projeto')", "outro projeto"); click("tools")
    project["main.tex"] = "Versao cinco."; pause(); write("Onze.", "contexto de outro projeto")
    check("vale também para o contexto de outro projeto", "Versao cinco." in fixed() and downloads[-1] == OTHER, downloads)
    check("nenhum erro de JavaScript", not c.errors, c.errors)


if __name__ == "__main__":
    if e2e.SHOTS: e2e.SHOTS.mkdir(parents=True, exist_ok=True)
    e2e.run(Handler, scenario)
