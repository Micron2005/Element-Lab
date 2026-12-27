import type { BuildReply, BuildRequest, Contact } from "./protocol";
import type { MeshData } from "./shape";
import { resolveDesign } from "./resolve";
import type { Design, Msg } from "./types";

export interface ShapeState {
  id: string;
  key: string;
  mesh: MeshData;
  /** Undefined while a size is wrong: the shape shown is then the last good one. */
  volume: number | undefined;
  errors: Record<string, Msg>;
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
  stop: () => void;
}

/** A part whose size is being retyped keeps the last shape it had, so it does not vanish from view. */
export function keepLastGood(before: Shapes | null, now: Shapes): Shapes {
  const { byId } = resolveDesign(now.design);
  return { ...now, parts: now.parts.map((part) => {
    const found = byId.get(part.id);
    if (!found || !Object.keys(found.errors).length) return part;
    const old = before?.parts.find((item) => item.id === part.id);
    return { ...part, volume: undefined, ...(old?.mesh.triangles.length ? { mesh: old.mesh, key: old.key } : {}) };
  }) };
}

/** Runs the shape builder away from the page, so typing never waits for it. */
export function startEngine(onShapes: (shapes: Shapes) => void, onFault: (detail: string) => void): Engine {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const meshes = new Map<string, MeshData>();
  let run = 0;
  let busy: { run: number; design: Design } | null = null;
  let waiting: { design: Design; contacts: boolean } | null = null;

  const send = (design: Design, contacts: boolean) => {
    run += 1;
    busy = { run, design };
    worker.postMessage({ run, design, contacts, have: [...meshes.keys()] } satisfies BuildRequest);
  };
  worker.onmessage = ({ data }: MessageEvent<BuildReply>) => {
    const current = busy;
    busy = null;
    if ("fault" in data) onFault(data.fault);
    else if (current && data.run === current.run) {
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
    onFault(event.message || "worker");
  };
  return {
    build: (design, contacts) => {
      if (busy) waiting = { design, contacts };
      else send(design, contacts);
    },
    stop: () => worker.terminate(),
  };
}
