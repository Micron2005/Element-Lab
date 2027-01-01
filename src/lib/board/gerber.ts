import type { Circuit } from "../circuit/types";
import { bridges } from "./bridges";
import { apart, boundsOf, padShape, type Shape } from "./geometry";
import { padOnLayer, type Laid } from "./netlist";
import { silk } from "./silk";
import type { Board, XY } from "./types";

export interface MadeFile { name: string; text: string }
/** Millimetres with six places behind the point, and y the other way up. */
const num = (mm: number) => String(Math.round(mm * 1e6));
const spot = ([x, y]: XY) => `X${num(x)}Y${num(-y)}`;
const size = (mm: number) => mm.toFixed(4);

/** One layer in the language of the machines (Gerber X2, RS-274X). */
class Layer {
  private tools = new Map<string, number>();
  private body: string[] = [];
  private tool = 0;
  private dark = true;
  constructor(private what: string, private dark0 = true) {}
  private use(shape: string) {
    let n = this.tools.get(shape);
    if (!n) this.tools.set(shape, (n = 10 + this.tools.size));
    if (n !== this.tool) { this.body.push(`D${n}*`); this.tool = n; }
  }
  polarity(dark: boolean) { if (dark !== this.dark) { this.body.push(dark ? "%LPD*%" : "%LPC*%"); this.dark = dark; } }
  line(points: XY[], width: number) { this.use(`C,${size(width)}`); points.forEach((p, k) => this.body.push(`${spot(p)}D0${k ? 1 : 2}*`)); }
  disc(at: XY, across: number) { this.use(`C,${size(across)}`); this.body.push(`${spot(at)}D03*`); }
  box(at: XY, [w, h]: XY) { this.use(`R,${size(w)}X${size(h)}`); this.body.push(`${spot(at)}D03*`); }
  long(at: XY, [w, h]: XY) { if (Math.abs(w - h) < 1e-6) this.disc(at, w); else { this.use(`O,${size(w)}X${size(h)}`); this.body.push(`${spot(at)}D03*`); } }
  area(points: XY[]) { this.body.push("G36*", ...points.map((p, k) => `${spot(p)}D0${k ? 1 : 2}*`), `${spot(points[0])}D01*`, "G37*"); }
  shape(shape: Shape, more: number) {
    if ("box" in shape) { const [l, t, r, b] = shape.box; this.box([(l + r) / 2, (t + b) / 2], [r - l + 2 * more, b - t + 2 * more]); }
    else if (shape.a[0] === shape.b[0] && shape.a[1] === shape.b[1]) this.disc(shape.a, 2 * (shape.r + more));
    else this.line([shape.a, shape.b], 2 * (shape.r + more));
  }
  text(): string {
    return ["%TF.GenerationSoftware,Science Lab,Boards,1*%", `%TF.FileFunction,${this.what}*%`, `%TF.FilePolarity,${this.dark0 ? "Positive" : "Negative"}*%`, "%FSLAX46Y46*%", "%MOMM*%", ...[...this.tools].map(([shape, n]) => `%ADD${n}${shape}*%`), "G01*", "%LPD*%", ...this.body, "M02*", ""].join("\n");
  }
}

/** The edge of the board as points, a little inside when asked. */
export function outline(board: Board, less = 0): XY[] {
  if (board.shape === "round") return Array.from({ length: 180 }, (_, k) => { const a = (k * Math.PI) / 90; const r = board.size[0] / 2 - less; return [r * Math.cos(a), r * Math.sin(a)]; });
  const [w, h] = [board.size[0] / 2 - less, board.size[1] / 2 - less];
  const c = Math.max(0, Math.min(board.corner, board.size[0] / 2, board.size[1] / 2) - less);
  if (c < 0.01) return [[-w, -h], [w, -h], [w, h], [-w, h]];
  return ([[w - c, -h + c, -90], [w - c, h - c, 0], [-w + c, h - c, 90], [-w + c, -h + c, 180]] as const).flatMap(([x, y, from]) => Array.from({ length: 13 }, (_, k): XY => { const a = ((from + k * 7.5) * Math.PI) / 180; return [x + c * Math.cos(a), y + c * Math.sin(a)]; }));
}
export const middleRing = (board: Board, more = 0): XY[] => Array.from({ length: 120 }, (_, k) => { const a = (k * Math.PI) / 60; const r = board.middle / 2 + more; return [r * Math.cos(a), r * Math.sin(a)]; });

export const FILL_EDGE = 0.4;

export function copperLayer(laid: Laid, layer: number): string {
  const { board, pads } = laid;
  // The one layer of a board with one layer is underneath, where legs are soldered.
  const place = board.layers === 1 ? "Bot" : layer === 0 ? "Top" : layer === board.layers - 1 ? "Bot" : "Inr";
  const out = new Layer(`Copper,L${layer + 1},${place}`);
  const mine = pads.filter((pad) => padOnLayer(pad, layer, board.layers));
  const tracks = board.tracks.filter((track) => track.layer === layer);
  const fill = board.fills.find((item) => item.layer === layer);
  const net = fill && laid.netOf.get(fill.pin);
  if (net !== undefined) {
    const owner = ownersOf(laid);
    out.area(outline(board, FILL_EDGE));
    out.polarity(false);
    if (board.middle) out.area(middleRing(board, FILL_EDGE));
    for (const pad of mine) if (pad.net !== net || pad.hole) out.shape(padShape(pad), board.gap);
    for (const track of tracks) if (owner.get(track.id) !== net) out.line(track.points, track.width + 2 * board.gap);
    for (const via of board.vias) if (owner.get(via.id) !== net) out.disc(via.at, via.across + 2 * board.gap);
    for (const hole of board.holes) out.disc(hole.at, hole.across + 2 * FILL_EDGE);
    for (const coil of laid.coils) { for (const line of coil.lines) if (line.layer === layer) out.line(line.points, line.width + 2 * board.gap); for (const dot of coil.dots) out.disc(dot.at, dot.across + 2 * board.gap); }
    out.polarity(true);
    const others: Shape[] = [
      ...mine.filter((pad) => pad.net !== net).map(padShape), ...tracks.filter((track) => owner.get(track.id) !== net).flatMap((track) => track.points.slice(1).map((b, k): Shape => ({ a: track.points[k], b, r: track.width / 2 }))),
      ...board.vias.filter((via) => owner.get(via.id) !== net).map((via): Shape => ({ a: via.at, b: via.at, r: via.across / 2 })), ...board.holes.map((hole): Shape => ({ a: hole.at, b: hole.at, r: hole.across / 2 + 0.2 })),
    ];
    for (const pad of mine) if (pad.net === net && pad.hole) for (const { from, to, width } of bridges(board, pad, others)) out.line([from, to], width);
  }
  for (const track of tracks) out.line(track.points, track.width);
  for (const coil of laid.coils) { for (const line of coil.lines) if (line.layer === layer) out.line(line.points, line.width); for (const dot of coil.dots) out.disc(dot.at, dot.across); }
  for (const via of board.vias) out.disc(via.at, via.across);
  for (const pad of mine) if (pad.round) out.long(pad.at, pad.size); else out.box(pad.at, pad.size);
  return out.text();
}
/** Which net each track and via touches, found by following them from the pads. */
export function ownersOf(laid: Laid): Map<string, number> {
  const { board, pads } = laid;
  const owner = new Map<string, number>();
  // A track of no width is no copper, and belongs to nothing.
  const things = [...board.tracks.filter((track) => track.width > 0).map((track) => ({ id: track.id, layers: [track.layer], shapes: track.points.slice(1).map((b, k): Shape => ({ a: track.points[k], b, r: track.width / 2 })) })), ...board.vias.map((via) => ({ id: via.id, layers: Array.from({ length: board.layers }, (_, k) => k), shapes: [{ a: via.at, b: via.at, r: via.across / 2 } as Shape] }))];
  const todo = pads.map((pad) => ({ net: pad.net, layers: Array.from({ length: board.layers }, (_, k) => k).filter((layer) => padOnLayer(pad, layer, board.layers)), shapes: [padShape(pad)] }));
  while (todo.length) {
    const now = todo.pop()!;
    for (const thing of things) if (!owner.has(thing.id) && thing.layers.some((layer) => now.layers.includes(layer)) && thing.shapes.some((shape) => now.shapes.some((other) => near(shape, other)))) { owner.set(thing.id, now.net); todo.push({ net: now.net, layers: thing.layers, shapes: thing.shapes }); }
  }
  return owner;
}
function near(a: Shape, b: Shape): boolean {
  const [p, q] = [boundsOf(a), boundsOf(b)];
  return p[0] <= q[2] && p[2] >= q[0] && p[1] <= q[3] && p[3] >= q[1] && apart(a, b) < -0.01;
}

const mask = (laid: Laid, side: "top" | "bottom", paste: boolean): string => {
  const out = new Layer(`${paste ? "Paste" : "Soldermask"},${side === "top" ? "Top" : "Bot"}`, paste);
  for (const pad of laid.pads) if (pad.hole ? !paste : pad.side === side) {
    const more = paste ? 0 : 0.05;
    const big = paste && Math.min(...pad.size) >= 1.5 && laid.items.find((item) => item.id === pad.item)?.foot.hard === 3;
    // Under a big metal pad less solder is wanted, in squares, or the chip floats up on it.
    if (big) { const [n, m] = pad.size.map((s) => Math.max(1, Math.round(s / 1.5))); for (let x = 0; x < n; x += 1) for (let y = 0; y < m; y += 1) out.box([pad.at[0] + ((x + 0.5) / n - 0.5) * pad.size[0], pad.at[1] + ((y + 0.5) / m - 0.5) * pad.size[1]], [(pad.size[0] / n) * 0.8, (pad.size[1] / m) * 0.8]); }
    else if (pad.round) out.long(pad.at, [pad.size[0] + 2 * more, pad.size[1] + 2 * more]);
    else out.box(pad.at, [pad.size[0] + 2 * more, pad.size[1] + 2 * more]);
  }
  return out.text();
};
function drill(tools: { at: XY; across: number }[], plated: boolean, layers: number): string {
  const sizes = [...new Set(tools.map((hole) => hole.across.toFixed(3)))].sort();
  return ["M48", `; #@! TF.FileFunction,${plated ? "Plated" : "NonPlated"},1,${layers},${plated ? "PTH" : "NPTH"}`, "FMAT,2", "METRIC", "G90", ...sizes.map((mm, k) => `T${k + 1}C${mm}`), "%", "G05",
    ...sizes.flatMap((mm, k) => [`T${k + 1}`, ...tools.filter((hole) => hole.across.toFixed(3) === mm).map(({ at }) => `X${at[0].toFixed(4)}Y${(-at[1]).toFixed(4)}`)]), "M30", ""].join("\n");
}
/** What is printed on the board as its name. */
export const boardTitle = (name: string) => safeName(name).replace(/-/g, " ").toUpperCase().slice(0, 24);
export const safeName = (name: string) => name.normalize("NFD").replace(/[^\w -]/g, "").trim().replace(/\s+/g, "-").slice(0, 40) || "board";

/** All files a board maker needs. */
export function makerFiles(laid: Laid, circuit: Circuit): MadeFile[] {
  const { board, pads } = laid;
  const name = safeName(circuit.name);
  const last = board.layers - 1;
  const printed = silk(laid, circuit.own, boardTitle(name)).lines;
  const ink = (side: "top" | "bottom") => { const out = new Layer(`Legend,${side === "top" ? "Top" : "Bot"}`); for (const line of printed) if (line.side === side) out.line(line.points, line.width); return out.text(); };
  const edge = new Layer("Profile,NP");
  const around = outline(board);
  edge.line([...around, around[0]], 0.1);
  if (board.middle) { const ring = middleRing(board); edge.line([...ring, ring[0]], 0.1); }
  const files: MadeFile[] = [];
  const add = (end: string, text: string) => files.push({ name: `${name}.${end}`, text });
  for (let k = 0; k < board.layers; k += 1) add(board.layers === 1 ? "GBL" : k === 0 ? "GTL" : k === last ? "GBL" : `G${k}`, copperLayer(laid, k));
  if (board.layers > 1) add("GTS", mask(laid, "top", false));
  add("GBS", mask(laid, "bottom", false));
  add("GTO", ink("top"));
  if (printed.some((line) => line.side === "bottom")) add("GBO", ink("bottom"));
  if (pads.some((pad) => !pad.hole && pad.side === "top")) add("GTP", mask(laid, "top", true));
  if (pads.some((pad) => !pad.hole && pad.side === "bottom")) add("GBP", mask(laid, "bottom", true));
  add("GKO", edge.text());
  // On a board with one layer nothing is plated.
  const legs = [...pads.filter((pad) => pad.hole).map((pad) => ({ at: pad.at, across: pad.hole })), ...board.vias.map((via) => ({ at: via.at, across: via.hole })), ...laid.coils.flatMap((coil) => coil.dots.map((dot) => ({ at: dot.at, across: dot.hole })))];
  const screws = board.holes.map((hole) => ({ at: hole.at, across: hole.across }));
  const [plated, bare] = board.layers > 1 ? [legs, screws] : [[], [...legs, ...screws]];
  if (plated.length) files.push({ name: `${name}-PTH.DRL`, text: drill(plated, true, board.layers) });
  if (bare.length) files.push({ name: `${name}-NPTH.DRL`, text: drill(bare, false, board.layers) });
  return files;
}
