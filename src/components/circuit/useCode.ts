import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Programs } from "@/lib/circuit/live";
import type { CircuitPart } from "@/lib/circuit/types";
import type { Compiled } from "@/lib/code/compile";
import { startCompiler, type Compiler } from "@/lib/code/compiler";
import { langOf } from "@/lib/code/boards";
import type { Program } from "@/lib/code/program";

/** What the compiler said about some code, and what became of it. */
export interface Answer extends Omit<Compiled, "program"> {
  program?: Program;
  code: string;
  /** The compiler itself could not be fetched or started. */
  fault?: string;
}
export interface Code {
  /** The code each board runs now. What is being typed only counts once it is put on the board. */
  loaded: ReadonlyMap<string, string>;
  programs: Programs;
  answers: ReadonlyMap<string, Answer>;
  /** The boards that wait for their program. The first is being worked on. */
  waiting: string[];
  /** Bytes of the compiler that came in, while it is fetched for the first time. */
  got: number | null;
  upload: (part: CircuitPart) => void;
  cancel: (part: string) => void;
  /** Another circuit: nothing is on any board yet. */
  empty: () => void;
}

export function useCode(onReady: () => void): Code {
  const compiler = useRef<Compiler | null>(null);
  const [made, setMade] = useState<ReadonlyMap<string, { code: string; program: Program }>>(() => new Map());
  const [answers, setAnswers] = useState<ReadonlyMap<string, Answer>>(() => new Map());
  const [waiting, setWaiting] = useState<string[]>([]);
  const queue = useRef<{ id: string; code: string; python: boolean }[]>([]);
  const [got, setGot] = useState<number | null>(null);
  const ready = useRef(onReady);
  useEffect(() => { ready.current = onReady; }, [onReady]);
  const tell = useCallback(() => setWaiting(queue.current.map((item) => item.id)), []);
  useEffect(() => () => {
    queue.current = [];
    compiler.current?.stop();
    compiler.current = null;
    setWaiting([]);
  }, []);

  /** Takes the first in line, and when that is done the next. */
  const work = useCallback(async () => {
    for (let item = queue.current[0]; item; item = queue.current[0]) {
      const { id, code, python } = item;
      let answer: Answer | null;
      try {
        // A board that runs Python reads the code itself, so only the Uno needs a compiler.
        const made = python ? (await import("@/lib/python/check")).check(code) : await (compiler.current ??= startCompiler(setGot)).compile(code);
        answer = made && { ...made, code };
      } catch (error) {
        answer = { code, mistakes: [], said: "", fault: error instanceof Error ? error.message : String(error) };
      }
      // Stopped, or newer code took its place.
      if (queue.current[0] !== item) return;
      queue.current = queue.current.slice(1);
      tell();
      if (!answer) continue;
      const kept = answer;
      setAnswers((now) => new Map(now).set(id, kept));
      const { program } = answer;
      if (!program) continue;
      setMade((now) => new Map(now).set(id, { code, program }));
      ready.current();
    }
  }, [tell]);
  /** Out of the line. True when it was the one being worked on. */
  const drop = useCallback((id: string) => {
    const first = queue.current[0]?.id === id;
    queue.current = queue.current.filter((item) => item.id !== id);
    if (first) compiler.current?.stop();
    return first;
  }, []);
  const upload = useCallback((part: CircuitPart) => {
    const first = drop(part.id);
    const idle = first || !queue.current.length;
    queue.current = [...queue.current, { id: part.id, code: part.code ?? "", python: langOf(part.kind) === "python" }];
    tell();
    if (idle) void work();
  }, [drop, tell, work]);
  const cancel = useCallback((id: string) => {
    const first = drop(id);
    tell();
    if (first) void work();
  }, [drop, tell, work]);
  const empty = useCallback(() => {
    queue.current = [];
    compiler.current?.stop();
    tell();
    setMade(new Map());
    setAnswers(new Map());
  }, [tell]);
  const loaded = useMemo(() => new Map([...made].map(([id, { code }]) => [id, code])), [made]);
  const programs = useMemo((): Programs => [...new Map([...made.values()].map(({ code, program }) => [code, program]))], [made]);
  return { loaded, programs, answers, waiting, got, upload, cancel, empty };
}
