import { type Arg, type Def, type Expr, type Gen, type Param, type Stmt, Wrong } from "./parse";
import { Flt, Bytes, type Value } from "./values";

/** Turns the tree into small steps, so that a program can be held at any moment while the circuit goes on. */

export const CONST = 0, NAME = 1, GLOBAL = 2, LOCAL = 3, CELL = 4, SET_NAME = 5, SET_GLOBAL = 6, SET_LOCAL = 7, SET_CELL = 8, DEL_NAME = 9, DEL_GLOBAL = 10, DEL_LOCAL = 11, DEL_CELL = 12,
  ATTR = 13, SET_ATTR = 14, DEL_ATTR = 15, ITEM = 16, SET_ITEM = 17, DEL_ITEM = 18, POP = 19, DUP = 20, DUP2 = 21, ROT2 = 22, ROT3 = 23, BIN = 24, UN = 25, CMP = 26, AUG = 27,
  JUMP = 28, IF_NOT = 29, IF = 30, IF_NOT_KEEP = 31, IF_KEEP = 32, CALL = 33, CALL_MANY = 34, LIST = 35, TUPLE = 36, SET = 37, DICT = 38, SLICE = 39, ADD_LIST = 40, ADD_SET = 41, ADD_DICT = 42, EXTEND = 43, MERGE = 44,
  UNPACK = 45, UNPACK_REST = 46, ITER = 47, FOR = 48, TRY = 49, TRY_END = 50, RAISE = 51, MATCHES = 52, CAUGHT = 53, CAUGHT_END = 54, AGAIN = 55, FUNCTION = 56, CLASS = 57, IMPORT = 58, IMPORT_NAME = 59, IMPORT_ALL = 60,
  YIELD = 61, YIELD_FROM = 62, RETURN = 63, FORMAT = 64, JOIN = 65, ENTER = 66, LEAVE = 67, LEAVE_BAD = 68, ROUND = 69, AWAIT = 70, ENTERED = 71, LEAVE_LATER = 72, NOT = 73;

export interface Code {
  name: string;
  op: number[];
  arg: unknown[];
  line: number[];
  /** Where in the whole program this begins, to keep count of what has run. */
  from: number;
  params: Param[];
  /** How many are given by place, and the places of *args and **kwargs. */
  plain: number;
  rest: number;
  named: number;
  locals: string[];
  /** Locals that functions inside use too, and those that come from outside. */
  cells: string[];
  free: string[];
  /** Which local fills a cell at the start. */
  fills: [local: number, cell: number][];
  generator: boolean;
  kind: "module" | "function" | "class";
  /** Not the person's own code but a module that comes with it. */
  file: string;
}
export interface MakeFunction { code: Code; defaults: number; only: string[]; from: number[] }
export interface CallShape { count: number; names: string[] }

type Block = { t: "loop"; again: Label; out: Label; pops: boolean } | { t: "try" } | { t: "finally"; body: Stmt[] } | { t: "caught"; name: string } | { t: "with"; later: boolean };
interface Label { at: number; uses: number[] }

/** Which names a function sets, and which it says belong elsewhere. */
class Scope {
  sets = new Set<string>();
  globals = new Set<string>();
  outers = new Set<string>();
  uses = new Set<string>();
  inner: Scope[] = [];
  cells = new Set<string>();
  free = new Set<string>();
  yields = false;
  later = false;
  constructor(readonly kind: Code["kind"], readonly parent: Scope | null) { parent?.inner.push(this); }
}

class Look {
  scopes = new Map<object, Scope>();
  constructor(private scope: Scope) {}
  within(key: object, kind: Code["kind"], work: () => void) { const was = this.scope; this.scope = new Scope(kind, was); this.scopes.set(key, this.scope); work(); this.scope = was; }
  def(def: Def) {
    for (const item of def.decorators) this.expr(item);
    for (const item of def.params) if (item.value) this.expr(item.value);
    this.within(def, "function", () => { for (const item of def.params) this.scope.sets.add(item.name); this.scope.later = def.async; this.body(def.body); if (def.async) this.scope.yields = true; });
  }
  body(list: Stmt[]) { for (const item of list) this.stmt(item); }
  set(e: Expr): void {
    if (e.t === "name") this.scope.sets.add(e.id);
    else if (e.t === "tuple" || e.t === "list") e.list.forEach((item) => this.set(item));
    else if (e.t === "star") this.set(e.e);
    else this.expr(e);
  }
  stmt(s: Stmt): void {
    const { scope } = this;
    switch (s.t) {
      case "expr": return this.expr(s.e);
      case "assign": this.expr(s.e); return s.to.forEach((item) => this.set(item));
      case "aug": this.expr(s.e); this.expr(s.to); return this.set(s.to);
      case "ifs": case "while": this.expr(s.test); this.body(s.body); return this.body(s.other);
      case "for": this.expr(s.of); this.set(s.to); this.body(s.body); return this.body(s.other);
      case "def": scope.sets.add(s.def.name); return this.def(s.def);
      case "class": scope.sets.add(s.name); s.decorators.forEach((e) => this.expr(e)); s.bases.forEach(({ e }) => this.expr(e)); return this.within(s, "class", () => this.body(s.body));
      case "return": if (scope.kind !== "function") throw new Wrong("returnOutside", s.line, s.col, "SyntaxError: 'return' outside function"); if (s.e) this.expr(s.e); return;
      case "global": case "nonlocal":
        for (const name of s.names) {
          if (scope.sets.has(name) || scope.uses.has(name)) throw new Wrong("globalLate", s.line, s.col, "SyntaxError: identifier redefined as global", name);
          (s.t === "global" ? scope.globals : scope.outers).add(name);
        }
        return;
      case "import": s.list.forEach((item) => scope.sets.add(item.as)); return;
      case "from": if (s.list === "*" && scope.kind !== "module") throw new Wrong("starImport", s.line, s.col, "SyntaxError: import * not at module level"); if (s.list !== "*") s.list.forEach((item) => scope.sets.add(item.as)); return;
      case "try": this.body(s.body); for (const item of s.excepts) { if (item.type) this.expr(item.type); if (item.as) scope.sets.add(item.as); this.body(item.body); } this.body(s.other); return this.body(s.last);
      case "raise": if (s.e) this.expr(s.e); if (s.from) this.expr(s.from); return;
      case "with": if (s.async && !scope.later) throw new Wrong("asyncOutside", s.line, s.col, "SyntaxError: async for/with outside async function"); for (const item of s.items) { this.expr(item.e); if (item.as) this.set(item.as); } return this.body(s.body);
      case "assert": this.expr(s.e); if (s.say) this.expr(s.say); return;
      case "del": s.list.forEach((item) => { if (item.t === "name") scope.sets.add(item.id); else this.expr(item); });
    }
  }
  expr(e: Expr): void {
    switch (e.t) {
      case "name": this.scope.uses.add(e.id); return;
      case "joined": for (const item of e.parts) if (typeof item !== "string") { this.expr(item.e); if (item.spec) this.expr(item.spec); } return;
      case "attr": return this.expr(e.of);
      case "item": this.expr(e.of); return this.expr(e.key);
      case "slice": for (const item of [e.a, e.b, e.c]) if (item) this.expr(item); return;
      case "call": this.expr(e.f); return e.args.forEach((item) => this.expr(item.e));
      case "bin": this.expr(e.a); return this.expr(e.b);
      case "un": return this.expr(e.a);
      case "cmp": this.expr(e.a); return e.rest.forEach(([, item]) => this.expr(item));
      case "and": case "or": case "list": case "tuple": case "set": return e.list.forEach((item) => this.expr(item));
      case "if": this.expr(e.test); this.expr(e.a); return this.expr(e.b);
      case "lambda": return this.def(e.def);
      case "dict": return e.list.forEach(([key, value]) => { this.expr(key); this.expr(value); });
      case "star": return this.expr(e.e);
      case "walrus": { this.expr(e.e); let { scope } = this; while (hidden.has(scope) && scope.parent) { scope.outers.add(e.id); scope = scope.parent; } scope.sets.add(e.id); if (scope.kind === "module") for (let at: Scope | null = this.scope; at && at !== scope; at = at.parent) { at.outers.delete(e.id); at.globals.add(e.id); } return; }
      case "yield": case "await":
        if (this.scope.kind !== "function" || (e.t === "await" && !this.scope.later)) throw new Wrong(e.t === "await" ? "awaitOutside" : "yieldOutside", e.line, e.col, "SyntaxError: 'yield' outside function");
        this.scope.yields = true;
        if (e.e) this.expr(e.e);
        return;
      case "comp":
        // Everything but the first list belongs to a small function of its own.
        this.expr(e.gens[0].of);
        this.within(e, "function", () => {
          hidden.add(this.scope);
          this.scope.sets.add(".0");
          if (e.kind === "gen") this.scope.yields = true;
          e.gens.forEach((gen, k) => { if (k) this.expr(gen.of); this.set(gen.to); gen.ifs.forEach((item) => this.expr(item)); });
          this.expr(e.e);
          if (e.value) this.expr(e.value);
        });
    }
  }
}
const hidden = new WeakSet<Scope>();

/** Finds for every name that is not set here the function around it that does. */
function settle(scope: Scope): void {
  for (const item of scope.inner) settle(item);
  for (const inner of scope.inner) for (const name of inner.free) {
    if (scope.kind === "function" && scope.sets.has(name) && !scope.globals.has(name) && !scope.outers.has(name)) scope.cells.add(name);
    else if (scope.kind !== "module") scope.free.add(name);
  }
  if (scope.kind === "module") return;
  for (const name of [...scope.uses, ...scope.sets, ...scope.outers]) {
    if (scope.globals.has(name) || (scope.sets.has(name) && !scope.outers.has(name))) continue;
    for (let at = scope.parent; at; at = at.parent) if (at.kind === "function" && at.sets.has(name) && !at.globals.has(name) && !at.outers.has(name)) { scope.free.add(name); break; }
  }
}

export interface Made { main: Code; size: number }
export function compile(tree: Stmt[], file = ""): Made {
  const top = new Scope("module", null);
  const look = new Look(top);
  look.body(tree);
  settle(top);
  // Of modules that come with it nobody asks what has run.
  const count = { size: file ? 2 ** 40 : 0, file };
  const main = new Maker("<module>", "module", top, look.scopes, count).finish(() => null, tree);
  return { main, size: count.size };
}

class Maker {
  private readonly code: Code;
  private readonly blocks: Block[] = [];
  private at = { line: 1, col: 1 };
  constructor(name: string, private readonly kind: Code["kind"], private readonly scope: Scope, private readonly scopes: Map<object, Scope>, private readonly count: { size: number; file: string }) {
    const local = kind === "function" ? [...scope.sets].filter((item) => !scope.globals.has(item) && !scope.outers.has(item)) : [];
    this.code = { name, op: [], arg: [], line: [], from: 0, params: [], plain: 0, rest: -1, named: -1, locals: local, cells: [...scope.cells], free: [...scope.free], fills: [], generator: scope.yields, kind, file: count.file };
  }
  private put(op: number, arg: unknown = 0): number { const { code } = this; code.op.push(op); code.arg.push(arg); code.line.push(this.at.line); return code.op.length - 1; }
  private label(): Label { return { at: -1, uses: [] }; }
  private jump(op: number, to: Label, more?: unknown) { to.uses.push(this.put(op, more ?? 0)); }
  private here(label: Label) { label.at = this.code.op.length; }
  private readonly labels: Label[] = [];
  private mark() { const label = this.label(); this.labels.push(label); return label; }

  finish(before: () => void, body: Stmt[], params: Param[] = []): Code {
    const { code } = this;
    code.params = params;
    code.plain = params.filter((item) => !item.star && !item.only).length;
    code.rest = params.findIndex((item) => item.star === 1);
    code.named = params.findIndex((item) => item.star === 2);
    // Values that are given come first, in the order in which they are given.
    code.locals = [...params.map((item) => item.name), ...code.locals.filter((item) => !params.some((param) => param.name === item))];
    code.fills = params.flatMap((item, k) => (code.cells.includes(item.name) ? [[k, code.cells.indexOf(item.name)] as [number, number]] : []));
    before();
    this.body(body);
    this.put(CONST, null);
    this.put(RETURN);
    for (const { at, uses } of this.labels) for (const k of uses) code.arg[k] = at;
    code.from = this.count.size;
    this.count.size += code.op.length;
    return code;
  }

  private place(name: string): ["name" | "global" | "local" | "cell", number] {
    const { code, scope, kind } = this;
    if (kind === "module") return ["name", 0];
    if (scope.globals.has(name)) return ["global", 0];
    const cell = code.cells.indexOf(name);
    if (cell >= 0) return ["cell", cell];
    const free = code.free.indexOf(name);
    if (free >= 0 && !(kind === "class" && scope.sets.has(name))) return ["cell", code.cells.length + free];
    if (kind === "class") return ["name", 0];
    const local = code.locals.indexOf(name);
    return local >= 0 ? ["local", local] : ["global", 0];
  }
  private load(name: string) { const [where, k] = this.place(name); this.put({ name: NAME, global: GLOBAL, local: LOCAL, cell: CELL }[where], where === "name" || where === "global" ? name : k); }
  private store(name: string) { const [where, k] = this.place(name); this.put({ name: SET_NAME, global: SET_GLOBAL, local: SET_LOCAL, cell: SET_CELL }[where], where === "name" || where === "global" ? name : k); }
  private drop(name: string) { const [where, k] = this.place(name); this.put({ name: DEL_NAME, global: DEL_GLOBAL, local: DEL_LOCAL, cell: DEL_CELL }[where], where === "name" || where === "global" ? name : k); }

  private body(list: Stmt[]) { for (const item of list) this.stmt(item); }
  /** Before leaving blocks early, what each of them still has to do. */
  private leave(from: number) {
    const kept = this.blocks.slice(from);
    for (let k = this.blocks.length - 1; k >= from; k -= 1) {
      const block = this.blocks[k];
      this.blocks.length = k;
      if (block.t === "try") this.put(TRY_END);
      else if (block.t === "finally") { this.put(TRY_END); this.body(block.body); } else if (block.t === "with") { this.put(TRY_END); this.exit(block.later); } else if (block.t === "caught") { this.put(CAUGHT_END); if (block.name) this.clear(block.name); }
      // What a loop still holds goes away with its function: nothing can lie between a break and its own loop.
    }
    this.blocks.push(...kept);
  }
  private clear(name: string) { this.put(CONST, null); this.store(name); this.drop(name); }
  private exit(later: boolean) { this.put(later ? LEAVE_LATER : LEAVE); if (later) this.wait(); this.put(POP); }
  private wait() { this.put(AWAIT); this.put(CONST, null); this.put(YIELD_FROM); }

  private stmt(s: Stmt): void {
    this.at = s;
    switch (s.t) {
      case "expr": this.expr(s.e); this.put(POP); return;
      case "assign": this.expr(s.e); s.to.forEach((item, k) => { if (k < s.to.length - 1) this.put(DUP); this.assign(item); }); return;
      case "aug": return this.aug(s);
      case "pass": this.put(JUMP, 0); { const here = this.mark(); here.uses.push(this.code.op.length - 1); this.here(here); } return;
      case "break": case "continue": {
        const k = this.blocks.findLastIndex((item) => item.t === "loop");
        const loop = this.blocks[k];
        if (loop?.t !== "loop") throw new Wrong("loopOutside", s.line, s.col, `SyntaxError: '${s.t}' outside loop`, s.t);
        this.leave(k + 1);
        if (s.t === "break" && loop.pops) this.put(POP);
        return this.jump(JUMP, s.t === "break" ? loop.out : loop.again);
      }
      case "ifs": {
        const [other, end] = [this.mark(), this.mark()];
        this.test(s.test, other, false);
        this.body(s.body);
        if (s.other.length) this.jump(JUMP, end);
        this.here(other);
        this.body(s.other);
        return this.here(end);
      }
      case "while": {
        const [again, other, out] = [this.mark(), this.mark(), this.mark()];
        this.here(again);
        const always = (s.test.t === "const" && s.test.v === true) || (s.test.t === "int" && Boolean(s.test.v));
        if (always) this.put(ROUND);
        else this.test(s.test, other, false);
        this.blocks.push({ t: "loop", again, out, pops: false });
        this.body(s.body);
        this.blocks.pop();
        this.at = s;
        this.jump(JUMP, again);
        this.here(other);
        this.body(s.other);
        return this.here(out);
      }
      case "for": {
        if (s.async) throw new Wrong("asyncFor", s.line, s.col, "async for");
        const [again, other, out] = [this.mark(), this.mark(), this.mark()];
        this.expr(s.of);
        this.put(ITER);
        this.here(again);
        this.jump(FOR, other);
        this.assign(s.to);
        this.blocks.push({ t: "loop", again, out, pops: true });
        this.body(s.body);
        this.blocks.pop();
        this.at = s;
        this.jump(JUMP, again);
        this.here(other);
        this.body(s.other);
        return this.here(out);
      }
      case "def": this.def(s.def); return this.store(s.def.name);
      case "class": {
        s.decorators.forEach((item) => this.expr(item));
        const code = new Maker(s.name, "class", this.scopes.get(s)!, this.scopes, this.count).finish(() => null, s.body);
        const bases = s.bases.filter((item) => !item.name);
        this.closure(code, 0, []);
        bases.forEach(({ e }) => this.expr(e));
        this.put(CLASS, { name: s.name, bases: bases.length });
        s.decorators.forEach(() => this.put(CALL, { count: 1, names: [] }));
        return this.store(s.name);
      }
      case "return":
        if (s.e) this.expr(s.e);
        else this.put(CONST, null);
        this.leave(0);
        this.put(RETURN);
        return;
      case "global": case "nonlocal":
        if (s.t === "nonlocal") for (const name of s.names) if (!this.code.free.includes(name)) throw new Wrong("nonlocal", s.line, s.col, "SyntaxError: no binding for nonlocal found", name);
        return;
      case "import":
        for (const { path, as } of s.list) { this.put(IMPORT, path); if (as === path.split(".")[0]) this.put(IMPORT_NAME, ""); this.store(as); }
        return;
      case "from":
        this.put(IMPORT, s.path);
        if (s.list === "*") { this.put(IMPORT_ALL); return; }
        for (const { name, as } of s.list) { this.put(DUP); this.put(IMPORT_NAME, name); this.store(as); }
        this.put(POP);
        return;
      case "try": return this.attempt(s);
      case "raise": if (s.e) this.expr(s.e); this.put(RAISE, s.e ? 1 : 0); return;
      case "with": return this.using(s, 0);
      case "assert": {
        const fine = this.mark();
        this.test(s.e, fine, true);
        this.put(GLOBAL, "AssertionError");
        if (s.say) this.expr(s.say);
        this.put(CALL, { count: s.say ? 1 : 0, names: [] });
        this.put(RAISE, 1);
        return this.here(fine);
      }
      case "del":
        for (const e of s.list) {
          if (e.t === "name") this.drop(e.id);
          else if (e.t === "attr") { this.expr(e.of); this.put(DEL_ATTR, e.name); } else if (e.t === "item") { this.expr(e.of); this.expr(e.key); this.put(DEL_ITEM); } else if (e.t === "tuple" || e.t === "list") this.stmt({ ...s, list: e.list }); else throw new Wrong("cannotSet", e.line, e.col, "SyntaxError: can't delete expression");
        }
    }
  }
  private attempt(s: Extract<Stmt, { t: "try" }>) {
    if (s.last.length) {
      const [bad, end] = [this.mark(), this.mark()];
      this.jump(TRY, bad);
      this.blocks.push({ t: "finally", body: s.last });
      if (s.excepts.length) this.attempt({ ...s, last: [] });
      else this.body(s.body);
      this.blocks.pop();
      this.put(TRY_END);
      this.body(s.last);
      this.jump(JUMP, end);
      this.here(bad);
      this.blocks.push({ t: "caught", name: "" });
      this.body(s.last);
      this.blocks.pop();
      this.put(AGAIN);
      return this.here(end);
    }
    const [bad, end] = [this.mark(), this.mark()];
    this.jump(TRY, bad);
    this.blocks.push({ t: "try" });
    this.body(s.body);
    this.blocks.pop();
    this.put(TRY_END);
    this.body(s.other);
    this.jump(JUMP, end);
    this.here(bad);
    for (const { type, as, body, line } of s.excepts) {
      const next = this.mark();
      this.at = { line, col: 1 };
      if (type) { this.expr(type); this.put(MATCHES); this.jump(IF_NOT, next); }
      if (as) { this.put(CAUGHT); this.store(as); }
      this.blocks.push({ t: "caught", name: as });
      this.body(body);
      this.blocks.pop();
      this.put(CAUGHT_END);
      if (as) this.clear(as);
      this.jump(JUMP, end);
      this.here(next);
    }
    this.put(AGAIN);
    this.here(end);
  }
  private using(s: Extract<Stmt, { t: "with" }>, k: number): void {
    if (k === s.items.length) return this.body(s.body);
    const { e, as } = s.items[k];
    const [bad, end, fine] = [this.mark(), this.mark(), this.mark()];
    this.expr(e);
    this.put(ENTER, s.async);
    if (s.async) this.wait();
    this.put(ENTERED);
    this.jump(TRY, bad);
    this.blocks.push({ t: "with", later: s.async });
    if (as) this.assign(as);
    else this.put(POP);
    this.using(s, k + 1);
    this.blocks.pop();
    this.put(TRY_END);
    this.exit(s.async);
    this.jump(JUMP, end);
    this.here(bad);
    // The place of what was entered, which was still to be stored when the block began.
    this.put(POP);
    this.put(LEAVE_BAD, s.async);
    if (s.async) this.wait();
    this.jump(IF, fine);
    this.put(AGAIN);
    this.here(fine);
    this.put(CAUGHT_END);
    this.here(end);
  }
  private aug(s: Extract<Stmt, { t: "aug" }>) {
    const { to, op, e } = s;
    if (to.t === "name") { this.load(to.id); this.expr(e); this.put(AUG, op); this.store(to.id); } else if (to.t === "attr") { this.expr(to.of); this.put(DUP); this.put(ATTR, to.name); this.expr(e); this.put(AUG, op); this.put(ROT2); this.put(SET_ATTR, to.name); } else if (to.t === "item") { this.expr(to.of); this.expr(to.key); this.put(DUP2); this.put(ITEM); this.expr(e); this.put(AUG, op); this.put(ROT3); this.put(SET_ITEM); }
  }
  /** The value lies on top. For x.y the owner goes above it, for x[y] the owner and the key. */
  private assign(e: Expr): void {
    if (e.t === "name") this.store(e.id);
    else if (e.t === "attr") { this.expr(e.of); this.put(SET_ATTR, e.name); } else if (e.t === "item") { this.expr(e.of); this.expr(e.key); this.put(SET_ITEM); } else if (e.t === "tuple" || e.t === "list") {
      const star = e.list.findIndex((item) => item.t === "star");
      if (star >= 0) this.put(UNPACK_REST, [star, e.list.length - star - 1]);
      else this.put(UNPACK, e.list.length);
      e.list.forEach((item) => this.assign(item.t === "star" ? item.e : item));
    } else throw new Wrong("cannotSet", e.line, e.col, "SyntaxError: can't assign to expression");
  }
  private closure(code: Code, defaults: number, only: string[]) {
    const from = code.free.map((name) => { const cell = this.code.cells.indexOf(name); return cell >= 0 ? cell : this.code.cells.length + this.code.free.indexOf(name); });
    this.put(FUNCTION, { code, defaults, only, from } satisfies MakeFunction);
  }
  private def(def: Def) {
    def.decorators.forEach((item) => this.expr(item));
    const code = new Maker(def.name, "function", this.scopes.get(def)!, this.scopes, this.count).finish(() => null, def.body, def.params);
    const plain = def.params.filter((item) => item.value && !item.only);
    const only = def.params.filter((item) => item.value && item.only);
    [...plain, ...only].forEach((item) => this.expr(item.value!));
    this.closure(code, plain.length, only.map((item) => item.name));
    def.decorators.forEach(() => this.put(CALL, { count: 1, names: [] }));
  }

  /** Goes to `to` when the answer is `when`, else on to what comes next. */
  private test(e: Expr, to: Label, when: boolean): void {
    if (e.t === "un" && e.op === "not") return this.test(e.a, to, !when);
    if (e.t === "and" || e.t === "or") {
      // One "no" ends an "and", one "yes" ends an "or".
      if ((e.t === "and") === !when) return e.list.forEach((item) => this.test(item, to, when));
      const past = this.mark();
      e.list.forEach((item, k) => (k < e.list.length - 1 ? this.test(item, past, !when) : this.test(item, to, when)));
      return this.here(past);
    }
    this.expr(e);
    this.jump(when ? IF : IF_NOT, to);
  }
  private expr(e: Expr): void {
    const was = this.at;
    this.at = e;
    this.value(e);
    this.at = was;
  }
  private value(e: Expr): void {
    switch (e.t) {
      case "const": this.put(CONST, e.ell ? ELLIPSIS : e.v); return;
      case "int": this.put(CONST, e.v); return;
      case "float": this.put(CONST, new Flt(e.v)); return;
      case "bytes": this.put(CONST, new Bytes([...e.v].map((c) => c.charCodeAt(0) & 255))); return;
      case "name": return this.load(e.id);
      case "joined":
        for (const item of e.parts) {
          if (typeof item === "string") { this.put(CONST, item); continue; }
          this.expr(item.e);
          if (item.spec) this.expr(item.spec);
          this.put(FORMAT, { conv: item.conv, spec: Boolean(item.spec) });
        }
        this.put(JOIN, e.parts.length);
        return;
      case "attr": this.expr(e.of); this.put(ATTR, e.name); return;
      case "item": this.expr(e.of); this.expr(e.key); this.put(ITEM); return;
      case "slice": for (const item of [e.a, e.b, e.c]) if (item) this.expr(item); else this.put(CONST, null); this.put(SLICE); return;
      case "call": return this.call(e.f, e.args);
      case "bin": this.expr(e.a); this.expr(e.b); this.put(BIN, e.op); return;
      case "un": this.expr(e.a); if (e.op === "not") this.put(NOT); else this.put(UN, e.op); return;
      case "cmp": {
        this.expr(e.a);
        if (e.rest.length === 1) { this.expr(e.rest[0][1]); this.put(CMP, e.rest[0][0]); return; }
        const [end, done] = [this.mark(), this.mark()];
        e.rest.forEach(([op, item], k) => {
          this.expr(item);
          if (k === e.rest.length - 1) { this.put(CMP, op); return; }
          // a < b < c: b is worked out once, and kept under the first answer.
          this.put(DUP);
          this.put(ROT3);
          this.put(CMP, op);
          this.jump(IF_NOT_KEEP, end);
        });
        this.jump(JUMP, done);
        this.here(end);
        this.put(ROT2);
        this.put(POP);
        return this.here(done);
      }
      case "and": case "or": {
        const end = this.mark();
        e.list.forEach((item, k) => { this.expr(item); if (k < e.list.length - 1) this.jump(e.t === "and" ? IF_NOT_KEEP : IF_KEEP, end); });
        return this.here(end);
      }
      case "if": {
        const [other, end] = [this.mark(), this.mark()];
        this.test(e.test, other, false);
        this.expr(e.a);
        this.jump(JUMP, end);
        this.here(other);
        this.expr(e.b);
        return this.here(end);
      }
      case "lambda": return this.def(e.def);
      case "list": case "tuple": case "set": {
        const op = { list: LIST, tuple: TUPLE, set: SET }[e.t];
        const star = e.list.find((item) => item.t === "star");
        // Python on a computer allows this. MicroPython does not.
        if (star) throw new Wrong("starHere", star.line, star.col, "SyntaxError: *x must be assignment target");
        e.list.forEach((item) => this.expr(item));
        this.put(op, e.list.length);
        return;
      }
      case "dict":
        e.list.forEach(([key, value]) => { this.expr(key); this.expr(value); });
        this.put(DICT, e.list.length);
        return;
      case "star": throw new Wrong("star", e.line, e.col, "SyntaxError: *x must be assignment target");
      case "walrus": this.expr(e.e); this.put(DUP); return this.store(e.id);
      case "yield":
        if (e.from) { this.expr(e.e!); this.put(ITER); this.put(CONST, null); this.put(YIELD_FROM); return; }
        if (e.e) this.expr(e.e);
        else this.put(CONST, null);
        this.put(YIELD);
        return;
      case "await": this.expr(e.e); return this.wait();
      case "comp": {
        const code = new Maker(`<${e.kind === "gen" ? "genexpr" : `${e.kind}comp`}>`, "function", this.scopes.get(e)!, this.scopes, this.count).comp(e);
        this.closure(code, 0, []);
        this.expr(e.gens[0].of);
        this.put(ITER);
        this.put(CALL, { count: 1, names: [] });
      }
    }
  }
  private comp(e: Extract<Expr, { t: "comp" }>): Code {
    this.at = e;
    return this.finish(() => {
      if (e.kind !== "gen") this.put({ list: LIST, set: SET, dict: DICT }[e.kind], 0);
      this.loops(e, e.gens, 0);
      if (e.kind !== "gen") this.put(RETURN);
    }, [], [{ name: ".0", value: null }]);
  }
  private loops(e: Extract<Expr, { t: "comp" }>, gens: Gen[], k: number): void {
    if (k === gens.length) {
      this.expr(e.e);
      if (e.kind === "gen") { this.put(YIELD); this.put(POP); } else if (e.kind === "dict") { this.expr(e.value!); this.put(ADD_DICT, k + 1); } else this.put(e.kind === "list" ? ADD_LIST : ADD_SET, k + 1);
      return;
    }
    const [again, out] = [this.mark(), this.mark()];
    if (k) { this.expr(gens[k].of); this.put(ITER); } else this.load(".0");
    this.here(again);
    this.jump(FOR, out);
    this.assign(gens[k].to);
    gens[k].ifs.forEach((item) => this.test(item, again, false));
    this.loops(e, gens, k + 1);
    this.jump(JUMP, again);
    this.here(out);
  }
  private many(list: { e: Expr; star: boolean }[]) {
    this.put(LIST, 0);
    for (const { e, star } of list) { this.expr(e); if (star) this.put(EXTEND); else this.put(ADD_LIST, 1); }
  }
  private call(f: Expr, args: Arg[]) {
    this.expr(f);
    if (!args.some((item) => item.star)) {
      args.forEach((item) => this.expr(item.e));
      const names = args.flatMap((item) => (item.name ? [item.name] : []));
      this.put(CALL, { count: args.length - names.length, names } satisfies CallShape);
      return;
    }
    this.many(args.filter((item) => !item.name && item.star !== 2).map((item) => ({ e: item.e, star: item.star === 1 })));
    this.put(DICT, 0);
    for (const item of args) {
      if (item.name) { this.put(CONST, item.name); this.expr(item.e); this.put(ADD_DICT, 1); } else if (item.star === 2) { this.expr(item.e); this.put(MERGE); }
    }
    this.put(CALL_MANY);
  }
}
export const ELLIPSIS: Value = { toString: () => "Ellipsis" };
