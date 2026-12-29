import type { Laid } from "../board/netlist";
import { rectOn } from "../board/netlist";
import { newDesign, newPart, newStep, tidy } from "./doc";
import type { Design, Part, Step } from "./types";

const size = (n: number) => tidy(Math.round(n * 100) / 100);
const LONGEST = 1900;
/** The parts limit of a design leaves room for the board, a box and its lid. */
const BLOCKS = 24;

/** A finished board for the Build page: the plate with its holes, a block for every tall part, and a box with a lid around it. On the Build page y goes up, so it is turned over. */
export function plateFrom(name: string, laid: Laid, say: (key: string) => string): Design | null {
  const { board } = laid;
  const [w, h] = board.shape === "round" ? [board.size[0], board.size[0]] : board.size;
  if (Math.max(w, h) > LONGEST || Math.min(w, h) < 1) return null;
  const design = newDesign(name.slice(0, 80) || say("board.build.board"));
  const placed = laid.items.filter((item) => !item.waiting && item.foot.tall > 0.3);
  const high = (side: "top" | "bottom") => Math.max(0, ...placed.filter((item) => item.place.side === side).map((item) => item.foot.tall));
  // Legs of parts stick out below by about this much.
  const under = Math.max(high("bottom"), laid.pads.some((pad) => pad.hole > 0.4) ? 2.5 : 0.5);
  const [wall, gap] = [2, 0.4];
  const floor = wall + under + 0.5;
  const top = floor + board.thick;
  const hole = (across: number, x: number, y: number, deep = board.thick * 4): Step => ({ ...newStep("hole", "mm", { across: size(across), depth: size(deep) }), at: [size(x), size(-y), size(board.thick / 2)] });
  const plate = newPart(say("board.build.board"), board.shape === "round" ? newStep("bar", "mm", { length: size(board.thick), width: size(w), height: size(w) }, { shape: "round" }) : newStep("plate", "mm", { length: size(w), width: size(h), thick: size(board.thick) }), { material: "fr4", making: "cut", at: ["0", "0", size(floor)] });
  if (board.shape === "round") Object.assign(plate.steps[0], { turn: ["0", "90", "0"], at: [size(-w / 2), "0", size(board.thick / 2)] });
  if (board.middle) plate.steps.push(hole(board.middle, 0, 0));
  for (const { at, across } of board.holes) plate.steps.push(hole(across, at[0], at[1]));
  design.parts.push(plate);
  const blocks: Part[] = [...placed].sort((a, b) => b.foot.tall - a.foot.tall).slice(0, BLOCKS).map((item) => {
    const [l, t, r, b] = rectOn(item.place, item.foot.body);
    const low = item.place.side === "top" ? top : floor - item.foot.tall;
    return newPart(item.mark, newStep("plate", "mm", { length: size(Math.max(1, r - l)), width: size(Math.max(1, b - t)), thick: size(item.foot.tall) }), { material: "abs", making: "moulded", at: [size((l + r) / 2), size(-(t + b) / 2), size(low)] });
  });
  design.parts.push(...blocks);
  const room = size(top + high("top") + 1 + 4);
  const [outA, outB] = [size(w + 2 * gap + 2 * wall), size(h + 2 * gap + 2 * wall)];
  const box = newPart(say("board.build.box"), board.shape === "round" ? newStep("tube", "mm", { outside: outA, wall: size(wall), length: room, floor: size(wall) }) : newStep("box", "mm", { length: outA, width: outB, height: room, wall: size(wall), floor: size(wall) }));
  const lid = newPart(say("board.build.lid"), board.shape === "round" ? newStep("cap", "mm", { fits: size(w + 2 * gap - 0.2), flange: outA, thick: size(wall), plug: "4", wall: size(wall) }) : newStep("lid", "mm", { length: outA, width: outB, thick: size(wall), lip: "4", inset: size(wall + 0.1) }), { seat: { on: box.id, end: "top" } });
  design.parts.push(box, lid);
  design.joins = [{ id: `${lid.id}-${box.id}`, a: box.id, b: lid.id, kind: "push-fit", glue: "epoxy" }];
  design.tests.load = { ...design.tests.load, part: plate.id, kg: 0.5 };
  return design;
}
