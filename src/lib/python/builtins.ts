import { ELLIPSIS } from "./compile";
import { formatOf, reprOf } from "./format";
import { Arr, Bound, Builtin, Bytes, ClassM, Cls, Dict, Field, Flt, type Fn, Func, Gen, idOf, Iter, LATER, List, MISSING, Mod, Obj, Prop, PySet, Range, Static, STOP, Super, Thing, Tuple, type Value, View } from "./values";
import { Halt, type Vm } from "./vm";

/** What every program has at hand without asking for it: print, len, lists, texts and the rest. */

type Plain = (vm: Vm, args: Value[], kw: Map<string, Value>) => Value;
/** A function that takes between `least` and `most` values. */
export const fn = (name: string, least: number, most: number, f: Plain, cost = 1): Builtin => new Builtin(name, (vm, args, kw) => {
  if (args.length < least || args.length > most) throw vm.error("TypeError", least === most ? `function takes ${least} positional arguments but ${args.length} were given` : args.length < least ? `function missing ${least - args.length} required positional arguments` : `function expected at most ${most} arguments, got ${args.length}`);
  return f(vm, args, kw);
}, cost);
/** Reads arguments that may be given by place or by name. */
export function read(vm: Vm, args: Value[], kw: Map<string, Value>, names: string[], byName: string[] = []): Record<string, Value | undefined> {
  const out: Record<string, Value | undefined> = {};
  if (args.length > names.length) throw vm.error("TypeError", "extra positional arguments given");
  args.forEach((v, k) => { out[names[k]] = v; });
  for (const [name, v] of kw) { if (!names.includes(name) && !byName.includes(name)) throw vm.error("TypeError", "extra keyword arguments given"); out[name] = v; }
  return out;
}
const none = (v: Value) => v === null || v === undefined;
const text = (vm: Vm, v: Value): string => { v = vm.raw(v); if (typeof v !== "string") throw vm.error("TypeError", `can't convert '${vm.name(v)}' object to str implicitly`); return v; };
const toBytes = (vm: Vm, v: Value): number[] => { v = vm.raw(v); if (v instanceof Bytes) return v.d; if (typeof v === "string") return [...new TextEncoder().encode(v)]; throw vm.error("TypeError", "object with buffer protocol required"); };
/** The numbers of an array as they lie in memory. */
export function packed({ kind, a }: Arr): number[] {
  const size = { b: 1, B: 1, h: 2, H: 2, q: 8, Q: 8, d: 8 }[kind] ?? 4;
  return a.flatMap((v) => {
    const view = new DataView(new ArrayBuffer(8));
    if (kind === "f") view.setFloat32(0, (v as Flt).v, true);
    else if (kind === "d") view.setFloat64(0, (v as Flt).v, true);
    else view.setBigInt64(0, BigInt.asIntN(64, BigInt(v as number)), true);
    return Array.from({ length: size }, (_, k) => view.getUint8(k));
  });
}
const latin = (d: number[]) => d.map((n) => String.fromCharCode(n)).join("");
const unlatin = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

const MISTAKES: Record<string, string> = { Exception: "BaseException", SystemExit: "BaseException", KeyboardInterrupt: "BaseException", GeneratorExit: "BaseException", ArithmeticError: "Exception", OverflowError: "ArithmeticError", ZeroDivisionError: "ArithmeticError", AssertionError: "Exception", AttributeError: "Exception", EOFError: "Exception", ImportError: "Exception", LookupError: "Exception", IndexError: "LookupError", KeyError: "LookupError", MemoryError: "Exception", NameError: "Exception", OSError: "Exception", RuntimeError: "Exception", NotImplementedError: "RuntimeError", StopIteration: "Exception", StopAsyncIteration: "Exception", SyntaxError: "Exception", IndentationError: "SyntaxError", TypeError: "Exception", ValueError: "Exception", UnicodeError: "ValueError" };

function parseInteger(vm: Vm, s: string, base: number): Value {
  const bad = () => vm.error("ValueError", `invalid syntax for integer with base ${base}: ${vm.repr(s)}`);
  const m = /^\s*([+-]?)(0[xX]|0[oO]|0[bB])?([0-9a-zA-Z_]+)\s*$/.exec(s);
  if (!m) throw bad();
  const lead = { x: 16, o: 8, b: 2 }[m[2]?.[1].toLowerCase() ?? ""];
  let digits = m[3];
  if (lead && base !== 0 && base !== lead) digits = m[2].slice(1) + digits;
  const by = base === 0 ? lead ?? 10 : base;
  let out = BigInt(0);
  for (const c of digits.replace(/_/g, "")) { const n = parseInt(c, 36); if (Number.isNaN(n) || n >= by) throw bad(); out = out * BigInt(by) + BigInt(n); }
  if (m[1] === "-") out = -out;
  return Number.isSafeInteger(Number(out)) ? Number(out) : out;
}
export function toInt(vm: Vm, v: Value): Value {
  v = vm.raw(v);
  if (typeof v === "boolean") return Number(v);
  if (typeof v === "number" || typeof v === "bigint") return v;
  if (v instanceof Flt) { if (!Number.isFinite(v.v)) throw vm.error(Number.isNaN(v.v) ? "ValueError" : "OverflowError", Number.isNaN(v.v) ? "can't convert NaN to int" : "can't convert inf to int"); const n = Math.trunc(v.v); return Number.isSafeInteger(n) ? n + 0 : BigInt(n); }
  if (typeof v === "string") return parseInteger(vm, v, 10);
  if (v instanceof Bytes) return parseInteger(vm, latin(v.d), 10);
  if (v instanceof Obj) { const own = v.cls.find("__int__"); if (own instanceof Func) return vm.call(new Bound(v, own), []); }
  throw vm.error("TypeError", `can't convert ${vm.name(v)} to int`);
}
function sorted(vm: Vm, list: Value[], kw: Map<string, Value>): Value[] {
  const key = kw.get("key");
  const keyed = list.map((v) => ({ v, k: none(key) ? v : vm.call(key, [v]) }));
  vm.time += list.length * Math.log2(list.length + 2) * 3e-6 * vm.board.slow;
  keyed.sort((a, b) => (vm.truth(vm.cmp("<", b.k, a.k)) ? 1 : vm.truth(vm.cmp("<", a.k, b.k)) ? -1 : 0));
  // The other way round, those that are equal still keep their order.
  if (kw.has("reverse") && vm.truth(kw.get("reverse"))) { keyed.reverse(); let from = 0; for (let k = 1; k <= keyed.length; k += 1) if (k === keyed.length || !vm.eq(keyed[k].k, keyed[from].k)) { const run = keyed.slice(from, k).reverse(); keyed.splice(from, run.length, ...run); from = k; } }
  return keyed.map(({ v }) => v);
}
export const lazy = (next: () => Value, kind?: string) => new Iter(next, kind);

export function install(vm: Vm) {
  vm.repr = reprOf(vm);
  vm.format = formatOf(vm);
  const b = vm.builtins;
  const object = new Cls("object");
  const kinds: Record<string, Cls> = (vm.kinds = { object });
  const kind = (name: string, make?: Fn, base = object, shown = true, most = 99): Cls => { const cls = new Cls(name, [base]); cls.make = make && most < 99 ? (...given) => { if (given[1].length > most) throw vm.error("TypeError", `function expected at most ${most} arguments, got ${given[1].length}`); return make(...given); } : make; kinds[name] = cls; if (shown) b.set(name, cls); return cls; };
  b.set("object", object);
  object.make = (_, args) => { if (args.length) throw vm.error("TypeError", "function takes 0 positional arguments but 1 were given"); return new Obj(object); };
  kind("BaseException").make = undefined;
  for (const [name, base] of Object.entries(MISTAKES)) kind(name, undefined, kinds[base]);
  kinds.BaseException.d.set("__init__", fn("__init__", 1, 99, (_, [self, ...args]) => { (self as Obj).args = args; return null; }));
  for (const name of ["NoneType", "module", "generator", "bound_method", "iterator", "function", "ellipsis"]) kind(name, undefined, object, false);
  const method = (cls: Cls, name: string, least: number, most: number, f: (self: never, args: Value[], kw: Map<string, Value>) => Value, cost = 1) => cls.d.set(name, fn(name, least + 1, most + 1, (_, [self, ...args], kw) => f(vm.raw(self) as never, args, kw), cost));

  // ---- Numbers ----
  const int = kind("int", (_, args, kw) => { const { x, base } = read(vm, args, kw, ["x", "base"]); if (x === undefined) return 0; if (base === undefined) return toInt(vm, x); return parseInteger(vm, typeof x === "string" ? x : latin(toBytes(vm, x)), vm.int(base)); });
  kind("bool", (_, [v]) => (v === undefined ? false : vm.truth(v)), object, true, 1);
  kind("float", (_, args) => {
    if (args.length > 1) throw vm.error("TypeError", `function expected at most 1 arguments, got ${args.length}`);
    const v = args.length ? vm.raw(args[0]) : 0;
    if (typeof v === "string" || v instanceof Bytes) {
      const s = (typeof v === "string" ? v : latin(v.d)).trim();
      if (/^[+-]?(inf|infinity|nan)$/i.test(s)) return vm.f(/nan/i.test(s) ? NaN : s[0] === "-" ? -Infinity : Infinity);
      if (!/^[+-]?(\d[\d_]*\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) throw vm.error("ValueError", "invalid syntax for number");
      return vm.f(Number(s.replace(/_/g, "")));
    }
    if (v instanceof Obj) { const own = v.cls.find("__float__"); if (own instanceof Func) return vm.call(new Bound(v, own), []); }
    return vm.f(vm.float(v));
  });
  int.d.set("to_bytes", fn("to_bytes", 1, 4, (_, args, kw) => {
    const [self, length = kw.get("length") ?? 1, order = kw.get("byteorder") ?? "big"] = args;
    const size = vm.int(length);
    if (size < 0) throw vm.error("ValueError");
    let v = BigInt(vm.raw(self) as number);
    const least = v < BigInt(0) ? -(BigInt(1) << BigInt(size * 8 - 1 < 0 ? 0 : size * 8 - 1)) : BigInt(0);
    if (v < least || v >= BigInt(1) << BigInt(size * 8)) throw vm.error("OverflowError", "buffer too small");
    if (v < BigInt(0)) v += BigInt(1) << BigInt(size * 8);
    const d = Array.from({ length: size }, () => { const n = Number(v & BigInt(255)); v >>= BigInt(8); return n; });
    return new Bytes(order === "little" ? d : d.reverse());
  }));
  int.d.set("from_bytes", new Static(fn("from_bytes", 1, 3, (_, [data, order = "big"], kw) => {
    if (typeof data !== "string" && !(data instanceof Bytes)) throw vm.error("TypeError", "object with buffer protocol required");
    const d = toBytes(vm, data);
    const list = order === "little" ? d.slice().reverse() : d;
    let v = list.reduce((sum, n) => (sum << BigInt(8)) | BigInt(n), BigInt(0));
    if (kw.has("signed") && vm.truth(kw.get("signed")) && list.length && list[0] > 127) v -= BigInt(1) << BigInt(list.length * 8);
    return Number.isSafeInteger(Number(v)) ? Number(v) : v;
  })));

  // ---- Text ----
  const str = kind("str", (_, args, kw) => { const [v] = args; if (v === undefined) return ""; if (args.length > 1 || kw.size) { utf8(args[1] ?? kw.get("encoding")); try { return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(toBytes(vm, v))); } catch (error) { if (error instanceof TypeError) throw vm.error("UnicodeError"); throw error; } } return vm.str(v); });
  type S = (self: string, args: Value[], kw: Map<string, Value>) => Value;
  const encoding = (): never => { throw vm.error("TypeError", "string argument without an encoding"); };
  const wrongCount = (): never => { throw vm.error("TypeError", "wrong number of arguments"); };
  /** The only way of writing texts as bytes that the boards know. */
  const utf8 = (v: Value) => { if (v !== undefined && !/^(utf-?8|ascii)$/i.test(text(vm, v))) throw vm.error("LookupError", "unknown encoding"); };
  const negative = (): never => { throw vm.error("ValueError"); };
  /** Such as a UUID, which is one of a kind and a row of bytes too. */
  const insides = (v: Value) => (v instanceof Thing && v.data instanceof Bytes ? v.data : v);
  const bytes = kind("bytes", (_, args, kw) => { const v = insides(args[0]); return (v === undefined ? new Bytes([]) : typeof v === "string" && !kw.size && args.length < 2 ? encoding() : typeof v === "number" ? (args.length > 1 ? wrongCount() : v < 0 ? negative() : vm.room(v), new Bytes(new Array(v).fill(0))) : v instanceof Arr ? new Bytes(packed(v)) : new Bytes(v instanceof Bytes ? v.d.slice() : typeof v === "string" ? toBytes(vm, v) : vm.list(v).map((n) => byte(n)))); });
  const byte = (v: Value) => { const n = vm.int(v); if (n < 0 || n > 255) throw vm.error("ValueError", "bytes value out of range"); return n; };
  const bytearray = kind("bytearray", (_, args, kw) => { const v = insides(args[0]); const plain = v !== undefined && v !== null && typeof v === "object" && !(v instanceof Bytes) && !(v instanceof Arr); return new Bytes(plain ? vm.list(v).map((n) => vm.int(n) & 255) : (bytes.make!(vm, args, kw) as Bytes).d.slice(), true); });
  /** Texts and bytes know the same tricks. Bytes are worked on as text, one letter for each. */
  const both = (name: string, least: number, most: number, f: S) => {
    method(str, name, least, most, (self: string, args, kw) => f(self, args, kw));
    const back = (v: Value): Value => (typeof v === "string" ? new Bytes(unlatin(v)) : v instanceof List ? new List(v.a.map(back)) : v instanceof Tuple ? new Tuple(v.a.map(back)) : v);
    for (const cls of [bytes, bytearray]) method(cls, name, least, most, (self: Bytes, args, kw) => { if (typeof args[0] === "string" || (name === "replace" && typeof args[1] === "string")) throw vm.error("TypeError", `can't convert 'str' object to bytes implicitly`); return back(f(latin(self.d), args.map((v) => (v instanceof Bytes ? latin(v.d) : v instanceof Tuple ? new Tuple(v.a.map((item) => (item instanceof Bytes ? latin(item.d) : item))) : v)), kw)); });
  };
  const bounds = (self: string, from: Value, to: Value): [number, number] => { const at = (v: Value, other: number) => { if (none(v)) return other; const n = vm.int(v); return Math.min(self.length, Math.max(0, n < 0 ? n + self.length : n)); }; return [at(from, 0), at(to, self.length)]; };
  const seek = (name: string, last: boolean, must: boolean) => both(name, 1, 3, (self, [what, from, to]) => { const [a, z] = bounds(self, from, to); const part = self.slice(a, z); text(vm, what); if (z < a) { if (must) throw vm.error("ValueError", "substring not found"); return -1; } const k = last ? part.lastIndexOf(text(vm, what)) : part.indexOf(text(vm, what)); if (k < 0 && must) throw vm.error("ValueError", "substring not found"); return k < 0 ? -1 : k + a; });
  seek("find", false, false); seek("rfind", true, false); seek("index", false, true); seek("rindex", true, true);
  const strip = (name: string, left: boolean, right: boolean) => both(name, 0, 1, (self, [chars]) => { const set = chars === undefined ? " \t\n\r\v\f" : text(vm, chars); let [a, z] = [0, self.length]; while (left && a < z && set.includes(self[a])) a += 1; while (right && z > a && set.includes(self[z - 1])) z -= 1; return self.slice(a, z); });
  strip("strip", true, true); strip("lstrip", true, false); strip("rstrip", false, true);
  both("upper", 0, 0, (self) => self.replace(/[a-z]/g, (c) => c.toUpperCase()));
  both("lower", 0, 0, (self) => self.replace(/[A-Z]/g, (c) => c.toLowerCase()));
  both("replace", 2, 3, (self, [from, to, most]) => { const [a, z] = [text(vm, from), text(vm, to)]; let left = none(most) ? -1 : vm.int(most); if (left < 0 && a) return self.split(a).join(z); if (left < 0) left = self.length + 1; let out = ""; let at = 0; while (left > 0) { const k = self.indexOf(a, at); if (k < 0) break; out += self.slice(at, k) + z; at = k + Math.max(1, a.length); if (!a.length) out += self.slice(k, at); left -= 1; if (!a.length && at > self.length) break; } return out + self.slice(at); });
  both("startswith", 1, 2, (self, [what, from]) => { const part = self.slice(bounds(self, from, null)[0]); return (what instanceof Tuple ? what.a : [what]).some((v) => part.startsWith(text(vm, v))); });
  both("endswith", 1, 1, (self, [what]) => (what instanceof Tuple ? what.a : [what]).some((v) => self.endsWith(text(vm, v))));
  both("count", 1, 3, (self, [what, from, to]) => { const [a, z] = bounds(self, from, to); const w = text(vm, what); return w ? self.slice(a, z).split(w).length - 1 : z - a + 1; });
  const split = (self: string, sep: Value, most: Value): string[] => {
    let left = none(most) ? -1 : vm.int(most);
    if (none(sep)) { const out: string[] = []; let rest = self.replace(/^\s+/, ""); while (rest) { if (left === 0) { out.push(rest); break; } const m = /\s+/.exec(rest); if (!m) { out.push(rest); break; } out.push(rest.slice(0, m.index)); rest = rest.slice(m.index + m[0].length); left -= 1; } return out; }
    const by = text(vm, sep);
    if (!by) throw vm.error("ValueError", "empty separator");
    const all = self.split(by);
    return left < 0 || all.length <= left + 1 ? all : [...all.slice(0, left), all.slice(left).join(by)];
  };
  both("split", 0, 2, (self, [sep, most], kw) => new List(split(self, sep ?? kw.get("sep"), most ?? kw.get("maxsplit"))));
  both("rsplit", 0, 2, (self, [sep, most]) => { const all = split(self, sep, null); const n = none(most) ? -1 : vm.int(most); if (n >= 0 && none(sep)) throw vm.error("NotImplementedError", "rsplit(None,n)"); if (n < 0 || all.length <= n + 1) return new List(all); return new List([all.slice(0, all.length - n).join(text(vm, sep)), ...all.slice(all.length - n)]); });
  both("splitlines", 0, 1, (self, [keep]) => { const out = self.match(/[^\n\r]*(?:\r\n|\n|\r)|[^\n\r]+$/g) ?? []; return new List(keep !== undefined && vm.truth(keep) ? out : out.map((line) => line.replace(/[\r\n]+$/, ""))); });
  both("partition", 1, 1, (self, [sep]) => { const by = text(vm, sep); if (!by) throw vm.error("ValueError", "empty separator"); const k = self.indexOf(by); return new Tuple(k < 0 ? [self, "", ""] : [self.slice(0, k), by, self.slice(k + by.length)]); });
  both("rpartition", 1, 1, (self, [sep]) => { const by = text(vm, sep); if (!by) throw vm.error("ValueError", "empty separator"); const k = self.lastIndexOf(by); return new Tuple(k < 0 ? ["", "", self] : [self.slice(0, k), by, self.slice(k + by.length)]); });
  both("center", 1, 1, (self, [width]) => { const room = Math.max(0, vm.int(width) - self.length); return " ".repeat(Math.floor(room / 2)) + self + " ".repeat(Math.ceil(room / 2)); });
  for (const [name, test] of [["isspace", /^\s+$/], ["isalpha", /^[A-Za-z]+$/], ["isdigit", /^[0-9]+$/]] as const) both(name, 0, 0, (self) => test.test(self));
  both("isupper", 0, 0, (self) => /[A-Z]/.test(self) && !/[a-z]/.test(self));
  both("islower", 0, 0, (self) => /[a-z]/.test(self) && !/[A-Z]/.test(self));
  method(str, "join", 1, 1, (self: string, [list]) => { const all = vm.list(list); for (const v of all) if (typeof vm.raw(v) !== "string") throw vm.error("TypeError", "join expects a list of str/bytes objects consistent with self object"); return all.map((v) => vm.raw(v)).join(self); }, 4);
  const wrongJoin = (): never => { throw vm.error("TypeError", "join expects a list of str/bytes objects consistent with self object"); };
  for (const cls of [bytes, bytearray]) method(cls, "join", 1, 1, (self: Bytes, [list]) => new Bytes(vm.list(list).flatMap((v, k) => [...(k ? self.d : []), ...(v instanceof Bytes ? v.d : wrongJoin())])));
  method(str, "encode", 0, 2, (self: string, [how]) => { utf8(how); return new Bytes(toBytes(vm, self)); });
  method(str, "format", 0, 99, (self: string, args, kw) => {
    let auto = 0;
    let by: "place" | "order" | null = null;
    const fill = (s: string): string => {
      let out = "";
      for (let at = 0; at < s.length; at += 1) {
        const c = s[at];
        if (c === "}") { if (s[at + 1] !== "}") throw vm.error("ValueError", "single '}' encountered in format string"); out += "}"; at += 1; continue; }
        if (c !== "{") { out += c; continue; }
        if (s[at + 1] === "{") { out += "{"; at += 1; continue; }
        let deep = 1;
        let end = at + 1;
        for (; end < s.length && deep; end += 1) deep += s[end] === "{" ? 1 : s[end] === "}" ? -1 : 0;
        if (deep) throw vm.error("ValueError", "unmatched '{' in format");
        const [, path, conv, spec] = /^([^!:]*)(?:!([rs]))?(?::([\s\S]*))?$/.exec(s.slice(at + 1, end - 1)) ?? [];
        if (path === undefined) { const odd = /^[^!:]*!([^:])/.exec(s.slice(at + 1, end - 1))?.[1]; throw vm.error("ValueError", odd ? `unknown conversion specifier ${odd}` : "bad conversion specifier"); }
        const [first, ...rest] = path.match(/^[^.[]*|\.[^.[]+|\[[^\]]+\]/g) ?? [""];
        if (first === "" || /^\d+$/.test(first)) {
          const how = first ? "place" : "order";
          if (by && by !== how) throw vm.error("ValueError", first ? "can't switch from automatic field numbering to manual field specification" : "can't switch from manual field specification to automatic field numbering");
          by = how;
        }
        const v = first === "" ? args[auto++] : /^\d+$/.test(first) ? args[Number(first)] : kw.get(first);
        if (v === undefined) throw first && !/^\d+$/.test(first) ? vm.error("KeyError", first) : vm.error("IndexError", "tuple index out of range");
        if (rest.length) throw vm.error("NotImplementedError", "attributes not supported");
        out += vm.format(conv === "r" ? vm.repr(v) : conv === "s" ? vm.str(v) : v, spec ? fill(spec) : "");
        at = end - 1;
      }
      return out;
    };
    return fill(self);
  }, 20);
  for (const cls of [bytes, bytearray]) method(cls, "decode", 0, 2, (self: Bytes, [how]) => { utf8(how); try { return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(self.d)); } catch { throw vm.error("UnicodeError"); } });
  for (const cls of [bytes, bytearray]) { method(cls, "hex", 0, 1, (self: Bytes, [sep]) => self.d.map((n) => n.toString(16).padStart(2, "0")).join(none(sep) ? "" : text(vm, sep))); cls.d.set("fromhex", new Static(fn("fromhex", 1, 1, (_, [s]) => new Bytes((text(vm, s).replace(/\s/g, "").match(/../g) ?? []).map((v) => parseInt(v, 16)), cls === bytearray)))); }
  method(bytearray, "append", 1, 1, (self: Bytes, [v]) => { self.d.push(vm.int(v) & 255); return null; });
  method(bytearray, "extend", 1, 1, (self: Bytes, [v]) => { self.d.push(...(v instanceof Bytes || typeof v === "string" ? toBytes(vm, v) : vm.list(v).map((n) => vm.int(n) & 255))); return null; });
  kind("memoryview", (_, [v]) => { v = vm.raw(v); if (v instanceof Bytes) return new View(v.d, 0, v.d.length, v.mut); throw vm.error("TypeError", "object with buffer protocol required"); }, object, true, 1);

  // ---- Lists ----
  const list = kind("list", (_, [v]) => new List(v === undefined ? [] : vm.list(v)), object, true, 1);
  type L = List;
  method(list, "append", 1, 1, (self: L, [v]) => { self.a.push(v); if ((self.a.length & 1023) === 0) vm.room(self.a.length * 4); return null; });
  method(list, "extend", 1, 1, (self: L, [v]) => { self.a.push(...vm.list(v)); return null; });
  method(list, "insert", 2, 2, (self: L, [k, v]) => { const n = vm.int(k); self.a.splice(n < 0 ? Math.max(0, n + self.a.length) : n, 0, v); return null; });
  method(list, "pop", 0, 1, (self: L, [k]) => { if (!self.a.length) throw vm.error("IndexError", "pop from empty list"); const n = k === undefined ? self.a.length - 1 : vm.int(k) < 0 ? vm.int(k) + self.a.length : vm.int(k); if (n < 0 || n >= self.a.length) throw vm.error("IndexError", "list index out of range"); return self.a.splice(n, 1)[0]; });
  method(list, "remove", 1, 1, (self: L, [v]) => { const k = self.a.findIndex((item) => vm.eq(item, v)); if (k < 0) throw vm.error("ValueError", "object not in sequence"); self.a.splice(k, 1); return null; });
  method(list, "clear", 0, 0, (self: L) => { self.a.length = 0; return null; });
  method(list, "copy", 0, 0, (self: L) => new List(self.a.slice()));
  method(list, "reverse", 0, 0, (self: L) => { self.a.reverse(); return null; });
  method(list, "sort", 0, 0, (self: L, _, kw) => { self.a = sorted(vm, self.a, kw); return null; });
  const tuple = kind("tuple", (_, [v]) => (v instanceof Tuple && !v.names ? v : new Tuple(v === undefined ? [] : vm.list(v))), object, true, 1);
  for (const cls of [list, tuple]) {
    method(cls, "index", 1, 3, (self: L | Tuple, [v, from, to]) => { const [a, z] = [none(from) ? 0 : vm.int(from), none(to) ? self.a.length : vm.int(to)]; const k = self.a.findIndex((item, n) => n >= (a < 0 ? a + self.a.length : a) && n < (z < 0 ? z + self.a.length : z) && vm.eq(item, v)); if (k < 0) throw vm.error("ValueError", "object not in sequence"); return k; });
    method(cls, "count", 1, 1, (self: L | Tuple, [v]) => self.a.filter((item) => vm.eq(item, v)).length);
  }

  // ---- Dicts and sets ----
  const fill = (d: Dict, args: Value[], kw: Map<string, Value>) => {
    const from = vm.raw(args[0]);
    if (from instanceof Dict) for (const [k, v] of from.pairs()) d.set(k, v);
    else if (from !== undefined) for (const pair of vm.list(from)) { const [k, v, ...more] = vm.list(pair); if (v === undefined || more.length) throw vm.error("ValueError", "dict update sequence has wrong length"); d.set(k, v); }
    for (const [k, v] of kw) d.set(k, v);
    return d;
  };
  const dict = kind("dict", (_, args, kw) => fill(new Dict(vm), args, kw), object, true, 1);
  const view = (name: string, all: (d: Dict) => Value[]) => method(dict, name, 0, 0, (self: Dict) => {
    const thing = new Thing(views, () => all(self));
    (thing as { shown?: string }).shown = `dict_${name}`;
    return thing;
  });
  const views = kind("dict_view", undefined, object, false);
  views.d.set("__iter__", fn("__iter__", 1, 1, (_, [self]) => vm.iter(new List((self as Thing<() => Value[]>).data()))));
  views.d.set("__repr__", fn("__repr__", 1, 1, (_, [self]) => `${(self as { shown?: string }).shown}(${vm.repr(new List((self as Thing<() => Value[]>).data()))})`));
  view("keys", (d) => d.pairs().map(([k]) => k)); view("values", (d) => d.pairs().map(([, v]) => v)); view("items", (d) => d.pairs().map((pair) => new Tuple(pair)));
  method(dict, "get", 1, 2, (self: Dict, [k, other]) => { vm.key(k); const v = self.get(k); return v === undefined ? other ?? null : v; });
  method(dict, "setdefault", 1, 2, (self: Dict, [k, other]) => { if (!self.has(k)) self.set(k, other ?? null); return self.get(k); });
  method(dict, "pop", 1, 2, (self: Dict, [k, other]) => { vm.key(k); const v = self.get(k); if (v === undefined) { if (other === undefined) throw vm.error("KeyError", k); return other; } self.delete(k); return v; });
  method(dict, "popitem", 0, 0, (self: Dict) => { const all = self.pairs(); const one = self.cls ? all.pop() : all[0]; if (!one) throw vm.error("KeyError", "popitem(): dictionary is empty"); self.delete(one[0], true); return new Tuple(one); });
  method(dict, "update", 0, 1, (self: Dict, args, kw) => { fill(self, args, kw); return null; });
  method(dict, "clear", 0, 0, (self: Dict) => { self.clear(); return null; });
  method(dict, "copy", 0, 0, (self: Dict) => self.copy());
  dict.d.set("fromkeys", new Static(fn("fromkeys", 1, 2, (_, [keys, v]) => { const d = new Dict(vm, undefined, vm.size(keys) ?? 0); for (const k of vm.list(keys)) d.set(k, v ?? null); return d; })));
  const set = kind("set", (_, [v]) => new PySet(vm, v === undefined ? [] : vm.list(v)), object, true, 1);
  const frozen = kind("frozenset", (_, [v]) => new PySet(vm, v === undefined ? [] : vm.list(v), true), object, true, 1);
  for (const cls of [set, frozen]) {
    for (const [name, op] of [["union", "|"], ["intersection", "&"], ["difference", "-"], ["symmetric_difference", "^"]] as const) method(cls, name, name === "difference" ? 0 : 1, name === "difference" ? 9 : 1, (self: PySet, args) => args.reduce((a: Value, v) => name === "union" && !(v instanceof PySet) ? vm.list(v).reduce((out: PySet, item) => { out.add(item); return out; }, a as PySet) : vm.bin(op, a, v instanceof PySet ? v : new PySet(vm, vm.list(v))), self.copy()));
    method(cls, "issubset", 1, 1, (self: PySet, [v]) => { const other = new PySet(vm, vm.list(v)); return self.list().every((item) => other.has(item)); });
    method(cls, "issuperset", 1, 1, (self: PySet, [v]) => vm.list(v).every((item) => self.has(item)));
    method(cls, "isdisjoint", 1, 1, (self: PySet, [v]) => !vm.list(v).some((item) => self.has(item)));
    method(cls, "copy", 0, 0, (self: PySet) => self.copy());
  }
  method(set, "add", 1, 1, (self: PySet, [v]) => { self.add(v); return null; });
  method(set, "discard", 1, 1, (self: PySet, [v]) => { self.delete(v); return null; });
  method(set, "remove", 1, 1, (self: PySet, [v]) => { if (!self.delete(v)) throw vm.error("KeyError", v); return null; });
  method(set, "pop", 0, 0, (self: PySet) => { const [v] = self.list(); if (v === undefined) throw vm.error("KeyError", "pop from an empty set"); self.delete(v); return v; });
  method(set, "clear", 0, 0, (self: PySet) => { self.clear(); return null; });
  method(set, "update", 0, 9, (self: PySet, args) => { args.forEach((v) => vm.list(v).forEach((item) => self.add(item))); return null; });
  for (const [name, keep] of [["intersection_update", true], ["difference_update", false]] as const) method(set, name, 1, 1, (self: PySet, [v]) => { const all = vm.list(v); if (keep) { if (v !== self) self.become(new PySet(vm, all.filter((item) => self.has(item)))); } else all.forEach((item) => self.delete(item)); return null; });
  kind("range", (_, args) => {
    if (!args.length || args.length > 3) throw vm.error("TypeError", args.length ? `function expected at most 3 arguments, got ${args.length}` : "function missing 1 required positional arguments");
    for (const v of args) if (v instanceof Flt || typeof vm.raw(v) === "string") throw vm.error("TypeError", `can't convert ${vm.name(v)} to int`);
    const n = args.map((v) => vm.int(v));
    if (n[2] === 0) throw vm.error("ValueError", "zero step");
    return n.length === 1 ? new Range(0, n[0], 1) : new Range(n[0], n[1], n[2] ?? 1);
  });
  kind("slice");

  // ---- Classes and functions ----
  kind("type", (_, args) => {
    if (args.length === 1) return vm.type(args[0]);
    if (args.length !== 3) throw vm.error("TypeError", "type takes 1 or 3 arguments");
    if (!(args[1] instanceof Tuple) || !(args[2] instanceof Dict)) throw vm.error("TypeError");
    const cls = new Cls(text(vm, args[0]), (args[1] as Tuple).a.length ? ((args[1] as Tuple).a as Cls[]) : [object], false);
    for (const [k, v] of (args[2] as Dict).pairs()) cls.d.set(String(k), v);
    return cls;
  });
  kind("property", (_, [get = null, setter = null]) => new Prop(get, setter));
  kinds.property.d.set("setter", fn("setter", 2, 2, (_, [self, f]) => new Prop((self as Prop).get, f)));
  kinds.property.d.set("getter", fn("getter", 2, 2, (_, [self, f]) => new Prop(f, (self as Prop).set)));
  const wasType = vm.type.bind(vm);
  vm.type = (v) => (v instanceof Prop ? kinds.property : wasType(v));
  kind("staticmethod", (_, [f]) => new Static(f));
  kind("classmethod", (_, [f]) => new ClassM(f));
  kind("super", (_, args) => {
    if (args.length === 2) return new Super(args[0] as Cls, args[1]);
    for (let k = vm.frames.length - 1; k >= 0; k -= 1) {
      const frame = vm.frames[k];
      if (!frame.fn?.owner) continue;
      const captured = frame.code.fills.find(([local]) => local === 0);
      return new Super(frame.fn.owner, captured ? frame.cells[captured[1]].v : frame.locals[0]);
    }
    throw vm.error("TypeError", "super() without arguments");
  });
  const { generator } = kinds;
  generator.d.set("send", fn("send", 2, 2, (_, [self, v]) => { if ((self as Gen).state === "done") throw vm.error("StopIteration"); return vm.resume(self as Gen, v, "next"); }));
  generator.d.set("__next__", fn("__next__", 1, 1, (_, [self]) => { if ((self as Gen).state === "done") throw vm.error("StopIteration"); return vm.resume(self as Gen, null, "next"); }));
  generator.d.set("throw", fn("throw", 2, 4, (_, [self, kindOf, value]) => { const error = value instanceof Obj ? value : kindOf instanceof Cls ? vm.call(kindOf, value === undefined || value === null ? [] : [value]) : kindOf; (error as Obj).trace = []; return vm.hurt(self as Gen, error as Obj); }));
  generator.d.set("close", fn("close", 1, 1, (_, [self]) => {
    const gen = self as Gen;
    if (gen.state !== "waiting") { gen.state = "done"; return null; }
    try { vm.call(new Builtin("close", () => vm.hurt(gen, vm.error("GeneratorExit").value)), []); } catch (error) {
      const value = (error as { value?: Obj }).value;
      if (!value || !["GeneratorExit", "StopIteration"].includes(value.cls.name)) throw error;
      return null;
    }
    throw vm.error("RuntimeError", "generator ignored GeneratorExit");
  }));
  kinds.iterator.d.set("__next__", fn("__next__", 1, 1, (_, [self]) => { const v = (self as Iter).next(); if (v === STOP) throw vm.error("StopIteration"); return v; }));

  // ---- Functions ----
  const add = (name: string, least: number, most: number, f: Plain, cost = 1) => b.set(name, fn(name, least, most, f, cost));
  b.set("__build_class__", null);
  b.set("Ellipsis", ELLIPSIS);
  b.set("NotImplemented", new Obj(new Cls("NotImplementedType")));
  add("print", 0, 99, (_, args, kw) => {
    for (const name of kw.keys()) if (!["sep", "end", "file"].includes(name)) throw vm.error("TypeError", "extra keyword arguments given");
    const word = (name: string, other: string) => { const v = kw.get(name); return none(v) ? other : text(vm, v); };
    const out = args.map((v) => vm.str(v)).join(word("sep", " ")) + word("end", "\n");
    vm.time += (30 + out.length * 1.5) * 1e-6;
    const file = kw.get("file");
    if (file instanceof Thing || file instanceof Obj) return vm.call(vm.attr(file, "write"), [out]);
    vm.board.say(out);
    return null;
  });
  add("len", 1, 1, (_, [v]) => {
    if (v instanceof Obj) { const own = v.cls.find("__len__"); if (own instanceof Func) return vm.begin(own, [v], new Map()); }
    if (v instanceof Thing) { const own = v.cls.find("__len__"); if (own instanceof Builtin) return own.fn(vm, [v], new Map()); if (typeof v.data === "function") return (v.data as () => Value[])().length; }
    const size = vm.size(v);
    if (size === null) throw vm.error("TypeError", `object of type '${vm.name(v)}' has no len()`);
    return size;
  });
  add("abs", 1, 1, (_, [v]) => { if (v instanceof Obj) { const own = v.cls.find("__abs__"); if (own instanceof Func) return vm.begin(own, [v], new Map()); } if (!vm.isNum(v)) throw vm.error("TypeError", `unsupported type for __abs__: '${vm.name(v)}'`); return v instanceof Flt ? new Flt(Math.abs(v.v)) : vm.truth(vm.cmp("<", v, 0)) ? vm.un("-", v) : vm.un("+", v); });
  const best = (name: string, op: string) => add(name, 1, 99, (_, args, kw) => {
    const all = args.length === 1 ? vm.list(args[0]) : args;
    if (!all.length) { if (kw.has("default")) return kw.get("default"); throw vm.error("ValueError", "arg is an empty sequence"); }
    const key = kw.get("key");
    const keyed = all.map((v) => ({ v, k: none(key) ? v : vm.call(key, [v]) }));
    return keyed.reduce((a, v) => (vm.truth(vm.cmp(op, v.k, a.k)) ? v : a)).v;
  });
  best("min", "<"); best("max", ">");
  add("sum", 1, 2, (_, [all, from = 0]) => vm.list(all).reduce((a, v) => vm.bin("+", a, v), from));
  add("round", 1, 2, (_, [v, digits]) => {
    if (digits === null) throw vm.error("TypeError", "can't convert NoneType to int");
    if (!vm.isNum(v)) throw vm.error("TypeError", `can't convert ${vm.name(v)} to float`);
    if (!(v instanceof Flt)) { if (none(digits) || vm.int(digits) >= 0) return toInt(vm, v); const by = 10 ** -vm.int(digits); return even(vm.num(v) / by) * by; }
    if (none(digits)) return toInt(vm, vm.f(even(v.v)));
    const by = 10 ** vm.int(digits);
    return vm.f(even(v.v * by) / by);
  });
  add("pow", 2, 3, (_, [x, y, mod]) => { if (none(mod)) return vm.bin("**", x, y); let [r, base, p] = [BigInt(1), BigInt(vm.int(x)), BigInt(vm.int(y))]; const m = BigInt(vm.int(mod)); if (m === BigInt(0)) throw vm.error("ZeroDivisionError", "divide by zero"); if (p < BigInt(0)) return 0; base %= m; while (p > BigInt(0)) { if (p & BigInt(1)) r = (r * base) % m; base = (base * base) % m; p >>= BigInt(1); } return Number(r); });
  add("divmod", 2, 2, (_, [x, y]) => new Tuple([vm.bin("//", x, y), vm.bin("%", x, y)]));
  for (const [name, base, lead] of [["hex", 16, "0x"], ["oct", 8, "0o"], ["bin", 2, "0b"]] as const) add(name, 1, 1, (_, [v]) => { const n = BigInt(vm.int(v)); return `${n < BigInt(0) ? "-" : ""}${lead}${(n < BigInt(0) ? -n : n).toString(base)}`; });
  add("chr", 1, 1, (_, [v]) => { const n = vm.int(v); if (n < 0 || n > 0x10ffff) throw vm.error("ValueError", "char not in range(0x110000)"); return String.fromCodePoint(n); });
  add("ord", 1, 1, (_, [v]) => { const all = v instanceof Bytes ? v.d : Array.from(text(vm, v)); if (all.length !== 1) throw vm.error("TypeError", `ord() expected a character, but string of length ${all.length} found`); return typeof all[0] === "number" ? all[0] : (all[0] as string).codePointAt(0)!; });
  add("repr", 1, 1, (_, [v]) => vm.repr(v));
  add("format", 1, 2, (_, [v, spec = ""]) => vm.format(v, text(vm, spec)));
  add("id", 1, 1, (_, [v]) => (typeof v === "object" && v ? idOf(v) : typeof v === "number" ? v * 2 + 1 : 0));
  add("hash", 1, 1, (_, [v]) => { const own = v instanceof Obj ? v.cls.find("__hash__") : undefined; if (own instanceof Func) return vm.call(new Bound(v, own), []); vm.key(v); return vm.hash(v) | 0; });
  add("callable", 1, 1, (_, [v]) => v instanceof Func || v instanceof Builtin || v instanceof Bound || v instanceof Cls || (v instanceof Obj && v.cls.find("__call__") !== undefined) || (v instanceof Thing && v.cls.find("__call__") !== undefined));
  const fits = (test: (cls: Cls) => boolean) => (what: Value): boolean => (what instanceof Tuple ? what.a.some((item) => fits(test)(item)) : what instanceof Cls ? test(what) : (() => { throw vm.error("TypeError", "issubclass() arg 2 must be a class or a tuple of classes"); })());
  add("isinstance", 2, 2, (_, [v, what]) => fits((cls) => vm.type(v).is(cls))(what));
  add("issubclass", 2, 2, (_, [v, what]) => { if (!(v instanceof Cls)) throw vm.error("TypeError", "issubclass() arg 1 must be a class"); return fits((cls) => v.is(cls))(what); });
  add("getattr", 2, 3, (_, [v, name, other]) => { const found = vm.find(v, text(vm, name)); return found !== MISSING ? found : other !== undefined ? other : vm.attr(v, text(vm, name)); });
  add("hasattr", 2, 2, (_, [v, name]) => vm.find(v, text(vm, name)) !== MISSING);
  add("setattr", 3, 3, (_, [v, name, value]) => { vm.setAttr(v, text(vm, name), value); return null; });
  add("delattr", 2, 2, (_, [v, name]) => { if (!(v instanceof Obj) || !v.d.delete(text(vm, name))) throw vm.error("AttributeError", `'${vm.name(v)}' object has no attribute '${String(name)}'`); return null; });
  add("iter", 1, 1, (_, [v]) => vm.iter(v), 3);
  add("next", 1, 2, (_, [it, other]) => {
    if (other === undefined && it instanceof Gen && it.state !== "done") return vm.resume(it, null, "next");
    if (!(it instanceof Iter) && !(it instanceof Gen) && vm.find(it, "__next__") === MISSING) throw vm.error("TypeError", `'${vm.name(it)}' object isn't an iterator`);
    const v = vm.next(it);
    if (v !== STOP) return v;
    if (other === undefined) throw vm.error("StopIteration");
    return other;
  });
  const make = (name: string, f: Fn) => kind(name, f);
  make("enumerate", (_, args, kw) => { const { iterable, start } = read(vm, args, kw, ["iterable", "start"]); const it = vm.iter(iterable); let k = start === undefined ? 0 : vm.int(start); return lazy(() => { const v = vm.next(it); return v === STOP ? STOP : new Tuple([k++, v]); }, "enumerate"); });
  make("zip", (_, args) => { const all = args.map((v) => vm.iter(v)); return lazy(() => { if (!all.length) return STOP; const out: Value[] = []; for (const it of all) { const v = vm.next(it); if (v === STOP) return STOP; out.push(v); } return new Tuple(out); }, "zip"); });
  make("map", (_, [f, ...args]) => { if (!args.length) throw vm.error("TypeError", "function missing required positional arguments"); const all = args.map((v) => vm.iter(v)); return lazy(() => { const out: Value[] = []; for (const it of all) { const v = vm.next(it); if (v === STOP) return STOP; out.push(v); } return vm.call(f, out); }, "map"); });
  make("filter", (_, [f, v, ...more]) => { if (v === undefined || more.length) throw vm.error("TypeError", `function takes 2 positional arguments but ${v === undefined ? 1 : more.length + 2} were given`); const it = vm.iter(v); return lazy(() => { for (;;) { const item = vm.next(it); if (item === STOP || vm.truth(f === null ? item : vm.call(f, [item]))) return item; } }, "filter"); });
  make("reversed", (_, [v, ...more]) => { if (v === undefined || more.length) throw vm.error("TypeError", `function takes 1 positional arguments but ${v === undefined ? 0 : more.length + 1} were given`); if (v instanceof Obj) { const own = v.cls.find("__reversed__"); if (own instanceof Func) return vm.call(new Bound(v, own), []); } if (vm.size(v) === null) throw vm.error("TypeError", `object of type '${vm.name(v)}' has no len()`); if (v instanceof PySet) throw vm.error("TypeError", `'${vm.name(v)}' object isn't reversible`); let k = vm.size(v)! - 1; return lazy(() => (k < 0 ? STOP : vm.item(v, k--)), "reversed"); });
  add("sorted", 1, 1, (_, [v], kw) => new List(sorted(vm, vm.list(v), kw)));
  add("any", 1, 1, (_, [v]) => { const it = vm.iter(v); for (let item = vm.next(it); item !== STOP; item = vm.next(it)) if (vm.truth(item)) return true; return false; });
  add("all", 1, 1, (_, [v]) => { const it = vm.iter(v); for (let item = vm.next(it); item !== STOP; item = vm.next(it)) if (!vm.truth(item)) return false; return true; });
  add("globals", 0, 0, () => { const d = new Dict(vm); const at = vm.frames[vm.frames.length - 1]; for (const [k, v] of at.globals) d.set(k, v); return d; });
  add("locals", 0, 0, () => { const d = new Dict(vm); const at = vm.frames[vm.frames.length - 1]; for (const [k, v] of at.names) d.set(k, v); return d; });
  add("dir", 0, 1, (_, [v]) => new List(v === undefined ? [...vm.globals.keys()] : v instanceof Mod ? [...v.d.keys()] : [...new Set([...(v instanceof Obj ? v.d.keys() : []), ...(v instanceof Cls ? v : vm.type(v)).mro.flatMap((cls) => [...cls.d.keys()])])].sort()));
  add("__import__", 1, 5, (_, [name]) => vm.import(text(vm, name)));
  add("exit", 0, 1, () => { throw new Halt("exit"); });
  for (const name of ["exec", "eval", "compile", "complex", "execfile", "help"]) add(name, 0, 9, () => { throw missing(vm, name); });
}
const even = (v: number) => { const r = Math.round(v); return Math.abs(v % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r; };
export const missing = (vm: Vm, what: string) => vm.lacks(what);
export { Field, LATER };
