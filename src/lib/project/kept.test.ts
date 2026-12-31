import { describe, expect, it } from "vitest";
import { newDesign, newPart, newStep } from "../build/doc";
import { wire } from "../circuit/doc";
import type { Shelf } from "../shelf";
import { cleanProject, newProject } from "./clean";
import { cleanKept, cleanReport, dropReport, KEPT_REPORTS, loadReport, REPORT_KEY, saveReport, stampOf, type KeptReport } from "./kept";
import { wordsOf } from "./testing";
import { msg, type Project, type ProjectReport } from "./types";

function shelf(): Shelf & { text: Map<string, string> } {
  const text = new Map<string, string>();
  return { text, getItem: (key) => text.get(key) ?? null, setItem: (key, value) => { text.set(key, value); }, removeItem: (key) => { text.delete(key); } };
}
const circuit = () => wire("Motor", { u: ["uno"], p: ["nine"], m: ["motor"] }, ["p.plus u.vin", "m.2 p.minus u.gnd"], []);
const body = () => { const design = newDesign("Box"); design.parts = [newPart("Box", newStep("box", "mm", { length: "40", width: "30", height: "20", wall: "2", floor: "2" }))]; return design; };
/** A report with every kind of thing a message can hold: a length, an amount, a part and its pin, a message inside a message, and a number without end. */
const report = (): ProjectReport => ({
  verdict: "fail",
  sections: [
    { id: "body", findings: [{ id: "body.load", level: "ok", text: msg("project.says", { test: msg("project.test.load"), says: msg("project.push.holds", { part: "Rod", force: { n: 2.94, u: "N" } }) }), open: "build", numbers: [{ label: msg("project.n.way"), value: msg("build.test.way.in") }], notes: [msg("project.jam.note.burn")] }] },
    { id: "circuit", findings: [{ id: "code.u", level: "fail", text: msg("project.code.broken", { board: { part: "u" } }), blame: "code", open: "circuits" }] },
    { id: "together", findings: [
      { id: "room", level: "warn", text: msg("project.room.tight", { part: "Box", share: 81.5 }), blame: "body", open: "build", numbers: [{ label: msg("project.n.used"), value: msg("project.amount", { n: { n: Infinity, u: "%" } }) }, { label: msg("project.n.room"), value: msg("project.range", { low: { mm: 25.4 }, high: { mm: 50.8 } }) }] },
      { id: "weight", level: "unknown", text: msg("project.weight.unsure", { total: { n: 12, u: "g" }, count: 1, names: "Thing" }), blame: "limit" },
    ] },
  ],
});
const kept = (at = 1000): KeptReport => ({ at, build: "abc123def456", stamp: "abc.def.9", unit: "in", circuit: circuit(), report: report() });

describe("stampOf", () => {
  it("is the same for the same project however it is written, and for another name", () => {
    const [design, made] = [body(), circuit()];
    const project: Project = { ...newProject("One"), body: design.id, circuit: made.id, links: [{ mover: "m", does: "push", part: design.parts[0].id, way: "in" }] };
    const stamp = stampOf(project, design, made);
    expect(stamp).toMatch(/^[a-z0-9.]{5,60}$/);
    // As it comes back out of storage: cleaned, with its keys in whatever order.
    const back = cleanProject(JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(project).reverse()))))!;
    expect(stampOf(back, JSON.parse(JSON.stringify(design)), JSON.parse(JSON.stringify(made)))).toBe(stamp);
    expect(stampOf({ ...project, name: "Two" }, design, made)).toBe(stamp);
  });
  it("is another one when a link, the body or the circuit changes, or one of them is gone", () => {
    const [design, made] = [body(), circuit()];
    const project: Project = { ...newProject("One"), body: design.id, circuit: made.id, links: [{ mover: "m", does: "push", part: design.parts[0].id }] };
    const stamp = stampOf(project, design, made);
    const others = [
      stampOf({ ...project, links: [{ ...project.links[0], way: "top" }] }, design, made),
      stampOf({ ...project, sits: design.parts[0].id }, design, made),
      stampOf(project, { ...design, unit: "in" }, made),
      stampOf(project, design, { ...made, name: "Other" }),
      stampOf(project, null, made),
      stampOf(project, design, null),
    ];
    expect(new Set([stamp, ...others]).size).toBe(others.length + 1);
  });
});

describe("a report that is kept", () => {
  it("comes back as it was, numbers without end included, and still has its words", () => {
    const store = shelf();
    const one = kept();
    expect(saveReport(store, "p1", one, ["p1"])).toBe(true);
    const back = loadReport(store, "p1")!;
    expect(back).toEqual(one);
    expect(back.report.sections[2].findings[0].numbers![0].value.vars!.n).toEqual({ n: Infinity, u: "%" });
    expect(wordsOf(back.report, back.unit, back.circuit).en.join(" ")).toContain("Arduino Uno");
    expect(loadReport(store, "p2")).toBeNull();
    expect(loadReport(store, "constructor")).toBeNull();
  });

  it("has its verdict worked out again from what it shows", () => {
    expect(cleanReport({ ...report(), verdict: "pass" })!.verdict).toBe("fail");
    const fine = report();
    fine.sections[1].findings = [];
    expect(cleanReport(fine)!.verdict).toBe("unknown");
    fine.sections[2].findings.pop();
    expect(cleanReport({ sections: fine.sections })!.verdict).toBe("pass");
    // A report that shows nothing has not found that it works: it is not a report.
    expect(cleanReport({ sections: [] })).toBeNull();
    expect(cleanReport({ verdict: "pass", sections: [{ id: "body", findings: [] }] })).toBeNull();
  });

  it("is not shown at all when anything in it cannot be read, and never throws", () => {
    const spoil = (change: (raw: ReturnType<typeof report>) => unknown) => { const raw = structuredClone(report()); const out = change(raw); return cleanReport(out === undefined ? raw : out); };
    expect(spoil(() => undefined)).not.toBeNull();
    const bad: ((raw: ReturnType<typeof report>) => unknown)[] = [
      () => null, () => 7, () => [], () => ({}), () => ({ sections: "x" }),
      (raw) => { (raw.sections[0] as { id: string }).id = "other"; },
      (raw) => { raw.sections.push(raw.sections[0]); },
      (raw) => { raw.sections[0].findings.push(raw.sections[0].findings[0]); },
      (raw) => { (raw.sections[0].findings[0] as { level: string }).level = "great"; },
      (raw) => { (raw.sections[0].findings[0] as { id: unknown }).id = 5; },
      (raw) => { (raw.sections[0].findings[0] as { text: unknown }).text = "words"; },
      (raw) => { raw.sections[0].findings[0].text.key = "<img src=x>"; },
      (raw) => { Object.assign(raw.sections[0].findings[0].text.vars!, { constructor: "x" }); },
      (raw) => { (raw.sections[0].findings[0].text.vars as Record<string, unknown>).says = { nothing: 1 }; },
      (raw) => { (raw.sections[0].findings[0].text.vars as Record<string, unknown>).says = [1]; },
      (raw) => { (raw.sections[1].findings[0] as { blame: string }).blame = "you"; },
      (raw) => { (raw.sections[1].findings[0] as { open: string }).open = "https://example.com"; },
      (raw) => { (raw.sections[0].findings[0] as { numbers: unknown }).numbers = [{ label: { key: "project.n.way" } }]; },
      (raw) => { (raw.sections[0].findings[0] as { notes: unknown }).notes = ["note"]; },
      (raw) => { (raw.sections[0].findings[0] as { notes: unknown }).notes = Array.from({ length: 61 }, () => ({ key: "project.jam.note.burn" })); },
    ];
    for (const [k, change] of bad.entries()) expect(spoil(change), String(k)).toBeNull();
    // A message inside a message inside a message, on and on.
    let deep: Record<string, unknown> = { key: "a" };
    for (let k = 0; k < 20; k += 1) deep = { key: "a", vars: { inner: deep } };
    expect(spoil((raw) => { (raw.sections[0].findings[0] as { text: unknown }).text = deep; })).toBeNull();
    const thrower = new Proxy({}, { get: () => { throw new Error("no"); } });
    expect(cleanReport(thrower)).toBeNull();
    expect(cleanKept(thrower)).toBeNull();
  });

  it("is not read when the rest of what was kept with it is damaged, or the test has changed since", () => {
    const good: Record<string, unknown> = { v: 1, ...structuredClone(kept()) };
    expect(cleanKept(good)).not.toBeNull();
    for (const change of [{ v: 2 }, { v: undefined }, { at: "now" }, { at: -1 }, { stamp: "" }, { stamp: "A B" }, { unit: "cm" }, { circuit: { v: 1 } }, { circuit: "x" }, { report: null }]) expect(cleanKept({ ...good, ...change }), JSON.stringify(change)).toBeNull();
    expect(cleanKept({ ...good, circuit: null })).toMatchObject({ circuit: null });
    const store = shelf();
    store.text.set(REPORT_KEY, "{ this is not what was written");
    expect(loadReport(store, "p1")).toBeNull();
    // What cannot be read is written over: a report is only a copy of what a test said.
    expect(saveReport(store, "p1", kept(), ["p1"])).toBe(true);
    expect(loadReport(store, "p1")).not.toBeNull();
    store.text.set(REPORT_KEY, "[1, 2]");
    expect(loadReport(store, "p1")).toBeNull();
  });

  it("remembers which build of the app made it, and takes one without a build for an earlier one", () => {
    const store = shelf();
    saveReport(store, "p1", { ...kept(), build: "local-mb1x2y3z" }, ["p1"]);
    expect(loadReport(store, "p1")!.build).toBe("local-mb1x2y3z");
    const good: Record<string, unknown> = { v: 1, ...structuredClone(kept()) };
    // Kept before builds were told apart, or with something else in its place: still read, as one of a build that is not known.
    for (const build of [undefined, "", 7, null, "<b>", "x".repeat(65), { id: 1 }]) expect(cleanKept({ ...good, build }), String(build)).toMatchObject({ build: "", stamp: "abc.def.9" });
    expect(cleanKept({ ...good, build: "fa1eade47b73" })!.build).toBe("fa1eade47b73");
  });

  it("keeps the latest few, lets go of those of projects that are gone, and can be dropped", () => {
    const store = shelf();
    const ids = Array.from({ length: KEPT_REPORTS + 3 }, (_, k) => `p${k}`);
    for (const [k, id] of ids.entries()) expect(saveReport(store, id, kept(1000 + k), ids)).toBe(true);
    const there = ids.filter((id) => loadReport(store, id));
    expect(there).toEqual(ids.slice(-KEPT_REPORTS));
    // The one that is saved is always kept, however old the test.
    expect(saveReport(store, "old", kept(1), [...ids, "old"])).toBe(true);
    expect(loadReport(store, "old")).not.toBeNull();
    expect(ids.filter((id) => loadReport(store, id))).toEqual(ids.slice(-(KEPT_REPORTS - 1)));
    // A project that no longer exists takes its report with it at the next save.
    const last = ids[ids.length - 1];
    expect(saveReport(store, "old", kept(2), ["old"])).toBe(true);
    expect(loadReport(store, last)).toBeNull();
    dropReport(store, "old");
    expect(loadReport(store, "old")).toBeNull();
    dropReport(store, "never");
  });

  it("says so when it could not be kept, and leaves what was there", () => {
    const store = shelf();
    saveReport(store, "p1", kept(), ["p1"]);
    const full: Shelf = { ...store, setItem: () => { throw new DOMException("full", "QuotaExceededError"); } };
    expect(saveReport(full, "p2", kept(), ["p1", "p2"])).toBe(false);
    expect(loadReport(store, "p1")).not.toBeNull();
    const refused: Shelf = { getItem: () => { throw new DOMException("no", "SecurityError"); }, setItem: () => { throw new DOMException("no", "SecurityError"); }, removeItem: () => undefined };
    expect(saveReport(refused, "p1", kept(), ["p1"])).toBe(false);
    expect(loadReport(refused, "p1")).toBeNull();
    dropReport(refused, "p1");
  });
});
