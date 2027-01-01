import { forSolver, loadTarget } from "../build/load";
import { unsureCuts } from "../build/making";
import type { Contact } from "../build/protocol";
import { factsOfDesign, type ShapeFacts } from "../build/real";
import { isSound, resolveDesign, type Resolved } from "../build/resolve";
import { buildDesign, cutOpens, meshOf, placed, trackShapes, type BuiltPart, type Kernel } from "../build/shape";
import { runTest as runBody } from "../build/tests";
import type { Design, TestId as BodyTestId, TestReport as BodyReport } from "../build/types";
import { runTest as runCircuit } from "../circuit/tests";
import { CannotRun } from "../strong/field";
import { askFor, judge } from "../strong/judge";
import type { Solved } from "../strong/report";
import { followCircuit } from "./follow";
import type { Tools } from "./types";

/** Further apart than this is not a gap any more, as on the Build page. */
const FAR_MM = 50;

/**
 * The engines themselves, on the thread that calls them: Build's tests with real contacts, the finished shapes read and the strength solver,
 * the tests of Circuits, and the follower.
 * For a worker and for tests. The programs of the circuit must have been built before (see `programs` in ../code/brains).
 */
export function directTools(k: Kernel): Tools {
  // Shapes live outside the memory that tidies itself up, so each call frees what it made.
  const freeAll = trackShapes(k);
  const freed = <T>(work: () => T): T => { try { return work(); } finally { freeAll(); } };

  const contactsOf = (design: Design): Contact[] => {
    const resolved = resolveDesign(design);
    const built = buildDesign(k, resolved);
    const shown = resolved.parts.filter((part) => !part.part.hidden && isSound(part) && !built.get(part.id)!.shape.isEmpty());
    const shapes = shown.map((part) => placed(built.get(part.id)!.shape, part.pose));
    const found: Contact[] = [];
    for (let i = 0; i < shown.length; i += 1) for (let j = i + 1; j < shown.length; j += 1) {
      const overlap = Math.max(0, shapes[i].intersect(shapes[j]).volume());
      const gap = overlap > 0 ? 0 : shapes[i].minGap(shapes[j], FAR_MM);
      found.push({ a: shown[i].id, b: shown[j].id, overlap, gap: gap >= FAR_MM ? null : gap });
    }
    return found;
  };

  /**
   * What the finished shapes say, by part: loose pieces, what hangs in the air, thin places. The tests of Build look at these on its page, so they do here.
   * A shape that cannot be read leaves them out: the making test then says that the finished shapes were not looked at, and passes nothing by them.
   */
  const factsOf = (resolved: Resolved, built?: ReadonlyMap<string, BuiltPart>): Record<string, ShapeFacts> | undefined => {
    try { return factsOfDesign(k, resolved, built); } catch { return undefined; }
  };

  const loadTest = (design: Design): BodyReport => {
    const resolved = resolveDesign(design);
    const target = loadTarget(design, resolved);
    const built = target && isSound(target) ? buildDesign(k, resolved, new Set([target.id])) : undefined;
    const shape = target && built?.get(target.id);
    // Only the part that is loaded is read: a part in pieces that do not touch carries nothing, whatever a formula says of its sizes.
    const facts = built ? factsOf(resolved, built) : undefined;
    // Bars, plates and brackets held and loaded the plain way are answered by formula. Anything else waits for the solver.
    const first = runBody(design, "load", null, resolved, null, null, undefined, facts);
    if (!target) return first;
    const waits = first.headline.key === "build.strong.waiting";
    // What the formulas pass is checked a second way with the solver, as on the Build page. What they fail, or cannot tell, stays as it is.
    if (!waits && (forSolver(first) || first.verdict !== "pass")) return first;
    const asked = shape && !shape.shape.isEmpty() ? askFor(design, target, meshOf(shape.shape)) : null;
    if (!asked) return waits ? runBody(design, "load", null, resolved, { trouble: "app", detail: "part?" }, null, undefined, facts) : first;
    let solved: Solved;
    try {
      solved = judge(asked);
    } catch (error) {
      // The second way is a check on the first: where it cannot run, the answer of the formulas stands by itself.
      if (!waits) return first;
      solved = error instanceof CannotRun ? { trouble: error.why } : { trouble: "app", detail: error instanceof Error ? error.message.slice(0, 160) : String(error) };
    }
    return runBody(design, "load", null, resolved, solved, asked, undefined, facts);
  };

  /** The making test with the finished shapes read, as on the Build page: what each shape says, and whether a cut in a tank goes through to the room inside. */
  const makeTest = (design: Design): BodyReport => {
    const resolved = resolveDesign(design);
    let built: Map<string, BuiltPart> | undefined;
    try { built = buildDesign(k, resolved); } catch { built = undefined; }
    const opens: Record<string, boolean> = {};
    for (const part of built ? resolved.parts : []) {
      for (const tank of part.steps.filter((step) => step.kind === "tank" && step.op === "add")) {
        for (const cut of unsureCuts(part.steps, tank)) {
          // A cut whose shape cannot be made is left without an answer: the making test then says it cannot tell. Copies of a cut share its name: it goes through where any of them does.
          try { opens[cut.id] = cutOpens(k, tank, cut, resolved, built, part) || Boolean(opens[cut.id]); } catch { /* left out */ }
        }
      }
    }
    return runBody(design, "make", null, resolved, undefined, undefined, built ? opens : undefined, built ? factsOf(resolved, built) : undefined);
  };

  return {
    bodyTest: async (design: Design, id: BodyTestId) => freed(() => (id === "load" ? loadTest(design) : id === "make" ? makeTest(design) : runBody(design, id, id === "fit" ? contactsOf(design) : null))),
    circuitTest: async (circuit, id) => runCircuit(circuit, id),
    follow: async (circuit, seconds, how) => followCircuit(circuit, seconds, how),
    volumes: async (design) => freed(() => {
      const resolved = resolveDesign(design);
      const built = buildDesign(k, resolved);
      return Object.fromEntries(resolved.parts.flatMap((part) => { const one = built.get(part.id); return one && isSound(part) && !Object.keys(one.errors).length && !one.shape.isEmpty() ? [[part.id, one.shape.volume()]] : []; }));
    }),
  };
}
