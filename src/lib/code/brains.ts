import { runsCode } from "../circuit/graph";
import type { Circuit, CircuitPart } from "../circuit/types";
import type { Brain } from "../circuit/engine";
import { hasRadio, Room } from "../air/room";
import { macOf } from "../python/net";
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

/** The air around the boards of a circuit, for those that have a radio. */
const rooms = new WeakMap<object, Room>();
export const roomOf = (brains: object) => rooms.get(brains);
/** A chip for every board that runs code and has a program. The others stay as they come: every pin only listens. */
export function brainsFor(circuit: Circuit): Map<string, Coded> {
  const room = circuit.parts.some((part) => hasRadio(part) && programOf(part)) ? new Room(circuit, Date.now()) : undefined;
  const wireless = (part: CircuitPart) => (room && hasRadio(part) ? { air: room.air, ble: room.ble, internet: room.internet, radio: room.air.radios.get(part.id)!, host: room.hostOf(part.id)!, mac: macOf(part.id), tick: (now: number) => room.tick(now) } : undefined);
  const brains = new Map<string, Coded>(circuit.parts.flatMap((part) => {
    const program = programOf(part);
    return program ? [[part.id, isPython(program) ? new Micro(part.kind, program.code, wireless(part)) : new Uno(program)] as const] : [];
  }));
  if (room) rooms.set(brains, room);
  return brains;
}
