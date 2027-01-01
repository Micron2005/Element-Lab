import { beforeAll, expect, it } from "vitest";
import type { Circuit } from "../circuit/types";
import { en, tr } from "../i18n";
import { examples } from "./examples";
import { testProject } from "./run";
import { find, quick, ready, realTools } from "./testing";
import type { ProjectReport, Tools } from "./types";

// Round 16 of the review (docs/BUGS.md: Z16-1, Z16-2 and Z16-13), for whole projects.
const say = (key: string) => tr("en", key as keyof typeof en);
const SLOW = 170_000;
const H = 3_600_000;
let tools: Tools;
beforeAll(async () => { tools = quick(await realTools()); });
/** The soap dispenser without its button: the valve opens by itself. */
const timed = async (loop: string): Promise<ProjectReport> => {
  const soap = examples.soap(say);
  const code = `unsigned long last = 0;\nbool open = false;\nvoid setup() {\n  pinMode(9, OUTPUT);\n}\nvoid loop() {\n  ${loop}\n}\n`;
  const circuit: Circuit = { ...soap.circuit, parts: soap.circuit.parts.filter((part) => part.id !== "k").map((part) => (part.kind === "uno" ? { ...part, code } : part)), wires: soap.circuit.wires.filter((one) => !one.a.startsWith("k.") && !one.b.startsWith("k.")) };
  return testProject(soap.project, soap.design, await ready(circuit), tools);
};
const waits = (shut: number, wide: number) => `if (!open && millis() - last >= ${shut}UL) { open = true; last = millis(); digitalWrite(9, HIGH); }\n  if (open && millis() - last >= ${wide}UL) { open = false; last = millis(); digitalWrite(9, LOW); }`;
const hours = (report: ProjectReport) => (find(report, "power")!.numbers!.find((one) => one.label.key.endsWith(".hours"))!.value.vars!.n as { n: number }).n;

it("Z16-1: shut for 22 hours before it opens for two: the battery lasts until it opens", async () => {
  const day = hours(await timed(waits(22 * H, 2 * H)));
  expect(day).toBeGreaterThan(22);
  expect(day).toBeLessThan(24);
}, SLOW);

it("Z16-2: a program that waits for seven seconds with millis() has not failed to open the valve", async () => {
  const soap = examples.soap(say);
  const links = (await timed(waits(7000, 1000))).sections.flatMap((section) => section.findings).filter((item) => item.id.startsWith("link."));
  expect(soap.project.links.length).toBeGreaterThan(0);
  expect(links.filter((item) => item.level === "fail")).toEqual([]);
  expect(links.some((item) => item.text.key === "project.link.never.later")).toBe(true);
}, SLOW);

it("Z16-13: with the valve never on, no part is named as what warms the box", async () => {
  expect(JSON.stringify(find(await timed("digitalWrite(9, LOW);"), "warmth"))).not.toContain("warm.note.hottest");
}, SLOW);
