import { describe, expect, it } from "vitest";
import { decayChain, neutronHit } from "./nuclearScene";
import { kindsOf } from "./nuclides";
import type { NuclearStep } from "./nuclearScene";

function emittedNucleons(step: NuclearStep): number {
  return step.emitted.reduce((total, emission) => {
    if (emission.type === "n" || emission.type === "p") return total + emission.count;
    if (emission.type === "alpha") return total + emission.count * 4;
    return total;
  }, 0);
}

function expectConserved(step: NuclearStep, incidentNeutrons = 0): void {
  const input = step.from.z + step.from.n + incidentNeutrons;
  const output =
    step.to.reduce((total, nucleus) => total + nucleus.z + nucleus.n, 0) +
    emittedNucleons(step);
  expect(output).toBe(input);
}

describe("nuclear scene data", () => {
  it("starts uranium-238 decay with alpha emission to thorium-234", () => {
    const [first] = decayChain(92, 146);

    expect(first.kind).toBe("alpha");
    expect(first.to[0].name).toBe("Thorium-234");
  });

  it("returns one stable step for iron-56", () => {
    const chain = decayChain(26, 30);

    expect(chain).toHaveLength(1);
    expect(chain[0].kind).toBe("stable");
  });

  it("splits a neutron-hit uranium nucleus and conserves energy-scale outputs", () => {
    const step = neutronHit(92, 143);

    expect(step.kind).toBe("fission");
    expect(step.to).toHaveLength(2);
    expect(step.emitted.find((emission) => emission.type === "n")?.count).toBeGreaterThanOrEqual(2);
    expect(step.emitted.find((emission) => emission.type === "n")?.count).toBeLessThanOrEqual(3);
    expect(step.energyMeV).toBeGreaterThanOrEqual(120);
    expect(step.energyMeV).toBeLessThanOrEqual(250);
    expectConserved(step, 1);
  });

  it("captures a neutron and emits gamma for iron-56", () => {
    const step = neutronHit(26, 30);

    expect(step.kind).toBe("neutron-capture");
    expect(step.emitted.some((emission) => emission.type === "gamma")).toBe(true);
    expectConserved(step, 1);
  });

  it("keeps superheavy decay chains within eight steps", () => {
    const chain = decayChain(120, 184);

    expect(chain.length).toBeLessThanOrEqual(8);
    expect(chain[chain.length - 1].kind === "fission" || chain.length <= 8).toBe(true);
  });

  it("gives neutron-rich oxygen a drip or beta-minus first step", () => {
    const [first] = decayChain(8, 20);

    expect(["neutron-drip", "beta-minus"]).toContain(first.kind);
  });

  it("conserves nucleon count in every emitted decay step", () => {
    const chains = [
      decayChain(92, 146),
      decayChain(120, 184),
      decayChain(8, 20),
      decayChain(26, 30),
    ];

    for (const chain of chains) {
      for (const step of chain) expectConserved(step);
    }
    expectConserved(neutronHit(92, 143), 1);
    expectConserved(neutronHit(26, 30), 1);
  });

  it("follows the real uranium and thorium series to lead", () => {
    const end = (z: number, n: number) => { const last = decayChain(z, n, 32).at(-1)!; return [last.kind, last.from.name]; };
    expect(end(92, 146)).toEqual(["stable", "Lead-206"]);
    expect(end(92, 143)).toEqual(["stable", "Lead-207"]);
    expect(end(90, 142)).toEqual(["stable", "Lead-208"]);
  });

  it("a slow neutron splits uranium-235 and plutonium-239, and is swallowed by uranium-238", () => {
    expect([neutronHit(92, 143), neutronHit(94, 145), neutronHit(92, 141)].map((step) => step.kind)).toEqual(["fission", "fission", "fission"]);
    expect([neutronHit(92, 146), neutronHit(90, 142)].map((step) => step.kind)).toEqual(["neutron-capture", "neutron-capture"]);
  });

  it("does not shoot out a positron there is no energy for", () => {
    const [step] = decayChain(4, 3);
    expect(step.emitted).toEqual([{ type: "neutrino", count: 1 }]);
    expect(step.energyMeV).toBeCloseTo(0.86, 1);
  });
  it("never calls a nucleus stable that has a half-life", () => {
    for (let z = 1; z <= 118; z += 1) for (const [n, real] of kindsOf(z)) {
      if (real.seconds === undefined || real.seconds === Infinity) continue;
      const [step] = decayChain(z, n, 1);
      expect(step.kind, step.from.name).not.toBe("stable");
    }
    expect([[78, 104], [71, 80], [107, 158], [100, 141], [11, 7]].map(([z, n]) => decayChain(z, n, 1)[0].kind)).toEqual(["beta-plus", "proton-drip", "alpha", "fission", "proton-drip"]);
  });
  it("a slow neutron breaks a piece off boron-10, lithium-6, helium-3 and nitrogen-14, and bounces off helium-4", () => {
    const energies: [number, number, string, number][] = [[5, 5, "alpha", 2.79], [3, 3, "alpha", 4.78], [2, 1, "p", 0.764], [7, 7, "p", 0.626]];
    for (const [z, n, out, mev] of energies) {
      const step = neutronHit(z, n);
      expect([step.kind, step.emitted[0].type]).toEqual(["knock-out", out]);
      expect(step.energyMeV, step.from.name).toBeCloseTo(mev, 1);
      expectConserved(step, 1);
    }
    expect(neutronHit(2, 2).kind).toBe("bounce");
    expect(neutronHit(1, 0).kind).toBe("neutron-capture");
    expect(neutronHit(5, 6).kind).toBe("neutron-capture");
  });
});
