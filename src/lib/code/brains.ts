import { runsCode } from "../circuit/graph";
import type { Circuit } from "../circuit/types";
import type { Program } from "./program";
import { Uno } from "./uno";

/** Compiled programs by the code they were made from. Tests and fixes find theirs here. */
export const programs = new Map<string, Program>();

/** A chip for every board that runs code and has a program. The others stay as they come: every pin only listens. */
export const brainsFor = (circuit: Circuit, find: (id: string, code: string) => Program | undefined = (_, code) => programs.get(code)): Map<string, Uno> => new Map(circuit.parts.flatMap((part) => {
  const program = runsCode(part) ? find(part.id, part.code ?? "") : undefined;
  return program ? [[part.id, new Uno(program)] as const] : [];
}));
