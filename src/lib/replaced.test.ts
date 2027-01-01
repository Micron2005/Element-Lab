import { describe, expect, it } from "vitest";
import * as buildFile from "./build/clean";
import { starter as buildStarter, STARTERS as BUILDS } from "./build/starters";
import * as circuitFile from "./circuit/clean";
import { starter as circuitStarter, STARTERS as CIRCUITS } from "./circuit/starters";
import { EXAMPLES as MACHINES, exampleOf as machineOf } from "./machine/examples";
import * as machineFile from "./machine/store";
import { startOf } from "./motion/doc";
import { EXAMPLES as MOTIONS } from "./motion/examples";
import * as motionFile from "./motion/store";
import { insideOf, replaced } from "./replaced";
import { EXAMPLES as ROBOTS, exampleOf as robotOf } from "./robot/examples";
import * as robotFile from "./robot/store";

const texts: [string, string, (text: string) => unknown][] = [
  ...BUILDS.map((id): [string, string, (text: string) => unknown] => [`build ${id}`, buildFile.toFile(buildStarter(id, (key) => key)), buildFile.fromFile]),
  ...CIRCUITS.map((id): [string, string, (text: string) => unknown] => [`circuit ${id}`, circuitFile.toFile(circuitStarter(id, id)), circuitFile.fromFile]),
  ...ROBOTS.map((id): [string, string, (text: string) => unknown] => [`robot ${id}`, robotFile.toFile(robotOf(id, id)), robotFile.fromFile]),
  ...MACHINES.map((item): [string, string, (text: string) => unknown] => [`machine ${item.id}`, machineFile.toFile(machineOf(item, item.id)), machineFile.fromFile]),
  ...MOTIONS.map((item): [string, string, (text: string) => unknown] => [`motion ${item.id}`, motionFile.toFile(startOf(item.id, item.how, item.job)), motionFile.fromFile]),
];

describe("what a file loses when it is opened", () => {
  it.each(texts)("nothing, when the app made it: %s", (_, text, open) => {
    expect(replaced(insideOf(text), open(text))).toEqual([]);
  });
  it("names every number that another one took the place of", () => {
    const text = machineFile.toFile(machineOf(MACHINES.find((item) => item.kind === "moves")!, "x"));
    const raw = JSON.parse(text);
    raw.machine.source.stall = "strong";
    raw.machine.work.kg = -1e12;
    const broken = JSON.stringify(raw);
    const found = replaced(insideOf(broken), machineFile.fromFile(broken));
    expect(found).toContain("source.stall");
    expect(found.every((path) => path.startsWith("source.") || path.startsWith("work."))).toBe(true);
  });
  it("names the one part that was left out, and not all behind it", () => {
    const raw = { parts: [{ id: "a", n: 1 }, { id: "b", n: 2 }, { id: "c", n: 3 }] };
    expect(replaced(raw, { parts: [raw.parts[0], raw.parts[2]] })).toEqual(["parts.2"]);
    expect(replaced({ job: { rpm: 5 }, name: "x" }, { job: { rpm: 6 }, name: "x" })).toEqual(["job.rpm"]);
  });
  it("names what was not there or empty, and what nobody knows here", () => {
    expect(replaced({ job: { rpm: null } }, { job: { rpm: 5, kg: 2 } })).toEqual(["job.rpm", "job.kg"]);
    expect(replaced({ job: { rpm: 5, colour: "red", more: { x: 1 } } }, { job: { rpm: 5 } })).toEqual(["job.colour", "job.more"]);
    expect(replaced({ kind: "x", at: [null, 2] }, { kind: "x", at: [0, 2, 3], job: { rpm: 5 } })).toEqual(["at.1", "at.3", "job"]);
  });
  it("says nothing of what makes no difference", () => {
    expect(replaced({ kind: "x", off: false, none: null, words: "", list: [], at: [null] }, { kind: "x" })).toEqual([]);
    expect(replaced({ kind: "x" }, { kind: "x", turn: 0, at: ["0", "0", "0"] })).toEqual([]);
    expect(replaced({ kind: "round", round: { out: 5 } }, { kind: "round", round: { out: 5 }, swing: { hole: 16 }, job: { rpm: 5 } })).toEqual(["job"]);
    expect(replaced({ kind: "x", seat: null }, { kind: "x", seat: null, hidden: false, joins: [], text: "" })).toEqual([]);
    expect(replaced({ name: "", parts: [{ id: "a" }] }, { name: "?", parts: [{ id: "a", name: "?" }] })).toEqual([]);
  });
});
