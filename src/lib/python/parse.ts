/** Reads MicroPython code into a tree. What real MicroPython cannot do either is refused here with a reason of its own. */

export class Wrong extends Error {
  /** `id` picks the words the reader sees. */
  constructor(readonly id: string, readonly line: number, readonly column: number, readonly raw: string, readonly name = "", readonly better = "") { super(raw); }
}
interface Token { t: "name" | "num" | "str" | "op" | "new" | "in" | "out" | "end"; v: string; line: number; col: number; value?: number | bigint; float?: boolean; bytes?: boolean; parts?: Part[] }
/** A text, or for f"…" the pieces between the texts. */
type Part = string | { code: string; line: number; col: number; conv: string; spec: Part[]; eq: string };

export type Expr = { line: number; col: number } & (
  | { t: "const"; v: null | boolean | string | "..." ; ell?: boolean } | { t: "int"; v: number | bigint } | { t: "float"; v: number } | { t: "bytes"; v: string }
  | { t: "name"; id: string } | { t: "joined"; parts: (string | { e: Expr; conv: string; spec: Expr | null })[] }
  | { t: "attr"; of: Expr; name: string } | { t: "item"; of: Expr; key: Expr } | { t: "slice"; a: Expr | null; b: Expr | null; c: Expr | null }
  | { t: "call"; f: Expr; args: Arg[] } | { t: "bin"; op: string; a: Expr; b: Expr } | { t: "un"; op: string; a: Expr } | { t: "cmp"; a: Expr; rest: [string, Expr][] }
  | { t: "and" | "or"; list: Expr[] } | { t: "if"; test: Expr; a: Expr; b: Expr } | { t: "lambda"; def: Def }
  | { t: "list" | "tuple" | "set"; list: Expr[] } | { t: "dict"; list: [Expr, Expr][] } | { t: "star"; e: Expr }
  | { t: "comp"; kind: "list" | "set" | "dict" | "gen"; e: Expr; value: Expr | null; gens: Gen[] } | { t: "walrus"; id: string; e: Expr } | { t: "yield"; e: Expr | null; from: boolean } | { t: "await"; e: Expr });
export interface Arg { e: Expr; name?: string; star?: 1 | 2 }
export interface Gen { to: Expr; of: Expr; ifs: Expr[] }
export interface Param { name: string; value: Expr | null; star?: 1 | 2; only?: boolean }
export interface Def { name: string; params: Param[]; body: Stmt[]; async: boolean; decorators: Expr[]; line: number; col: number }
export type Stmt = { line: number; col: number } & (
  | { t: "expr"; e: Expr } | { t: "assign"; to: Expr[]; e: Expr } | { t: "aug"; to: Expr; op: string; e: Expr } | { t: "pass" | "break" | "continue" }
  | { t: "ifs"; test: Expr; body: Stmt[]; other: Stmt[] } | { t: "while"; test: Expr; body: Stmt[]; other: Stmt[] } | { t: "for"; to: Expr; of: Expr; body: Stmt[]; other: Stmt[]; async: boolean }
  | { t: "def"; def: Def } | { t: "class"; name: string; bases: Arg[]; body: Stmt[]; decorators: Expr[] } | { t: "return"; e: Expr | null } | { t: "global" | "nonlocal"; names: string[] }
  | { t: "import"; list: { path: string; as: string }[] } | { t: "from"; path: string; list: { name: string; as: string }[] | "*" }
  | { t: "try"; body: Stmt[]; excepts: { type: Expr | null; as: string; body: Stmt[]; line: number }[]; other: Stmt[]; last: Stmt[] } | { t: "raise"; e: Expr | null; from: Expr | null }
  | { t: "with"; items: { e: Expr; as: Expr | null }[]; body: Stmt[]; async: boolean } | { t: "assert"; e: Expr; say: Expr | null } | { t: "del"; list: Expr[] });

export const KEYWORDS = new Set("False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield".split(" "));
const OPS = ["**=", "//=", ">>=", "<<=", "...", "->", ":=", "**", "//", "<<", ">>", "<=", ">=", "==", "!=", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "@=", ..."+-*/%@&|^~<>()[]{},:.;="];
const NAME = /[\p{L}_][\p{L}\p{N}_]*/uy;
const NUMBER = /0[xX][\da-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|(?:\d[\d_]*)?\.\d[\d_]*(?:[eE][+-]?\d+)?|\d[\d_]*\.?(?:[eE][+-]?\d+)?/y;

function unescape(raw: string, bytes: boolean, line: number, col: number): string {
  if (!raw.includes("\\")) return raw;
  return raw.replace(/\\(\r?\n|x[\da-fA-F]{2}|u[\da-fA-F]{4}|U[\da-fA-F]{8}|[0-7]{1,3}|[\s\S])/g, (all, c: string) => {
    const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"', a: "\x07", b: "\b", f: "\f", v: "\v", "\n": "", "\r\n": "" };
    if (c in simple) return simple[c];
    if (/^[0-7]/.test(c)) return String.fromCharCode(parseInt(c, 8));
    if (c.length > 1 && (c[0] === "x" || !bytes)) return String.fromCodePoint(parseInt(c.slice(1), 16));
    if (c === "x" || (!bytes && (c === "u" || c === "U"))) throw new Wrong("escape", line, col, "SyntaxError: invalid syntax");
    return all;
  });
}

function tokens(code: string, from = { line: 1, col: 1 }, flat = false): Token[] {
  const out: Token[] = [];
  const depth: number[] = [0];
  const open: { v: string; line: number; col: number }[] = [];
  let at = 0;
  let line = from.line;
  let start = 1 - from.col;
  let fresh = !flat;
  const col = () => at - start + 1;
  const push = (t: Token["t"], v: string, more: Partial<Token> = {}) => out.push({ t, v, line, col: col(), ...more });
  const text = (prefix: string): void => {
    const [line0, col0] = [line, col()];
    const f = /f/i.test(prefix);
    const raw = /r/i.test(prefix);
    const bytes = /b/i.test(prefix);
    at += prefix.length;
    const q = code[at];
    const three = code.startsWith(q.repeat(3), at);
    const quote = three ? q.repeat(3) : q;
    at += quote.length;
    const from = at;
    for (;;) {
      if (at >= code.length || (!three && code[at] === "\n")) throw new Wrong(three ? "openText3" : "openText", line0, col0, "SyntaxError: invalid syntax");
      if (code.startsWith(quote, at)) break;
      if (code[at] === "\\") { if (code[at + 1] === "\n") { line += 1; start = at + 2; } at += 2; continue; }
      if (f && code[at] === "{") {
        // What is in the brackets may have quotes of its own, even the same ones.
        const end = code[at + 1] === "{" ? at + 2 : hole(code, at, three);
        for (let k = at; k < end; k += 1) if (code[k] === "\n") { line += 1; start = k + 1; }
        at = end;
        continue;
      }
      if (code[at] === "\n") { line += 1; start = at + 1; }
      at += 1;
    }
    const body = code.slice(from, at);
    at += quote.length;
    const clean = (part: string) => (raw ? part : unescape(part, bytes, line0, col0));
    out.push({ t: "str", v: f ? "" : clean(body), line: line0, col: col0, bytes, ...(f ? { parts: pieces(body, clean, line0, col0 + prefix.length + quote.length) } : {}) });
  };
  while (at < code.length) {
    if (fresh && !open.length) {
      let wide = 0;
      const begin = at;
      while (code[at] === " " || code[at] === "\t") { wide = code[at] === "\t" ? (Math.floor(wide / 8) + 1) * 8 : wide + 1; at += 1; }
      if (code[at] === "#" || code[at] === "\n" || code[at] === "\r" || at >= code.length) {
        while (at < code.length && code[at] !== "\n") at += 1;
        if (at < code.length) { at += 1; line += 1; start = at; }
        continue;
      }
      if (/^ *\t| +\t/.test(code.slice(begin, at)) && code.slice(begin, at).includes(" ")) throw new Wrong("tabs", line, 1, "IndentationError: unindent doesn't match any outer indent level");
      const now = depth[depth.length - 1];
      if (wide > now) { depth.push(wide); push("in", ""); } else {
        while (wide < depth[depth.length - 1]) { depth.pop(); push("out", ""); }
        if (wide !== depth[depth.length - 1]) throw new Wrong("dedent", line, wide + 1, "IndentationError: unindent doesn't match any outer indent level");
      }
      fresh = false;
    }
    const c = code[at];
    if (c === " " || c === "\t" || c === "\r" || c === "\f") { at += 1; continue; }
    if (c === "#") { while (at < code.length && code[at] !== "\n") at += 1; continue; }
    if (c === "\\" && /^\\\r?\n/.test(code.slice(at, at + 3))) { at = code.indexOf("\n", at) + 1; line += 1; start = at; continue; }
    if (c === "\n") {
      if (!open.length && !flat) { push("new", "\n"); fresh = true; }
      at += 1; line += 1; start = at;
      continue;
    }
    NAME.lastIndex = NUMBER.lastIndex = at;
    const name = NAME.exec(code)?.[0];
    if (name) {
      if (/^(?:[rbf]|rb|br|fr|rf|u)$/i.test(name) && /["']/.test(code[at + name.length] ?? "")) { text(name); continue; }
      push("name", name);
      at += name.length;
      continue;
    }
    if (c === '"' || c === "'") { text(""); continue; }
    if (/\d/.test(c) || (c === "." && /\d/.test(code[at + 1] ?? ""))) {
      const raw = NUMBER.exec(code)![0];
      const next = code[at + raw.length] ?? "";
      const plain = raw.replace(/_/g, "");
      if (/[jJ]/.test(next)) throw new Wrong("complex", line, col(), "SyntaxError: complex numbers");
      if (/[\p{L}_\d]/u.test(next) || (/^0\d/.test(plain) && !/[.eE]/.test(plain) && /[1-9]/.test(plain))) throw new Wrong("number", line, col(), "SyntaxError: invalid syntax for integer", raw + (/[\p{L}_]/u.test(next) ? next : ""));
      if (/^0[xXbBoO]/.test(plain) || !/[.eE]/.test(plain)) { const big = BigInt(plain); push("num", raw, { value: Number.isSafeInteger(Number(big)) ? Number(big) : big }); } else push("num", raw, { value: Number(plain), float: true });
      at += raw.length;
      continue;
    }
    const op = OPS.find((item) => code.startsWith(item, at));
    if (!op) {
      const odd: Record<string, string> = { "“": '"', "”": '"', "‘": "'", "’": "'", "–": "-", "−": "-", "×": "*", "÷": "/", "!": "not", "&": "and", "?": "", "$": "" };
      throw new Wrong("sign", line, col(), "SyntaxError: invalid syntax", c, odd[c] ?? "");
    }
    if ("([{".includes(op)) open.push({ v: op, line, col: col() });
    if (")]}".includes(op)) {
      const last = open.pop();
      if (!last || "([{".indexOf(last.v) !== ")]}".indexOf(op)) throw new Wrong("closing", line, col(), "SyntaxError: invalid syntax", op, last ? ")]}"["([{".indexOf(last.v)] : "");
    }
    push("op", op);
    at += op.length;
  }
  if (open.length) { const last = open[open.length - 1]; throw new Wrong("open", last.line, last.col, "SyntaxError: invalid syntax", last.v, ")]}"["([{".indexOf(last.v)]); }
  if (!flat && out.length && out[out.length - 1].t !== "new") push("new", "\n");
  while (depth.length > 1) { depth.pop(); push("out", ""); }
  push("end", "");
  return out;
}
/** Cuts an f"…" into texts and the code between { and }. */
/** Where a {…} in an f-string ends. Just past the bracket when that cannot be made out, and then the mistake shows up later. */
function hole(code: string, from: number, lines: boolean): number {
  let deep = 0;
  let quote = "";
  for (let k = from + 1; k < code.length; k += 1) {
    const c = code[k];
    if (c === "\n" && !lines) break;
    if (quote) { if (c === "\\") k += 1; else if (c === quote) quote = ""; continue; }
    if (c === '"' || c === "'") quote = c;
    else if ("([{".includes(c)) deep += 1;
    else if (c === "}" && !deep) return k + 1;
    else if (")]}".includes(c)) deep -= 1;
    // How to write it: from here on a quote mark can only be the end.
    else if (c === ":" && !deep) { const close = /^[^"'\n]*?\}/.exec(code.slice(k)); const nested = /^(?:[^"'\n{}]|\{[^"'\n{}]*\})*\}/.exec(code.slice(k)); return nested ? k + nested[0].length : close ? k + close[0].length : from + 1; }
  }
  return from + 1;
}
function pieces(body: string, clean: (part: string) => string, line: number, col: number, inner = false): Part[] {
  const out: Part[] = [];
  let text = "";
  let at = 0;
  const flush = () => { if (text) out.push(clean(text)); text = ""; };
  while (at < body.length) {
    const c = body[at];
    if (!inner && (c === "{" || c === "}") && body[at + 1] === c) { text += c; at += 2; continue; }
    if (c === "}") throw new Wrong("fText", line, col, "SyntaxError: malformed f-string");
    if (c !== "{") { text += c; at += 1; continue; }
    flush();
    const from = at + 1;
    let deep = 0;
    let quote = "";
    let end = from;
    let split = -1;
    for (; end < body.length; end += 1) {
      const d = body[end];
      if (quote) { if (d === quote) quote = ""; continue; }
      if (d === '"' || d === "'") quote = d;
      else if ("([{".includes(d)) deep += 1;
      else if (d === "}" && !deep) break;
      else if (")]}".includes(d)) deep -= 1;
      else if (!deep && split < 0 && (d === ":" || (d === "!" && body[end + 1] !== "="))) split = end;
    }
    if (end >= body.length) throw new Wrong("fText", line, col, "SyntaxError: malformed f-string");
    const all = body.slice(from, end);
    let code = split < 0 ? all : body.slice(from, split);
    let rest = split < 0 ? "" : body.slice(split, end);
    let conv = "";
    if (rest[0] === "!") { conv = rest[1] ?? ""; if (conv !== "r" && conv !== "s") throw new Wrong("fText", line, col, "SyntaxError: invalid syntax"); rest = rest.slice(2); }
    let eq = "";
    const equals = /^([\s\S]*[^=!<>])(=)$/.exec(code);
    if (equals) { eq = code; code = equals[1]; }
    if (!code.trim()) throw new Wrong("fText", line, col, "SyntaxError: malformed f-string");
    out.push({ code, line, col: col + (body.lastIndexOf("\n", from) < 0 ? from : 0), conv, eq, spec: rest[0] === ":" ? pieces(rest.slice(1), clean, line, col, true) : [] });
    at = end + 1;
  }
  flush();
  return out;
}

const LEVELS = [["|"], ["^"], ["&"], ["<<", ">>"], ["+", "-"], ["*", "/", "//", "%", "@"]];
class Reader {
  private at = 0;
  private calls = 0;
  constructor(private readonly list: Token[]) {}
  get now() { return this.list[this.at]; }
  /** The same, asked anew: a call to `take` may have moved on. */
  private kindNow(): Token["t"] { return this.now.t; }
  private get next() { return this.list[this.at + 1] ?? this.now; }
  is(v: string, token = this.now) { return (token.t === "op" || token.t === "name") && token.v === v; }
  take(v: string): boolean { if (!this.is(v)) return false; this.at += 1; return true; }
  want(v: string, id = "expected", after = ""): Token {
    const { now } = this;
    if (this.take(v)) return now;
    // What is missing belongs at the end of the thing before it.
    const before = this.list[this.at - 1] ?? now;
    const spot = now.t === "new" || now.t === "end" ? before : now;
    throw new Wrong(id, spot.line, spot.col, "SyntaxError: invalid syntax", v, after || now.v.trim());
  }
  fail(id = "syntax", token = this.now, name = token.v.trim()): never {
    const near = this.list[this.at - 1];
    // How other languages say it.
    if (id === "syntax" && (token.v === "&" || token.v === "|") && near?.v === token.v) throw new Wrong("sign", near.line, near.col, "SyntaxError: invalid syntax", token.v + token.v, token.v === "&" ? "and" : "or");
    if (id === "syntax" && token.v === "//") throw new Wrong("sign", token.line, token.col, "SyntaxError: invalid syntax", "//", "#");
    if (id === "unfinished" && /^[+-]$/.test(token.v) && this.list[this.list.indexOf(token) - 1]?.v === token.v) id = "plusPlus"; throw new Wrong(id, token.line, token.col, "SyntaxError: invalid syntax", name); }
  name(): string {
    const { now } = this;
    if (now.t === "new" || now.t === "end") this.fail("unfinished", this.list[this.at - 1]);
    if (now.t !== "name") this.fail("needName");
    if (KEYWORDS.has(now.v)) this.fail("keyword");
    this.at += 1;
    return now.v;
  }

  file(): Stmt[] {
    const out: Stmt[] = [];
    while (this.now.t !== "end") {
      if (this.now.t === "in") this.fail("indent");
      out.push(...this.statement());
    }
    return out;
  }
  /** One line, which may hold several statements with ; between them, or a whole block. */
  private statement(): Stmt[] {
    const { now } = this;
    const at = { line: now.line, col: now.col };
    if (now.t === "in") this.fail("indent");
    if (now.t === "name") {
      switch (now.v) {
        case "if": return [this.ifs()];
        case "elif": case "else": case "except": case "finally": return this.fail("lonely");
        case "while": { this.at += 1; const test = this.test(); const body = this.block("while"); return [{ t: "while", ...at, test, body, other: this.other() }]; }
        case "for": return [this.loop(false)];
        case "def": return [{ t: "def", ...at, def: this.def([], false) }];
        case "class": return [this.kind([])];
        case "try": return [this.attempt()];
        case "with": return [this.using(false)];
        case "async": {
          this.at += 1;
          if (this.is("def")) return [{ t: "def", ...at, def: this.def([], true) }];
          if (this.is("for")) return [this.loop(true)];
          if (this.is("with")) return [this.using(true)];
          return this.fail();
        }
        case "match": case "switch": if (this.next.t === "name" && !KEYWORDS.has(this.next.v)) return this.fail("noMatch", now); break;
      }
    }
    if (this.is("@")) {
      const decorators: Expr[] = [];
      while (this.take("@")) { decorators.push(this.test()); this.end(); }
      if (this.is("class")) return [this.kind(decorators)];
      const later = this.take("async");
      if (!this.is("def")) this.fail();
      return [{ t: "def", ...at, def: this.def(decorators, later) }];
    }
    const out = [this.small()];
    while (this.take(";")) if (this.now.t !== "new") out.push(this.small());
    this.end();
    return out;
  }
  private end() {
    const { now } = this;
    if (now.t === "new") { this.at += 1; return; }
    if (now.t === "end") return;
    const before = this.list[this.at - 1];
    if (this.is("=")) this.fail("cannotSet", before);
    // print x, as in Python 2.
    if (before?.t === "name" && ["print", "exec"].includes(before.v)) this.fail("oldPrint", before);
    if (this.is(":")) this.fail("colonHere");
    if (before?.t === "name" && ["function", "func", "define", "void", "int", "let", "var", "const", "new", "elseif"].includes(before.v)) this.fail("otherLanguage", before);
    if (before?.t === "name" && before.v === "else" && this.is("if")) this.fail("elseIf", before);
    this.fail();
  }
  private block(what: string): Stmt[] {
    const head = this.list[this.at - 1];
    if (!this.is(":")) {
      if (this.is("=")) this.fail("oneEquals");
      if (this.is("{")) this.fail("braces");
      if (this.now.t === "new") throw new Wrong("colon", head.line, head.col + head.v.length, "SyntaxError: invalid syntax", what);
    }
    this.want(":", "colon", what);
    if (this.kindNow() !== "new") { const out = [this.small()]; while (this.take(";")) if (this.kindNow() !== "new") out.push(this.small()); this.end(); return out; }
    this.at += 1;
    if (this.kindNow() !== "in") throw new Wrong("needBlock", this.now.line || head.line, this.now.col, "IndentationError: expected an indented block", what);
    this.at += 1;
    const out: Stmt[] = [];
    while (this.now.t !== "out" && this.now.t !== "end") out.push(...this.statement());
    if (this.now.t === "out") this.at += 1;
    return out;
  }
  private other(): Stmt[] { return this.take("else") ? this.block("else") : []; }
  private ifs(): Stmt {
    const { line, col } = this.now;
    const word = this.now.v;
    this.at += 1;
    const test = this.named();
    const body = this.block(word);
    const other = this.is("elif") ? [this.ifs()] : this.is("else") && this.is("if", this.next) ? this.fail("elseIf") : this.other();
    return { t: "ifs", line, col, test, body, other };
  }
  private loop(later: boolean): Stmt {
    const { line, col } = this.now;
    this.at += 1;
    const to = this.targets();
    this.want("in", "needIn");
    const of = this.many();
    const body = this.block("for");
    if (later) return this.asking({ line, col }, to, of, body);
    return { t: "for", line, col, to, of, body, other: this.other(), async: false };
  }
  /** "async for" is short for asking the next one each time and waiting for it, until there is none. */
  private asking(at: { line: number; col: number }, to: Expr, of: Expr, body: Stmt[]): Stmt {
    const name = (id: string): Expr => ({ t: "name", ...at, id });
    const [source, more] = [`.of${at.line}.${at.col}`, `.more${at.line}.${at.col}`];
    const ask = (from: Expr, f: string): Expr => ({ t: "call", ...at, f: { t: "attr", ...at, of: from, name: f }, args: [] });
    const set = (id: string, e: Expr): Stmt => ({ t: "assign", ...at, to: [name(id)], e });
    const yes = (v: boolean): Expr => ({ t: "const", ...at, v });
    const next: Stmt = { t: "assign", ...at, to: [to], e: { t: "await", ...at, e: ask(name(source), "__anext__") } };
    return { t: "ifs", ...at, test: yes(true), other: [], body: [set(source, ask(of, "__aiter__")), set(more, yes(true)),
      { t: "while", ...at, test: name(more), other: this.other(), body: [{ t: "try", ...at, body: [next], excepts: [{ type: name("StopAsyncIteration"), as: "", body: [set(more, yes(false))], line: at.line }], other: body, last: [] }] }] };
  }
  private targets(): Expr {
    const { line, col } = this.now;
    const list = [this.primaryStar()];
    let tuple = false;
    while (this.take(",")) { tuple = true; if (this.is("in") || this.is("=")) break; list.push(this.primaryStar()); }
    const out: Expr = tuple ? { t: "tuple", line, col, list } : list[0];
    this.settable(out);
    return out;
  }
  private primaryStar(): Expr { const { line, col } = this.now; return this.take("*") ? { t: "star", line, col, e: this.level(0) } : this.level(0); }
  private def(decorators: Expr[], later: boolean): Def {
    const { line, col } = this.now;
    this.at += 1;
    const name = this.name();
    this.want("(");
    const params = this.params(")");
    this.want(")");
    if (this.take("->")) this.test();
    return { name, params, body: this.block("def"), async: later, decorators, line, col };
  }
  private params(end: string): Param[] {
    const out: Param[] = [];
    let only = false;
    while (!this.is(end)) {
      if (this.is("/")) this.fail("slash");
      if (out.some((item) => item.star === 2) || (only && this.is("*"))) this.fail("starOrder");
      if (this.take("**")) out.push({ name: this.name(), value: null, star: 2 });
      else if (this.take("*")) { only = true; if (!this.is(",") && !this.is(end)) out.push({ name: this.name(), value: null, star: 1 }); } else {
        const token = this.now;
        const name = this.name();
        if (end === ")" && this.take(":")) this.test();
        const value = this.take("=") ? this.test() : null;
        if (!value && !only && out.some((item) => item.value && !item.only)) this.fail("defaultsLast", token);
        if (out.some((item) => item.name === name)) this.fail("twice", token);
        out.push({ name, value, ...(only ? { only: true } : {}) });
      }
      if (!this.take(",")) break;
    }
    return out;
  }
  private kind(decorators: Expr[]): Stmt {
    const { line, col } = this.now;
    this.at += 1;
    const name = this.name();
    const bases = this.take("(") ? this.args() : [];
    return { t: "class", line, col, name, bases, body: this.block("class"), decorators };
  }
  private attempt(): Stmt {
    const { line, col } = this.now;
    this.at += 1;
    const body = this.block("try");
    const excepts: Extract<Stmt, { t: "try" }>["excepts"] = [];
    while (this.is("except")) {
      const { line } = this.now;
      if (excepts.length && !excepts[excepts.length - 1].type) this.fail("exceptLast");
      this.at += 1;
      const type = this.is(":") ? null : this.test();
      const as = type && this.take("as") ? this.name() : "";
      if (this.is(",")) this.fail("exceptComma");
      excepts.push({ type, as, body: this.block("except"), line });
    }
    const other = excepts.length ? this.other() : [];
    const last = this.take("finally") ? this.block("finally") : [];
    if (!excepts.length && !last.length) throw new Wrong("lonelyTry", line, col, "SyntaxError: invalid syntax", "try");
    return { t: "try", line, col, body, excepts, other, last };
  }
  private using(later: boolean): Stmt {
    const { line, col } = this.now;
    this.at += 1;
    const items: { e: Expr; as: Expr | null }[] = [];
    do items.push({ e: this.test(), as: this.take("as") ? this.level(0) : null }); while (this.take(","));
    return { t: "with", line, col, items, body: this.block("with"), async: later };
  }
  private path(): string { let out = ""; while (this.is(".")) { this.at += 1; out += "."; } if (this.now.t === "name" && !this.is("import")) out += this.name(); while (this.take(".")) out += `.${this.name()}`; if (!out) this.fail("unfinished", this.list[this.at - 1]); return out; }

  private small(): Stmt {
    const { now } = this;
    const at = { line: now.line, col: now.col };
    const stop = () => this.now.t === "new" || this.is(";") || this.now.t === "end";
    if (now.t === "name") switch (now.v) {
      case "pass": case "break": case "continue": this.at += 1; return { t: now.v, ...at };
      case "return": this.at += 1; return { t: "return", ...at, e: stop() ? null : this.many() };
      case "global": case "nonlocal": { this.at += 1; const names = [this.name()]; while (this.take(",")) names.push(this.name()); return { t: now.v, ...at, names }; }
      case "import": {
        this.at += 1;
        const list: { path: string; as: string }[] = [];
        do { const path = this.path(); list.push({ path, as: this.take("as") ? this.name() : path.split(".")[0] }); } while (this.take(","));
        return { t: "import", ...at, list };
      }
      case "from": {
        this.at += 1;
        const path = this.path();
        this.want("import");
        if (this.take("*")) return { t: "from", ...at, path, list: "*" };
        const round = this.take("(");
        const list: { name: string; as: string }[] = [];
        do { if (list.length && (this.is(")") || this.now.t === "new")) break; const name = this.name(); list.push({ name, as: this.take("as") ? this.name() : name }); } while (this.take(","));
        if (round) this.want(")");
        return { t: "from", ...at, path, list };
      }
      case "raise": { this.at += 1; const e = stop() ? null : this.test(); return { t: "raise", ...at, e, from: e && this.take("from") ? this.test() : null }; }
      case "assert": { this.at += 1; const e = this.test(); return { t: "assert", ...at, e, say: this.take(",") ? this.test() : null }; }
      case "del": { this.at += 1; const list = [this.level(0)]; while (this.take(",")) list.push(this.level(0)); return { t: "del", ...at, list }; }
    }
    if (this.is(":=", this.next)) this.fail("walrusAlone", this.next);
    const first = this.many(true);
    if (this.is(":") && ["name", "attr", "item"].includes(first.t)) {
      // An if without "if", or a note of what kind of value it is.
      if (this.next.t === "new") this.fail("colonHere");
      this.at += 1;
      this.test();
      return this.take("=") ? { t: "assign", ...at, to: [first], e: this.many(true) } : { t: "pass", ...at };
    }
    if (this.now.t === "op" && /^(?:\*\*|\/\/|>>|<<|[+\-*/%&|^@])=$/.test(this.now.v)) {
      const op = this.now.v.slice(0, -1);
      if (!["name", "attr", "item"].includes(first.t)) this.fail("cannotSet");
      this.at += 1;
      return { t: "aug", ...at, to: first, op, e: this.many(true) };
    }
    if (!this.is("=")) return { t: "expr", ...at, e: first };
    const list = [first];
    while (this.take("=")) list.push(this.many(true));
    const e = list.pop()!;
    list.forEach((item) => this.settable(item));
    return { t: "assign", ...at, to: list, e };
  }
  private settable(e: Expr): void {
    if (e.t === "tuple" || e.t === "list") {
      const stars = e.list.filter((item) => item.t === "star");
      if (stars.length > 1) throw new Wrong("stars", stars[1].line, stars[1].col, "SyntaxError: multiple *x in assignment");
      e.list.forEach((item) => this.settable(item));
    }
    else if (e.t === "star") this.settable(e.e);
    else if (!["name", "attr", "item"].includes(e.t)) throw new Wrong("cannotSet", e.line, e.col, "SyntaxError: can't assign to expression");
  }

  /** One or more with commas between them. */
  private many(yields = false): Expr {
    const { line, col } = this.now;
    if (yields && this.is("yield")) return this.produce();
    const first = this.element();
    if (!this.is(",")) return first;
    const list: Expr[] = [first];
    while (this.take(",")) { if (this.now.t === "new" || this.now.t === "end" || [")", "]", "}", "=", ":", ";"].some((v) => this.is(v))) break; list.push(this.element()); }
    return { t: "tuple", line, col, list };
  }
  private element(): Expr { const { line, col } = this.now; return this.take("*") ? { t: "star", line, col, e: this.level(0) } : this.named(); }
  private produce(): Expr {
    const { line, col } = this.now;
    this.at += 1;
    if (this.take("from")) return { t: "yield", line, col, e: this.test(), from: true };
    const empty = this.now.t === "new" || [")", "]", "}", ";", "="].some((v) => this.is(v));
    return { t: "yield", line, col, e: empty ? null : this.many(), from: false };
  }
  private named(): Expr {
    const { now } = this;
    if (now.t === "name" && this.is(":=", this.next) && !KEYWORDS.has(now.v)) { this.at += 2; return { t: "walrus", line: now.line, col: now.col, id: now.v, e: this.test() }; }
    return this.test();
  }
  test(): Expr {
    // Brackets in brackets in brackets: more than this no board can hold either.
    if ((this.calls += 1) > 120) this.fail("tooDeep");
    try {
      const { line, col } = this.now;
      if (this.take("lambda")) { const params = this.params(":"); this.want(":"); const e = this.test(); return { t: "lambda", line, col, def: { name: "<lambda>", params, body: [{ t: "return", line, col, e }], async: false, decorators: [], line, col } }; }
      const a = this.or();
      if (!this.is("if")) return a;
      this.at += 1;
      const test = this.or();
      this.want("else");
      return { t: "if", line, col, test, a, b: this.test() };
    } finally { this.calls -= 1; }
  }
  private or(): Expr { return this.chain("or", () => this.chain("and", () => this.not())); }
  private chain(word: "and" | "or", next: () => Expr): Expr {
    const { line, col } = this.now;
    const list = [next()];
    while (this.take(word)) list.push(next());
    return list.length > 1 ? { t: word, line, col, list } : list[0];
  }
  private not(): Expr {
    const { line, col } = this.now;
    if (this.take("not")) return { t: "un", line, col, op: "not", a: this.not() };
    const a = this.level(0);
    const rest: [string, Expr][] = [];
    for (;;) {
      const v = this.now.t === "op" || this.now.t === "name" ? this.now.v : "";
      if (["<", ">", "==", "!=", "<=", ">=", "in"].includes(v)) this.at += 1;
      else if (v === "is") { this.at += 1; if (this.take("not")) { rest.push(["is not", this.level(0)]); continue; } } else if (v === "not" && this.is("in", this.next)) { this.at += 2; rest.push(["not in", this.level(0)]); continue; } else break;
      rest.push([v, this.level(0)]);
    }
    return rest.length ? { t: "cmp", line, col, a, rest } : a;
  }
  private level(n: number): Expr {
    if (n === LEVELS.length) return this.unary();
    let a = this.level(n + 1);
    while (this.now.t === "op" && LEVELS[n].includes(this.now.v)) { const { v, line, col } = this.now; this.at += 1; a = { t: "bin", line, col, op: v, a, b: this.level(n + 1) }; }
    return a;
  }
  private unary(): Expr {
    const { line, col, v, t } = this.now;
    if (t === "op" && (v === "-" || v === "+" || v === "~")) {
      this.at += 1;
      if ((this.is("+") && v === "+") || (this.is("-") && v === "-" && this.list[this.at - 2]?.t === "name")) this.fail("plusPlus");
      const a = this.unary();
      if (v === "-" && a.t === "int") return { t: "int", line, col, v: typeof a.v === "bigint" ? -a.v : 0 - a.v };
      if (v === "-" && a.t === "float") return { t: "float", line, col, v: -a.v };
      return { t: "un", line, col, op: v, a };
    }
    const a = this.is("await") ? this.waits() : this.primary();
    if (this.is("**")) { const at = this.now; this.at += 1; return { t: "bin", line: at.line, col: at.col, op: "**", a, b: this.unary() }; }
    return a;
  }
  private waits(): Expr { const { line, col } = this.now; this.at += 1; return { t: "await", line, col, e: this.primary() }; }
  private args(): Arg[] {
    const out: Arg[] = [];
    while (!this.is(")")) {
      const { now } = this;
      if (this.take("**")) out.push({ e: this.test(), star: 2 });
      else if (this.take("*")) { if (out.some((item) => item.name || item.star === 2)) this.fail("starLate", now, ""); out.push({ e: this.test(), star: 1 }); } else if (now.t === "name" && this.is("=", this.next)) { const name = this.name(); this.at += 1; out.push({ name, e: this.test() }); } else {
        if (out.some((item) => item.star === 2)) this.fail("starLate", now, "");
        const e = this.named();
        if (this.is("for") || this.is("async")) out.push({ e: this.comprehension("gen", e, null, now) });
        else { if (out.some((item) => item.name)) this.fail("nameFirst", now); out.push({ e }); }
      }
      if (!this.take(",")) break;
    }
    this.want(")", "missing", "(");
    return out;
  }
  private comprehension(kind: "list" | "set" | "dict" | "gen", e: Expr, value: Expr | null, { line, col }: { line: number; col: number }): Expr {
    const gens: Gen[] = [];
    while (this.take("for")) {
      const to = this.targets();
      this.want("in", "needIn");
      const of = this.or();
      const ifs: Expr[] = [];
      while (this.take("if")) ifs.push(this.or());
      gens.push({ to, of, ifs });
    }
    return { t: "comp", line, col, kind, e, value, gens };
  }
  private primary(): Expr {
    let e = this.atom();
    for (;;) {
      const { line, col } = this.now;
      if (this.take(".")) { e = { t: "attr", line, col, of: e, name: this.name() }; } else if (this.take("(")) e = { t: "call", line: e.line, col: e.col, f: e, args: this.args() };
      else if (this.take("[")) {
        const list = [this.cut()];
        let tuple = false;
        while (this.take(",")) { tuple = true; if (this.is("]")) break; list.push(this.cut()); }
        this.want("]", "missing", "[");
        e = { t: "item", line, col, of: e, key: tuple ? { t: "tuple", line, col, list } : list[0] };
      } else return e;
    }
  }
  private cut(): Expr {
    const { line, col } = this.now;
    const some = () => (this.is(":") || this.is("]") || this.is(",") ? null : this.test());
    const a = some();
    if (!this.take(":")) return a ?? this.fail();
    const b = some();
    return { t: "slice", line, col, a, b, c: this.take(":") ? some() : null };
  }
  private atom(): Expr {
    const { now } = this;
    const at = { line: now.line, col: now.col };
    if (now.t === "num") { this.at += 1; if (this.now.t === "name" && !KEYWORDS.has(this.now.v)) this.fail("nameStart", now, now.v + this.now.v); return now.float ? { t: "float", ...at, v: Number(now.value) } : { t: "int", ...at, v: now.value! }; }
    if (now.t === "str") return this.text();
    if (now.t === "name") {
      if (now.v === "None") { this.at += 1; return { t: "const", ...at, v: null }; }
      if (now.v === "True" || now.v === "False") { this.at += 1; return { t: "const", ...at, v: now.v === "True" }; }
      return { t: "name", ...at, id: this.name() };
    }
    if (this.take("...")) return { t: "const", ...at, v: "...", ell: true };
    if (this.take("(")) {
      if (this.take(")")) return { t: "tuple", ...at, list: [] };
      if (this.is("yield")) { const e = this.produce(); this.want(")"); return e; }
      const e = this.many();
      if (this.is("for")) { const all = this.comprehension("gen", e, null, now); this.want(")", "missing", "("); return all; }
      this.want(")", "missing", "(");
      return e;
    }
    if (this.take("[")) {
      if (this.take("]")) return { t: "list", ...at, list: [] };
      const first = this.element();
      if (this.is("for")) { const all = this.comprehension("list", first, null, now); this.want("]", "missing", "["); return all; }
      const list = [first];
      while (this.take(",")) { if (this.is("]")) break; list.push(this.element()); }
      const all: Expr = { t: "list", ...at, list };
      this.want("]", "missing", "[");
      return all;
    }
    if (this.take("{")) return this.braces(at);
    if (now.t === "new" || now.t === "end") { const before = this.list[this.at - 1] ?? now; this.fail("unfinished", before); }
    if (this.is("=")) this.fail("oneEquals");
    return this.fail();
  }
  private braces(at: { line: number; col: number }): Expr {
    if (this.take("}")) return { t: "dict", ...at, list: [] };
    if (this.is("**") || this.is("*")) this.fail("starHere", this.now, "");
    const pair = (): [Expr, Expr] => { if (this.is("**")) this.fail("starHere", this.now, ""); const key = this.test(); this.want(":"); return [key, this.test()]; };
    const e = this.test();
    if (!this.is(":")) {
      if (this.is("for")) { const all = this.comprehension("set", e, null, at); this.want("}", "missing", "{"); return all; }
      const list: Expr[] = [e];
      while (this.take(",")) { if (this.is("}")) break; list.push(this.test()); }
      this.want("}", "missing", "{");
      return { t: "set", ...at, list };
    }
    this.at += 1;
    const value = this.test();
    if (this.is("for")) { const all = this.comprehension("dict", e, value, at); this.want("}", "missing", "{"); return all; }
    const list: [Expr, Expr][] = [[e, value]];
    while (this.take(",")) { if (this.is("}")) break; list.push(pair()); }
    this.want("}", "missing", "{");
    return { t: "dict", ...at, list };
  }
  /** Texts next to each other are one text. */
  private text(): Expr {
    const { now } = this;
    const at = { line: now.line, col: now.col };
    const all: Token[] = [];
    while (this.now.t === "str") { all.push(this.now); this.at += 1; }
    if (all.some((item) => item.bytes)) { if (!all.every((item) => item.bytes)) this.fail("mixText", now); return { t: "bytes", ...at, v: all.map((item) => item.v).join("") }; }
    if (!all.some((item) => item.parts)) return { t: "const", ...at, v: all.map((item) => item.v).join("") };
    return { t: "joined", ...at, parts: all.flatMap((item) => (item.parts ? item.parts : [item.v])).flatMap(insert) };
  }
}
type Piece = Extract<Expr, { t: "joined" }>["parts"][number];
function insert(part: Part): Piece[] {
  if (typeof part === "string") return [part];
  const reader = new Reader(tokens(part.code.trim(), { line: part.line, col: part.col }, true));
  const e = reader.test();
  if (reader.now.t !== "end") reader.fail("fText");
  const spec = part.spec.length ? { t: "joined" as const, line: part.line, col: part.col, parts: part.spec.flatMap(insert) } : null;
  return [...(part.eq ? [part.eq] : []), { e, conv: part.conv || (part.eq && !spec ? "r" : ""), spec }];
}
export const parse = (code: string): Stmt[] => new Reader(tokens(code.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n"))).file();
export const parseExpr = (code: string): Expr => { const reader = new Reader(tokens(code.trim(), undefined, true)); const e = reader.test(); if (reader.now.t !== "end") reader.fail(); return e; };
