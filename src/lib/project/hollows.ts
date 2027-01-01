import { resolveDesign, type Resolved, type ResolvedPart } from "../build/resolve";
import type { Design } from "../build/types";

/** A part with room inside. All sizes in mm, volume in mm³, skin in mm². */
export interface Hollow {
  /** The id of the part of the body. */
  id: string;
  name: string;
  shape: "box" | "tube";
  /** The room inside. A box: length, width and height. A tube: its bore twice, then how long it is inside. */
  inside: [number, number, number];
  volume: number;
  /** Its outside, all round: what gives its warmth to the air. */
  skin: number;
  /** Something sits on its open end, so warm air stays inside. */
  closed: boolean;
}

function hollowOf(part: ResolvedPart, resolved: Resolved): Hollow | null {
  if (part.part.hidden || part.placeError) return null;
  const first = part.part.steps.find((step) => !step.hidden);
  const step = first && part.steps.find((item) => item.id === first.id);
  if (!step || step.op !== "add") return null;
  const { v } = step;
  const seated = resolved.parts.filter((other) => !other.part.hidden && other.part.seat?.on === part.id);
  const base = { id: part.id, name: part.part.name };
  if (step.kind === "box") {
    const inside: [number, number, number] = [v.length - 2 * v.wall, v.width - 2 * v.wall, v.height - v.floor];
    if (!inside.every((size) => size > 0)) return null;
    return { ...base, shape: "box", inside, volume: inside[0] * inside[1] * inside[2], skin: 2 * (v.length * v.width + v.length * v.height + v.width * v.height), closed: v.floor > 0 && seated.length > 0 };
  }
  // A tank is shut all round when it is made, so nothing can be put in it.
  if (step.kind === "tube") {
    const bore = v.outside - 2 * v.wall;
    const long = v.length - (v.floor ?? 0);
    if (!(bore > 0) || !(long > 0)) return null;
    const ends = new Set(seated.map((other) => other.part.seat!.end)).size + ((v.floor ?? 0) > 0 ? 1 : 0);
    return { ...base, shape: "tube", inside: [bore, bore, long], volume: (Math.PI / 4) * bore ** 2 * long, skin: Math.PI * v.outside * v.length + (Math.PI / 2) * v.outside ** 2, closed: ends >= 2 };
  }
  return null;
}

/** The parts of a body that electronics can sit in: boxes and tubes, with the room they have inside. */
export function hollowsOf(design: Design, resolved: Resolved = resolveDesign(design)): Hollow[] {
  return resolved.parts.flatMap((part) => hollowOf(part, resolved) ?? []);
}
