/** Reads the file the linker makes: the bytes for the board, where things are, and which line each place came from. */
export interface Linked {
  flash: Uint8Array;
  symbols: Map<string, number>;
  /** Address and line, for one source file, in order of address. */
  lines: [address: number, line: number][];
  ram: number;
  /** Where the functions of that source file begin and end. */
  own: number[];
}
const RAM_AT = 0x800000;

export function readElf(bytes: Uint8Array, source: string): Linked {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  if (u32(0) !== 0x464c457f || bytes[4] !== 1) throw new Error("not a linked program");
  const text = (at: number) => { let end = at; while (bytes[end]) end += 1; return new TextDecoder().decode(bytes.subarray(at, end)); };

  let flash = new Uint8Array(0);
  for (let k = 0; k < u16(44); k += 1) {
    const at = u32(28) + k * u16(42);
    const [kind, from, where, size] = [u32(at), u32(at + 4), u32(at + 12), u32(at + 16)];
    if (kind !== 1 || !size || where >= RAM_AT) continue;
    if (where + size > flash.length) { const more = new Uint8Array(where + size).fill(0xff); more.set(flash); flash = more; }
    flash.set(bytes.subarray(from, from + size), where);
  }

  const sections = Array.from({ length: u16(48) }, (_, k) => { const at = u32(32) + k * u16(46); return { name: u32(at), kind: u32(at + 4), address: u32(at + 12), from: u32(at + 16), size: u32(at + 20), link: u32(at + 24) }; });
  const names = sections[u16(50)].from;
  const find = (name: string) => sections.find((item) => text(names + item.name) === name);
  const ram = sections.filter((item) => item.address >= RAM_AT && item.address < RAM_AT + 0x10000).reduce((sum, item) => sum + item.size, 0);

  const symbols = new Map<string, number>();
  const functions: [from: number, to: number][] = [];
  const table = sections.find((item) => item.kind === 2);
  if (table) for (let at = table.from; at < table.from + table.size; at += 16) {
    // Those without a section are only names of things that are not there.
    if (u16(at + 14) && (bytes[at + 12] & 15) === 2 && u32(at + 8)) functions.push([u32(at + 4), u32(at + 4) + u32(at + 8)]);
    if (u16(at + 14)) symbols.set(text(sections[table.link].from + u32(at)), u32(at + 4));
  }
  const places = find(".debug_line");
  const lines = places ? readLines(bytes.subarray(places.from, places.from + places.size), source) : [];
  return { flash, symbols, ram, lines, own: functions.filter(([from, to]) => lines.some(([at]) => at >= from && at < to)).flat() };
}

/** The table of lines is itself a small program (DWARF 2 to 4) that is run to unpack it. */
function readLines(data: Uint8Array, source: string): [number, number][] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const found: [number, number][] = [];
  let at = 0;
  const u8 = () => data[at++];
  const number = () => { let [value, shift, byte] = [0, 0, 0]; do { byte = u8(); value |= (byte & 127) << shift; shift += 7; } while (byte & 128); return { value: value >>> 0, signed: byte & 64 && shift < 32 ? value | (-1 << shift) : value }; };
  const text = () => { const from = at; while (data[at]) at += 1; at += 1; return new TextDecoder().decode(data.subarray(from, at - 1)); };
  while (at + 10 < data.length) {
    const end = at + 4 + view.getUint32(at, true);
    at += 4;
    const version = view.getUint16(at, true);
    at += 2;
    if (version < 2 || version > 4) { at = end; continue; }
    const start = at + 4 + view.getUint32(at, true);
    at += 4;
    const least = u8();
    if (version >= 4) u8();
    const isStart = u8() === 1;
    const base = view.getInt8(at++);
    const range = u8();
    const special = u8();
    const sizes = Array.from({ length: special - 1 }, u8);
    while (data[at]) text();
    at += 1;
    const files: string[] = [];
    while (data[at]) { files.push(text()); number(); number(); number(); }
    at = start;
    const fresh = () => ({ address: 0, file: 1, line: 1, starts: isStart });
    let now = fresh();
    const keep = () => { if (now.starts && files[now.file - 1]?.split("/").pop() === source) found.push([now.address, now.line]); };
    while (at < end) {
      const op = u8();
      if (op >= special) {
        now.address += Math.floor((op - special) / range) * least;
        now.line += base + ((op - special) % range);
        keep();
      } else if (op === 0) {
        const size = number().value;
        const next = at + size;
        const more = u8();
        if (more === 1) now = fresh();
        else if (more === 2) now.address = view.getUint32(at, true);
        else if (more === 3) { files.push(text()); }
        at = next;
      } else if (op === 1) keep();
      else if (op === 2) now.address += number().value * least;
      else if (op === 3) now.line += number().signed;
      else if (op === 4) now.file = number().value;
      else if (op === 5) number();
      else if (op === 6) now.starts = !now.starts;
      else if (op === 8) now.address += Math.floor((255 - special) / range) * least;
      else if (op === 9) { now.address += view.getUint16(at, true); at += 2; }
      else for (let k = 0; k < (sizes[op - 1] ?? 0); k += 1) number();
    }
    at = end;
  }
  return found.sort((a, b) => a[0] - b[0]);
}
