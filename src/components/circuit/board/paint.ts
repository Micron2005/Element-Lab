import { middleRing, outline, ownersOf } from "@/lib/board/gerber";
import { padOnLayer, type Laid } from "@/lib/board/netlist";
import { silk } from "@/lib/board/silk";
import type { Side, XY } from "@/lib/board/types";
import type { OwnPart } from "@/lib/circuit/types";
import type { Print } from "../../build/scene";

/** Colours of the lacquer: over bare board, over copper, and of the letters on it. */
export const MASKS = {
  green: ["#0b4a2c", "#17713f", "#eef4f0"], blue: ["#0d2f73", "#1a4ea6", "#eef2f8"], black: ["#121415", "#26292b", "#eef0f1"],
  red: ["#7a1414", "#a82420", "#f8efee"], white: ["#e3e5e2", "#d3d6d0", "#1a1c1d"], purple: ["#35104f", "#54207a", "#f2ecf6"],
} as const;
export type Mask = keyof typeof MASKS;

/** Draws one face of a finished board, as big as the graphics chip of a phone can take. */
export function facePrint(laid: Laid, own: readonly OwnPart[], side: Side, mask: Mask, title: string, box: Print["box"]): Print {
  const { board, pads, coils } = laid;
  const [wide, high] = [box[2] - box[0], box[3] - box[1]];
  const scale = Math.min(56, 2048 / Math.max(wide, high));
  const layer = side === "top" ? 0 : board.layers - 1;
  const [bare, over, ink] = MASKS[mask];
  const one = (share: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(wide * scale * share));
    canvas.height = Math.max(1, Math.round(high * scale * share));
    const pen = canvas.getContext("2d")!;
    pen.setTransform(canvas.width / wide, 0, 0, canvas.height / high, (-box[0] * canvas.width) / wide, (box[3] * canvas.height) / high);
    pen.lineCap = pen.lineJoin = "round";
    return { canvas, pen };
  };
  // The second one: green is how dull, blue how much metal. The third: how high.
  const all = [one(1), one(0.5), one(0.5)];
  type Coat = readonly [string, string, string];
  const LACQUER: Coat = [bare, "rgb(0 95 0)", "#404040"];
  const COPPER: Coat = [over, "rgb(0 85 0)", "#808080"];
  const GOLD: Coat = ["#e6bf62", "rgb(0 70 255)", "#707070"];
  const BARE: Coat = ["#8f8650", "rgb(0 160 0)", "#303030"];
  const each = (coat: Coat, draw: (pen: CanvasRenderingContext2D) => void) => all.forEach(({ pen }, k) => { pen.fillStyle = pen.strokeStyle = coat[k]; draw(pen); });
  const path = (pen: CanvasRenderingContext2D, line: readonly XY[]) => { pen.beginPath(); line.forEach(([x, y], k) => (k ? pen.lineTo(x, y) : pen.moveTo(x, y))); if (line.length === 1) pen.lineTo(line[0][0] + 0.001, line[0][1]); };
  const stroke = (coat: Coat, line: readonly XY[], width: number) => each(coat, (pen) => { path(pen, line); pen.lineWidth = width; pen.stroke(); });
  const dot = (coat: Coat, [x, y]: XY, r: number) => each(coat, (pen) => { pen.beginPath(); pen.arc(x, y, r, 0, 2 * Math.PI); pen.fill(); });
  const pad = (coat: Coat, { at, size, round }: { at: XY; size: XY; round: boolean }, more: number) => each(coat, (pen) => { const [w, h] = [size[0] + 2 * more, size[1] + 2 * more]; pen.beginPath(); pen.roundRect(at[0] - w / 2, at[1] - h / 2, w, h, round ? Math.min(w, h) / 2 : Math.max(0, more)); pen.fill(); });

  // With one layer all copper is underneath: the top has only lacquer, letters and bare holes.
  const empty = board.layers === 1 && side === "top";
  each(LACQUER, (pen) => pen.fillRect(box[0], -box[3], wide, high));
  const tracks = empty ? [] : board.tracks.filter((track) => track.layer === layer);
  const mine = empty ? [] : pads.filter((item) => padOnLayer(item, layer, board.layers));
  const fill = empty ? undefined : board.fills.find((item) => item.layer === layer);
  const net = fill && laid.netOf.get(fill.pin);
  if (net !== undefined) {
    const owner = ownersOf(laid);
    each(COPPER, (pen) => { path(pen, outline(board)); pen.closePath(); pen.fill(); });
    const rim = [...outline(board)];
    stroke(LACQUER, [...rim, rim[0]], 0.8);
    if (board.middle) stroke(LACQUER, middleRing(board), 0.8);
    for (const track of tracks) if (owner.get(track.id) !== net) stroke(LACQUER, track.points, track.width + 2 * board.gap);
    for (const item of mine) if (item.net !== net || item.hole) pad(LACQUER, item, board.gap);
    for (const item of mine) if (item.net === net && item.hole) { const [w, h] = [item.size[0] / 2 + board.gap + 0.2, item.size[1] / 2 + board.gap + 0.2]; stroke(COPPER, [[item.at[0] - w, item.at[1]], [item.at[0] + w, item.at[1]]], 0.5); stroke(COPPER, [[item.at[0], item.at[1] - h], [item.at[0], item.at[1] + h]], 0.5); }
    for (const via of board.vias) if (owner.get(via.id) !== net) dot(LACQUER, via.at, via.across / 2 + board.gap);
    for (const hole of board.holes) dot(LACQUER, hole.at, hole.across / 2 + 0.4);
  }
  if (!empty) for (const coil of coils) { for (const line of coil.lines) if (line.layer === layer) stroke(COPPER, line.points, line.width); for (const at of coil.dots) dot(COPPER, at.at, at.across / 2); }
  for (const track of tracks) stroke(COPPER, track.points, track.width);
  // Small holes are covered by the lacquer, which sinks into them a little.
  const pits = [...board.vias, ...coils.flatMap((coil) => coil.dots)];
  for (const via of pits) { if (!empty) dot(COPPER, via.at, via.across / 2); dot(["#00000088", "rgb(0 120 0)", "#000"], via.at, via.hole / 2); }
  for (const item of mine) { pad(BARE, item, 0.05); pad(GOLD, item, 0); }
  if (empty) for (const item of pads) if (item.hole) dot(BARE, item.at, item.hole / 2 + 0.15);
  for (const hole of board.holes) dot(BARE, hole.at, hole.across / 2 + 0.15);
  for (const line of silk(laid, own, title).lines) if (line.side === side) stroke([ink, "rgb(0 170 0)", "#686868"], line.points, line.width);
  return { colour: all[0].canvas, shine: all[1].canvas, height: all[2].canvas, box };
}
