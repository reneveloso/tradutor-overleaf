"""Gera as imagens da loja: python loja/imagens.py
Usa a extensão real sobre um editor de demonstração, com respostas de exemplo no lugar da IA."""
import base64, io, json, struct, sys, zipfile
from pathlib import Path
LOJA = Path(__file__).resolve().parent
sys.path.insert(0, str(LOJA.parent / "tests"))
sys.dont_write_bytecode = True
import e2e
from e2e import DOC, PID, el

OUT = LOJA / "imagens"
TABLE = """\\begin{table}[ht]
  \\centering
  \\caption{Error and training time of each method.}
  \\label{tab:time}
  \\begin{tabular}{lcc}
    Method & Error & Time (s) \\\\
     &  &  \\\\
  \\end{tabular}
\\end{table}"""


def answer(user):
    if "<passage>" in user and "<command>" in user:
        return user.split("<passage>\n")[1].split("\n</passage>")[0].replace("\\begin{table}[ht]\n", "\\begin{table}[ht]\n  \\centering\n")
    if "<passage>" in user:
        s = lambda o, r, why, k: {"original": o, "replacement": r, "reason": why, "kind": k}
        return json.dumps({"suggestions": [
            s("results shows", "results show", "O sujeito está no plural, então o verbo também fica no plural.", "error"),
            s("very robust", "robust", "\"Very\" acrescenta pouco em texto acadêmico; a frase fica mais direta sem ele.", "improvement")]})
    if "<command>" in user: return TABLE
    if "<source>" in user: return "The proposed method reduces the mean squared error in all evaluated scenarios."
    return json.dumps({"terms": [{"pt": "erro quadrático médio", "en": "mean squared error"}, {"pt": "conjunto de teste", "en": "test set"}, {"pt": "robustez a ruído", "en": "robustness to noise"}]})


class Handler(e2e.Handler):
    def do_GET(self):
        if self.path == f"/project/{PID}":
            self.reply(200, (LOJA / "pagina.html").read_bytes(), "text/html; charset=utf-8")
        elif self.path.endswith("/download/zip"):
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as z:
                for name in ("main.tex", "capitulos/introducao.tex", "capitulos/metodo.tex", "rascunho-em-portugues.tex"):
                    z.writestr(name, "Texto de demonstração.\n" * 400)
            self.reply(200, buf.getvalue(), "application/zip")
        else: super().do_GET()

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.send_response(200); self.send_header("Content-Type", "text/event-stream"); self.end_headers()
        self.event({"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": answer(body["messages"][0]["content"])}})
        self.event({"type": "message_delta", "delta": {"stop_reason": "end_turn"}, "usage": {"output_tokens": 9}})
        self.event({"type": "message_stop"})


def save(page, name, w, h, scale=1):
    page.c.call("Emulation.setDeviceMetricsOverride", page.s, width=w, height=h, deviceScaleFactor=scale, mobile=False)
    page.js("new Promise(r => setTimeout(r, 400))")
    data = base64.b64decode(page.c.call("Page.captureScreenshot", page.s, format="png")["data"])
    (OUT / f"{name}.png").write_bytes(data)
    print(name, struct.unpack(">II", data[16:24]))


def shots(c, ext):
    opt = c.open(f"chrome-extension://{ext}/options.html")
    opt.until("document.body.dataset.ready==='1'", "opções")
    opt.js("document.getElementById('key').value='sk-exemplo'; document.getElementById('consent').checked=true; document.getElementById('form').requestSubmit()")
    opt.until("document.getElementById('saved').textContent === 'Salvo.'", "opções salvas")
    p = c.open(f"https://www.overleaf.com/project/{PID}")
    p.c.call("Emulation.setDeviceMetricsOverride", p.s, width=960, height=600, deviceScaleFactor=4 / 3, mobile=False)
    p.until("!!(window.view && document.querySelector('pten-panel'))", "página", 20)
    p.js(el("launcher") + ".click()"); p.until("!" + el("panel") + ".hidden", "janela")
    snap = lambda name: save(p, name, 960, 600, 4 / 3)
    ready = lambda: p.until("!" + el("insert") + ".disabled", "resposta")
    clear = lambda: p.js(el("clear") + ".click()")

    def select(a, b):
        p.js(f"{{const d={DOC}, i=d.indexOf({json.dumps(a)}), j=d.indexOf({json.dumps(b)}, i)+{len(b)}; view.dispatch({{selection:{{anchor:i, head:j}}}})}}")
        p.until("!" + el("editSelection") + ".hidden", "seleção")

    p.js("view.dispatch({selection:{anchor: view.state.doc.length}})"); p.js(el("input") + ".focus()")
    p.type("O método proposto reduz o erro quadrático médio em todos os cenários avaliados."); ready(); snap("1-traduzir")
    clear(); p.type("/latex tabela com método, erro e tempo"); p.enter(); ready(); snap("2-latex")
    clear(); select("The results shows", "to noise."); p.js(el("reviewSelection") + ".click()")
    p.until(el("suggestionsList") + ".querySelectorAll('.card').length === 2", "sugestões"); snap("3-revisar")
    p.js(el("reviewBack") + ".click()"); select("\\begin{table}", "\\end{table}"); p.js(el("editSelection") + ".click()")
    p.type("centralize a tabela"); p.enter(); p.until("!" + el("diff") + ".hidden", "alteração"); snap("4-alterar")
    clear(); p.js("view.dispatch({selection:{anchor:0}})"); p.js(el("tools") + ".click()"); p.js(el("load") + ".click()")
    p.until(el("files") + ".querySelectorAll('input').length === 4", "arquivos")
    for pt, en in (("erro quadrático médio", "mean squared error"), ("conjunto de teste", "test set")):
        p.js(f"{el('pt')}.value={json.dumps(pt)}; {el('en')}.value={json.dumps(en)}; {el('termForm')}.requestSubmit()")
        p.until(f"{el('terms')}.textContent.includes({json.dumps(en)})", "termo")
    # A janela mais alta, como se a pessoa a esticasse, para a tela caber inteira.
    p.js(f"Object.assign({el('panel')}.style, {{top: '50px', height: '530px'}}); {el('files')}.scrollIntoView({{block: 'center'}}); document.activeElement.blur()")
    snap("5-contexto")

    html = f"""<meta charset=utf-8><style>body{{margin:0;height:280px;background:#174a35;color:#e9f5ee;font-family:'Segoe UI';display:grid;place-content:center;gap:14px;text-align:center}}
      b{{font-size:58px;line-height:1}} span{{font-size:21px;color:#b9dccb}}</style><b>PT → EN</b><span>Do português ao seu artigo<br>em inglês, no LaTeX</span>"""
    tile = c.open("data:text/html;base64," + base64.b64encode(html.encode()).decode())
    save(tile, "bloco-440x280", 440, 280)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    e2e.run(Handler, shots)
