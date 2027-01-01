import { DOES, KEEPS, THROUGH, WAYS, type Does, type Keeps, type Link, type Project, type Through, type Way } from "./types";

export const LIMITS = { name: 60, links: 30 };

type Raw = Record<string, unknown>;
const isRaw = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
/** "constructor" and its like already mean something on every object, so they cannot be ids. */
const isId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value) && !(value in {});
const text = (value: unknown, most: number): string => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, most) : "");
const size = (value: unknown, low: number, high: number): number | undefined => (typeof value === "number" && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : undefined);

let count = 0;
export const newId = (): string => `${Date.now().toString(36)}${(count += 1).toString(36)}${Math.random().toString(36).slice(2, 7)}`;
export const newProject = (name: string): Project => ({ v: 1, id: newId(), name, body: null, circuit: null, sits: null, links: [] });

/** Which of the boxes each job needs: a page shows only these. Anything else is dropped, so an old lever does not act on a new job. */
export const NEEDS: Record<Does, (keyof Link)[]> = { free: [], push: ["part", "way", "arm", "lead", "by"], twist: ["part", "arm"], squeeze: ["part", "bore", "arm", "lead", "by", "hose", "hoseWide", "bends"], valve: ["part", "shut", "keeps", "air", "hose", "hoseWide", "bends"] };

function cleanLink(raw: Raw): Link | null {
  if (!isId(raw.mover) || !DOES.includes(raw.does as Does)) return null;
  const does = raw.does as Does;
  const keeps = NEEDS[does];
  const link: Link = { mover: raw.mover, does };
  if (keeps.includes("part") && isId(raw.part)) link.part = raw.part;
  if (keeps.includes("way") && WAYS.includes(raw.way as Way)) link.way = raw.way as Way;
  const bore = size(raw.bore, 0.1, 2000);
  if (keeps.includes("bore") && bore !== undefined) link.bore = bore;
  const arm = size(raw.arm, 0, 5000);
  if (keeps.includes("arm") && arm !== undefined) link.arm = arm;
  const lead = size(raw.lead, 0, 500);
  if (keeps.includes("lead") && lead !== undefined) link.lead = lead;
  if (keeps.includes("by") && THROUGH.includes(raw.by as Through)) link.by = raw.by as Through;
  const shut = size(raw.shut, 0, 180);
  if (keeps.includes("shut") && shut !== undefined) link.shut = shut;
  if (keeps.includes("keeps") && KEEPS.includes(raw.keeps as Keeps)) link.keeps = raw.keeps as Keeps;
  const air = size(raw.air, 1, 99);
  if (keeps.includes("air") && link.keeps === "air" && air !== undefined) link.air = air;
  // A hose is all three of its sizes or none: a length without a width is no hose.
  const [hose, hoseWide, bends] = [size(raw.hose, 1, 100000), size(raw.hoseWide, 0.1, 500), size(raw.bends, 0, 100)];
  if (keeps.includes("hose") && hose !== undefined) link.hose = hose;
  if (keeps.includes("hoseWide") && hoseWide !== undefined) link.hoseWide = hoseWide;
  if (keeps.includes("bends") && bends !== undefined && link.hose !== undefined) link.bends = Math.round(bends);
  return link;
}

/** Turns anything (old storage, a file) into a project that is safe to use, or null when it is not one. Never throws. */
export function cleanProject(raw: unknown): Project | null {
  try {
    if (!isRaw(raw) || raw.v !== 1) return null;
    const links: Link[] = [];
    for (const item of Array.isArray(raw.links) ? raw.links.slice(0, 4 * LIMITS.links) : []) {
      const link = isRaw(item) ? cleanLink(item) : null;
      // One job for each mover: the first one said counts.
      if (link && links.length < LIMITS.links && !links.some((other) => other.mover === link.mover)) links.push(link);
    }
    return {
      v: 1, id: isId(raw.id) ? raw.id : newId(), name: text(raw.name, LIMITS.name) || "?",
      body: isId(raw.body) ? raw.body : null, circuit: isId(raw.circuit) ? raw.circuit : null, sits: isId(raw.sits) ? raw.sits : null, links,
    };
  } catch {
    // Something that only looks like an object, such as one that throws when it is read.
    return null;
  }
}

/** The job of this mover, "free" when none was given. */
export const linkOf = (project: Project, mover: string): Link => project.links.find((link) => link.mover === mover) ?? { mover, does: "free" };
/** Gives a mover another job, or other boxes for the one it has. */
export function setLink(project: Project, link: Link): Project {
  const cleaned = cleanLink({ ...link });
  if (!cleaned) return project;
  const others = project.links.filter((item) => item.mover !== cleaned.mover);
  return { ...project, links: cleaned.does === "free" ? others : [...others, cleaned].slice(0, LIMITS.links) };
}
