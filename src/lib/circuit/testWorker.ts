import { findFixes } from "./fix";
import type { TestAsk, TestReply } from "./live";
import { runTest } from "./tests";

const port = self as unknown as { onmessage: ((event: MessageEvent<TestAsk>) => void) | null; postMessage: (reply: TestReply) => void };
port.onmessage = ({ data: { run, circuit, test } }) => {
  const report = runTest(circuit, test);
  port.postMessage({ run, report });
  let found: ReturnType<typeof findFixes> = { fixes: [], ranOut: false };
  try {
    found = findFixes(circuit, test, report);
  } catch (error) {
    console.error(error);
  }
  port.postMessage({ run, ...found });
};
