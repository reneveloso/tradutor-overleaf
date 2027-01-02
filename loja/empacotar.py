"""Gera o pacote das lojas, o mesmo para Chrome, Edge e Firefox: python loja/empacotar.py"""
import json, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
manifest = json.loads((EXT / "manifest.json").read_text("utf-8"))
out = ROOT / "dist" / f"traduleaf-{manifest['version']}.zip"
out.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(EXT.rglob("*")):
        if f.is_file(): z.write(f, f.relative_to(EXT).as_posix())
    z.write(ROOT / "LICENSE", "LICENSE")

used = [manifest["background"]["service_worker"], *manifest["background"]["scripts"], manifest["options_ui"]["page"], *manifest["icons"].values(),
        *manifest["action"]["default_icon"].values(), *(j for c in manifest["content_scripts"] for j in c["js"])]
with zipfile.ZipFile(out) as z:
    names = set(z.namelist())
assert "manifest.json" in names and set(used) <= names, "o manifesto cita arquivos que não estão no pacote"
assert len(manifest["description"]) <= 132 and len(manifest["name"]) <= 75, "nome ou resumo longo demais"
print(f"{out.relative_to(ROOT)}: {len(names)} arquivos, {out.stat().st_size // 1024} KB")
