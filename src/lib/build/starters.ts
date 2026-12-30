import { newCopies, newDesign, newPart, newStep } from "./doc";
import { NAME_PATTERN } from "./expr";
import type { Design, Step } from "./types";

export type StarterId = "bracket" | "box" | "bottle" | "gears";
export const STARTERS: StarterId[] = ["bracket", "box", "bottle", "gears"];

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
  if (id === "gears") {
    // Shows the finer tools: soft edges, sunk screws in rows, letters, a drawing that is spun, and cuts round in a circle.
    const small = named("small"), large = named("large"), tooth = named("tooth");
    design.names = [{ name: small, value: "20" }, { name: large, value: "40" }, { name: tooth, value: "1.5" }];
    const far = `(${small} + ${large}) * ${tooth} / 2`;
    const put = (step: Step, more: Partial<Step>): Step => ({ ...step, ...more });
    const pin = (x: string) => put(newStep("cone", "mm", { across: "6", top: "6", height: "14" }), { at: [x, "0", "6"] });
    const base = newPart(say("build.starter.base"), newStep("plate", "mm", { length: "130", width: "76", thick: "6", corners: "10", edge: "1.2" }), { material: "abs", colour: "#2b3138" });
    base.steps.push(pin("-32"), pin(`${far} - 32`),
      put(newStep("screwhole", "mm", { across: "4.2", depth: "8", head: "8.4" }), { at: ["-57", "-30", "6"], copies: { ...newCopies("row", "mm"), count: "2", gap: "114", rows: "2", rowGap: "60" } }),
      put(newStep("text", "mm", { tall: "6", deep: "0.8" }, { weight: "bold" }), { op: "cut", text: "1 : 2", at: ["-32", "-28", "5.2"] }));
    const gear = (name: string, teeth: string, x: string, turn: string) => ({ ...newPart(say(name), newStep("gear", "mm", { teeth, tooth, thick: "8", bore: "6.3" }), { material: "brass", making: "cut" }), at: [x, "0", "6.2"] as [string, string, string], turn: ["0", "0", turn] as [string, string, string] });
    const [driver, driven] = [gear("build.starter.driver", small, "-32", "0"), gear("build.starter.driven", large, `${far} - 32`, `180 + 180 / ${large}`)];
    driven.steps.push(put(newStep("hole", "mm", { across: "12", depth: "20" }, { along: "z" }), { at: ["18", "0", "4"], copies: { ...newCopies("circle", "mm"), count: "6" } }));
    const knob = newPart(say("build.starter.knob"), put(newStep("drawn", "mm", {}, { made: "spun" }), { outline: [[3.15, 0, 0], [9, 0, 0.6], [9, 3, 1], [11, 5, 1.5], [11, 13, 2], [3.15, 14.5, 0.6]].map(([x, y, r]) => ({ x, y, r })) }), { material: "petg", colour: "#c8402f", at: ["-32", "0", "14.4"] });
    knob.steps.push(put(newStep("hole", "mm", { across: "2.4", depth: "40" }, { along: "z" }), { at: ["11.7", "0", "8"], copies: { ...newCopies("circle", "mm"), count: "18" } }));
    design.parts = [base, driver, driven, knob];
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
