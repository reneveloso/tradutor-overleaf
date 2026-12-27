"""Gera os ícones: python tests/make_icons.py"""
import struct, zlib
from pathlib import Path
OUT = Path(__file__).resolve().parent.parent / "extension/icons"
BG, FG = (23, 74, 53), (233, 245, 238)


def inside(x, y):
    # quadrado arredondado com uma seta para a direita (coordenadas de 0 a 1)
    if not (0 <= x <= 1 and 0 <= y <= 1): return None
    r = .2; cx, cy = min(max(x, r), 1 - r), min(max(y, r), 1 - r)
    if (x - cx) ** 2 + (y - cy) ** 2 > r * r: return None
    shaft = .2 <= x <= .62 and abs(y - .5) <= .075
    head = .5 <= x <= .8 and abs(y - .5) <= (.8 - x) * .85
    return FG if shaft or head else BG


for n in (16, 48, 128):
    m = 16 if n == 128 else 0  # margem transparente pedida pela Chrome Web Store
    rows = b""
    for j in range(n):
        rows += b"\0"
        for i in range(n):
            s = [inside((i + (a + .5) / 4 - m) / (n - 2 * m), (j + (b + .5) / 4 - m) / (n - 2 * m)) for a in range(4) for b in range(4)]
            hit = [c for c in s if c]
            rows += bytes(sum(c[k] for c in hit) // len(hit) for k in range(3)) + bytes([255 * len(hit) // 16]) if hit else b"\0\0\0\0"
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    (OUT / f"{n}.png").write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", n, n, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))
