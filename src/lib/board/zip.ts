/** A zip file without packing, which every computer opens. Small text files do not need more. */
export function zip(files: { name: string; text: string }[], when = new Date()): Uint8Array<ArrayBuffer> {
  const encode = new TextEncoder();
  const stamp = ((when.getFullYear() - 1980) << 25) | ((when.getMonth() + 1) << 21) | (when.getDate() << 16) | (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const locals: Uint8Array[] = [];
  const entries: Uint8Array[] = [];
  let at = 0;
  for (const file of files) {
    const [name, data] = [encode.encode(file.name), encode.encode(file.text)];
    const crc = crc32(data);
    const head = (sign: number, more: number) => { const view = new DataView(new ArrayBuffer(more)); view.setUint32(0, sign, true); return view; };
    const common = (view: DataView, k: number) => { view.setUint16(k, 20, true); view.setUint16(k + 2, 0x800, true); view.setUint32(k + 6, stamp >>> 0, true); view.setUint32(k + 10, crc, true); view.setUint32(k + 14, data.length, true); view.setUint32(k + 18, data.length, true); view.setUint16(k + 22, name.length, true); };
    const local = head(0x04034b50, 30);
    common(local, 4);
    const entry = head(0x02014b50, 46);
    entry.setUint16(4, 20, true);
    common(entry, 6);
    entry.setUint32(42, at, true);
    locals.push(new Uint8Array(local.buffer), name, data);
    entries.push(new Uint8Array(entry.buffer), name);
    at += 30 + name.length + data.length;
  }
  const long = entries.reduce((sum, item) => sum + item.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, long, true);
  end.setUint32(16, at, true);
  const out = new Uint8Array(at + long + 22);
  let k = 0;
  for (const piece of [...locals, ...entries, new Uint8Array(end.buffer)]) { out.set(piece, k); k += piece.length; }
  return out;
}
export function crc32(data: Uint8Array): number {
  let crc = ~0;
  for (const byte of data) { crc ^= byte; for (let k = 0; k < 8; k += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  return ~crc >>> 0;
}
/** Text files in a zip, packed or not. */
export async function unzip(data: Uint8Array): Promise<{ name: string; text: string }[]> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("not a zip");
  const count = Math.min(200, view.getUint16(end + 10, true));
  let at = view.getUint32(end + 16, true);
  const out: { name: string; text: string }[] = [];
  for (let k = 0; k < count && at + 46 <= data.length && view.getUint32(at, true) === 0x02014b50; k += 1) {
    const [how, packed, size, name, more, note, start] = [view.getUint16(at + 10, true), view.getUint32(at + 20, true), view.getUint32(at + 24, true), view.getUint16(at + 28, true), view.getUint16(at + 30, true), view.getUint16(at + 32, true), view.getUint32(at + 42, true)];
    const label = new TextDecoder().decode(data.subarray(at + 46, at + 46 + name));
    at += 46 + name + more + note;
    if (label.endsWith("/") || size > 2e7 || start + 30 > data.length) continue;
    const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
    const raw = data.slice(from, from + packed);
    if (how === 0) out.push({ name: label, text: new TextDecoder().decode(raw) });
    else if (how === 8) {
      // Stops at a size, so that a small file cannot fill the memory.
      const reader = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      const decoder = new TextDecoder();
      let [text, total] = ["", 0];
      for (;;) { const { done, value } = await reader.read(); if (done) break; total += value.length; if (total > 2e7) throw new Error("too big"); text += decoder.decode(value, { stream: true }); }
      out.push({ name: label, text });
    }
  }
  return out;
}
