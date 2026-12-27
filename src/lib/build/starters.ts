import { newDesign, newPart, newStep } from "./doc";
import { NAME_PATTERN } from "./expr";
import type { Design } from "./types";

export type StarterId = "bracket" | "box" | "bottle";
export const STARTERS: StarterId[] = ["bracket", "box", "bottle"];

/** Ready-made designs. Their names come from the caller, in the reader's language. */
export function starter(id: StarterId, say: (key: string) => string): Design {
  const design = newDesign(say(`build.starter.${id}`));
  // Sizes are named in the reader's language too, and must stay names the sums can read.
  const named = (key: string) => {
    const word = say(`build.name.${key}`);
    return NAME_PATTERN.test(word) ? word : key;
  };
  const [long, wide, wall, inside] = ["long", "wide", "wall", "inside"].map(named);
  if (id === "bracket") {
    const part = newPart(say("build.kind.bracket"), newStep("bracket", "mm", { arm: "80", height: "70", width: "30", thick: "10", corner: "8", screw: "4" }), { material: "petg", up: "y" });
    design.parts = [part];
    design.tests.load = { ...design.tests.load, part: part.id, kg: 2 };
  }
  if (id === "box") {
    design.names = [{ name: long, value: "80" }, { name: wide, value: "50" }, { name: wall, value: "2" }];
    const box = newPart(say("build.kind.box"), newStep("box", "mm", { length: long, width: wide, height: "30", wall, floor: wall }), { material: "pla" });
    const lid = newPart(say("build.kind.lid"), newStep("lid", "mm", { length: long, width: wide, thick: "2", lip: "4", inset: `${wall} + 0.2` }), { material: "pla", seat: { on: box.id, end: "top" } });
    design.parts = [box, lid];
    design.joins = [{ id: `${lid.id}-${box.id}`, a: box.id, b: lid.id, kind: "push-fit", glue: "epoxy" }];
  }
  if (id === "bottle") {
    // Starts too thin for its pressure, so the first test shows a failure, its reason and a fix.
    design.names = [{ name: inside, value: "30" }, { name: wall, value: "2" }];
    const body = newPart(say("build.starter.body"), newStep("tube", "mm", { outside: `${inside} + 2*${wall}`, wall, length: "90", floor: "5" }), { material: "petg" });
    const nozzle = newPart(say("build.kind.nozzle"), newStep("nozzle", "mm", { fits: `${inside} - 0.2`, flange: `${inside} + 2*${wall}`, thick: "6", plug: "12", wall: "2", tip: "4", hole: "2", straight: "4" }),
      { material: "petg", seat: { on: body.id, end: "top" } });
    design.parts = [body, nozzle];
    design.joins = [{ id: `${nozzle.id}-${body.id}`, a: body.id, b: nozzle.id, kind: "screwed", glue: "epoxy" }];
    design.tests.pressure = { ...design.tests.pressure, part: body.id, bar: 3 };
  }
  return design;
}
