import { fn, lazy, missing, packed, read, toInt } from "./builtins";
import { compile, type Made } from "./compile";
import { STREAMS } from "./netSources";
import { parse } from "./parse";
import { Arr, Bound, Bytes, Builtin, Cls, Dict, Flt, Func, List, Mod, Obj, STOP, Thing, Tuple, type Value } from "./values";
import { DRIVERS } from "./drivers";
import { framebuf } from "./framebuf";
import { ERRNO, Halt, type Vm } from "./vm";

/** Modules of the language itself. What talks to the pins and the clock is in machine.ts. */

const num = (vm: Vm, v: Value) => vm.float(v);
function math(vm: Vm, mod: Mod) {
  const one = (name: string, f: (x: number) => number) => mod.d.set(name, fn(name, 1, 1, (_, [v]) => { const x = num(vm, v); const r = f(x); if (Number.isNaN(r) && !Number.isNaN(x)) throw vm.error("ValueError", "math domain error"); if (!Number.isFinite(r) && Number.isFinite(x)) throw vm.error("ValueError", "math domain error"); return vm.f(r); }, 15));
  for (const name of ["sqrt", "sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "exp", "expm1", "log2", "log10"] as const) one(name, Math[name]);
  one("fabs", Math.abs);
  one("radians", (x) => (x * Math.PI) / 180);
  one("degrees", (x) => (x * 180) / Math.PI);
  mod.d.set("log", fn("log", 1, 2, (_, [v, base]) => { const x = num(vm, v); if (x <= 0) throw vm.error("ValueError", "math domain error"); if (base === undefined) return vm.f(Math.log(x)); const y = num(vm, base); if (y <= 0) throw vm.error("ValueError", "math domain error"); if (y === 1) throw vm.error("ZeroDivisionError", "divide by zero"); return vm.f(Math.log(x) / Math.log(y)); }, 15));
  for (const [name, f] of [["pow", Math.pow], ["atan2", Math.atan2], ["fmod", (x: number, y: number) => x % y], ["copysign", (x: number, y: number) => (y < 0 || Object.is(y, -0) ? -Math.abs(x) : Math.abs(x))]] as const) mod.d.set(name, fn(name, 2, 2, (_, [x, y]) => { const r = f(num(vm, x), num(vm, y)); if (Number.isNaN(r) || (name === "pow" && !Number.isFinite(r) && Number.isFinite(num(vm, x)) && num(vm, x) === 0)) throw vm.error("ValueError", "math domain error"); return vm.f(r); }, 15));
  for (const [name, f] of [["floor", Math.floor], ["ceil", Math.ceil], ["trunc", Math.trunc]] as const) mod.d.set(name, fn(name, 1, 1, (_, [v]) => toInt(vm, vm.f(f(num(vm, v))))));
  for (const [name, f] of [["isnan", Number.isNaN], ["isfinite", Number.isFinite], ["isinf", (x: number) => Math.abs(x) === Infinity]] as const) mod.d.set(name, fn(name, 1, 1, (_, [v]) => f(num(vm, v))));
  mod.d.set("isclose", fn("isclose", 2, 2, (_, [a, b], kw) => { const [x, y] = [num(vm, a), num(vm, b)]; const [rel, abs] = [kw.has("rel_tol") ? num(vm, kw.get("rel_tol")) : 1e-9, kw.has("abs_tol") ? num(vm, kw.get("abs_tol")) : 0]; if (rel < 0 || abs < 0) throw vm.error("ValueError", "math domain error"); return x === y || Math.abs(x - y) <= Math.max(rel * Math.max(Math.abs(x), Math.abs(y)), abs); }));
  mod.d.set("modf", fn("modf", 1, 1, (_, [v]) => { const x = num(vm, v); return new Tuple([vm.f(x % 1), vm.f(Math.trunc(x))]); }));
  const special = (name: string, f: (x: number) => number) => one(name, f);
  special("gamma", (x) => (x <= 0 && Number.isInteger(x) ? NaN : gamma(x)));
  special("lgamma", (x) => (x <= 0 && Number.isInteger(x) ? Infinity : lnGamma(x)));
  special("erf", erf);
  special("erfc", (x) => 1 - erf(x));
  mod.d.set("frexp", fn("frexp", 1, 1, (_, [v]) => { const x = num(vm, v); if (x === 0 || !Number.isFinite(x)) return new Tuple([vm.f(x), 0]); let e = Math.max(-1023, Math.floor(Math.log2(Math.abs(x))) + 1); let m = x * 2 ** -e; while (Math.abs(m) >= 1) { m /= 2; e += 1; } while (Math.abs(m) < 0.5) { m *= 2; e -= 1; } return new Tuple([vm.f(m), e]); }));
  mod.d.set("ldexp", fn("ldexp", 2, 2, (_, [m, e]) => vm.f(num(vm, m) * 2 ** vm.int(e))));
  mod.d.set("factorial", fn("factorial", 1, 1, (_, [v]) => { const n = vm.int(v); if (n < 0) throw vm.error("ValueError", "negative factorial"); let out: Value = 1; for (let k = 2; k <= n; k += 1) out = vm.bin("*", out, k); return out; }));
  for (const [name, v] of [["pi", Math.PI], ["e", Math.E], ["inf", Infinity], ["nan", NaN], ["tau", 2 * Math.PI]] as const) mod.d.set(name, vm.f(v));
}

/** Lanczos' way of working out the gamma function, good to about 15 digits. */
const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
function lnGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lnGamma(1 - x);
  const t = x + 6.5;
  return 0.5 * Math.log(2 * Math.PI) + (x - 0.5) * Math.log(t) - t + Math.log(LANCZOS.reduce((sum, c, k) => sum + (k ? c / (x - 1 + k) : c), 0));
}
function gamma(x: number): number {
  if (Number.isInteger(x) && x > 0 && x < 23) { let out = 1; for (let k = 2; k < x; k += 1) out *= k; return out; }
  return x < 0.5 ? Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x)) : Math.exp(lnGamma(x));
}
function erf(x: number): number {
  const a = Math.abs(x);
  if (a > 6) return Math.sign(x);
  let [sum, term] = [a, a];
  for (let k = 1; k < 200 && Math.abs(term) > 1e-17 * sum; k += 1) { term *= (2 * a * a) / (2 * k + 1); sum += term; }
  return Math.sign(x) * Math.min(1, (2 / Math.sqrt(Math.PI)) * Math.exp(-a * a) * sum);
}

function random(vm: Vm, mod: Mod) {
  // The same numbers every time, so that a test can be done again. A real board starts somewhere else each time.
  let state = 0x9e3779b9;
  const next = () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return state >>> 0; };
  const below = (n: number) => { if (n <= 0) throw vm.error("ValueError"); return Math.floor((next() / 2 ** 32) * n); };
  const set = (name: string, least: number, most: number, f: (args: Value[]) => Value) => mod.d.set(name, fn(name, least, most, (_, args) => f(args), 4));
  set("seed", 0, 1, ([v]) => { if (v !== undefined && v !== null) state = (vm.int(v) >>> 0) ^ 0x9e3779b9 || 1; return null; });
  set("getrandbits", 1, 1, ([v]) => { const bits = vm.int(v); if (bits < 0 || bits > 32) throw vm.error("ValueError", "bits must be 32 or less"); return bits ? Math.floor(next() / 2 ** (32 - bits)) : 0; });
  set("randint", 2, 2, ([a, b]) => { const [x, y] = [vm.int(a), vm.int(b)]; return x + below(y - x + 1); });
  set("randrange", 1, 3, ([a, b, by = 1]) => { const [from, to, step] = b === undefined ? [0, vm.int(a), 1] : [vm.int(a), vm.int(b), vm.int(by)]; if (!step) throw vm.error("ValueError"); return from + step * below(Math.ceil((to - from) / step)); });
  set("random", 0, 0, () => vm.f(next() / 2 ** 32));
  set("uniform", 2, 2, ([a, b]) => vm.f(num(vm, a) + (num(vm, b) - num(vm, a)) * (next() / 2 ** 32)));
  set("choice", 1, 1, ([v]) => { const size = vm.size(v); if (size === null) throw vm.error("TypeError", `object of type '${vm.name(v)}' has no len()`); if (!size) throw vm.error("IndexError"); return vm.item(v, below(size)); });
}

function json(vm: Vm, mod: Mod) {
  const write = (v: Value, comma = ", ", colon = ": "): string => {
    v = vm.raw(v);
    if (typeof v === "string") return JSON.stringify(v);
    if (v === null) return "null";
    if (typeof v === "boolean") return String(v);
    if (v instanceof List || v instanceof Tuple) return `[${v.a.map((item) => write(item, comma, colon)).join(comma)}]`;
    if (v instanceof Dict) return `{${v.pairs().map(([k, item]) => `${typeof k === "string" ? JSON.stringify(k) : `"${write(k)}"`}${colon}${write(item, comma, colon)}`).join(comma)}}`;
    if (v instanceof Bytes) return JSON.stringify(String.fromCharCode(...v.d));
    return vm.repr(v);
  };
  const signs = (kw: Map<string, Value>): [string, string] => { const given = kw.get("separators"); return given === undefined || given === null ? [", ", ": "] : (vm.list(given).map((v) => vm.str(v)) as [string, string]); };
  mod.d.set("dumps", fn("dumps", 1, 1, (_, [v], kw) => write(v, ...signs(kw)), 60));
  mod.d.set("dump", fn("dump", 2, 2, (_, [v, file], kw) => { vm.call(vm.attr(file, "write"), [write(v, ...signs(kw))]); return null; }, 60));
  mod.d.set("load", fn("load", 1, 1, (_, [file]) => vm.call(mod.d.get("loads"), [vm.call(vm.attr(file, "read"), [])])));
  mod.d.set("loads", fn("loads", 1, 1, (_, [v]) => {
    if (typeof v !== "string" && !(v instanceof Bytes)) throw vm.error("TypeError", "object with buffer protocol required");
    const text = v instanceof Bytes ? new TextDecoder().decode(new Uint8Array(v.d)) : v;
    // The boards skip commas and colons as if they were spaces, so some untidy texts get through there and here.
    const bad = () => vm.error("ValueError", "syntax error in JSON");
    const open: { all: List | Dict; key: Value; keyed: boolean }[] = [];
    let at = 0;
    const word = (rest: string, value: Value): Value => { if (!text.startsWith(rest, at)) throw bad(); at += rest.length; return value; };
    const quoted = (): string => {
      const end = /^(?:\\[\s\S]|[^"\\])*"/.exec(text.slice(at));
      if (!end) throw bad();
      at += end[0].length;
      return end[0].slice(0, -1).replace(/\\(?:u([0-9a-fA-F]{4})|([\s\S]))/g, (_all, hex: string | undefined, c: string) => (hex ? String.fromCharCode(parseInt(hex, 16)) : ({ b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" }[c] ?? c)));
    };
    for (;;) {
      if (at >= text.length) throw bad();
      const c = text[at++];
      if (/[\s,:]/.test(c)) continue;
      let made: Value;
      if (c === "]" || c === "}") {
        const top = open.pop();
        if (!top || top.keyed) throw bad();
        made = top.all;
        if (open.length) continue;
      } else {
        if (c === "n") made = word("ull", null);
        else if (c === "t") made = word("rue", true);
        else if (c === "f") made = word("alse", false);
        else if (c === '"') made = quoted();
        else if (/[-0-9]/.test(c)) { const number = c + /^[-+.eE0-9]*/.exec(text.slice(at))![0]; at += number.length - 1; made = /[.eE]/.test(number) ? vm.f(Number(number)) : toInt(vm, number); if (made instanceof Flt && Number.isNaN(made.v)) throw bad(); } else if (c === "[") made = new List([]);
        else if (c === "{") made = new Dict(vm);
        else throw bad();
        const top = open[open.length - 1];
        const holds = made instanceof List || made instanceof Dict;
        if (top) {
          if (top.all instanceof List) top.all.a.push(made);
          else if (!top.keyed) { if (holds) throw bad(); [top.key, top.keyed] = [made, true]; } else { top.all.set(top.key, made); top.keyed = false; }
        }
        if (holds) { open.push({ all: made as List | Dict, key: null, keyed: false }); continue; }
        if (top) continue;
      }
      if (text.slice(at).trim()) throw bad();
      return made;
    }
  }, 60));
}

const plainBytes = (vm: Vm, v: Value): number[] => { if (v instanceof Bytes) return v.d; if (v instanceof Arr) return packed(v); if (typeof v === "string") return [...new TextEncoder().encode(v)]; throw vm.error("TypeError", "object with buffer protocol required"); };
const SIZES: Record<string, number> = { b: 1, B: 1, "?": 1, x: 1, s: 1, h: 2, H: 2, i: 4, I: 4, l: 4, L: 4, f: 4, q: 8, Q: 8, d: 8 };
function struct(vm: Vm, mod: Mod) {
  const plan = (v: Value) => {
    if (typeof v !== "string" && !(v instanceof Bytes)) throw vm.error("TypeError", `can't convert '${vm.name(v)}' object to str implicitly`);
    const text = v instanceof Bytes ? String.fromCharCode(...v.d) : v;
    const mark = /^[<>=!@]/.test(text) ? text[0] : "@";
    if (!/^[<>=!@]?(\d*[a-zA-Z?])*$/.test(text)) throw vm.error("ValueError", "bad typecode");
    let at = 0;
    const items = [...text.replace(/^[<>=!@]/, "").matchAll(/\s*(\d*)([a-zA-Z?])/g)].flatMap(([, n, kind]) => {
      if (!(kind in SIZES)) throw vm.error("ValueError", "bad typecode");
      const count = n ? Number(n) : 1;
      return (kind === "s" ? [{ kind, size: count }] : Array.from({ length: count }, () => ({ kind, size: SIZES[kind] }))).map((item) => { if (mark === "@" && kind !== "s") at = Math.ceil(at / item.size) * item.size; const made = { ...item, at }; at += item.size; return made; });
    });
    return { items, size: at, little: mark !== ">" && mark !== "!" };
  };
  const put = (view: DataView, from: number, how: ReturnType<typeof plan>, args: Value[]) => {
    let k = 0;
    for (const { kind, size, at } of how.items) {
      if (kind === "x") continue;
      // What is not given stays zero.
      const v = args[k++];
      if (v === undefined) return;
      const place = from + at;
      if (kind === "s") { const d = plainBytes(vm, v); for (let n = 0; n < size; n += 1) view.setUint8(place + n, d[n] ?? 0); } else if (kind === "f") view.setFloat32(place, num(vm, v), how.little);
      else if (kind === "d") view.setFloat64(place, num(vm, v), how.little);
      else { const big = BigInt.asUintN(size * 8, BigInt(kind === "?" ? Number(vm.truth(v)) : vm.int(v))); for (let n = 0; n < size; n += 1) view.setUint8(place + (how.little ? n : size - 1 - n), Number((big >> BigInt(8 * n)) & BigInt(255))); }
    }
  };
  const take = (d: number[], from: number, how: ReturnType<typeof plan>) => {
    if (d.length < from + how.size) throw vm.error("ValueError", "buffer too small");
    const view = new DataView(new Uint8Array(d).buffer);
    return new Tuple(how.items.filter(({ kind }) => kind !== "x").map(({ kind, size, at }) => {
      const place = from + at;
      if (kind === "s") return new Bytes(d.slice(place, place + size));
      if (kind === "f") return vm.f(view.getFloat32(place, how.little));
      if (kind === "d") return vm.f(view.getFloat64(place, how.little));
      let big = BigInt(0);
      for (let n = 0; n < size; n += 1) big |= BigInt(view.getUint8(place + (how.little ? n : size - 1 - n))) << BigInt(8 * n);
      if (kind === "?") return big !== BigInt(0);
      if (kind === kind.toLowerCase()) big = BigInt.asIntN(size * 8, big);
      return Number.isSafeInteger(Number(big)) ? Number(big) : big;
    }));
  };
  mod.d.set("calcsize", fn("calcsize", 1, 1, (_, [how]) => plan(how).size));
  mod.d.set("pack", fn("pack", 1, 99, (_, [how, ...args]) => { const p = plan(how); const data = new Uint8Array(p.size); put(new DataView(data.buffer), 0, p, args); return new Bytes([...data]); }));
  mod.d.set("pack_into", fn("pack_into", 3, 99, (_, [how, to, at, ...args]) => { const p = plan(how); if (!(to instanceof Bytes) || !to.mut) throw vm.error("TypeError", "object with buffer protocol required"); const { d } = to; const from = vm.int(at) < 0 ? vm.int(at) + d.length : vm.int(at); if (from < 0 || d.length < from + p.size) throw vm.error("ValueError", "buffer too small"); const data = new Uint8Array(d); put(new DataView(data.buffer), from, p, args); data.forEach((v, k) => { d[k] = v; }); return null; }));
  mod.d.set("unpack", fn("unpack", 2, 2, (_, [how, data]) => take(plainBytes(vm, data), 0, plan(how))));
  mod.d.set("unpack_from", fn("unpack_from", 2, 3, (_, [how, data, at = 0]) => { const d = plainBytes(vm, data); const from = vm.int(at) < 0 ? vm.int(at) + d.length : vm.int(at); if (from < 0 || from > d.length) throw vm.error("ValueError", "buffer too small"); return take(d, from, plan(how)); }));
}

function collections(vm: Vm, mod: Mod) {
  mod.d.set("namedtuple", fn("namedtuple", 2, 2, (_, [name, fields]) => {
    const names = typeof fields === "string" ? fields.split(/[\s,]+/).filter(Boolean) : vm.list(fields).map(String);
    if (typeof name !== "string") throw vm.error("TypeError", `can't convert '${vm.name(name)}' object to str implicitly`);
    const cls = new Cls(name, [vm.kinds.tuple]);
    cls.make = (_vm, args, kw) => {
      const given = read(vm, args, kw, names);
      if (Object.keys(given).length !== names.length) throw vm.error("TypeError", `${cls.name}() takes ${names.length} positional arguments but ${Object.keys(given).length} were given`);
      const made = new Tuple(names.map((item) => given[item]));
      made.names = names;
      made.cls = cls;
      return made;
    };
    return cls;
  }));
  const ordered = new Cls("OrderedDict", [vm.kinds.dict]);
  ordered.make = (_, args, kw) => { const d = new Dict(vm, ordered); vm.call(vm.attr(d, "update"), args, kw); return d; };
  mod.d.set("OrderedDict", ordered);
  const deque = new Cls("deque", [vm.kinds.object]);
  type Q = { a: Value[]; most: number; strict: boolean };
  deque.make = (_, args) => { const [list, most, flags] = args; if (args.length < 2) throw vm.error("TypeError", `function missing ${2 - args.length} required positional arguments`); const size = vm.int(most); if (size < 0) throw vm.error("ValueError"); const q: Q = { a: vm.list(list), most: size, strict: Boolean(flags && vm.int(flags) & 1) }; if (q.a.length > size) q.a = q.a.slice(q.a.length - size); return new Thing(deque, q); };
  const add = (name: string, least: number, most: number, f: (q: Q, args: Value[]) => Value) => deque.d.set(name, fn(name, least + 1, most + 1, (_, [self, ...args]) => f((self as Thing<Q>).data, args)));
  const full = (q: Q, drop: () => void) => { if (q.a.length <= q.most) return; if (q.strict) { drop(); throw vm.error("IndexError", "full"); } };
  add("append", 1, 1, (q, [v]) => { q.a.push(v); full(q, () => q.a.pop()); if (q.a.length > q.most) q.a.shift(); return null; });
  add("appendleft", 1, 1, (q, [v]) => { q.a.unshift(v); full(q, () => q.a.shift()); if (q.a.length > q.most) q.a.pop(); return null; });
  add("popleft", 0, 0, (q) => { if (!q.a.length) throw vm.error("IndexError", "empty"); return q.a.shift(); });
  add("pop", 0, 0, (q) => { if (!q.a.length) throw vm.error("IndexError", "empty"); return q.a.pop(); });
  add("extend", 1, 1, (q, [v]) => { q.a.push(...vm.list(v)); if (q.a.length > q.most) q.a = q.a.slice(q.a.length - q.most); return null; });
  add("__len__", 0, 0, (q) => q.a.length);
  add("__iter__", 0, 0, (q) => vm.iter(new List(q.a)));
  add("__getitem__", 1, 1, (q, [k]) => { const n = vm.int(k) < 0 ? vm.int(k) + q.a.length : vm.int(k); if (n < 0 || n >= q.a.length) throw vm.error("IndexError", "deque index out of range"); return q.a[n]; });
  add("__setitem__", 2, 2, (q, [k, v]) => { const n = vm.int(k) < 0 ? vm.int(k) + q.a.length : vm.int(k); if (n < 0 || n >= q.a.length) throw vm.error("IndexError", "deque index out of range"); q.a[n] = v; return null; });
  mod.d.set("deque", deque);
}

function sys(vm: Vm, mod: Mod, machine: string) {
  mod.d.set("version", "3.4.0; MicroPython v1.29.0");
  mod.d.set("version_info", new Tuple([3, 4, 0]));
  mod.d.set("platform", machine.includes("ESP32") ? "esp32" : "rp2");
  mod.d.set("byteorder", "little");
  mod.d.set("maxsize", 0x7fffffff);
  mod.d.set("path", new List(["", ".frozen", "/lib"]));
  mod.d.set("argv", new List([]));
  mod.d.set("modules", new Dict(vm));
  const made = new Tuple(["micropython", new Tuple([1, 29, 0, ""]), machine, 0]);
  made.names = ["name", "version", "_machine", "_mpy"];
  made.cls = new Cls("implementation", [vm.kinds.tuple]);
  mod.d.set("implementation", made);
  mod.d.set("exit", fn("exit", 0, 1, (_, [v]) => { throw vm.error("SystemExit", ...(v === undefined ? [] : [v])); }));
  mod.d.set("print_exception", fn("print_exception", 1, 2, (_, [error]) => { if (!(error instanceof Obj) || !error.cls.is(vm.kinds.BaseException)) { vm.board.say(`${vm.repr(error)}\n`); return null; } vm.board.say(vm.report(error as Obj)); return null; }));
  const out = new Cls("TextIOWrapper", [vm.kinds.object]);
  out.d.set("write", fn("write", 2, 2, (_, [, text]) => { const said = text instanceof Bytes ? String.fromCharCode(...text.d) : String(text); vm.time += said.length * 1.5e-6; vm.board.say(said); return said.length; }));
  out.d.set("flush", fn("flush", 1, 1, () => null));
  mod.d.set("stdout", new Thing(out, null));
  mod.d.set("stderr", new Thing(out, null));
}

const pattern = (vm: Vm, v: Value): string => { v = vm.raw(v); if (typeof v === "string") return v; if (v instanceof Bytes) return String.fromCharCode(...v.d); throw vm.error("TypeError", `can't convert '${vm.name(v)}' object to str implicitly`); };
function re(vm: Vm, mod: Mod, machine: string) {
  const Match = new Cls("match", [vm.kinds.object]);
  const Regex = new Cls("re", [vm.kinds.object]);
  const turn = (v: Value): Thing<RegExp> => { if (v instanceof Thing) return v as Thing<RegExp>; const how = pattern(vm, v); try { return new Thing(Regex, new RegExp(how, "s")); } catch { throw vm.error("ValueError", "error in regex"); } };
  const seek = (how: Value, text: Value, start: boolean) => { const { data } = turn(how); const m = new RegExp(start ? `^(?:${data.source})` : data.source, "s").exec(pattern(vm, text)); return m ? new Thing(Match, m) : null; };
  Match.d.set("group", fn("group", 1, 2, (_, [self, n = 0]) => { const m = (self as Thing<RegExpExecArray>).data; if (vm.int(n) < 0 || vm.int(n) >= m.length) throw vm.error("IndexError", n); return m[vm.int(n)] ?? null; }));
  // Only the Pico's MicroPython has these three.
  if (!machine.includes("ESP32")) {
  Match.d.set("groups", fn("groups", 1, 1, (_, [self]) => new Tuple((self as Thing<RegExpExecArray>).data.slice(1).map((v) => v ?? null))));
  Match.d.set("start", fn("start", 1, 1, (_, [self]) => (self as Thing<RegExpExecArray>).data.index));
  Match.d.set("end", fn("end", 1, 1, (_, [self]) => { const m = (self as Thing<RegExpExecArray>).data; return m.index + m[0].length; }));
  Match.d.set("span", fn("span", 1, 1, (_, [self]) => { const m = (self as Thing<RegExpExecArray>).data; return new Tuple([m.index, m.index + m[0].length]); }));
  }
  const uses: Record<string, (how: Value, args: Value[]) => Value> = {
    match: (how, [text]) => seek(how, text, true),
    search: (how, [text]) => seek(how, text, false),
    split: (how, [text, most]) => {
      const { data } = turn(how);
      const out: Value[] = [];
      let rest = pattern(vm, text);
      for (let left = most === undefined || vm.int(most) <= 0 ? Infinity : vm.int(most); left > 0; left -= 1) { const m = data.exec(rest); if (!m || !m[0]) break; out.push(rest.slice(0, m.index)); rest = rest.slice(m.index + m[0].length); }
      return new List([...out, rest]);
    },
    sub: (how, [by, text, most]) => { let left = most === undefined || vm.int(most) <= 0 ? Infinity : vm.int(most); return pattern(vm, text).replace(new RegExp(turn(how).data.source, "gs"), (...m) => { if ((left -= 1) < 0) return m[0]; if (typeof by !== "string") return vm.str(vm.call(by, [new Thing(Match, Object.assign(m.filter((v, k) => typeof v === "string" && k < m.length - 1), { index: m[m.length - 2] }))])); return by.replace(/\\(?:g<(\d+)>|(\d))/g, (_, a, b) => m[Number(a ?? b)] ?? ""); }); },
  };
  for (const [name, f] of Object.entries(uses)) { mod.d.set(name, fn(name, 2, 5, (_, [how, ...args]) => f(how, args), 30)); Regex.d.set(name, fn(name, 2, 5, (_, [how, ...args]) => f(how, args), 30)); }
  mod.d.set("compile", fn("compile", 1, 2, (_, [how]) => turn(how), 60));
}

const PLAIN: Record<string, (vm: Vm, mod: Mod, machine: string) => void> = {
  math, random, json, struct, collections, re,
  gc: (vm, mod) => { let edge = 0; for (const [name, v] of [["collect", null], ["enable", null], ["disable", null], ["isenabled", true]] as const) mod.d.set(name, fn(name, 0, 0, () => v, name === "collect" ? 1500 : 1)); mod.d.set("threshold", fn("threshold", 0, 1, (_, [v]) => { if (v === undefined) return edge; edge = vm.int(v); return null; })); mod.d.set("mem_free", fn("mem_free", 0, 0, () => Math.round(vm.board.heap * 0.9))); mod.d.set("mem_alloc", fn("mem_alloc", 0, 0, () => Math.round(vm.board.heap * 0.1))); },
  micropython: (_, mod) => { mod.d.set("const", fn("const", 1, 1, (_vm, [v]) => v)); for (const name of ["native", "viper", "asm_thumb"]) mod.d.set(name, fn(name, 1, 1, (vm, [f]) => { if (name === "asm_thumb") throw missing(vm, "micropython.asm_thumb"); return f; })); mod.d.set("mem_info", fn("mem_info", 0, 1, () => null)); mod.d.set("alloc_emergency_exception_buf", fn("alloc_emergency_exception_buf", 1, 1, () => null)); mod.d.set("opt_level", fn("opt_level", 0, 1, () => 0)); let held = 0; mod.d.set("heap_lock", fn("heap_lock", 0, 0, () => { held += 1; return null; })); mod.d.set("heap_unlock", fn("heap_unlock", 0, 0, () => (held -= 1))); mod.d.set("kbd_intr", fn("kbd_intr", 1, 1, () => null)); mod.lacks = new Set(["RingIO", "stack_use", "qstr_info"]); mod.d.set("schedule", fn("schedule", 2, 2, (vm, [f, v]) => { vm.schedule(f, v); return null; })); },
  errno: (vm, mod) => { for (const [n, name] of Object.entries(ERRNO)) mod.d.set(name, Number(n)); const codes = new Dict(vm); for (const [n, name] of Object.entries(ERRNO)) codes.set(Number(n), name); mod.d.set("errorcode", codes); },
  heapq: (vm, mod) => {
    const less = (a: Value, b: Value) => vm.truth(vm.cmp("<", a, b));
    const heap = (v: Value) => { if (!(v instanceof List)) throw vm.error("TypeError", "heap must be a list"); return v.a; };
    const up = (a: Value[], from: number, k: number) => { const item = a[k]; while (k > from) { const above = (k - 1) >> 1; if (!less(item, a[above])) break; a[k] = a[above]; k = above; } a[k] = item; };
    const down = (a: Value[], k: number) => { const from = k; const item = a[k]; for (let child = 2 * k + 1; child < a.length; child = 2 * k + 1) { if (child + 1 < a.length && !less(a[child], a[child + 1])) child += 1; a[k] = a[child]; k = child; } a[k] = item; up(a, from, k); };
    mod.d.set("heappush", fn("heappush", 2, 2, (_, [h, v]) => { const a = heap(h); a.push(v); up(a, 0, a.length - 1); return null; }, 8));
    mod.d.set("heappop", fn("heappop", 1, 1, (_, [h]) => { const a = heap(h); if (!a.length) throw vm.error("IndexError", "empty heap"); const [first] = a; const end = a.pop()!; if (a.length) { a[0] = end; down(a, 0); } return first; }, 10));
    mod.d.set("heapify", fn("heapify", 1, 1, (_, [h]) => { const a = heap(h); for (let k = (a.length >> 1) - 1; k >= 0; k -= 1) down(a, k); return null; }, 20));
  },
  binascii: (vm, mod) => {
    mod.d.set("crc32", fn("crc32", 1, 2, (_, [v, start = 0]) => { let c = ~vm.int(start); for (const n of plainBytes(vm, v)) { c ^= n; for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; }));
    mod.d.set("hexlify", fn("hexlify", 1, 2, (_, [v, sep]) => new Bytes([...new TextEncoder().encode(plainBytes(vm, v).map((n) => n.toString(16).padStart(2, "0")).join(sep === undefined ? "" : String.fromCharCode(...plainBytes(vm, sep).slice(0, 1))))])));
    mod.d.set("unhexlify", fn("unhexlify", 1, 1, (_, [v]) => { const hex = String.fromCharCode(...plainBytes(vm, v)); if (hex.length % 2) throw vm.error("ValueError", "odd-length string"); if (/[^0-9a-fA-F]/.test(hex)) throw vm.error("ValueError", "non-hex digit found"); return new Bytes((hex.match(/../g) ?? []).map((c) => parseInt(c, 16))); }));
    mod.d.set("b2a_base64", fn("b2a_base64", 1, 1, (_, [v]) => new Bytes([...btoa(String.fromCharCode(...plainBytes(vm, v)))].map((c) => c.charCodeAt(0)).concat(10))));
    mod.d.set("a2b_base64", fn("a2b_base64", 1, 1, (_, [v]) => { const text = String.fromCharCode(...plainBytes(vm, v)).replace(/[^A-Za-z0-9+/=]/g, ""); if (text.length % 4 || /=[^=]|={3}/.test(text)) throw vm.error("ValueError", "incorrect padding"); return new Bytes([...atob(text)].map((c) => c.charCodeAt(0))); }));
  },
  array: (vm, mod) => {
    const cls = new Cls("array", [vm.kinds.object]);
    const WIDE: Record<string, number> = { b: 8, h: 16, i: 32, l: 32, q: 64 };
    const maker = (kind: string): ((v: Value) => Value) => {
      if (kind === "f" || kind === "d") return (v: Value) => (kind === "f" ? new Flt(Math.fround(num(vm, v))) : vm.f(num(vm, v)));
      const wide = WIDE[kind.toLowerCase()];
      if (!wide) throw vm.error("ValueError", "bad typecode");
      // One that is too large loses what does not fit.
      return (v: Value) => { const big = BigInt(vm.int(v)); const fits = kind === kind.toLowerCase() ? BigInt.asIntN(wide, big) : BigInt.asUintN(wide, big); return Number.isSafeInteger(Number(fits)) ? Number(fits) : fits; };
    };
    cls.make = (_, args) => {
      if (args.length < 1 || args.length > 2) throw vm.error("TypeError", args.length ? `function expected at most 2 arguments, got ${args.length}` : "function missing 1 required positional arguments");
      const kind = vm.str(args[0]);
      const one = maker(kind);
      const from = args[1];
      return new Arr(from === undefined ? [] : typeof from === "number" ? Array.from({ length: from }, () => one(0)) : vm.list(from).map(one), kind, cls, one);
    };
    const own = (v: Value) => v as Arr;
    cls.d.set("append", fn("append", 2, 2, (_, [self, v]) => { own(self).a.push(own(self).one(v)); return null; }));
    cls.d.set("extend", fn("extend", 2, 2, (_, [self, v]) => { own(self).a.push(...vm.list(v).map(own(self).one)); return null; }));
    mod.d.set("array", cls);
  },
};

/** The part of asyncio that programs for boards use, as a program of its own. */
const ASYNCIO = `
import time
class CancelledError(BaseException):
    pass
class TimeoutError(Exception):
    pass
_queue = []
_now = [None]
class Task:
    def __init__(self, coro):
        self.coro = coro
        self.at = time.ticks_ms()
        self.over = False
        self.error = None
        self.data = None
        self.kill = None
        self.waiting = []
        self.held = None
        self.seen = False
    def done(self):
        return self.over
    def cancel(self):
        if self.over or self is _now[0]:
            return False
        self.kill = CancelledError()
        if self.held is not None:
            if self in self.held:
                self.held.remove(self)
            self.held = None
        self.at = time.ticks_ms()
        if self not in _queue:
            _queue.append(self)
        return True
    def __iter__(self):
        self.seen = True
        while not self.over:
            yield self.waiting
        if self.error is not None:
            raise self.error
        return self.data
def current_task():
    return _now[0]
def create_task(coro):
    if not hasattr(coro, "send"):
        raise TypeError("coroutine expected")
    task = Task(coro)
    _queue.append(task)
    return task
def _wake(waiting):
    for task in waiting:
        task.held = None
        task.at = time.ticks_ms()
        _queue.append(task)
    waiting.clear()
def _step(task):
    _now[0] = task
    try:
        if task.kill is not None:
            error = task.kill
            task.kill = None
            wants = task.coro.throw(error)
        else:
            wants = task.coro.send(None)
        if isinstance(wants, int):
            task.at = wants
            _queue.append(task)
        elif wants is None:
            task.at = time.ticks_ms()
            _queue.append(task)
        else:
            task.held = wants
            wants.append(task)
    except StopIteration as stop:
        task.over = True
        task.data = stop.value
        _wake(task.waiting)
    except CancelledError as error:
        task.over = True
        task.error = error
        _wake(task.waiting)
    except Exception as error:
        task.over = True
        task.error = error
        if not task.waiting and not task.seen and task is not _main[0]:
            import sys
            print("Task exception wasn't retrieved")
            sys.print_exception(error)
        _wake(task.waiting)
    _now[0] = None
_main = [None]
def _loop(main):
    _main[0] = main
    while not (main and main.over):
        if not _queue:
            if main:
                raise RuntimeError("every task waits for another")
            return
        task = _queue[0]
        for other in _queue:
            if time.ticks_diff(other.at, task.at) < 0:
                task = other
        late = time.ticks_diff(task.at, time.ticks_ms())
        if late > 0:
            time.sleep_ms(late)
        if task in _queue:
            _queue.remove(task)
            _step(task)
    if main.error is not None:
        raise main.error
    return main.data
def run(coro):
    return _loop(create_task(coro))
def sleep_ms(ms):
    yield time.ticks_add(time.ticks_ms(), max(0, int(ms)))
def sleep(s):
    return sleep_ms(int(s * 1000))
def wait_for_ms(what, ms):
    task = what if isinstance(what, Task) else create_task(what)
    task.seen = True
    end = time.ticks_add(time.ticks_ms(), ms)
    while not task.over:
        if time.ticks_diff(end, time.ticks_ms()) <= 0:
            task.cancel()
            raise TimeoutError()
        yield time.ticks_add(time.ticks_ms(), 1)
    if task.error is not None:
        raise task.error
    return task.data
def wait_for(what, s):
    return wait_for_ms(what, int(s * 1000))
def gather(*things, return_exceptions=False):
    tasks = [t if isinstance(t, Task) else create_task(t) for t in things]
    out = []
    for task in tasks:
        task.seen = True
    for task in tasks:
        try:
            out.append((yield from task))
        except Exception as error:
            if not return_exceptions:
                raise
            out.append(error)
    return out
class Event:
    def __init__(self):
        self.state = False
        self.waiting = []
    def is_set(self):
        return self.state
    def set(self):
        self.state = True
        _wake(self.waiting)
    def clear(self):
        self.state = False
    def wait(self):
        while not self.state:
            yield self.waiting
        return True
class ThreadSafeFlag:
    def __init__(self):
        self.state = False
    def set(self):
        self.state = True
    def clear(self):
        self.state = False
    def wait(self):
        while not self.state:
            yield time.ticks_add(time.ticks_ms(), 1)
        self.state = False
class Lock:
    def __init__(self):
        self.taken = False
        self.waiting = []
    def locked(self):
        return self.taken
    def release(self):
        if not self.taken:
            raise RuntimeError("Lock not acquired")
        self.taken = False
        if self.waiting:
            first = self.waiting.pop(0)
            first.held = None
            first.at = time.ticks_ms()
            _queue.append(first)
    def acquire(self):
        while self.taken:
            yield self.waiting
        self.taken = True
        return True
    def __aenter__(self):
        return self.acquire()
    async def __aexit__(self, kind, error, trace):
        self.release()
class _Loop:
    def create_task(self, coro):
        return create_task(coro)
    def run_forever(self):
        _loop(None)
    def run_until_complete(self, coro):
        return run(coro)
    def stop(self):
        pass
    def close(self):
        pass
def get_event_loop():
    return _Loop()
def new_event_loop():
    _queue.clear()
    return _Loop()
`;
let asyncio: Made | null = null;
const drivers = new Map<string, Made>();

/** Real boards have these. Here there is nothing for them to talk to, or no way yet to run them. */
const FROM_LIB = ["logging", "threading", "functools", "itertools", "datetime", "copy", "base64", "string", "operator", "types", "abc", "bisect", "contextlib", "textwrap", "traceback", "inspect", "pprint", "pathlib", "unittest", "keyword", "hmac", "html", "stat", "shutil", "tempfile", "fnmatch", "locale", "pickle", "warnings", "zlib", "gzip", "ulab", "lcd", "servo", "hcsr04", "dht11"];
const ABSENT = new Set(["network", "socket", "usocket", "urequests", "requests", "bluetooth", "ubluetooth", "aioble", "espnow", "_thread", "esp32", "ssl", "ussl", "umqtt", "umqtt.simple", "webrepl", "ntptime", "apa106", "uctypes", "cryptolib", "hashlib", "uhashlib", "deflate", "picozero", "mip", "btree", "io", "uio", "cmath", "ucmath", "platform", "marshal", "tls", "lwip", ...FROM_LIB]);
/** Of those, what is no part of MicroPython itself: on a real board it has to be put there first. */
const EXTRA = new Set(["urequests", "requests", "aioble", "umqtt", "umqtt.simple", "picozero", ...FROM_LIB]);
export const absent = (name: string) => ABSENT.has(name);

export function plainModule(vm: Vm, path: string, machine: string): Mod | null {
  const name = path.length > 1 && path[0] === "u" && (PLAIN[path.slice(1)] || ["os", "sys", "asyncio"].includes(path.slice(1))) ? path.slice(1) : path;
  const mod = new Mod(name);
  if (name === "framebuf") return framebuf(vm);
  if (Object.hasOwn(DRIVERS, path)) {
    if (!DRIVERS[path].own) vm.board.copied?.(path);
    if (!drivers.has(path)) drivers.set(path, compile(parse(DRIVERS[path].code), path));
    return vm.written(path, drivers.get(path)!);
  }
  if (name === "asyncio") return vm.written(name, (asyncio ??= compile(parse(ASYNCIO + STREAMS), "asyncio")));
  if (name === "sys") sys(vm, mod, machine);
  else if (name === "os") {
    mod.d.set("uname", fn("uname", 0, 0, () => { const t = new Tuple([machine.includes("ESP32") ? "esp32" : "rp2", machine.includes("ESP32") ? "esp32" : "rp2", "1.29.0", "v1.29.0", machine]); t.names = ["sysname", "nodename", "release", "version", "machine"]; t.cls = new Cls("uname", [vm.kinds.tuple]); return t; }));
    mod.d.set("urandom", fn("urandom", 1, 1, (_, [n]) => new Bytes(Array.from({ length: vm.int(n) }, () => vm.int(vm.call(vm.import("random").d.get("getrandbits"), [8]))))));
    mod.lacks = new Set(["dupterm", "VfsLfs2", "Partition"]);
    vm.board.files?.().into(mod, true);
  } else if (name === "vfs") {
    mod.lacks = new Set(["VfsLfs2", "VfsRom", "rom_ioctl"]);
    vm.board.files?.().into(mod, false);
  } else if (name === "builtins") for (const [k, v] of vm.builtins) mod.d.set(k, v);
  else if (PLAIN[name]) PLAIN[name](vm, mod, machine);
  else if (ABSENT.has(path)) { if (EXTRA.has(path)) vm.needs ??= path; throw missing(vm, path); } else return null;
  return mod;
}
export { Bound, Builtin, Flt, Func, Halt, lazy, STOP };
