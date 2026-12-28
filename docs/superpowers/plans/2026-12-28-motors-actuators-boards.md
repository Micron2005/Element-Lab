# Motors, actuators and boards

**Goal:** pick any motor, engine or actuator from a library, or design your own at any size, give it any job, and learn whether it manages, what it
uses, what fails first and what would make it better. Design any circuit board, including one whose copper is the motor's coil.
**Spec:** `docs/superpowers/specs/2026-12-27-electronics-and-motors-design.md`, stages 3 and 4. This plan adds the library the owner asked for on 2026-12-28.
**Status:** waiting for the owner's approval. Nothing here is built.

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
- **Home-made engines** are worked out from their sizes. A first rough trial, one rule for all with nothing adjusted, came within 21 % on turning force and
  36 % on power for a 163 cc single, a 1.8 L four and a 6.2 L V8 (makers' figures quoted from memory, to be looked up). It left out valves and
  tuned intakes, which is where the two car engines were too low. Not good enough to ship; step 2 has to improve it.
- **Home-made motors** are worked out from the magnets' field through the coils. A first trial of the sums ran and gave believable numbers in a few
  seconds, but **has not been compared with a real motor**. Step 1 does that first. Results are shown as a range, not one number.
- Coils and magnets in air only. With iron in the coil the app says "can't tell" until that is modelled too. A real motor with iron that is
  only changed a little (more turns, stronger magnets) can be worked out from its own data sheet.

## Steps

Each part is shown to the owner before the next begins.

**Part A: make your own and test it**
- [ ] **0.** The Lab page and its list open on something general.
- [ ] **1. Motor trial, reported before going on.** Compute at least three published coreless motors of different sizes and compare with what was measured.
  *Passes when:* force per amp and resistance are within 15 %.
- [ ] **2. Engine trial, reported before going on.** Compute at least six published engines, from a model aircraft to a V8 and a diesel.
  *Passes when:* turning force and power are within 15 %. If either trial fails, the page says that kind is unproven, or it waits.
- [ ] **3.** One way to describe anything that moves: force and speed at any input, power, heat, what breaks it.
- [ ] **4.** The test bench: give it a job, gears between, temperature over time, jam it, what fails first, tested fixes. *Proof:* worked examples from
  textbooks, from a vibration motor to a car on a hill.
- [ ] **5.** Make a motor or actuator: pulls, swings, spins flat, spins round. A few real ones beside it.
- [ ] **6.** Make an engine. A few real ones beside it.
- [ ] **7.** "Make it better", with every suggestion tested.

**Part B: the full library, and everything joined**
- [ ] **B1.** All families in the table, and "add your own from a data sheet". *Proof:* each entry gives back its own data sheet within 10 %.
- [ ] **B2.** Electric ones into Circuits with a driver and code; shafts, housings and pistons into Build.

**Part C: any circuit board**
- [ ] **C1.** The Board look: shape, layers, placing parts, tracks by hand, with help for simple boards. Coils from part A as real copper.
- [ ] **C2.** Checks: track width against current and heat, gaps, holes, edges, the board against its circuit, and the board maker's limits.
- [ ] **C3.** Guidance: what the job needs, which chips and why.
- [ ] **C4.** Files for the maker (Gerber, drill, parts list), read back in and compared before the download is offered. *Proof:* a separate free
  Gerber viewer shows the same board.
