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
3. *Approved, stage 1 in progress:* **Build**: parametric 3D parts from real materials, including ones made on the Bench; weight, cost, load tests; STL.
   Design: `docs/superpowers/specs/2026-12-27-build-page-design.md`.
4. **Moving parts and fluids**: gears, springs, valves, pressurised reservoirs, nozzles. A launcher project joins the
   fluid from the Bench to a designed body: force, range, strand thickness, capacity, and safe pressure for the walls.
5. **Electronics**: a parts library (passives, sensors, drivers, motors, batteries, microcontrollers), circuits that
   run the user's own code on an emulated board, and **circuit board design** (place parts, draw tracks, export for
   manufacture). A circuit that does not work says why and what would fix it: no current limit on the LED, a track too
   thin for the motor, a pin asked for more current than it can give, a short. It starts with common boards and
   grows; it cannot hold every chip.
   *Asked for by the owner on 2026-12-27:* they do not know how to design circuit boards, so the app must teach and guide: say what
   the job needs, suggest the chips and why, help place and connect them, and check each step. "So much better than KiCad."
6. **Robotics**: parts, motors and code together.

### First motor and electronics project: a moving mask lens

Asked for by the owner on 2026-12-27. Not designed or approved yet; needs its own design. It joins steps 3 to 6, and needs from each:

- **Coil board:** 11 mm across, 6 copper layers in one board no thicker than 1 mm, made by a board maker. Draw the coil from a few
  numbers (turns, track width, gap, layers, copper weight); work out resistance, magnetic pull, turning force, and heat.
- **Magnets, bearings and a full housing** as Build parts, with the gap between magnet and coil as a tested size.
- **Tests:** turning force, load the bearing can take, power used, how hot it gets and how long it can stay on, and what a power limiter does.
  Results are given per job: "opens the lens in 0.2 s, uses this much, can do it this many times a minute".
- **Driver board:** the owner has a driver design to bring in. The app says which chips are needed and why, and checks the board.
- **Code** that runs on the emulated board and moves the emulated lens.
- Files a board maker accepts.

Rough hand estimate to check the design against: with 0.2 to 0.4 tesla at the coil, about 0.15 to 0.35 mN·m at half a watt. That can move a light,
balanced lens but not a stiff or heavy one, so gearing or a wider coil may be needed.

## New elements

The Elements page already estimates binding energy, decay and half-life for any nucleus. The next version asks "could I
make this?": which beam and target, what energy, how likely, how long it would last, and what equipment is needed.
These are predictions for study. Making a new element takes a particle accelerator, and the app must say so.
