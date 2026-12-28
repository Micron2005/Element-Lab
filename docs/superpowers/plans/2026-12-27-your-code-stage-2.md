# Your code, stage 2: Arduino first

**Goal:** write an Arduino program beside the circuit, run it on the virtual Uno, and be told whether a mistake is in the code or in the wiring.
**Spec:** `docs/superpowers/specs/2026-12-27-electronics-and-motors-design.md`. The owner chose Arduino before Python on 2026-12-27.
**Status:** approved by the owner on 2026-12-28 after the trial, with everything the trial found to be fixed and accuracy first. Steps 1 to 8 are built. Not yet compared with a real Uno.

## What the person gets

- A code box in Circuits when an Arduino Uno is on the desk, with Run, Pause and Step, and a message window for `Serial`.
- Pins, PWM, analog in, `Serial`, `Servo`, timing and interrupts behave as on the real board, because the real compiled program runs on a
  virtual copy of its chip.
- A mistake in the code names its line, first in plain words, then as the compiler said it.
- A mistake between code and wiring says so: "The code turns on pin 5, but the motor driver is on pin 6."
- The three tests run the program too, so "It works" means the code and the wiring together.
- Example programs for the ready-made circuits, saved and shared with the circuit, and a download of the `.ino` for a real board.

Not in this stage: code on the Pico and ESP32 (their pins stay set by hand; Python for them comes next), and any Arduino library.
Anything missing says "the app doesn't have this yet".

## Ways to run Arduino code

| Way | Trade-off |
|---|---|
| **The real compiler, in the browser (recommended, if the trial passes)** | True to a real Uno. Free to run, works offline once loaded, code never leaves the device. A ready package now exists (`@horang-corp/avr-gcc-wasm`); its makers report about 17 MB of tools before compression and about a second to compile. Large first download, only when code is first run. One small maker, so we would build it ourselves from source. |
| The real compiler, on a server | Small download and every library possible. Costs money each month, needs guarding, does not work offline, and code leaves the device. |
| Our own reader of Arduino code | Tiny, and could also serve Pico and ESP32. Only the common part of the language, so a program could work here and not on a real board. |
| Bring a file from the Arduino program | Certain to work, but not something a beginner can do. Kept as an extra. |

## Trial results (2026-12-28)

Throwaway code, in Chromium and Node on a 2.1 GHz server. `@horang-corp/avr-gcc-wasm` 0.2.0 and `avr8js` 0.21.2. No real Uno, laptop or phone was used.

| Asked | Found | |
|---|---|---|
| Four programs behave as the data sheet says | Blink every 0.500 s with its messages; PWM 490.2 Hz at 50.2 % for a half-way knob; servo pulse 1007 µs every 20.00 ms (1008 expected); class, text and decimals print correctly | pass |
| The mistake names the right line | A misspelt or unknown name: right line. A missing `;` or `}`: the line after it, as the real compiler does, so step 4 must point back | partly |
| First download 8 MB or less | 5.2 MB (Brotli), after leaving out headers for other chips and spare libraries | pass |
| Compiles in 5 s or less, slowed four times | 1.3 to 1.9 s; about 0.6 s at full speed | pass |
| Real speed with a 40-part circuit | Blink 1.5 times real speed. With PWM on, 41 parts run at 0.7, 15 parts at 1.1, 5 parts at 1.2 to 1.3 | **fail with PWM** |

Joined to a circuit, an LED driven by the program draws 8.6 mA, the same as with the pin set by hand.

**What this changes.** With PWM, alone the chip runs at about 1.6 times real speed and the 41-part circuit at about 1.3; one after the other is too slow.
Step 3 therefore starts by making this faster: run them side by side, or average PWM for parts too slow to notice it. Neither has been tried.
Until it keeps up, the page shows "running at 0.7 of real speed"; the results stay right, only slower.

## Steps

- [x] **0. The trial. Its result is shown to the owner before step 1.** In a real browser, compile and run: blink with messages, PWM from a
  knob, a servo, a class with text and decimals, and one with a typing mistake.
  *Passes when:* all four behave as the data sheet says; the mistake names the right line; first download is 8 MB or less compressed;
  compiling takes 5 s or less with the processor slowed four times; the chip keeps real speed on an ordinary laptop with a 40-part circuit.
  *If it fails:* say which number failed and choose between the server and our own reader. Python on the Pico is the fallback already proven.
- [x] **1. Compiler** `src/lib/code/compile.ts`, in its own worker, stoppable. Built from source by a script with pinned versions; its licence
  (GPL) and a link to the exact source are shown. Adds `Arduino.h` and function declarations as the Arduino program does, keeping line numbers.
- [x] **2. Chip** `src/lib/code/uno.ts` around `avr8js` (MIT): pins, timers, analog in, serial. *Proof:* timing against the data sheet.
- [x] **3. Joined to the circuit** `engine.ts`, `worker.ts`, `catalog.ts`: the chip runs to its next pin change, then the circuit catches up.
  First: reach real speed with PWM on 41 parts, or report that it can't be reached.
  Pins read real circuit volts. No power, no program; a dip in power restarts it. *Proof:* a blink's current matches the hand-set pin.
- [x] **4. Code or wiring** `src/lib/code/explain.ts`: common compiler errors in plain words; pin set but not joined, joined but never set,
  `pinMode` forgotten, PWM on a pin without it, `delay` that makes a button seem dead, a wait that never ends.
- [x] **5. Tests and fixes** use the program. A program that needs longer than the test can wait gives "can't tell", never a pass.
- [x] **6. Page**: code box, message window, Run, Pause, Step, example programs, download. English and Spanish, keyboard, phone.
- [x] **7. Saving and sharing**: `Circuit` gains `code`; old circuits still open. Code from a link never runs until the person presses Run.
- [x] **8. Checks**: accessibility, phone, speed, slow connection, offline, a program that never ends. Then one fresh reviewer.

## What was built (2026-12-28)

- **Compiler.** Our own build of GNU C++ 7.3.0 *with Microchip's changes*, because the Arduino program uses that one: plain 7.3.0 gave
  different instructions for 4 of 31 files, this one gives the same for all 47 that were compared. 5.4 MB, fetched once, kept for offline use.
  Libraries: `Servo`, `Stepper`, `EEPROM`.
- **Speed.** An LED on PWM, a servo, a knob and a button, on a 2.1 GHz server: 2.3 times real speed with 6 parts, 1.6 with 20, 1.17 with 40.
- **Mistakes.** 41 slips people make, each on the right line, in `src/lib/code/mistakes.test.ts`.
- **Code or wiring.** What the program does with each pin is watched while it runs, not guessed from the text (`src/lib/circuit/code.ts`).
  The compiler's errors in plain words are in `src/lib/code/sketch.ts`, not in `explain.ts`.
- **Found on the way.** Boards had no capacitors, so a supply that was too weak could not be followed; and a chip whose minus pin had no wire
  had no power. Both are fixed for every board.

**Known limits.** The Arduino program also squeezes the finished program (link-time optimisation), so sizes there can be a few percent
smaller. Deep sleep is not followed exactly, and the tests say so. SPI and I2C have no parts to talk to yet.

*Done when* the same program runs here and on a real Uno. The owner, or anyone with an Uno, is asked to try three of the examples.

**Watch for:** a program that floods the message window; one that never yields; very long code; an interrupted download; two boards on one
desk; a pin the code drives while something else drives it too; time running slow without the page saying so.

## Corrections after the independent review (2026-12-28)

The owner asked for results "like running a real world test". Every wrong answer the review found is fixed and has a test
(`codeSeen.test.ts`, `codeBlame.test.ts`, `sketch.test.ts`, `grounds.test.ts`). What decides whose mistake it is now:

- When a part does nothing, its pins are held in every possible way without the program (`whatIf.ts`). If one way works, the
  wiring is fine and the code never got there. If none works, the wiring is at fault.
- The code is only called wrong when it is certain: every instruction ran and nothing it reads or waits for could change that.
  Otherwise the answer is "The app can't tell", with the pin and level that were never seen.
- What a part does before the program has set a pin, such as a motor that twitches at switch-on, does not count as working.
- Any ground pin of a board will do as zero volts.

Not done: messages between two boards, sleep modes other than idle, and a comparison with a real Uno.
