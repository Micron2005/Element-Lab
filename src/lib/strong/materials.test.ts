import Module from "manifold-3d";
import { beforeAll, expect, it } from "vitest";
import { benchPresets } from "../bench/presets";
import { MATERIAL_IDS, MATERIALS } from "../build/materials";
import type { Kernel } from "../build/shape";
import type { Design, Making } from "../build/types";
import { judge } from "./judge";
import { strongReport } from "./report";
import { ask, make, say, step } from "./testkit";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

/** A stub with a notch: no beam formula covers it, and it is quick to work out. */
const stub = (material: string, making: Making, staysOn: boolean): Design =>
  make(step("bar", { length: 40, width: 15, height: 10, edge: 0 }), { material, making }, { kg: 1, staysOn }, [step("bar", { length: 6, width: 30, height: 5, edge: 0 }, {}, { op: "cut" })]);
/** Rubbery ones have no quick look, so they get theirs elsewhere. */
const firm = MATERIAL_IDS.filter((id) => MATERIALS[id].family !== "rubbery");

it.each(firm)("tests a shape of %s in every way it is made, and says so in words", (id) => {
  for (const [i, making] of (Object.keys(MATERIALS[id].makings) as Making[]).entries()) for (const lasting of i ? [false] : [false, true]) {
    const design = stub(id, making, lasting);
    const asked = ask(k, design);
    if (lasting && asked.stock.longTerm === null) continue;
    const report = strongReport(design, asked, judge(asked, undefined, true));
    expect(["pass", "fail"], `${id} ${making}`).toContain(report.verdict === "unknown" && !asked.known ? "pass" : report.verdict);
    expect(report.numbers.length).toBeGreaterThan(0);
    say(report);
  }
}, 60_000);

it("tests a shape made of something mixed on the Bench", () => {
  let tried = 0;
  for (const preset of benchPresets) {
    const design = stub("mix:m", "moulded", false);
    design.mixes.push({ id: "m", name: preset.name, use: "material", experiment: preset.experiment, custom: [] });
    const asked = ask(k, design) as ReturnType<typeof ask> | null;
    if (!asked) continue;
    say(strongReport(design, asked, judge(asked, undefined, true)));
    tried += 1;
    if (tried === 3) break;
  }
  expect(tried).toBeGreaterThan(0);
}, 60_000);
