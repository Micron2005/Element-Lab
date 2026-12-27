# Where Element Lab is going

One place to design, test and understand anything: chemistry, materials, mechanics, electronics, robotics.
Written from the owner's messages of 2026-12-27. Only the items marked *approved* have the go-ahead to be built;
each of the others gets its own design first.

## What makes it special

1. **Down to the atom.** Every material can be opened up: what it is made of, how it bonds, why it behaves as it does.
2. **Test without leaving the app.** Design it, run it, change it, run it again.
3. **Failures say why.** Each failed test names which of these it is:
   - *your design*: what gave way, the numbers, and what to change;
   - *a limit of the app*: something it does not model yet, so the answer is unknown;
   - *a fault in the app*: a bug, with a way to report it.
4. **For any project.** A web shooter with its fluid, reservoir, valve and nozzle is one project, not the theme.

## Steps

1. *Approved:* security update; Bench test settings that stay put.
2. **Built:** "See inside" teaching panel, and all 118 elements. Grade levels were removed: the app is no longer aimed at schools. The AI assistant is switched off for now (`src/lib/features.ts`).
3. **Build**: parametric 3D parts from real materials, including ones made on the Bench; weight, cost, load tests; STL.
4. **Moving parts and fluids**: gears, springs, valves, pressurised reservoirs, nozzles. A launcher project joins the
   fluid from the Bench to a designed body: force, range, strand thickness, capacity, and safe pressure for the walls.
5. **Electronics**: a parts library (passives, sensors, drivers, motors, batteries, microcontrollers), circuits that
   run the user's own code on an emulated board, and **circuit board design** (place parts, draw tracks, export for
   manufacture). A circuit that does not work says why and what would fix it: no current limit on the LED, a track too
   thin for the motor, a pin asked for more current than it can give, a short. It starts with common boards and
   grows; it cannot hold every chip.
6. **Robotics**: parts, motors and code together.

## New elements

The Elements page already estimates binding energy, decay and half-life for any nucleus. The next version asks "could I
make this?": which beam and target, what energy, how likely, how long it would last, and what equipment is needed.
These are predictions for study. Making a new element takes a particle accelerator, and the app must say so.
