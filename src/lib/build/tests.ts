import { testFit } from "./fit";
import { testLoad } from "./load";
import { testMaking } from "./making";
import { testPressure } from "./pressure";
import type { Contact } from "./protocol";
import type { ShapeFacts } from "./real";
import { resolveDesign, type Resolved } from "./resolve";
import { testSpray } from "./spray";
import type { Asked } from "../strong/judge";
import type { Solved } from "../strong/report";
import { msg, type Design, type TestId, type TestReport } from "./types";

/** Runs one test. An error in the app's own code becomes a report that says so. */
/** `opens` is what the real shapes say of cuts in a tank that the making test cannot follow by itself. */
/** `facts` is what the finished shape of each part says, by part: without it the making test looks at the sizes of the steps only, and says so. */
export function runTest(design: Design, id: TestId, contacts: Contact[] | null = null, resolved: Resolved = resolveDesign(design), solved?: Solved, asked?: Asked | null, opens?: Readonly<Record<string, boolean>>, facts?: Readonly<Record<string, ShapeFacts>>): TestReport {
  try {
    switch (id) {
      case "load": return testLoad(design, resolved, solved, asked, facts);
      case "fit": return testFit(design, resolved, contacts);
      case "make": return testMaking(design, resolved, opens, facts);
      case "pressure": return testPressure(design, resolved);
      case "spray": return testSpray(design, resolved);
    }
  } catch (error) {
    const text = msg("build.fault.app", { detail: error instanceof Error ? error.message.slice(0, 160) : "?" });
    return { verdict: "unknown", blame: "fault", headline: text, findings: [], notes: [], numbers: [] };
  }
}
