import type { Files } from "./files";
import * as O from "./compile";
import type { CallShape, Code, MakeFunction } from "./compile";
import { arrange } from "./format";
import { Arr, Bound, Builtin, Bytes, ClassM, Cls, Dict, Field, Flt, type Fn, Frame, Func, Gen, idOf, Iter, LATER, List, MISSING, Mod, Obj, Prop, PyError, PySet, Range, Slice, Static, STOP, Super, Thing, Tuple, type Value, View, type Wait } from "./values";

/** Runs a compiled program one small step at a time, and keeps count of the time that takes on the board. */

/** Microseconds for each step on a Pico at 125 MHz, set so that loops and pin changes take about as long as people measured them. */
const COST = new Float64Array(80).fill(0.6);
for (const k of [O.CONST, O.LOCAL, O.SET_LOCAL, O.POP, O.DUP, O.DUP2, O.ROT2, O.ROT3, O.JUMP, O.TRY_END]) COST[k] = 0.35;
for (const k of [O.NAME, O.GLOBAL, O.SET_NAME, O.SET_GLOBAL]) COST[k] = 1.1;
for (const k of [O.ATTR, O.SET_ATTR]) COST[k] = 1.8;
for (const k of [O.BIN, O.AUG, O.CMP]) COST[k] = 0.9;
for (const k of [O.LIST, O.TUPLE, O.DICT, O.SET, O.SLICE, O.FUNCTION, O.JOIN, O.ITER]) COST[k] = 4;
COST[O.CALL] = 2.6; COST[O.CALL_MANY] = 8; COST[O.CLASS] = 60; COST[O.RAISE] = 25; COST[O.IMPORT] = 150; COST[O.FORMAT] = 15; COST[O.IF] = COST[O.IF_NOT] = 0.4; COST[O.FOR] = 0.9;
/** A float has to be made anew for every sum, and the Pico works it out in software. */
const FLOAT_COST = 2.2e-6;
const FRAME_COST = 6e-6;

export interface Board {
  /** How long steps take next to a Pico's. */
  slow: number;
  /** Numbers with a point keep about 7 digits on these boards. The web version of MicroPython that this is compared with keeps 16. */
  single: boolean;
  heap: number;
  deepest: number;
  say: (text: string) => void;
  /** Modules besides those of the language itself. */
  module: (vm: Vm, name: string) => Mod | null;
  /** A module was used that has to be copied onto a real board first. */
  copied?: (name: string) => void;
  files?: () => Files;
}
/** The program was sent back to its start, or stopped for good. */
export class Halt extends Error { constructor(readonly why: "reset" | "exit" | "endless") { super(why); } }

export class Vm {
  time = 0;
  frames: Frame[] = [];
  readonly globals = new Map<string, Value>();
  readonly builtins = new Map<string, Value>();
  readonly mods = new Map<string, Mod>();
  wait: Wait | null = null;
  /** When something wants to come in between, and what does then. */
  nextEvent = Infinity;
  event: () => void = () => undefined;
  done = false;
  /** The mistake that ended it. */
  ended: Obj | null = null;
  line = 0;
  onLine: (line: number) => void = () => undefined;
  onRound: () => void = () => undefined;
  stopped = false;
  halted: Halt["why"] | null = null;
  /** The first thing it asked for that works on a real board and not here. */
  missing: string | null = null;
  /** A module that has to be put on a real board first. */
  needs: string | null = null;
  /** Runs a function at the next good moment. */
  schedule: (f: Value, v: Value) => void = () => undefined;
  readonly ran: Uint8Array;
  private result: Value = null;
  /** Which kind each value is of. */
  kinds!: Record<string, Cls>;
  private nested = 0;

  constructor(readonly made: O.Made, readonly board: Board, install: (vm: Vm) => void) {
    this.ran = new Uint8Array(made.size);
    install(this);
    this.globals.set("__name__", "__main__");
    this.frames.push(new Frame(made.main, this.globals, this.globals, [], null));
  }

  // ---- Mistakes ----
  error(kind: string, ...args: Value[]): PyError {
    const cls = this.builtins.get(kind) as Cls;
    const value = new Obj(cls);
    value.args = args;
    return new PyError(value);
  }
  type(v: Value): Cls {
    const { kinds: k } = this;
    if (typeof v === "number" || typeof v === "bigint") return k.int;
    if (typeof v === "string") return k.str;
    if (typeof v === "boolean") return k.bool;
    if (v === null || v === undefined) return k.NoneType;
    if (v instanceof Obj || v instanceof Thing) return v.cls;
    if (v instanceof Flt) return k.float;
    if (v instanceof Arr) return v.cls;
    if (v instanceof List) return k.list;
    if (v instanceof Tuple) return v.cls ?? k.tuple;
    if (v instanceof Dict) return v.cls ?? k.dict;
    if (v instanceof PySet) return v.frozen ? k.frozenset : k.set;
    if (v instanceof Bytes) return v.mut ? k.bytearray : k.bytes;
    if (v instanceof Range) return k.range;
    if (v instanceof Slice) return k.slice;
    if (v instanceof Cls) return k.type;
    if (v instanceof Mod) return k.module;
    if (v instanceof Gen) return k.generator;
    if (v instanceof Bound) return k.bound_method;
    if (v instanceof Iter) return k.iterator;
    return v === O.ELLIPSIS ? k.ellipsis : k.function;
  }
  name(v: Value) { return this.type(v).name; }
  /** The value of a built-in kind inside an object that builds on it. */
  raw(v: Value): Value { return v instanceof Obj && v.base !== undefined ? v.base : v; }

  // ---- Numbers ----
  f(v: number): Flt { return new Flt(this.board.single ? Math.fround(v) : v); }
  private static small(v: bigint): number | bigint { const n = Number(v); return Number.isSafeInteger(n) ? n : v; }
  isNum(v: Value) { return typeof v === "number" || typeof v === "boolean" || v instanceof Flt || typeof v === "bigint"; }
  num(v: Value): number { return v instanceof Flt ? v.v : Number(v); }
  /** A whole number, or a mistake in the words of MicroPython. */
  int(v: Value): number {
    v = this.raw(v);
    if (typeof v === "number") return v;
    if (typeof v === "boolean" || typeof v === "bigint") return Number(v);
    throw this.error("TypeError", `can't convert ${this.name(v)} to int`);
  }
  float(v: Value): number { v = this.raw(v); if (!this.isNum(v)) throw this.error("TypeError", `can't convert ${this.name(v)} to float`); return this.num(v); }

  bin(op: string, a: Value, b: Value): Value {
    if (typeof a === "number" && typeof b === "number") {
      switch (op) {
        case "+": { const r = a + b; if (Number.isSafeInteger(r)) return r; break; }
        case "-": { const r = a - b; if (Number.isSafeInteger(r)) return r; break; }
        case "*": { const r = a * b; if (Number.isSafeInteger(r)) return r + 0; break; }
        case "/": if (b === 0) throw this.error("ZeroDivisionError", "divide by zero"); this.time += FLOAT_COST; return this.f(a / b);
        case "//": if (b === 0) throw this.error("ZeroDivisionError", "divide by zero"); return Math.floor(a / b) + 0;
        case "%": { if (b === 0) throw this.error("ZeroDivisionError", "divide by zero"); const r = a % b; return r !== 0 && r < 0 !== b < 0 ? r + b : r + 0; }
        case "&": if (a >= 0 && b >= 0 && a < 2 ** 31 && b < 2 ** 31) return a & b; break;
        case "|": if (a >= 0 && b >= 0 && a < 2 ** 31 && b < 2 ** 31) return a | b; break;
        case "^": if (a >= 0 && b >= 0 && a < 2 ** 31 && b < 2 ** 31) return a ^ b; break;
      }
    }
    if (typeof a === "boolean") a = Number(a);
    if (typeof b === "boolean" && (op !== "%" || this.isNum(a))) b = Number(b);
    const whole = (v: Value): v is number | bigint => typeof v === "number" || typeof v === "bigint";
    if (whole(a) && whole(b)) return this.big(op, a, b);
    if (this.isNum(a) && this.isNum(b)) {
      this.time += FLOAT_COST;
      const [x, y] = [this.num(a), this.num(b)];
      switch (op) {
        case "+": return this.f(x + y);
        case "-": return this.f(x - y);
        case "*": return this.f(x * y);
        case "/": case "//": case "%":
          if (y === 0) throw this.error("ZeroDivisionError", "divide by zero");
          if (op === "/") return this.f(x / y);
          if (op === "//") return this.f(Math.floor(x / y));
          { const r = x % y; return this.f(r !== 0 && r < 0 !== y < 0 ? r + y : r); }
        case "**": if (x === 0 && y < 0) throw this.error("ZeroDivisionError", "divide by zero"); if (x < 0 && Number.isFinite(x) && Number.isFinite(y) && !Number.isInteger(y)) throw this.lacks("complex numbers"); return this.f(x ** y);
      }
      throw this.unfit(op, a, b);
    }
    const own = this.dunder(op, a, b);
    if (own !== MISSING) return own;
    const [x, y] = [this.raw(a), this.raw(b)];
    if (op === "+") {
      if (typeof x === "string" && typeof y === "string") { this.room(x.length + y.length); return x + y; }
      if (x instanceof Arr !== y instanceof Arr) throw this.unfit(op, a, b);
      if (x instanceof Arr && y instanceof Arr) return new Arr([...x.a, ...y.a.map(x.one)], x.kind, x.cls, x.one);
      if (x instanceof List && y instanceof List) { this.room(4 * (x.a.length + y.a.length)); return new List([...x.a, ...y.a]); }
      if (x instanceof Tuple && y instanceof Tuple) return new Tuple([...x.a, ...y.a]);
      if (x instanceof Bytes && y instanceof Bytes) return new Bytes([...x.d, ...y.d], x.mut);
      if (x instanceof Bytes && typeof y === "string") return new Bytes([...x.d, ...new TextEncoder().encode(y)], x.mut);
    }
    if (op === "*") {
      const [many, by] = whole(y) ? [x, Number(y)] : [y, whole(x) ? Number(x) : NaN];
      const times = Math.max(0, by);
      if (!Number.isNaN(by)) {
        if (typeof many === "string") { this.room(many.length * times); return many.repeat(times); }
        const copy = <T,>(list: T[]): T[] => { this.room(list.length * times * (many instanceof Bytes ? 1 : 4)); return Array.from({ length: list.length * times }, (_, k) => list[k % list.length]); };
        if (many instanceof List) return new List(copy(many.a));
        if (many instanceof Tuple) return new Tuple(copy(many.a));
        if (many instanceof Bytes) return new Bytes(copy(many.d), many.mut);
      }
    }
    if (op === "%" && typeof x === "string") return arrange(this, x, b);
    if (op === "%" && x instanceof Bytes) return new Bytes(Array.from(arrange(this, String.fromCharCode(...x.d), b), (c) => c.charCodeAt(0) & 255), x.mut);
    if (x instanceof PySet && y instanceof PySet) {
      if (op === "&") return x === y ? x.copy() : new PySet(this, y.list().filter((v) => x.has(v)));
      if (["|", "-", "^"].includes(op)) { const out = x.copy(); for (const v of y.list()) if (op === "|" || (op === "^" && !out.has(v))) out.add(v); else out.delete(v); return out; }
    }
    if (op === "|" && x instanceof Dict && y instanceof Dict) { const out = x.copy(); for (const [k, v] of y.pairs()) out.set(k, v); return out; }
    throw this.unfit(op, a, b);
  }
  /** Something that works on a real board and not here. It says so, so nobody looks for a mistake in their own code. */
  lacks(what: string) { this.missing ??= what; return this.error("NotImplementedError", `Science Lab cannot run ${what} yet. On a real board this may work.`); }
  private unfit(op: string, a: Value, b: Value) { return this.error("TypeError", `unsupported types for ${DUNDER[op] ?? op}: '${this.name(a)}', '${this.name(b)}'`); }
  private big(op: string, a: number | bigint, b: number | bigint): Value {
    const [x, y] = [BigInt(a), BigInt(b)];
    const zero = () => { if (y === BigInt(0)) throw this.error("ZeroDivisionError", "divide by zero"); };
    const floor = () => { const q = x / y; return x % y !== BigInt(0) && x < BigInt(0) !== y < BigInt(0) ? q - BigInt(1) : q; };
    switch (op) {
      case "+": return Vm.small(x + y);
      case "-": return Vm.small(x - y);
      case "*": return Vm.small(x * y);
      case "/": zero(); return this.f(Number(x) / Number(y));
      case "//": zero(); return Vm.small(floor());
      case "%": zero(); return Vm.small(x - floor() * y);
      case "&": return Vm.small(x & y);
      case "|": return Vm.small(x | y);
      case "^": return Vm.small(x ^ y);
      case "<<": case ">>":
        if (y < BigInt(0)) throw this.error("ValueError", "negative shift count");
        if (op === "<<" && y > BigInt(1e5)) this.room(Number(y) / 8);
        return Vm.small(op === "<<" ? x << y : x >> (y > BigInt(1e6) ? BigInt(1e6) : y));
      case "**":
        if (y < BigInt(0)) { if (x === BigInt(0)) throw this.error("ZeroDivisionError", "divide by zero"); return this.f(Number(x) ** Number(y)); }
        this.room((Number(y) * x.toString(2).length) / 8);
        return Vm.small(x ** y);
    }
    throw this.unfit(op, a, b);
  }
  /** Too much for the board's memory. */
  room(bytes: number) { if (bytes > this.board.heap * 0.6) throw this.error("MemoryError", `memory allocation failed, allocating ${Math.round(bytes)} bytes`); }
  private dunder(op: string, a: Value, b: Value): Value {
    const name = DUNDER[op];
    const f = a instanceof Obj ? a.cls.find(name) : undefined;
    if (f instanceof Func) return this.call(new Bound(a, f), [b]);
    const back = b instanceof Obj ? b.cls.find(`__r${name?.slice(2)}`) : undefined;
    return back instanceof Func ? this.call(new Bound(b, back), [a]) : MISSING;
  }
  un(op: string, v: Value): Value {
    const x = typeof v === "boolean" ? Number(v) : v;
    if (typeof x === "number") return op === "-" ? 0 - x : op === "~" ? Vm.small(~BigInt(x)) : x;
    if (typeof x === "bigint") return op === "-" ? Vm.small(-x) : op === "~" ? Vm.small(~x) : x;
    if (x instanceof Flt && op !== "~") return op === "-" ? new Flt(-x.v) : x;
    const name = { "-": "__neg__", "+": "__pos__", "~": "__invert__" }[op]!;
    const own = x instanceof Obj ? x.cls.find(name) : undefined;
    if (own instanceof Func) return this.call(new Bound(x, own), []);
    throw this.error("TypeError", `unsupported type for ${name}: '${this.name(v)}'`);
  }

  // ---- Comparing ----
  eq(a: Value, b: Value): boolean {
    if (a === b) return true;
    if (this.isNum(a) && this.isNum(b)) return typeof a === "bigint" || typeof b === "bigint" ? !(a instanceof Flt) && !(b instanceof Flt) ? BigInt(a as number) === BigInt(b as number) : this.num(a) === this.num(b) : this.num(a) === this.num(b);
    if (a instanceof Obj || b instanceof Obj) {
      const [x, y] = a instanceof Obj && a.cls.find("__eq__") ? [a, b] : [b, a];
      const f = x instanceof Obj ? x.cls.find("__eq__") : undefined;
      if (f instanceof Func) return this.truth(this.call(new Bound(x, f), [y]));
      const [p, q] = [this.raw(a), this.raw(b)];
      return p === a && q === b ? false : this.eq(p, q);
    }
    if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
    if (a instanceof Arr !== b instanceof Arr) return false;
    if ((a instanceof List && b instanceof List) || (a instanceof Tuple && b instanceof Tuple)) return a.a.length === b.a.length && a.a.every((v, k) => this.eq(v, b.a[k]));
    if (a instanceof Bytes && b instanceof Bytes) return a.d.length === b.d.length && a.d.every((v, k) => v === b.d[k]);
    if (a instanceof Dict && b instanceof Dict) return a.size === b.size && a.pairs().every(([k, v]) => { const other = b.get(k); return other !== undefined && this.eq(v, other); });
    if (a instanceof PySet && b instanceof PySet) return a.size === b.size && a.list().every((v) => b.has(v));
    if (a instanceof Bound && b instanceof Bound) return a.self === b.self && a.f === b.f;
    if (a instanceof Thing && b instanceof Thing) return a.data === b.data && (a.data !== null || a === b);
    return false;
  }
  /** Negative, zero or positive, or NaN when neither comes first. */
  private order(a: Value, b: Value, op: string): number {
    if (this.isNum(a) && this.isNum(b)) return typeof a === "bigint" || typeof b === "bigint" ? Number(a instanceof Flt || b instanceof Flt ? this.num(a) - this.num(b) : BigInt(a as number) - BigInt(b as number)) : this.num(a) - this.num(b);
    if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
    if (a instanceof Bytes && typeof b === "string") b = new Bytes([...new TextEncoder().encode(b)]);
    const [x, y] = a instanceof Bytes && b instanceof Bytes ? [a.d, b.d] : (a instanceof List && b instanceof List) || (a instanceof Tuple && b instanceof Tuple) ? [a.a, b.a] : [null, null];
    if (x && y) {
      for (let k = 0; k < Math.min(x.length, y.length); k += 1) if (!this.eq(x[k], y[k])) return this.order(x[k], y[k], op);
      return x.length - y.length;
    }
    throw this.unfit(op, a, b);
  }
  cmp(op: string, a: Value, b: Value): Value {
    if (typeof a === "number" && typeof b === "number") switch (op) { case "<": return a < b; case ">": return a > b; case "==": return a === b; case "!=": return a !== b; case "<=": return a <= b; case ">=": return a >= b; case "is": return a === b; case "is not": return a !== b; }
    switch (op) {
      case "==": return this.eq(a, b);
      case "!=": { const f = a instanceof Obj ? a.cls.find("__ne__") : undefined; return f instanceof Func ? this.call(new Bound(a, f), [b]) : !this.eq(a, b); }
      case "is": case "is not": return ((a ?? null) === (b ?? null) || (a instanceof Bytes && b instanceof Bytes && !a.d.length && !b.d.length && !a.mut && !b.mut) || (a instanceof Tuple && b instanceof Tuple && !a.a.length && !b.a.length)) === (op === "is");
      case "in": case "not in": return this.contains(b, a) === (op === "in");
    }
    if (a instanceof Obj || b instanceof Obj) {
      const own = this.dunderOrder(op, a, b);
      if (own !== MISSING) return own;
      [a, b] = [this.raw(a), this.raw(b)];
    }
    if (a instanceof PySet && b instanceof PySet) {
      const [small, large] = op[0] === "<" ? [a, b] : [b, a];
      return small.list().every((v) => large.has(v)) && (op.length > 1 || small.size < large.size);
    }
    const r = this.order(a, b, op);
    return op === "<" ? r < 0 : op === ">" ? r > 0 : op === "<=" ? r <= 0 : r >= 0;
  }
  private dunderOrder(op: string, a: Value, b: Value): Value {
    const f = a instanceof Obj ? a.cls.find(DUNDER[op]) : undefined;
    if (f instanceof Func) return this.call(new Bound(a, f), [b]);
    // The boards do not try it the other way round, so a > b needs a __gt__ of its own.
    const [x, y] = [this.raw(a), this.raw(b)];
    if (x instanceof Obj || y instanceof Obj) throw this.unfit(op, a, b);
    return MISSING;
  }
  contains(all: Value, v: Value): boolean {
    const f = all instanceof Obj ? all.cls.find("__contains__") : undefined;
    if (f instanceof Func) return this.truth(this.call(new Bound(all, f), [v]));
    all = this.raw(all);
    if (typeof all === "string") { if (typeof v !== "string") throw this.error("TypeError", `can't convert '${this.name(v)}' object to str implicitly`); return all.includes(v); }
    if (all instanceof Dict || all instanceof PySet) return all.has(v);
    if (all instanceof List || all instanceof Tuple) { this.time += all.a.length * 0.3e-6; return all.a.some((item) => this.eq(item, v)); }
    if (all instanceof Range) { if (!this.isNum(v)) return false; const k = (this.num(v) - all.from) / all.by; return Number.isInteger(k) && k >= 0 && k < all.size; }
    if (all instanceof Bytes && typeof v === "string") v = new Bytes([...new TextEncoder().encode(v)]);
    if (all instanceof Bytes) return typeof v === "number" ? all.d.includes(v) : v instanceof Bytes && String.fromCharCode(...all.d).includes(String.fromCharCode(...v.d));
    const it = this.iter(all);
    for (let item = this.next(it); item !== STOP; item = this.next(it)) if (this.eq(item, v)) return true;
    return false;
  }
  truth(v: Value): boolean {
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return v !== 0;
    if (v === null || v === undefined) return false;
    if (typeof v === "string") return v !== "";
    if (v instanceof Flt) return v.v !== 0;
    if (typeof v === "bigint") return v !== BigInt(0);
    if (v instanceof Obj) {
      const f = v.cls.find("__bool__") ?? v.cls.find("__len__");
      if (f instanceof Func) return this.truth(this.call(new Bound(v, f), []));
      return v.base === undefined ? true : this.truth(v.base);
    }
    const size = this.size(v);
    return size === null || size > 0;
  }
  /** How many are in it, or null for something that has no length. */
  size(v: Value): number | null {
    v = this.raw(v);
    if (typeof v === "string") return /[\ud800-\udfff]/.test(v) ? Array.from(v).length : v.length;
    if (v instanceof List || v instanceof Tuple) return v.a.length;
    if (v instanceof Bytes) return v.d.length;
    if (v instanceof Dict || v instanceof PySet || v instanceof Range) return v.size;
    return null;
  }
  /** What a dict or set goes by. */
  key(v: Value): unknown {
    if (typeof v === "string" || typeof v === "number" || v === null || typeof v === "bigint") return v;
    if (typeof v === "boolean") return Number(v);
    if (v instanceof Flt) return v.v;
    if (v instanceof Tuple) return `\0t${v.a.map((item) => { const key = this.key(item); return typeof key === "object" && key ? `#${idOf(key)}` : typeof key === "function" || typeof key === "symbol" ? String(key) : `${typeof key}:${String(key).length}:${String(key)}`; }).join(",")}`;
    if (v instanceof Bytes && !v.mut) return `\0b${v.d.join(",")}`;
    if (v instanceof List || v instanceof Dict || (v instanceof PySet && !v.frozen) || v instanceof Bytes || v instanceof Slice || v instanceof Range) throw this.error("TypeError", `unsupported type for __hash__: '${this.name(v)}'`);
    if (v instanceof PySet) return `\0s${v.list().map((item) => String(this.key(item))).sort().join(",")}`;
    if (v instanceof Obj) {
      const f = v.cls.find("__hash__");
      if (f instanceof Func) return `\0h${String(this.call(new Bound(v, f), []))}`;
      if (v.cls.find("__eq__") instanceof Func) throw this.error("TypeError", `unsupported type for __hash__: '${this.name(v)}'`);
    }
    return v instanceof Thing && typeof v.data === "object" ? v.data : v;
  }

  /** The number that decides where it goes in a dict or set, as MicroPython works it out. Values that go by where they are in memory get one that stays the same. */
  hash(v: Value): number {
    if (typeof v === "number") return v >>> 0;
    if (typeof v === "boolean") return Number(v);
    if (typeof v === "bigint") return Number(BigInt.asUintN(32, v));
    if (typeof v === "string" || v instanceof Bytes) {
      let h = 5381;
      for (const c of typeof v === "string" ? new TextEncoder().encode(v) : v.d) h = (Math.imul(h, 33) ^ c) >>> 0;
      return h & 0xffff || 1;
    }
    if (v instanceof Flt) return this.floatHash(v.v);
    if (v instanceof Tuple) return v.a.reduce((sum: number, item) => (sum + this.hash(item)) >>> 0, 0x3ffc);
    if (v instanceof PySet) return v.list().reduce((sum: number, item) => (sum + this.hash(item)) >>> 0, 0x7ffc);
    if (v instanceof Obj) { const f = v.cls.find("__hash__"); if (f instanceof Func) return this.int(this.call(new Bound(v, f), [])) >>> 0; if (v.base !== undefined) return this.hash(v.base); }
    return typeof v === "object" && v ? idOf(v instanceof Thing && typeof v.data === "object" && v.data ? v.data : v) : 0;
  }
  private floatHash(v: number): number {
    const view = new DataView(new ArrayBuffer(8));
    const { single } = this.board;
    if (single) view.setFloat32(0, v); else view.setFloat64(0, v);
    const bits = single ? BigInt(view.getUint32(0)) : view.getBigUint64(0);
    const [wide, frac, bias] = single ? [32, 23, 127] : [64, 52, 1023];
    const part = bits & ((BigInt(1) << BigInt(frac)) - BigInt(1));
    const power = Number((bits >> BigInt(frac)) & BigInt(single ? 255 : 2047)) - bias;
    const whole = part | (BigInt(1) << BigInt(frac));
    const rest = BigInt(frac - Math.min(frac, Math.max(0, power)));
    let out = power < 0 ? bits : power <= frac ? (whole >> rest) ^ (whole & ((BigInt(1) << rest) - BigInt(1))) : power < 31 ? whole << BigInt(power - frac) : whole;
    if (bits >> BigInt(wide - 1)) out = -out;
    // It has to fit in a small whole number.
    return Number(BigInt.asUintN(32, BigInt.asIntN(31, out)));
  }

  // ---- Going through things ----
  iter(v: Value): Value {
    if (v instanceof Iter || v instanceof Gen) return v;
    if (v instanceof Obj) {
      const f = v.cls.find("__iter__");
      if (f instanceof Func) return this.call(new Bound(v, f), []);
      if (v.cls.find("__getitem__") instanceof Func) { let k = 0; return new Iter(() => { try { return this.item(v, k++); } catch (error) { if (error instanceof PyError && error.value.cls.is(this.builtins.get("IndexError") as Cls)) return STOP; throw error; } }); }
      if (v.base !== undefined) return this.iter(v.base);
    }
    if (v instanceof Thing && v.cls.find("__next__")) return v;
    let k = 0;
    if (v instanceof List || v instanceof Tuple) return new Iter(() => (k < v.a.length ? v.a[k++] : STOP));
    if (typeof v === "string") { const list = Array.from(v); return new Iter(() => (k < list.length ? list[k++] : STOP)); }
    if (v instanceof Bytes) return new Iter(() => (k < v.d.length ? v.d[k++] : STOP));
    if (v instanceof Range) { const { size } = v; return new Iter(() => (k < size ? v.from + v.by * k++ : STOP)); }
    if (v instanceof Dict) { const list = v.pairs(); return new Iter(() => (k < list.length ? list[k++][0] : STOP)); }
    if (v instanceof PySet) { const list = v.list(); return new Iter(() => (k < list.length ? list[k++] : STOP)); }
    if (v instanceof Thing) { const f = v.cls.find("__iter__"); if (f instanceof Builtin) return f.fn(this, [v], new Map()); }
    throw this.error("TypeError", `'${this.name(v)}' object isn't iterable`);
  }
  next(it: Value): Value {
    if (it instanceof Iter) return it.next();
    try {
      if (it instanceof Gen) { if (it.state === "done") return STOP; return this.sync(() => this.resume(it, null, "next")); }
      return this.call(this.attr(it, "__next__"), []);
    } catch (error) {
      if (error instanceof PyError && error.value.cls.is(this.builtins.get("StopIteration") as Cls)) return STOP;
      throw error;
    }
  }
  list(v: Value): Value[] {
    const raw = this.raw(v);
    if (raw instanceof List || raw instanceof Tuple) return raw.a.slice();
    if (raw instanceof Range) this.room(raw.size * 4);
    const it = this.iter(v);
    const out: Value[] = [];
    for (let item = this.next(it); item !== STOP; item = this.next(it)) { out.push(item); if ((out.length & 1023) === 0) this.room(out.length * 4); this.time += 0.5e-6; }
    return out;
  }

  // ---- x[y] ----
  private place(size: number, key: Value, what: string): number {
    if (key instanceof Flt || !this.isNum(key)) throw this.error("TypeError", `${what} indices must be integers, not ${this.name(key)}`);
    const k = Number(key) < 0 ? Number(key) + size : Number(key);
    if (k < 0 || k >= size) throw this.error("IndexError", `${what} index out of range`);
    return k;
  }
  /** The places a slice names. */
  cut(size: number, { a, b, c }: Slice): number[] {
    const by = c === null ? 1 : this.int(c);
    if (by === 0) throw this.error("ValueError", "slice step can't be zero");
    const at = (v: Value, other: number) => { if (v === null) return other; let k = this.int(v); if (k < 0) k += size; return by > 0 ? Math.min(size, Math.max(0, k)) : Math.min(size - 1, Math.max(-1, k)); };
    const [from, to] = by > 0 ? [at(a, 0), at(b, size)] : [at(a, size - 1), at(b, -1)];
    const out: number[] = [];
    for (let k = from; by > 0 ? k < to : k > to; k += by) out.push(k);
    return out;
  }
  item(v: Value, key: Value): Value {
    if (v instanceof List && typeof key === "number") { const k = key < 0 ? key + v.a.length : key; if (k >= 0 && k < v.a.length) return v.a[k]; }
    if (v instanceof Obj) { const f = v.cls.find("__getitem__"); if (f instanceof Func) return this.call(new Bound(v, f), [key]); v = this.raw(v); }
    if (v instanceof Dict) {
      const out = v.get(key);
      if (out === undefined) throw this.error("KeyError", key);
      return out;
    }
    // Texts can only be cut in steps of 1 on these boards.
    if (key instanceof Slice && key.c !== null && key.c !== 1 && (typeof v === "string" || v instanceof Bytes || v instanceof Tuple)) throw this.error("NotImplementedError", "only slices with step=1 (aka None) are supported");
    if (typeof v === "string") { const list: ArrayLike<string> = /[\ud800-\udfff]/.test(v) ? Array.from(v) : v; return key instanceof Slice ? this.cut(list.length, key).map((k) => list[k]).join("") : list[this.place(list.length, key, "string")]; }
    if (v instanceof Arr) return key instanceof Slice ? new Arr(this.cut(v.a.length, key).map((k) => v.a[k]), v.kind, v.cls, v.one) : v.a[this.place(v.a.length, key, "array")];
    if (v instanceof List) return key instanceof Slice ? new List(this.cut(v.a.length, key).map((k) => v.a[k])) : v.a[this.place(v.a.length, key, "list")];
    if (v instanceof Tuple) return key instanceof Slice ? new Tuple(this.cut(v.a.length, key).map((k) => v.a[k])) : v.a[this.place(v.a.length, key, "tuple")];
    if (v instanceof View && key instanceof Slice) { const places = this.cut(v.d.length, key); return new View(v.d, places[0] ?? 0, places.length, v.mut); }
    if (v instanceof Bytes) return key instanceof Slice ? new Bytes(this.cut(v.d.length, key).map((k) => v.d[k]), v.mut) : v.d[this.place(v.d.length, key, v.mut ? "bytearray" : "bytes")];
    if (v instanceof Range) {
      if (!(key instanceof Slice)) return v.from + v.by * this.place(v.size, key, "range");
      const list = this.cut(v.size, key);
      const by = v.by * (key.c === null ? 1 : this.int(key.c));
      const from = v.from + v.by * (list[0] ?? 0);
      return new Range(from, from + by * list.length, by);
    }
    if (v instanceof Thing) { const f = v.cls.find("__getitem__"); if (f instanceof Builtin) return f.fn(this, [v, key], new Map()); }
    throw this.error("TypeError", `'${this.name(v)}' object isn't subscriptable`);
  }
  setItem(v: Value, key: Value, value: Value): void {
    if (v instanceof Obj) { const f = v.cls.find("__setitem__"); if (f instanceof Func) { this.call(new Bound(v, f), [key, value]); return; } v = this.raw(v); }
    if (v instanceof Dict) { v.set(key, value); if ((v.size & 255) === 0) this.room(v.size * 12); return; }
    if (v instanceof List || (v instanceof Bytes && v.mut)) {
      const all: Value[] = v instanceof List ? v.a : v.d;
      const [what, one] = v instanceof Arr ? ["array", v.one] : v instanceof List ? ["list", (item: Value) => item] : ["bytearray", (item: Value) => this.int(item) & 255];
      if (!(key instanceof Slice)) { all[this.place(all.length, key, what)] = one(value); return; }
      const places = this.cut(all.length, key);
      if (value === null || (typeof value !== "object" && typeof value !== "string")) throw this.error("TypeError", `object '${this.name(value)}' isn't a tuple or list`);
      const fresh = this.list(value).map(one);
      if (v instanceof View) { if (fresh.length !== places.length) throw this.error("ValueError", "lhs and rhs should be compatible"); fresh.forEach((item, k) => { all[places[k]] = item; }); return; }
      if (key.c === null || key.c === 1) all.splice(places[0] ?? this.cut(all.length + 1, new Slice(key.a, null, null))[0] ?? all.length, places.length, ...fresh);
      else throw this.error("NotImplementedError");
      return;
    }
    if (v instanceof Thing) { const f = v.cls.find("__setitem__"); if (f instanceof Builtin) { f.fn(this, [v, key, value], new Map()); return; } }
    throw this.error("TypeError", `'${this.name(v)}' object doesn't support item assignment`);
  }
  delItem(v: Value, key: Value): void {
    if (v instanceof Obj) { const f = v.cls.find("__delitem__"); if (f instanceof Func) { this.call(new Bound(v, f), [key]); return; } v = this.raw(v); }
    if (v instanceof Dict) { if (!v.delete(key)) throw this.error("KeyError", key); return; }
    if (v instanceof List) { if (key instanceof Slice) { if (key.c !== null && key.c !== 1) throw this.error("NotImplementedError"); const gone = new Set(this.cut(v.a.length, key)); v.a = v.a.filter((_, k) => !gone.has(k)); } else if (!v.a.length) throw this.error("IndexError", "pop from empty list"); else v.a.splice(this.place(v.a.length, key, "list"), 1); return; }
    throw this.error("TypeError", `'${this.name(v)}' object doesn't support item deletion`);
  }

  // ---- x.y ----
  find(v: Value, name: string): Value {
    if (v instanceof Mod) {
      const found = v.d.get(name);
      if (found === undefined && v.lacks.has(name)) throw this.lacks(`${v.name}.${name}`);
      return found ?? (v.d.has(name) ? null : name === "__name__" ? v.name : MISSING);
    }
    if (v instanceof Super) {
      const mro = v.obj instanceof Cls ? v.obj.mro : (v.obj as Obj).cls.mro;
      for (const cls of mro.slice(mro.indexOf(v.cls) + 1)) { const found = cls.d.get(name); if (found !== undefined) return this.tie(v.obj, found, cls); }
      if (name === "__init__") return new Builtin("__init__", (_, args) => { const { obj } = v; if (obj instanceof Obj && obj.cls.is(this.kinds.BaseException)) obj.args = args; else if (obj instanceof Obj) this.fillBase(obj, args, new Map()); return null; });
      return MISSING;
    }
    if (v instanceof Cls) {
      if (name === "__name__") return v.name;
      const found = v.find(name);
      if (found === undefined) return name === "__bases__" ? new Tuple(v.bases) : MISSING;
      if (found instanceof Builtin && v.native && v !== this.kinds.object) {
        // Taken from the class, it still needs a value of that kind to work on.
        return new Builtin(found.name, (vm, args, kw) => {
          if (args.length && !vm.type(args[0]).is(v)) throw vm.error("TypeError", `argument should be a '${v.name}' not a '${vm.name(args[0])}'`);
          return found.fn(vm, args, kw);
        }, found.cost);
      }
      return found instanceof ClassM ? new Bound(v, found.f) : found instanceof Static ? found.f : found;
    }
    if (v instanceof Obj) {
      const own = v.d.get(name);
      if (own !== undefined) return own;
      for (const cls of v.cls.mro) { const found = cls.d.get(name); if (found !== undefined) return this.tie(v, found, cls); }
      if (name === "__dict__") { const d = new Dict(this); for (const [k, item] of v.d) d.set(k, item); return d; }
      if (name === "args" && v.cls.is(this.kinds.BaseException)) return new Tuple(v.args);
      if (name === "value" && v.cls.is(this.kinds.BaseException)) return v.args[0] ?? null;
      if (name === "errno" && v.cls.is(this.kinds.OSError)) return v.args[0] ?? null;
    } else {
      const found = this.type(v).find(name);
      if (found !== undefined) return this.tie(v, found, this.type(v));
      if (v instanceof Tuple && v.names?.includes(name)) return v.a[v.names.indexOf(name)];
      if (name === "__name__" && (v instanceof Func || v instanceof Builtin)) return v instanceof Func ? v.code.name : v.name;
      if (v instanceof Bound && name === "__name__") return this.find(v.f, name);
      if (v instanceof Slice && ["start", "stop", "step"].includes(name)) return { start: v.a, stop: v.b, step: v.c }[name as "start"];
    }
    if (name === "__class__") return this.type(v);
    if (v instanceof Obj) { const f = v.cls.find("__getattr__"); if (f instanceof Func) return this.call(new Bound(v, f), [name]); }
    return MISSING;
  }
  private tie(self: Value, found: Value, cls: Cls): Value {
    if (found instanceof Func) return new Bound(self, found);
    if (found instanceof Builtin) return new Bound(cls.native && self instanceof Obj && self.base !== undefined ? self.base : self, found);
    if (found instanceof Static) return found.f;
    if (found instanceof ClassM) return new Bound(self instanceof Cls ? self : this.type(self), found.f);
    if (found instanceof Prop) return this.call(found.get, [self]);
    if (found instanceof Field) return found.get(this, this.raw(self));
    return found;
  }
  attr(v: Value, name: string): Value {
    const found = this.find(v, name);
    if (found !== MISSING) return found;
    throw this.error("AttributeError", v instanceof Cls ? `type object '${v.name}' has no attribute '${name}'` : v instanceof Mod ? `'module' object has no attribute '${name}'` : `'${v instanceof Super ? "super" : this.name(v)}' object has no attribute '${name}'`);
  }
  setAttr(v: Value, name: string, value: Value): void {
    if (v instanceof Obj) {
      const found = v.cls.find(name);
      if (found instanceof Prop) { if (!found.set) throw this.error("AttributeError", `'${this.name(v)}' object has no attribute '${name}'`); this.call(found.set, [v, value]); return; }
      if (found instanceof Field && found.set) return found.set(this, this.raw(v), value);
      v.d.set(name, value);
      return;
    }
    if (v instanceof Cls && !v.native) { v.d.set(name, value); if (value instanceof Func) value.owner ??= v; return; }
    if (v instanceof Mod) { v.d.set(name, value); return; }
    const field = this.type(v).find(name);
    if (field instanceof Field && field.set) return field.set(this, v, value);
    throw this.error("AttributeError", v instanceof Cls ? `type object '${v.name}' has no attribute '${name}'` : `'${this.name(v)}' object has no attribute '${name}'`);
  }
  private delAttr(v: Value, name: string) {
    const d = v instanceof Obj || v instanceof Mod || (v instanceof Cls && !v.native) ? v.d : null;
    if (!d?.delete(name)) throw this.error("AttributeError", `'${this.name(v)}' object has no attribute '${name}'`);
  }

  // ---- Calling ----
  private bind(fn: Func, args: Value[], kw: Map<string, Value>): Frame {
    const { code } = fn;
    const frame = new Frame(code, fn.globals, fn.globals, fn.cells, fn);
    const { locals } = frame;
    const { params, plain, rest, named } = code;
    if (args.length > plain && rest < 0) throw this.error("TypeError", `${code.name}() takes ${plain} positional arguments but ${args.length} were given`);
    const places = plain === params.length ? null : params.flatMap((item, k) => (item.star || item.only ? [] : [k]));
    for (let k = 0; k < Math.min(plain, args.length); k += 1) locals[places ? places[k] : k] = args[k];
    if (rest >= 0) locals[rest] = new Tuple(args.slice(plain));
    if (named >= 0) locals[named] = new Dict(this, undefined, [...kw.keys()].filter((name) => !params.some((item) => item.name === name && !item.star)).length);
    for (const [name, value] of kw) {
      const k = params.findIndex((item) => item.name === name && !item.star);
      if (k < 0) { if (named < 0) throw this.error("TypeError", `unexpected keyword argument '${name}'`); (locals[named] as Dict).set(name, value); continue; }
      if (locals[k] !== MISSING) throw this.error("TypeError", `function got multiple values for argument '${name}'`);
      locals[k] = value;
    }
    for (let n = 0; n < params.length; n += 1) {
      if (locals[n] !== MISSING) continue;
      const item = params[n];
      const at = (places ? places.indexOf(n) : n) - (plain - fn.defaults.length);
      if (item.only) { if (!fn.only.has(item.name)) throw this.error("TypeError", `function missing keyword-only argument`); locals[n] = fn.only.get(item.name); } else if (at >= 0) locals[n] = fn.defaults[at];
      else throw this.error("TypeError", kw.size ? `function missing required positional argument #${n}` : `${code.name}() takes ${plain - fn.defaults.length} positional arguments but ${args.length} were given`);
    }
    for (const [local, cell] of code.fills) frame.cells[cell].v = locals[local];
    return frame;
  }
  private push(frame: Frame) {
    if (this.frames.length >= this.board.deepest) throw this.error("RuntimeError", "maximum recursion depth exceeded");
    this.time += FRAME_COST * this.board.slow;
    this.frames.push(frame);
  }
  /** Starts a call. The answer is given at once, or LATER when a function of the program has to run first. */
  begin(f: Value, args: Value[], kw: Map<string, Value>): Value {
    for (;;) {
      if (f instanceof Bound) { args = [f.self, ...args]; f = f.f; continue; }
      if (f instanceof Func) {
        const frame = this.bind(f, args, kw);
        if (f.code.generator) return new Gen(frame);
        this.push(frame);
        return LATER;
      }
      if (f instanceof Builtin) { this.time += f.cost * 1e-6 * this.board.slow; const out = f.fn(this, args, kw); return this.wait ? LATER : out; }
      if (f instanceof Cls) return this.construct(f, args, kw);
      if (f instanceof Obj) { const own = f.cls.find("__call__"); if (own instanceof Func) { args = [f, ...args]; f = own; continue; } }
      if (f instanceof Thing) { const own = f.cls.find("__call__"); if (own instanceof Builtin) { args = [f, ...args]; f = own; continue; } }
      throw this.error("TypeError", `'${this.name(f)}' object isn't callable`);
    }
  }
  private construct(cls: Cls, args: Value[], kw: Map<string, Value>): Value {
    if (cls.native && cls.make) return cls.make(this, args, kw);
    if (cls.native && !cls.is(this.kinds.BaseException) && cls !== this.kinds.object) throw this.error("TypeError", `can't create '${cls.name}' instances`);
    const obj = new Obj(cls);
    if (cls.is(this.kinds.BaseException)) obj.args = args;
    const init = cls.find("__init__");
    if (init instanceof Func) {
      const frame = this.bind(init, [obj, ...args], kw);
      if (init.code.generator) return obj;
      this.push(frame);
      frame.how = "init";
      frame.extra = obj;
      return LATER;
    }
    if (cls.is(this.kinds.BaseException)) return obj;
    // Values for a class that has no __init__ are let through without a word, as on the board.
    this.fillBase(obj, args, kw);
    return obj;
  }
  private fillBase(obj: Obj, args: Value[], kw: Map<string, Value>): boolean {
    const native = obj.cls.mro.find((item) => item.native && item.make && item !== this.kinds.object);
    if (!native) return false;
    obj.base = native.make!(this, args, kw);
    return true;
  }
  /** Calls something and waits for the answer. Meant for short work in between, such as the key of a sort. */
  call(f: Value, args: Value[], kw = new Map<string, Value>()): Value { return this.sync(() => this.begin(f, args, kw)); }
  private sync(start: () => Value): Value {
    const base = this.frames.length;
    const out = start();
    if (this.wait && this.frames.length === base) return this.sit();
    if (out !== LATER) return out;
    const top = this.frames[base];
    const { how } = top;
    const { extra } = top;
    // Everything above this one ends before it does.
    const marker = this.markers.push({ base, how, extra }) - 1;
    this.nested += 1;
    try {
      this.loop(Infinity, base);
      return this.result;
    } finally { this.nested -= 1; this.markers.length = marker; }
  }
  private readonly markers: { base: number; how: Frame["how"]; extra: Value }[] = [];
  /** Waits right here, while something in between is running. */
  private sit(): Value {
    const wait = this.wait!;
    this.wait = null;
    if (wait.until === Infinity && !wait.ready?.()) throw this.error("NotImplementedError", "waiting for input here");
    if (wait.step) while (this.time < wait.until && !wait.ready?.()) this.time = Math.min(wait.until, this.time + wait.step());
    else if (wait.until !== Infinity) this.time = Math.max(this.time, wait.until);
    return wait.result?.() ?? null;
  }
  /** Runs a function of the program as soon as it can, in between two steps of what is running, and lets go of its answer. */
  interrupt(f: Value, args: Value[]) {
    const depth = this.frames.length;
    const held = this.wait;
    this.wait = null;
    let out: Value;
    // One that cannot even be called, as it takes another number of things, is told like any other mistake in it.
    try { out = this.begin(f, args, new Map()); } catch (error) {
      if (!(error instanceof PyError)) throw error;
      this.board.say(this.report(error.value));
      this.onCallback(error.value);
      this.wait = held;
      return;
    }
    if (out === LATER && this.frames.length > depth) { const frame = this.frames[depth]; frame.how = "drop"; frame.held = held; } else this.wait = held;
  }

  // ---- Generators ----
  resume(gen: Gen, value: Value, how: "next" | "for" | "from"): Value {
    if (gen.state === "running") throw this.error("ValueError", "generator already executing");
    if (gen.state === "done") throw this.error("StopIteration");
    if (gen.state === "new" && value !== null) throw this.error("TypeError", "can't send non-None value to a just-started generator");
    this.push(gen.frame);
    if (gen.state === "waiting") gen.frame.s.push(value);
    gen.state = "running";
    gen.frame.how = how;
    return LATER;
  }
  /** Raises a mistake at the place where a generator waits. */
  hurt(gen: Gen, error: Obj, how: "next" | "for" | "from" = "next"): Value {
    if (gen.state === "done") throw this.error("StopIteration");
    if (gen.state === "new") { gen.state = "done"; throw new PyError(error); }
    const { frame } = gen;
    this.push(frame);
    gen.state = "running";
    frame.how = how;
    const inner = frame.s[frame.s.length - 1];
    if (frame.code.op[frame.pc] === O.YIELD_FROM && inner instanceof Gen && inner.state === "waiting") return this.hurt(inner, error, "from");
    this.pending = error;
    return LATER;
  }
  private pending: Obj | null = null;

  // ---- The loop ----
  run(until: number) {
    if (this.done || this.halted) { this.idle(until); return; }
    try { this.loop(until, -1); } catch (error) {
      if (!(error instanceof Halt)) throw error;
      this.halted = error.why;
      this.frames = [];
      this.done = true;
    }
    if (this.done) this.idle(until);
  }
  /** The program has ended. Timers it left behind go on. */
  private idle(until: number) {
    if (this.halted) { this.time = Math.max(this.time, until); return; }
    while (this.nextEvent <= until && !this.halted) {
      this.time = Math.max(this.time, this.nextEvent);
      try {
        this.event();
        this.loop(Infinity, 0);
      } catch (error) { if (!(error instanceof Halt)) throw error; this.halted = error.why; this.frames = []; }
    }
    this.time = Math.max(this.time, until);
  }

  private loop(until: number, base: number) {
    let steps = 0;
    for (;;) {
      try {
        while (this.frames.length > base) {
          if (!this.nested) {
            if (this.time >= this.nextEvent) this.event();
            if (this.time >= until || this.stopped) return;
          } else if ((steps += 1) > 3e7) throw new Halt("endless");
          if (this.wait) {
            const { wait } = this;
            if (wait.ready?.() || this.time >= wait.until) {
              this.wait = null;
              this.frames[this.frames.length - 1].s.push(wait.result?.() ?? null);
            } else if (this.nested) { const value = this.sit(); this.frames[this.frames.length - 1].s.push(value); } else this.time = Math.max(this.time, Math.min(until, wait.until, this.nextEvent, wait.step ? this.time + wait.step() : Infinity));
            continue;
          }
          if (this.pending) { const error = this.pending; this.pending = null; throw new PyError(error); }
          if (this.step()) return;
        }
        return;
      } catch (error) {
        const known = this.known(error);
        this.unwind(known, base);
        if (this.done) return;
      }
    }
  }
  /** Mistakes of the app's own language that stand for one of the program's. */
  private known(error: unknown): Obj {
    if (error instanceof PyError) return error.value;
    if (error instanceof RangeError && /call stack|array length|string length|BigInt/i.test(error.message)) return this.error(/call stack/i.test(error.message) ? "RuntimeError" : "MemoryError", /call stack/i.test(error.message) ? "maximum recursion depth exceeded" : "memory allocation failed").value;
    // A value of the wrong kind that a built-in function choked on. MicroPython calls that a TypeError as well.
    if (error instanceof TypeError || error instanceof SyntaxError) return this.error("TypeError", "argument has wrong type").value;
    throw error;
  }
  private unwind(error: Obj, base: number) {
    for (;;) {
      const frame = this.frames[this.frames.length - 1];
      if (!frame || this.frames.length <= base) throw new PyError(error);
      const { line } = frame;
      // Passed on from the same function, it keeps the line where it came up.
      if (error.trace.at(-1)?.frame !== frame) error.trace.push({ line, name: frame.code.name, file: frame.code.file, frame });
      const handler = frame.tries.pop();
      if (handler) {
        frame.s.length = handler.s;
        frame.withs.length = handler.withs;
        frame.bad.length = handler.bad;
        frame.bad.push(error);
        frame.pc = handler.to;
        return;
      }
      this.frames.pop();
      if (frame.gen) frame.gen.state = "done";
      if (frame.how === "drop") {
        // What goes wrong in a callback is told, and the program goes on.
        this.board.say(this.report(error));
        this.onCallback(error);
        this.wait = frame.held;
        if (this.frames.length <= base) return;
        return;
      }
      if (!this.frames.length) {
        this.done = true;
        if (error.cls.name === "SystemExit") { if (error.args.length && error.args[0] !== null && error.args[0] !== 0) this.board.say(`${this.str(error.args[0])}\n`); return; }
        this.ended = error;
        this.board.say(this.report(error));
        return;
      }
    }
  }
  onCallback: (error: Obj) => void = () => undefined;
  report(error: Obj): string { return `Traceback (most recent call last):\n${error.trace.slice().reverse().map(({ line, name, file }) => `  File "${file || "main.py"}", line ${line}, in ${name}\n`).join("")}${this.words(error)}\n`; }
  words(error: Obj): string { const text = this.str(error); return `${error.cls.name}: ${text}`; }

  private lookup(name: string, globals: Map<string, Value>): Value {
    const v = globals.get(name) ?? (globals.has(name) ? null : undefined);
    if (v !== undefined) return v;
    const b = this.builtins.get(name);
    if (b !== undefined) return b;
    // The compiler of the board knows this one by itself: X = const(5) needs no import.
    if (name === "const") return CONST;
    throw this.error("NameError", `name '${name}' isn't defined`);
  }
  /** Hands an answer to whoever called. True when the loop that was started for it is over. */
  private give(frame: Frame, value: Value): boolean {
    const { how } = frame;
    const mark = this.markers[this.markers.length - 1];
    if (how === "init") { if (value !== null) throw this.error("TypeError", `__init__() should return None, not '${this.name(value)}'`); value = frame.extra; }
    else if (how === "class") value = this.finishClass(frame);
    else if (how === "drop") { this.wait = frame.held; return !this.frames.length; }
    if (mark && this.frames.length === mark.base) { this.result = value; return true; }
    const caller = this.frames[this.frames.length - 1];
    if (!caller) { this.done = true; return true; }
    caller.s.push(value);
    return false;
  }
  private finishClass(frame: Frame): Cls {
    const { name, bases } = frame.extra as { name: string; bases: Cls[] };
    const cls = new Cls(name, bases.length ? bases : [this.kinds.object], false);
    for (const [key, value] of frame.names) {
      if (key === "__module__") continue;
      cls.d.set(key, value);
      for (const f of value instanceof Prop ? [value.get, value.set] : value instanceof Static || value instanceof ClassM ? [value.f] : [value]) if (f instanceof Func) f.owner ??= cls;
    }
    return cls;
  }

  /** One small step. True when the loop is over. */
  private step(): boolean {
    const f = this.frames[this.frames.length - 1];
    const { code, s, pc } = f;
    const op = code.op[pc];
    const arg = code.arg[pc];
    const line = code.line[pc];
    f.line = line;
    if (line !== this.line && !code.file) { this.line = line; this.onLine(line); if (this.stopped && !this.nested) return true; }
    this.ran[code.from + pc] = 1;
    this.time += COST[op] * 1e-6 * this.board.slow;
    switch (op) {
      case O.CONST: s.push(arg); break;
      case O.NAME: { const id = arg as string; const v = f.names.get(id); s.push(v !== undefined ? v : f.names.has(id) ? null : this.lookup(id, f.globals)); break; }
      case O.GLOBAL: s.push(this.lookup(arg as string, f.globals)); break;
      case O.LOCAL: { const v = f.locals[arg as number]; if (v === MISSING) throw this.error("NameError", "local variable referenced before assignment"); s.push(v); break; }
      case O.CELL: { const { v } = f.cells[arg as number]; if (v === MISSING) throw this.error("NameError", "local variable referenced before assignment"); s.push(v); break; }
      case O.SET_NAME: f.names.set(arg as string, s.pop()); break;
      case O.SET_GLOBAL: f.globals.set(arg as string, s.pop()); break;
      case O.SET_LOCAL: f.locals[arg as number] = s.pop(); break;
      case O.SET_CELL: f.cells[arg as number].v = s.pop(); break;
      case O.DEL_NAME: case O.DEL_GLOBAL: if (!(op === O.DEL_NAME ? f.names : f.globals).delete(arg as string)) throw this.error("KeyError", arg); break;
      case O.DEL_LOCAL: if (f.locals[arg as number] === MISSING) throw this.error("NameError", "local variable referenced before assignment"); f.locals[arg as number] = MISSING; break;
      case O.DEL_CELL: f.cells[arg as number].v = MISSING; break;
      case O.ATTR: s.push(this.attr(s.pop(), arg as string)); break;
      case O.SET_ATTR: { const o = s.pop(); this.setAttr(o, arg as string, s.pop()); break; }
      case O.DEL_ATTR: this.delAttr(s.pop(), arg as string); break;
      case O.ITEM: { const k = s.pop(); s.push(this.item(s.pop(), k)); break; }
      case O.SET_ITEM: { const k = s.pop(); const o = s.pop(); this.setItem(o, k, s.pop()); break; }
      case O.DEL_ITEM: { const k = s.pop(); this.delItem(s.pop(), k); break; }
      case O.POP: s.pop(); break;
      case O.DUP: s.push(s[s.length - 1]); break;
      case O.DUP2: s.push(s[s.length - 2], s[s.length - 1]); break;
      case O.ROT2: { const a = s.pop(); const b = s.pop(); s.push(a, b); break; }
      case O.ROT3: { const a = s.pop(); const b = s.pop(); const c = s.pop(); s.push(a, c, b); break; }
      case O.BIN: { const b = s.pop(); s.push(this.bin(arg as string, s.pop(), b)); break; }
      case O.AUG: { const b = s.pop(); s.push(this.aug(arg as string, s.pop(), b)); break; }
      case O.UN: s.push(this.un(arg as string, s.pop())); break;
      case O.NOT: s.push(!this.truth(s.pop())); break;
      case O.CMP: { const b = s.pop(); s.push(this.cmp(arg as string, s.pop(), b)); break; }
      case O.JUMP: f.pc = arg as number; return false;
      case O.IF_NOT: if (!this.truth(s.pop())) { f.pc = arg as number; return false; } break;
      case O.IF: if (this.truth(s.pop())) { f.pc = arg as number; return false; } break;
      case O.IF_NOT_KEEP: if (!this.truth(s[s.length - 1])) { f.pc = arg as number; return false; } s.pop(); break;
      case O.IF_KEEP: if (this.truth(s[s.length - 1])) { f.pc = arg as number; return false; } s.pop(); break;
      case O.ROUND: if (!code.file) this.onRound(); if (this.stopped && !this.nested) { f.pc += 1; return true; } break;
      case O.CALL: {
        const { count, names } = arg as CallShape;
        const kw = new Map<string, Value>();
        if (names.length) { const given = s.splice(s.length - names.length); names.forEach((name, k) => { if (kw.has(name)) throw this.error("TypeError", `function got multiple values for argument '${name}'`); kw.set(name, given[k]); }); }
        const args = count ? s.splice(s.length - count) : [];
        return this.launch(f, s.pop(), args, kw);
      }
      case O.CALL_MANY: {
        const kw = new Map<string, Value>();
        for (const [k, v] of (s.pop() as Dict).pairs()) { if (typeof k !== "string") throw this.error("TypeError", "keywords must be strings"); kw.set(k, v); }
        const args = (s.pop() as List).a;
        return this.launch(f, s.pop(), args, kw);
      }
      case O.LIST: s.push(new List(arg ? s.splice(s.length - (arg as number)) : [])); break;
      case O.TUPLE: s.push(new Tuple((arg as number) < 0 ? (s.pop() as List).a : arg ? s.splice(s.length - (arg as number)) : [])); break;
      case O.SET: s.push(new PySet(this, (arg as number) < 0 ? (s.pop() as List).a : arg ? s.splice(s.length - (arg as number)) : [], false, Math.max(0, arg as number))); break;
      case O.DICT: { const all = arg ? s.splice(s.length - 2 * (arg as number)) : []; const d = new Dict(this, undefined, all.length / 2); for (let k = 0; k < all.length; k += 2) d.set(all[k], all[k + 1]); s.push(d); break; }
      case O.SLICE: { const c = s.pop(); const b = s.pop(); s.push(new Slice(s.pop(), b, c)); break; }
      case O.ADD_LIST: { const v = s.pop(); const { a } = s[s.length - (arg as number)] as List; a.push(v); if ((a.length & 1023) === 0) this.room(a.length * 4); break; }
      case O.ADD_SET: { const v = s.pop(); (s[s.length - (arg as number)] as PySet).add(v); break; }
      case O.ADD_DICT: { const v = s.pop(); const k = s.pop(); (s[s.length - (arg as number)] as Dict).set(k, v); break; }
      case O.EXTEND: { const v = this.list(s.pop()); (s[s.length - 1] as List).a.push(...v); break; }
      case O.MERGE: { const v = this.raw(s.pop()); if (!(v instanceof Dict)) throw this.error("TypeError", "argument must be a mapping"); for (const [k, item] of v.pairs()) (s[s.length - 1] as Dict).set(k, item); break; }
      case O.UNPACK: {
        const all = this.list(s.pop());
        if (all.length < (arg as number)) throw this.error("ValueError", `need more than ${all.length} values to unpack`);
        if (all.length > (arg as number)) throw this.error("ValueError", `too many values to unpack (expected ${arg})`);
        s.push(...all.reverse());
        break;
      }
      case O.UNPACK_REST: {
        const [before, after] = arg as [number, number];
        const all = this.list(s.pop());
        if (all.length < before + after) throw this.error("ValueError", `need more than ${all.length} values to unpack`);
        s.push(...all.slice(all.length - after).reverse(), new List(all.slice(before, all.length - after)), ...all.slice(0, before).reverse());
        break;
      }
      case O.ITER: s.push(this.iter(s.pop())); break;
      case O.FOR: {
        const it = s[s.length - 1];
        if (it instanceof Gen && it.state !== "done") { this.resume(it, null, "for"); return false; }
        const own = it instanceof Thing ? it.cls.find("__next__") : undefined;
        if (own instanceof Builtin) {
          // One that waits, as for a message, hands over what came once it is there.
          const out = own.fn(this, [it], new Map());
          if (this.wait) { f.pc += 1; return false; }
          s.push(out);
          break;
        }
        const v = it instanceof Gen ? STOP : this.next(it);
        if (v === STOP) { s.pop(); f.pc = arg as number; return false; }
        s.push(v);
        break;
      }
      case O.TRY: f.tries.push({ to: arg as number, s: s.length, withs: f.withs.length, bad: f.bad.length }); break;
      case O.TRY_END: f.tries.pop(); break;
      case O.RAISE: {
        if (!arg) { for (let k = this.frames.length - 1; k >= 0; k -= 1) { const { bad } = this.frames[k]; if (bad.length) throw new PyError(bad[bad.length - 1]); } throw this.error("RuntimeError", "no active exception to reraise"); }
        let v = s.pop();
        if (v instanceof Cls && v.is(this.kinds.BaseException)) v = this.call(v, []);
        if (!(v instanceof Obj) || !v.cls.is(this.kinds.BaseException)) throw this.error("TypeError", "exceptions must derive from BaseException");
        v.trace = [];
        throw new PyError(v);
      }
      case O.MATCHES: {
        const kinds = s.pop();
        const { cls } = f.bad[f.bad.length - 1];
        s.push((kinds instanceof Tuple ? kinds.a : [kinds]).some((kind) => kind instanceof Cls && cls.is(kind)));
        break;
      }
      case O.CAUGHT: s.push(f.bad[f.bad.length - 1]); break;
      case O.CAUGHT_END: f.bad.pop(); break;
      case O.AGAIN: throw new PyError(f.bad.pop()!);
      case O.FUNCTION: {
        const made = arg as MakeFunction;
        const only = made.only.length ? s.splice(s.length - made.only.length) : [];
        const defaults = made.defaults ? s.splice(s.length - made.defaults) : [];
        s.push(new Func(made.code, f.globals, defaults, new Map(made.only.map((name, k) => [name, only[k]])), made.from.map((k) => f.cells[k])));
        break;
      }
      case O.CLASS: {
        const { name, bases: count } = arg as { name: string; bases: number };
        const bases = count ? s.splice(s.length - count) : [];
        const body = s.pop() as Func;
        for (const base of bases) if (!(base instanceof Cls)) throw this.error("TypeError", `type '${this.name(base)}' isn't an acceptable base type`);
        const frame = new Frame(body.code, f.globals, new Map(), body.cells, null);
        f.pc += 1;
        this.push(frame);
        frame.how = "class";
        frame.extra = { name, bases };
        return false;
      }
      case O.IMPORT: s.push(this.import(arg as string)); break;
      case O.IMPORT_NAME: {
        const mod = s.pop() as Mod;
        if (!arg) { s.push(mod); break; }
        const v = mod.d.get(arg as string) ?? this.mods.get(`${mod.name}.${arg as string}`);
        if (v === undefined) throw this.error("ImportError", `can't import name ${arg as string}`);
        s.push(v);
        break;
      }
      case O.IMPORT_ALL: for (const [k, v] of (s.pop() as Mod).d) if (!k.startsWith("_")) f.names.set(k, v); break;
      case O.YIELD: { const v = s.pop(); f.pc += 1; return this.hand(f, v); }
      case O.YIELD_FROM: {
        const sent = s.pop();
        const it = s[s.length - 1];
        if (it instanceof Gen) {
          if (it.state === "done") { s[s.length - 1] = null; break; }
          this.resume(it, it.state === "new" ? null : sent, "from");
          return false;
        }
        if (sent !== null) throw this.error("AttributeError", `'${this.name(it)}' object has no attribute 'send'`);
        const v = this.next(it);
        if (v === STOP) { s[s.length - 1] = null; break; }
        return this.hand(f, v);
      }
      case O.AWAIT: {
        const v = s.pop();
        if (v instanceof Gen || v instanceof Iter) { s.push(v); break; }
        const own = v instanceof Obj ? v.cls.find("__iter__") ?? v.cls.find("__await__") : undefined;
        if (own instanceof Func) { s.push(this.call(new Bound(v, own), [])); break; }
        throw this.error("TypeError", `'${this.name(v)}' object isn't iterable`);
      }
      case O.RETURN: {
        const v = s.pop();
        this.frames.pop();
        const { gen } = f;
        if (!gen) return this.give(f, v);
        gen.state = "done";
        const mark = this.markers[this.markers.length - 1];
        const caller = this.frames[this.frames.length - 1];
        if (f.how === "from") { caller.s[caller.s.length - 1] = v; caller.pc += 1; return false; }
        if (f.how === "for") { caller.s.pop(); caller.pc = caller.code.arg[caller.pc] as number; return false; }
        const stop = v === null ? this.error("StopIteration") : this.error("StopIteration", v);
        if (mark && this.frames.length === mark.base) throw stop;
        throw stop;
      }
      case O.FORMAT: {
        const { conv, spec } = arg as { conv: string; spec: boolean };
        const how = spec ? (s.pop() as string) : "";
        const v = s.pop();
        s.push(this.format(conv === "r" ? this.repr(v) : conv === "s" ? this.str(v) : v, how));
        break;
      }
      case O.JOIN: s.push(s.splice(s.length - (arg as number)).join("")); break;
      case O.ENTER: {
        const mgr = s[s.length - 1];
        const enter = this.attr(mgr, arg ? "__aenter__" : "__enter__");
        this.attr(mgr, arg ? "__aexit__" : "__exit__");
        s.push(this.call(enter, []));
        break;
      }
      case O.ENTERED: { const v = s.pop(); f.withs.push(s.pop()); s.push(v); break; }
      case O.LEAVE: case O.LEAVE_LATER: s.push(this.call(this.attr(f.withs.pop(), op === O.LEAVE ? "__exit__" : "__aexit__"), [null, null, null])); break;
      case O.LEAVE_BAD: { const error = f.bad[f.bad.length - 1]; s.push(this.call(this.attr(f.withs.pop(), arg ? "__aexit__" : "__exit__"), [error.cls, error, null])); break; }
    }
    f.pc += 1;
    return false;
  }
  private launch(f: Frame, callee: Value, args: Value[], kw: Map<string, Value>): boolean {
    const out = this.begin(callee, args, kw);
    f.pc += 1;
    if (out !== LATER) f.s.push(out);
    return false;
  }
  /** A generator gives a value and waits. */
  private hand(f: Frame, v: Value): boolean {
    const gen = f.gen!;
    this.frames.pop();
    gen.state = "waiting";
    const mark = this.markers[this.markers.length - 1];
    if (f.how === "from") return this.hand(this.frames[this.frames.length - 1], v);
    if (mark && this.frames.length === mark.base) { this.result = v; return true; }
    const caller = this.frames[this.frames.length - 1];
    caller.s.push(v);
    if (f.how === "for") caller.pc += 1;
    return false;
  }
  private aug(op: string, a: Value, b: Value): Value {
    if (typeof a === "number" && typeof b === "number") return this.bin(op, a, b);
    if (a instanceof List && op === "+") { a.a.push(...(a instanceof Arr ? this.list(b).map(a.one) : this.list(b))); this.room(a.a.length * 4); return a; }
    if (a instanceof Bytes && a.mut && op === "+") { a.d.push(...(b instanceof Bytes ? b.d : this.list(b).map((v) => this.int(v)))); this.room(a.d.length); return a; }
    if (a instanceof PySet && b instanceof PySet && op === "|") { b.list().forEach((v) => a.add(v)); return a; }
    if (a instanceof Obj) { const own = a.cls.find(`__i${DUNDER[op].slice(2)}`); if (own instanceof Func) return this.call(new Bound(a, own), [b]); }
    return this.bin(op, a, b);
  }
  import(path: string): Mod {
    const known = this.mods.get(path);
    if (known) return known;
    const made = this.board.module(this, path);
    if (!made) throw this.error("ImportError", `no module named '${path}'`);
    this.mods.set(path, made);
    return made;
  }
  /** A module that is itself written in Python. */
  written(name: string, tree: O.Made): Mod {
    const mod = new Mod(name);
    mod.d.set("__name__", name);
    this.sync(() => { this.push(new Frame(tree.main, mod.d, mod.d, [], null)); return LATER; });
    return mod;
  }

  // ---- As text ----
  str(v: Value): string {
    if (typeof v === "string") return v;
    if (v instanceof Obj) {
      const own = v.cls.find("__str__");
      if (own instanceof Func) { const text = this.call(new Bound(v, own), []); return typeof text === "string" ? text : this.str(text); }
      if (v.cls.is(this.kinds.BaseException) && !(v.cls.find("__repr__") instanceof Func)) {
        if (v.cls.is(this.kinds.OSError) && typeof v.args[0] === "number" && v.args.length === 1) { const word = ERRNO[v.args[0]]; return word ? `[Errno ${v.args[0]}] ${word}` : String(v.args[0]); }
        return v.args.length === 0 ? "" : v.args.length === 1 ? this.str(v.args[0]) : this.repr(new Tuple(v.args));
      }
      if (v.base !== undefined && !(v.cls.find("__repr__") instanceof Func)) return this.str(v.base);
    }
    return this.repr(v);
  }
  repr: (v: Value) => string = () => "";
  format: (v: Value, spec: string) => string = () => "";
}
export const DUNDER: Record<string, string> = { "+": "__add__", "-": "__sub__", "*": "__mul__", "/": "__truediv__", "//": "__floordiv__", "%": "__mod__", "**": "__pow__", "@": "__matmul__", "&": "__and__", "|": "__or__", "^": "__xor__", "<<": "__lshift__", ">>": "__rshift__", "<": "__lt__", ">": "__gt__", "<=": "__le__", ">=": "__ge__", "==": "__eq__" };
const CONST = new Builtin("const", (_, [v]) => v, 0);
export const ERRNO: Record<number, string> = { 1: "EPERM", 2: "ENOENT", 5: "EIO", 9: "EBADF", 11: "EAGAIN", 12: "ENOMEM", 13: "EACCES", 17: "EEXIST", 19: "ENODEV", 20: "ENOTDIR", 21: "EISDIR", 22: "EINVAL", 28: "ENOSPC", 98: "EADDRINUSE", 103: "ECONNABORTED", 104: "ECONNRESET", 105: "ENOBUFS", 106: "EISCONN", 107: "ENOTCONN", 110: "ETIMEDOUT", 111: "ECONNREFUSED", 112: "EADDRINUSE", 113: "EHOSTUNREACH", 114: "EALREADY", 115: "EINPROGRESS", 116: "ETIMEDOUT", 118: "EHOSTUNREACH", 119: "EINPROGRESS", 128: "ENOTCONN" };
export type { Code, Fn };
