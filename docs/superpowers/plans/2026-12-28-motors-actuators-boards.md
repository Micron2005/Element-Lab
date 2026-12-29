# Motors, actuators and boards

**Goal:** pick any motor, engine or actuator from a library, or design your own at any size, give it any job, and learn whether it manages, what it
uses, what fails first and what would make it better. Design any circuit board, including one whose copper is the motor's coil.
**Spec:** `docs/superpowers/specs/2026-12-27-electronics-and-motors-design.md`, stages 3 and 4. This plan adds the library the owner asked for on 2026-12-28.
**Status:** the owner left the order to us on 2026-12-28 ("Do however you think is best"). Steps 0 to 2 are done; results below.

## In the owner's words (2026-12-28)

- "I need to be able to design my board, it is technically a circuit board, and ... design a motor that small and see how it works, how much
  power it consumes ... what to do to make it better, see what fails."
- "We can implement a library of all kinds of motors, from car engines, to servo motors, to the coil board motor of one's personal design."
- "Actuators should be added as well, a whole library of them."
- "I want to be able to make my own motors and engines and stuff and test them out."
- "You are taking my examples and making the design centered around that ... they are simply just examples."

## The rule that comes first: any project, not one

- No starter, default size, wording or test in the app is taken from one of the owner's projects.
- Every formula and screen is tried on at least three very different cases: something the size of a coin, something hand-sized, something car-sized.
- Nobody has to know the trade first. Each page starts with "what do you want it to do?" and gives a working start to change, with the reason for each choice.
- A part that only makes sense for one project is not built. What it needs is built as a general tool instead.
- Step 0 clears what is left: the Lab page still opens on a silk glue, and its list of ready formulas starts with two silk ones.

## What the person gets

**1. The library.** Each entry is modelled on a real product with a link to its data sheet. Anything missing can be added by typing in its data sheet.

| Family | First entries |
|---|---|
| Electric motors | small brushed, geared, vibration, brushless (drone, gimbal, wheel hub), steppers in four sizes, electric car |
| Servos | micro, standard, strong, continuous |
| Actuators that push or pull | solenoid, latching solenoid, voice coil, screw actuator, linear stepper, lifting magnet |
| Actuators that turn a little | rotary solenoid, a coil that swings a magnet |
| Actuators without a motor | air cylinder, hydraulic cylinder, air muscle, memory-metal wire, piezo stack and bender |
| Engines | model aircraft, lawn mower, motorcycle, petrol car, diesel, V8 |

**2. A job for it.** Turn, lift, push, hold, spin or drive something: how heavy, how far, how fast, how often. The answer is yes with so much to
spare, or no and which of force, speed, heat, strength or energy stops it. Gears, pulleys, levers and screws can go between.

**3. What it uses and what fails.** Power in, useful power out, heat, temperature after a second, a minute and an hour, battery or fuel used. Jam it,
overload it or run it too long, and see what gives way first. Power limits (fuse, driver limit, limit in the code, thermal cut-out) are tested too.

**4. Make your own, the main thing.** Start from nothing, or open a real one from the library and change it.
- *Motors and actuators:* coils (wound, or drawn in the copper of a board), magnets, gap, bearings, shaft and housing, at any size.
- *Engines:* bore, stroke, number of cylinders, compression, valves, fuel, two or four strokes, petrol or diesel, turbo or not. Gives turning force and
  power at every speed, fuel used, heat, and what fails: knocking, a piston moving too fast, a rod or wall too weak, overheating.
- "Make it better" tries changes and offers only those that tested better, with what each costs.

**5. Any circuit board.** A third look at the same circuit, beside Real and Diagram: shape, size, layers, parts, tracks, holes. It says which chips
the circuit needs and why, checks each step, and ends in the files a board maker accepts. A coil is just one thing copper can be.

Electric motors and actuators can be placed in Circuits, wired to a driver and moved by the person's own code. Shafts, housings and levers open in Build.
Engines, car motors and anything above 60 V can be given jobs but not wired up.

## Ways to do it

| Way | Trade-off |
|---|---|
| **Make your own first, with real ones beside it, then the full library, then boards (recommended)** | What the owner wants most comes first. A few real motors and engines come along from the start, because every design needs something real to be compared with. |
| The full library first | Useful to everyone at once, but making your own waits. |
| Boards first | Soonest to files for a board maker, but nothing would yet show that the motor on the board works. |

## How sure the answers are

- **Bought motors and actuators** follow their data sheets, so they are as good as those.
- **Library engines** follow published power curves.
- **Home-made engines and motors** are worked out from their sizes: see the trial results.
- With iron inside: see the second trial. The app shows how far off each kind was, and calls anything closer than that "too close to call".

## Trial results (2026-12-28)

**Motors without iron in the coils: pass on force, resistance only partly checked.** Voltage per speed (the same thing as force per amp), nothing adjusted
to the machines:

| Machine | Measured | Worked out |
|---|---|---|
| Durham, 12 round coils, 45 cm across | 11.03 V a coil at 100 rpm | 10 % high |
| Brunel, 12 wedge coils, 20 cm | 36.3 V top at 375 rpm | 8 % low |
| Cracow, 21 coils, 28 poles, 62 cm | 61.8 V at 206 rpm | 11 to 13 % high |
| Durham solar car, 38 cm (magnet strength not published) | 42.2 V a coil at 1000 rpm | 6 % low to 13 % high |
| Guionics board, 4 cm (air gap not published) | 6450 rpm a volt | 6 % to 23 % off for gaps of 0.5 to 1.5 mm |

No complete measured machine of coin size was found, so small ones are the least certain. No published machine gave enough to test resistance blind.

**Engines: pass for most, not for all.** The first model, saved before any figure was collected, had 13 of 32 figures within 15 %. Corrected on those 16
engines and frozen, it had 17 of 28 on 14 engines it had never seen. Then set on all 30; the error below comes from hiding each engine in turn.

| Kind | Typical miss | Worst | What the app says |
|---|---|---|---|
| Four-stroke petrol, 25 cc to V8, turbo or not | 3 to 10 % | 20 % | give or take 20 %, turbo 15 % |
| Turbo diesel | 16 % | 22 % | give or take 25 % |
| Two-stroke with a tuned pipe | 7 % | 10 % | give or take 15 % |
| Two-stroke garden tools | 24 % | 28 % | give or take 30 % |
| Other two-strokes, diesels without a turbo | 50 % and more | 94 % | "not proven yet" |

The 15 % asked for in step 2 is therefore not met by every kind. Boost of two diesels and compression of five two-strokes were assumed.

## Second trial: iron in the coils (2026-12-28)

The formulas were frozen first, then compared with published machines. **The first version was not good enough**, so each was corrected
once and compared again. What was used to correct is named, because agreement with that part proves nothing.

| Kind | Frozen, never adjusted | What was changed | After |
|---|---|---|---|
| Solenoids (Ledex, 7 sizes) | 28 % weak at lasting current, 79 % weak at ten times that power | New method for full iron, four numbers set on 3 sizes | On the 4 other sizes: 10 % weak on average, 8 in 10 between 40 % weak and 25 % strong |
| Loudspeaker coils (B&C, 11) | 12 % weak, from -22 to +2 % | Height of the field | -10 to +14 % |
| Lifting magnets (8) | +3 and +48 %, three "do not fit" | As solenoids | 5 between -52 and +45 %, others still not comparable |
| Brushless motors (22 on sale) | Only 2 could be built from the app's guess of the iron, both a quarter slow | Teeth sized so the published wire fits; then speed and resistance each set once on all 22 | Most within 15 %, worst -35 and +66 % |
| Two NASA test motors | +16 and +5 % | The same change as above | -6 and -5 % |
| Motor with brushes (1) | none | Brush pressure | Speed 3 % low, own friction only a third of the measured |

Still weak: the width of teeth in bought motors is never published, so those 22 test the whole less than they seem to. Magnets that swing beside
a coil were compared with nothing. Steppers take their force from what makers publish for a size (within 25 %), not from their inside.

## Steps

Each part is shown to the owner before the next begins.

**Part A: make your own and test it**
- [x] **0.** The Lab page and its list open on something general.
- [x] **1. Motor trial, reported before going on.** Compute at least three published coreless motors of different sizes and compare with what was measured.
  *Passes when:* force per amp and resistance are within 15 %.
- [x] **2. Engine trial, reported before going on.** Compute at least six published engines, from a model aircraft to a V8 and a diesel.
  *Passes when:* turning force and power are within 15 %. If either trial fails, the page says that kind is unproven, or it waits.
- [x] **3.** One way to describe anything that moves: force and speed at any input, power, heat, what breaks it.
- [x] **4.** The test bench: give it a job, gears between, temperature over time, jam it, what fails first, tested fixes. *Proof:* worked examples from
  textbooks, from a vibration motor to a car on a hill.
- [x] **5.** Make a motor or actuator: pulls, swings, spins flat, spins round, steps, holds.
- [x] **6.** Make an engine. A few real ones beside it.
- [x] **7.** "Make it better", with every suggestion tested.

**Part B: the full library, and everything joined**
- [x] **B1.** All families in the table, and "add your own from a data sheet". *Proof:* each entry gives back its own data sheet within 10 %.
- [x] **B2.** Electric ones into Circuits with a driver and code; shafts, housings and pistons into Build.

**Part C: any circuit board**
- [x] **C1.** The Board look: shape, layers, placing parts, tracks by hand, with help for simple boards. Coils from part A as real copper.
- [x] **C2.** Checks: track width against current and heat, gaps, holes, edges, the board against its circuit, and the board maker's limits.
- [x] **C3.** Guidance: what the job needs, which chips and why.
- [x] **C4.** Files for the maker (Gerber, drill, parts list), read back in and compared before the download is offered. *Proof:* a separate free
  Gerber viewer shows the same board.
