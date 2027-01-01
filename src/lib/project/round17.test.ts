import { beforeAll, describe, expect, it } from "vitest";
import type { Circuit } from "../circuit/types";
import { en, tr } from "../i18n";
import { examples } from "./examples";
import { testProject } from "./run";
import { find, quick, ready, realTools, wordsOf } from "./testing";
import type { ProjectReport, Tools } from "./types";

/** Round 17 of the review (docs/BUGS.md: Z17-23 and on). Each failed before its fix. */
const say = (key: string) => tr("en", key as keyof typeof en);
let tools: Tools;
beforeAll(async () => { tools = quick(await realTools()); }, 200_000);
const setCode = (circuit: Circuit, code: string): Circuit => ({ ...circuit, parts: circuit.parts.map((part) => (part.kind === "uno" ? { ...part, code } : part)) });

describe("Z17-23: a level in the code too low to move what it drives", () => {
  /** The bolt example, with the actuator driven at this level out of 255 instead of switched full on. */
  async function atLevel(level: number | null): Promise<ProjectReport> {
    const made = examples.bolt(say);
    const was = made.circuit.parts.find((part) => part.kind === "uno")!.code!;
    const circuit = level === null ? made.circuit : setCode(made.circuit, was.replace("digitalWrite(pin, HIGH);", `analogWrite(pin, ${level});`));
    const report = await testProject(made.project, made.design, await ready(circuit), tools);
    expect(wordsOf(report, made.design.unit, circuit).es.join("\n")).not.toMatch(/\{\w+\}/);
    return report;
  }
  it("says the program gives it only part of the power, and blames the code", { timeout: 300_000 }, async () => {
    const report = await atLevel(40);
    const found = find(report, "link.m");
    expect(found?.level).toBe("fail");
    // Not "it has current for only 496 µs at a time", which named the pulse of the level as the time it was switched on.
    expect(found?.text.key).toBe("project.link.briefPulse");
    expect(found?.blame).toBe("code");
    expect(found?.numbers?.some((item) => item.label.key === "project.n.pulse")).toBe(true);
    expect(found?.numbers?.some((item) => item.label.key === "project.n.fedFor")).toBe(false);
  });
  it("switched full on, the same bolt does its job", { timeout: 300_000 }, async () => {
    expect(find(await atLevel(null), "link.m")?.level).toBe("ok");
  });
});
