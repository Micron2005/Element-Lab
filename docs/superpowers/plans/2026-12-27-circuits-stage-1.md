# Circuits, stage 1: plan

**Goal:** a page where virtual parts are wired, run and tested, and every failure says why and offers a checked fix.
**Spec:** `docs/superpowers/specs/2026-12-27-electronics-and-motors-design.md` (approved 2026-12-27, order: circuits, code, motors, boards).
**Shape:** pure library in `src/lib/circuit/` (no React), page in `src/components/circuit/`, simulation in a worker.

- [x] **1. Engine** `engine.ts`: node voltages, Newton, steps that shrink at events. Heat, limits and breakage for every part.
  *Proof:* textbook answers, and 30 circuits within 2 % of ngspice (`spice.data.json`, made once by a script).
- [x] **2. Parts** `catalog.ts`, `models.ts`: about 50, each with pins, values, limits, data-sheet link. *Proof:* every part tested at its limit.
- [x] **3. Your own parts** `own.ts`: pins, limits and a behaviour typed from a data sheet.
- [x] **4. Checks** `check.ts`: wiring mistakes in plain words, before anything runs.
- [x] **5. Tests** `tests.ts`: does it work, will anything burn, how long will the battery last.
- [x] **6. Fixes** `fix.ts`: each one applied to a copy and tested again before it is offered.
- [x] **7. Ready-made and "Help me make it"** `starters.ts`, `make.ts`.
- [x] **8. Saving, files, links** `clean.ts`, `store.ts`, `share.ts`. Everything opened is checked as untrusted.
- [x] **9. Page**: parts drawn as they look and as symbols, wiring by touch and by list, live readings, tests, "Look inside".
- [x] **10. English and Spanish, menu, home card, README, ROADMAP.**
- [x] **11. Browser checks**: accessibility, phone, speed at 40 parts, two tabs, blocked storage. Then one fresh reviewer.

**Watch for:** a pass when a part's behaviour is not modelled; a circuit the engine cannot settle (must say "limit of the app", never a number);
parts with nothing connected; loops of wires; two supplies; a design opened from a link with absurd values.
