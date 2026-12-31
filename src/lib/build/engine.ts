import type { BuildReply, BuildRequest, Contact } from "./protocol";
import type { ShapeFacts } from "./real";
import type { MeshData } from "./shape";
import { resolveDesign, withFaults } from "./resolve";
import type { Design, Msg } from "./types";

export interface ShapeState {
  id: string;
  key: string;
  mesh: MeshData;
  /** Undefined while something is wrong with the part. The shape is then only for looking at. */
  volume: number | undefined;
  errors: Record<string, Msg>;
  /** What the real shape says of cuts in a tank that the making test cannot follow by itself, by step. */
  opens?: Record<string, boolean>;
  /** What the finished shape says about making it the way the part is made. */
  facts?: ShapeFacts;
}

export interface Shapes {
  design: Design;
  parts: ShapeState[];
  contacts: Contact[] | null;
  ms: number;
}

export interface Engine {
  /** Asks for new shapes. Only the newest request is worked on once the current one ends. */
  build: (design: Design, contacts: boolean) => void;
  /** Every part on show, in place, with one-piece joins made one solid. */
  weld: (design: Design) => Promise<MeshData[]>;
  stop: () => void;
}

/** A part whose size is being retyped keeps the last shape it had, so it does not vanish from view. */
export function keepLastGood(before: Shapes | null, now: Shapes): Shapes {
  const { byId } = resolveDesign(now.design);
  const all = withFaults(resolveDesign(now.design), Object.assign({}, ...now.parts.map((part) => part.errors)));
  return { ...now, parts: now.parts.map((part) => {
    const found = byId.get(part.id);
    if (!found || !Object.keys(all.byId.get(part.id)!.errors).length) return part;
    // A cut that misses leaves the part as it is without it, which shows where the cut has to go.
    if (!Object.keys(found.errors).length) return { ...part, volume: undefined };
    const old = before?.parts.find((item) => item.id === part.id);
    return { ...part, volume: undefined, ...(old?.mesh.triangles.length ? { mesh: old.mesh, key: old.key } : {}) };
  }) };
}

/** Runs the shape builder away from the page, so typing never waits for it. */
export function startEngine(onShapes: (shapes: Shapes) => void, onFault: (detail: string) => void): Engine {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const meshes = new Map<string, MeshData>();
  const welds = new Map<number, { done: (pieces: MeshData[]) => void; failed: (error: Error) => void }>();
  let run = 0;
  let busy: { run: number; design: Design } | null = null;
  let waiting: { design: Design; contacts: boolean } | null = null;

  const send = (design: Design, contacts: boolean) => {
    run += 1;
    busy = { run, design };
    worker.postMessage({ run, design, contacts, have: [...meshes.keys()] } satisfies BuildRequest);
  };
  worker.onmessage = ({ data }: MessageEvent<BuildReply>) => {
    const weld = welds.get(data.run);
    if (weld) {
      welds.delete(data.run);
      if ("welded" in data) weld.done(data.welded);
      else weld.failed(new Error("fault" in data ? data.fault : "weld"));
      return;
    }
    const current = busy;
    busy = null;
    if ("fault" in data) onFault(data.fault);
    else if ("parts" in data && current && data.run === current.run) {
      const parts: ShapeState[] = [];
      for (const { mesh, ...part } of data.parts) {
        if (mesh) meshes.set(part.key, mesh);
        parts.push({ ...part, mesh: meshes.get(part.key)! });
      }
      const live = new Set(parts.map((part) => part.key));
      if (meshes.size > 120) for (const key of [...meshes.keys()]) if (!live.has(key)) meshes.delete(key);
      onShapes({ design: current.design, parts, contacts: data.contacts, ms: data.ms });
    }
    if (waiting) {
      const { design, contacts } = waiting;
      waiting = null;
      send(design, contacts);
    }
  };
  worker.onerror = (event) => {
    event.preventDefault();
    busy = null;
    for (const { failed } of welds.values()) failed(new Error(event.message || "worker"));
    welds.clear();
    onFault(event.message || "worker");
  };
  return {
    build: (design, contacts) => {
      if (busy) waiting = { design, contacts };
      else send(design, contacts);
    },
    weld: (design) => new Promise((done, failed) => {
      run += 1;
      welds.set(run, { done, failed });
      worker.postMessage({ run, design, contacts: false, have: [], weld: true } satisfies BuildRequest);
    }),
    stop: () => worker.terminate(),
  };
}
