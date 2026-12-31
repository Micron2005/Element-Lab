/**
 * A whole project: a body from Build and a circuit from Circuits with its program, joined and tested as one thing.
 * This is all a page needs. The engines themselves are in ./tools (directTools), for a worker, so that a page does not load them.
 */
export { DOES, WAYS, msg } from "./types";
export type { Blame, Does, Figure, Finding, Followed, Level, Link, Msg, Opens, Project, ProjectReport, Reading, Section, SectionId, Step, Tools, Track, Way } from "./types";
export { cleanProject, linkOf, newProject, setLink, LIMITS, NEEDS } from "./clean";
export { projects, PROJECT_KEY, PROJECT_OPEN_KEY } from "./store";
export { moverOf, moversOf, type Mover } from "./movers";
export { hollowsOf, type Hollow } from "./hollows";
export { testProject, ROOM_SHARE, ROOM_C, SCREW_KEEPS, SKIN_W, type Options } from "./run";
export { followCircuit, FOLLOW_S, FOLLOW_MOST_S, PRESS } from "./follow";
export { examples, EXAMPLES, type ExampleId, type Made } from "./examples";
export { makeSay, messagesOf } from "./format";
export { BLAMES, DOES_KEYS, LIMIT_KEYS, SECTION_KEYS, VERDICT_KEYS } from "./keys";
export { APP_BUILD } from "./build";
export { cleanKept, cleanReport, dropReport, loadReport, saveReport, stampOf, written, KEPT_REPORTS, REPORT_KEY, type KeptReport } from "./kept";
