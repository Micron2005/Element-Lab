import type { XY } from "./types";

/** What a machine would draw: strokes and areas, in the order of the file. A light one takes copper away again. */
export type Mark = { dark: boolean } & ({ a: XY; b: XY; r: number } | { rings: XY[][] });
export type FileKind = "copper" | "mask" | "paste" | "print" | "edge" | "drill" | "other";
export interface ReadLayer { name: string; kind: FileKind; /** 0 is the top, -1 when the file does not say. */ level: number; marks: Mark[]; holes: { at: XY; across: number }[]; plated: boolean; /** What this reader does not know. */ skipped: string[] }

const MOST = 400000;
type Shape = { strokes: { a: XY; b: XY; r: number; dark: boolean }[]; rings: { points: XY[]; dark: boolean }[]; r: number };
const disc = (at: XY, r: number, dark = true) => ({ a: at, b: at, r, dark });
const turn = ([x, y]: XY, degrees: number): XY => { const a = (degrees * Math.PI) / 180; return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]; };
const rect = (w: number, h: number): XY[] => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
const many = (n: number, across: number, degrees: number): XY[] => Array.from({ length: n }, (_, k) => turn([across / 2, 0], degrees + (360 * k) / n));

/** Sums such as 1.5+$2x0.5 in the shapes of other programs. */
function sum(text: string, given: number[]): number {
  let k = 0;
  const value = (): number => {
    if (text[k] === "-") { k += 1; return -value(); }
    if (text[k] === "+") { k += 1; return value(); }
    if (text[k] === "(") { k += 1; const inner = adds(); k += 1; return inner; }
    const found = /^\$?[\d.]+/.exec(text.slice(k));
    if (!found) throw new Error("sum");
    k += found[0].length;
    return found[0][0] === "$" ? (given[Number(found[0].slice(1)) - 1] ?? 0) : Number(found[0]);
  };
  const times = (): number => { let now = value(); while (/[xX/]/.test(text[k] ?? "")) { const by = text[k] === "/"; k += 1; const next = value(); now = by ? now / next : now * next; } return now; };
  const adds = (): number => { let now = times(); while (text[k] === "+" || text[k] === "-") { const less = text[k] === "-"; k += 1; const next = times(); now += less ? -next : next; } return now; };
  return adds();
}

/** Reads a Gerber file, from here or from another program. */
export function readGerber(name: string, text: string): ReadLayer {
  const out: ReadLayer = { name, kind: "other", level: -1, marks: [], holes: [], plated: true, skipped: [] };
  const skip = (what: string) => { if (!out.skipped.includes(what)) out.skipped.push(what); };
  const tools = new Map<number, Shape>();
  const macros = new Map<string, string[]>();
  let [unit, places, zeros] = [1, 1e6, false];
  let whole = 4;
  let [x, y, dark, tool, how, area] = [0, 0, true, 0, 1, false];
  let contours: XY[][] = [];
  let arcs = false;
  const macro = (lines: string[], given: number[]): Shape => {
    const shape: Shape = { strokes: [], rings: [], r: 0 };
    const vars = [...given];
    for (const line of lines) {
      if (/^\s*0/.test(line)) continue;
      const set = /^\$(\d+)=(.+)$/.exec(line);
      if (set) { vars[Number(set[1]) - 1] = sum(set[2], vars); continue; }
      const n = line.split(",").map((part) => sum(part, vars));
      const on = n[1] !== 0;
      const put = (points: XY[], degrees = 0) => shape.rings.push({ points: points.map((p) => { const [a, b] = turn(p, degrees); return [a * unit, b * unit]; }), dark: on });
      if (n[0] === 1) { const [a, b] = turn([n[3], n[4]], n[5] ?? 0); shape.strokes.push(disc([a * unit, b * unit], (n[2] / 2) * unit, on)); }
      else if (n[0] === 20 || n[0] === 2) { const [w, a, b, c, d] = n.slice(2); const long = Math.hypot(c - a, d - b) || 1; const [u, v] = [(-(d - b) / long) * (w / 2), ((c - a) / long) * (w / 2)]; put([[a + u, b + v], [c + u, d + v], [c - u, d - v], [a - u, b - v]], n[7] ?? 0); }
      else if (n[0] === 21) put(rect(n[2], n[3]).map(([a, b]) => [a + n[4], b + n[5]]), n[6] ?? 0);
      else if (n[0] === 4) { const points: XY[] = []; for (let k = 0; k <= n[2]; k += 1) points.push([n[3 + 2 * k], n[4 + 2 * k]]); put(points.slice(0, -1), n[5 + 2 * n[2]] ?? 0); }
      else if (n[0] === 5) put(many(n[2], n[5], 0).map(([a, b]) => [a + n[3], b + n[4]]), n[6] ?? 0);
      else skip(`AM ${n[0]}`);
    }
    return shape;
  };
  const add = (mark: Mark) => { if (out.marks.length < MOST) out.marks.push(mark); else skip("size"); };
  // Files may turn, mirror or scale every shape that follows. First it is mirrored, then turned.
  let [mirror, turned, scale] = ["N", 0, 1];
  const put = (p: XY): XY => { const [a, b] = turn([mirror.includes("X") ? -p[0] : p[0], mirror.includes("Y") ? -p[1] : p[1]], turned); return [a * scale, b * scale]; };
  const flash = (at: XY) => {
    const shape = tools.get(tool);
    if (!shape) { skip("D"); return; }
    for (const { points, dark: on } of shape.rings) add({ dark: dark === on, rings: [points.map(put).map(([a, b]) => [a + at[0], b + at[1]])] });
    for (const { a: from, b: to, r, dark: on } of shape.strokes) { const [a, b] = [put(from), put(to)]; add({ dark: dark === on, a: [a[0] + at[0], a[1] + at[1]], b: [b[0] + at[0], b[1] + at[1]], r: r * scale }); }
  };
  const number = (raw: string) => {
    const sign = raw[0] === "-" ? -1 : 1;
    let digits = raw.replace(/^[+-]/, "");
    if (digits.includes(".")) return sign * Number(digits) * unit;
    // Old files leave out the zeros at the end instead of those in front.
    if (zeros) digits = digits.padEnd(whole + Math.round(Math.log10(places)), "0");
    return (sign * Number(digits) * unit) / places;
  };
  for (const part of text.replace(/\r|\n/g, "").matchAll(/%([^%]*)%|([^*%]+)\*/g)) {
    if (part[1] !== undefined) {
      const lines = part[1].split("*").filter(Boolean);
      const first = lines[0] ?? "";
      if (first.startsWith("AM")) { macros.set(first.slice(2), lines.slice(1)); continue; }
      for (const line of lines) {
        const code = line.slice(0, 2);
        if (code === "FS") { const found = /X(\d)(\d)/.exec(line); if (found) { whole = Number(found[1]); places = 10 ** Number(found[2]); } zeros = line[2] === "T"; if (line.slice(3, 4) === "I") skip("FS I"); }
        else if (code === "MO") unit = line.includes("IN") ? 25.4 : 1;
        else if (code === "LP") dark = line[2] !== "C";
        else if (code === "LM") mirror = line.slice(2);
        else if (code === "LR") turned = Number(line.slice(2)) || 0;
        else if (code === "LS") scale = Number(line.slice(2)) || 1;
        else if (code === "AD") {
          const found = /^ADD(\d+)([^,]+),?(.*)$/.exec(line);
          if (!found) continue;
          const n = found[3] ? found[3].split("X").map(Number) : [];
          const [w, h = w] = n.map((mm) => mm * unit);
          const shape: Shape = { strokes: [], rings: [], r: (w || 0) / 2 };
          if (found[2] === "C") { shape.strokes.push(disc([0, 0], w / 2)); if (n[1]) skip("C hole"); }
          else if (found[2] === "R") { shape.rings.push({ points: rect(w, h), dark: true }); shape.r = Math.min(w, h) / 2; }
          else if (found[2] === "O") { const r = Math.min(w, h) / 2; shape.strokes.push({ a: [r - w / 2, r - h / 2], b: [w / 2 - r, h / 2 - r], r, dark: true }); shape.r = r; }
          else if (found[2] === "P") shape.rings.push({ points: many(Math.min(12, Math.max(3, n[1])), w, n[2] ?? 0), dark: true });
          else { const known = macros.get(found[2]); if (!known) skip(found[2]); else try { Object.assign(shape, macro(known, n)); } catch { skip(found[2]); } }
          tools.set(Number(found[1]), shape);
        } else if (line.startsWith("TF.FileFunction")) {
          const [what, one, side] = line.slice(16).split(",");
          out.kind = ({ Copper: "copper", Soldermask: "mask", Paste: "paste", Legend: "print", Profile: "edge" } as Record<string, FileKind>)[what] ?? "other";
          if (what === "Copper") { out.level = Number(one.replace(/\D/g, "")) - 1; void side; } else if (one === "Top") out.level = 0;
        } else if (code === "SR" ? !/^SR(X1Y1.*)?$/.test(line) : code === "AB" || code === "IP" && line.includes("NEG")) skip(code);
      }
      continue;
    }
    let word = part[2].trim();
    if (word.startsWith("G04")) continue;
    for (let found = /^G(\d+)/.exec(word); found; found = /^G(\d+)/.exec(word)) {
      const g = Number(found[1]);
      if (g >= 1 && g <= 3) how = g;
      else if (g === 36) { area = true; contours = []; }
      else if (g === 37) { if (contours.length) add({ dark, rings: contours.filter((ring) => ring.length > 2) }); area = false; contours = []; }
      else if (g === 70) unit = 25.4;
      else if (g === 71) unit = 1;
      else if (g === 75) arcs = true;
      word = word.slice(found[0].length);
    }
    const found = /^(?:X([+-]?[\d.]+))?(?:Y([+-]?[\d.]+))?(?:I([+-]?[\d.]+))?(?:J([+-]?[\d.]+))?(?:D0*(\d+))?$/.exec(word);
    if (!found || !word) continue;
    const d = found[5] ? Number(found[5]) : found[1] || found[2] ? 1 : 0;
    if (d >= 10) { tool = d; continue; }
    const to: XY = [found[1] ? number(found[1]) : x, found[2] ? number(found[2]) : y];
    if (d === 2) { if (area) contours.push([to]); }
    else if (d === 3) flash(to);
    else if (d === 1) {
      const path: XY[] = [];
      if (how === 1) path.push(to);
      else {
        if (!arcs) skip("G74");
        const c: XY = [x + (found[3] ? number(found[3]) : 0), y + (found[4] ? number(found[4]) : 0)];
        const r = Math.hypot(x - c[0], y - c[1]);
        const start = Math.atan2(y - c[1], x - c[0]);
        let sweep = Math.atan2(to[1] - c[1], to[0] - c[0]) - start;
        if (how === 3) { while (sweep <= 1e-9) sweep += 2 * Math.PI; } else while (sweep >= -1e-9) sweep -= 2 * Math.PI;
        const n = Math.max(4, Math.ceil(Math.abs(sweep) / 0.15));
        for (let k = 1; k <= n; k += 1) path.push([c[0] + r * Math.cos(start + (sweep * k) / n), c[1] + r * Math.sin(start + (sweep * k) / n)]);
      }
      if (area) { if (!contours.length) contours.push([[x, y]]); contours[contours.length - 1].push(...path); }
      else { const shape = tools.get(tool); if (!shape) skip("D"); let from: XY = [x, y]; for (const p of path) { if (shape) add({ dark, a: from, b: p, r: shape.r * scale }); from = p; } }
    }
    [x, y] = to;
  }
  if (out.kind === "other") Object.assign(out, byName(name));
  return out;
}
/** Files without a note inside are known by their name. */
function byName(name: string): { kind: FileKind; level: number } {
  const n = name.toLowerCase();
  const is = (test: RegExp) => test.test(n);
  if (is(/\.(gko|gm1|gml|oln)$|edge|outline|profile/)) return { kind: "edge", level: -1 };
  if (is(/\.gts$|(top|f)[._-]?(solder)?mask|f_mask/)) return { kind: "mask", level: 0 };
  if (is(/\.gbs$|(bot|bottom|b)[._-]?(solder)?mask/)) return { kind: "mask", level: -1 };
  if (is(/\.gto$|(top|f)[._-]?silk/)) return { kind: "print", level: 0 };
  if (is(/\.gbo$|(bot|bottom|b)[._-]?silk/)) return { kind: "print", level: -1 };
  if (is(/\.gt?bp$|\.gtp$|paste/)) return { kind: "paste", level: is(/gtp|top|f[._-]/) ? 0 : -1 };
  if (is(/\.(gtl|cmp)$|top|f[._-]cu/)) return { kind: "copper", level: 0 };
  if (is(/\.(gbl|sol)$|bot|b[._-]cu/)) return { kind: "copper", level: 99 };
  const inner = /\.g(?:l|p)?(\d+)l?$|in(?:ner)?_?(\d+)/.exec(n);
  if (inner) return { kind: "copper", level: Number(inner[1] ?? inner[2]) };
  return { kind: "other", level: -1 };
}
export function readDrill(name: string, text: string): ReadLayer {
  const out: ReadLayer = { name, kind: "drill", level: -1, marks: [], holes: [], plated: !/npth|nonplated|non-plated/i.test(name + text.slice(0, 600)), skipped: [] };
  let unit = /INCH|^M72/m.test(text) ? 25.4 : 1;
  const inch = unit !== 1;
  let trailing = /(INCH|METRIC),?LZ/.test(text);
  const format = /(?:METRIC|INCH)[^\n]*?(0+)\.(0+)/.exec(text) ?? /;FILE_FORMAT=(\d):(\d)/.exec(text);
  const [whole, places] = format ? (/\d:\d/.test(format[0]) ? [Number(format[1]), Number(format[2])] : [format[1].length, format[2].length]) : inch ? [2, 4] : [3, 3];
  const sizes = new Map<number, number>();
  let [tool, x, y] = [0, 0, 0];
  const number = (raw: string) => { if (raw.includes(".")) return Number(raw) * unit; const sign = raw[0] === "-" ? -1 : 1; let digits = raw.replace(/^[+-]/, ""); if (trailing) digits = digits.padEnd(whole + places, "0"); return (sign * Number(digits) * unit) / 10 ** places; };
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith(";")) continue;
    if (line === "M71") unit = 1;
    if (line === "M72") unit = 25.4;
    if (/,TZ/.test(line)) trailing = false;
    const size = /^T0*(\d+)(?:[^C]*)C([\d.]+)/.exec(line);
    if (size) { sizes.set(Number(size[1]), Number(size[2]) * unit); continue; }
    const pick = /^T0*(\d+)$/.exec(line);
    if (pick) { tool = Number(pick[1]); continue; }
    const slot = /^X([+-]?[\d.]+)Y([+-]?[\d.]+)G85X([+-]?[\d.]+)Y([+-]?[\d.]+)/.exec(line);
    if (slot) { out.marks.push({ dark: true, a: [number(slot[1]), number(slot[2])], b: [number(slot[3]), number(slot[4])], r: (sizes.get(tool) ?? 0) / 2 }); continue; }
    const hit = /^(?:G05)?(?:X([+-]?[\d.]+))?(?:Y([+-]?[\d.]+))?$/.exec(line);
    if (hit && (hit[1] || hit[2])) { if (hit[1]) x = number(hit[1]); if (hit[2]) y = number(hit[2]); if (out.holes.length < MOST) out.holes.push({ at: [x, y], across: sizes.get(tool) ?? 0 }); }
    else if (/^G0[0-3]X|^M15/.test(line) && !out.skipped.includes("G00")) out.skipped.push("G00");
  }
  return out;
}
export const readAny = (name: string, text: string): ReadLayer | null => (/^\s*(M48|%\s*\n?M48)/.test(text) || /^M48/m.test(text.slice(0, 2000)) ? readDrill(name, text) : /%FS|%ADD|D0?[123]\*/.test(text) ? readGerber(name, text) : null);
