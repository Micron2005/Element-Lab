import type { Shapes } from "@/lib/build/engine";
import { isMaterial, MATERIALS } from "@/lib/build/materials";
import { stockOf } from "@/lib/build/mixes";
import type { Resolved } from "@/lib/build/resolve";
import type { Design } from "@/lib/build/types";
import type { ScenePart } from "./scene";

/** The finished shapes of a design, where each stands and in the look of what it is made of. */
export const scenePartsOf = (design: Design, resolved: Resolved, shapes: Shapes | null): ScenePart[] => (shapes?.parts ?? []).flatMap((shape) => {
  const part = resolved.byId.get(shape.id);
  if (!part || !shape.mesh.triangles.length) return [];
  const { material } = part.part;
  const known = isMaterial(material);
  return [{
    id: shape.id, key: shape.key, mesh: shape.mesh, pose: part.pose, see: !part.part.hidden,
    colour: part.part.colour ?? (known ? MATERIALS[material].colour : stockOf(design, part.part)?.colour ?? "#c79be0"),
    finish: { of: known ? material : "plastic", making: part.part.making, up: part.part.up, grain: part.part.grain, dyed: Boolean(part.part.colour) },
  }];
});
