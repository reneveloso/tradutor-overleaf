"""Atalhos, retradução parcial, histórico e revisão pelo teclado: python tests/e2e_fluidez.py [pasta_para_capturas]
Ao mesmo tempo, num segundo Chrome, confere que uma revisão demorada chega ao fim."""
import json, subprocess, sys, time
import e2e
from e2e import DOC, PID, ROOTJS, api_requests, el

SLOW = 36  # s; o Chrome desliga o service worker depois de 30 s parado


def check(name, cond, detail=""):
    assert cond, f"{name}: {detail}"
    print("ok    " + name, flush=True)


def start(c, ext):
    opt = c.open(f"chrome-extension://{ext}/options.html")
    opt.until("document.body?.dataset.ready === '1'", "opções carregadas")
    opt.js("chrome.storage.local.set({apiKey: 'sk-teste', consent: true}).then(() => 1)")
    p = c.open(f"https://www.overleaf.com/project/{PID}")
    p.until("!!window.view && !!document.querySelector('pten-panel')", "editor e painel", 20)
    return opt, p


class Slow(e2e.Handler):
    """Como a API pensando por muito tempo: nenhum texto antes do fim."""
    def do_POST(self):
        self.rfile.read(int(self.headers["Content-Length"]))
        self.send_response(200); self.send_header("Content-Type", "text/event-stream"); self.end_headers()
        try:
            for _ in range(SLOW // 4): self.event({"type": "ping"}); time.sleep(4)
            text = json.dumps({"suggestions": [{"original": "was", "replacement": "is", "reason": "Motivo.", "kind": "error"}]})
            self.event({"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": text}})
            self.event({"type": "message_stop"})
        except OSError: pass


def slow(c, ext):
    opt, p = start(c, ext)
    c.call("Target.closeTarget", targetId=c.call("Target.getTargetInfo", opt.s)["targetInfo"]["targetId"])
    p.js(el("launcher") + ".click()"); p.until("!" + el("panel") + ".hidden", "painel aberto")
    p.js("view.dispatch({selection: {anchor: view.state.doc.line(2).from, head: view.state.doc.line(2).to}})")
    p.until("!" + el("reviewSelection") + ".hidden", "botão de revisar"); p.js(el("reviewSelection") + ".click()")
    p.until(el("suggestionsList") + ".querySelectorAll('.card').length === 1 || " + el("reviewStatus") + ".classList.contains('error')", "fim da revisão", SLOW + 12)
    check("revisão de mais de 30 segundos chega ao fim", "error" not in p.js(el("reviewStatus") + ".className"), p.js(el("reviewStatus") + ".textContent"))


def scenario(c, ext):
    opt, p = start(c, ext)
    send = lambda type: opt.js("chrome.tabs.query({}).then(ts => Promise.all(ts.map(t => chrome.tabs.sendMessage(t.id, {type: '%s'}).catch(() => {}))))" % type)
    status, out, inp = el("status") + ".textContent", el("output") + ".value", el("input") + ".value"
    sent = lambda i=-1: api_requests[i]["body"]["messages"][0]["content"].split("<source>\n")[1].split("\n</source>")[0]
    ready = lambda what: p.until("!" + el("insert") + ".disabled", what)
    opened, closed = "!" + el("panel") + ".hidden", el("panel") + ".hidden"
    in_panel = "document.activeElement.tagName === 'PTEN-PANEL'"
    up = lambda: p.key("ArrowUp", "ArrowUp", 38)
    down = lambda: p.key("ArrowDown", "ArrowDown", 40)
    def doc(text, at=None):
        p.js(f"view.dispatch({{changes: {{from: 0, to: view.state.doc.length, insert: {json.dumps(text)}}}, selection: {{anchor: {len(text) if at is None else at}}}}}); view.focus()")

    # ---------- atalhos e foco ----------
    p.js("view.focus(); view.dispatch({selection: {anchor: view.state.doc.line(2).to}})")
    send("toggle"); p.until(opened, "abre"); p.js("view.focus()"); send("toggle"); time.sleep(.3)
    check("Alt+T com o cursor no Overleaf leva à janela aberta, sem fechar", p.js(f"{opened} && {in_panel} && {ROOTJS}.activeElement.id === 'input'"))
    send("toggle"); p.until(closed, "fecha")
    check("Alt+T de dentro da janela fecha e devolve o cursor ao editor", p.js("view.hasFocus"))
    send("icon"); p.until(opened, "o ícone abre"); p.js("view.focus()"); send("icon"); time.sleep(.3)
    check("o ícone da extensão sempre abre ou fecha", p.js(closed))
    send("toggle"); p.until(opened, "abre"); time.sleep(.2); p.key("Escape", "Escape", 27); time.sleep(.2)
    check("Esc fecha e devolve o cursor ao editor", p.js(f"{closed} && view.hasFocus"))
    send("toggle"); p.until(opened, "abre"); p.js(el("tools") + ".click(); " + el("pt") + ".focus()")
    p.key("Escape", "Escape", 27); time.sleep(.2)
    check("Esc também vale na tela de Contexto", p.js(f"{closed} && view.hasFocus"))
    send("toggle"); p.until(opened, "abre"); p.js(el("tools") + ".click(); " + el("input") + ".focus()")

    # ---------- traduzir só o que mudou ----------
    p.type("Um bom resultado."); ready("primeira"); n = len(api_requests)
    p.type(" Outro melhor."); time.sleep(.1)
    check("a tradução anterior continua na tela enquanto a nova não chega", p.js(out) == "EN[Um bom resultado.]")
    ready("segunda")
    check("a frase nova vai sozinha", sent() == "Outro melhor." and len(api_requests) == n + 1, sent())
    check("e a anterior vai só como contexto, em inglês", "measured. EN[Um bom resultado.]\n</text_before_cursor>" in api_requests[-1]["body"]["messages"][0]["content"], api_requests[-1]["body"]["messages"][0]["content"])
    check("as duas aparecem juntas", p.js(out) == "EN[Um bom resultado.] EN[Outro melhor.]", p.js(out))
    p.js(f"{out} = 'A good result. EN[Outro melhor.]'; {el('output')}.dispatchEvent(new Event('input'))")
    p.js(f"{el('input')}.focus(); {el('input')}.setSelectionRange(999, 999)"); p.type(" E o fim."); time.sleep(.2); ready("terceira")
    check("continuar escrevendo não desfaz a correção feita no inglês", p.js(out) == "A good result. EN[Outro melhor.] EN[E o fim.]", p.js(out))
    n = len(api_requests); p.js(f"{inp} = 'Um bom resultado. E o fim.'; {el('input')}.dispatchEvent(new Event('input'))"); time.sleep(.2)
    check("apagar uma frase atualiza na hora, sem gastar pedido", p.js(out) == "A good result. EN[E o fim.]" and p.js(el("insert") + ".disabled") is False and len(api_requests) == n, p.js(out))
    p.enter(); p.until(DOC + ".includes('measured. A good result. EN[E o fim.]')", "inserido")
    check("o que entra no Overleaf é o que está na tela", True)
    p.type("Meio caminho"); ready("incompleta"); p.type(" andado."); time.sleep(.2); ready("completa")
    check("frase incompleta é retraduzida inteira", sent() == "Meio caminho andado.", sent())
    n = len(api_requests); p.js(f"{out} = ''; {el('output')}.dispatchEvent(new Event('input'))"); p.enter(); time.sleep(.2); ready("refeita")
    check("apagar o inglês e apertar Enter traduz tudo de novo", len(api_requests) == n + 1 and p.js(out) == "EN[Meio caminho andado.]", p.js(out))
    p.js(el("clear") + ".click()")

    # ---------- recuperar o que foi escrito ----------
    n = len(api_requests); up()
    check("seta para cima traz o último texto, mesmo o que foi limpo", p.js(inp) == "Meio caminho andado." and p.js(out) == "EN[Meio caminho andado.]", p.js(inp))
    up(); check("e os anteriores", p.js(inp) == "Um bom resultado. E o fim." and p.js(out) == "A good result. EN[E o fim.]")
    up(); check("no mais antigo, para", p.js(inp) == "Um bom resultado. E o fim.")
    down(); down(); time.sleep(1)
    check("seta para baixo volta até o campo vazio, sem gastar pedido", p.js(inp) == "" and p.js(el("insert") + ".disabled") is True and len(api_requests) == n)
    up(); p.enter(); p.until(DOC + ".includes('EN[Meio caminho andado.]')", "reinserido")
    check("Enter insere de novo o que foi recuperado", len(api_requests) == n)
    p.type("/tabela simples"); p.enter(); ready("LaTeX"); p.js(el("clear") + ".click()"); n = len(api_requests); up()
    check("comandos também voltam, à espera do Enter", p.js(inp) == "/tabela simples" and "Enter" in p.js(status) and len(api_requests) == n)
    p.js(el("clear") + ".click()"); p.type("linha um"); up()
    check("com texto novo no campo, a seta só move o cursor", p.js(inp) == "linha um")
    p.js(el("clear") + ".click()"); p.js(el("direct") + ".click()"); d0 = p.js(DOC); up(); up(); time.sleep(1.3)
    check("no modo direto, recuperar não insere sozinho", p.js(DOC) == d0 and p.js(inp) == "/tabela simples", p.js(inp))
    up(); p.enter(); p.until(DOC + f".length > {len(d0)}", "inserido no modo direto")
    check("e Enter insere", p.js(DOC).count("EN[Meio caminho andado.]") == 2, p.js(DOC))
    p.js(el("clear") + ".click()"); p.js(el("direct") + ".click()")

    # ---------- revisão do parágrafo, pelo teclado ----------
    text = "\\section{Um}\nOutro parágrafo.\n\nThis are a very good\ntext with a example.\n\\label{x}\n\nFim."
    doc(text, text.index("very")); n = len(api_requests)
    send("review")
    cards = el("suggestionsList") + ".querySelectorAll('.card')"
    p.until(cards + ".length === 3", "sugestões do parágrafo")
    asked = api_requests[-1]["body"]["messages"][0]["content"].split("<passage>\n")[1].split("\n</passage>")[0]
    check("sem seleção, Alt+R revisa o parágrafo do cursor", asked == "This are a very good\ntext with a example." and len(api_requests) == n + 1, asked)
    current = f"[...{cards}].indexOf({ROOTJS}.activeElement)"
    selected = "view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)"
    check("a primeira sugestão recebe o foco e aparece no texto", p.js(current) == 0 and p.js(selected) == "This are", p.js(selected))
    down(); time.sleep(.1)
    check("as setas passam pelas sugestões e as mostram no texto", p.js(current) == 1 and p.js(selected) == "very ", p.js(selected))
    p.shot("revisao-teclado")
    p.key("Delete", "Delete", 46); time.sleep(.1)
    check("Delete ignora e passa à próxima", p.js(cards + ".length") == 2 and p.js(current) == 1 and "very" in p.js(DOC))
    up(); p.enter(); p.until(DOC + ".includes('This is a very')", "aceita pelo teclado")
    check("Enter aceita e passa à próxima", p.js(cards + ".length") == 1 and p.js(current) == 0)
    p.enter(); p.until("view.hasFocus", "volta ao editor", 3)
    check("no fim, o cursor volta ao ponto em que você escrevia", p.js("view.state.selection.main.empty") and p.js(f"view.state.selection.main.head === {DOC}.indexOf('very')"), p.js("view.state.selection.main.head"))
    p.type("X"); check("e o que se digita não apaga o trecho revisado", "This is a Xvery good\ntext with an example." in p.js(DOC), p.js(DOC))

    doc(text, text.index("very")); send("review"); p.until(cards + ".length === 3", "sugestões"); p.js("view.focus()")
    down(); check("com o cursor no editor, as teclas são do editor", p.js(cards + ".length") == 3 and p.js("view.hasFocus"))
    p.js(cards + "[0].querySelector('.change').click()"); p.js(el("reviewBack") + ".click()")
    check("Voltar também devolve o cursor ao lugar", p.js("view.state.selection.main.empty"))
    doc("Um.\n\n\nDois.", 4); send("review"); p.until(status + ".includes('parágrafo')", "aviso")
    check("numa linha vazia, explica o que fazer", p.js(el("review") + ".hidden") is True)
    doc(text, text.index("very")); p.until("!" + el("reviewParagraph") + ".hidden", "botão do parágrafo")
    p.shot("fluidez"); p.js(el("reviewParagraph") + ".click()"); p.until(cards + ".length === 3", "sugestões pelo botão")
    p.js("view.dispatch({selection: {anchor: 0, head: 5}})"); p.until(el("reviewParagraph") + ".hidden", "botão some com seleção")
    check("há um botão para revisar o parágrafo, trocado pelo da seleção quando há uma", True)
    check("nenhum erro de JavaScript", not c.errors, c.errors)


if __name__ == "__main__":
    if sys.argv[1:] == ["lento"]:
        e2e.run(Slow, slow)
    else:
        if e2e.SHOTS: e2e.SHOTS.mkdir(parents=True, exist_ok=True)
        other = subprocess.Popen([sys.executable, __file__, "lento"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        try: e2e.run(e2e.Handler, scenario)
        finally: print(other.communicate()[0].decode("utf-8", "replace").strip())
        sys.exit(other.returncode)
