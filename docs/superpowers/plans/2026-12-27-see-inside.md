# See inside Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Patch the framework, keep Bench test settings, and explain every Bench mix down to its atoms.

**Architecture:** Pure data and logic in `src/lib/inside/`, one panel component in the Bench results, and a 3D viewer shared with Play. Shapes are generated offline and committed.

**Tech Stack:** Next.js 16.5.3, React 19.3, TypeScript, Vitest, RDKit (offline script only).

**Spec:** `docs/superpowers/specs/2026-12-27-see-inside-design.md`

## Global Constraints

- Every user-facing string in English and Spanish; `npm run i18n:scan -- --strict` reports 0 findings.
- Tap targets at least 44px, controls labelled, reduced motion respected, no sideways scroll at 390px.
- Existing `elementlab.*` storage keys keep their names and formats.
- No simulation number changes.
- No new runtime dependency.

## Review Focus

1. A mix with only user-made ingredients: says it does not know; no crash (Task 4).
2. A blocked reaction: listed as "did not happen" with its reason; its lesson is not shown as fact (Task 4).
3. An ingredient that is only in the bath: appears among the molecules (Task 4).
4. Corrupt or out-of-range saved settings: defaults or clamped values (Task 2).
5. Dragging the 3D view must not select an atom; a tap must (Task 5, browser).

---

### Task 1: Security update
**Files:** `package.json`, `package-lock.json`
- [ ] `next` and `eslint-config-next` to `16.5.3`; `npm audit fix`; vitest to a patched release.
- [ ] `npm test`, `npm run lint`, `npm run build` pass; record what `npm audit` still lists.
- [ ] Commit.

### Task 2: Test settings persist
**Files:** Create `src/lib/bench/testSetups.ts` + test; modify `ShootTest.tsx`, `BenchTests.tsx`
**Produces:** `loadTestSetup(id)`, `saveTestSetup(id, setup)`, `parseTestSetups(raw): TestSetups`, `TEST_LIMITS`; key `elementlab.bench.testSetups`.
- [ ] Tests: round trip; garbage JSON gives defaults; `nozzleMm: 999` clamps to 10; an unknown surface falls back; one bad field keeps the others.
- [ ] Implement; controls read ranges from `TEST_LIMITS`. Browser: 2 mm nozzle survives a re-run.
- [ ] Commit.

### Task 3: Shapes
**Files:** Create `scripts/structures/build.py`, `src/lib/inside/structures.data.json`, `src/lib/inside/structures.ts` + test
**Produces:** `structureFor(id): Structure | undefined`, `Structure`, `StructureKind`, `ElementSymbol`, `neighborsOf(structure, atomIndex)`.
- [ ] Tests: every library ingredient has a structure; every bond joins real atoms at a plausible length; no two atoms overlap; known counts (glycerol C3H8O3, water H2O, sulfur S8); octahedral neighbours in NaCl.
- [ ] Implement and commit.

### Task 4: Lessons and logic
**Files:** Create `src/lib/inside/lessons.ts`, `src/lib/inside/index.ts`, `src/lib/i18n/data/es/inside.ts` + tests; modify `scripts/i18n-scan.mjs`
**Produces:** `insideFor(experiment, result, locale): InsideView`, `predictChange(experiment, change, locale)`, `elementLesson(symbol, locale)`.
- [ ] Tests: every reaction, element and product has EN and ES text; blocked never appears in `happened`; bath included; custom ingredient is `unknown`; every preset yields a `tryThis` whose result is `simulate()`'s.
- [ ] Implement and commit.

### Task 5: Panel and viewer
**Files:** Create `Structure3D.tsx`, `SeeInside.tsx`, `inside.css`; modify `Molecule3D.tsx`, `BenchTool.tsx`
- [ ] `Structure3D` renders any `Structure`; `Molecule3D` keeps its behaviour through it.
- [ ] Panel sits after "watch it happen". Browser check: phone and desktop, English and Spanish, axe.
- [ ] Commit.

### Task 6: Levels for everyone
**Files:** `beta.ts`, `beta.test.ts`, `messages/beta.ts`, `LearnCard.tsx`, `PlayTool.tsx`, `DisplaySettings.tsx`
- [ ] `BetaFeatureId` loses `grade-levels`; an old stored value for it is ignored. Default level stays `high`, so nobody loses a quest without being told: higher ones stay under "higher level".
- [ ] Full checks, then commit and push.
