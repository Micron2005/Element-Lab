import { describe, expect, it } from "vitest";
import { DEFAULT_CONDITIONS, effectivePH } from "./conditions";
import { benchPresets } from "./presets";
import { REACTIONS } from "./reactions";
import { simulate } from "./simulate";
import { tr } from "../i18n";
import type { Experiment, Part } from "./types";

function experiment(
  parts: Part[],
  overrides: Partial<Experiment["conditions"]> = {},
): Experiment {
  return {
    parts,
    conditions: { ...DEFAULT_CONDITIONS, ...overrides },
  };
}

describe("bench simulation", () => {
  it("keeps the reaction table to the specified rules", () => {
    // C10-2: 24 with the rule for a jet that sets in a bath its polymer does not dissolve in (23 before).
    // Z17-12: 25 with the rule for the deadly gas a metal's hydrogen makes with arsenic, antimony, selenium, tellurium, phosphorus or sulfur.
    expect(REACTIONS).toHaveLength(25);
  });

  it("forms alginate fiber in a calcium bath and warns about calcium-first beaker mixing", () => {
    const fiber = simulate(
      experiment(
        [
          { id: "alginate", pct: 10 },
          { id: "water", pct: 90 },
        ],
        { forming: "extrude-bath", bathId: "cacl2" },
      ),
    );
    expect(fiber.product).toBe("fiber");
    expect(fiber.events.find((event) => event.id === "alginate-calcium")?.status).toBe("happened");

    const beaker = simulate(
      experiment([
        { id: "cacl2", pct: 5 },
        { id: "alginate", pct: 5 },
        { id: "water", pct: 90 },
      ]),
    );
    expect(beaker.warnings.some((warning) => warning.text.includes("Gels on contact into lumps"))).toBe(true);
  });

  it("localizes the alginate mixing warning to Spanish", () => {
    const beaker = simulate(
      experiment([
        { id: "cacl2", pct: 5 },
        { id: "alginate", pct: 5 },
        { id: "water", pct: 90 },
      ]),
      "es",
    );
    expect(beaker.warnings[0]?.text).toBe(tr("es", "bench.model.warning.contactGel"));
  });

  it("localizes the run summary without changing reaction status identifiers", () => {
    const result = simulate(
      experiment(
        [{ id: "alginate", pct: 10 }, { id: "water", pct: 90 }],
        { forming: "extrude-bath", bathId: "cacl2" },
      ),
      "es",
    );
    expect(result.summary).toBe(tr("es", "bench.model.summary.fiber"));
    expect(result.events.find((event) => event.id === "alginate-calcium")?.status).toBe("happened");
  });

  it("keeps reaction status identifiers stable when localizing a run", () => {
    const result = simulate(
      experiment(
        [
          { id: "alginate", pct: 10 },
          { id: "water", pct: 90 },
        ],
        { forming: "extrude-bath", bathId: "cacl2" },
      ),
      "es",
    );

    expect(result.events.find((event) => event.id === "alginate-calcium")?.status).toBe("happened");
  });

  it("activates transglutaminase at its optimum and blocks it when denatured", () => {
    const ingredients = [
      { id: "gelatin", pct: 40 },
      { id: "water", pct: 55 },
      { id: "transglutaminase", pct: 2 },
      { id: "acetic-acid", pct: 3 },
    ];
    // Y16: the enzyme is given the three hours it needs at 50 °C (it was counted as done within the hour).
    const good = simulate(
      experiment(ingredients, { tempC: 50, cureMinutes: 180 }),
    );
    const event = good.events.find((item) => item.id === "transglutaminase");
    expect(event?.status).toBe("happened");
    expect(event?.activity).toBeGreaterThan(0.8);

    const denatured = simulate(
      experiment(ingredients, { tempC: 80 }),
    );
    const blocked = denatured.events.find((item) => item.id === "transglutaminase");
    expect(blocked?.status).toBe("blocked");
    expect(blocked?.reasons.join(" ")).toContain("denatured");
  });

  it("blocks oxygen-dependent tyrosinase in nitrogen", () => {
    const result = simulate(
      experiment(
        [
          { id: "silk-fibroin", pct: 40 },
          { id: "water", pct: 57.94935 },
          { id: "tyrosinase", pct: 2 },
          { id: "acetic-acid", pct: 0.05 },
          { id: "sodium-hydroxide", pct: 0.00065 },
        ],
        { tempC: 30, atmosphere: "nitrogen" },
      ),
    );
    const event = result.events.find((item) => item.id === "phenol-oxidase");
    expect(event?.status).toBe("blocked");
    expect(event?.reasons.join(" ")).toContain("needs oxygen");
  });

  it("clumps cyanoacrylate when water starts curing inside the mix", () => {
    const result = simulate(
      experiment([
        { id: "cyanoacrylate", pct: 20 },
        { id: "water", pct: 80 },
      ]),
    );
    expect(result.product).toBe("clumps");
    expect(result.events.find((event) => event.id === "cyanoacrylate")?.status).toBe("happened");
  });

  it("requires heat for latex vulcanization and strengthens the cured mix", () => {
    const parts = [
      { id: "latex", pct: 70 },
      { id: "sulfur", pct: 30 },
    ];
    const cold = simulate(experiment(parts, { tempC: 25, cureMinutes: 30 }));
    // C9-3: five hours in the oven. Sulfur alone needs about 2.5 at 150 °C; the half hour that stood here was a
    // full cure only under the old ten-minute rule.
    const hot = simulate(experiment(parts, { tempC: 150, cureMinutes: 300, forming: "heat-cure" }));
    expect(cold.events.find((event) => event.id === "latex-cure")?.status).toBe("blocked");
    expect(hot.events.find((event) => event.id === "latex-cure")?.status).toBe("happened");
    expect(hot.tensileMPa).toBeGreaterThan(cold.tensileMPa);
  });

  it("reduces protein strength when active trypsin digests gelatin", () => {
    const withoutEnzyme = simulate(
      experiment([
        { id: "gelatin", pct: 45 },
        { id: "water", pct: 52.97 },
        { id: "sodium-bicarbonate", pct: 2 },
        { id: "citric-acid", pct: 0.03 },
      ], { tempC: 37 }),
    );
    const withEnzyme = simulate(
      experiment(
        [
          { id: "gelatin", pct: 45 },
          { id: "water", pct: 47.97 },
          { id: "trypsin", pct: 5 },
          { id: "sodium-bicarbonate", pct: 2 },
          { id: "citric-acid", pct: 0.03 },
        ],
        { tempC: 37 },
      ),
    );
    expect(withEnzyme.events.find((event) => event.id === "protease-digestion")?.status).toBe("happened");
    expect(withEnzyme.tensileMPa).toBeLessThan(withoutEnzyme.tensileMPa);
  });

  it("flags sodium metal and water as dangerous", () => {
    const result = simulate(
      experiment([
        { id: "sodium-metal", pct: 5 },
        { id: "water", pct: 95 },
      ]),
    );
    expect(result.product).toBe("dangerous");
    expect(result.wetToxicity).toBe(3);
    expect(result.effectivePH).toBe(14);
  });

  it("reports copper sulfate and keratin as unmodelled", () => {
    const result = simulate(
      experiment([
        { id: "cuso4", pct: 10 },
        { id: "keratin", pct: 90 },
      ]),
    );
    expect(result.notModelled.join(" ")).toContain("Copper(II) sulfate + Keratin: not in the model");
    expect(result.confidence).toBeLessThan(1);
  });

  it("warns when water boils under vacuum", () => {
    const result = simulate(
      experiment(
        [{ id: "water", pct: 100 }],
        { tempC: 25, pressureKPa: 2, atmosphere: "vacuum" },
      ),
    );
    expect(result.warnings.some((warning) => warning.text.includes("boils off violently"))).toBe(true);
  });

  it("caps spider-silk strength and gives the preset a nonzero set time", () => {
    const silkFiberPreset = benchPresets.find((preset) => preset.id === "spider-web")!;
    const result = simulate(silkFiberPreset.experiment);

    expect(result.tensileMPa).toBeLessThanOrEqual(1375);
    expect(result.setSeconds).toBeGreaterThan(0);
  });

  it("dilutes silk with room-temperature sulfur and clumps dry silk powder", () => {
    const sulfurMix = simulate(
      experiment(
        [
          { id: "spider-silk", pct: 10 },
          { id: "sulfur", pct: 60 },
          { id: "water", pct: 30 },
        ],
        { tempC: 25, forming: "cast-film", cureMinutes: 1440 },
      ),
    );
    const silkAndWater = simulate(
      experiment(
        [
          { id: "spider-silk", pct: 40 },
          { id: "water", pct: 60 },
        ],
        { forming: "cast-film", cureMinutes: 1440 },
      ),
    );
    const dryPowder = simulate(
      experiment([{ id: "spider-silk", pct: 100 }]),
    );

    expect(sulfurMix.tensileMPa).toBeLessThan(silkAndWater.tensileMPa);
    expect(dryPowder.product).toBe("clumps");
    expect(dryPowder.warnings.map((warning) => warning.text)).toContain(
      "Dry powder: nothing here dissolves it, so it can't be spun or cast.",
    );
  });

  it("marks a concentrated formic-acid mixture corrosive and caps borax slime strength", () => {
    const acidic = simulate(
      experiment(
        [
          { id: "formic-acid", pct: 70 },
          { id: "water", pct: 30 },
        ],
        { forming: "cast-film", cureMinutes: 1440 },
      ),
    );
    const slimePreset = benchPresets.find((preset) => preset.id === "borax-slime")!;
    const slime = simulate(slimePreset.experiment);

    expect(acidic.skin).toBe(3);
    expect(acidic.wetToxicity).toBeGreaterThanOrEqual(2);
    expect(acidic.edible).toBe(false);
    expect(acidic.warnings.some((warning) =>
      warning.text.includes(`pH ${acidic.effectivePH.toFixed(1)}`),
    )).toBe(true);
    expect(slime.tensileMPa).toBeLessThanOrEqual(1);
  });

  it("explains partial borax-PVA activity at the ingredient-computed pH", () => {
    const mix = experiment([
      { id: "pva", pct: 40 },
      { id: "water", pct: 57.34 },
      { id: "borax", pct: 2 },
      { id: "citric-acid", pct: 0.66 },
    ]);
    const result = simulate(mix);
    const event = result.events.find((item) => item.id === "borax-pva");

    expect(effectivePH(mix)).toBeCloseTo(7.5, 1);
    expect(event?.status).toBe("partial");
    expect(event?.activity).toBeCloseTo(0.5, 1);
    expect(event?.reasons.join(" ")).toContain(`pH ${result.effectivePH.toFixed(1)}`);
  });

  it("gives gelatin thermo-gel a set time based on temperature", () => {
    const parts = [
      { id: "gelatin", pct: 40 },
      { id: "water", pct: 60 },
    ];
    const roomTemperatureGel = simulate(experiment(parts, { tempC: 20 }));
    const coldGel = simulate(experiment(parts, { tempC: 10 }));

    expect(roomTemperatureGel.product).toBe("gel");
    expect(roomTemperatureGel.setSeconds).toBe(1800);
    expect(coldGel.setSeconds).toBe(600);
  });

  it("uses volatile-solvent drying times for cast films", () => {
    const waterFilm = simulate(
      experiment(
        [
          // C11-5: 25 parts where there were 40: above 30 in 100 PVA is a paste that cannot be cast.
          { id: "pva", pct: 25 },
          { id: "water", pct: 75 },
        ],
        { forming: "cast-film", cureMinutes: 1440 },
      ),
    );
    const alcoholFilm = simulate(
      experiment(
        [
          { id: "zein", pct: 40 },
          { id: "ethanol", pct: 60 },
        ],
        { forming: "cast-film", cureMinutes: 1440 },
      ),
    );

    // Y16: a day with water and four hours with alcohol, where it was two hours and twenty minutes: cast films are
    // dried for a day or two (see drySecondsOf).
    expect(waterFilm.setSeconds).toBe(24 * 60 * 60);
    expect(alcoholFilm.setSeconds).toBe(4 * 60 * 60);
  });
});

describe("what forms in a beaker", () => {
  const mix = (parts: [string, number][], conditions: Partial<Experiment["conditions"]> = {}) => simulate({ parts: parts.map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS, forming: "beaker", ...conditions } });
  it("sets what sets on a real bench", () => {
    expect(mix([["water", 96], ["alginate", 2], ["cacl2", 2]]).product).toBe("gel");
    expect(mix([["water", 96], ["alginate", 2], ["zncl2", 2]]).product).toBe("gel");
    expect(mix([["water", 89], ["silk-fibroin", 10], ["hrp", 0.5], ["hydrogen-peroxide", 0.5]], { tempC: 25 }).product).toBe("gel");
    // C3: given two hours: at 60 % humidity it holds after about 70 minutes, where the hour just sufficed before.
    expect(mix([["pu", 100]], { humidityPct: 60, cureMinutes: 120 }).product).toBe("solid");
    expect(mix([["latex", 97], ["sulfur", 3]], { tempC: 145, cureMinutes: 30 }).product).toBe("solid");
    expect(mix([["water", 50], ["silk-fibroin", 10], ["ethanol", 40]]).product).toBe("gel");
  });
  it("an enzyme that cuts protein keeps gelatin from setting, but not alginate", () => {
    const cold = { tempC: 15 };
    expect(mix([["water", 90], ["gelatin", 10]], cold).product).toBe("gel");
    const eaten = mix([["water", 89], ["gelatin", 10], ["papain", 1]], { tempC: 24 });
    const whole = mix([["water", 90], ["gelatin", 10]], { tempC: 24 });
    expect(eaten.tensileMPa).toBeLessThan(whole.tensileMPa);
    const alginate = [["water", 95], ["alginate", 2], ["cacl2", 2]] as [string, number][];
    expect(mix([...alginate, ["trypsin", 1]], { tempC: 37 }).product).toBe("gel");
  });
  it("says what water does to salts and liquids", () => {
    // C17: none of these is a piece, so the page gives no water answer; what water does to the loose mix is kept for the pot test.
    for (const id of ["kcl", "nacl", "ethanol", "water", "acetic-acid"]) expect(mix([[id, 100]]), id).toMatchObject({ product: "nothing", water: "none", looseWater: "dissolves" });
    expect(mix([["silica", 100]])).toMatchObject({ water: "none", looseWater: "resists" });
    expect(mix([["graphene", 100]])).toMatchObject({ water: "none", looseWater: "resists" });
  });
});
