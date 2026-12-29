import { Arr, Bound, Builtin, Bytes, Cls, Dict, Flt, Func, Gen, idOf, Iter, List, Mod, Obj, PySet, Range, Slice, Thing, Tuple, type Value } from "./values";
import { ELLIPSIS } from "./compile";
import type { Vm } from "./vm";

/** Numbers and values as text, the way MicroPython writes them. */

/** One letter by its number. A number that belongs to no letter gives the sign for that. */
const letter = (n: number) => (n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "\ufffd");
const exponent = (text: string) => text.replace(/e([+-])(\d)$/, "e$10$2");
/** The shortest text that still means this number. */
export function floatText(v: number, single: boolean): string {
  if (Number.isNaN(v)) return "nan";
  if (!Number.isFinite(v)) return v < 0 ? "-inf" : "inf";
  if (v === 0) return Object.is(v, -0) ? "-0.0" : "0.0";
  let sci = v.toExponential();
  if (single) for (let digits = 6; digits <= 8; digits += 1) { sci = v.toExponential(digits); if (Math.fround(Number(sci)) === v) break; }
  const [head, power] = sci.split("e");
  const size = Number(power);
  const digits = head.replace(/[-.]/g, "").replace(/0+$/, "") || "0";
  const sign = v < 0 ? "-" : "";
  if (size < -4 || size >= (single ? 7 : 16)) return exponent(`${sign}${digits[0]}${digits.length > 1 ? `.${digits.slice(1)}` : ""}e${size < 0 ? "-" : "+"}${Math.abs(size)}`);
  if (size < 0) return `${sign}0.${"0".repeat(-size - 1)}${digits}`;
  return `${sign}${digits.slice(0, size + 1).padEnd(size + 1, "0")}.${digits.slice(size + 1) || "0"}`;
}
function general(v: number, precision: number, sharp: boolean): string {
  const digits = Math.max(1, precision);
  if (v === 0) return "0";
  const [head, power] = v.toExponential(Math.min(100, digits - 1)).split("e");
  const size = Number(power);
  const trim = (text: string) => (sharp || !text.includes(".") ? text : text.replace(/\.?0+$/, ""));
  return size < -4 || size >= digits ? exponent(`${trim(head)}e${size < 0 ? "-" : "+"}${Math.abs(size)}`) : trim(v.toFixed(Math.min(100, Math.max(0, digits - 1 - size))));
}

function quote(text: string): string {
  const q = text.includes("'") && !text.includes('"') ? '"' : "'";
  return q + text.replace(/[\\'"\x00-\x1f\x7f]/g, (c) => (c === "\\" ? "\\\\" : c === "'" || c === '"' ? (c === q ? `\\${c}` : c) : c === "\n" ? "\\n" : c === "\r" ? "\\r" : c === "\t" ? "\\t" : `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`)) + q;
}
function bytesText(d: number[]): string {
  const text = d.map((n) => String.fromCharCode(n)).join("");
  const q = text.includes("'") && !text.includes('"') ? '"' : "'";
  return `b${q}${d.map((n) => { const c = String.fromCharCode(n); return c === "\\" ? "\\\\" : c === q ? `\\${c}` : c === "\n" ? "\\n" : c === "\r" ? "\\r" : c === "\t" ? "\\t" : n < 32 || n > 126 ? `\\x${n.toString(16).padStart(2, "0")}` : c; }).join("")}${q}`;
}

export function reprOf(vm: Vm) {
  let deep = 0;
  const repr = (v: Value): string => {
    if (typeof v === "string") return quote(v);
    if (typeof v === "number" || typeof v === "bigint") return String(v);
    if (typeof v === "boolean") return v ? "True" : "False";
    if (v === null || v === undefined) return "None";
    if (v instanceof Flt) return floatText(v.v, vm.board.single);
    if ((deep += 1) > 40) { deep = 0; throw vm.error("RuntimeError", "maximum recursion depth exceeded"); }
    try {
      if (v instanceof Arr) return `array('${v.kind}'${v.a.length ? `, [${v.a.map(repr).join(", ")}]` : ""})`;
      if (v instanceof List) return `[${v.a.map(repr).join(", ")}]`;
      if (v instanceof Tuple) return v.names ? `${v.cls!.name}(${v.names.map((name, k) => `${name}=${repr(v.a[k])}`).join(", ")})` : `(${v.a.map(repr).join(", ")}${v.a.length === 1 ? "," : ""})`;
      if (v instanceof Dict) { const text = `{${v.pairs().map(([k, item]) => `${repr(k)}: ${repr(item)}`).join(", ")}}`; return v.cls ? `${v.cls.name}(${text})` : text; }
      if (v instanceof PySet) { const text = v.size ? `{${v.list().map(repr).join(", ")}}` : v.frozen ? "" : "set()"; return v.frozen ? `frozenset(${text})` : text; }
      if (v instanceof Bytes) return v.mut ? `bytearray(${bytesText(v.d)})` : bytesText(v.d);
      if (v instanceof Range) return `range(${v.from}, ${v.to}${v.by === 1 ? "" : `, ${v.by}`})`;
      if (v instanceof Slice) return `slice(${repr(v.a)}, ${repr(v.b)}, ${repr(v.c)})`;
      if (v instanceof Cls) return `<class '${v.name}'>`;
      if (v instanceof Mod) return `<module '${v.name}'>`;
      if (v instanceof Func) return `<function ${v.code.name} at 0x${idOf(v).toString(16)}>`;
      if (v instanceof Builtin) return "<function>";
      if (v instanceof Bound) return "<bound_method>";
      if (v instanceof Gen) return `<generator object '${v.frame.code.name}' at ${idOf(v).toString(16)}>`;
      if (v instanceof Iter) return `<${v.kind}>`;
      if (v === ELLIPSIS) return "Ellipsis";
      if (v instanceof Obj) {
        const own = v.cls.find("__repr__");
        if (own instanceof Func) { const text = vm.call(new Bound(v, own), []); return typeof text === "string" ? text : repr(text); }
        if (v.cls.is(vm.kinds.BaseException)) return `${v.cls.name}(${v.args.map(repr).join(", ")}${v.args.length === 1 ? "," : ""})`;
        return v.base !== undefined ? repr(v.base) : `<${v.cls.name} object at ${idOf(v).toString(16)}>`;
      }
      if (v instanceof Thing) { const own = v.cls.find("__repr__"); return own instanceof Builtin ? String(own.fn(vm, [v], new Map())) : `<${v.cls.name}>`; }
      return "<object>";
    } finally { deep = Math.max(0, deep - 1); }
  };
  return repr;
}

const group = (text: string, by: number, sign: string) => text.replace(new RegExp(`\\B(?=(?:[0-9a-fA-F]{${by}})+(?![0-9a-fA-F]))`, "g"), sign);
export function formatOf(vm: Vm) {
  return (v: Value, spec: string): string => {
    if (v instanceof Obj && v.base === undefined) {
      const own = v.cls.find("__format__");
      if (own instanceof Func) return String(vm.call(new Bound(v, own), [spec]));
    }
    v = vm.raw(v);
    if (!spec) return vm.str(v);
    const parts = /^(?:([\s\S])?([<>=^]))?([+\- ])?(#)?(0)?(\d+)?([,_])?(?:\.(\d+))?([bcdeEfFgGnosxX%])?$/.exec(spec);
    if (!parts) throw vm.error("ValueError", "invalid format specifier");
    const [, given, put, sign = "", sharp, zero, wide, comma, exact, kind = ""] = parts;
    const fill = given ?? (zero && !put ? "0" : " ");
    const width = Number(wide ?? 0);
    const point = exact === undefined ? -1 : Number(exact);
    let head = "";
    let text: string;
    const number = vm.isNum(v);
    if (number && kind !== "s") {
      const plus = (minus: boolean) => (minus ? "-" : sign === "+" ? "+" : sign === " " ? " " : "");
      if (!(v instanceof Flt) && !/[eEfFgG%]/.test(kind)) {
        if (kind === "c") text = letter(Number(v));
        else {
          const big = BigInt(typeof v === "boolean" ? Number(v) : (v as number));
          const minus = big < BigInt(0);
          const base = { b: 2, o: 8, x: 16, X: 16 }[kind] ?? 10;
          text = (minus ? -big : big).toString(base);
          if (kind === "X") text = text.toUpperCase();
          if (comma) text = group(text, base === 10 ? 3 : 4, comma);
          head = plus(minus) + (sharp && base !== 10 ? `0${kind}` : "");
        }
      } else {
        if (kind && !/[eEfFgGn%]/.test(kind)) throw vm.error("ValueError", `unknown format code '${kind}' for object of type 'float'`);
        const x = vm.num(v) * (kind === "%" ? 100 : 1);
        const minus = x < 0 || Object.is(x, -0);
        const size = Math.abs(x);
        text = !Number.isFinite(size) ? (Number.isNaN(size) ? "nan" : "inf") : /[fF%]/.test(kind) ? fixed(size, point < 0 ? 6 : point) : /[eE]/.test(kind) ? exponent(size.toExponential(point < 0 ? 6 : point)) : kind || point >= 0 ? general(size, point < 0 ? 6 : point, Boolean(sharp)) : floatText(size, vm.board.single);
        if (/[EFG]/.test(kind)) text = text.toUpperCase();
        if (comma) { const [whole, rest] = text.split("."); text = group(whole, 3, comma) + (rest === undefined ? "" : `.${rest}`); }
        if (kind === "%") text += "%";
        head = plus(minus && !Number.isNaN(size));
      }
    } else {
      if (typeof v !== "string" && (!kind || (kind === "s" && !number))) throw vm.error("TypeError", `can't convert '${vm.name(v)}' object to str implicitly`);
      if (typeof v !== "string") throw vm.error("ValueError", `unknown format code '${kind}' for object of type '${vm.name(v)}'`);
      if (kind && kind !== "s") throw vm.error("ValueError", `unknown format code '${kind}' for object of type '${vm.name(v)}'`);
      if (sign) throw vm.error("ValueError", "sign not allowed in string format specifier");
      if (put === "=") throw vm.error("ValueError", "'=' alignment not allowed in string format specifier");
      text = vm.str(v);
      if (point >= 0) text = text.slice(0, point);
    }
    const room = Math.max(0, width - head.length - text.length);
    const how = put ?? (number && kind !== "s" ? (zero ? "=" : ">") : "<");
    if (how === "=") return head + fill.repeat(room) + text;
    if (how === ">") return fill.repeat(room) + head + text;
    if (how === "^") return fill.repeat(Math.floor(room / 2)) + head + text + fill.repeat(Math.ceil(room / 2));
    return head + text + fill.repeat(room);
  };
}
function fixed(v: number, digits: number): string {
  if (v < 1e21) return v.toFixed(Math.min(100, digits));
  return BigInt(v).toString() + (digits ? `.${"0".repeat(digits)}` : "");
}

/** "%d and %s" % (1, "two") */
export function arrange(vm: Vm, text: string, values: Value): string {
  const list = values instanceof Tuple ? values.a : [values];
  const named = values instanceof Dict ? values : null;
  let at = 0;
  const out = text.replace(/%(?:\(([^)]*)\))?([#0\- +]*)(\*|\d+)?(?:\.(\*|\d+))?([a-zA-Z%])?/g, (_, name: string | undefined, flags: string, wide: string | undefined, exact: string | undefined, kind: string | undefined) => {
    if (!kind) throw vm.error("ValueError", "incomplete format");
    if (kind === "%") return "%";
    const take = () => { if (at >= list.length) throw vm.error("TypeError", "format string needs more arguments"); return list[at++]; };
    let width = wide === "*" ? vm.int(take()) : Number(wide ?? 0);
    const point = exact === "*" ? vm.int(take()) : exact === undefined ? undefined : Number(exact);
    if (name !== undefined && !named) throw vm.error("TypeError", "format needs a dict");
    const v = name !== undefined ? vm.item(named, name) : take();
    const left = flags.includes("-") || width < 0;
    width = Math.abs(width);
    const pad = (item: string) => (left ? item.padEnd(width) : item.padStart(width));
    if (kind === "s" || kind === "r") { const item = kind === "s" ? vm.str(v) : vm.repr(v); return pad(point === undefined ? item : item.slice(0, point)); }
    if (kind === "c") {
      if (typeof v === "string") { if (Array.from(v).length !== 1) throw vm.error("TypeError", "%c needs int or char"); return pad(v); }
      if (!vm.isNum(v) || v instanceof Flt) throw vm.error("TypeError", "integer needed");
      return pad(letter(vm.int(v)));
    }
    const sign = flags.includes("+") ? "+" : flags.includes(" ") ? " " : "";
    if (/[diouxX]/.test(kind)) {
      if (!vm.isNum(v)) throw vm.error("TypeError", `can't convert ${vm.name(v)} to int`);
      if (v instanceof Flt && /[oxX]/.test(kind)) throw vm.error("TypeError", "can't convert float to int");
      const whole = v instanceof Flt ? Math.trunc(v.v) : v;
      let item = vm.format(whole, `${sign}${flags.includes("#") ? "#" : ""}${/[iu]/.test(kind) ? "d" : kind}`);
      if (flags.includes("0") && !left) { const lead = /^[+\- ]?(?:0[xXo])?/.exec(item)![0]; item = lead + item.slice(lead.length).padStart(width - lead.length, "0"); }
      return pad(item);
    }
    if (/[eEfFgG]/.test(kind)) { const item = vm.format(vm.f(vm.float(v)), `${sign}${flags.includes("0") && !left && width ? `0${width}` : ""}${point === undefined ? "" : `.${point}`}${kind}`); return pad(item); }
    throw vm.error("ValueError", `unsupported format character '${kind}' (0x${kind.charCodeAt(0).toString(16)}) at index ${text.indexOf(`%${kind}`) + 1}`);
  });
  if (at < list.length && !named) throw vm.error("TypeError", "format string didn't convert all arguments");
  return out;
}
