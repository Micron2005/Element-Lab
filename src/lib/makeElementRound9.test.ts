import { describe, expect, it } from "vitest";
import { beamCeiling, MEASURED_YIELD } from "./heavyData";
import { tr } from "./i18n";
import { answerFor, missOf, routesTo } from "./makeElement";
import * as make from "./makeElement";
import { fuse, PROJECTILES, realBeam } from "./nuclearFusion";

const beam = (id: string) => PROJECTILES.find((item) => item.id === id)!;
const pair = (z: number) => { const [first] = routesTo(z); return first && `${first.projectile.id}+${first.target.z}-${first.target.z + first.target.n}`; };
const FB = 1e-39 / 1e-24; // one femtobarn, in barns

describe("M9-7: past element 120 a heavier beam costs what the experiments say it costs", () => {
  it("nickel-64 on americium or californium is held to the measured step: 0.5 pb of element 118, 7.5 times down for each two protons", () => {
    // Element 116: calcium-48 3.3 pb, titanium-50 0.44 pb, chromium-54 0.036 pb: 7.5 and 12 times a step. Nickel is four steps past calcium.
    const ceiling = (0.5e-12 / 7.5 ** 4);
    expect(ceiling / FB).toBeCloseTo(0.158, 3);
    const nickel = (target: { z: number; n: number }) => Math.max(...[1, 1.05, 1.1, 1.15].map((k) => fuse(beam("ni64"), target, (k * 1.44 * 28 * target.z) / (1.4 * (4 + Math.cbrt(target.z + target.n))) * ((64 + target.z + target.n) / (target.z + target.n))).crossSectionBarn ?? 0));
    // It read 12.5 fb for element 123 and 3.1 fb for 126.
    expect(routesTo(126)[0].barn).toBeLessThanOrEqual(ceiling * 1.001);
    expect(nickel({ z: 95, n: 146 })).toBeLessThanOrEqual(ceiling * 1.001);
    expect(nickel({ z: 98, n: 151 })).toBeLessThanOrEqual(ceiling * 1.001);
  });
  it("no element past 120 is easier than the one before it, and 126 is not a matter of years of beam", () => {
    const most = [120, 121, 122, 123, 124, 125, 126, 127].map((z) => routesTo(z)[0].barn);
    for (let k = 1; k < most.length; k += 1) expect(most[k], String(120 + k)).toBeLessThanOrEqual(most[k - 1] * 1.001);
    expect(answerFor(126, routesTo(126)[0])).toBe("beyond");
    expect(answerFor(123, routesTo(123)[0])).not.toBe("reach");
  });
  it("the pairs that laboratories choose for 119 and 120 still lead, with what they had", () => {
    expect(pair(119)).toBe("ti50+97-249");
    expect(pair(120)).toBe("ti50+98-249");
    expect(routesTo(120)[0].barn / FB).toBeGreaterThan(20);
    expect(routesTo(120)[0].barn / FB).toBeLessThan(70);
  });
  it("the line lies above everything that was measured with a beam heavier than calcium", () => {
    for (const [z1, a1, z2, a2, barn] of MEASURED_YIELD) {
      if (z1 <= 20 || z2 < 88) continue;
      const calcium = Math.max(...MEASURED_YIELD.filter((row) => row[0] === 20 && row[2] >= 88 && 20 + row[2] >= z1 + z2).map((row) => row[4]));
      expect(calcium / 7.5 ** ((z1 - 20) / 2), `${z1}-${a1} on ${z2}-${a2}`).toBeGreaterThan(barn);
      expect(beamCeiling({ z: z1, n: a1 - z1 }, { z: z2, n: a2 - z2 })! / (calcium / 7.5 ** ((z1 - 20) / 2))).toBeCloseTo(1, 6);
    }
  });
  it("past 118 the page no longer says it is usually within 5 times: the factor shown is 100, and it is told as untested", () => {
    for (const z of [119, 120, 123, 126]) {
      const [first] = routesTo(z);
      expect(missOf(first), String(z)).toBe(100);
      expect(make.isUntested(first), String(z)).toBe(true);
    }
    const [known] = routesTo(118);
    expect(missOf(known)).toBe(2);
    expect(make.isUntested(known)).toBe(false);
    expect(missOf({ measured: false, made: { z: 110, n: 160 } })).toBe(5);
    for (const locale of ["en", "es"] as const) {
      const text = tr(locale, "make.sure.far", { low: 102, high: 118, n: 100, from: "a", to: "b" });
      expect(text).toContain("102");
      expect(text).toContain("118");
      expect(text).not.toMatch(/\{|usually within|Suele acertar/);
    }
  });
});

describe("M9-8: 128 and 129 have a pair that adds up, and are told why nothing is left", () => {
  it("zinc-70 on californium-249 and on einsteinium-254 add up, and split", () => {
    expect(routesTo(128)).toHaveLength(0);
    const found = (z: number) => { const item = make.pairFor(z); return item && `${item.projectile.id}+${item.target.z}-${item.target.z + item.target.n}`; };
    expect(found(128)).toBe("zn70+98-249");
    expect(found(129)).toBe("zn70+99-254");
    expect(found(130)).toBeUndefined();
    expect(fuse(beam("zn70"), { z: 98, n: 151 }, 370).dominant).toBe("fusion-fission");
    for (const locale of ["en", "es"] as const) expect(tr(locale, "make.head.splits", { z: 128, beam: "Zn-70", target: "Cf-249" })).toContain("128");
  });
});

describe("M9-9: of two kinds made at about the same rate, the one that lasts leads", () => {
  it("promethium: helium on praseodymium-141 for promethium-143, 265 days, not a kind half gone in 21 minutes", () => {
    const [first] = routesTo(61);
    expect(pair(61)).toBe("he4+59-141");
    expect(first.made.z + first.made.n).toBe(143);
    expect(first.lasts / 86400).toBeCloseTo(265, -1);
    // Within reach of a small cyclotron, and no less than a third of the most any way gives.
    expect(first.beamLabMeV).toBeLessThan(40);
    expect(first.perDay).toBeGreaterThan(Math.max(...routesTo(61).map((route) => route.perDay)) / 3);
  });
  it("radium: a kind that lasts seconds or more leads, not radium-215 with its 1.7 thousandths of a second", () => {
    const [first] = routesTo(88);
    expect(first.lasts).toBeGreaterThan(2);
    expect(first.perDay).toBeGreaterThan(Math.max(...routesTo(88).map((route) => route.perDay)) / 3);
  });
  it("what laboratories use for the heavy ones is as before", () => {
    expect(pair(118)).toBe("ca48+98-249");
    expect(pair(117)).toBe("ca48+97-249");
    expect(pair(110)).toBe("ni64+82-208");
    expect(pair(85)).toBe("he4+83-209");
  });
});

describe("M9-10: the calcium-48 beams are the ones the laboratories used", () => {
  it("to the MeV, where they were 3 to 5 MeV too high", () => {
    // Dubna: uranium-238 234, plutonium-244 243, curium-248 247, californium-249 251 MeV. They read 238.4, 247.6, 250.7 and 255.7.
    for (const [z, a, lab] of [[92, 238, 234], [94, 244, 243], [96, 248, 247], [98, 249, 251], [94, 242, 244], [96, 245, 249], [97, 249, 252]]) expect(realBeam(beam("ca48"), { z, n: a - z }), `${z}-${a}`).toBeCloseTo(lab, 1);
    expect(routesTo(118)[0].beamLabMeV).toBeCloseTo(251, 1);
  });
  it("and at that beam the app still gives what was measured, with the neutrons that were seen to leave", () => {
    for (const [z1, a1, z2, a2, barn, neutrons] of MEASURED_YIELD) {
      if (z1 !== 20 || z2 < 88) continue;
      const [shot, target] = [{ z: z1, n: a1 - z1 }, { z: z2, n: a2 - z2 }];
      const report = fuse(shot, target, realBeam(shot, target)!);
      expect(report.crossSectionBarn! / barn, `${z2}-${a2}`).toBeCloseTo(1, 5);
      expect(report.residue.map(({ z, n }) => [z, n])).toEqual([[z1 + z2, a1 + a2 - z1 - z2 - neutrons]]);
    }
  });
});

describe("M9-11: oxygen-18 on curium-248 makes the state of rutherfordium-261 that lasts over a minute", () => {
  it("74 s, where it showed the 2.1 s of the other state", () => {
    const [first] = routesTo(104);
    expect(pair(104)).toBe("o18+96-248");
    expect(first.made.z + first.made.n).toBe(261);
    expect(first.lasts).toBe(74);
    expect(first.lastsMeasured).toBe(true);
    const neon = routesTo(104).find((route) => route.projectile.id === "ne22" && route.target.z === 94)!;
    expect(neon.lasts).toBe(74);
    const report = fuse(beam("o18"), { z: 96, n: 152 }, realBeam(beam("o18"), { z: 96, n: 152 })!);
    expect(report.steps.at(-1)!.halfLife).toMatch(/74/);
  });
});

describe("M20: the page says why the astatine beam is held back", () => {
  it("in both languages, with the 29 MeV of the route", () => {
    const [first] = routesTo(85);
    expect(first.keptUnder).toBe(29);
    expect(tr("en", "make.sure.kept", { cap: first.keptUnder! })).toMatch(/29 MeV.*polonium-210/);
    expect(tr("es", "make.sure.kept", { cap: first.keptUnder! })).toMatch(/29 MeV.*polonio-210/);
  });
});
