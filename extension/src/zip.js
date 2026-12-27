// Leitor de zip mínimo, sem dependências: lê o diretório central e usa o descompressor do navegador.
(() => {
  const PTEN = (globalThis.PTEN ||= {});

  async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  PTEN.readZipText = async (buffer, wanted) => {
    const view = new DataView(buffer);
    let end = buffer.byteLength - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('A resposta não é um zip do Overleaf. Você tem acesso a esse projeto?');

    const utf8 = new TextDecoder();
    const files = [];
    let p = view.getUint32(end + 16, true);
    for (let n = view.getUint16(end + 10, true); n > 0; n--) {
      const method = view.getUint16(p + 10, true);
      const size = view.getUint32(p + 20, true);
      const nameLen = view.getUint16(p + 28, true);
      const local = view.getUint32(p + 42, true);
      const name = utf8.decode(new Uint8Array(buffer, p + 46, nameLen));
      p += 46 + nameLen + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
      if (!wanted(name)) continue;
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const raw = new Uint8Array(buffer, start, size);
      if (method !== 0 && method !== 8) throw new Error(`Compressão não suportada em ${name}`);
      files.push({ name, text: utf8.decode(method === 8 ? await inflate(raw) : raw) });
    }
    return files;
  };
})();
