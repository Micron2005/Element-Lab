import Module from "manifold-3d";
import type { BuildReply, BuildRequest, Contact, PartShape } from "./protocol";
import { compose, invert, isSound, resolveDesign, type Resolved, type ResolvedPart } from "./resolve";
import { buildDesign, meshOf, placed, trackShapes, type BuiltPart } from "./shape";

/** Parts further apart than this are not said to have a gap. */
const FAR_MM = 50;
const ready = Module().then((m) => {
  m.setup();
  return { k: m, freeAll: trackShapes(m) };
});

/** Everything that decides a part's shape, as text. */
function shapeKey(resolved: Resolved, part: ResolvedPart, seen = new Set<string>()): string {
  if (seen.has(part.id)) return "loop";
  const next = new Set(seen).add(part.id);
  return JSON.stringify(part.steps.map((step) => {
    const other = step.source ? resolved.byId.get(step.source) : undefined;
    return [step.kind, step.op, step.v, step.options, step.pose, other ? [shapeKey(resolved, other, next), compose(invert(part.pose), other.pose)] : 0];
  }));
}

const known = new Map<string, Omit<PartShape, "id" | "key" | "mesh">>();

async function answer({ run, design, have, contacts }: BuildRequest): Promise<BuildReply> {
  const { k, freeAll } = await ready;
  const start = performance.now();
  const resolved = resolveDesign(design);
  const keys = new Map(resolved.parts.map((part) => [part.id, shapeKey(resolved, part)]));
  const held = new Set(have);
  const missing = resolved.parts.filter((part) => !held.has(keys.get(part.id)!) || !known.has(keys.get(part.id)!));
  try {
    const built = contacts || missing.length ? buildDesign(k, resolved, contacts ? undefined : new Set(missing.map((part) => part.id))) : new Map<string, BuiltPart>();
    const transfer: PartShape[] = resolved.parts.map((part) => {
      const key = keys.get(part.id)!;
      const now = built.get(part.id);
      if (now && missing.includes(part)) {
        // Step ids differ between equal parts, so errors are kept with the step's place in the list.
        known.set(key, { volume: now.shape.isEmpty() ? 0 : now.shape.volume(), errors: Object.fromEntries(Object.entries(now.errors).map(([id, why]) => [part.steps.findIndex((step) => step.id === id), why])) as PartShape["errors"] });
      }
      const { volume, errors } = known.get(key)!;
      return {
        id: part.id, key, volume, errors: Object.fromEntries(Object.entries(errors).map(([index, why]) => [part.steps[Number(index)]?.id ?? "", why])),
        ...(now && missing.includes(part) ? { mesh: meshOf(now.shape) } : {}),
      };
    });
    let found: Contact[] | null = null;
    if (contacts) {
      found = [];
      const shown = resolved.parts.filter((part) => !part.part.hidden && isSound(part) && !built.get(part.id)!.shape.isEmpty());
      const shapes = shown.map((part) => placed(built.get(part.id)!.shape, part.pose));
      for (let i = 0; i < shown.length; i += 1) for (let j = i + 1; j < shown.length; j += 1) {
        const overlap = Math.max(0, shapes[i].intersect(shapes[j]).volume());
        const gap = overlap > 0 ? 0 : shapes[i].minGap(shapes[j], FAR_MM);
        found.push({ a: shown[i].id, b: shown[j].id, overlap, gap: gap >= FAR_MM ? null : gap });
      }
    }
    for (const key of known.keys()) if (known.size > 400 && ![...keys.values()].includes(key)) known.delete(key);
    return { run, parts: transfer, contacts: found, ms: performance.now() - start };
  } finally {
    freeAll();
  }
}

const port = self as unknown as { onmessage: ((event: MessageEvent<BuildRequest>) => void) | null; postMessage: (reply: BuildReply, transfer?: Transferable[]) => void };
port.onmessage = (event) => {
  answer(event.data).then(
    (reply) => port.postMessage(reply, "parts" in reply ? reply.parts.flatMap(({ mesh }) => (mesh ? [mesh.points.buffer, mesh.triangles.buffer] : [])) : []),
    (error: unknown) => port.postMessage({ run: event.data.run, fault: error instanceof Error ? error.message : String(error) }),
  );
};
