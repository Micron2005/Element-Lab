import type { Code } from "./compile";
import type { Vm } from "./vm";

/** What a Python program works with. Whole numbers are plain numbers (or bigint when they are huge), text is plain text, None is null. */
export type Value = unknown;
export type Fn = (vm: Vm, args: Value[], kw: Map<string, Value>) => Value;

export class Flt { constructor(readonly v: number) {} }
export class Bytes { constructor(public d: number[], readonly mut = false) {} }
/** A window on bytes that belong to something else: what is changed here changes there. */
export class View extends Bytes {
  constructor(of: number[], from: number, size: number, mut: boolean) {
    super(new Proxy([] as number[], {
      get: (_, key) => (key === "length" ? size : typeof key === "string" && /^\d+$/.test(key) ? (Number(key) < size ? of[from + Number(key)] : undefined) : Reflect.get(Array.prototype, key)),
      set: (_, key, value: number) => { if (typeof key === "string" && /^\d+$/.test(key) && Number(key) < size) of[from + Number(key)] = value; return true; },
      has: (_, key) => typeof key === "string" && /^\d+$/.test(key) && Number(key) < size,
    }), mut);
  }
}
export class List { constructor(public a: Value[]) {} }
/** A list of numbers of one size each, as the array module makes it. */
export class Arr extends List { constructor(a: Value[], readonly kind: string, readonly cls: Cls, /** Makes a number fit. */ readonly one: (v: Value) => Value) { super(a); } }
export class Tuple { names?: string[]; cls?: Cls; constructor(readonly a: Value[]) {} }
export class Range { constructor(readonly from: number, readonly to: number, readonly by: number) {} get size() { return Math.max(0, Math.ceil((this.to - this.from) / this.by)); } }
export class Slice { constructor(readonly a: Value, readonly b: Value, readonly c: Value) {} }
export class Cell { v: Value = MISSING; }
export class Cls {
  /** Itself first, then what it builds on. */
  mro: Cls[];
  d = new Map<string, Value>();
  /** How a value of a built-in kind is made. */
  make?: Fn;
  constructor(readonly name: string, readonly bases: Cls[] = [], readonly native = true) { this.mro = [this, ...merge(bases)]; }
  find(name: string): Value { for (const { d } of this.mro) { const v = d.get(name); if (v !== undefined) return v; } return undefined; }
  is(other: Cls) { return this.mro.includes(other); }
}
/** Left to right, with what several share coming last. */
function merge(bases: Cls[]): Cls[] {
  const all = bases.flatMap((base) => base.mro);
  return all.filter((item, k) => all.lastIndexOf(item) === k);
}
export class Obj {
  d = new Map<string, Value>();
  /** For a class that builds on a built-in kind: the value of that kind. */
  base: Value = undefined;
  /** For mistakes: what they were raised with, and where they came by. */
  args: Value[] = [];
  trace: { line: number; name: string; file: string; frame?: object }[] = [];
  constructor(readonly cls: Cls) {}
}
export class Func { owner: Cls | null = null; constructor(readonly code: Code, readonly globals: Map<string, Value>, readonly defaults: Value[], readonly only: Map<string, Value>, readonly cells: Cell[]) {} }
export class Builtin { constructor(readonly name: string, readonly fn: Fn, /** Microseconds it takes on a Pico, on top of the call. */ readonly cost = 1) {} }
export class Bound { constructor(readonly self: Value, readonly f: Value) {} }
export class Prop { constructor(readonly get: Value, readonly set: Value = null) {} }
export class Static { constructor(readonly f: Value) {} }
export class ClassM { constructor(readonly f: Value) {} }
/** Something about a built-in value that reads like x.y. */
export class Field { constructor(readonly get: (vm: Vm, self: Value) => Value, readonly set?: (vm: Vm, self: Value, value: Value) => void) {} }
export class Super { constructor(readonly cls: Cls, readonly obj: Value) {} }
export class Mod { d = new Map<string, Value>(); /** What it has on a real board and not here. */ lacks = new Set<string>(); constructor(readonly name: string) {} }
export class Iter { constructor(readonly next: () => Value, readonly kind = "iterator") {} }
/** A value of a kind that is made elsewhere, such as a pin. */
export class Thing<T = unknown> { constructor(readonly cls: Cls, readonly data: T) {} }
export const STOP: unique symbol = Symbol("stop");
export const MISSING: unique symbol = Symbol("missing");
/** The answer comes later: something else has to run, or time has to pass, first. */
export const LATER: unique symbol = Symbol("later");

const ids = new WeakMap<object, number>();
let last = 0x20000000;
export const idOf = (v: object): number => { let id = ids.get(v); if (!id) ids.set(v, (id = last += 16)); return id; };

interface Held { key: unknown; k: Value; v: Value; hash: number }
const GONE = Symbol("gone");
const ROOMS = [0, 2, 4, 6, 8, 10, 12, 17, 23, 29, 37, 47, 59, 73, 97, 127, 167, 223, 293, 389, 521, 691, 919, 1223, 1627, 2161, 3229, 4831, 7243, 10861, 16273, 24407, 36607, 54907];
/**
 * What dicts and sets keep their things in. MicroPython does not remember which came first: each has a place that follows
 * from what it is, or the next free one. So going through a dict on a board gives another order than Python on a computer.
 */
class Places {
  private readonly m = new Map<unknown, Held>();
  private t: (Held | typeof GONE | null)[];
  constructor(protected readonly vm: Vm, room: number, private readonly ordered = false) { this.t = new Array(ordered ? 0 : room).fill(null); }
  get size() { return this.m.size; }
  protected held(k: Value) { return this.m.get(this.vm.key(k)); }
  protected put(k: Value, v: Value, fresh = true) {
    const key = this.vm.key(k);
    const old = this.m.get(key);
    if (old) { if (fresh) old.v = v; return; }
    const made = { key, k, v, hash: this.ordered ? 0 : this.vm.hash(k) };
    this.m.set(key, made);
    if (!this.ordered) this.place(made);
  }
  private place(made: Held) {
    for (;;) {
      const { t } = this;
      const start = t.length ? made.hash % t.length : 0;
      let free = -1;
      for (let n = 0; n < t.length; n += 1) {
        const at = (start + n) % t.length;
        if (t[at] === GONE) { if (free < 0) free = at; } else if (t[at] === null) { t[free < 0 ? at : free] = made; return; }
      }
      if (free >= 0) { t[free] = made; return; }
      const want = t.length + 1;
      this.t = new Array(ROOMS.find((room) => room >= want) ?? Math.floor(want * 1.5) | 1).fill(null);
      for (const one of t) if (one && one !== GONE) this.place(one);
    }
  }
  has(k: Value) { return this.m.has(this.vm.key(k)); }
  delete(k: Value, mark = false) {
    const old = this.held(k);
    if (!old) return false;
    this.m.delete(old.key);
    if (this.ordered) return true;
    const at = this.t.indexOf(old);
    this.t[at] = !mark && this.t[(at + 1) % this.t.length] === null ? null : GONE;
    return true;
  }
  clear() { this.m.clear(); this.t = []; }
  protected all(): Held[] { return this.ordered ? [...this.m.values()] : (this.t.filter((one) => one && one !== GONE) as Held[]); }
  /** The same things in the same places. */
  protected take(from: Places) {
    const twins = new Map<Held, Held>();
    this.m.clear();
    for (const [key, one] of from.m) { const twin = { ...one }; twins.set(one, twin); this.m.set(key, twin); }
    this.t = from.t.map((one) => (one && one !== GONE ? twins.get(one)! : one));
  }
}
export class Dict extends Places {
  constructor(vm: Vm, readonly cls?: Cls, room = 0) { super(vm, room, Boolean(cls)); }
  get(k: Value): Value { return this.held(k)?.v; }
  set(k: Value, v: Value) { this.put(k, v); }
  pairs(): [Value, Value][] { return this.all().map(({ k, v }) => [k, v]); }
  copy() { const out = new Dict(this.vm, this.cls); out.take(this); return out; }
}
export class PySet extends Places {
  constructor(vm: Vm, list: Value[] = [], readonly frozen = false, room = 0) { super(vm, room); list.forEach((v) => this.add(v)); }
  add(v: Value) { this.put(v, v, false); }
  list() { return this.all().map(({ k }) => k); }
  copy(frozen = this.frozen) { const out = new PySet(this.vm, [], frozen); out.take(this); return out; }
  become(other: PySet) { this.take(other); }
}
export class Frame {
  pc = 0;
  /** The line it is at. */
  line = 0;
  s: Value[] = [];
  locals: Value[];
  cells: Cell[];
  /** What to do when a mistake comes up: where to go on, and how much to let go of. */
  tries: { to: number; s: number; withs: number; bad: number }[] = [];
  withs: Value[] = [];
  bad: Obj[] = [];
  how: "call" | "init" | "drop" | "sync" | "class" | "next" | "for" | "from" = "call";
  /** The object that __init__ is filling, the class that is being made, or the generator this belongs to. */
  extra: Value = null;
  gen: Gen | null = null;
  /** For a callback: what the program was waiting for when it came. */
  held: Wait | null = null;
  constructor(readonly code: Code, readonly globals: Map<string, Value>, readonly names: Map<string, Value>, outer: Cell[], readonly fn: Func | null) {
    this.locals = new Array(code.locals.length).fill(MISSING);
    this.cells = [...code.cells.map(() => new Cell()), ...outer];
  }
}
export class Gen { state: "new" | "waiting" | "running" | "done" = "new"; constructor(readonly frame: Frame) { frame.gen = this; } }
export interface Wait { until: number; /** How long until it is worth looking again. */ step?: () => number; ready?: () => boolean; result?: () => Value }
/** A mistake on its way to whatever catches it. */
export class PyError extends Error { constructor(readonly value: Obj) { super(value.cls.name); } }
