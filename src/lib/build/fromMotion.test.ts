import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { make } from "../motion/better";
import { fromItem } from "../motion/bought";
import { emptyDesign } from "../motion/doc";
import { EXAMPLES } from "../motion/examples";
import { LIBRARY } from "../motion/library";
import { cleanDesign } from "./clean";
import { buildFrom } from "./fromMotion";
import { resolveDesign } from "./resolve";
import { buildDesign, placed, type Kernel } from "./shape";
import { runTest } from "./tests";
import type { Contact } from "./protocol";
import type { Design } from "./types";

let kernel: Kernel;
beforeAll(async () => {
  const m = await Module();
  m.setup();
  kernel = m;
});

/** Builds it for real, and says which parts share space. */
function builtOf(design: Design) {
  const resolved = resolveDesign(design);
  const built = buildDesign(kernel, resolved);
  const errors = [...built.entries()].flatMap(([id, part]) => Object.values(part.errors).map((why) => `${design.parts.find((item) => item.id === id)!.name}: ${why.key}`));
  const shapes = resolved.parts.map((part) => ({ id: part.id, shape: placed(built.get(part.id)!.shape, part.pose), faults: [part.placeError, ...Object.values(part.errors)].filter(Boolean) }));
  const contacts: Contact[] = [];
  for (let i = 0; i < shapes.length; i += 1) for (let j = i + 1; j < shapes.length; j += 1) {
    const overlap = Math.max(0, shapes[i].shape.intersect(shapes[j].shape).volume());
    contacts.push({ a: shapes[i].id, b: shapes[j].id, overlap, gap: overlap > 0 ? 0 : shapes[i].shape.minGap(shapes[j].shape, 50) });
  }
  return { resolved, contacts, errors: [...errors, ...shapes.flatMap((part) => part.faults.map((fault) => fault!.key))] };
}
const say = (key: string) => key;

const cases = [
  ...LIBRARY.map((item) => [item.id, { ...emptyDesign("x", "bought"), bought: fromItem(item) }] as const),
  ...EXAMPLES.filter((item) => item.how !== "bought").map((item) => [`example ${item.id}`, make({ ...emptyDesign("x", "motor"), job: item.job }, item.how, item.volts)] as const),
];

describe("a motor in the Build page", () => {
  it.each(cases)("%s fits in its housing", (_, motion) => {
    const design = buildFrom(motion, say);
    if ("why" in design) {
      expect(["wire", "muscle", "engine"]).toContain(motion.bought.family);
      return;
    }
    expect(cleanDesign(JSON.parse(JSON.stringify(design)))).toEqual(design);
    const { resolved, contacts, errors } = builtOf(design);
    expect(errors).toEqual([]);
    const fit = runTest(design, "fit", contacts, resolved);
    expect(fit.findings.filter((item) => item.level === "fail" || item.level === "warn").map((item) => `${item.id} ${JSON.stringify(item.text)}`)).toEqual([]);
  });
});
