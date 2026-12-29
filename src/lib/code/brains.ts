import { runsCode } from "../circuit/graph";
import type { Circuit, CircuitPart } from "../circuit/types";
import type { Brain } from "../circuit/engine";
import { Micro } from "../python/machine";
import { chipOf, langOf } from "./boards";
import { isPython, type Program } from "./program";
import { Uno } from "./uno";
import type { Use } from "./use";

/** Compiled programs by the code they were made from. Each worker is given the ones it needs. */
export const programs = new Map<string, Program>();
/** The program a board runs. One that was made for another kind of board does nothing on this one. */
export const programOf = (part: CircuitPart): Program | undefined => { const program = runsCode(part) ? programs.get(part.code ?? "") : undefined; return program && isPython(program) === (langOf(part.kind) === "python") ? program : undefined; };

/** A board that runs its program. */
export interface Coded extends Brain {
  readonly use: Use;
  /** When its first line runs, in seconds after the power comes on. */
  readonly start: number;
  readonly baud: number;
  lost: boolean;
  finish: () => Use;
  type: (text: string) => void;
  hear: () => string;
  glow: () => number;
  step: () => void;
  free: () => void;
}
export const pinsOf = (part: CircuitPart) => chipOf(part.kind).ports.length;

/** A chip for every board that runs code and has a program. The others stay as they come: every pin only listens. */
export const brainsFor = (circuit: Circuit): Map<string, Coded> => new Map(circuit.parts.flatMap((part) => {
  const program = programOf(part);
  return program ? [[part.id, isPython(program) ? new Micro(part.kind, program.code) : new Uno(program)] as const] : [];
}));
