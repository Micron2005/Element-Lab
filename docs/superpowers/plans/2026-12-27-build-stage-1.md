# Build page, stage 1: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** `/build` lets a person make quick parts, choose material and making, join them, test them, fix them, save them and
download STL; Bench results can be used there as a fluid or a material.

**Architecture:** A `Design` (plain JSON, sizes kept as typed text) is resolved to numbers in mm by pure code. Shapes are built
from the resolved design in a web worker with manifold-3d. Pressure, spray, load and making checks are pure functions of the
resolved design. Fit uses the worker. The 3D view (three.js) only draws meshes and is loaded separately.

**Tech stack:** Next 16.5.3, React 19, manifold-3d 4.0.0, three 0.188.0, Vitest 4.

**Spec:** `docs/superpowers/specs/2026-12-27-build-page-design.md`

**How it is run:** natively in one session; the owner approved stage 1 on 2026-12-27.

## Global constraints

- Never a confident wrong answer: outside a formula's range the result is `unknown` with the reason, never a pass.
- Margin 4 for pressure, 2 for load; droop limit 1/20 of the length; "force stays on" starts as yes.
- Weak end of every range. Every number has a source link or is marked as the app's own estimate.
- 50 saved designs; STL in mm; 3D code only on `/build`, under 600 KB compressed; view update under 100 ms for 50 steps.
- English and Spanish; 44 px targets; 0 axe findings; no sideways scroll at 390 px; works without WebGL.
- localStorage keys start `elementlab.build`. No existing stored format changes.

## Changes to the spec, from the research

- Strength between printed layers uses the measured value from the maker's data sheet where there is one (PLA 17 of 51 MPa, PETG
  18 of 47, ABS 25 of 33). For PLA and PETG that is lower than the spec's "half". Where there is none, one third is used and marked as an estimate.
- Cast and moulded allowance is 1/1.25, the casting factor in 14 CFR 25.621.
- Long-term strength is sourced for acrylic and wood. Other plastics use a quarter of the quick strength, marked as an estimate.

## Review focus

1. A cap or nozzle joined to a tube whose length or bore then changes: it must move with the tube, and Pressure must fail or refuse if it no longer fits.
2. A size left empty, zero, negative, huge or naming something deleted: named error on that step, last good shape stays, tests refuse.
3. Opening a damaged or hostile design file or link: refused or cleaned, never replaces the current design.
4. A Bench mix whose ingredient no longer exists, or with unknown thickness: the test says unknown.
5. Two tabs, a full store or blocked storage: a message and the file download still work.

## Files

`src/lib/build/`: `types.ts`, `expr.ts`, `parts.ts` (kinds, sizes, limits, defaults), `resolve.ts`, `shape.ts` (Manifold), `worker.ts`,
`engine.ts` (talks to the worker), `materials.ts`, `mixes.ts`, `vessel.ts`, `pressure.ts`, `spray.ts`, `load.ts`, `fit.ts`, `making.ts`,
`fix.ts`, `doc.ts` (edits, units, sanitising), `store.ts`, `stl.ts`, `starters.ts`. Tests sit beside each.
`src/components/build/`: `BuildTool.tsx`, `BuildView.tsx`, `StepsPanel.tsx`, `SizesPanel.tsx`, `TestsPanel.tsx`, `build.css`.
`src/app/build/page.tsx`; `src/lib/i18n/messages/build.ts`.

## Tasks

- [x] **1. Proof.** Worker + wasm load from a production build. Test: Playwright opens the page and reads a volume.
- [x] **2. Sizes.** `evaluate(text, names) -> {value} | {error}`; `resolveNames`. Tests: `wall * 2`, brackets, unary minus, unknown name, loop, `1/0`, empty, `1e999`.
- [x] **3. Parts and shapes.** `resolveDesign(design) -> ResolvedDesign`; `buildDesign(module, resolved)`. Tests: exact volume of each kind within 0.2 %, seat follows the tube, hole outside the part is an error, a part cannot use itself, 50 steps under 100 ms.
- [x] **4. Materials and making.** `strengthOf(material, making)`; `checkMaking`. Tests: every pair has numbers and a source; 6061 moulded becomes A356; closed tank cut fails.
- [x] **5. Pressure.** `testPressure`. Tests: thick cylinder against Lamé, thin limit `pr/t`, sphere, flat plate, cap push-off, layer direction, port, unsealed, attack, TPU and wood refused.
- [x] **6. Load.** `testLoad`. Tests: six beam cases by hand, bracket, hole, layer direction, stubby bar refused.
- [x] **7. Spray.** `testSpray` (best shot, wanted shot). Tests: a thick glue mix, unknown thickness, thin fast fluid uses turbulent friction, best shot never above safe pressure.
- [x] **8. Fit and fixes.** `testFit`; `suggestFixes`. Tests: every offered fix passes when run again.
- [x] **9. Saving.** Store, files, undo, units, STL, share link. Tests: round trip, 50 limit, full store, bad files, inches to mm keeps formulas only when still right, STL volume equals shape volume.
- [x] **10. Page.** Steps, sizes, view, tests, starters, reports. Browser check at 390 and 1280 px, EN and ES, with and without WebGL.
- [x] **11. Bench link.** "Use in Build" as fluid or material, with the reason when refused.
- [x] **12. Atoms.** PLA, PETG, ABS, polycarbonate, TPU, acrylic, austenite shapes; Look inside from the material panel.
- [x] **13. Finish.** Menu, home card, README, ROADMAP, full checks, one fresh reviewer over the branch. The reviewer proved 15 faults and noted 2 more. All 17 are fixed; `honest.test.ts` covers the ones a unit test can reach.
