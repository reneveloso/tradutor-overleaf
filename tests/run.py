"""Testes unitários: python tests/run.py  (precisa só de Python e Chrome ou Edge)."""
import http.server, io, json, os, subprocess, sys, tempfile, threading, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.stdout.reconfigure(encoding="utf-8")
BROWSERS = [r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"]


def find_browser():
    for b in BROWSERS:
        if os.path.exists(b):
            return b
    sys.exit("Chrome ou Edge não encontrado")


def project_zip():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("main.tex", "\\section{Introdução}\n" + "O método proposto reduz o erro.\n" * 50, zipfile.ZIP_DEFLATED)
        z.writestr("cap/introdução.tex", "sem compressão", zipfile.ZIP_STORED)
        z.writestr("figuras/resultado.png", b"\x89PNG", zipfile.ZIP_STORED)
    return buf.getvalue()


def main():
    results, done = [], threading.Event()

    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=str(ROOT), **k)

        def log_message(self, *a):
            pass

        def do_GET(self):
            if self.path == "/fixture.zip":
                data = project_zip()
                self.send_response(200)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            else:
                super().do_GET()

        def do_POST(self):
            results.extend(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            self.send_response(204)
            self.end_headers()
            done.set()

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as prof:
        p = subprocess.Popen([find_browser(), "--headless=new", "--no-first-run", f"--user-data-dir={prof}",
                              f"http://127.0.0.1:{srv.server_port}/tests/unit.html"],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        finished = done.wait(40)
        p.terminate()
        p.wait()
    if not finished:
        sys.exit("A página de testes não respondeu")
    bad = [r for r in results if not r["ok"]]
    for r in results:
        print(("ok    " if r["ok"] else "FALHA ") + r["name"] + (" — " + r["error"] if r.get("error") else ""))
    print(f"\n{len(results) - len(bad)}/{len(results)} passaram")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
