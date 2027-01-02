"""Dois sentidos, instruções, versões, ações prontas, citações e glossário entre projetos: python tests/e2e_recursos.py [pasta_para_capturas]"""
import io, json, time, zipfile
import e2e
from e2e import DOC, FAKE_MIC, PID, api_requests, el
from e2e_fluidez import check, start

BIB = """@article{silva2020, author={Silva, Jo{\\~a}o}, title={Redes neurais}, year={2020}}
@book{knuth, author={Knuth, Donald}, title={The TeXbook}, year=1984}"""
MAIN = "\\documentclass{abntex2}\n\\input{config}\n\\begin{document}\n\\include{cap}\n\\end{document}"
project = {"tese.tex": MAIN, "config.tex": "\\usepackage{booktabs}", "cap.tex": "\\chapter{Um}", "refs.bib": BIB}
downloads, broken = [], []


class Handler(e2e.Handler):
    def do_GET(self):
        if self.path != f"/project/{PID}/download/zip": return super().do_GET()
        downloads.append(time.time()); buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            for name, text in project.items(): z.writestr(name, text, zipfile.ZIP_DEFLATED)
        self.reply(200, buf.getvalue(), "application/zip")

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        api_requests.append(body)
        if broken: return self.reply(400, b'{"type":"error","error":{"type":"invalid_request_error","message":"falhou"}}', "application/json")
        user = body["messages"][0]["content"]
        part = lambda tag: user.split(f"<{tag}>\n")[1].split(f"\n</{tag}>")[0] if f"<{tag}>\n" in user else ""
        if "format" in body["output_config"]: text = json.dumps({"suggestions": []})
        elif part("passage") and "cite" in part("command"): text = part("passage") + " \\cite{silva2020}"
        elif part("passage"): text = part("passage").replace("really very ", "")
        elif "inventa" in part("command"): text = "\\cite{fantasma2099}"
        elif part("references"): text = "\\cite{silva2020}" if "Silva" in part("command") else "% NO MATCH"
        elif part("command"): text = "\\begin{table}\n\\end{table}"
        else: text = f"{'PT' if 'into Brazilian Portuguese:' in user else 'EN'}[{part('source')}]"
        text += f" v{1 + user.count('<previous_version>')}" if "<previous_version>" in user else ""
        self.send_response(200); self.send_header("Content-Type", "text/event-stream"); self.end_headers()
        try:
            self.event({"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": text}})
            self.event({"type": "message_stop"})
        except OSError: pass


def scenario(c, ext):
    opt, p = start(c, ext)
    out, inp, status = el("output") + ".value", el("input") + ".value", el("status") + ".textContent"
    user = lambda: api_requests[-1]["messages"][0]["content"]
    ready = lambda what: p.until("!" + el("insert") + ".disabled", what)
    click = lambda id: p.js(el(id) + ".click()")
    way = el("direction") + ".textContent"
    def doc(text, sel=""):
        i = text.index(sel) if sel else len(text)
        p.js(f"view.dispatch({{changes: {{from: 0, to: view.state.doc.length, insert: {json.dumps(text)}}}, selection: {{anchor: {i}, head: {i + len(sel)}}}}})")
        p.until(("!" if sel else "") + el("reviewSelection") + ".hidden", "seleção percebida")
    doc("Início. "); click("launcher"); p.until("!" + el("panel") + ".hidden", "abre")

    # ---------- dois sentidos ----------
    check("o sentido começa do português para o inglês", p.js(way).startswith("PT → EN"))
    doc("Antes.\nThe error was small.\n", "The error was small."); click("useSelection"); ready("trecho em inglês")
    check("trecho em inglês vai para o português sozinho", p.js(out) == "PT[The error was small.]" and p.js(way).startswith("EN → PT"), p.js(way))
    p.shot("en-pt"); p.enter(); p.until(DOC + " === 'Antes.\\n% The error was small.\\nPT[The error was small.]\\n'", "original comentado")
    check("depois da troca, o sentido volta ao normal", p.js(way).startswith("PT → EN"))
    doc("Antes.\nO erro foi pequeno.\n", "O erro foi pequeno."); click("useSelection"); ready("trecho em português")
    check("trecho em português continua indo para o inglês", p.js(out) == "EN[O erro foi pequeno.]")
    click("direction"); p.until(out + ".startsWith('PT[')", "sentido trocado"); click("direction"); p.until(out + ".startsWith('EN[')", "destrocado")
    check("se ele errar, um clique no sentido traduz de novo", True)
    click("clear"); doc("Início. "); click("direction"); p.js(el("input") + ".focus()")
    p.type("We did it."); ready("digitado em inglês")
    check("com o sentido trocado, o que se digita em inglês vai para o português", p.js(out) == "PT[We did it.]" and p.js(el("input") + ".lang") == "en")
    p.enter(); p.until(DOC + ".includes('PT[We did it.]')", "inserido"); p.type("Again."); ready("segundo")
    check("o sentido escolhido continua valendo", p.js(out) == "PT[Again.]")
    click("clear"); p.js(FAKE_MIC, True); click("dictate")
    check("e o ditado ouve inglês", p.js("mic.lang", True) == "en-US")
    click("clear"); click("direction"); p.key("ArrowUp", "ArrowUp", 38)
    check("recuperar um texto traz também o sentido dele", p.js(out) == "PT[Again.]" and p.js(way).startswith("EN → PT"), p.js(way))
    click("clear"); click("direction"); doc("Início. ")

    # ---------- instruções e glossário ----------
    other = "b" * 24
    opt.js("chrome.storage.local.set({'project:%s': {name: 'Artigo antigo', glossary: [{pt: 'rede', en: 'net'}, {pt: 'erro', en: 'error'}], files: []}, 'project:%s': {glossary: [], files: []}}).then(() => 1)" % (other, "c" * 24))
    click("tools"); p.until("!" + el("otherGlossary") + ".hidden", "lista de glossários")
    options = el("otherGlossary") + ".options"
    check("lista os outros projetos que têm glossário", p.js(f"[...{options}].map(o => o.textContent).join('|')").endswith("|Artigo antigo (2 termos)"), p.js(f"[...{options}].map(o => o.textContent).join('|')"))
    p.js(f"{el('pt')}.value = 'rede'; {el('en')}.value = 'network'; {el('termForm')}.requestSubmit()")
    p.js(f"{el('otherGlossary')}.value = '{other}'; {el('otherGlossary')}.dispatchEvent(new Event('change'))")
    p.until(el("terms") + ".children.length === 2", "termos copiados")
    check("copia os termos sem trocar os que já existem aqui", p.js(el("terms") + ".textContent") .count("rede → network") == 1 and "erro → error" in p.js(el("terms") + ".textContent") and "net" + "Remover" not in p.js(el("terms") + ".textContent"), p.js(el("terms") + ".textContent"))
    p.js(el("instructions") + ".focus()"); p.type("Inglês britânico; use we."); p.shot("instrucoes"); time.sleep(.8)
    click("tools"); p.js(el("input") + ".focus()"); p.type("Texto novo."); ready("com instruções")
    fixed = "\n".join(s["text"] for s in api_requests[-1]["system"])
    check("as instruções do projeto acompanham a tradução", "<author_instructions>\nInglês britânico; use we.\n</author_instructions>" in fixed)
    saved = opt.js(f"chrome.storage.local.get('project:{PID}').then(s => s['project:{PID}'])")
    check("ficam guardadas no projeto, com o nome dele", saved["instructions"] == "Inglês britânico; use we." and saved["name"] == "Overleaf falso", saved)

    # ---------- outra versão ----------
    p.js(f"{out} = 'Edited.'; {el('output')}.dispatchEvent(new Event('input'))")
    check("com a tradução pronta, aparece Outra versão", p.js(f"!{el('another')}.hidden && {el('previous')}.hidden && {el('reviewParagraph')}.hidden"))
    click("another"); p.until(out + ".endsWith('v2')", "outra versão"); ready("outra versão pronta")
    check("o pedido mostra à IA a versão recusada", "<previous_version>\nEdited.\n</previous_version>" in user())
    p.shot("outra-versao"); n = len(api_requests); click("previous")
    check("dá para voltar à anterior, sem gastar pedido", p.js(out) == "Edited." and len(api_requests) == n and p.js(el("insert") + ".disabled") is False)
    click("previous"); check("e de novo à nova", p.js(out) == "EN[Texto novo.] v2")
    click("another"); p.until(out + ".endsWith('v3')", "terceira versão"); ready("terceira")
    check("a terceira não repete nenhuma das duas", user().count("<previous_version>") == 2)
    broken.append(1); click("another"); p.until(el("status") + ".classList.contains('error')", "falha ao pedir outra versão"); broken.clear()
    check("se o pedido falhar, a versão que estava na tela continua lá", p.js(out) == "EN[Texto novo.] v3" and p.js(el("insert") + ".disabled") is False, p.js(out))
    p.type(" Mais."); p.until(el("another") + ".hidden", "some ao digitar"); ready("continuação")
    check("continuar escrevendo mantém a versão escolhida", p.js(out) == "EN[Texto novo.] v3 EN[Mais.]", p.js(out))
    p.enter(); p.until(DOC + ".includes('v3 EN[Mais.]')", "inserida")
    p.type("/tabela x"); p.enter(); ready("LaTeX"); click("another"); p.until(out + ".endsWith('v2')", "outro LaTeX"); ready("outro LaTeX pronto")
    p.enter(); p.until(DOC + ".includes('end{table} v2')", "LaTeX inserido")
    check("vale também para LaTeX", True)

    # ---------- ações prontas ----------
    p.type("meu rascunho"); ready("rascunho")
    doc("A.\nThis is a really very long text.\nB.", "This is a really very long text.")
    p.until("!" + el("shorten") + ".hidden && !" + el("formal") + ".hidden", "ações prontas"); p.shot("acoes")
    rows = lambda id: p.js(f"new Set([...{el(id)}.querySelectorAll('button')].filter(b => !b.hidden).map(b => Math.round(b.getBoundingClientRect().top))).size")
    check("os botões cabem em uma linha por fileira", (rows("selRow"), rows("voice")) == (1, 1), (rows("selRow"), rows("voice")))
    click("shorten"); p.until("!" + el("diff") + ".hidden", "comparação"); ready("encurtado")
    check("Encurtar pede a alteração do trecho e mostra o que sai", "ncurt" in user().split("<command>")[1] and p.js(el("diff") + ".querySelector('del').textContent").strip() == "really very")
    p.shot("encurtar"); click("another"); time.sleep(.1); p.until(el("diff") + ".textContent.includes('v2')", "outra versão da alteração"); ready("outra alteração")
    click("previous"); check("Outra versão e a volta também valem para alterações", "v2" not in p.js(el("diff") + ".textContent") and p.js(el("diff") + ".hidden") is False)
    p.enter(); p.until(DOC + " === 'A.\\nThis is a long text.\\nB.'", "trecho trocado")
    check("Enter troca o trecho, e o rascunho volta", p.js(inp) == "meu rascunho")
    doc("This is a really very long text.", "This is a really very long text."); click("formal"); p.until("!" + el("diff") + ".hidden", "comparação")
    check("Mais formal faz o mesmo", "formal" in user().split("<command>")[1]); click("clear"); click("clear")

    # ---------- citações ----------
    doc("Redes são boas"); p.js(el("input") + ".focus()"); n = len(api_requests)
    p.type("/latex cite o Silva sobre redes"); p.enter(); p.until(status + ".includes('.bib')", "aviso das referências")
    check("na primeira citação, avisa o que será enviado e espera", "Anthropic" in p.js(status) and len(api_requests) == n, p.js(status))
    p.enter(); ready("citação")
    check("com o aceite, as referências do .bib vão junto", "silva2020 | Silva, João | 2020 | Redes neurais" in user(), user())
    check("diz qual referência achou", "Redes neurais" in p.js(status) and "2020" in p.js(status), p.js(status))
    p.shot("citar"); p.enter(); p.until(DOC + " === 'Redes são boas \\\\cite{silva2020}'", "citação inserida"); check("a citação entra na frase", True)
    check("o aceite vale só para a empresa que foi mostrada", opt.js("chrome.storage.local.get('prefs').then(s => s.prefs.citeOk)") == "anthropic")
    p.type("/cite Fulano"); p.enter(); p.until(status + ".includes('Não achei')", "sem referência")
    check("referência inexistente: avisa e não deixa inserir", p.js(el("insert") + ".disabled") is True and p.js(out) == "")
    click("clear"); p.type("/latex cite e inventa"); p.enter(); ready("chave inventada")
    check("chave que não está no .bib é denunciada", "fantasma2099" in p.js(status) and p.js(el("status") + ".classList.contains('error')"), p.js(status)); click("clear")
    doc("Redes são boas.", "Redes são boas."); click("editSelection"); p.type("cite o Silva aqui"); p.enter(); ready("citação no trecho")
    check("também cita dentro de um trecho selecionado", "silva2020 |" in user() and "<passage>" in user()); click("clear")
    doc("%[latex] cite Silva"); p.js("view.focus()"); p.enter(); p.until(DOC + ".startsWith('%[latex] cite Silva\\n\\\\cite{silva2020}')", "citação no texto")
    check("e no comando dentro do texto", True)

    # ---------- pacotes do arquivo principal ----------
    doc("\\chapter{Um}\nTexto."); p.js(el("input") + ".focus()"); n = len(downloads)
    p.type("/tabela simples"); p.enter(); ready("tabela")
    check("num capítulo separado, o comando conhece os pacotes da tese", "abntex2" in user() and "\\usepackage{booktabs}" in user(), user())
    check("sem baixar o projeto de novo a cada pedido", len(downloads) == n, downloads); click("clear")
    doc("\\documentclass{a}\\usepackage{b}\n\\begin{document}\nx"); p.js(el("input") + ".focus()"); p.type("/tabela y"); p.enter(); ready("tabela")
    check("se o arquivo aberto tem preâmbulo, vale o dele", "\\usepackage{b}" in user() and "abntex2" not in user()); click("clear")
    del project["refs.bib"]
    p.c.call("Page.reload", p.s); time.sleep(1); p.until("!!(window.view && document.querySelector('pten-panel'))", "recarregada", 20)
    click("launcher"); p.until("!" + el("panel") + ".hidden", "abre"); time.sleep(.3)
    p.type("/cite Silva"); p.enter(); p.until(status + ".includes('.bib')", "sem .bib")
    check("projeto sem .bib: explica", "não tem" in p.js(status) and p.js(el("insert") + ".disabled") is True, p.js(status))
    check("nenhum erro de JavaScript", not c.errors, c.errors)


if __name__ == "__main__":
    if e2e.SHOTS: e2e.SHOTS.mkdir(parents=True, exist_ok=True)
    e2e.run(Handler, scenario)
