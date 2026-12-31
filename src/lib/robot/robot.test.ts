import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { programs } from "../code/brains";
import { build } from "../code/testing";
import { en } from "../i18n/en";
import { es } from "../i18n/es";
import { check } from "../python/check";
import { makePart } from "../circuit/doc";
import type { Shaft } from "../circuit/engine";
import { Arm } from "./arm";
import { ideas } from "./better";
import { cleanRobot, emptyJoint, emptyRobot, emptyThing, emptyWheel, oval, withCircuit } from "./doc";
import { Drive, pressOn } from "./drive";
import { EXAMPLES, exampleOf } from "./examples";
import { sensorsOf } from "./parts";
import { missing, progress, ranOf, reportOf } from "./report";
import { trip } from "./sim";
import { fromFile, toFile } from "./store";
import { KINDS, ROLLERS, SEES, WAYS, type Robot } from "./types";
import { DEG, isLoop, lineLong, onLine, rayTo, wallsOf } from "./world";

async function load(robot: Robot) {
  for (const part of robot.circuit!.parts) if (part.code !== undefined) {
    const made = part.kind === "uno" ? await build(part.code) : check(part.code);
    if (!made.program) throw new Error(JSON.stringify(made.mistakes));
    programs.set(part.code, made.program);
  }
  return robot;
}
const run = (robot: Robot) => { const out = trip(robot); return { out, report: reportOf(robot, out), progress: progress(robot, out) }; };
const words = (key: string) => { expect(en).toHaveProperty([key]); expect(es).toHaveProperty([key]); };

describe("robots that work", () => {
  it.each(EXAMPLES)("%s does its job", async (id) => {
    const robot = await load(exampleOf(id, id));
    expect(missing(robot)).toBeNull();
    const { out, report } = run(robot);
    expect([report.headline.key, report.verdict, out.fault]).toEqual([expect.stringMatching(/^robot\.pass\./), "pass", ""]);
    expect(out.frames.length).toBeGreaterThan(20);
    for (const item of [report.headline, ...report.findings.map((one) => one.text), ...report.notes, ...report.numbers.map((one) => one.label)]) words(item.key);
    // What is saved, sent and opened again is the same robot.
    expect(cleanRobot(JSON.parse(JSON.stringify(robot)))).toEqual(robot);
    expect(fromFile(toFile(robot))).toEqual(robot);
  }, 90_000);
});

it("a robot joins the Wi-Fi of a router and then drives", async () => {
  const plain = exampleOf("ramp", "x");
  const circuit = plain.circuit!;
  const joins = `import network\nwlan = network.WLAN(network.STA_IF)\nwlan.active(True)\nwlan.connect("Home", "sunflower7")\nwhile not wlan.isconnected():\n    sleep_ms(100)\nprint(wlan.ifconfig()[0])\n`;
  const robot = await load({ ...plain, circuit: { ...circuit, parts: [...circuit.parts.map((part) => (part.code ? { ...part, options: { ...part.options, radio: "yes" }, code: part.code.replace("\ndrive(100, 100)", `\n${joins}drive(100, 100)`) } : part)), makePart("router")] } });
  const { out, report } = run(robot);
  expect(out.said.map((item) => item.text).join("")).toContain("192.168.1.20");
  expect(report.verdict).toBe("pass");
}, 90_000);

describe("robots that fail say why, and a change that is offered helps", () => {
  const ramp = async (change: (robot: Robot) => Robot) => change(await load(exampleOf("ramp", "ramp")));
  const fixes = (robot: Robot, wanted: string) => {
    const { report } = run(robot);
    const list = ideas(robot, report);
    for (const idea of list) words(idea.text.key);
    const idea = list.find((item) => item.id.startsWith(wanted));
    expect(idea, list.map((item) => item.id).join()).toBeDefined();
    expect(run(idea!.robot).report.verdict).toBe("pass");
    return report;
  };
  it("a motor joined the wrong way round", async () => {
    const robot = await ramp((now) => ({ ...now, wheels: now.wheels.map((wheel) => (wheel.motor === "l" ? { ...wheel, flip: true } : wheel)) }));
    const report = fixes(robot, `flip:${robot.wheels[0].id}`);
    expect([report.headline.key, report.where]).toEqual(["robot.fail.spins", "body"]);
  }, 60_000);
  it("both motors the wrong way round", async () => {
    const robot = await ramp((now) => ({ ...now, world: { ...now.world, start: { ...now.world.start, x: 1 }, things: [] }, wheels: now.wheels.map((wheel) => ({ ...wheel, flip: Boolean(wheel.motor) })) }));
    expect(fixes(robot, "flipAll").headline.key).toBe("robot.fail.back");
  }, 60_000);
  it("too heavy for its motors", async () => {
    const { report } = run(await ramp((now) => ({ ...now, body: { ...now.body, grams: 12000 } })));
    expect([report.verdict, report.where]).toEqual(["fail", "body"]);
    // "heavySheet" is "too heavy for its motors" with the figures: what a wheel is asked for beside what its motor's data sheet gives.
    expect(["robot.fail.heavySheet", "robot.fail.heavy", "robot.fail.crawl", "robot.fail.slips"]).toContain(report.headline.key);
  }, 60_000);
  it("weight behind the wheels", async () => {
    const robot = await ramp((now) => ({ ...now, body: { ...now.body, ahead: -70 } }));
    expect(fixes(robot, "ahead").headline.key).toBe("robot.fail.falls");
  }, 60_000);
  it("an open switch is the circuit's fault", async () => {
    const { report } = run(await ramp((now) => ({ ...now, circuit: { ...now.circuit!, parts: now.circuit!.parts.map((part) => (part.kind === "switch" ? { ...part, options: { ...part.options, closed: "no" } } : part)) } })));
    expect([report.headline.key, report.where]).toEqual(["robot.fail.idle", "circuit"]);
  }, 60_000);
  it("a line follower that does not look is the code's fault", async () => {
    const robot = exampleOf("line", "line");
    const { report } = run(await load({ ...robot, circuit: { ...robot.circuit!, parts: robot.circuit!.parts.map((part) => (part.code ? { ...part, code: part.code.replace("int turn = error / 3", "int turn = 0") } : part)) }, job: { ...robot.job, seconds: 5 } }));
    expect([report.headline.key, report.where]).toEqual(["robot.fail.lost", "code"]);
  }, 60_000);
  it("too much for the arm", async () => {
    const robot = await load(exampleOf("arm", "arm"));
    const { report } = run({ ...robot, load: 400 });
    expect([report.headline.key, report.where]).toEqual(["robot.fail.weak", "body"]);
    expect(report.findings.some((item) => item.text.key === "robot.find.loadOver")).toBe(true);
  }, 60_000);
  it("a place the arm cannot reach is the body's fault, and a longer piece is offered", async () => {
    const arm = await load(exampleOf("arm", "arm"));
    const short = { ...arm, joints: arm.joints.map((joint) => ({ ...joint, long: joint.long * 0.6 })) };
    const { report } = run(short);
    expect([report.headline.key, report.where]).toEqual(["robot.fail.reach", "body"]);
    expect(report.findings.some((item) => item.text.key === "robot.find.reach")).toBe(true);
    expect(ideas(short, report).some((idea) => idea.text.key === "robot.idea.long")).toBe(true);
  }, 60_000);
  it("a flat battery is found even when both motors are the wrong way round too", async () => {
    const robot = await ramp((now) => ({ ...now, world: { ...now.world, start: { ...now.world.start, x: 1 }, things: [] }, wheels: now.wheels.map((wheel) => ({ ...wheel, flip: Boolean(wheel.motor) })), circuit: { ...now.circuit!, parts: now.circuit!.parts.map((part) => (part.values?.charge !== undefined ? { ...part, values: { ...part.values, charge: 5 } } : part)) } }));
    const { report } = ranOf(robot, trip(robot), trip);
    expect(report.verdict).toBe("fail");
    expect(report.where).not.toBe("code");
  }, 60_000);
  it("knows what is missing before it starts", () => {
    const robot = exampleOf("ramp", "ramp");
    expect(missing({ ...robot, circuit: null })).toBe("circuit");
    expect(missing({ ...robot, wheels: robot.wheels.map((wheel) => ({ ...wheel, motor: "" })) })).toBe("motor");
    expect(missing({ ...robot, job: { ...robot.job, spots: [] } })).toBe("spots");
    expect(missing({ ...robot, job: { ...robot.job, kind: "line" } })).toBe("line");
    expect(missing({ ...robot, world: { ...robot.world, start: { x: 0, y: 1, turn: 0 } } })).toBe("place");
    expect(missing({ ...robot, circuit: { ...robot.circuit!, parts: robot.circuit!.parts.map((part) => (part.code ? { ...part, code: " " } : part)) } })).toBe("code");
    for (const key of ["circuit", "motor", "spots", "line", "place", "code", "mistake"]) words(`robot.missing.${key}`);
  });
});

describe("the body obeys the sums from a physics book", () => {
  const cart = (change: Partial<Robot["world"]> = {}): Robot => { const robot = emptyRobot("", "wheels"); return { ...robot, wheels: [[60, 60], [60, -60], [-60, 60], [-60, -60]].map(([x, y]) => emptyWheel({ x, y, size: 40 })), world: { ...robot.world, long: 40, wide: 10, start: { x: 20, y: 5, turn: 0 }, ...change } }; };
  const free = (robot: Robot) => new Drive(robot, robot.wheels.map((wheel) => ({ wheel, zero: 0, middle: 0 })));
  it("rolls out over v²/2gc", () => {
    const drive = free(cart());
    drive.vx = 1;
    for (const item of drive.live) item.spin = 1 / item.radius;
    for (let k = 0; k < 8000; k += 1) drive.step(1e-3);
    // The wheels carry a little too, so it goes a bit further than a block would.
    expect(drive.x - 20).toBeGreaterThan(1 / (2 * 9.81 * 0.015));
    expect(drive.x - 20).toBeLessThan(1.15 / (2 * 9.81 * 0.015));
    expect(Math.abs(drive.vx)).toBeLessThan(1e-3);
  });
  it("rolls down a slope with g·(sin − c·cos)", () => {
    const drive = free(cart({ things: [emptyThing("ramp", { x: 20, y: 5, long: 40, wide: 10, much: 10, turn: 180 })] }));
    for (let k = 0; k < 1000; k += 1) drive.step(1e-3);
    const wanted = 9.81 * (Math.sin(10 * DEG) - 0.015 * Math.cos(10 * DEG));
    expect(drive.vx).toBeGreaterThan(0.85 * wanted);
    expect(drive.vx).toBeLessThan(wanted);
  });
  it("does not slide sideways on a slope that rubber can hold", () => {
    const drive = free(cart({ things: [emptyThing("ramp", { x: 20, y: 5, long: 40, wide: 10, much: 20, turn: 90 })] }));
    for (let k = 0; k < 1000; k += 1) drive.step(1e-3);
    expect(Math.abs(drive.y - 5)).toBeLessThan(0.002);
  });
  it("spreads the weight as the lever rule says", () => {
    const press = pressOn([{ x: 0.1, y: 0.1 }, { x: 0.1, y: -0.1 }, { x: -0.1, y: 0 }], 1, 0.05, 0)!;
    expect(press[0] + press[1]).toBeCloseTo(9.81 * 0.75, 6);
    expect(press[2]).toBeCloseTo(9.81 * 0.25, 6);
    expect(pressOn([{ x: 0.1, y: 0.1 }, { x: 0.1, y: -0.1 }, { x: -0.1, y: 0 }], 1, 0.15, 0)).toBeNull();
  });
  it("stops at a wall and never goes through it", () => {
    const drive = free(cart());
    drive.x = 39.5;
    drive.vx = 3;
    for (const item of drive.live) item.spin = 3 / item.radius;
    for (let k = 0; k < 1000; k += 1) { drive.step(1e-3); expect(drive.x).toBeLessThan(40 - 0.09 + 0.004); }
  });
  it("an arm that hangs loose swings like a rod", () => {
    const robot: Robot = { ...emptyRobot("", "arm"), load: 0, joints: [emptyJoint({ long: 300, grams: 100, rest: -85, low: -360, high: 360 })] };
    const arm = new Arm(robot, [{ joint: robot.joints[0], zero: 0 }]);
    const cross: number[] = [];
    let was = arm.live[0].at;
    for (let k = 1; k < 4000; k += 1) { arm.step(5e-4); const now = arm.live[0].at; if ((was + Math.PI / 2) * (now + Math.PI / 2) < 0) cross.push(k * 5e-4); was = now; }
    expect(2 * (cross[1] - cross[0])).toBeCloseTo(2 * Math.PI * Math.sqrt((2 * 0.3) / (3 * 9.81)), 2);
  });
  it("needs mass × g × distance to hold a load out", () => {
    const robot: Robot = { ...emptyRobot("", "arm"), load: 50, joints: [emptyJoint({ long: 200, grams: 40, rest: 0 })] };
    const shaft: Shaft = { speed: 0, at: 0, inertia: 1e3, keeps: 1 };
    const arm = new Arm(robot, [{ joint: robot.joints[0], shaft, zero: 0 }]);
    arm.step(1e-3);
    expect(arm.live[0].needs).toBeCloseTo(9.81 * (0.05 * 0.2 + 0.04 * 0.1), 6);
    const flat = new Arm({ ...robot, flat: true }, [{ joint: robot.joints[0], shaft: { ...shaft }, zero: 0 }]);
    flat.step(1e-3);
    expect(flat.live[0].needs).toBeCloseTo(0, 9);
  });
  it("measures walls and lines", () => {
    const { world } = cart({ things: [emptyThing("wall", { x: 25, y: 5, long: 1, wide: 1 })] });
    expect(rayTo(wallsOf(world), 20, 5, 0)).toBeCloseTo(4.5, 9);
    expect(rayTo(wallsOf(world), 20, 5, Math.PI)).toBeCloseTo(20, 9);
    const line = oval(5, 5, 4, 2);
    expect(isLoop(line)).toBe(true);
    expect(lineLong(line)).toBeCloseTo(4 + 2 * Math.PI, 1);
    expect(onLine([[0, 0], [2, 0]], 1, 0.5)).toEqual({ off: 0.5, along: 1 });
  });
});

describe("the document", () => {
  it("gives every motor a wheel and every sensor a place", () => {
    const from = exampleOf("line", "line").circuit!;
    const robot = withCircuit(emptyRobot("x", "wheels"), from);
    expect(robot.wheels.map((wheel) => wheel.motor)).toEqual(["l", "r", ""]);
    expect(robot.eyes.map((eye) => eye.part)).toEqual(sensorsOf(from).map((part) => part.id));
    // Another circuit takes away what it does not have.
    expect(withCircuit(robot, { ...from, parts: [], wires: [] }).wheels.every((wheel) => !wheel.motor)).toBe(true);
    expect(withCircuit(emptyRobot("x", "arm"), exampleOf("arm", "arm").circuit).joints.map((joint) => joint.motor)).toEqual(["s1", "s2"]);
  });
  it("makes anything safe, or refuses it", () => {
    for (const bad of [null, 1, "x", [], {}, { v: 2, kind: "arm" }, { v: 1, kind: "fish" }]) expect(cleanRobot(bad)).toBeNull();
    const odd = cleanRobot({ v: 1, kind: "wheels", name: 5, body: { grams: -4, long: 1e9 }, wheels: [{ x: "a", size: NaN, motor: "ghost" }], eyes: [{ part: "ghost" }], world: { long: 0, things: [{ kind: "bomb", x: 1e9 }], line: [["a", 1], [1, 2, 3]], floor: "lava" }, job: { kind: "fly", spots: "no", seconds: 1e9 } })!;
    expect(cleanRobot(JSON.parse(JSON.stringify(odd)))).toEqual(odd);
    expect([odd.body.grams, odd.wheels[0].motor, odd.eyes, odd.world.floor, odd.job.seconds]).toEqual([1, "", [], "hard", 60]);
  });
});

it("every message the robot pages use has words in both languages", () => {
  const files = ["src/lib/robot", "src/components/robot"].flatMap((folder) => readdirSync(folder).filter((name) => /\.tsx?$/.test(name) && !name.includes(".test.")).map((name) => readFileSync(`${folder}/${name}`, "utf8")));
  const used = new Set(files.flatMap((text) => [...text.matchAll(/["'`](robot\.[\w.]+\w)["'`]/g)].map((match) => match[1])).filter((key) => key !== "robot.eye" && !/^robot\.(css|json)$/.test(key)));
  expect(used.size).toBeGreaterThan(120);
  for (const key of used) words(key);
  const grouped: Record<string, string[]> = {
    "robot.fail.": ["broke", "fault", "absent", "dips", "crash", "bad", "falls", "tips", "idle", "idleNoCode", "heavy", "weak", "one", "spins", "back", "slips", "lost", "hit", "still", "some", "near", "slow", "stops", "circles", "cramped", "quits"],
    "robot.number.": ["time", "went", "speed", "watts"], "robot.pass.": ["roam", "arm", "spots", "line"], "robot.where.": ["body", "code", "circuit", "limit", "fault"],
    "robot.sees.": [...SEES], "robot.floor.": ["hard", "carpet", "wet", "sand"], "robot.line.": ["none", "oval", "straight", "snake", "own"], "robot.job.": ["spots", "line", "roam", "stay", "carry"],
    "robot.thing.": ["wall.n", "ramp.n", "lamp.n", "step.n", "wall.add", "ramp.add", "lamp.add", "step.add"], "robot.group.": ["circuit", "body", "wheels", "legs", "props", "hand", "eyes", "joints", "room", "job"].flatMap((id) => [id, `${id}.about`]),
    "robot.example.": EXAMPLES.flatMap((id) => [id, `${id}.copy`]), "robot.start.": KINDS.flatMap((id) => [id, `${id}.copy`]), "robot.note.": [...KINDS], "robot.view.": ["room", "arm", "side"],
    "robot.rollers.": [...ROLLERS], "robot.way.": [...WAYS], "robot.spin.": ["left", "right"], "robot.kind.": ["wheel", "track", "ball"], "robot.missing.": ["circuit", "motor", "hand", "twoSpots", "held", "spots", "line", "place", "outside", "offLine", "code", "mistake"],
  };
  for (const [start, ends] of Object.entries(grouped)) for (const end of ends) words(start + end);
  // The names of the fields.
  const panel = readFileSync("src/components/robot/Panels.tsx", "utf8");
  for (const [text, word] of panel.matchAll(/<Size word="(\w+)"[^/]*?\/>/g)) { words(`robot.f.${word}`); if (/ hint /.test(text)) words(`robot.f.${word}.hint`); }
});
