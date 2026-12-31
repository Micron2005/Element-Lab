import { newDesign, newPart, newStep } from "../build/doc";
import type { Design, Part } from "../build/types";
import { wire } from "../circuit/doc";
import { fromMotion, wireUp } from "../circuit/fromMotion";
import { arrange } from "../circuit/layout";
import { OWN } from "../circuit/own";
import type { Circuit } from "../circuit/types";
import { fromItem } from "../motion/bought";
import { emptyDesign } from "../motion/doc";
import { LIBRARY } from "../motion/library";
import { easyJob } from "../motion/size";
import { newProject } from "./clean";
import { EXAMPLE_IDS, type ExampleId } from "./keys";
import sketches from "./sketches.data.json";
import type { Project } from "./types";

export type { ExampleId };
export const EXAMPLES: ExampleId[] = [...EXAMPLE_IDS];
/** A body, a circuit and the project that joins them, each ready to be saved in its own store. */
export interface Made { design: Design; circuit: Circuit; project: Project }
/** Names and the notes in the code come from the caller, in the reader's language. */
type Say = (key: string) => string;
/** The Arduino programs are kept as they are written, in sketches.data.json. Their notes are numbered there and put in here, in the reader's language. */
const sketch = (code: string, notes: string[]): string => code.replace(/\$(\d)/g, (_, n: string) => notes[Number(n) - 1]);
type Specs = Parameters<typeof wire>[1];

/** A mover from the Motors library with the driver, the board and the wiring that Circuits itself gives it. */
export function wired(item: string, name: string): Circuit {
  const found = LIBRARY.find((one) => one.id === item)!;
  const ready = fromMotion(easyJob({ ...emptyDesign(found.name, "bought"), bought: fromItem(found) }));
  if ("why" in ready) throw new Error(`${item}: ${ready.why}`);
  const made = wireUp(ready, name);
  if (!made) throw new Error(`${item}:driver`);
  return made.circuit;
}

/** Takes the bench supply out and joins what hung on it to something else. Adds parts and wires, and gives the board its program. */
function rebuilt(base: Circuit, plus: string, minus: string, parts: Specs, nets: string[], code: string, board: Record<string, string> = {}): Circuit {
  const swap = (ref: string) => (ref === "b.plus" ? plus : ref === "b.minus" ? minus : ref);
  const more = wire(base.name, parts, nets, base.own);
  return arrange({
    ...base,
    parts: [...base.parts.filter((part) => part.id !== "b").map((part) => (part.kind === "uno" ? { ...part, code, options: { ...part.options, ...board } } : part)), ...more.parts],
    wires: [...base.wires.map((item) => ({ ...item, a: swap(item.a), b: swap(item.b) })).filter((item) => item.a !== item.b), ...more.wires.map((item) => ({ ...item, id: `x${item.id}` }))],
  });
}
const sized = (sizes: Record<string, number>): Record<string, string> => Object.fromEntries(Object.entries(sizes).map(([key, value]) => [key, String(value)]));
const joined = (a: Part, b: Part, kind: Design["joins"][number]["kind"]): Design["joins"][number] => ({ id: `${b.id}-${a.id}`, a: a.id, b: b.id, kind, glue: "epoxy" });

/** A bottle of foaming soap, which is as thin as water, under a little pressure. A push button opens its way out for a moment, through a solenoid. */
function soap(say: Say): Made {
  const design = newDesign(say("project.example.soap"));
  const bottle = newPart(say("project.part.bottle"), newStep("tube", "mm", sized({ outside: 56, wall: 3, length: 130, floor: 6 })));
  const nozzle = newPart(say("build.kind.nozzle"), newStep("nozzle", "mm", sized({ fits: 49.8, flange: 56, thick: 6, plug: 10, wall: 3, tip: 6, hole: 2, straight: 4 })), { seat: { on: bottle.id, end: "top" } });
  const box = newPart(say("project.part.housing"), newStep("box", "mm", sized({ length: 100, width: 70, height: 45, wall: 2, floor: 2 })), { at: ["90", "0", "0"] });
  const lid = newPart(say("build.kind.lid"), newStep("lid", "mm", sized({ length: 100, width: 70, thick: 2, lip: 4, inset: 2.2 })), { seat: { on: box.id, end: "top" } });
  design.parts = [bottle, nozzle, box, lid];
  design.joins = [joined(bottle, nozzle, "screwed"), joined(box, lid, "push-fit")];
  design.tests.pressure = { ...design.tests.pressure, part: bottle.id, bar: 0.1 };
  design.tests.spray = { ...design.tests.spray, mode: "now", fluid: "plain:water" };

  const code = sketch(sketches.soap, [say("project.code.dose"), say("project.code.once")]);
  const circuit = rebuilt(wired("sol-adafruit-413-12v", design.name), "p.plus", "p.minus", { p: ["lithium", { cells: "3", ah: 2, most: 4 }], k: ["button"] }, ["p.plus u.vin", "u.d2 k.1", "k.2 u.gnd2"], code, { usb: "no" });
  const mover = circuit.parts.find((part) => part.kind.startsWith(OWN))!.id;
  const project: Project = { ...newProject(design.name), body: design.id, circuit: circuit.id, sits: box.id, links: [{ mover, does: "valve", part: bottle.id, keeps: "steady" }] };
  return { design, circuit, project };
}

/** A small linear actuator pushes a bolt out of its housing and draws it back, at the press of a button. */
function bolt(say: Say): Made {
  const design = newDesign(say("project.example.bolt"));
  const box = newPart(say("project.part.housing"), newStep("box", "mm", sized({ length: 110, width: 75, height: 40, wall: 3, floor: 3 })));
  const lid = newPart(say("build.kind.lid"), newStep("lid", "mm", sized({ length: 110, width: 75, thick: 3, lip: 4, inset: 3.2 })), { seat: { on: box.id, end: "top" } });
  const rod = newPart(say("project.part.bolt"), newStep("bar", "mm", sized({ length: 70, width: 10, height: 10 }), { shape: "round" }), { at: ["100", "0", "15"] });
  design.parts = [box, lid, rod];
  design.joins = [joined(box, lid, "screwed")];
  // What it takes to slide the bolt, at its end, with the other end held in the housing. The actuator pushes along the bolt, straight into its end: the link says so.
  design.tests.load = { ...design.tests.load, part: rod.id, kg: 0.3, where: "tip", held: "one", staysOn: false };

  const code = sketch(sketches.bolt, [say("project.code.rest"), say("project.code.shut"), say("project.code.once")]);
  const circuit = rebuilt(wired("actuonix-pq12-63-12", design.name), "p.plus", "p.minus", { p: ["lithium", { cells: "3", ah: 2, most: 4 }], k: ["button"] }, ["p.plus u.vin", "u.d2 k.1", "k.2 u.gnd2"], code, { usb: "no" });
  const mover = circuit.parts.find((part) => part.kind.startsWith(OWN))!.id;
  const project: Project = { ...newProject(design.name), body: design.id, circuit: circuit.id, sits: box.id, links: [{ mover, does: "push", part: rod.id, way: "in" }] };
  return { design, circuit, project };
}

/** A small geared stepper turns a screw that presses the plunger of a syringe. It runs from a USB plug. */
function pump(say: Say): Made {
  const design = newDesign(say("project.example.pump"));
  const barrel = newPart(say("project.part.barrel"), newStep("tube", "mm", sized({ outside: 19, wall: 2, length: 80, floor: 0 })));
  const nozzle = newPart(say("build.kind.nozzle"), newStep("nozzle", "mm", sized({ fits: 14.8, flange: 19, thick: 3, plug: 6, wall: 1.5, tip: 8, hole: 0.8, straight: 4 })), { seat: { on: barrel.id, end: "top" } });
  // A round bar lies along its own x: stood up, on the middle line of the barrel, with its lower end 10 mm in.
  const plunger = newPart(say("project.part.plunger"), newStep("bar", "mm", sized({ length: 12, width: 14.9, height: 14.9 }), { shape: "round" }), { at: ["-7.45", "0", "16"], turn: ["0", "90", "0"] });
  design.parts = [barrel, nozzle, plunger];
  design.joins = [joined(barrel, nozzle, "screwed")];
  design.tests.pressure = { ...design.tests.pressure, part: barrel.id, bar: 0.5 };
  design.tests.spray = { ...design.tests.spray, mode: "now", fluid: "plain:water" };

  const base = wired("28byj-48-5v", design.name);
  const circuit = rebuilt(base, "u.5v", "u.gnd", {}, [], base.parts.find((part) => part.kind === "uno")!.code ?? "");
  const mover = circuit.parts.find((part) => part.kind.startsWith(OWN))!.id;
  const project: Project = { ...newProject(design.name), body: design.id, circuit: circuit.id, sits: null, links: [{ mover, does: "squeeze", part: barrel.id, bore: 15, lead: 2 }] };
  return { design, circuit, project };
}

export const examples: Record<ExampleId, (say: Say) => Made> = { soap, bolt, pump };
