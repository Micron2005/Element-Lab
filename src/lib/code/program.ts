/** A program for a board that runs Python. The board reads the code itself, so there is nothing to turn it into. */
export interface PyProgram { lang: "python"; code: string }
export type Program = UnoProgram | PyProgram;
export const isPython = (program: Program): program is PyProgram => "lang" in program;

/** A program as it goes onto an Uno, with what is needed to say which line it is at. */
export interface UnoProgram {
  /** The code it was made from, to see whether that has changed since. */
  code: string;
  /** What is written into the board's memory, from address 0. */
  flash: Uint8Array;
  /** Places where a line of the code starts: address, line, address, line. */
  lines: number[];
  /** Where functions worth watching start. */
  at: Record<string, number>;
  /** Where the functions of the code itself begin and end: from, to, from, to. */
  own: number[];
  /** Bytes of memory its variables always take, of 2048. */
  ram: number;
}
export const FLASH_BYTES = 32256;
export const RAM_BYTES = 2048;

/** Functions that say which pin the code means, by the name the compiler gives them. */
export const WATCHED = {
  setup: "setup", loop: "loop", pinMode: "pinMode", digitalWrite: "digitalWrite", digitalRead: "digitalRead", analogRead: "analogRead", analogWrite: "analogWrite",
  pulseIn: "pulseIn", write: "_ZN14HardwareSerial5writeEh", attach: "_ZN5Servo6attachEi", attachWide: "_ZN5Servo6attachEiii", turn: "_ZN5Servo5writeEi", tone: "_Z4tonehjm",
} as const;
