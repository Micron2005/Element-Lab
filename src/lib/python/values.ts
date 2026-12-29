import type { Code } from "./compile";
import type { Vm } from "./vm";

/** What a Python program works with. Whole numbers are plain numbers (or bigint when they are huge), text is plain text, None is null. */
export type Value = unknown;
export type Fn = (vm: Vm, args: Value[], kw: Map<string, Value>) => Value;

export class Flt { constructor(readonly v: number) {} }
export class Bytes { constructor(public d: number[], readonly mut = false) {} }
export class List { constructor(public a: Value[]) {} }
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
  trace: { line: number; name: string; file: string }[] = [];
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
export class Mod { d = new Map<string, Value>(); constructor(readonly name: string) {} }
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

export class Dict {
  private readonly m = new Map<unknown, [Value, Value]>();
  constructor(private readonly vm: Vm, readonly cls?: Cls) {}
  get size() { return this.m.size; }
  get(k: Value): Value { return this.m.get(this.vm.key(k))?.[1]; }
  set(k: Value, v: Value) { const key = this.vm.key(k); const old = this.m.get(key); if (old) old[1] = v; else this.m.set(key, [k, v]); }
  has(k: Value) { return this.m.has(this.vm.key(k)); }
  delete(k: Value) { return this.m.delete(this.vm.key(k)); }
  clear() { this.m.clear(); }
  pairs(): [Value, Value][] { return [...this.m.values()]; }
}
export class PySet {
  private readonly m = new Map<unknown, Value>();
  constructor(private readonly vm: Vm, list: Value[] = [], readonly frozen = false) { list.forEach((v) => this.add(v)); }
  get size() { return this.m.size; }
  add(v: Value) { const key = this.vm.key(v); if (!this.m.has(key)) this.m.set(key, v); }
  has(v: Value) { return this.m.has(this.vm.key(v)); }
  delete(v: Value) { return this.m.delete(this.vm.key(v)); }
  clear() { this.m.clear(); }
  list() { return [...this.m.values()]; }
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
