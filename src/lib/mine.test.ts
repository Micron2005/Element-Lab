import { describe, expect, it } from "vitest";
import { starter as body } from "./build/starters";
import { designTwin, listDesigns, saveDesign } from "./build/store";
import { everyday, everydayIds, EVERYDAY_NOTES } from "./bench/everyday";
import { benchById } from "./bench/library";
import { circuits } from "./circuit/store";
import { starter } from "./circuit/starters";
import { tr, type MessageKey } from "./i18n";
import { discard, FORMULAS_KEY, mine, NOTEBOOK_KEY, putBack } from "./mine";
import { projects } from "./project/store";
import { printOf, type Shelf } from "./shelf";

const shelf = (): Shelf => {
  const kept = new Map<string, string>();
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value), removeItem: (key) => void kept.delete(key) };
};
const say = (key: string) => key;

describe("My things", () => {
  it("holds mixtures and formulas too, and says which piece belongs to which project (U8, U11)", async () => {
    const s = shelf();
    const [box, light] = [body("box", say), starter("led", "Light", "en")];
    saveDesign(s, box, 1000);
    circuits.save(s, light, 2000);
    projects.save(s, { v: 1, id: "project-1", name: "Lamp", body: box.id, circuit: light.id, sits: null, links: [] }, 3000);
    s.setItem(NOTEBOOK_KEY, JSON.stringify([{ id: "run-1", name: "Slime", createdAt: "2026-06-01T10:00:00.000Z", experiment: { parts: [{}, {}] } }, null, { id: "run-0", name: "Slime" }]));
    s.setItem(FORMULAS_KEY, JSON.stringify([{ name: "Glue", parts: [{}] }]));
    const list = await mine(s);
    expect(list.map((item) => [item.tool, item.name, item.of])).toEqual([["bench", "Slime", undefined], ["project", "Lamp", undefined], ["circuits", "Light", "Lamp"], ["build", box.name, "Lamp"], ["lab", "Glue", undefined]]);
  });

  it("deletes only the one that was meant, and puts it back unless something came since (U14)", async () => {
    const s = shelf();
    const [one, two] = [body("box", say), body("bracket", say)];
    saveDesign(s, one, 1);
    saveDesign(s, two, 2);
    s.setItem(FORMULAS_KEY, JSON.stringify([{ name: "A", parts: [] }, { odd: true }, { name: "B", parts: [] }]));
    const undo = discard({ tool: "build", id: one.id }, s)!;
    expect(listDesigns(s).map((item) => item.id)).toEqual([two.id]);
    expect(putBack(undo, s)).toBe(true);
    expect(listDesigns(s)).toHaveLength(2);
    const again = discard({ tool: "build", id: one.id }, s)!;
    saveDesign(s, { ...two, name: "Changed" }, 3);
    expect(putBack(again, s)).toBe(false);
    expect(listDesigns(s).map((item) => item.name)).toEqual(["Changed"]);
    // A row that cannot be read is not thrown away with it.
    discard({ tool: "lab", id: "A" }, s);
    expect(JSON.parse(s.getItem(FORMULAS_KEY)!)).toEqual([{ odd: true }, { name: "B", parts: [] }]);
    expect(discard({ tool: "lab", id: "A" }, s)).toBeNull();
  });

  it("an example opened twice is the one that is there, unless it was changed or a project is made of it", () => {
    const s = shelf();
    const [first, second] = [body("bracket", say), body("bracket", say)];
    expect(first.id).not.toBe(second.id);
    expect(printOf(first)).toBe(printOf(second));
    expect(designTwin(s, second)).toBeNull();
    saveDesign(s, first, 1);
    expect(designTwin(s, second)?.id).toBe(first.id);
    expect(designTwin(s, second, first.id)).toBeNull();
    expect(designTwin(s, { ...second, name: "Mine" })).toBeNull();
    projects.save(s, { v: 1, id: "project-2", name: "P", body: first.id, circuit: null, sits: null, links: [] }, 2);
    expect(designTwin(s, second)).toBeNull();
  });
});

describe("everyday names in the ingredient search (U7)", () => {
  it.each([["vinegar", "acetic-acid"], ["baking soda", "sodium-bicarbonate"], ["salt", "nacl"], ["Super glue", "cyanoacrylate"], ["limón", "citric-acid"], ["bicarbonato", "sodium-bicarbonate"]])("%s is %s", (typed, id) => {
    expect(everyday(id, typed, "en")).toBeTruthy();
    expect(everyday(id, typed, "es")).toBeTruthy();
  });
  it("names only what is in the library, and no word is in the middle of another", () => {
    for (const id of everydayIds()) expect(benchById[id], id).toBeTruthy();
    for (const id of EVERYDAY_NOTES) for (const locale of ["en", "es"] as const) expect(tr(locale, `bench.everyday.${id}` as MessageKey)).not.toMatch(/^bench/);
    for (const typed of ["sugar", "oil", "bleach", "soap", "starch", "al", "ant"]) expect(everydayIds().filter((id) => everyday(id, typed, "en")), typed).toEqual([]);
  });
});
