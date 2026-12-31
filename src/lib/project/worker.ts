import Module from "manifold-3d";
import { programs } from "../code/brains";
import type { ProjectAsk, ProjectReply } from "./live";
import { testProject } from "./run";
import { directTools } from "./tools";

/** One whole test of a project, with the real engines, away from the page. */
const port = self as unknown as { onmessage: ((event: MessageEvent<ProjectAsk>) => void) | null; postMessage: (reply: ProjectReply) => void };
const ready = Module().then((m) => {
  m.setup();
  return directTools(m);
});

port.onmessage = ({ data: { run, project, body, circuit, programs: made, broken } }) => {
  void (async () => {
    try {
      const tools = await ready;
      programs.clear();
      for (const [code, program] of made) programs.set(code, program);
      const report = await testProject(project, body, circuit, { ...tools, tell: (step) => port.postMessage({ run, step }) }, { broken });
      port.postMessage({ run, report });
    } catch (error) {
      // The test itself turns what goes wrong into findings. This is for the engines not starting at all.
      port.postMessage({ run, fault: error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200) });
    }
  })();
};
