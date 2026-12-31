import type { MadeFile } from "./gerber";
import type { Laid } from "./netlist";
import { readAny, type Mark, type ReadLayer } from "./read";
import type { XY } from "./types";

export interface Proof {
  ok: boolean;
  /** Pins that the files join although the circuit does not, and the other way round. */
  shorts: [string, string][];
  opens: [string, string][];
  /** Holes that should be there and are not. */
  holes: number;
  /** Lines and dots looked at. */
  marks: number;
  /** Copper in the files that has no size, as a track 0 mm wide: a machine draws nothing there. */
  empty: number;
}

const areaOf = (ring: XY[]) => Math.abs(ring.reduce((sum, p, k) => { const q = ring[(k + 1) % ring.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
/** A stroke with a tool of no width, or an area without any: nothing is drawn, whatever the file says is there. */
export const drawsNothing = (mark: Mark): boolean => ("rings" in mark ? mark.rings.every((ring) => !(areaOf(ring) > 1e-12)) : !(mark.r > 0));

/** Copper of one layer as dots. */
export function paint(marks: Mark[], left: number, top: number, step: number, nx: number, ny: number): Uint8Array {
  const dots = new Uint8Array(nx * ny);
  const row = (y: number, from: number, to: number, value: number) => { const [a, b] = [Math.max(0, Math.ceil(from)), Math.min(nx - 1, Math.floor(to))]; if (b >= a) dots.fill(value, y * nx + a, y * nx + b + 1); };
  for (const mark of marks) {
    // A line of no width would otherwise still colour the dots it happens to run through.
    if (drawsNothing(mark)) continue;
    const value = mark.dark ? 1 : 0;
    if ("rings" in mark) {
      const edges = mark.rings.filter((ring) => areaOf(ring) > 1e-12).flatMap((ring) => ring.map((p, k) => [p, ring[(k + 1) % ring.length]] as const));
      const ys = edges.flatMap(([p, q]) => [p[1], q[1]]);
      for (let y = Math.max(0, Math.ceil((ys.reduce((a, b) => Math.min(a, b), Infinity) - top) / step)); y <= Math.min(ny - 1, Math.floor((ys.reduce((a, b) => Math.max(a, b), -Infinity) - top) / step)); y += 1) {
        const at = top + y * step + 1e-7;
        const cuts = edges.filter(([p, q]) => p[1] <= at !== q[1] <= at).map(([p, q]) => p[0] + ((at - p[1]) * (q[0] - p[0])) / (q[1] - p[1])).sort((a, b) => a - b);
        for (let k = 0; k + 1 < cuts.length; k += 2) row(y, (cuts[k] - left) / step, (cuts[k + 1] - left) / step, value);
      }
      continue;
    }
    const { a, b, r } = mark;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const long = Math.hypot(dx, dy);
    for (let y = Math.max(0, Math.ceil((Math.min(a[1], b[1]) - r - top) / step)); y <= Math.min(ny - 1, Math.floor((Math.max(a[1], b[1]) + r - top) / step)); y += 1) {
      const at = top + y * step;
      // The round ends, and the straight part between them.
      let [from, to] = [Infinity, -Infinity];
      for (const end of [a, b]) { const h = r * r - (at - end[1]) ** 2; if (h >= 0) { from = Math.min(from, end[0] - Math.sqrt(h)); to = Math.max(to, end[0] + Math.sqrt(h)); } }
      if (long > 1e-9) {
        const [ux, uy] = [(-dy / long) * r, (dx / long) * r];
        const corners: XY[] = [[a[0] + ux, a[1] + uy], [b[0] + ux, b[1] + uy], [b[0] - ux, b[1] - uy], [a[0] - ux, a[1] - uy]];
        corners.forEach((p, k) => { const q = corners[(k + 1) % 4]; if (p[1] <= at !== q[1] <= at) { const x = p[0] + ((at - p[1]) * (q[0] - p[0])) / (q[1] - p[1]); from = Math.min(from, x); to = Math.max(to, x); } });
      }
      if (to >= from) row(y, (from - left) / step, (to - left) / step, value);
    }
  }
  return dots;
}

/** Opens the finished files again, follows their copper dot by dot, and compares what it joins with the circuit. */
export function prove(laid: Laid, files: MadeFile[]): Proof {
  const read = files.map((file) => readAny(file.name, file.text)).filter((item): item is ReadLayer => item !== null);
  const copper = read.filter((item) => item.kind === "copper").sort((a, b) => a.level - b.level);
  const { board, pads, nets } = laid;
  const [W, H] = board.shape === "round" ? [board.size[0], board.size[0]] : board.size;
  const step = Math.max(Math.min(0.05, board.gap / 3), Math.sqrt((W * H * board.layers) / 2.4e7));
  const [nx, ny] = [Math.ceil(W / step) + 1, Math.ceil(H / step) + 1];
  const [left, top] = [-W / 2, -H / 2];
  // Lumps of copper on each layer get numbers of their own, and plated holes join them.
  const parent: number[] = [];
  const root = (k: number) => { let at = k; while (parent[at] !== at) at = parent[at] = parent[parent[at]]; return at; };
  const maps = copper.map((layer) => {
    const dots = paint(layer.marks, left, top, step, nx, ny);
    const names = new Int32Array(nx * ny);
    // The hole in the middle is milled out, with any copper that crosses it.
    if (board.middle) for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) if (Math.hypot(left + x * step, top + y * step) < board.middle / 2) dots[y * nx + x] = 0;
    for (let y = 0, k = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1, k += 1) if (dots[k]) {
      const [west, north] = [x ? names[k - 1] : 0, y ? names[k - nx] : 0];
      if (west && north) { names[k] = west; const [a, b] = [root(west - 1), root(north - 1)]; if (a !== b) parent[a] = b; } else if (west || north) names[k] = west || north;
      else { parent.push(parent.length); names[k] = parent.length; }
    }
    return names;
  });
  /** The copper at a place, or right around a hole there. */
  const lump = (layer: number, [x, y]: XY, r: number): number => {
    for (const [dx, dy] of r ? [[r, 0], [-r, 0], [0, r], [0, -r]] : [[0, 0]]) { const [a, b] = [Math.round((x + dx - left) / step), Math.round((y + dy - top) / step)]; const name = a >= 0 && b >= 0 && a < nx && b < ny ? maps[layer][b * nx + a] : 0; if (name) return root(name - 1); }
    return -1;
  };
  const holes = read.filter((item) => item.kind === "drill").flatMap((item) => item.holes.map((hole) => ({ ...hole, plated: item.plated })));
  for (const hole of holes) if (hole.plated) {
    const met = maps.map((_, layer) => lump(layer, hole.at, hole.across / 2 + step)).filter((name) => name >= 0);
    for (const name of met.slice(1)) parent[root(name)] = root(met[0]);
  }
  const place = (p: XY): XY => [p[0], -p[1]];
  const of = pads.map((pad) => { const layer = pad.hole ? 0 : pad.side === "top" ? 0 : board.layers - 1; const name = lump(layer, place(pad.at), pad.hole ? pad.hole / 2 + step : 0); return name < 0 ? -1 : root(name); });
  // Copper of a coil joins its two ends, as it should: to the files it is only a long track. So those nets count as one here.
  const one = nets.map((_, n) => n);
  const same = (n: number): number => (one[n] === n ? n : same(one[n]));
  for (const { item } of laid.coils) { const mine = pads.filter((pad) => pad.item === item); for (const pad of mine) one[same(pad.net)] = same(mine[0].net); }
  const shorts: Proof["shorts"] = [];
  const opens: Proof["opens"] = [];
  const first = new Map<number, number>();
  const byNet = new Map<number, number>();
  const said = new Set<string>();
  const inPart = new Map<string, number>();
  // Legs that are one inside the part count as joined.
  pads.forEach((pad, k) => { const other = inPart.get(pad.ref); if (other === undefined) inPart.set(pad.ref, k); else if (pad.joined && of[k] >= 0 && of[other] >= 0) parent[root(of[k])] = root(of[other]); });
  pads.forEach((pad, k) => {
    const name = of[k] < 0 ? -1 : root(of[k]);
    const other = first.get(name);
    if (name >= 0 && other !== undefined && same(pads[other].net) !== same(pad.net)) { const key = [pads[other].net, pad.net].sort().join(); if (!said.has(key)) { said.add(key); shorts.push([pads[other].ref, pad.ref]); } }
    if (name >= 0 && other === undefined) first.set(name, k);
    if (!nets[pad.net].used && name >= 0) return;
    const mate = byNet.get(same(pad.net));
    if (mate === undefined) byNet.set(same(pad.net), k);
    if (name < 0 || (mate !== undefined && (of[mate] < 0 || root(of[mate]) !== name))) opens.push([pads[mate ?? k].ref, pad.ref]);
  });
  const wanted = [...pads.filter((pad) => pad.hole).map((pad) => ({ at: place(pad.at), across: pad.hole })), ...board.vias.map((via) => ({ at: place(via.at), across: via.hole })), ...board.holes.map((hole) => ({ at: place(hole.at), across: hole.across })), ...laid.coils.flatMap((coil) => coil.dots.map((dot) => ({ at: place(dot.at), across: dot.hole })))];
  const missing = wanted.filter((want) => !holes.some((hole) => Math.hypot(hole.at[0] - want.at[0], hole.at[1] - want.at[1]) < 0.01 && Math.abs(hole.across - want.across) < 0.01)).length;
  const empty = copper.reduce((sum, layer) => sum + layer.marks.filter(drawsNothing).length, 0);
  return { ok: !shorts.length && !opens.length && !missing && !empty && copper.length === board.layers && holes.length === wanted.length, shorts, opens, holes: missing, marks: read.reduce((sum, item) => sum + item.marks.length + item.holes.length, 0), empty };
}
