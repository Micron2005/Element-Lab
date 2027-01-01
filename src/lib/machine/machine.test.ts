import { describe, expect, it } from "vitest";
import { machineEn } from "../i18n/messages/machine";
import { en } from "../i18n/en";
import { emptyDesign, fitJob } from "../motion/doc";
import { fromItem } from "../motion/bought";
import { LIBRARY } from "../motion/library";
import { run } from "../motion/better";
import { decodeShare, encodeShare } from "../share";
import { better } from "./better";
import { cleanMachine, emptyMachine, LINK_KINDS, newLink, SOURCE_KINDS, SPEC_CHOICES, SPEC_LIMITS, FLOW_LIMITS } from "./doc";
import { EXAMPLES, exampleOf } from "./examples";
import { flowAt, fluidOf, hoseBar, tankBar } from "./flow";
import { clear, motorFrom, peek, send } from "./hand";
import { choiceOf, keysOf, labelOf, SOURCE_FIELDS, SOURCE_HINTS, WORK_FIELDS } from "./labels";
import { ENDS, forth, holdsStill, back } from "./links";
import { runMachine } from "./run";
import { fromFile, toFile } from "./store";
import { misfit, nameOf, through } from "./train";
import type { Answer, Flow, Link, LinkKind, Machine, MachineTest, Msg, Source, Specs, Work } from "./types";

const words = en as Record<string, string>;
const TESTS: MachineTest[] = ["job", "jam", "most"];
const made = (source: Partial<Source>, links: { [K in LinkKind]: [K, Partial<Specs[K]>] }[LinkKind][], work: Partial<Work>): Machine => {
  const base = emptyMachine("x", "moves");
  return { ...base, source: { ...base.source, ...source }, links: links.map(([kind, specs]) => ({ ...newLink(kind), ...specs }) as Link), work: { ...base.work, ...work } };
};
const flows = (flow: Partial<Flow>): Machine => { const base = emptyMachine("x", "flows"); return { ...base, flow: { ...base.flow, ...flow } }; };
/** Every key a message uses, with what it is given, checked against the words. */
function check(message: Msg) {
  const text = words[message.key];
  expect(text, message.key).toBeTypeOf("string");
  for (const [, name] of text.matchAll(/\{(\w+)\}/g)) expect(message.vars, `${message.key} needs ${name}`).toHaveProperty(name);
  for (const value of Object.values(message.vars ?? {})) {
    if (typeof value === "object" && "key" in value) check(value);
    else if (typeof value === "object") expect(Number.isFinite(value.n), `${message.key}: ${JSON.stringify(value)}`).toBe(true);
    else if (typeof value === "number") expect(Number.isFinite(value), message.key).toBe(true);
  }
}
function checkAnswer(answer: Answer) {
  check(answer.headline);
  answer.numbers.forEach((item) => { check(item.label); check(item.value); });
  answer.findings.forEach((item) => { check(item.text); if (item.used !== undefined) expect(Number.isFinite(item.used), item.id).toBe(true); });
  answer.notes.forEach(check);
  answer.lines?.forEach((line) => { check(line.title); line.points.forEach(([t, v]) => expect(Number.isFinite(t + v)).toBe(true)); });
  answer.curve.forEach((point) => expect(Number.isFinite(point.rpm + point.torque + point.watts)).toBe(true));
  expect(new Set(answer.findings.map((item) => item.id)).size, "ids").toBe(answer.findings.length);
  expect(new Set(answer.numbers.map((item) => item.label.key)).size).toBe(answer.numbers.length);
}

describe("machines that move", () => {
  it("does what a hand calculation says", () => {
    // 3 to 1 in steel: 3 N·m at 50 rpm needs 3 / 3 / 0.97 at 150 rpm.
    const gears = made({}, [["gears", { z1: 20, z2: 60, of: "steel" }]], { kind: "turn", torque: 3, rpm: 50 });
    const [into] = through(gears);
    expect(into).toMatchObject({ turns: true });
    if (into.turns) { expect(into.rpm).toBeCloseTo(150); expect(into.torque).toBeCloseTo(3 / 3 / 0.97, 3); }
    // A wheel of 100 mm at 1 m/s turns 191 times a minute, and 10 N at its rim is 0.5 N·m.
    const [axle] = through(made({}, [["wheel", { dia: 100 }]], { kind: "push", force: 10, speed: 1 }));
    if (axle.turns) { expect(axle.rpm).toBeCloseTo(190.99, 1); expect(axle.torque).toBeGreaterThanOrEqual(0.5); expect(axle.torque).toBeLessThan(0.56); }
    // An 8 mm screw that moves 2 mm a turn: 1000 N needs about 0.8 N·m with oil (Shigley: F·d/2·tan(slope + rub)).
    const [nut] = through(made({}, [["screw", { dia: 8, lead: 2, balls: false, oiled: true }]], { kind: "push", force: 1000, speed: 0.01 }));
    if (nut.turns) { expect(nut.rpm).toBeCloseTo(300); expect(nut.torque).toBeGreaterThan(0.55); expect(nut.torque).toBeLessThan(1); }
    // Lever: 10 to 1.
    const [hand] = through(made({ kind: "push" }, [["lever", { near: 200, far: 20 }]], { kind: "push", force: 500, speed: 0.01 }));
    if (!hand.turns) expect(hand.force).toBeCloseTo(50, -1);
  });
  it("sends the same through forwards as backwards, and never makes work out of nothing", () => {
    for (const kind of LINK_KINDS) {
      const link = newLink(kind);
      const out = ENDS[kind][1] === "turns" ? ({ turns: true, torque: 0.2, rpm: 40 } as const) : ({ turns: false, force: 5, speed: 0.05 } as const);
      const into = back(link, out);
      const again = forth(link, into);
      const watts = (shaft: typeof into) => (shaft.turns ? (shaft.torque * shaft.rpm * Math.PI) / 30 : shaft.force * shaft.speed);
      expect(watts(again) / watts(out), kind).toBeCloseTo(1, 3);
      if (kind !== "crank") expect(watts(into), kind).toBeGreaterThanOrEqual(watts(out) * 0.9999);
    }
  });
  it("tells which ones hold a load by themselves", () => {
    expect(holdsStill({ ...newLink("worm"), starts: 1 } as Link)).toBe(true);
    expect(holdsStill({ ...newLink("worm"), starts: 6 } as Link)).toBe(false);
    expect(holdsStill({ ...newLink("screw"), dia: 8, lead: 2 } as Link)).toBe(true);
    expect(holdsStill({ ...newLink("screw"), dia: 8, lead: 8 } as Link)).toBe(false);
    expect(holdsStill({ ...newLink("screw"), dia: 8, lead: 2, balls: true } as Link)).toBe(false);
  });
  it("finds what does not fit together", () => {
    expect(misfit(made({}, [["lever", {}]], { kind: "push" }))).toEqual({ at: 0, turns: true });
    expect(misfit(made({}, [["rack", {}], ["gears", {}]], { kind: "push" }))).toEqual({ at: 1, turns: false });
    expect(misfit(made({}, [["rack", {}]], { kind: "turn" }))).toEqual({ at: 1, turns: false });
    expect(runMachine(made({ kind: "motor", motor: null }, [], {}), "job").headline.key).toBe("machine.unknown.motor");
  });
  it("breaks what is too weak and says which", () => {
    const thin = made({ stall: 40, free: 300, hold: 20 }, [["gears", { z1: 15, z2: 15, module: 0.5, width: 3, of: "pla" }]], { kind: "turn", torque: 10, rpm: 50 });
    const answer = runMachine(thin, "job");
    expect(answer.verdict).toBe("fail");
    expect(answer.headline.key).toBe("machine.job.breaks");
    expect(runMachine(thin, "jam").verdict).toBe("fail");
    expect(better(thin, "job").some((change) => change.passes)).toBe(true);
  });
  it("lets a clutch save the gears", () => {
    const work = { kind: "turn", torque: 0.4, rpm: 50 } as const;
    const gears: ["gears", Partial<Specs["gears"]>] = ["gears", { z1: 15, z2: 15, module: 1, width: 8, of: "pom" }];
    const bare = made({ stall: 20, free: 300, hold: 5 }, [gears], work);
    const safe = made({ stall: 20, free: 300, hold: 5 }, [["limiter", { slips: 0.8 }], gears], work);
    expect(runMachine(bare, "jam").verdict).toBe("fail");
    expect(runMachine(safe, "jam").headline.key).toBe("machine.jam.slips.limiter");
    expect(runMachine(safe, "job").verdict).not.toBe("fail");
  });
  it("takes a real motor along", () => {
    const item = LIBRARY.find((one) => one.family === "geared")!;
    const report = run(fitJob({ ...emptyDesign(item.name, "bought"), bought: fromItem(item) }), "most");
    const motor = motorFrom(item.name, report)!;
    expect(motor.curve.length).toBeGreaterThan(3);
    const machine = cleanMachine(made({ kind: "motor", motor }, [["gears", {}]], { kind: "turn", torque: 0.001, rpm: 1 }))!;
    expect(machine.source.motor).toEqual(motor);
    expect(runMachine(machine, "job").verdict).not.toBe("unknown");
  });
});

describe("machines that flow", () => {
  it("agrees with a hand calculation", () => {
    // Water, 2 m up, a wide short hose: sqrt(2·g·h) = 6.3 m/s at most.
    const tall = flows({ source: "height", height: 2, hole: 50, long: 100, bends: 0, valve: 0, end: "open" });
    const q = flowAt(tall.flow, fluidOf(tall.flow)!, 0);
    const speed = q / ((Math.PI / 4) * 0.05 ** 2);
    expect(speed).toBeLessThan(6.27);
    expect(speed).toBeGreaterThan(4.6);
    // Oil in a thin hose flows smoothly: Hagen–Poiseuille gives the flow within a few percent.
    const slow = flows({ source: "height", height: 5, fluid: "plain:oil", hole: 3, long: 4000, bends: 0, valve: 0, end: "open" });
    const pipe = (Math.PI * 0.003 ** 4 * 915 * 9.81 * 5) / (128 * 0.07 * 4);
    expect(flowAt(slow.flow, fluidOf(slow.flow)!, 0) / pipe).toBeCloseTo(1, 1);
  });
  it("knows when a tank or a hose is not safe", () => {
    const thin = flows({ bar: 20, wall: 1, of: "petg" });
    expect(runMachine(thin, "job").verdict).toBe("fail");
    expect(tankBar({ ...thin.flow, wall: 3 })).toBeGreaterThan(tankBar(thin.flow));
    expect(hoseBar({ ...thin.flow, hose: "nylon" })).toBeGreaterThan(hoseBar(thin.flow));
  });
  it("runs dry, stops short or never starts", () => {
    expect(runMachine(flows({ end: "cylinder", load: 100000 }), "job").headline.key).toBe("machine.flow.cannot");
    expect(runMachine(flows({ end: "cylinder", source: "syringe", bore: 10, stroke: 10, push: 20, load: 10 }), "job").headline.key).toBe("machine.flow.little");
    expect(runMachine(flows({ reach: 90 }), "job").headline.key).toBe("machine.flow.short");
  });
});

describe("every answer", () => {
  const all = EXAMPLES.map((item) => exampleOf(item, item.id));
  it("works for each example, in words that exist", () => {
    for (const machine of all) for (const test of TESTS) {
      const answer = runMachine(machine, test);
      checkAnswer(answer);
      if (test === "job") expect(["pass", "warn"], machine.name).toContain(answer.verdict);
    }
    for (const item of EXAMPLES) for (const end of ["", ".copy"]) expect(words).toHaveProperty([`machine.example.${item.id}${end}`]);
  });
  it("holds up whatever is typed", () => {
    let seed = 7;
    const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pick = <T,>(list: readonly T[]) => list[Math.floor(chance() * list.length)];
    const between = ([low, high]: [number, number]) => { const from = Math.max(low, high * 1e-6); return pick([low, high, from * (high / from) ** chance(), from * (high / from) ** chance()]); };
    for (let k = 0; k < 700; k += 1) {
      const machine = emptyMachine("x", k % 3 ? "moves" : "flows");
      machine.source.kind = pick(SOURCE_KINDS.filter((kind) => kind !== "motor"));
      let turns = machine.source.kind === "sheet" || machine.source.kind === "crank";
      for (let i = 0; i < k % 5; i += 1) {
        const kind = pick(LINK_KINDS.filter((one) => (ENDS[one][0] === "turns") === turns));
        const link = newLink(kind) as unknown as Record<string, unknown>;
        for (const [key, range] of Object.entries(SPEC_LIMITS[kind])) if (chance() < 0.5) link[key] = between(range as [number, number]);
        for (const [key, list] of Object.entries(SPEC_CHOICES[kind])) link[key] = pick(list as string[]);
        machine.links.push(link as unknown as Link);
        turns = ENDS[kind][1] === "turns";
      }
      machine.work.kind = turns ? "turn" : pick(["push", "lift"]);
      machine.work.torque = pick([0, 0.01, 1, 1000]);
      machine.work.force = pick([0, 1, 1000]);
      for (const [key, range] of Object.entries(FLOW_LIMITS)) if (chance() < 0.4) (machine.flow as unknown as Record<string, unknown>)[key] = between(range);
      machine.flow.source = pick(["tank", "pump", "syringe", "height"]);
      machine.flow.end = pick(["nozzle", "cylinder", "open"]);
      machine.flow.fluid = `plain:${pick(["water", "oil", "glycerine"])}`;
      const clean = cleanMachine(machine)!;
      for (const test of TESTS) {
        checkAnswer(runMachine(clean, test));
        if (k % 5 === 0) for (const change of better(clean, test)) { check(change.text); change.steps?.forEach(check); expect(cleanMachine(change.machine)).not.toBeNull(); }
      }
    }
  }, 120_000);
  it("only suggests what it tested, and what can be typed", () => {
    for (const machine of all) for (const by of [3, 8]) {
      const hard = { ...machine, work: { ...machine.work, torque: machine.work.torque * by, force: machine.work.force * by, kg: machine.work.kg * by }, flow: { ...machine.flow, reach: machine.flow.reach * 1.5, load: machine.flow.load * by, seconds: machine.flow.seconds * by } };
      for (const change of better(hard, "job")) {
        const again = cleanMachine(change.machine)!;
        expect(again.links.length).toBeLessThanOrEqual(16);
        expect({ ...again, links: again.links.map((link) => ({ ...link, id: "" })) }, change.id).toEqual({ ...change.machine, links: change.machine.links.map((link) => ({ ...link, id: "" })) });
        // Round 9 (M9-5): "passes" is a pass when run again. A warning is told as close, where it used to count as doing the job.
        expect(runMachine(again, "job").verdict, `${machine.name} ${change.id}`).toBe(change.passes ? "pass" : change.close ? "warn" : "fail");
      }
    }
  }, 60_000);
});

describe("keeping and sending", () => {
  it("survives a file and a link", () => {
    for (const item of EXAMPLES) {
      const machine = exampleOf(item, item.id);
      expect(fromFile(toFile(machine))).toEqual(machine);
      expect(decodeShare(encodeShare({ v: 1, kind: "machine", machine }))?.payload).toEqual({ v: 1, kind: "machine", machine });
    }
  });
  it("turns rubbish into something safe, or into nothing", () => {
    expect(cleanMachine(null)).toBeNull();
    expect(cleanMachine({ kind: "else" })).toBeNull();
    const odd = cleanMachine({ kind: "moves", links: [{ kind: "gears", z1: 1e9, of: "cheese", id: "<b>" }, { kind: "none" }, 3], source: { kind: "motor", motor: { curve: [["x"]] } }, work: { kg: NaN }, flow: { fluid: "mix" } })!;
    expect(odd.links).toHaveLength(1);
    expect(odd.links[0]).toMatchObject({ z1: 400, of: "pom" });
    expect(odd.source.motor).toBeNull();
    expect(odd.flow.fluid).toBe("plain:water");
    checkAnswer(runMachine(odd, "job"));
  });
  it("hands a motor over once", () => {
    const held = new Map<string, string>();
    const shelf = { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value), removeItem: (key: string) => void held.delete(key) };
    const design = emptyDesign("mine", "round");
    expect(send(shelf, { motor: design })).toBe(true);
    expect(peek(shelf)).toMatchObject({ motor: { name: "mine" } });
    clear(shelf);
    expect(peek(shelf)).toBeNull();
  });
});

describe("the words", () => {
  it("has a name for every part, size and choice", () => {
    const need = (key: string) => expect(words, key).toHaveProperty([key]);
    for (const kind of LINK_KINDS) {
      need(`machine.link.${kind}`);
      need(`machine.link.${kind}.how`);
      const link = newLink(kind);
      for (const key of keysOf(link)) { const { label, hint } = labelOf(kind, key); need(label); if (hint) need(hint); }
      for (const [key, list] of Object.entries(SPEC_CHOICES[kind])) if (key !== "bearing") for (const value of list as string[]) need(choiceOf(kind, key, value));
      check(nameOf({ ...emptyMachine("", "moves"), links: [link, newLink(kind)] }, 0));
    }
    for (const kind of SOURCE_KINDS) { need(`machine.source.${kind}`); need(`machine.source.${kind}.long`); SOURCE_FIELDS[kind].forEach((key) => { need(`machine.s.${key}`); if (SOURCE_HINTS.has(key)) need(`machine.s.${key}.hint`); }); }
    for (const list of Object.values(WORK_FIELDS)) list.forEach((key) => need(`machine.w.${key}`));
    expect(Object.keys(machineEn).length).toBeGreaterThan(400);
  });
});

describe("what a machine is told about itself is so", () => {
  const of = (id: string) => { const item = EXAMPLES.find((one) => one.id === id)!; return exampleOf(item, id); };
  const link = (machine: Machine, kind: LinkKind, specs: object): Machine => ({ ...machine, links: machine.links.map((item) => (item.kind === kind ? { ...item, ...specs } as Link : item)) });
  it("a thread too steep to be turned jams, and never helps along", () => {
    for (const dia of [6, 8]) for (const lead of [20, 60, 100]) {
      const answer = runMachine(link(of("slide"), "screw", { dia, lead, oiled: false }), "job");
      for (const shaft of answer.between) expect(shaft.turns ? shaft.torque : shaft.force).toBeGreaterThan(0);
    }
    const bad = runMachine(link(of("slide"), "screw", { dia: 6, lead: 100, oiled: false }), "job");
    expect(bad.verdict).toBe("fail");
    expect(bad.findings.some((item) => item.id.endsWith("steep"))).toBe(true);
    const worm = runMachine(link(of("winch"), "worm", { starts: 6, module: 10, dia: 3, oiled: false }), "job");
    expect(worm.verdict).toBe("fail");
  });
  it("a spring that sticks while it is tight pushes with all it has", () => {
    const answer = runMachine(link(of("spring"), "lever", { of: "pom", tall: 3.5 }), "jam");
    expect(answer.numbers[0].value.vars?.n).toEqual({ n: expect.closeTo(54, 6), u: "N" });
    expect(answer.verdict).toBe("fail");
  });
  it("the most it can do is something it can do", () => {
    const saw = runMachine(link(of("saw"), "crank", { rod: 15 }), "most");
    expect([saw.verdict, saw.findings.length]).toEqual(["fail", 1]);
    checkAnswer(saw);
    for (const item of EXAMPLES.filter((one) => one.kind === "moves")) for (const hours of [50, 6000]) {
      const machine = exampleOf(item, item.id);
      machine.work.hours = hours;
      const most = runMachine(machine, "most");
      if (most.verdict !== "pass") continue;
      const times = Number(most.numbers[1].value.vars!.n) * 0.98;
      const work = { ...machine.work, torque: machine.work.torque * times, force: machine.work.force * times, kg: machine.work.kg * times };
      expect(runMachine({ ...machine, work }, "job").verdict, `${item.id} ${hours}`).not.toBe("fail");
    }
  });
  it("what cannot be kept up at all is told", () => {
    const slide = of("slide");
    expect(runMachine({ ...slide, source: { ...slide.source, hold: 0 } }, "job").findings.some((item) => item.id.endsWith("hold") && item.level === "warn")).toBe(true);
  });
  it("a hose at the pressure it is safe up to does not fail", () => {
    for (const id of ["sprayer", "arm"]) for (let wall = 1; wall <= 4; wall += 0.1) {
      const answer = runMachine({ ...of(id), flow: { ...of(id).flow, hoseWall: Number(wall.toFixed(1)) } }, "most");
      expect(answer.findings.filter((item) => ["hose", "tank"].includes(item.id) && item.level === "fail"), `${id} ${wall}`).toEqual([]);
    }
  });
});

describe("what a second look found", () => {
  const cart = (extra: Parameters<typeof made>[1] = []) => made({ kind: "sheet", stall: 3, free: 300, hold: 1 },
    [["gears", { z1: 15, z2: 60, module: 1, width: 8, of: "pom" }], ...extra, ["wheel", { dia: 100, kg: 2, grip: "good" }]], { kind: "push", force: 8, speed: 0.3 });
  const used = (answer: Answer, id: string) => answer.findings.find((item) => item.id.endsWith(id))!.used!;
  it("wheels that spin on the spot save the gears", () => {
    const answer = runMachine(cart(), "jam");
    expect([answer.verdict, answer.headline.key]).toEqual(["pass", "machine.jam.slips.wheel"]);
    const end = answer.between[answer.between.length - 1];
    expect(end.turns ? 0 : end.force).toBeCloseTo(13.73, 1);
    checkAnswer(answer);
  });
  it("a clutch keeps the push down before it too", () => {
    const heavy = { dia: 100, kg: 2000 };
    const with1 = made({ kind: "sheet", stall: 3, free: 300, hold: 1 }, [["gears", { z1: 15, z2: 60, module: 1, width: 8, of: "pom" }], ["limiter", { slips: 1 }], ["wheel", heavy]], { kind: "push", force: 8, speed: 0.3 });
    const without = { ...with1, links: with1.links.filter((link) => link.kind !== "limiter") };
    const [saved, bare] = [runMachine(with1, "jam"), runMachine(without, "jam")];
    expect(saved.headline.key).toBe("machine.jam.slips.limiter");
    expect(used(bare, "teeth") / used(saved, "teeth")).toBeGreaterThan(10);
    const after = saved.between[1];
    expect(after.turns && after.torque).toBeCloseTo(1, 6);
  });
  it("never offers a change that quietly lets a load sink, or a size the page does not allow", () => {
    const winch = exampleOf(EXAMPLES[0], "w");
    for (const kg of [40, 60, 90, 150]) for (const change of better({ ...winch, work: { ...winch.work, kg } }, "job")) expect(change.machine.links.some(holdsStill), change.id).toBe(true);
    for (const item of EXAMPLES) for (const test of TESTS) for (const by of [2, 6, 40]) {
      const machine = exampleOf(item, "x");
      const work = { ...machine.work, torque: machine.work.torque * by, force: machine.work.force * by, kg: machine.work.kg * by };
      for (const change of better({ ...machine, work, flow: { ...machine.flow, load: machine.flow.load * by, reach: machine.flow.reach * by } }, test)) {
        expect(cleanMachine(change.machine), `${item.id} ${test} ${change.id}`).toEqual(change.machine);
        const steps = (change.steps ?? []).map((step) => step.key + JSON.stringify([step.vars?.name, step.vars?.what]));
        expect(new Set(steps).size, steps.join(" ")).toBe(steps.length);
        [change.text, ...(change.steps ?? [])].forEach(check);
      }
    }
  });
  it("tells every size that changes along with the one it names, and the number of teeth in the end", () => {
    let told = 0;
    for (const item of EXAMPLES) for (const by of [1, 2, 4, 8]) {
      const from = exampleOf(item, "x");
      const machine = { ...from, work: { ...from.work, torque: from.work.torque * by, force: from.work.force * by, kg: from.work.kg * by }, flow: { ...from.flow, hole: from.flow.hole / by, long: from.flow.long * by } };
      for (const change of better(machine, "job")) {
        const said = JSON.stringify([change.text, ...(change.steps ?? [])]);
        for (const link of change.machine.links) {
          const was = machine.links.find((old) => old.id === link.id);
          if (!was) continue;
          for (const [key, value] of Object.entries(link)) if (typeof value === "number" && key !== "centre" && value !== (was as unknown as Record<string, unknown>)[key]) {
            told += 1;
            expect(said.includes(`${value}`) || said.includes(`${value * 1000}`), `${item.id} ${change.id} ${key} ${value} ${said}`).toBe(true);
          }
        }
        if (machine.kind === "flows" && change.machine.flow.valve !== machine.flow.valve) { told += 1; expect(said, `${item.id} ${change.id}`).toContain(`${change.machine.flow.valve}`); }
      }
    }
    expect(told).toBeGreaterThan(20);
  });
  it("tells exactly what is different on the machine it tried", () => {
    for (const [kind, own] of [["chain", { type: "c25", centre: 200 }], ["belt", { type: "gt2", width: 6, centre: 120 }], ["gears", { module: 1, width: 8, of: "pla" }]] as const) for (const z2 of [20, 40]) for (const rpm of [100, 320]) for (const torque of [0.5, 5]) {
      const from = made({ kind: "sheet", stall: 5, free: 300, hold: 1.5 }, [[kind, { z1: 11, z2, ...own } as object]], { kind: "turn", torque, rpm });
      const was = from.links[0] as Extract<Link, { kind: "belt" }>;
      for (const change of better(from, "job")) {
        const now = change.machine.links.find((link) => link.id === was.id) as typeof was;
        const vars = (key: string) => [change.text, ...(change.steps ?? [])].find((step) => step.key === `machine.change.${key}`)?.vars as Record<string, never> | undefined;
        const both = vars("both") ?? vars("wheels");
        if (both) expect([both.z1, both.z2]).toEqual([now.z1, now.z2]);
        else if (vars("ratio")) expect([was.z1, vars("ratio")!.z]).toEqual([now.z1, now.z2]);
        else if (!vars("teeth")) expect([was.z1, was.z2]).toEqual([now.z1, now.z2]);
        if (now.centre !== was.centre) expect(vars("apart")!.to).toEqual({ n: now.centre, u: "mm" });
      }
    }
  });
  it("tells the most even when nothing is asked yet, and it is the same most", () => {
    for (const id of ["winch", "slide"]) {
      const machine = exampleOf(EXAMPLES.find((item) => item.id === id)!, "x");
      const [asked, blank] = [runMachine(machine, "most"), runMachine({ ...machine, work: { ...machine.work, kg: 0, force: 0, torque: 0 } }, "most")];
      const most = (answer: Answer) => ((answer.numbers[0].value.vars!.n) as { n: number }).n;
      expect(most(blank) / most(asked)).toBeCloseTo(1, 3);
    }
  });
  it("one way of a crank is half a turn", () => {
    const saw = exampleOf(EXAMPLES.find((item) => item.id === "saw")!, "x");
    const answer = runMachine(saw, "job");
    const crank = answer.between[1];
    const time = answer.numbers.find((item) => item.label.key === "machine.num.time")!.value.vars!.n as { n: number };
    expect(crank.turns && 30 / crank.rpm).toBeCloseTo(time.n, 9);
    expect(runMachine(saw, "jam").notes.some((note) => note.key === "machine.note.jamCrank")).toBe(true);
  });
  it("a hose that stops half full is not called empty", () => {
    const machine = flows({ source: "tank", liquid: 900, gas: 100, bar: 0.5, end: "open", hole: 6, long: 300 });
    expect(runMachine(machine, "job").headline.key).toBe("machine.flow.runs.left");
    expect(runMachine({ ...machine, flow: { ...machine.flow, seconds: 3600 } }, "job").headline.key).toBe("machine.flow.ends");
  });
  it("a valve as wide as its hose takes nothing, and a little narrower takes a little", () => {
    const at = (valve: number) => { const machine = flows({ hole: 6, valve, end: "open" }); return flowAt(machine.flow, fluidOf(machine.flow)!, 0); };
    expect(at(5.95) / at(6)).toBeGreaterThan(0.97);
    expect(at(6)).toBeCloseTo(at(0), 12);
    expect(at(2)).toBeLessThan(at(4));
    expect(at(4)).toBeLessThan(at(5.5));
  });
  it("only says that a part fails when it does", () => {
    for (const item of EXAMPLES.filter((one) => one.kind === "moves")) for (const finding of runMachine(exampleOf(item, "x"), "job").findings) {
      const inner = (finding.text.vars?.text as Msg | undefined)?.key ?? "";
      if (["machine.check.sag", "machine.check.nutHot", "machine.check.rub"].includes(inner)) expect(finding.used, inner).toBeGreaterThan(1);
    }
  });
});
