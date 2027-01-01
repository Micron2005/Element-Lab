import { itemOf } from "../motion/bought";
import { needOf } from "../motion/job";
import { lookOf } from "../motion/look";
import type { Piece } from "../motion/mesh";
import { strains } from "../motion/tryEngine";
import type { Design as Motion } from "../motion/types";
import { newDesign, newPart, newStep, tidy } from "./doc";
import { PRINTER } from "./making";
import { MATERIALS } from "./materials";
import { NAME_PATTERN } from "./expr";
import { resolveDesign } from "./resolve";
import { runTest } from "./tests";
import type { Design, Part, Step } from "./types";

/** What cannot be housed or drawn: a bare wire or hose, or sizes that do not work out. */
export type NotBuilt = { why: "thin" | "problem" | "size" | "engine" };
type Say = (key: string) => string;
type Box = [low: number[], high: number[]];

const boxOf = (pieces: Piece[]): Box => {
  const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (const { mesh: { points } } of pieces) for (let i = 0; i < points.length; i += 6) for (let k = 0; k < 3; k += 1) { low[k] = Math.min(low[k], points[i + k]); high[k] = Math.max(high[k], points[i + k]); }
  return [low, high];
};
/** What comes out of the body: a shaft, a rod or a horn. Springs, arms and what it lifts belong to neither. */
const RODS = ["shaft", "rod", "plunger", "former", "horn"];
const LOOSE = ["arm", "weight", "tip", "steel", "load", "end", "high", "foot"];
const round1 = (n: number) => Math.round(n * 10) / 10;
const size = (n: number) => tidy(Math.round(n * 100) / 100);

/** A round bar that stands up: bars are drawn lying down along x. */
function upright(across: number, long: number, bottom: number, x = 0, y = 0): { step: Step; at: [string, string, string]; turn: [string, string, string] } {
  return { step: newStep("bar", "mm", { length: size(long), width: size(across), height: size(across) }, { shape: "round" }), at: [size(x - across / 2), size(y), size(bottom + long / 2)], turn: ["0", "90", "0"] };
}

/** The motor on the Motors page as parts for the Build page: its own body and shaft, and a housing with a lid around it, all in sizes that can be changed. */
export function buildFrom(motion: Motion, say: Say): Design | NotBuilt {
  if (motion.kind === "bought" && ["wire", "muscle"].includes(motion.bought.family)) return { why: "thin" };
  const engine = motion.kind === "engine" || (motion.kind === "bought" && motion.bought.family === "engine");
  const look = lookOf(motion, 0);
  if (!look) return { why: "problem" };
  const design = newDesign(motion.name.slice(0, 80) || say("build.motor.name"));
  const named = (key: string) => { const word = say(`build.name.${key}`); return NAME_PATTERN.test(word) ? word : key; };
  const [wall, gap] = [named("wall"), named("gap")];
  if (engine) return motion.kind === "engine" ? cylinderOf(design, motion, say, wall, gap, named("head")) : { why: "engine" };

  const bodies = look.pieces.filter((piece) => !RODS.includes(piece.id) && !LOOSE.includes(piece.id) && !piece.id.startsWith("spring"));
  const [low, high] = boxOf(bodies);
  const item = motion.kind === "bought" ? itemOf(motion.bought) : undefined;
  const given = item?.size?.length === 3 && motion.bought.family !== "servo" && motion.bought.family !== "screw" ? item.size : null;
  const [a, b, tall] = given ?? [high[0] - low[0], high[1] - low[1], high[2] - low[2]];
  const square = motion.kind === "step" || motion.kind === "swing" || (motion.kind === "bought" && ["step", "servo", "piezo"].includes(motion.bought.family)) || Math.abs(a - b) > 0.02 * a;
  if (!(Math.max(a, b, tall) < 1500) || Math.min(a, b, tall) < 0.6) return { why: "size" };
  const [x, y] = square ? [-(low[0] + high[0]) / 2, -(low[1] + high[1]) / 2] : [0, 0];

  // A body that turns needs air around it. One that stands still only has to slide in.
  const turns = bodies.some((piece) => piece.moves === "spin" && Math.max(...boxOf([piece])[1].slice(0, 2)) > 0.45 * Math.max(a, b)) && !(motion.kind === "round" && motion.round.drive === "brushed");
  const across = Math.max(a, b);
  const air = round1(turns ? Math.max(0.5, across * 0.02) : 0.3);
  const thick = round1(Math.min(12, Math.max(1.2, across * 0.05)));
  design.names = [{ name: wall, value: size(thick) }, { name: gap, value: size(air) }];
  const lip = round1(Math.max(1.5, thick));
  const steel: Partial<Part> = { material: "steel", making: "cut" };
  const at = ["0", "0", `${wall} + ${gap}`] as [string, string, string];

  const rods = look.pieces.filter((piece) => RODS.includes(piece.id));
  const rod = rods.length ? boxOf(rods) : null;
  const wide = rod ? Math.max(0.5, Math.min(rod[1][0] - rod[0][0], 0.6 * Math.min(a, b))) : 0;
  // It has to come out through the lid.
  const above = rod ? Math.max(rod[1][2] - high[2], 2 * thick + lip + 2 * air + Math.max(3, wide)) : 0;
  const body = newPart(say("build.motor.body"), square ? newStep("bar", "mm", { length: size(a), width: size(b), height: size(tall) }) : newStep("ring", "mm", { outside: size(across), inside: size(wide * 1.01 + 0.1), height: size(tall) }), { ...steel, at });
  if (!wide && !square) body.steps[0] = { ...upright(across, tall, 0).step };
  if (!wide && !square) Object.assign(body, { turn: ["0", "90", "0"], at: [size(-across / 2), "0", `${wall} + ${gap} + ${size(tall / 2)}`] });
  design.parts.push(body);
  if (wide) {
    const start = square ? tall : 0;
    const stick = upright(wide, above + tall - start, start, x, y);
    design.parts.push(newPart(say(rods[0].moves === "slide" ? "build.motor.rod" : "build.motor.shaft"), stick.step, { ...steel, at: [stick.at[0], stick.at[1], `${wall} + ${gap} + ${stick.at[2]}`], turn: stick.turn }));
  }

  // The housing: a floor under it, room around it, and a lid that the shaft comes through.
  const room = `${wall} + 2*${gap} + ${size(tall + lip)}`;
  // Past what a printer has room for, it is cut from metal.
  const huge = [a, b].some((n) => n + 2 * (air + thick) > Math.min(PRINTER[0], PRINTER[1])) || thick + 2 * air + tall + lip > PRINTER[2];
  const made: Partial<Part> = huge ? { material: "aluminium", making: "cut" } : { material: "petg" };
  const [outA, outB] = [a, b].map((n) => `${size(n)} + 2*${gap} + 2*${wall}`);
  const housing = newPart(say("build.motor.housing"), square ? newStep("box", "mm", { length: outA, width: outB, height: room, wall, floor: wall }) : newStep("tube", "mm", { outside: outA, wall, length: room, floor: wall }), made);
  // A way out for its wires, low in the side.
  const cable = round1(Math.min(8, Math.max(1, across * 0.12), 0.5 * tall));
  housing.steps.push({ ...newStep("hole", "mm", { across: size(cable), depth: `4*${wall} + ${gap}` }, { along: "x" }), at: [`${size(a / 2)} + ${gap} + ${wall}/2`, "0", `${wall} + ${gap} + ${size(cable / 2)}`] });
  const lid = newPart(say("build.motor.lid"), square ? newStep("lid", "mm", { length: outA, width: outB, thick: wall, lip: size(lip), inset: `${wall} + 0.1` }) : newStep("cap", "mm", { fits: `${size(a)} + 2*${gap} - 0.2`, flange: outA, thick: wall, plug: size(lip), wall }), { ...made, seat: { on: housing.id, end: "top" } });
  if (wide) lid.steps.push({ ...newStep("hole", "mm", { across: `${size(wide)} + 2*${gap}`, depth: `4*${wall} + ${size(4 * lip)}` }), at: [size(x), size(y), "0"] });
  design.parts.push(housing, lid);
  design.joins = [{ id: `${lid.id}-${housing.id}`, a: housing.id, b: lid.id, kind: square ? "push-fit" : "screwed", glue: "epoxy" }];
  if (wide) design.tests.load = { ...design.tests.load, part: design.parts[1].id, ...askedOf(motion.job, rods[0].moves === "slide") };
  return design;
}

/** What the job asks of what comes out of the motor. A rod is pushed back along itself. A shaft is held at its foot and twisted, as hard as the motor has to turn at the worst moment. */
function askedOf(job: Motion["job"], slides: boolean): Partial<Design["tests"]["load"]> {
  const newtons = job.kind === "lift" ? job.liftKg * 9.81 : job.kind === "drive" ? (job.driveKg * 9.81) / 4 : job.force;
  if (slides) return { kg: Math.max(0.01, Number((newtons / 9.81).toPrecision(2))) };
  return { way: "twist", turn: Number((needOf(job).torque || 0.1).toPrecision(2)) };
}

/** An engine as far as a workshop can make it from here: a cylinder closed at one end, and a piston in it. Its pressure test starts at the peak it gets when it fires. */
function cylinderOf(design: Design, motion: Motion, say: Say, wall: string, gap: string, head: string): Design {
  const { engine } = motion;
  const { bore, stroke } = engine;
  const crown = round1(Math.max(1.5, bore * 0.09));
  const tall = round1(Math.max(4, bore * 0.65));
  const left = round1(Math.max(0.3, stroke / (engine.squeeze - 1)));
  const slack = Math.max(0.02, Math.round(bore * 0.5) / 1000);
  design.names = [{ name: wall, value: size(engine.wall) }, { name: gap, value: tidy(slack) }, { name: head, value: `1.4*${wall}` }];
  const cylinder = newPart(say("build.motor.cylinder"), newStep("tube", "mm", { outside: `${size(bore)} + 2*${wall}`, wall, length: `${size(stroke + tall + left)} + ${head}`, floor: head }), { material: engine.block === "aluminium" ? "aluminium" : "steel", making: "cut" });
  // The skirt of a small piston is as thin as its material can be cut, and no thinner.
  const skirt = Math.max(MATERIALS.aluminium.makings.cut?.minWall ?? 0, bore * 0.06);
  const piston = newPart(say("build.motor.piston"), newStep("tube", "mm", { outside: `${size(bore)} - 2*${gap}`, wall: size(skirt), length: size(tall), floor: size(crown) }), { material: "aluminium", making: "cut", at: ["0", "0", `${head} + ${size(left)}`] });
  design.parts = [cylinder, piston];
  design.tests.pressure = { part: cylinder.id, bar: Math.round(strains(engine, engine.bestAt).peak / 1e5), margin: 2, staysOn: false };
  return firmEnds(design, head);
}

/**
 * The wall is the person's own choice in Motors, and is checked there. The face of the piston and the closed end of the cylinder are chosen here,
 * so they are made thick enough for the peak, with the margin the test asks. A flat plate bends with the square of its thickness.
 */
function firmEnds(design: Design, head: string): Design {
  let next = design;
  for (let round = 0; round < 3; round += 1) {
    const report = runTest(next, "pressure");
    const [cylinder, piston] = resolveDesign(next).parts;
    const used = (id: string) => Math.max(0, ...report.findings.filter((item) => item.id === "floor" && item.part === id).map((item) => item.used ?? 0));
    const thicker = (mm: number, by: number) => Math.ceil(mm * Math.sqrt(by) * 10 + 0.5) / 10;
    const [end, face] = [used(cylinder.id), used(piston.id)];
    if (end <= 1 && face <= 1) break;
    if (end > 1) next = { ...next, names: next.names.map((item) => (item.name === head ? { ...item, value: size(thicker(cylinder.steps[0].v.floor, end)) } : item)) };
    if (face > 1) next = { ...next, parts: next.parts.map((part) => (part.id === piston.id ? { ...part, steps: part.steps.map((step, i) => (i ? step : { ...step, sizes: { ...step.sizes, floor: size(thicker(piston.steps[0].v.floor, face)) } })) } : part)) };
  }
  return next;
}
