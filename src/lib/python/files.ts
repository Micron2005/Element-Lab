import { fn, lazy, read } from "./builtins";
import { Bytes, Cls, Iter, List, type Mod, Obj, STOP, Thing, Tuple, type Value } from "./values";
import type { Vm } from "./vm";

/** Files, on the board's own memory and on a memory card in the way computers write them (FAT16 and FAT32). */
interface Seen { dir: boolean; size: number }
export interface Volume {
  stat: (path: string[]) => Seen | null;
  list: (path: string[]) => ({ name: string } & Seen)[];
  load: (path: string[]) => number[];
  save: (path: string[], data: number[]) => void;
  drop: (path: string[]) => void;
  mkdir: (path: string[]) => void;
  /** Bytes in all, and bytes left. */
  room: () => [all: number, left: number];
}
class Wrong extends Error { constructor(readonly code: number) { super(String(code)); } }
const [ENOENT, EACCES, EEXIST, ENODEV, EISDIR, ENOSPC] = [2, 13, 17, 19, 21, 28];

/** The board's own memory. It stays when the program starts over, as on a real board. */
export class Flash implements Volume {
  private readonly files = new Map<string, number[] | null>([["main.py", []]]);
  constructor(private readonly size: number, private readonly took: (seconds: number) => void) {}
  private used() { let sum = 0; for (const data of this.files.values()) sum += 4096 * (1 + Math.floor((data?.length ?? 0) / 4096)); return sum; }
  stat(path: string[]) { if (!path.length) return { dir: true, size: 0 }; const found = this.files.get(path.join("/")); return found === undefined ? null : { dir: found === null, size: found?.length ?? 0 }; }
  list(path: string[]) { const lead = path.length ? `${path.join("/")}/` : ""; return [...this.files].flatMap(([name, data]) => (name.startsWith(lead) && !name.slice(lead.length).includes("/") ? [{ name: name.slice(lead.length), dir: data === null, size: data?.length ?? 0 }] : [])); }
  load(path: string[]) { const data = this.files.get(path.join("/")); this.took(1e-3); if (!data) throw new Wrong(ENOENT); return data; }
  save(path: string[], data: number[]) {
    if (!this.stat(path.slice(0, -1))?.dir) throw new Wrong(ENOENT);
    // A block of 4096 has to be wiped before it can be written again.
    this.took(0.01 + 0.05 * Math.ceil((data.length + 1) / 4096));
    if (this.used() + data.length > this.size) throw new Wrong(ENOSPC);
    this.files.set(path.join("/"), data);
  }
  drop(path: string[]) { if (this.list(path).length) throw new Wrong(EACCES); this.took(0.01); this.files.delete(path.join("/")); }
  mkdir(path: string[]) { if (this.stat(path)) throw new Wrong(EEXIST); if (!this.stat(path.slice(0, -1))?.dir) throw new Wrong(ENOENT); this.took(0.02); this.files.set(path.join("/"), null); }
  room(): [number, number] { return [this.size, Math.max(0, this.size - this.used())]; }
}

const SECTOR = 512;
interface Place { sector: number; at: number }
interface Entry extends Seen { name: string; first: number; /** Its own line in the folder, and those of its long name before it. */ place: Place; before: Place[] }
/** Follows a card block by block, through whatever driver the program made for it. */
export class Fat implements Volume {
  private window: { n: number; d: number[] } = { n: -1, d: [] };
  private readonly fat: number;
  private readonly fats: number;
  private readonly each: number;
  private readonly root: number;
  private readonly rootSize: number;
  private readonly data: number;
  private readonly clusters: number;
  private readonly wide: boolean;
  private readonly start: number;
  private hint = 2;
  constructor(private readonly get: (n: number) => number[], private readonly put: (n: number, d: number[]) => void) {
    let from = 0;
    let b = this.look(0);
    if (b[510] !== 0x55 || b[511] !== 0xaa) throw new Wrong(ENODEV);
    if ((b[0] !== 0xeb && b[0] !== 0xe9) || this.num(b, 11, 2) !== SECTOR) { from = this.num(b, 454, 4); b = this.look(from); }
    this.each = b[13];
    if (this.num(b, 11, 2) !== SECTOR || !this.each) throw new Wrong(ENODEV);
    this.fat = from + this.num(b, 14, 2);
    this.fats = this.num(b, 22, 2) || this.num(b, 36, 4);
    this.root = this.fat + b[16] * this.fats;
    this.rootSize = Math.ceil((this.num(b, 17, 2) * 32) / SECTOR);
    this.data = this.root + this.rootSize;
    this.clusters = Math.floor(((this.num(b, 19, 2) || this.num(b, 32, 4)) - (this.data - from)) / this.each);
    if (this.clusters < 4085) throw new Wrong(ENODEV);
    this.wide = this.clusters >= 65525;
    this.start = this.wide ? this.num(b, 44, 4) : 0;
  }
  private num(d: ArrayLike<number>, at: number, bytes: number) { let sum = 0; for (let k = bytes - 1; k >= 0; k -= 1) sum = sum * 256 + d[at + k]; return sum; }
  private set(d: number[], at: number, bytes: number, v: number) { for (let k = 0; k < bytes; k += 1) d[at + k] = Math.floor(v / 256 ** k) & 255; }
  private look(n: number) { if (this.window.n !== n) this.window = { n, d: this.get(n) }; return this.window.d; }
  private keep(n: number, d: number[]) { this.put(n, d); this.window = { n, d }; }
  private next(cluster: number): number { const size = this.wide ? 4 : 2; const v = this.num(this.look(this.fat + Math.floor((cluster * size) / SECTOR)), (cluster * size) % SECTOR, size); return this.wide ? v & 0x0fffffff : v; }
  private link(cluster: number, to: number) {
    const size = this.wide ? 4 : 2;
    const n = Math.floor((cluster * size) / SECTOR);
    const d = this.look(this.fat + n).slice();
    this.set(d, (cluster * size) % SECTOR, size, to);
    this.put(this.fat + this.fats + n, d);
    this.keep(this.fat + n, d);
  }
  private get last() { return this.wide ? 0x0ffffff8 : 0xfff8; }
  private chain(first: number): number[] { const list: number[] = []; for (let c = first; c >= 2 && c < this.last && list.length <= this.clusters; c = this.next(c)) list.push(c); return list; }
  private sectors(cluster: number) { return Array.from({ length: this.each }, (_, k) => this.data + (cluster - 2) * this.each + k); }
  private *folder(first: number): Generator<number> {
    if (!first && !this.wide) { for (let k = 0; k < this.rootSize; k += 1) yield this.root + k; return; }
    for (let c = first || this.start; c >= 2 && c < this.last; c = this.next(c)) yield* this.sectors(c);
  }
  private *entries(first: number): Generator<Entry | { free: Place; end: boolean }> {
    let long: { text: string; places: Place[] } = { text: "", places: [] };
    for (const sector of this.folder(first)) for (let at = 0; at < SECTOR; at += 32) {
      const d = this.look(sector);
      const place = { sector, at };
      if (!d[at] || d[at] === 0xe5) { long = { text: "", places: [] }; yield { free: place, end: !d[at] }; continue; }
      const kind = d[at + 11];
      if (kind === 15) { let part = ""; for (const k of [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30]) { const c = this.num(d, at + k, 2); if (!c || c === 0xffff) break; part += String.fromCharCode(c); } long = { text: part + long.text, places: [...long.places, place] }; continue; }
      const { text, places } = long;
      long = { text: "", places: [] };
      if (kind & 8) continue;
      const word = (from: number, to: number, low: boolean) => { const s = String.fromCharCode(...d.slice(at + from, at + to)).trimEnd(); return low ? s.toLowerCase() : s; };
      const short = word(0, 8, Boolean(d[at + 12] & 8)) + (word(8, 11, false) ? `.${word(8, 11, Boolean(d[at + 12] & 16))}` : "");
      yield { name: text || short, dir: Boolean(kind & 16), size: this.num(d, at + 28, 4), first: this.num(d, at + 20, 2) * 65536 + this.num(d, at + 26, 2), place, before: places };
    }
  }
  private find(path: string[]): Entry | null {
    let entry: Entry = { name: "", dir: true, size: 0, first: 0, place: { sector: 0, at: 0 }, before: [] };
    for (const name of path) {
      if (!entry.dir) return null;
      let next: Entry | null = null;
      for (const item of this.entries(entry.first)) { if ("free" in item) { if (item.end) break; } else if (item.name.toLowerCase() === name.toLowerCase()) { next = item; break; } }
      if (!next) return null;
      entry = next;
    }
    return entry;
  }
  stat(path: string[]) { return this.find(path); }
  list(path: string[]) {
    const found = this.find(path);
    if (!found?.dir) throw new Wrong(ENOENT);
    const out: Entry[] = [];
    for (const item of this.entries(found.first)) { if ("free" in item) { if (item.end) break; } else if (item.name !== "." && item.name !== "..") out.push(item); }
    return out;
  }
  load(path: string[]) {
    const found = this.find(path);
    if (!found) throw new Wrong(ENOENT);
    const out: number[] = [];
    for (let c = found.first; c >= 2 && c < this.last && out.length < found.size; c = this.next(c)) for (const n of this.sectors(c)) if (out.length < found.size) for (const byte of this.look(n)) out.push(byte);
    out.length = Math.min(out.length, found.size);
    return out;
  }
  private take(count: number): number[] {
    const free: number[] = [];
    for (let k = 0; k < this.clusters && free.length < count; k += 1) { const c = 2 + ((this.hint - 2 + k) % this.clusters); if (this.next(c) === 0) free.push(c); }
    if (free.length < count) throw new Wrong(ENOSPC);
    if (free.length) this.hint = free[free.length - 1] + 1;
    free.forEach((c, k) => this.link(c, free[k + 1] ?? (this.wide ? 0x0fffffff : 0xffff)));
    return free;
  }
  private add(path: string[], kind: number): Entry {
    const name = path[path.length - 1];
    const home = this.find(path.slice(0, -1));
    if (!home?.dir) throw new Wrong(ENOENT);
    const m = /^([^.]{1,8})(?:\.([^.]{1,3}))?$/.exec(name);
    const same = (s: string) => s === s.toUpperCase() || s === s.toLowerCase();
    const plain = m !== null && !/[ +,;=[\]]/.test(name) && !/[^\x20-\x7e]/.test(name) && same(m[1]) && same(m[2] ?? "");
    let [base, tail] = plain ? [m[1], m[2] ?? ""] : [name.replace(/\.[^.]*$/, ""), /\.([^.]*)$/.exec(name)?.[1] ?? ""];
    const low = plain ? (base !== base.toUpperCase() ? 8 : 0) | (tail !== tail.toUpperCase() ? 16 : 0) : 0;
    [base, tail] = [base, tail].map((s) => s.toUpperCase().replace(/[^A-Z0-9_$%'@~!(){}^#&-]/g, "")) as [string, string];
    const lines = plain ? 1 : 1 + Math.ceil(name.length / 13);
    const taken = new Set<string>();
    let run: Place[] = [];
    for (const item of this.entries(home.first)) {
      if (!("free" in item)) { const d = this.look(item.place.sector); taken.add(String.fromCharCode(...d.slice(item.place.at, item.place.at + 11))); if (run.length < lines) run = []; continue; }
      if (run.length < lines) run.push(item.free); else if (item.end) break;
    }
    if (run.length < lines) {
      if (!home.first && !this.wide) throw new Wrong(ENOSPC);
      const [more] = this.take(1);
      const all = this.chain(home.first || this.start);
      this.link(all[all.length - 1], more);
      for (const n of this.sectors(more)) this.keep(n, Array(SECTOR).fill(0));
      return this.add(path, kind);
    }
    const eleven = (b: string) => b.slice(0, 8).padEnd(8) + tail.slice(0, 3).padEnd(3);
    let short = eleven(base);
    if (!plain) for (let k = 1; ; k += 1) { const mark = `~${k}`; short = eleven(base.slice(0, 8 - mark.length) + mark); if (!taken.has(short)) break; }
    const codes = Array.from(short, (c) => c.charCodeAt(0));
    const sum = codes.reduce((all, c) => (((all & 1) << 7) + (all >> 1) + c) & 255, 0);
    for (let k = 0; k < lines - 1; k += 1) {
      const order = lines - 1 - k;
      const line = Array(32).fill(0xff) as number[];
      line[0] = order | (k ? 0 : 0x40); line[11] = 15; line[12] = 0; line[13] = sum; line[26] = 0; line[27] = 0;
      const part = name.slice((order - 1) * 13, order * 13);
      [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30].forEach((at, i) => { if (i <= part.length) this.set(line, at, 2, i < part.length ? part.charCodeAt(i) : 0); });
      this.write(run[k], line);
    }
    const line = Array(32).fill(0) as number[];
    codes.forEach((c, k) => { line[k] = c; });
    line[11] = kind;
    line[12] = low;
    // The first of January 2026, as a card written without a clock may carry any date.
    this.set(line, 24, 2, ((2026 - 1980) << 9) | (1 << 5) | 1);
    this.write(run[lines - 1], line);
    return { name, dir: Boolean(kind & 16), size: 0, first: 0, place: run[lines - 1], before: run.slice(0, lines - 1) };
  }
  private write({ sector, at }: Place, line: number[]) { const d = this.look(sector).slice(); line.forEach((byte, k) => { d[at + k] = byte; }); this.keep(sector, d); }
  save(path: string[], data: number[]) {
    const entry = this.find(path) ?? this.add(path, 32);
    const want = Math.ceil(data.length / (SECTOR * this.each));
    const old = this.chain(entry.first);
    const mine = old.slice(0, want);
    if (want > mine.length) { const fresh = this.take(want - mine.length); if (mine.length) this.link(mine[mine.length - 1], fresh[0]); mine.push(...fresh); }
    if (old.length > want) { if (want) this.link(mine[want - 1], this.wide ? 0x0fffffff : 0xffff); for (const c of old.slice(want)) this.link(c, 0); }
    let n = 0;
    for (const c of mine) for (const sector of this.sectors(c)) { if (n * SECTOR >= data.length) break; const part = data.slice(n * SECTOR, (n + 1) * SECTOR); while (part.length < SECTOR) part.push(0); this.keep(sector, part); n += 1; }
    const line = this.look(entry.place.sector).slice(entry.place.at, entry.place.at + 32);
    this.set(line, 26, 2, (mine[0] ?? 0) & 0xffff);
    this.set(line, 20, 2, Math.floor((mine[0] ?? 0) / 65536));
    this.set(line, 28, 4, data.length);
    this.write(entry.place, line);
  }
  drop(path: string[]) {
    const found = this.find(path);
    if (!found) throw new Wrong(ENOENT);
    if (found.dir && this.list(path).length) throw new Wrong(EACCES);
    for (const c of this.chain(found.first)) this.link(c, 0);
    for (const place of [...found.before, found.place]) { const line = this.look(place.sector).slice(place.at, place.at + 32); line[0] = 0xe5; this.write(place, line); }
  }
  mkdir(path: string[]) {
    if (this.find(path)) throw new Wrong(EEXIST);
    const home = this.find(path.slice(0, -1));
    const entry = this.add(path, 16);
    const [first] = this.take(1);
    this.sectors(first).forEach((n, k) => {
      const d = Array(SECTOR).fill(0) as number[];
      if (!k) for (const [at, name, to] of [[0, ".", first], [32, "..", home?.first ?? 0]] as const) { for (let i = 0; i < 11; i += 1) d[at + i] = name.charCodeAt(i) || 32; d[at + 11] = 16; this.set(d, at + 26, 2, to & 0xffff); this.set(d, at + 20, 2, Math.floor(to / 65536)); }
      this.keep(n, d);
    });
    const line = this.look(entry.place.sector).slice(entry.place.at, entry.place.at + 32);
    this.set(line, 26, 2, first & 0xffff);
    this.set(line, 20, 2, Math.floor(first / 65536));
    this.write(entry.place, line);
  }
  room(): [number, number] { return [this.clusters * this.each * SECTOR, (this.clusters - this.hint) * this.each * SECTOR]; }
}

interface Open { volume: Volume; path: string[]; data: number[]; at: number; reads: boolean; writes: boolean; adds: boolean; text: boolean; dirty: boolean; closed: boolean }
/** open() and everything in os that has to do with files. */
export class Files {
  private readonly mounts = new Map<string, Volume>();
  private here: string[] = [];
  constructor(private readonly vm: Vm, flash: Volume) { this.mounts.set("", flash); }
  private guard<T>(f: () => T): T { try { return f(); } catch (error) { if (error instanceof Wrong) throw this.vm.error("OSError", error.code); throw error; } }
  private path(v: Value): [Volume, string[]] {
    const text = this.vm.raw(v);
    if (typeof text !== "string") throw this.vm.error("TypeError", `can't convert '${this.vm.name(text)}' object to str implicitly`);
    const parts = text.startsWith("/") ? [] : this.here.slice();
    for (const part of text.split("/")) if (part === "..") parts.pop(); else if (part && part !== ".") parts.push(part);
    const mount = this.mounts.get(parts[0] ?? "");
    return mount && parts.length ? [mount, parts.slice(1)] : [this.mounts.get("")!, parts];
  }
  open(): Value {
    const { vm } = this;
    const kinds = ["TextIOWrapper", "FileIO"].map((name) => {
      const cls = new Cls(name, [vm.kinds.object]);
      const on = (word: string, least: number, most: number, f: (file: Open, args: Value[], me: Value) => Value) => cls.d.set(word, fn(word, least + 1, most + 1, (_, [me, ...args]) => { const file = (vm.raw(me) as Thing<Open>).data; if (file.closed && word !== "close" && word !== "__exit__") throw vm.error("OSError", 22); return f(file, args, me); }, 8));
      const give = (file: Open, d: number[]) => (file.text ? new TextDecoder().decode(Uint8Array.from(d)) : new Bytes(d));
      const need = (file: Open, what: "reads" | "writes") => { if (!file[what]) throw vm.error("OSError", 9); };
      const line = (file: Open) => { need(file, "reads"); let end = file.data.indexOf(10, file.at) + 1; if (!end) end = file.data.length; const d = file.data.slice(file.at, end); file.at = end; vm.time += d.length * 1e-6; return d; };
      const flush = (file: Open) => { if (!file.dirty) return; file.dirty = false; this.guard(() => file.volume.save(file.path, file.data.slice())); };
      on("read", 0, 1, (file, [n]) => {
        need(file, "reads");
        const most = n === undefined || n === null || vm.int(n) < 0 ? Infinity : vm.int(n);
        let end = Math.min(file.data.length, file.at + most);
        // Letters of more than one byte are never cut in two.
        if (file.text) while (end < file.data.length && (file.data[end] & 0xc0) === 0x80) end += 1;
        const d = file.data.slice(file.at, end);
        file.at = end;
        vm.time += d.length * 1e-6;
        return give(file, d);
      });
      on("readinto", 1, 1, (file, [v]) => { need(file, "reads"); const into = vm.raw(v); if (!(into instanceof Bytes) || !into.mut) throw vm.error("TypeError", "object with buffer protocol required"); const d = file.data.slice(file.at, file.at + into.d.length); d.forEach((byte, k) => { into.d[k] = byte; }); file.at += d.length; return d.length; });
      on("readline", 0, 1, (file) => give(file, line(file)));
      on("readlines", 0, 0, (file) => { const all: Value[] = []; for (let d = line(file); d.length; d = line(file)) all.push(give(file, d)); return new List(all); });
      on("write", 1, 1, (file, [v]) => {
        need(file, "writes");
        const raw = vm.raw(v);
        if (typeof raw !== "string" && !(raw instanceof Bytes)) throw vm.error("TypeError", "object with buffer protocol required");
        const d = typeof raw === "string" ? [...new TextEncoder().encode(raw)] : [...raw.d];
        if (file.adds) file.at = file.data.length;
        while (file.data.length < file.at) file.data.push(0);
        d.forEach((byte, k) => { file.data[file.at + k] = byte; });
        file.at += d.length;
        file.dirty = true;
        vm.time += d.length * 1e-6;
        return typeof raw === "string" ? raw.length : d.length;
      });
      on("seek", 1, 2, (file, [to, from]) => { file.at = Math.max(0, vm.int(to) + (from === undefined ? 0 : [0, file.at, file.data.length][vm.int(from)] ?? 0)); return file.at; });
      on("tell", 0, 0, (file) => file.at);
      on("flush", 0, 0, (file) => { flush(file); return null; });
      on("close", 0, 0, (file) => { flush(file); file.closed = true; return null; });
      on("__enter__", 0, 0, (_, __, me) => me);
      on("__exit__", 0, 3, (file) => { flush(file); file.closed = true; return null; });
      on("__iter__", 0, 0, (file) => lazy(() => { const d = line(file); return d.length ? give(file, d) : STOP; }));
      return cls;
    });
    return fn("open", 1, 9, (_, args, kw) => {
      const given = read(vm, args, kw, ["file", "mode", "buffering", "encoding"]);
      const mode = given.mode === undefined ? "r" : String(vm.raw(given.mode));
      const what = /[rwax]/.exec(mode)?.[0] ?? "r";
      const [volume, path] = this.path(given.file);
      const text = !mode.includes("b");
      return this.guard(() => {
        const seen = volume.stat(path);
        if (seen?.dir) throw new Wrong(EISDIR);
        if (what === "r" && !seen) throw new Wrong(ENOENT);
        if (what === "x" && seen) throw new Wrong(EEXIST);
        const data = seen && (what === "r" || what === "a") ? volume.load(path).slice() : [];
        if (what === "w" || !seen) volume.save(path, []);
        const file: Open = { volume, path, data, at: what === "a" ? data.length : 0, reads: what === "r" || mode.includes("+"), writes: what !== "r" || mode.includes("+"), adds: what === "a", text, dirty: false, closed: false };
        return new Thing(kinds[text ? 0 : 1], file);
      });
    }, 40);
  }
  /** Puts it all into os, or into vfs, which has a part of it. */
  into(mod: Mod, all: boolean) {
    const { vm } = this;
    const VfsFat = new Cls("VfsFat", [vm.kinds.object]);
    const fat = (dev: Value) => {
      const call = (name: string, args: Value[]) => vm.call(vm.attr(dev, name), args);
      return this.guard(() => new Fat((n) => { const buf = new Bytes(Array(SECTOR).fill(0), true); if (vm.call(vm.attr(dev, "readblocks"), [n, buf])) throw new Wrong(5); return buf.d; }, (n, d) => { if (call("writeblocks", [n, new Bytes(d.slice(), true)])) throw new Wrong(5); }));
    };
    VfsFat.make = (_, [dev]) => new Thing(VfsFat, fat(dev));
    mod.d.set("VfsFat", VfsFat);
    const set = (name: string, least: number, most: number, f: (args: Value[]) => Value) => mod.d.set(name, fn(name, least, most, (_, args) => this.guard(() => f(args)), 20));
    const point = (v: Value) => { const text = String(vm.raw(v)); const name = text.replace(/^\/|\/$/g, ""); if (name.includes("/")) throw new Wrong(22); return name; };
    mod.d.set("mount", fn("mount", 2, 4, (_, [dev, where]) => {
      const raw = vm.raw(dev);
      const name = this.guard(() => point(where));
      if (this.mounts.has(name)) throw vm.error("OSError", 1);
      this.mounts.set(name, raw instanceof Thing && raw.cls === VfsFat ? (raw.data as Volume) : fat(dev instanceof Obj ? dev : raw));
      return null;
    }));
    set("umount", 1, 1, ([where]) => { const raw = vm.raw(where); const name = typeof raw === "string" ? point(raw) : [...this.mounts].find(([, v]) => raw instanceof Thing && raw.data === v)?.[0]; if (!name || !this.mounts.delete(name)) throw new Wrong(22); return null; });
    if (!all) return;
    const list = (v: Value): ({ name: string } & Seen)[] => {
      const [volume, path] = v === undefined || v === null ? this.path("") : this.path(v);
      if (!volume.stat(path)?.dir) throw new Wrong(ENOENT);
      return [...volume.list(path), ...(volume === this.mounts.get("") && !path.length ? [...this.mounts.keys()].filter(Boolean).map((name) => ({ name, dir: true, size: 0 })) : [])];
    };
    const found = (v: Value): [Volume, string[], Seen] => { const [volume, path] = this.path(v); const seen = volume.stat(path); if (!seen) throw new Wrong(ENOENT); return [volume, path, seen]; };
    set("listdir", 0, 1, ([v]) => new List(list(v).map((item) => item.name)));
    set("ilistdir", 0, 1, ([v]) => { const all = list(v); let k = 0; return new Iter(() => { const item = all[k++]; return item ? new Tuple([item.name, item.dir ? 0x4000 : 0x8000, 0, item.size]) : STOP; }); });
    set("mkdir", 1, 1, ([v]) => { const [volume, path] = this.path(v); if (volume.stat(path)) throw new Wrong(EEXIST); volume.mkdir(path); return null; });
    for (const name of ["remove", "unlink"]) set(name, 1, 1, ([v]) => { const [volume, path, seen] = found(v); if (seen.dir) throw new Wrong(EISDIR); volume.drop(path); return null; });
    set("rmdir", 1, 1, ([v]) => { const [volume, path, seen] = found(v); if (!seen.dir) throw new Wrong(20); volume.drop(path); return null; });
    set("rename", 2, 2, ([a, b]) => { const [volume, path, seen] = found(a); const [other, to] = this.path(b); if (other !== volume || seen.dir) throw new Wrong(1); const data = volume.load(path); if (volume.stat(to)) volume.drop(to); volume.save(to, data); volume.drop(path); return null; });
    set("stat", 1, 1, ([v]) => { const [, , seen] = found(v); return new Tuple([seen.dir ? 0x4000 : 0x8000, 0, 0, 0, 0, 0, seen.size, 0, 0, 0]); });
    set("statvfs", 1, 1, ([v]) => { const [volume] = this.path(v); const [size, left] = volume.room(); return new Tuple([4096, 4096, Math.floor(size / 4096), Math.floor(left / 4096), Math.floor(left / 4096), 0, 0, 0, 0, 255]); });
    set("chdir", 1, 1, ([v]) => { const [volume, path] = this.path(v); if (!volume.stat(path)?.dir) throw new Wrong(ENOENT); const name = [...this.mounts].find(([, item]) => item === volume)![0]; this.here = name ? [name, ...path] : path; return null; });
    set("getcwd", 0, 0, () => `/${this.here.join("/")}`);
    set("sync", 0, 0, () => null);
  }
}
