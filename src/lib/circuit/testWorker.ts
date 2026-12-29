import { programs } from "../code/brains";
import { findFixes } from "./fix";
import type { TestAsk, TestReply } from "./live";
import { runTest } from "./tests";

const port = self as unknown as { onmessage: ((event: MessageEvent<TestAsk>) => void) | null; postMessage: (reply: TestReply) => void };
port.onmessage = ({ data: { run, circuit, test, programs: made } }) => {
  programs.clear();
  for (const [code, program] of made) programs.set(code, program);
  const report = runTest(circuit, test);
  port.postMessage({ run, report });
  let found: ReturnType<typeof findFixes> = { fixes: [], ranOut: false };
  try {
    // Trying everything can take a while, so what helps is shown as soon as it is found.
    found = findFixes(circuit, test, report, undefined, (fixes) => port.postMessage({ run, fixes, ranOut: false, looking: true }));
  } catch (error) {
    console.error(error);
  }
  port.postMessage({ run, ...found });
};
