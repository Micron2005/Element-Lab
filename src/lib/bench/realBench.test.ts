import { describe, expect, it } from "vitest";
import { DEFAULT_CONDITIONS } from "./conditions";
import { dissolveTest, heatTest, stretchTest, DEFAULT_DISSOLVE, DEFAULT_HEAT, DEFAULT_STRETCH } from "./materialTests";
import { findBestMixes } from "./optimize";
import { DEFAULT_SHOT, fluidFromMix, shootTest } from "./shootTest";
import { simulate } from "./simulate";
import { searchableBenchIngredients } from "./library";
import { combineAtTip } from "./twoPart";
import type { Conditions, Experiment } from "./types";

type Mix = [string, number][];
const exp = (parts: Mix, conditions: Partial<Conditions> = {}): Experiment => ({ parts: parts.map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS, ...conditions } });
const run = (parts: Mix, conditions: Partial<Conditions> = {}) => simulate(exp(parts, conditions));
// A cast layer is given the day it needs to dry into a film. Before Y12 the model made a film of it in an hour, and
// until Y16 in two: published films are dried for a day or two.
const film = { forming: "cast-film", cureMinutes: 1440 } as const, oven = { forming: "heat-cure" } as const;

describe("what a real bench would say", () => {
  it("dissolves in what really dissolves it", () => {
    expect(run([["chitosan", 2], ["acetic-acid", 98]], film)).toMatchObject({ product: "film", tensileMPa: 80 });
    expect(run([["gelatin", 10], ["acetic-acid", 90]], film).product).toBe("film");
    expect(run([["nylon66", 10], ["formic-acid", 90]], film).product).toBe("film");
  });
  it("makes nothing solid out of water, gas or metal powder", () => {
    for (const conditions of [film, oven]) for (const id of ["water", "ethanol", "element-o", "iron-powder"]) expect(run([[id, 100]], conditions).product, id).toBe("nothing");
    expect(run([["ethanol", 100]], { forming: "extrude-air", tempC: 80 }).product).toBe("nothing");
  });
  it("leaves a glue liquid until it cures", () => {
    for (const id of ["pu", "cyanoacrylate"]) expect(run([[id, 100]], { ...film, atmosphere: "nitrogen" }).product, id).toBe("solution");
    // C17: at −20 °C the water of the latex is ice, and the run says "frozen" instead of naming a liquid. In the cold above freezing it is the liquid.
    expect(run([["latex", 97], ["sulfur", 3]], { ...oven, tempC: -20 })).toMatchObject({ product: "nothing", frozen: true });
    expect(run([["latex", 97], ["sulfur", 3]], { ...oven, tempC: 5 }).product).toBe("solution");
    expect(run([["latex", 97], ["sulfur", 3]], { ...oven, tempC: 150, cureMinutes: 0 }).product).toBe("solution");
    // C9-3: sulfur alone needs about 2.5 hours at 150 °C, so the piece is given 5. Before, ten minutes cured it.
    // C10-8: 29.7 MPa, where 30 stood. Three of sulfur in 97 of latex is 5 parts to 100 of its rubber, a little
    // over what links best; counted against the latex with its water it passed for 3.
    expect(run([["latex", 97], ["sulfur", 3]], { ...oven, tempC: 150, cureMinutes: 300 })).toMatchObject({ product: "solid", tensileMPa: 29.7 });
    expect(run([["pu", 90], ["water", 10]], { atmosphere: "nitrogen" }).product).toBe("solid");
    expect(run([["cyanoacrylate", 95], ["formic-acid", 5]], { atmosphere: "nitrogen" }).product).toBe("solution");
  });
  it("forgets a bath that is not used any more", () => {
    const parts: Mix = [["spider-silk", 55], ["water", 45]];
    expect(run(parts, { mixRpm: 300, bathId: "ethanol" })).toEqual(run(parts, { mixRpm: 300 }));
  });
  it("only looks at shares, not at how big the numbers are", () => {
    const small = run([["gelatin", 5], ["water", 25]], { tempC: 20 }), big = run([["gelatin", 16.6666667], ["water", 83.3333333]], { tempC: 20 });
    expect(small.product).toBe("gel");
    expect(small.tensileMPa).toBeCloseTo(big.tensileMPa, 3);
  });
  it("gives soft gels that stretch, and stronger ones with more in them", () => {
    const thin = run([["gelatin", 10], ["water", 90]], { tempC: 20 }), thick = run([["gelatin", 20], ["water", 80]], { tempC: 20 });
    expect(thin.elongationPct).toBeGreaterThan(50);
    expect(thin.tensileMPa).toBeGreaterThan(0.01);
    expect(thin.tensileMPa).toBeLessThan(0.1);
    expect(thick.tensileMPa / thin.tensileMPa).toBeCloseTo(4, 1);
  });
  it("gives a dry film the same strength however thin the solution was", () => {
    // C11-5: up to 30 parts, the most water takes of PVA (it was 50, a paste).
    const strengths = [2, 10, 30].map((pct) => run([["pva", pct], ["water", 100 - pct]], film).tensileMPa);
    expect(new Set(strengths).size).toBe(1);
    // A thread from twice as much silk is thicker, not stronger: it holds twice as much.
    const holds = [10, 20].map((pct) => { const e = exp([["spider-silk", pct], ["water", 100 - pct]], { forming: "extrude-bath", bathId: "ethanol" }); return shootTest(e, simulate(e), DEFAULT_SHOT).holdsKg ?? 0; });
    expect(holds[1] / holds[0]).toBeCloseTo(2, 1);
  });
  it("needs enough of what links the chains", () => {
    expect(run([["alginate", 2], ["water", 97.99], ["cacl2", 0.01]]).product).toBe("solution");
    expect(run([["alginate", 2], ["water", 97], ["cacl2", 1]]).product).toBe("gel");
    expect(run([["alginate", 2], ["water", 97.99], ["cacl2", 0.01]]).events[0].reasons.join()).toContain("about 0.2% of the mix is needed");
    expect(simulate(exp([["alginate", 2], ["water", 97.99], ["cacl2", 0.01]]), "es").events[0].reasons.join()).toContain("cerca del 0,2 %");
  });
  it("lets acid clot latex with or without sulfur, and chalk only in acid", () => {
    expect(run([["latex", 94], ["formic-acid", 5], ["sulfur", 1]]).product).toBe("clumps");
    expect(run([["latex", 90], ["caco3", 10]]).product).toBe("solution");
  });
  it("changes little when a setting changes little", () => {
    const pairs: [Partial<Conditions>, Partial<Conditions>, Mix][] = [
      [{ tempC: 38 }, { tempC: 39 }, [["gelatin", 20], ["water", 78], ["transglutaminase", 2]]],
      [{ tempC: 5 }, { tempC: 6 }, [["gelatin", 20], ["water", 78], ["transglutaminase", 2]]],
      [{ ...film, mixRpm: 799 }, { ...film, mixRpm: 800 }, [["silk-fibroin", 20], ["water", 80]]],
    ];
    for (const [before, after, parts] of pairs) {
      const [a, b] = [run(parts, before), run(parts, after)];
      expect(b.tensileMPa / a.tensileMPa).toBeGreaterThan(0.9);
      expect(b.tensileMPa / a.tensileMPa).toBeLessThan(1.1);
      // Y16: above 35 °C the set time is the enzyme's own, which moves a little with one degree. Before, it was the
      // half hour gelatin takes to set on cooling, which does not happen at 38 °C.
      expect(b.setSeconds / a.setSeconds).toBeGreaterThan(0.9);
      expect(b.setSeconds / a.setSeconds).toBeLessThan(1.1);
    }
    const [less, more] = [1, 1.01].map((pct) => run([["silk-fibroin", 10], ["water", 89], ["hrp", 0.5], ["hydrogen-peroxide", pct]]).tensileMPa);
    expect(more / less).toBeGreaterThan(0.95);
  });
  it("says when it was not given the time to set", () => {
    const parts: Mix = [["chitosan", 3], ["acetic-acid", 50], ["water", 46], ["genipin", 1]];
    // Y12: the line now says how far it has come, and the numbers are for the piece as it is then. Before, it read
    // "It needs about 4.0 h to set. You gave it 5 min, so it is still soft then. The numbers are for when it has set."
    // Y15: links form fast at first, so after 5 + 5 minutes a quarter of them are there (a tenth on a straight line
    // before) and the mix has just gelled. It is still a liquid when only stirred for a minute.
    // Y16: genipin takes about a day at room temperature, not four hours (Solorio et al. 2010), so the times here are
    // six times what they were: the mix has gelled after an hour, not after ten minutes.
    expect(run(parts, { tempC: 37, cureMinutes: 5 }).product).toBe("solution");
    const early = run(parts, { tempC: 37, cureMinutes: 60 });
    // At 37 °C genipin links faster than at room temperature: 8.6 h in place of 24. C4: by its measured activation
    // energy (63 to 68 kJ/mol); by the general rule of twice as fast for every 10 °C it was 10.4 h and 27 %.
    expect(early.warnings.some((item) => item.text.startsWith("Not finished after 1.1 h of mixing and waiting: in “Genipin protein crosslinking” about 31 % of the links have formed; about 95 % after 8.6 h."))).toBe(true);
    expect(early.product).toBe("gel");
    expect(run(parts, { tempC: 37, cureMinutes: 0, mixMinutes: 1 }).product).toBe("solution");
    const done = run(parts, { tempC: 37, cureMinutes: 720 });
    expect(done.warnings.some((item) => item.text.includes("Not finished"))).toBe(false);
    expect(done.product).toBe("gel");
  });
});

describe("shooting", () => {
  const shot = (parts: Mix, conditions: Partial<Conditions> = {}) => { const e = exp(parts, conditions); return shootTest(e, simulate(e), DEFAULT_SHOT); };
  it("clogs on what sits in the cartridge, whatever happens outside", () => {
    for (const forming of ["beaker", "extrude-air"] as const) expect(shot([["alginate", 2], ["water", 97], ["cacl2", 1]], { forming }).verdict).toBe("sets-in-cartridge");
    expect(shot([["alginate", 2], ["water", 98]], { forming: "extrude-bath", bathId: "cacl2" }).verdict).not.toBe("sets-in-cartridge");
  });
  it("cannot shoot wet salt, wet chalk or ice, and syrup is thicker than water", () => {
    for (const mix of [[["nacl", 95], ["water", 5]], [["caco3", 90], ["water", 10]], [["sorbitol", 95], ["water", 5]]] as Mix[]) expect(shot(mix).verdict).toBe("too-thick");
    expect(shot([["water", 100]], { tempC: -20 }).verdict).toBe("too-thick");
    const syrup = exp([["sorbitol", 65], ["water", 35]]);
    expect(fluidFromMix(syrup, simulate(syrup)).viscosityPas ?? 0).toBeGreaterThan(0.02);
  });
  it("does not care which side of a two-part shot is called A", () => {
    const a = exp([["alginate", 4], ["water", 96]]), b = exp([["cacl2", 2], ["water", 98]]);
    const [one, other] = [combineAtTip(a, b.parts, { ratioA: 1, ratioB: 1 }), combineAtTip(b, a.parts, { ratioA: 1, ratioB: 1 })].map((mix) => simulate(mix));
    // Y9: a thin strand of gel left an hour in room air has dried, so it is a solid by then. Before, this expected "gel".
    expect(one.product).toBe("solid");
    expect(other.product).toBe("solid");
    // Y15: the set time is when the strand is dry (a minute); it holds its shape within seconds, as before.
    expect(one).toMatchObject({ setSeconds: 60, holdsSeconds: 5 });
    expect(other.tensileMPa).toBe(one.tensileMPa);
  });
});

describe("the other tests", () => {
  const heat = (parts: Mix, maxTempC: number, minutes = 10, atmosphere: "air" | "nitrogen" = "air") => { const e = exp(parts); return heatTest(e, simulate(e), { ...DEFAULT_HEAT, maxTempC, minutes, atmosphere }); };
  it("knows when elements and small molecules melt, boil and burn", () => {
    expect(heat([["element-ga", 100]], 60).verdict).toBe("melts");
    expect(heat([["sorbitol", 100]], 150).verdict).toBe("melts");
    expect(heat([["sodium-hydroxide", 100]], 400).verdict).toBe("melts");
    expect(heat([["genipin", 100]], 900, 10, "nitrogen").verdict).toBe("chars");
    // It lights by itself in air before the test even starts. Under water it is safe until that is gone.
    expect(heat([["element-p", 100]], 100).verdict).toBe("unsafe");
    for (const id of ["element-h", "ethanol", "methanol", "glycerol"]) {
      expect(heat([[id, 100]], 600).verdict, id).toBe("burns");
      expect(heat([[id, 100]], 600, 10, "nitrogen").verdict, id).not.toBe("burns");
    }
    expect(heat([["ethanol", 100]], 100).notes.some((note) => /sparks/.test(note))).toBe(true);
    // Round 7 (U10): at 600 °C all of it has boiled away, which is told as its own verdict. It still does not burn.
    expect(heat([["ethanol", 5], ["water", 95]], 600).verdict).toBe("turns-to-gas");
    expect(heat([["element-mg", 100]], 700).verdict).toBe("burns");
    expect(heat([["element-w", 100]], 700).verdict).toBe("stable");
  });
  it("loses less water in one minute than in ten, and vinegar boils like water", () => {
    expect(heat([["water", 100]], 100, 1).massLostPct).toBe(50);
    expect(heat([["water", 100]], 100, 10).massLostPct).toBe(100);
    expect(heat([["acetic-acid", 100]], 101).massLostPct).toBe(100);
  });
  const dissolve = (parts: Mix, conditions: Partial<Conditions>, liquid: "water" | "acidic", tempC = 20) => { const e = exp(parts, conditions); return dissolveTest(e, simulate(e), { ...DEFAULT_DISSOLVE, liquid, tempC }); };
  it("lets acid eat chalk and iron, but not linked chitosan", () => {
    for (const id of ["caco3", "iron-powder"]) { expect(dissolve([[id, 100]], {}, "acidic").verdict, id).toBe("dissolves"); expect(dissolve([[id, 100]], {}, "water").verdict, id).toBe("no-change"); }
    expect(dissolve([["chitosan", 3], ["acetic-acid", 96], ["glutaraldehyde", 1]], film, "acidic").verdict).toBe("swells");
    expect(dissolve([["latex", 99.5], ["gelatin", 0.5]], film, "water", 40).verdict).not.toBe("dissolves");
  });
  it("draws a pull curve whose area is the energy it tells", () => {
    // Y16: polyurethane is given the day it needs to cure in the air.
    for (const e of [exp([["pu", 100]], { humidityPct: 70, cureMinutes: 1440 }), exp([["pva", 10], ["water", 90]], film), exp([["zein", 20], ["ethanol", 80]], film)]) {
      const report = stretchTest(e, simulate(e), DEFAULT_STRETCH);
      const area = Math.PI * (DEFAULT_STRETCH.diameterMm / 2000) ** 2 * (DEFAULT_STRETCH.lengthMm / 1000) * 1e6;
      const under = report.curve.slice(1).reduce((sum, point, index) => sum + ((point.strainPct - report.curve[index].strainPct) / 100) * (point.stressMPa + report.curve[index].stressMPa) / 2, 0) * area;
      expect(report.energyJ! / under).toBeCloseTo(1, 1);
    }
  });
});

describe("Find best mix", () => {
  it("finds one that does the whole job for the goal the page starts with", { timeout: 60_000 }, () => {
    const goal = { minTensileMPa: 200, minElongationPct: 20, skinSafe: true };
    const [best] = findBestMixes(goal, { pool: searchableBenchIngredients().map(({ id }) => id), maxIngredients: 4, budget: 2500, seed: 1 });
    expect(best.result.tensileMPa).toBeGreaterThanOrEqual(200);
    expect(best.result.elongationPct).toBeGreaterThanOrEqual(20);
    expect(best.result.skin).toBeLessThanOrEqual(1);
  });
});

describe("acid, base and powder", () => {
  const ph = (...parts: Mix) => run(parts).effectivePH;
  it("gives the pH a meter would", () => {
    expect(ph(["water", 97], ["citric-acid", 1], ["sodium-citrate", 2])).toBeCloseTo(5.2, 1);
    expect(ph(["water", 90], ["zncl2", 10])).toBeCloseTo(4.6, 1);
    expect(ph(["water", 90], ["cuso4", 10])).toBeCloseTo(4.1, 1);
    expect(ph(["water", 99.99], ["sodium-metal", 0.01])).toBeCloseTo(11.6, 1);
    expect(ph(["water", 95], ["element-ca", 5])).toBe(12.45);
    expect(ph(["water", 94.5], ["citric-acid", 5], ["sodium-metal", 0.5])).toBeLessThan(4);
    expect(ph(["water", 98], ["chitosan", 2])).toBeCloseTo(7, 1);
  });
  it("lets two dry powders lie side by side", () => {
    for (const mix of [[["citric-acid", 50], ["sodium-bicarbonate", 50]], [["citric-acid", 50], ["iron-powder", 50]], [["alginate", 50], ["cacl2", 50]], [["pva", 80], ["borax", 20]], [["gelatin", 100]]] as Mix[])
      expect(run(mix).events.every(({ status }) => status === "blocked"), JSON.stringify(mix)).toBe(true);
    expect(run([["water", 50], ["citric-acid", 25], ["sodium-bicarbonate", 25]]).events[0].status).toBe("happened");
  });
  it("eats chalk and metals, and sets the calcium free", () => {
    const chalk = run([["water", 88], ["citric-acid", 2], ["caco3", 10]]);
    // C10-7: 7.2 after the hour, on its way to the 8.3 of chalk in water open to the air: the carbon dioxide leaves.
    // It read 6.0, with all the carbonic acid kept in the liquid while the same run said that the gas bubbles out.
    expect(chalk.effectivePH).toBeCloseTo(7.2, 1);
    expect(chalk.events[0].status).toBe("happened");
    expect(run([["water", 96], ["alginate", 2], ["caco3", 1], ["citric-acid", 1]]).product).toBe("gel");
    expect(run([["water", 96], ["caco3", 2], ["alginate", 2]]).product).toBe("solution");
    for (const mix of [[["water", 80], ["citric-acid", 10], ["element-zn", 10]], [["water", 80], ["sodium-hydroxide", 10], ["element-al", 10]]] as Mix[])
      expect(run(mix).warnings.some(({ text }) => /hydrogen/i.test(text))).toBe(true);
    expect(run([["water", 80], ["citric-acid", 10], ["element-al", 10]]).events).toHaveLength(0);
  });
  it("makes soft rubber with a little sulfur and ebonite with a lot", () => {
    // C9-3: five hours, not the half hour of the old ten-minute rule: sulfur alone needs about 2.5 hours at 150 °C.
    const rubber = (sulfur: number) => run([["latex", 100], ["sulfur", sulfur]], { ...oven, tempC: 150, cureMinutes: 300 });
    expect(rubber(2)).toMatchObject({ tensileMPa: 30, elongationPct: 800 });
    expect(rubber(40).elongationPct).toBeLessThan(10);
    expect(rubber(40).tensileMPa).toBeGreaterThan(40);
  });
  it("needs enough polymer, and a gentle liquid, for a gel", () => {
    expect(run([["gelatin", 0.1], ["water", 99.9]], { tempC: 5 }).product).toBe("solution");
    expect(run([["gelatin", 10], ["sodium-hydroxide", 10], ["water", 80]], { tempC: 5 }).product).not.toBe("gel");
  });
});
