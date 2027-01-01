import { describe, expect, it } from "vitest";
import { cleanProject, linkOf, newProject, setLink, LIMITS, NEEDS } from "./clean";
import { WAYS } from "./types";
import { examples } from "./examples";
import { PROJECT_KEY, PROJECT_OPEN_KEY } from "./store";
import { en, tr } from "../i18n";

describe("cleanProject", () => {
  it("answers null to what is not a project, and never throws", () => {
    const thrower = new Proxy({}, { get: () => { throw new Error("no"); } });
    for (const rubbish of [undefined, null, 0, 7, "project", true, [], [1, 2], () => 1, Symbol("x"), {}, { v: 2 }, { v: "1" }, { links: [] }, thrower, new Date(), NaN]) {
      expect(() => cleanProject(rubbish)).not.toThrow();
      expect(cleanProject(rubbish)).toBeNull();
    }
  });

  it("keeps what it knows and drops the rest", () => {
    const cleaned = cleanProject({
      v: 1, id: "abc", name: "  My\u0000 dispenser\u202e  ", body: "b1", circuit: "c1", sits: "p1", extra: "x", __proto__: { evil: 1 },
      links: [{ mover: "m", does: "push", part: "rod", arm: 15, bore: 9, more: 1 }, { mover: "v", does: "valve", part: "bottle", arm: 3, lead: 2 }],
    })!;
    expect(cleaned).toEqual({ v: 1, id: "abc", name: "My dispenser", body: "b1", circuit: "c1", sits: "p1", links: [{ mover: "m", does: "push", part: "rod", arm: 15 }, { mover: "v", does: "valve", part: "bottle" }] });
    expect(Object.keys(cleaned)).toEqual(["v", "id", "name", "body", "circuit", "sits", "links"]);
  });

  it("keeps the way a mover pushes only where it means something", () => {
    const links = (list: unknown[]) => cleanProject({ v: 1, id: "abc", name: "x", links: list })!.links;
    // Every way the strength test of Build knows, except twisting: that is a job of its own.
    for (const way of WAYS) expect(links([{ mover: "m", does: "push", part: "rod", way }])).toEqual([{ mover: "m", does: "push", part: "rod", way }]);
    expect(WAYS).toEqual(["bottom", "top", "left", "right", "front", "back", "in", "out"]);
    for (const way of ["twist", "up", "", 3, null, ["in"], { in: 1 }, "constructor"]) expect(links([{ mover: "m", does: "push", part: "rod", way }])).toEqual([{ mover: "m", does: "push", part: "rod" }]);
    // No other job has a way.
    for (const does of ["twist", "squeeze", "valve", "free"]) expect(links([{ mover: "m", does, way: "in" }])[0]).not.toHaveProperty("way");
    expect(NEEDS.push).toContain("way");
    expect(setLink(newProject("x"), { mover: "m", does: "push", part: "rod", way: "in" }).links).toEqual([{ mover: "m", does: "push", part: "rod", way: "in" }]);
  });

  it("mends what is wrong inside a project", () => {
    const cleaned = cleanProject({
      v: 1, id: "has spaces", name: 12, body: 4, circuit: "constructor", sits: { a: 1 },
      links: [null, 3, "x", { mover: "m" }, { mover: "m", does: "fly" }, { mover: "bad id!", does: "push" }, { mover: "m", does: "squeeze", part: "../x", bore: -4, arm: Infinity, lead: "2" },
        { mover: "m", does: "push", part: "second" }, { mover: "n", does: "twist", arm: 1e9, lead: 4 }, { mover: "toString", does: "free" }],
    })!;
    expect(cleaned.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(cleaned.name).toBe("?");
    expect([cleaned.body, cleaned.circuit, cleaned.sits]).toEqual([null, null, null]);
    // One job for each mover, the first that makes sense. Sizes are kept inside what can be, and a part that is no id is left out.
    expect(cleaned.links).toEqual([{ mover: "m", does: "squeeze", bore: 0.1 }, { mover: "n", does: "twist", arm: 5000 }]);
  });

  it("keeps a long list and a long name within bounds", () => {
    const cleaned = cleanProject({ v: 1, id: "a", name: "n".repeat(500), links: Array.from({ length: 5000 }, (_, k) => ({ mover: `m${k}`, does: "free" })) })!;
    expect(cleaned.name).toHaveLength(LIMITS.name);
    expect(cleaned.links).toHaveLength(LIMITS.links);
  });

  it("leaves a cleaned project as it is, and the examples too", () => {
    const say = (key: string) => tr("en", key as keyof typeof en);
    for (const example of Object.values(examples)) {
      const { project } = example(say);
      expect(cleanProject(JSON.parse(JSON.stringify(project)))).toEqual(project);
      expect(cleanProject(cleanProject(project))).toEqual(project);
    }
  });
});

describe("links of a project", () => {
  it("gives a mover one job, and takes it away again", () => {
    const empty = newProject("x");
    expect(linkOf(empty, "m")).toEqual({ mover: "m", does: "free" });
    const pushed = setLink(empty, { mover: "m", does: "push", part: "rod", arm: 12, bore: 3 });
    expect(pushed.links).toEqual([{ mover: "m", does: "push", part: "rod", arm: 12 }]);
    const valve = setLink(pushed, { mover: "m", does: "valve", part: "rod", arm: 12 });
    expect(valve.links).toEqual([{ mover: "m", does: "valve", part: "rod" }]);
    expect(setLink(valve, { mover: "m", does: "free" }).links).toEqual([]);
    expect(setLink(valve, { mover: "not an id", does: "push" })).toBe(valve);
    expect(empty.links).toEqual([]);
  });

  it("is stored under its own keys", () => {
    expect([PROJECT_KEY, PROJECT_OPEN_KEY]).toEqual(["elementlab.project.designs", "elementlab.project.open"]);
  });
});
