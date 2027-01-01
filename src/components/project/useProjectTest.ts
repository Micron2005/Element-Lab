import { useCallback, useEffect, useRef, useState } from "react";
import type { Design, Unit } from "@/lib/build/types";
import { runsCode } from "@/lib/circuit/graph";
import type { Programs } from "@/lib/circuit/live";
import type { Circuit } from "@/lib/circuit/types";
import { langOf } from "@/lib/code/boards";
import { startCompiler, type Compiler } from "@/lib/code/compiler";
import type { Program } from "@/lib/code/program";
import { APP_BUILD } from "@/lib/project/build";
import { didNotArrive, startProjectTester, type ProjectTester } from "@/lib/project/live";
import type { Project, ProjectReport, Step } from "@/lib/project/types";

/** What was tested, kept with the answer: the words of a report name parts of the circuit and use the unit of the body as they were then. */
export interface Tested {
  report: ProjectReport;
  unit: Unit;
  circuit: Circuit | null;
  /** Everything the answer depends on, as stampOf gives it. Another stamp now means the answer is about how it was. */
  stamp: string;
  /** When the test ended. */
  at: number;
  /** Which build of the app ran it. Another one than this may answer differently. */
  build: string;
  /** Which test of this visit it was. 0: one from an earlier visit, read back from what the browser keeps. */
  n: number;
}
export type Running =
  | { at: "idle" }
  /** The programs are being built, before the engines start. */
  | { at: "code" }
  | { at: "test"; step: Step | null }
  | { at: "stopped" }
  /** A file the test needs did not arrive: nothing ran, and it is worth trying again. `why` is what the engine said, if anything. */
  | { at: "unloaded"; why: string }
  /** The app itself went wrong. */
  | { at: "fault"; why: string };

export interface ProjectTest {
  running: Running;
  busy: boolean;
  tested: Tested | null;
  start: (project: Project, body: Design | null, circuit: Circuit | null, stamp: string) => void;
  stop: () => void;
  /** Another project is shown: the test that runs is given up, and this is the last answer of that project, if one was kept. */
  restore: (tested: Tested | null) => void;
}

/** What an engine says when it falls over can run on for lines. The start of it is enough to report the fault by. */
const short = (why: string): string => (why.length > 240 ? `${why.slice(0, 240).trimEnd()}…` : why);
const online = (): boolean => typeof navigator === "undefined" || navigator.onLine !== false;

/**
 * Builds the programs of the circuit and then runs the whole test in a worker, so the page stays alive and the test can be stopped.
 * `first` is the answer to start with; `keep` is told each new answer, with the id of the project it is about.
 */
export function useProjectTest(first: () => Tested | null, keep: (id: string, tested: Tested) => void): ProjectTest {
  const [running, setRunning] = useState<Running>({ at: "idle" });
  const [tested, setTested] = useState<Tested | null>(first);
  const tester = useRef<ProjectTester | null>(null);
  const compiler = useRef<Compiler | null>(null);
  const asked = useRef<{ n: number; id: string; unit: Unit; circuit: Circuit | null; stamp: string } | null>(null);
  const count = useRef(0);
  const kept = useRef(keep);
  useEffect(() => { kept.current = keep; }, [keep]);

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
    const mine = { n: count.current, id: project.id, unit: body?.unit ?? "mm", circuit, stamp };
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
          const done: Tested = { report, unit: was.unit, circuit: was.circuit, stamp: was.stamp, at: Date.now(), build: APP_BUILD, n: was.n };
          setTested(done);
          setRunning({ at: "idle" });
          kept.current(was.id, done);
        },
        fault: (why) => {
          if (!asked.current) return;
          asked.current = null;
          setRunning({ at: "fault", why: short(why) });
        },
        unloaded: (why) => {
          if (!asked.current) return;
          asked.current = null;
          setRunning({ at: "unloaded", why: short(why) });
        },
      });
      tester.current.test({ project, body, circuit, programs: [...programs] as Programs, broken });
    })().catch((error: unknown) => {
      if (!still()) return;
      asked.current = null;
      // The compiler and the reader of Python are fetched when first needed, and that is what fails without a connection.
      const why = error instanceof Error ? error.message : String(error);
      // "worker" is all the compiler can say of a thread that ended without a word, which is one whose own file did not arrive.
      if (why === "worker") return setRunning({ at: "unloaded", why: "" });
      setRunning({ at: didNotArrive(`${error instanceof Error ? error.name : ""} ${why}`, online()) ? "unloaded" : "fault", why: short(why) });
    });
  }, [end]);

  const stop = useCallback(() => {
    if (!asked.current) return;
    end();
    setRunning({ at: "stopped" });
  }, [end]);
  const restore = useCallback((last: Tested | null) => {
    end();
    setTested(last);
    setRunning({ at: "idle" });
  }, [end]);

  return { running, busy: running.at === "code" || running.at === "test", tested, start, stop, restore };
}
