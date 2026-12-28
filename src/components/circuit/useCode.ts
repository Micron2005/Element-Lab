import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Programs } from "@/lib/circuit/live";
import type { CircuitPart } from "@/lib/circuit/types";
import type { Compiled } from "@/lib/code/compile";
import { startCompiler, type Compiler } from "@/lib/code/compiler";
import type { Program } from "@/lib/code/program";

/** What the compiler said about some code, and what became of it. */
export interface Answer extends Compiled {
  code: string;
  /** The compiler itself could not be fetched or started. */
  fault?: string;
}
export interface Code {
  /** The code each board runs now. What is being typed only counts once it is put on the board. */
  loaded: ReadonlyMap<string, string>;
  programs: Programs;
  answers: ReadonlyMap<string, Answer>;
  /** The board that is waiting for its program. */
  busy: string | null;
  /** Bytes of the compiler that came in, while it is fetched for the first time. */
  got: number | null;
  upload: (part: CircuitPart) => void;
  cancel: () => void;
  /** Another circuit: nothing is on any board yet. */
  empty: () => void;
}

export function useCode(onReady: () => void): Code {
  const compiler = useRef<Compiler | null>(null);
  const [made, setMade] = useState<ReadonlyMap<string, { code: string; program: Program }>>(() => new Map());
  const [answers, setAnswers] = useState<ReadonlyMap<string, Answer>>(() => new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [got, setGot] = useState<number | null>(null);
  const ready = useRef(onReady);
  useEffect(() => { ready.current = onReady; }, [onReady]);
  useEffect(() => () => {
    compiler.current?.stop();
    compiler.current = null;
    setBusy(null);
  }, []);

  const upload = useCallback((part: CircuitPart) => {
    const code = part.code ?? "";
    const note = (answer: Answer) => setAnswers((now) => new Map(now).set(part.id, answer));
    compiler.current ??= startCompiler(setGot);
    setBusy(part.id);
    compiler.current.compile(code).then((answer) => {
      // Stopped, or newer code took its place.
      if (!answer) return;
      setBusy(null);
      note({ ...answer, code });
      if (!answer.program) return;
      const { program } = answer;
      setMade((now) => new Map(now).set(part.id, { code, program }));
      ready.current();
    }, (error: Error) => {
      setBusy(null);
      note({ code, mistakes: [], said: "", fault: error.message });
    });
  }, []);
  const cancel = useCallback(() => { compiler.current?.stop(); setBusy(null); }, []);
  const empty = useCallback(() => { cancel(); setMade(new Map()); setAnswers(new Map()); }, [cancel]);
  const loaded = useMemo(() => new Map([...made].map(([id, { code }]) => [id, code])), [made]);
  const programs = useMemo((): Programs => [...new Map([...made.values()].map(({ code, program }) => [code, program]))], [made]);
  return { loaded, programs, answers, busy, got, upload, cancel, empty };
}
