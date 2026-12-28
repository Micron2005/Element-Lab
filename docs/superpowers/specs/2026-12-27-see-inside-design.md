# See inside: teaching panel, saved test settings, security update

Status: approved in conversation on 2026-12-27 ("yes go ahead with the fixes and the See inside panel").

## Why

Science Lab began as a way to try web-shooter fluid without paying for materials. It is becoming a place to
test and learn chemistry, then mechanics, electronics and robotics. People should understand what they mix
and make, down to each molecule and atom. Today only Play quests teach. Mixing freely on the Bench gives
numbers and a one-line mechanism.

## Goals

1. Run on a patched Next.js. Clear the other `npm audit` findings that have a non-breaking fix.
2. Bench test settings survive a new run and a reload. All six tests reset today, not only the nozzle.
3. After any Bench run, "See inside" explains that mix:
   - **What happened**: each reaction that ran, and the ones that could have run but did not, with the reason.
   - **The molecules**: every ingredient in 3D, plus anything new the reaction made.
   - **The atoms**: tap one to see what it is, how it bonds, and what it is joined to here.
   - **Why it acts so**: from atoms to the behaviour in the results.
   - **Try this**: change one thing, predict, then see the model's answer.
4. Grade levels (middle, high, college) for everyone, not only beta testers.
5. English and Spanish. No AI key needed. The Assistant stays for follow-up questions.

## Non-goals

The Build page, moving parts, electronics, robotics, VR, new reactions, changes to the simulation's numbers.

## Anti-goals

- **A made-up lesson.** If no rule matches, or an ingredient is user-made, the panel says it does not know.
- **A fake molecule.** Metals and simple salts are repeating patterns. Polymers and proteins are pieces of a
  long chain with open ends. Enzymes and mixed proteins show one typical piece and say so.
- **Teaching a reaction that was blocked as if it happened.**
- **Encouraging dangerous mixes at home.**

## Approaches

| Way | Trade-off |
|---|---|
| **Written lessons keyed by reaction and ingredient (picked)** | Checked, free, offline, bilingual. We write the text once. |
| Ask the AI for a lesson after each run | Covers anything, but needs a key, costs money, and can invent chemistry. |
| Link out to PubChem or Wikipedia | Little work, but does not explain *this* mix and is not at a learner's level. |

3D shapes: the Play viewer works out shapes itself, for eight elements, and draws rings nearly flat.
**Picked:** shapes computed once with RDKit (molecules, chain pieces) or from published crystal structures
(metals, salts), saved in the repo. `scripts/structures/build.py` regenerates them. The app needs nothing new at runtime.

## How it works

- `src/lib/inside/` holds the data and logic, with no React, so the Build page can reuse it.
- `Structure = { kind: "molecule" | "chain" | "crystal" | "ions" | "piece", atoms, bonds }`. The kind picks
  the caption that says what the learner is looking at.
- `insideFor(experiment, result, locale)` returns everything the panel shows.
- Levels: middle shows the plain version; high the standard one; college adds the deeper one.
- Try this: each reaction names one change (remove its key ingredient, or change one condition). The panel runs
  the normal simulator on the changed mix. The answer is therefore the model's, never written by hand.

## Left to the builder

Layout inside the results section, colours for new elements, exact wording.
