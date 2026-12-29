# Electronics and motors: virtual parts you can wire, power, code and test

Status: approved by the owner on 2026-12-27, in the order given. Stages 1 to 4 are built: Circuits, your code (Arduino and MicroPython), coils and motors, circuit boards. Of stage 5, circuit, code and motor move together on the Robots page; housings and fluids are not part of that yet. No stage has been compared with a real board or motor on the bench.

## Why

The owner wants "a full electronics library to test with any electronics and any chips and drives", to test their code "on this software
directly", and to design circuit boards while "getting errors with the circuits as to why it isn't working and what will let it work".
They do not know how to design circuit boards and want to learn by being guided: "putting the proper chips down and it telling me what I
would need". All of it should be "virtual parts you can test with, like a more advanced Tinkercad", for **anyone's** project.

What makes it different: most tools do one of these. Here the same project holds the circuit, the code, the motor, the printed housing and
the materials, each failure says why, and any part can be opened down to its atoms.

## Goals

1. Place, connect, power and test virtual parts before buying anything.
2. Every failure names the cause (*your design*, *a limit of the app*, *a fault in the app*), gives the numbers, and offers a fix that was
   checked by running the test again. Same rule as Build.
3. Run the person's own code on a virtual board, moving the virtual parts.
4. Design a coil, magnet and motor of any size, and learn what it can really do: turning force, speed, power used, heat, for a stated job.
5. Guide someone who has never made a circuit board to files a board maker accepts.
6. Three ways in, as in Build: **ready-made circuits**, **wire it yourself**, **help me make it**.
7. English and Spanish, keyboard and touch, no account, no AI key.

## Non-goals (for this design)

Mains power or anything above 60 V; radio and antenna design; high-speed boards (USB 3, memory); chip design; simulating Wi-Fi traffic;
full robots walking about (that comes after); AI; several people editing together.

## Anti-goals

- **A confident wrong answer.** A part whose behaviour is not modelled says so, and no test that depends on it can pass.
- **Claiming to hold every chip.** See "Any chip" for what is promised instead.
- **An app about one motor or one gadget.** Starters are general. The owner's projects are used to check the tools, never named in them.
- **Sending someone to a board maker with an unchecked board.**

## Approaches

**The circuit engine**

| Way | Trade-off |
|---|---|
| **Our own small engine (recommended)** | Can say *why* something fails, since it knows each part's limits. About 90,000 steps a second for 30 connections and 9,000 for 120 in a trial here. Needs its own proof against known circuits. |
| ngspice, the professional standard, in the browser | Very accurate, but about 43 MB to download and its errors are written for engineers. Good as the yardstick our own is tested against, not shipped. |

**Running code**

| Way | Trade-off |
|---|---|
| **MicroPython first (recommended)** | The same Python used on real Pico and ESP32 boards. Free (MIT), about 200 KB. Tried here: it ran code against a pretend board and gave the exact line of a typing mistake. |
| Arduino (C++) second | What most Arduino examples use. The virtual chip is free and small, but the only compiler found that runs inside a browser is an early trial of about 54 MB. A file made in the real Arduino program could be loaded instead. Needs a trial before it is promised. |
| Blocks | Friendliest for a first program. Can be added on top of Python later. |

**Order of work**

| Order | Trade-off |
|---|---|
| **Circuits, code, motors, boards (recommended)** | Each step uses the one before. Useful to everyone early. |
| Circuits, motors, code, boards | Coils and motors sooner, tested with a simple switch or driver instead of code. |
| Boards first | Fastest to a file for a board maker, but nothing would have shown that the circuit on it works. |

## What people see

A new page, **Circuits**, next to Build, and a card on the home page.

```
[Ready-made] [Wire it yourself] [Help me make it]        Undo Redo Save Share
PARTS            THE CIRCUIT                     SELECTED PART
search           parts drawn as they look,       Red LED
Power            with named pins and wires       Now: 14 mA of 20 mA
Light            [Look: Real | Diagram | Board]  Voltage 2.0 V
Move                                             [What it does] [Look inside]
Sense            ▶ Run   ‖   slow motion         [Buy it as: size, value]
Chips, boards
TEST  Does it work? | Will anything burn? | How long will the battery last? | Code | Motor | Can it be made?
```

- **Real** shows parts as they look. **Diagram** shows the proper symbols. **Board** is the circuit board (stage 4). All three are the same
  circuit; choosing a part in one selects it in the others.
- Every connection can also be made from a list ("connect LED + to pin 3"), so nothing needs dragging. This is the keyboard and phone way.
- While running, wires and parts show live volts and amps. A part past its limit stops working and says so, as the real one would.
- On a phone: circuit, selected part, tests, parts list, stacked.

### Any chip

No library can hold every chip. Each part shows which of these it is:

| Level | Meaning |
|---|---|
| **Works** | Behaves like the real one within its data sheet: volts, amps, heat, timing. |
| **Limits only** | Pins, voltage and current limits are known, so wrong wiring and overloads are caught. What it does inside is not simulated, and tests that need it say "can't tell". |
| **Yours** | The person makes a part by typing in the numbers from its data sheet: pins, limits, and a kind of behaviour (switch, amplifier, driver, sensor, regulator, or none). It can be saved, shared and downloaded. |

Each built-in part carries a link to its data sheet. Where a value has a range, tests use the worst end.

First library, about 45 parts: batteries (AA, coin, 9 V, lithium), USB and bench supply; resistor, variable resistor, capacitor, coil,
fuse, resettable fuse; diode, Schottky, Zener, LED, RGB LED; small NPN and PNP transistors, small and power MOSFETs; button, switch, relay;
5 V and 3.3 V regulators, a step-up and a step-down converter; buzzer, small DC motor, geared motor, hobby servo, solenoid, stepper;
one-motor and two-motor drivers, a driver with an adjustable current limit, a three-phase driver; op-amp, comparator, 555 timer, basic
logic; light, temperature, distance, tilt and magnetic sensors; Raspberry Pi Pico, ESP32 board, Arduino Uno.

### Why it doesn't work

Checks run all the time, in plain words, with the place marked. The first set:

- no complete path; plus and minus swapped; a short; two outputs fighting; a pin left floating; no shared ground
- no resistor on an LED; a part past its volts, amps or heat; a supply or battery that cannot give enough
- a pin asked to run a motor directly; no diode across a coil; a chip with no capacitor beside it; 5 V into a 3.3 V pin
- not enough volts to switch a transistor fully on; a regulator with too little left over

Example: "The LED burns out. It gets 180 mA and can take 20 mA, because nothing limits the current. Add a 150 Ω resistor. [Fix it]"

### Your code (stage 2)

- A code editor beside the circuit, a message window, and Run, Pause, Step.
- `machine` (pins, PWM, analog in, I2C, SPI, serial, timers), `time`, and the common display, servo and addressable-LED modules behave as on
  the real board. Anything missing says "the app doesn't have this module yet", never a silent nothing.
- Two kinds of mistake are told apart: *the code* (with its line) and *the wiring* ("the code turns on pin 5, but the motor driver is on
  pin 6"). The same code can be downloaded and put on the real board.
- A program that never ends can always be stopped. It runs away from the page, so nothing freezes.

### Coils, magnets and motors (stage 3)

- **Coil:** wound from wire, or drawn on a board. Give the size, turns, wire or track width, gap, layers and copper thickness, and how the
  layers connect. Shows resistance, field, pull, and heat.
- **Magnet:** disc, ring, block; grade; how many poles. Warns when heat would weaken it.
- **Motor:** choose a kind (coil that pulls, coil that turns a magnet between stops, flat motor, ordinary DC, stepper), then coils, magnets,
  gap, bearings, shaft and housing. Bought motors are entered from their data sheet.
- **Results:** turning force and speed at any voltage; power in, useful power out, heat out; temperature after a second, a minute, an hour;
  what it does with a power limit set; the load on each bearing against what it can take; whether the gap survives the parts' own error.
- **Per job:** the person describes the job in plain numbers, "turn this 5 g part 40° in 0.1 s, 20 times a minute", and gets "yes, with
  30 % to spare", or which of force, speed, heat or battery stops it and what would change that.
- **Power limits are a test of their own:** fuse, current limit in the driver, PWM limit in code, thermal cut-out. Jam the motor and see
  which one acts, and how hot things get first.
- Shaft, housing and magnet holder open in Build as ordinary parts, with Build's materials and strength tests.
- Covers coils and magnets in air. With an iron core the app says "can't tell" until that is modelled, because iron changes the answer a lot.
- **How sure:** every motor result is a range, not one number. Before this stage ships it is checked against measured motors from published
  work, and the page shows how close it came. If too few can be found, the page says the model is unproven for that kind.

### Circuit boards (stage 4)

Guided by steps, each one checked before the next, with "why" beside each:

1. **What it must do** and what powers it. The app lists what is needed (regulator, driver, protection, connectors) and suggests real parts,
   with a reason and one alternative.
2. **Circuit:** joined for the person or by them, and tested as above. A board cannot be started from a circuit that fails.
3. **Board:** shape, size, layers, thickness, and a maker's limits.
4. **Place:** the app proposes places; each part says what it wants to be near.
5. **Draw tracks:** by hand, or done for simple boards. Width is suggested from the current. An unfinished connection stays marked.
6. **Check:** width against current and heat, gaps, holes, copper too near the edge, layers joined, parts that bump, and the board against the
   circuit. Coils from stage 3 are placed as real copper and checked the same way.
7. **Send:** the standard files (Gerber and drill), parts list with order codes, placement file, and a plain page of the choices to make on the
   maker's order form. The board also goes to Build as a part, to design its housing round it.

- Maker limits are presets with the date and link they came from. The page says to confirm them on the maker's own site before paying.
- **Bringing a board in:** Gerber files can be opened, viewed, measured, and used as a coil. Editing them, and opening KiCad files, come later.
- Every exported board is read back in and compared with the design before the download is offered.

### Down to the atom

"Look inside" works on parts too: copper and why it carries current, silicon and what a little phosphorus or boron does to it, the junction
in an LED and why it gives that colour, neodymium magnets, the salt and metal in a battery. Same viewer and element cards as today.

### With the Bench and Build

- A solid made on the Bench can be a housing or a coil's glue. Whether it conducts is not known, so it is never used as a wire.
- Things made in Build can be driven: a motor's force becomes the load on a Build part, and a Build part's weight becomes the motor's job.
- One project file holds all of it from stage 2 on. Old Build files keep opening.

## Safety

- 60 V limit on supplies. No mains, no capacitor banks meant to discharge at once.
- Lithium cells: a warning, and a failed test if there is no protection, wrong charging voltage or too much current.
- Anything over 60 °C to touch is marked. Coil and driver heat always shows.
- Results say they are estimates, and how to try the real thing first: a bench supply with its current limit set low.

## Stages

Each works on its own, gets its own plan, and is shown to the owner before the next.

1. **Circuits that explain themselves.** The page, wiring, running, live readings, first library except code on boards, the checks, checked
   fixes, battery life, your own parts, saving and sharing, ready-made circuits, "Look inside" for the main materials.
   *Done when* a person who has never wired anything can build a motor with a switch, driver and power limit, break it, learn why, and fix it.
2. **Your code**: changed by the owner on 2026-12-27 to Arduino first, on the Uno, starting with a trial that is reported before anything is
   promised. Then MicroPython on Pico and ESP32 boards. Wiring-or-code answers for both.
   *Done when* the same program runs here and on a real board.
3. **Coils and motors**, with results per job and power limits. *Done when* a coil board of any size can be designed, given a job, and shown
   to manage it or not and why, with the shaft and housing in Build.
4. **Circuit boards**, guided. *Done when* a first-timer gets from "what must it do" to files that pass the maker's own checker.
5. **Everything together**: circuit, code, motor, housing and fluid in one moving test. Its own design, later.

## Quality bar

- Runs at real speed for 40 parts on an ordinary laptop, and never freezes the page. Fast switching (PWM) is averaged at real speed and
  shown true in slow motion; the page says which.
- The engine is tested against textbook answers and against ngspice on at least 30 circuits, within 2 % for steady values.
- Every checked fix is re-run. Every library part has a test at its limits.
- Page code loads only when used: under 300 KB for circuits, plus about 200 KB when code is first run.
- Opened files, shared links and typed code are treated as untrusted: code runs walled off, with no access to the page or network.
- Same bar as the rest: 44 px targets, no axe findings, labelled controls, reduced motion, no sideways scroll at 390 px.

## Left to the builder

File layout, drawing method, exact parts and values, wording, formulas and their sources, the track-drawing helper, limits on counts.

## Calls made for the owner to check

- Python before Arduino, because it already works in a trial and Arduino is not yet proven. *The owner chose Arduino first.*
- Circuits, code, motors, boards, in that order.
- "Any chip" means a good first library plus making your own from a data sheet, not every chip there is.
- "Help me make it" is written-in know-how, not AI, because the assistant is switched off. In stage 1 it covers: light something, spin
  something, move something back and forth, sense something and react, run it from a battery.
- Build's "Draw it" and "Help me make it" stages wait until after this, unless the owner says otherwise.
