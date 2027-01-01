import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { wire } from "../circuit/doc";
import { en, es, tr } from "../i18n";
import { examples, EXAMPLES } from "./examples";
import { followCircuit, FOLLOW_S, PRESS } from "./follow";
import { hollowsOf } from "./hollows";
import { BLAMES, DOES_KEYS, LIMIT_KEYS, SECTION_KEYS, VERDICT_KEYS } from "./keys";
import { moversOf } from "./movers";
import { ready } from "./testing";
import { DOES, WAYS } from "./types";
import { typicalOf } from "./weights";

const say = (key: string) => tr("en", key as keyof typeof en);

describe("moversOf", () => {
  it("finds what pushes, pulls or turns, and nothing else", () => {
    const circuit = wire("Kinds", { p: ["nine"], a: ["motor"], b: ["gearmotor"], c: ["servo"], d: ["solenoid"], e: ["stepper"], f: ["led"], g: ["buzzer"], r: ["resistor"] }, [], []);
    expect(moversOf(circuit).map((mover) => [mover.id, mover.kind, mover.motion, mover.unit, mover.most, mover.pulls])).toEqual([
      ["a", "motor", "turns", "N·m", null, false], ["b", "gearmotor", "turns", "N·m", null, false], ["c", "servo", "turns", "N·m", null, false],
      ["d", "solenoid", "pushes", "N", null, true], ["e", "stepper", "turns", "N·m", null, false],
    ]);
  });

  it("knows a mover from the Motors library by what it does, how hard, and what it weighs", () => {
    const [soap, bolt, pump] = [examples.soap(say), examples.bolt(say), examples.pump(say)].map((made) => moversOf(made.circuit));
    expect(soap).toMatchObject([{ id: "m", behaviour: "slides", motion: "pushes", unit: "N", pulls: true, grams: 144 }]);
    expect(bolt).toMatchObject([{ id: "m", behaviour: "travels", motion: "pushes", unit: "N", pulls: false, grams: 15 }]);
    expect(pump).toMatchObject([{ id: "m", behaviour: "steps", motion: "turns", unit: "N·m", pulls: false, grams: 33 }]);
    // The most that can be set against each one, so that a test never asks for more than its model takes.
    for (const [mover] of [soap, bolt, pump]) expect(mover.most!).toBeGreaterThan(0);
  });
});

describe("hollowsOf", () => {
  it("finds the parts electronics can sit in, with the room inside and whether they are shut", () => {
    const { design } = examples.soap(say);
    const housing = design.parts.find((part) => part.name === "Housing")!;
    // 100 x 70 x 45 with walls and a floor of 2 mm, and a lid on it.
    expect(hollowsOf(design).find((hollow) => hollow.id === housing.id)).toEqual({ id: housing.id, name: "Housing", shape: "box", inside: [96, 66, 43], volume: 96 * 66 * 43, skin: 2 * (100 * 70 + 100 * 45 + 70 * 45), closed: true });
    // A lid and a nozzle have no room inside.
    expect(hollowsOf(design).map((hollow) => hollow.name).sort()).toEqual(["Bottle", "Housing"]);
    expect(hollowsOf(examples.pump(say).design).map((hollow) => [hollow.name, hollow.shape, hollow.inside])).toEqual([["Barrel", "tube", [15, 15, 80]]]);
  });
});

describe("what bought parts weigh and how big they are", () => {
  it("says so for a board and a battery, leaves out what is not carried, and admits what it does not know", () => {
    const circuit = wire("Sizes", { u: ["uno"], n: ["nine"], a: ["aa", { cells: "4" }], b: ["bench"], x: ["usb"] }, [], []);
    const of = (id: string) => typicalOf(circuit, circuit.parts.find((part) => part.id === id)!);
    expect(of("u")).toEqual({ grams: 25, outline: { shape: "block", size: [68.6, 53.4, 15] } });
    expect(of("n")).toMatchObject({ grams: 45, outline: { size: [48.5, 26.5, 17.5] } });
    expect(of("a")).toMatchObject({ grams: 4 * 23 + 12 });
    expect([of("b"), of("x")]).toEqual(["outside", "outside"]);
    expect(typicalOf(circuit, { ...circuit.parts[0], kind: "nothing-known" })).toBeNull();
  });
});

describe("followCircuit", () => {
  it("presses each push button once and says what every mover did meanwhile", async () => {
    const { circuit } = examples.soap(say);
    const followed = followCircuit(await ready(circuit));
    expect(followed).toMatchObject({ finished: true, coded: true, drove: true, pressed: PRESS, broke: [] });
    expect(followed.seconds).toBeCloseTo(FOLLOW_S, 6);
    // The program opens the valve once for 400 ms, soon after the button goes down at 0.5 s.
    const track = followed.movers.m;
    expect(track.pulls).toHaveLength(1);
    const [from, to] = track.pulls[0] as [number, number];
    expect(from).toBeGreaterThan(PRESS[0]);
    expect(from).toBeLessThan(PRESS[0] + 0.15);
    expect(to - from).toBeGreaterThan(0.3);
    expect(to - from).toBeLessThan(0.45);
    expect(track).toMatchObject({ on: true, most: { did: 1, pulled: 1 } });
    expect(track.most.push).toBeGreaterThan(track.most.needs);
    // The battery gave current all the time, and one round of the program takes about the 10 ms it waits.
    expect(followed.drawn.xp ?? followed.drawn.p).toBeGreaterThan(0.03);
    expect(followed.watts).toBeGreaterThan(0.3);
    expect(followed.round!).toBeGreaterThan(0.005);
    expect(followed.round!).toBeLessThan(0.5);
  });

  it("holds nothing down in a circuit without a button, and says so", () => {
    const followed = followCircuit(wire("Plain", { p: ["nine"], s: ["switch"], m: ["solenoid"] }, ["p.plus s.1", "s.2 m.1", "m.2 p.minus"], []), 2);
    // A slide switch stays on, so the solenoid is pulled in from the start and never lets go.
    expect(followed).toMatchObject({ pressed: null, coded: false, drove: false, round: null });
    expect(followed.movers.m.pulls).toHaveLength(1);
    expect(followed.movers.m.pulls[0][1]).toBeNull();
  });
});

describe("the words", () => {
  const files = readdirSync(__dirname).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts") && name !== "testing.ts");
  // The page is where the rest of the words are used.
  const page = `${__dirname}/../../components/project`;
  const source = [...files.map((name) => `${__dirname}/${name}`), ...readdirSync(page).filter((name) => /\.tsx?$/.test(name)).map((name) => `${page}/${name}`)].map((path) => readFileSync(path, "utf8")).join("\n");
  const ours = Object.keys(en).filter((key) => key.startsWith("project."));

  it("has every key that the code names, in both languages", () => {
    const named = [...source.matchAll(/"(project\.[A-Za-z0-9.]+)"/g)].map((match) => match[1]);
    expect(named.length).toBeGreaterThan(80);
    for (const key of [...named, ...Object.values(DOES_KEYS), ...Object.values(SECTION_KEYS), ...Object.values(VERDICT_KEYS), ...Object.values(BLAMES), ...LIMIT_KEYS]) {
      expect(en, key).toHaveProperty([key]);
      expect(es, key).toHaveProperty([key]);
    }
  });

  it("has no key that nothing uses", () => {
    // Some keys are put together from a stem and an id: the tests of the two tools, the figures, push and twist.
    const stems = ["project.test.", "project.n.", "project.push.", "project.twist."];
    // The page builds some from an id as well: what a mover does with its explanation, the two pieces, the levels, the examples, where a finding leads, and why saving failed.
    const built = [/^project\.does\.[a-z]+(\.hint)?$/, /^project\.(body|circuit)(\.(none|go|open))?$/, /^project\.gone\.(body|circuit)$/, /^project\.picture\.(body|circuit)Is$/, /^project\.level\.[a-z]+$/, /^project\.example\.[a-z]+(\.copy)?$/, /^project\.open\.[a-z]+$/, /^project\.save\.[a-z]+$/];
    for (const key of ours) expect(source.includes(`"${key}"`) || stems.some((stem) => key.startsWith(stem)) || built.some((shape) => shape.test(key)), key).toBe(true);
    for (const made of ["`project.test.${", "`project.n.${", "`project.${words}.", "`project.does.${", "`project.${what}", "`project.level.${", "`project.example.${", "`project.open.${", "`project.save.${", "`project.picture.${what}Is`"]) expect(source.includes(made), made).toBe(true);
    // And each of those is there for every id it can be built from.
    for (const does of DOES) for (const end of ["", ".hint"]) expect(en, does).toHaveProperty([`project.does.${does}${end}`]);
    for (const what of ["body", "circuit"]) for (const end of ["", ".none", ".go", ".open"]) expect(en, what).toHaveProperty([`project.${what}${end}`]);
    for (const what of ["body", "circuit"]) expect(en, what).toHaveProperty([`project.picture.${what}Is`]);
    for (const level of ["ok", "warn", "fail", "unknown"]) expect(en, level).toHaveProperty([`project.level.${level}`]);
    for (const id of EXAMPLES) expect(en, id).toHaveProperty([`project.example.${id}.copy`]);
    for (const where of ["build", "circuits", "project"]) expect(en, where).toHaveProperty([`project.open.${where}`]);
    for (const how of ["full", "limit", "blocked"]) expect(en, how).toHaveProperty([`project.save.${how}`]);
    for (const way of WAYS) expect(en, way).toHaveProperty([`build.test.way.${way}`]);
  });

  it("names the built test of each tool and each figure", () => {
    for (const id of ["fit", "make", "load", "pressure", "spray", "work", "burn", "battery"]) expect(en).toHaveProperty([`project.test.${id}`]);
    for (const [, id] of source.matchAll(/figure\("([a-z]+)"/g)) expect(en, id).toHaveProperty([`project.n.${id}`]);
    for (const kind of ["push", "twist"]) for (const end of ["ok", "weak", "slips"]) expect(en).toHaveProperty([`project.${kind}.${end}`]);
  });
});
