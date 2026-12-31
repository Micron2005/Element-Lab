import { useCallback, useEffect, useRef, useState } from "react";
import type { Design } from "@/lib/build/types";
import { runsCode } from "@/lib/circuit/graph";
import type { Programs } from "@/lib/circuit/live";
import type { Circuit } from "@/lib/circuit/types";
import { langOf } from "@/lib/code/boards";
import { startCompiler, type Compiler } from "@/lib/code/compiler";
import type { Program } from "@/lib/code/program";
import { startProjectTester, type ProjectTester } from "@/lib/project/live";
import type { Project, ProjectReport, Step } from "@/lib/project/types";

/** What was tested, kept with the answer: the words of a report name parts of the circuit and use the unit of the body as they were then. */
export interface Tested {
  report: ProjectReport;
  body: Design | null;
  circuit: Circuit | null;
  /** Everything the answer depends on, as text. Another text now means the answer is about how it was. */
  stamp: string;
  n: number;
}
export type Running =
  | { at: "idle" }
  /** The programs are being built, before the engines start. */
  | { at: "code" }
  | { at: "test"; step: Step | null }
  | { at: "stopped" }
  | { at: "fault"; why: string };

export interface ProjectTest {
  running: Running;
  busy: boolean;
  tested: Tested | null;
  start: (project: Project, body: Design | null, circuit: Circuit | null, stamp: string) => void;
  stop: () => void;
  /** Another project: its answer is not this one's. */
  forget: () => void;
}

/** Builds the programs of the circuit and then runs the whole test in a worker, so the page stays alive and the test can be stopped. */
export function useProjectTest(): ProjectTest {
  const [running, setRunning] = useState<Running>({ at: "idle" });
  const [tested, setTested] = useState<Tested | null>(null);
  const tester = useRef<ProjectTester | null>(null);
  const compiler = useRef<Compiler | null>(null);
  const asked = useRef<{ n: number; body: Design | null; circuit: Circuit | null; stamp: string } | null>(null);
  const count = useRef(0);

  const end = useCallback(() => {
    asked.current = null;
    compiler.current?.stop();
    tester.current?.stop();
  }, []);
  // Going to another tool hides this page: a test that nobody waits for is given up, and so are the threads.
  useEffect(() => () => {
    if (asked.current) setRunning({ at: "stopped" });
    end();
    compiler.current = null;
    tester.current = null;
  }, [end]);

  const start = useCallback((project: Project, body: Design | null, circuit: Circuit | null, stamp: string) => {
    end();
    count.current += 1;
    const mine = { n: count.current, body, circuit, stamp };
    asked.current = mine;
    const still = () => asked.current === mine;
    setRunning({ at: "code" });
    void (async () => {
      const programs = new Map<string, Program>();
      const broken: string[] = [];
      for (const part of circuit?.parts.filter(runsCode) ?? []) {
        const code = part.code ?? "";
        if (!code.trim() || programs.has(code)) continue;
        // A board that runs Python reads the code itself, so only the Uno needs the compiler.
        const made = langOf(part.kind) === "python" ? (await import("@/lib/python/check")).check(code) : await (compiler.current ??= startCompiler(() => undefined)).compile(code);
        if (!still()) return;
        if (made?.program) programs.set(code, made.program);
        else broken.push(part.id);
      }
      // The same code on a second board is broken there too.
      for (const part of circuit?.parts.filter(runsCode) ?? []) if (part.code?.trim() && !programs.has(part.code) && !broken.includes(part.id)) broken.push(part.id);
      if (!still()) return;
      setRunning({ at: "test", step: null });
      tester.current ??= startProjectTester({
        step: (step) => { if (asked.current) setRunning({ at: "test", step }); },
        report: (report) => {
          const was = asked.current;
          if (!was) return;
          asked.current = null;
          setTested({ report, body: was.body, circuit: was.circuit, stamp: was.stamp, n: was.n });
          setRunning({ at: "idle" });
        },
        fault: (why) => {
          if (!asked.current) return;
          asked.current = null;
          setRunning({ at: "fault", why });
        },
      });
      tester.current.test({ project, body, circuit, programs: [...programs] as Programs, broken });
    })().catch((error: unknown) => {
      if (!still()) return;
      asked.current = null;
      setRunning({ at: "fault", why: error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200) });
    });
  }, [end]);

  const stop = useCallback(() => {
    if (!asked.current) return;
    end();
    setRunning({ at: "stopped" });
  }, [end]);
  const forget = useCallback(() => {
    end();
    setTested(null);
    setRunning({ at: "idle" });
  }, [end]);

  return { running, busy: running.at === "code" || running.at === "test", tested, start, stop, forget };
}
