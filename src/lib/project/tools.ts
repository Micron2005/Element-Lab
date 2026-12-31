import { loadTarget } from "../build/load";
import type { Contact } from "../build/protocol";
import { isSound, resolveDesign } from "../build/resolve";
import { buildDesign, meshOf, placed, trackShapes, type Kernel } from "../build/shape";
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
 * The engines themselves, on the thread that calls them: Build's tests with real contacts and the strength solver, the tests of Circuits, and the follower.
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

  const loadTest = (design: Design): BodyReport => {
    const resolved = resolveDesign(design);
    // Bars, plates and brackets held and loaded the plain way are answered by formula. Anything else waits for the solver.
    const first = runBody(design, "load", null, resolved, null, null);
    const target = loadTarget(design, resolved);
    if (first.headline.key !== "build.strong.waiting" || !target) return first;
    const built = buildDesign(k, resolved, new Set([target.id])).get(target.id);
    const asked = built && !built.shape.isEmpty() ? askFor(design, target, meshOf(built.shape)) : null;
    if (!asked) return runBody(design, "load", null, resolved, { trouble: "app", detail: "part?" }, null);
    let solved: Solved;
    try {
      solved = judge(asked);
    } catch (error) {
      solved = error instanceof CannotRun ? { trouble: error.why } : { trouble: "app", detail: error instanceof Error ? error.message.slice(0, 160) : String(error) };
    }
    return runBody(design, "load", null, resolved, solved, asked);
  };

  return {
    bodyTest: async (design: Design, id: BodyTestId) => freed(() => (id === "load" ? loadTest(design) : runBody(design, id, id === "fit" ? contactsOf(design) : null))),
    circuitTest: async (circuit, id) => runCircuit(circuit, id),
    follow: async (circuit, seconds) => followCircuit(circuit, seconds),
    volumes: async (design) => freed(() => {
      const resolved = resolveDesign(design);
      const built = buildDesign(k, resolved);
      return Object.fromEntries(resolved.parts.flatMap((part) => { const one = built.get(part.id); return one && isSound(part) && !Object.keys(one.errors).length && !one.shape.isEmpty() ? [[part.id, one.shape.volume()]] : []; }));
    }),
  };
}
