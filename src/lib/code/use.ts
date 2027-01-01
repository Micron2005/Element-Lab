/** What a pin is doing, for the circuit: it listens, is low, is high, listens with a weak pull up, or with a weak pull down. */
export const [READS, LOW, HIGH, PULLS, PULLS_DOWN] = [0, 1, 2, 3, 4];

/** What the program did with one pin. Lines are of the code, 0 when not known. */
export interface PinUse {
  /** Was told to be an output, and where. */
  output: boolean;
  outputLine: number;
  /** Seconds it was high while it was an output. */
  highFor: number;
  lowFor: number;
  high: boolean;
  low: boolean;
  /** How often it changed while it was an output. */
  changes: number;
  /** It was told to be high or low, and where. That does little on a pin that is not an output. */
  wroteHigh: number;
  wroteLow: number;
  /** Dimmed by switching fast: where, and the smallest and largest value. */
  pwmLine: number;
  pwmMost: number;
  pwmLeast: number;
  /** How often a second it switches then, the fastest and slowest, and how long it stays high each time. Only known in Python. */
  hzMost: number;
  hzLeast: number;
  pulseMost: number;
  pulseLeast: number;
  readLine: number;
  analogLine: number;
  pullup: boolean;
  pulldown: boolean;
  /** The longest time between two looks at it, in seconds. */
  gap: number;
  lastRead: number;
  reads: number;
  /** Those once loop() had begun. Before that it is often only to pick a random start. */
  loopReads: number;
  /** What it was doing at the end. */
  state: number;
  /** Looks at a voltage that is neither high nor low for sure. */
  unsure: number;
  servo: number;
  /** The angle a servo on it was told that is none, and where: more than 180, and too little for a pulse in microseconds. */
  noAngle: number;
  noAngleLine: number;
  tone: number;
}
export const pinUse = (): PinUse => ({ output: false, outputLine: 0, highFor: 0, lowFor: 0, high: false, low: false, changes: 0, wroteHigh: 0, wroteLow: 0, pwmLine: 0, pwmMost: 0, pwmLeast: 0, hzMost: 0, hzLeast: 0, pulseMost: 0, pulseLeast: 0, readLine: 0, analogLine: 0, pullup: false, pulldown: false, gap: 0, lastRead: -1, reads: 0, loopReads: 0, state: 0, unsure: 0, servo: 0, noAngle: 0, noAngleLine: 0, tone: 0 });

/** What a program did as a whole. */
export interface Use {
  pins: PinUse[];
  /** Times loop() began, or in Python a round of `while True`. */
  loops: number;
  lastLoop: number;
  /** The line it is at, and since when it has been there. */
  line: number;
  since: number;
  /** Times the power dipped so far that it started again, and times the code itself went wrong. */
  dips: number;
  lowest: number;
  crashes: number;
  /** Times the code sent itself back to the start, and times the watchdog did. */
  restarts: number;
  bites: number;
  /** Every place in the program it has been at. */
  ran: Uint8Array;
  /** It listens for messages. */
  hears: boolean;
  full: boolean;
  serial: boolean;
  /** Serial.print before Serial.begin. */
  unsent: number;
  sleeps: boolean;
  /** It sits in an empty loop that nothing can end. */
  endless: boolean;
  said: number;
  /** Python: the program got to its end. */
  ended: boolean;
  /** Python: the mistake that stopped it, or that came up in something it does in between. */
  fault: { line: number; kind: string; words: string; stopped: boolean } | null;
  /** Python: what it asked for that a real board can do and the app cannot. */
  absent: { what: string; line: number; needs: boolean } | null;
  /** Files that have to be copied onto a real board before this code runs there. */
  copies: Set<string>;
  /** Addresses it called on the two-wire bus, where, and whether anything there ever answered. */
  asked: Map<number, { line: number; answered: boolean; /** Its two wires are swapped. */ crossed: boolean }>;
  /** The two-wire bus was held low, so nothing could be sent, and where. */
  busLow: number;
  /** Bytes went out over the four-wire bus with nothing on its wires. */
  spiAlone: number;
  /** The clock of that bus was too fast for a level shifter on the way: how fast, the most that gets through, and where. */
  spiFast: { hz: number; most: number; line: number } | null;
  /** A pin that has to be low while the board wakes up was not, so it never started. */
  strapped: number;
  /** Python: two pins that share a timer were given different speeds. Their numbers, the speed both have now, and the line. */
  shares: { a: number; b: number; hz: number; line: number } | null;
  /** Python: two pins that are the same output of a timer were told different things. */
  twins: { a: number; b: number; line: number } | null;
  /** Python: a pin was told how much of the time to be on, but never how fast. */
  noFreq: { n: number; line: number } | null;
}
export const newUse = (pins: number, places: number): Use => ({ pins: Array.from({ length: pins }, pinUse), asked: new Map(), copies: new Set(), busLow: 0, spiAlone: 0, spiFast: null, loops: 0, lastLoop: 0, line: 0, since: 0, dips: 0, lowest: Infinity, crashes: 0, restarts: 0, bites: 0, ran: new Uint8Array(places), hears: false, full: false, serial: false, unsent: 0, sleeps: false, endless: false, said: 0, ended: false, fault: null, absent: null, strapped: -1, shares: null, twins: null, noFreq: null });
