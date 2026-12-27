# Build: design a real part, choose its material, test it, and find out why it fails

Status: draft for the owner's approval. The owner chose "all three ways" on 2026-12-27.

## Why

The owner wants one place to design and test anything without leaving the app, starting with their own web shooter:
a body that holds fluid and sprays it with as much force, thickness and capacity as is realistic. They want real
errors that say why something fails, and whether the software is at fault. Long term they want CAD that is special in
its own way. The app can already mix a fluid and shoot it from an ideal nozzle. It has no parts, no metals or
printer plastics, and nothing that says whether a container bursts.

In the owner's words: "sometimes you just need something quick and sometimes you need to work on your own design and
sometimes you dont know how to make something."

## Goals

1. Three ways to make a part, all producing the same kind of part, so a person can switch at any point:
   - **Quick parts**: pick a tube, tank, nozzle, plate, box or bracket and type its sizes.
   - **Draw it**: draw a flat outline, then pull it into 3D, spin it round, or cut with it.
   - **Help me make it**: say what it must do; the app works out the sizes and shows how.
2. Real materials, including solids made on the Bench. "Look inside" shows their atoms.
3. Tests that name the cause: *your design*, *a limit of the app*, or *a fault in the app*. A design failure gives the
   numbers and a fix that has been checked by running the same test again.
4. A fluid from the Bench can be loaded into a designed cartridge and nozzle and shot.
5. Weight, material cost, and an STL file to make the part.
6. English and Spanish, keyboard and touch, no account, no AI key.

## Non-goals (for this design)

Triggers, valves, springs, pistons and anything that moves (next step on the roadmap); electronics; robots; VR; AI;
several people editing together; STEP files; rounding 3D edges; free-form sculpted surfaces.

## Anti-goals

- **A confident wrong answer.** If a shape is outside what a test's formula covers, the test says so and gives no pass.
- **Three separate tools.** One design, one list of steps, three ways in.
- **A web-fluid app.** The cartridge is one starter project beside a wall bracket and a parts box.
- **Encouraging someone to pressurise a home-made container on trust.**

## Approaches

| Way | Trade-off |
|---|---|
| Quick parts only | Fast to learn, and the app knows what each part is for. Unusual shapes are hard. |
| Draw and pull only | Most freedom; slower to learn. |
| Describe it only | Helps beginners; covers only the jobs the app knows. |
| **All three over one list of steps (picked by the owner)** | More to build, so it ships in stages. |

Shape engine, the builder's side of the choice:

| Engine | Trade-off |
|---|---|
| **manifold-3d 4.0.0 (picked)** | Apache-2.0, about 250 KB compressed. Joins, cuts, extrudes, spins, measures volume and gaps. Curves are many small flats. No STEP, no edge rounding. |
| OpenCascade (replicad) | True curves, STEP and edge rounding, but about 49 MB unpacked and LGPL. |

Checked in a scratch copy: a cartridge, an L bracket and a spun profile took 21 ms in total, with volumes right to 0.05%.
Designs are saved as steps, not triangles, so a second engine can be added later without losing anyone's work.

## What people see

Page `/build`, "Build" in the menu after Bench, and a card on the home page.

```
[Quick part] [Draw it] [Help me make it]        Undo  Redo  Save as…  Download
PARTS AND STEPS      3D VIEW                    SELECTED STEP
Cartridge            drag to turn, pinch/scroll Outside width  24 mm
 1 Tube              to zoom, Front/Top/Side,   Wall          1.5 mm
 2 Hole              cut-away slider            Material      PETG, 3D printed
Nozzle                                          Weight, cost  [Look inside]
TEST   Load | Fit | Can it be made? | Pressure | Spray
```

On a phone the three areas stack: view, sizes, steps, tests. Every size can be typed; nothing needs dragging.

**Empty page:** the three ways, plus starter projects: wall bracket, box with lid, pressure bottle with a nozzle.

### One design, one list of steps

- A design has parts. A part has a material, how it is made (3D printed, cut, moulded; see below), a position, and steps.
- A printed part also has a "this way up" direction. A wooden part has a grain direction. Both change its strength.
- Parts are taken as solid all the way through. If someone says they will print with a hollow infill, strength tests say they can't tell.
- **Joins:** where two parts meet, the person picks one piece, glued, screwed together, push-fit or loose. Only the first three count
  as sealed and held. Glue strength or thread size is part of the join, so the join can be tested as well as the walls.
- A step is a quick part, a pulled outline, a spun outline, a hole, or another part joined or cut away.
- Clicking a step shows its sizes. Changing one rebuilds everything after it. Steps can be reordered, hidden, deleted.
- From stage 1, sizes can have names and simple sums (`wall * 2`), so one change can drive several.
- **Steps as text (stage 2):** the same list can be viewed and edited as text, one step per line
  (`tube outside=24 wall=1.5 length=60`). A bad line is named, with what was expected, and the last good shape stays.
- A step that cannot be built is marked with the reason ("this hole is outside the part"). Later steps are paused.

### Quick parts

Tube, closed tank (round, flat or domed ends), nozzle, cap, solid bar, plate, box, lid, L bracket, ring, hole. Each has sensible
starting sizes, limits, and one line saying what it is for. A cap or nozzle can be sized from the tube it fits, for the join chosen.

### Draw it

- Choose a flat face of the part, or front/top/side. Draw lines, arcs, circles and rectangles on a grid.
- Points snap to the grid, to each other, and to level or upright. Lengths and angles can be typed at any time.
- Pull (with a height), spin (with an angle), or cut. Corners in the outline can be rounded.
- An outline must be closed and not cross itself. If not, the exact gap or crossing is highlighted.
- No automatic constraint solving in this design: a typed length moves the end of that line only, and the screen says so.

### Help me make it

Pick a job or type a few words to find one. The first jobs:

| Job | Asks | Makes |
|---|---|---|
| Hold a liquid under pressure | how much, what pressure, widest it can be, material | cartridge with worked-out walls |
| Spray a fluid | which Bench fluid, how far, how thick a strand | nozzle, and the pressure it needs |
| Hold a cartridge and nozzle together | the two above | the matched pair |
| Hold up a weight | weight, how far it sticks out, material | bracket |
| Put something in a box | size of the thing, gap, lid or not | box and lid |

Each question has a "Not sure" choice that fills in a stated default. The answer shows the working in plain words, with the
sums under "Go deeper", then adds ordinary steps the person can edit. If no material or size can do the job, it says which
request is the problem and the nearest thing that works. An unknown job gets "The app doesn't know how to make that yet"
and the other two ways. It never guesses.

### Materials

- First set: PLA, PETG, ABS, nylon, polycarbonate, TPU, acrylic; aluminium 6061-T6, mild steel, stainless 304, brass, titanium
  Ti-6Al-4V; pine and birch plywood. Each has strength, stiffness, density, softening temperature, cost, thinnest sensible
  wall for each way it can be made, and a source link. Where sources give a range, tests use the weak end. It also has strength under a
  load that never lets up, because plastics slowly give way far below their quick-test strength.
- 3D-printed parts are weaker between layers. Tests use half the strength across layers, work out which way the force runs from
  "this way up", and say so. Wood does the same with its grain.
- **Liquids and plastics:** a table of which Bench liquids attack which materials. A known attack is a failure. An unknown pair is
  reported as unknown, never as fine.
- **From the Bench:** one "Use in Build" button with two uses.
  - *As a fluid*, for any mix with a known thickness.
  - *As a material*, only when the result is a solid with a strength above zero. Fibres, films and glues are refused with the reason:
    the strength of a drawn thread is not the strength of a wall. Stiffness, softening, layer strength and cured density are
    unknown there, so weight and any test that needs them say so.
- **Look inside** reuses the 3D atom viewer and element cards. The plastics, stainless steel (a different pattern from plain iron) and
  cellulose for wood need new shapes made by the existing script. Alloys show the main pattern and list the rest.

### How it is made

Asked for by the owner: choose whether a part is 3D printed, cut or moulded, so the app knows better how it might fail. It is
chosen right beside the material, and changing it runs the tests again.

| Made by | What the tests change | How it tends to fail | What "Can it be made?" checks |
|---|---|---|---|
| **3D printed** | half strength between layers, in the direction the part is printed | splits along a layer; liquid seeps between layers | wall against nozzle width, printer size, gaps |
| **Cut** from a sheet or block | full strength of the stock; wood by its grain; sharp inside corners raise the stress | cracks from an inside corner or a hole; wood splits along its grain | real sheet thicknesses, tool can reach, inside corners a round tool can make; a closed hollow must be two joined pieces |
| **Moulded** or cast | the strength of the moulded or cast grade, with an allowance for hidden bubbles | cracks at a bubble, at a sudden change of thickness, or where two flows met | even walls, sloped sides so it comes out, a closed hollow must be two joined pieces |

- Only real pairs are offered. Plywood can only be cut. Aluminium 6061 is cut; choosing a mould switches to a casting alloy with its own
  numbers, and says so. Bench solids start as moulded, since they are mixed and left to set.
- A failed test names the way it was made when that is the cause: "It splits between two printed layers. Print it lying down, or cut it
  from solid." Any other way offered as a fix has been run through the same test first.
- Allowances for layers, corners and bubbles each have a source, or are marked as the app's own estimate.

### Tests

| Test | Covers | Says "the app can't test this yet" when |
|---|---|---|
| Pressure | closed round tanks and tubes, thick or thin walls, flat or domed ends, small round ports, and **whether the end is pushed off its join** | the sealed part was drawn, cut into another shape, or a join is push-fit or loose |
| Spray | Bench fluid + cartridge + nozzle (see below) | the fluid has no known thickness, or the nozzle was drawn |
| Load | solid bars, plates and L brackets, fixed at one end or both, with the weight at the tip or spread out, and small round screw holes: does it break, and does it bend too far | any other shape (until stage 4), or a material that stretches too much for the formulas, such as TPU |
| Fit | any parts: overlap, smallest gap | never |
| Can it be made? | the checks for the chosen way of making it, in the table above | steep overhangs and sloped sides on drawn parts (until stage 4) |

- A result has a verdict, the weakest place shown on the 3D view, the numbers, the reason, and a "Fix it" button when one size
  change is enough. "Fix it" is shown only if re-running the test with that change passes.
- Pressure asks for the pressure and uses a safety margin of 4. Load uses 2. Both can be changed; lowering one says what is lost.
- Pressure and Load ask whether the force stays on. The starting answer is yes, which uses the lower long-term strength.
- Load also fails a part that droops more than a twentieth of its length, a limit the person can change.
- An unexpected failure in the app's own code is labelled a fault in the app, with the existing Report a problem form. That form is only shown to beta testers today; here it is for everyone.
- Results go stale, visibly, when the design changes.

**Spray** works two ways:

- *Best safe shot* (the starting choice): begins from the pressure the cartridge can safely hold, then finds the nozzle width and speed
  that carry this fluid furthest in one piece. It shows reach, strand width, push-back, and how many shots the cartridge holds.
- *I want this shot*: the person gives distance and strand width. It passes only if the walls and joins hold, the strand stays in
  one piece and it gets there. Otherwise it names which of those failed and by how much.

The push is taken as a steady one from outside the cartridge. What supplies it (squeeze, spring, pump) belongs to the next roadmap
step, and the result says so. The existing jet formula is only right for slow, smooth flow and ignores air drag, so fast thin fluids need a
second formula or an "unknown", and reach is described as the most to expect.

A check with today's model, for a PETG cartridge 24 mm wide with 1.5 mm walls (about 15 bar safe if the layers run round it, half that if
not): the mussel-glue mix reaches about 8 m, but through a 2.9 mm nozzle, using roughly 50 mL a shot. Through the Bench's usual 0.5 mm
nozzle at 20 m/s it needs about 640 bar. Slime and set gels do not come out at all. The page must make this trade-off plain and playable.

**Pressure safety.** Every pressure and spray result says it is an estimate, that printed parts can leak or split below it,
and how to test safely: fill with water rather than gas, stand behind a shield, never near a face, never aimed at a person or animal.

### Saving

- Saved on the device as you work, up to 50 designs, with undo and redo. A full or blocked store says so and offers a file.
- Download and open a design file. Download STL for one part or all parts. Millimetres or inches; STL is always in millimetres.
- A share link when the design is small enough to fit; otherwise the page offers the file.
- An opened file is checked like any untrusted input. A bad file never replaces the current design.

## Stages

Each stage works on its own, gets its own plan, and is shown to the owner before the next.

1. **Quick parts, materials, tests.** The page, the steps list, joins, 3D view, materials, all tests in the table, saving, STL, starter
   projects, "Use in Build" on the Bench. *Done when:* the cartridge and nozzle can be designed, filled with a Bench fluid, tested, fixed and downloaded.
2. **Draw it**, and steps as text.
3. **Help me make it.**
4. **Any shape**: load test for drawn parts with a colour map of where it is stressed, drop test, overhang check.

## Quality bar

- Changing a size updates the view within 100 ms for a 50-step design on an ordinary laptop. Building shapes never freezes the page.
- The 3D code loads only on `/build`, under 600 KB compressed in total.
- Without 3D graphics support, sizes, tests and downloads still work, with a message in place of the view.
- Formulas are tested against worked textbook cases; shapes against exact volumes; every "Fix it" by re-running the test.
- Same bar as the rest of the app: 44 px targets, no axe findings, labelled controls, reduced motion, no sideways scroll at 390 px.

## Left to the builder

File layout, the 3D drawing library, layout details, exact wording, grid sizes, limits on sizes and counts, text-step grammar,
material sources, and which published formulas to use.

## Calls made for the owner to check

- The third way is guided by questions and written-in know-how, not AI, because the AI assistant is switched off.
- Typing steps as text is kept as an extra for people who like it.
- No answer yet on how parts will be made, so nothing assumes a 3D printer; print warnings appear only for printed parts.
- Changed on 2026-12-27 after the owner said the software must not be built around their projects: starters are general (wall bracket,
  box with lid, pressure bottle with a nozzle), Load comes first among the tests, and Spray offers plain liquids as well as Bench mixes.
- Settled after a review by a second reader: joins between parts, print direction, solid parts only, long-term strength, liquids that attack
  plastics, which Bench results can be a material, and Spray starting from what the walls can safely hold.
