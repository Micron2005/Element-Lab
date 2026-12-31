import type { Blame, Does, ProjectReport, SectionId } from "./types";

/** The keys of the words a page shows around a report. Every text of a report itself comes as a message with its own key. */
export const DOES_KEYS: Record<Does, string> = { free: "project.does.free", push: "project.does.push", twist: "project.does.twist", squeeze: "project.does.squeeze", valve: "project.does.valve" };
export const SECTION_KEYS: Record<SectionId, string> = { body: "project.section.body", circuit: "project.section.circuit", together: "project.section.together" };
export const VERDICT_KEYS: Record<ProjectReport["verdict"], string> = { pass: "project.verdict.pass", fail: "project.verdict.fail", unknown: "project.verdict.unknown" };
export const BLAMES: Record<Blame, string> = { body: "project.blame.body", circuit: "project.blame.circuit", code: "project.blame.code", joined: "project.blame.joined", limit: "project.blame.limit", fault: "project.blame.fault" };
/** What the test does not look at, for the page to say under every report. */
export const LIMIT_KEYS = ["project.limit.one", "project.limit.steady", "project.limit.rub", "project.limit.ideal", "project.limit.hose", "project.limit.typical", "project.limit.warm", "project.limit.room", "project.limit.seen", "project.limit.built"] as const;
/** The examples a page offers, by their ids. The examples themselves are in ./examples, which a page loads only when one is asked for. */
export const EXAMPLE_IDS = ["soap", "bolt", "pump"] as const;
export type ExampleId = (typeof EXAMPLE_IDS)[number];
