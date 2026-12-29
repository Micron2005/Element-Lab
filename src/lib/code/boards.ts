/** What the boards that run code are like, seen from a program: their pins in order, and what each can do. */
export interface Chip {
  lang: "arduino" | "python";
  /** The pins on its edge, by the names they have in the catalog. The place in this list is the number a pin has in the app. */
  ports: string[];
  /** The number the code knows each of them by. After those of the ports come pins that lead nowhere but to something on the board itself. */
  gpio: number[];
  /** Its own light. */
  led: number;
  /** Where messages to the computer come out and in, if that uses pins as well. */
  serial: [out: number, into: number] | null;
  analog: ReadonlySet<number>;
  /** The pins that can dim. */
  dims: ReadonlySet<number>;
  /** Takes in signals, never gives any. */
  listens: ReadonlySet<number>;
  /** The pin its chip gets its own power from, and how low that may go before it makes mistakes, in volts. */
  rail: string;
  volts: number;
  sure: number;
}
const count = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, k) => from + k);
const places = (gpio: number[], list: number[]) => new Set(list.map((n) => gpio.indexOf(n)));

const PICO = [...count(0, 22), 26, 27, 28, 25, 23, 24, 29];
const ESP = [1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 34, 35, 36, 39, 0];
export const CHIPS: Record<string, Chip> = {
  // Pins 0 to 13, then A0 to A5 as 14 to 19.
  uno: { lang: "arduino", ports: count(0, 19).map((n) => (n < 14 ? `d${n}` : `a${n - 14}`)), gpio: count(0, 19), led: 13, serial: [1, 0], analog: new Set(count(14, 19)), dims: new Set([3, 5, 6, 9, 10, 11]), listens: new Set(), rail: "5v", volts: 5, sure: 3.8 },
  pico: { lang: "python", ports: PICO.slice(0, 26).map((n) => `gp${n}`), gpio: PICO, led: PICO.indexOf(25), serial: null, analog: places(PICO, [26, 27, 28, 29]), dims: new Set(count(0, 29)), listens: new Set(), rail: "3v3", volts: 3.3, sure: 3 },
  esp32: { lang: "python", ports: ESP.slice(0, -1).map((n) => (n === 1 ? "tx" : n === 3 ? "rx" : `io${n}`)), gpio: ESP, led: ESP.indexOf(2), serial: [0, 2], analog: places(ESP, [32, 33, 34, 35, 36, 39, 2, 4, 12, 13, 14, 15, 25, 26, 27, 0]), dims: new Set(count(0, 20).concat(25)), listens: places(ESP, [34, 35, 36, 39]), rail: "3v3", volts: 3.3, sure: 3 },
};
export const chipOf = (kind: string): Chip => CHIPS[kind] ?? CHIPS.uno;
export const langOf = (kind: string) => chipOf(kind).lang;
/** The name of a pin in the catalog. Those that are only on the board itself get one that no wire can have. */
export const pinId = (kind: string, n: number): string => chipOf(kind).ports[n] ?? `gp${chipOf(kind).gpio[n]}`;
