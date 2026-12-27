# Your code, stage 2: Arduino first

**Goal:** write an Arduino program beside the circuit, run it on the virtual Uno, and be told whether a mistake is in the code or in the wiring.
**Spec:** `docs/superpowers/specs/2026-12-27-electronics-and-motors-design.md`. The owner chose Arduino before Python on 2026-12-27.
**Status:** waiting for the owner's approval. Nothing here is built, and nothing here has been tried yet.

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

## Steps

- [ ] **0. The trial. Its result is shown to the owner before step 1.** In a real browser, compile and run: blink with messages, PWM from a
  knob, a servo, a class with text and decimals, and one with a typing mistake.
  *Passes when:* all four behave as the data sheet says; the mistake names the right line; first download is 8 MB or less compressed;
  compiling takes 5 s or less with the processor slowed four times; the chip keeps real speed on an ordinary laptop with a 40-part circuit.
  *If it fails:* say which number failed and choose between the server and our own reader. Python on the Pico is the fallback already proven.
- [ ] **1. Compiler** `src/lib/code/compile.ts`, in its own worker, stoppable. Built from source by a script with pinned versions; its licence
  (GPL) and a link to the exact source are shown. Adds `Arduino.h` and function declarations as the Arduino program does, keeping line numbers.
- [ ] **2. Chip** `src/lib/code/uno.ts` around `avr8js` (MIT): pins, timers, analog in, serial. *Proof:* timing against the data sheet.
- [ ] **3. Joined to the circuit** `engine.ts`, `worker.ts`, `catalog.ts`: the chip runs to its next pin change, then the circuit catches up.
  Pins read real circuit volts. No power, no program; a dip in power restarts it. *Proof:* a blink's current matches the hand-set pin.
- [ ] **4. Code or wiring** `src/lib/code/explain.ts`: common compiler errors in plain words; pin set but not joined, joined but never set,
  `pinMode` forgotten, PWM on a pin without it, `delay` that makes a button seem dead, a wait that never ends.
- [ ] **5. Tests and fixes** use the program. A program that needs longer than the test can wait gives "can't tell", never a pass.
- [ ] **6. Page**: code box, message window, Run, Pause, Step, example programs, download. English and Spanish, keyboard, phone.
- [ ] **7. Saving and sharing**: `Circuit` gains `code`; old circuits still open. Code from a link never runs until the person presses Run.
- [ ] **8. Checks**: accessibility, phone, speed, slow connection, offline, a program that never ends. Then one fresh reviewer.

*Done when* the same program runs here and on a real Uno. The owner, or anyone with an Uno, is asked to try three of the examples.

**Watch for:** a program that floods the message window; one that never yields; very long code; an interrupted download; two boards on one
desk; a pin the code drives while something else drives it too; time running slow without the page saying so.
