import { resolveDesign } from "../build/resolve";
import type { Kernel } from "../build/shape";
import { CannotRun } from "./field";
import { judgeDesign, tryFixes } from "./fixes";
import { askFor, judge } from "./judge";
import type { StrongReply, StrongRequest } from "./protocol";

const port = self as unknown as { onmessage: ((event: MessageEvent<StrongRequest>) => void) | null; postMessage: (reply: StrongReply) => void };

/** The shape builder is only needed to try changes. */
let kernel: Promise<{ k: Kernel; freeAll: () => void }> | null = null;
const shapes = () => (kernel ??= Promise.all([import("manifold-3d"), import("../build/shape")]).then(async ([{ default: Module }, { trackShapes }]) => { const k = await Module(); k.setup(); return { k, freeAll: trackShapes(k) }; }));

async function answer(request: StrongRequest): Promise<StrongReply> {
  const { run, design, part } = request;
  if (request.kind === "judge") {
    const target = resolveDesign(design).byId.get(part);
    const asked = target && askFor(design, target, request.mesh);
    if (!asked) return { run, trouble: "app", detail: "no part" };
    let last = 0;
    return { run, strong: judge(asked, (share) => { if (share > last + 0.02) { last = share; port.postMessage({ run, share }); } }) };
  }
  const { k, freeAll } = await shapes();
  try {
    const report = judgeDesign(k, design, part);
    if (report?.verdict === "fail") tryFixes(k, design, part, report, (fix) => port.postMessage({ run, fix }), freeAll);
  } finally {
    freeAll();
  }
  return { run, done: true };
}

port.onmessage = ({ data }) => {
  answer(data).then(
    (reply) => port.postMessage(reply),
    (error: unknown) => port.postMessage(error instanceof CannotRun ? { run: data.run, trouble: error.why } : { run: data.run, trouble: "app", detail: error instanceof Error ? error.message.slice(0, 160) : String(error) }),
  );
};
