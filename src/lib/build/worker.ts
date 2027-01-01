import Module from "manifold-3d";
import type { BuildReply, BuildRequest, Contact, PartShape } from "./protocol";
import { compose, invert, isSound, resolveDesign, type Resolved, type ResolvedPart } from "./resolve";
import { roughOf, unsureCuts } from "./making";
import { factsOfShape, type ShapeFacts } from "./real";
import { buildDesign, cutOpens, meshOf, placed, trackShapes, weldParts, type BuiltPart } from "./shape";

/** Parts further apart than this are not said to have a gap. */
const FAR_MM = 50;
const ready = Module().then((m) => {
  m.setup();
  return { k: m, freeAll: trackShapes(m) };
});

const texts = new Map<string, string>();
let lastKey = 0;
/** Everything that decides each part's shape, as a short key. A part used inside another adds its key, not all its text. */
function shapeKeys(resolved: Resolved): Map<string, string> {
  // Keys are never used twice, so forgetting old ones only costs building a shape again.
  if (texts.size > 2000) texts.clear();
  const keys = new Map<string, string>();
  const visit = (part: ResolvedPart): string => {
    const done = keys.get(part.id);
    if (done) return done;
    const text = JSON.stringify(part.steps.map((step) => {
      const other = step.source ? resolved.byId.get(step.source) : undefined;
      return [step.kind, step.op, step.v, step.options, step.pose, step.text, step.outline, other ? [visit(other), compose(invert(part.pose), other.pose)] : 0];
    }));
    const key = texts.get(text) ?? `s${(lastKey += 1)}`;
    texts.set(text, key);
    keys.set(part.id, key);
    return key;
  };
  resolved.parts.forEach(visit);
  return keys;
}

/** `opens` is kept by the step's place in the list, as the errors are. */
const known = new Map<string, Omit<PartShape, "id" | "key" | "mesh" | "opens"> & { opens: [number, boolean][] }>();

/** What each finished shape says about making it, by shape and way of making: the same shape is read anew when it is to be made another way. */
const facts = new Map<string, ShapeFacts>();

async function answer({ run, design, have, contacts, weld }: BuildRequest): Promise<BuildReply> {
  const { k, freeAll } = await ready;
  const start = performance.now();
  const resolved = resolveDesign(design);
  if (weld) {
    try {
      return { run, welded: weldParts(k, resolved, design.joins).map(meshOf) };
    } finally {
      freeAll();
    }
  }
  const keys = shapeKeys(resolved);
  const held = new Set(have);
  const read = (part: ResolvedPart) => `${keys.get(part.id)!}|${part.part.making}`;
  const missing = resolved.parts.filter((part) => !held.has(keys.get(part.id)!) || !known.has(keys.get(part.id)!) || !facts.has(read(part)));
  try {
    const built = contacts || missing.length ? buildDesign(k, resolved, contacts ? undefined : new Set(missing.map((part) => part.id))) : new Map<string, BuiltPart>();
    const transfer: PartShape[] = resolved.parts.map((part) => {
      const key = keys.get(part.id)!;
      const now = built.get(part.id);
      if (now && missing.includes(part)) {
        // Step ids differ between equal parts, so errors are kept with the step's place in the list.
        // Cuts in a tank whose shape the making test does not follow: the real shape says whether each goes through to the room.
        const opens = part.steps.filter((step) => step.kind === "tank" && step.op === "add")
          .flatMap((tank) => unsureCuts(part.steps, tank).flatMap((cut): [number, boolean][] => {
            // A cut whose shape cannot be made is left without an answer: the making test then says it cannot tell.
            try { return [[part.steps.indexOf(cut), cutOpens(k, tank, cut, resolved, built, part)]]; } catch { return []; }
          }));
        known.set(key, { volume: now.shape.isEmpty() ? 0 : now.shape.volume(), errors: Object.fromEntries(Object.entries(now.errors).map(([id, why]) => [part.steps.findIndex((step) => step.id === id), why])) as PartShape["errors"], opens });
      }
      const { volume, errors, opens } = known.get(key)!;
      const mesh = now && missing.includes(part) ? meshOf(now.shape) : undefined;
      if (now && mesh && !facts.has(read(part))) {
        // A shape that cannot be read is told as not looked at, and never stops the shapes from being shown.
        try { facts.set(read(part), factsOfShape(now.shape, part.part.making, roughOf(part, resolved))); } catch { /* left out */ }
      }
      const said = facts.get(read(part));
      return {
        id: part.id, key, volume, errors: Object.fromEntries(Object.entries(errors).map(([index, why]) => [part.steps[Number(index)]?.id ?? "", why])),
        // Copies of a cut share its name: it goes through where any of them does.
        ...(opens.length ? { opens: opens.reduce<Record<string, boolean>>((all, [index, open]) => { const id = part.steps[index]?.id ?? ""; return { ...all, [id]: Boolean(all[id]) || open }; }, {}) } : {}),
        ...(said ? { facts: said } : {}),
        ...(mesh ? { mesh } : {}),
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
    for (const key of facts.keys()) if (facts.size > 800 && ![...keys.values()].includes(key.split("|")[0])) facts.delete(key);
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
