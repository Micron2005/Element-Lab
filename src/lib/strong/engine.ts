import type { Fix } from "../build/fix";
import { stockOf } from "../build/mixes";
import type { ResolvedPart } from "../build/resolve";
import type { MeshData } from "../build/shape";
import type { Design } from "../build/types";
import type { StrongReply, StrongRequest } from "./protocol";
import type { Solved } from "./report";

/** Everything that changes what the solver would answer. How heavy the load is, the margin and the sag allowed change nothing, unless the part is rubbery. */
export function strongKey(design: Design, target: ResolvedPart, shape: string): string {
  const { part } = target;
  const { kg, turn, staysOn, held, where, way = "bottom", heldAt, whereAt } = design.tests.load;
  const stock = stockOf(design, part);
  return JSON.stringify([
    shape, target.id, target.pose.r, stock && [stock.known, stock.family, stock.density, stock.longTerm, stock.grade], part.making, part.up, part.grain, part.making === "printed" && part.hollowInfill ? [part.infill, part.walls] : 0,
    staysOn, held, where, way, held === "picked" ? heldAt : 0, where === "picked" ? whereAt : 0, stock?.known === "tpu" ? [kg, turn] : 0,
  ]);
}

export interface StrongEngine {
  /** Works this out unless it is known already. Whatever was still being worked on is dropped. */
  judge: (key: string, design: Design, part: string, mesh: MeshData) => void;
  /** Looks for changes that pass. */
  fixes: (key: string, design: Design, part: string) => void;
  stop: () => void;
}
export interface Told {
  solved: (key: string, solved: Solved) => void;
  share: (key: string, share: number) => void;
  fix: (key: string, fix: Fix) => void;
  /** Nothing more is being tried. */
  done: (key: string) => void;
}

/** Runs the solver away from the page. A sum cannot be stopped half way, so when something newer is wanted the whole helper is replaced. */
export function startStrong(told: Told): StrongEngine {
  let worker: Worker | null = null;
  let busy: { run: number; key: string; kind: StrongRequest["kind"] } | null = null;
  let run = 0;
  const fresh = (): Worker => {
    worker?.terminate();
    const made = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    made.onmessage = ({ data }: MessageEvent<StrongReply>) => {
      if (!busy || data.run !== busy.run) return;
      const { key, kind } = busy;
      if ("share" in data) return told.share(key, data.share);
      if ("fix" in data) return told.fix(key, data.fix);
      busy = null;
      if ("strong" in data) told.solved(key, data.strong);
      else if ("trouble" in data && kind === "judge") told.solved(key, { trouble: data.trouble, detail: data.detail });
      else told.done(key);
    };
    made.onerror = (event) => {
      event.preventDefault();
      const was = busy;
      busy = null;
      worker = null;
      if (was?.kind === "judge") told.solved(was.key, { trouble: "app", detail: event.message || "worker" });
      else if (was) told.done(was.key);
    };
    worker = made;
    return made;
  };
  const send = (key: string, request: { kind: "judge"; design: Design; part: string; mesh: MeshData } | { kind: "fixes"; design: Design; part: string }) => {
    if (busy?.key === key && busy.kind === request.kind) return;
    const use = busy || !worker ? fresh() : worker;
    run += 1;
    busy = { run, key, kind: request.kind };
    use.postMessage({ run, ...request } satisfies StrongRequest);
  };
  return {
    judge: (key, design, part, mesh) => send(key, { kind: "judge", design, part, mesh }),
    fixes: (key, design, part) => send(key, { kind: "fixes", design, part }),
    stop: () => { worker?.terminate(); worker = null; busy = null; },
  };
}
