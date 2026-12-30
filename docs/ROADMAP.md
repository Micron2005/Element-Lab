# Where Science Lab is going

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
4. **For any project.** What the owner describes from their own projects is an example, never the theme.
5. **No need to know the tool.** The owner on 2026-12-28: "I have a lot of projects where I don't know how to use certain tools, and I have ideas that those
   tools don't have." So every page can be used by someone who has never done it: say what you want to make, get a working start, change it, and
   learn why as you go. An idea that other software can't do is a reason to build it here, not a reason to say no.

## Steps

1. *Approved:* security update; Bench test settings that stay put.
2. **Built:** "See inside" teaching panel, and all 118 elements. Grade levels were removed: the app is no longer aimed at schools. The AI assistant is switched off for now (`src/lib/features.ts`).
3. *Stage 1 built:* **Build**: parametric 3D parts from real materials, including ones made on the Bench; weight, cost, load tests; STL.
   Design: `docs/superpowers/specs/2026-12-27-build-page-design.md`.
   Also built (2026-12-30): a strength test for any shape in every material, with the bend and the load shown in colour and tried changes (`src/lib/strong`). Not built: knocks and drops, heat, wear over time, several parts loaded together.
4. **Built (Machines page):** **Moving parts and fluids**: gears, springs, valves, pressurised reservoirs, nozzles, bearings. Anything that holds
   or moves a fluid can use one from the Bench: force, range, capacity, and safe pressure for the walls.
5. **Electronics**, in the owner's words (2026-12-27): "all the parts and electronics and chips and drivers are just that, virtual parts you can test
   with, like a more advanced Tinkercad." Every one can be placed, connected, powered and tested before anything is bought. A parts library (passives, sensors, drivers, motors, batteries, microcontrollers), circuits that
   run the user's own code on an emulated board, and **circuit board design** (place parts, draw tracks, export for
   manufacture). A circuit that does not work says why and what would fix it: no current limit on the LED, a track too
   thin for the motor, a pin asked for more current than it can give, a short. It starts with common boards and
   grows; it cannot hold every chip.
   *Asked for by the owner on 2026-12-27:* they do not know how to design circuit boards, so the app must teach and guide: say what
   the job needs, suggest the chips and why, help place and connect them, and check each step. "So much better than KiCad."
   Approved on 2026-12-27, in this order: circuits, your own code, coils and motors, circuit boards. *Built:* stage 1, **Circuits**, and stage 2, **your own Arduino code** on a virtual Uno.
   Since then also built: Python on the Pico and the ESP32, every kind of motor, actuator and engine with a library of real ones (**Motors** page), and any circuit board, up to the files for the maker (`docs/superpowers/plans/2026-12-28-motors-actuators-boards.md`).
   Also built: 31 add-on modules in code (screens, light strips, sensors, cards, GPS, keypad and more), each with a finished example circuit, and level shifters.
   Wi-Fi and Bluetooth: a router, a phone with a browser and Bluetooth, web servers and requests, MQTT, ESP-NOW, and two boards that talk. 
   Matching to the real thing: measured motors (Motors), broken test strips (Build), and circuits built over and over with parts that vary (Circuits), with ranges on the results.
   New robots: legs, tracks, balancing on two wheels, drones, grippers and wheels that drive sideways, each with a working example and its own code, and a test that builds the robot 8 times with real differences.
   Pictures: parts, motors, machines, finished boards and robots look like the real things, the last two in 3D (2026-12-30). Build has fine detail: drawn outlines, threads, gears, letters, sunk holes, soft edges.
   Not built: more boards that run code, radio and fast signals on circuit boards. Design: `docs/superpowers/specs/2026-12-27-electronics-and-motors-design.md`.
6. **Built (Robots page):** **Robotics**: parts, motors and code together, on wheels, tracks or legs, balancing, flying, or as an arm with a gripper. Not built: walking on two legs, wind, legs that carry an arm.

### What the owner's projects teach us

The owner said on 2026-12-27: "I don't want this software to be built around my projects. Telling you about my projects is supposed to
help you with how this software needs to work." So a project they describe is turned into general tools here, and is used only to
check that the tools are good enough. Nothing in the app is named after, or limited to, one of them.

A thin motor built into a circuit board (11 mm across, 6 copper layers, under 1 mm) with its magnets, bearings, housing, driver and code
showed that steps 4 to 6 need these, for any size and any job. All are built except bringing in a design made elsewhere:

- **Coils and magnets of any kind**: wound or drawn on a board. From turns, width, gap, layers and copper weight: resistance, pull, turning force, heat.
- **Motors and actuators**, bought or designed: turning force against speed, power used, how hot and for how long, and what a power limit does.
- **Bearings, magnets, shafts and housings** as Build parts, with the load a bearing can take and the gaps between moving parts.
- **Results per job**: "moves this load this far in this time, uses this much, can repeat it this often", for whatever job the person describes.
- **Guided circuit and board design** for people who have never done it: what is needed, which chips and why, checks at every step,
  files a board maker accepts, and the maker's limits (layers, thickness, narrowest track) checked before ordering.
- **Bringing in an existing design** made elsewhere.
- **The person's own code** running on the emulated board and moving the emulated parts.

## New elements

The Elements page already estimates binding energy, decay and half-life for any nucleus. **Built:** it also answers "could I
make this?": which beam and target, what energy, how likely, how long it would last, and what equipment is needed.
These are predictions for study. Making a new element takes a particle accelerator, and the app must say so.
