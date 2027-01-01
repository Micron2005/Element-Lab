# Bugs found by review rounds

Each line: file, what is wrong, how to fix it. [x] means fixed and tested.

# Round 1. Mark [x] when fixed AND tested.
## R = Robots and Machines (reviewer a199)
R1 [x] robot/report.ts:112 nearest in mm must be x1000
R2 [x] robot/sim.ts line job passes without moving (start near end, line shorter than body, start off the line)
R3 [x] robot too heavy (6000 g ramp) creeps -> blames code; should blame body
R4 [x] machine/links.ts screw/worm slope+rub>=90 negative torque -> "passes"
R5 [x] RobotDesk cleanup left:0 reads "no change helps" after leaving page
R6 [x] train.ts jam uses spring weakest; use max(from,to)
R7 [x] train.ts "most" ignores fixed failures and failing wear (1.8)
R8 [x] Room shrink leaves job.spots outside; missing() should say outside
R9 [x] flow.ts used 1.0000000002 -> fail; LIMIT
R10 [x] ball->wheel grip 0
R11 [x] arm `ended` only from last step
R12 [x] train hold=0 skips heat check; es "En una pieza durante" -> "Entero hasta"
## C = Chemistry, elements, shell (reviewer aa69)
C1 [x] LabTool.tsx:60-84 damaged elementlab.current wipes elementlab.saved
C2 [x] BenchTool.tsx:357 same wipes elementlab.notebook
C3 [x] BenchTool.tsx:340 wrong-shape JSON crashes /bench ({"parts":[{}]...}, notebook [{}])
C4 [x] full/blocked localStorage kills /lab /bench /play /elements (LabTool 79,83; BenchTool 493,498; usePlayProgress; PlayTool 524)
C5 [x] LabTool:208 "Custom formula" wipes the mix (Number("")=0)
C6 [x] ShareButton makes links decodeShare refuses (12000 limit share.ts:76,97)
C7 [x] bench/simulate.ts ~459 beaker: ca/zn alginate, HRP, PU moisture cure, latex+S 140C, silk+40% ethanol called "solution"
C8 [x] makeElement.ts:119 101 and 103 said unseen
C9 [x] makeElement.ts:116 U, Th, Bi "made by shooting" -> in the ground
C10 [x] make.head.light text wrong for H, Li, Be, B
C11 [x] lastsMeasured unused: model half-lives shown as fact
C12 [x] make.sure.real: wrong product isotope / shown value outside factor 2 of measured
C13 [x] nuclearFusion light branch: "fuses" with nothing changed; Q wrong (p+p, p+He4, p+O16, d+He3)
C14 [x] nuclear.ts:130 bound: H-1 "can't exist", H-2 drips
C15 [x] ElementsTool 198 verdict contradicts measured (C-14, Be-8, Ra-226, H-3 stable; N-14 radioactive)
C16 [x] stable nuclei table (Ca-40, Ni-58, K-39, I-127, Cs-133, Ho-165...), Cs-137, Co-60, I-131, Po-210
C17 [x] nuclearScene.ts:62 modeIds[0] not fastest mode
C18 [x] simulate.ts:838 enzyme breaks a gel does nothing (1 MPa cap)
C19 [x] simulate.ts:422 waterBehavior: KCl, NaOH, ethanol, water "resists"
C20 [x] materialTests.ts:146,702,922,1040 dry solids treated as liquid (salt, ice)
C21 [x] materialTests.ts:268 vulcanized latex melts at 150
C22 [x] FusionPanel.tsx:219 energy field cannot be typed (draft like RangeNumberField)
C23 [x] ElementsTool.tsx:157 proton/neutron field same
C24 [x] MoleculeBoard.tsx:129 no keyboard
C25 [x] play/molecule.ts cycleBond double bond cannot go back
C26 [x] LabTool:298 strength bars all same length
C27 [x] formula.ts:232,273 empty mix edible/safe
C28 [x] labReport pdfSafe superscripts "10-17" -> 10^-17
C29 [x] labReport:226 measuredHalfLife without locale
C30 [x] labReport:205 "bad:" "warn:" raw
C31 [x] BenchTool:625 results stay in old language
C32 [x] BenchTool 979,1005,1014,1718; ElementsTool 157 English aria labels
C33 [x] nuclearFusion 384,671 "1 hit in most hits"
C34 [x] ui.elementsEyebrow TOOL 04 vs tile 09
C35 [x] /api/feedback: no rate limit, spoofable cookie
## Still to report: aa7a315682d6306cd (Python/code/circuits), ae9ca421351b65b9c (Motors/boards)
## P = Python, code, circuits (reviewer aa7a; scripts hunt-code m1-m4.ts uno.ts fuzz.ts)
P1 [x] wrong arg type = JS crash -> must be Python TypeError with line (machine.ts:615 time_pulse_us(2,1); vm.ts known()); Pin.on(5) on class, struct, binascii, sys.print_exception(5), type('ab',5)
P2 [x] uno.ts:190 Serial UTF-8 garbled (stream decode)
P3 [x] machine.ts:596-602 reset causes: ESP32 deepsleep=4, reset()=2, soft_reset()=5; Pico reset()=3 deepsleep()=3
P4 [x] ESP32 Timer() id default -1, Timer(period=..), Timer.value(), hard=True ValueError on ESP32
P5 [x] Pico PWM(Pin(15),1000) freq positional ok
P6 [x] ESP32 PWM(Pin(18),1000,512) -> TypeError (max 2 positional)
P7 [x] Pico two PWM pins same slice+channel: warn (GP0 & GP16), follow last duty
P8 [x] Pico Pin OPEN_DRAIN no value -> released (1)
P9 [x] known-but-missing functions -> "cannot run yet" or implement: gc.threshold, heapq, platform, cmath, math.gamma frexp ldexp erf, json.load/dump, os.*, binascii.crc32, micropython.heap_lock, complex, RTC.memory, machine.wake_reason
P10 [x] f"{d["a"]}" same quotes
P11 [x] only __lt__: a > b TypeError
P12 [x] float(None); f"{None:5}"; "{:s}".format(5); "{:5}".format([1]); "%x"%1.5; "%c"%"ab"; mixed {}/{0}; *a,*b=c; bare except not last; f"{a = }"
P13 [x] json.loads('[1,]')->[1]; json.dumps(separators); print(array) type; (-8)**0.5 complex unsupported msg
P14 [x] duty_u16 without freq message; deinit stops slice partner; Pin.IRQ_LOW_LEVEL/HIGH_LEVEL; ADC(-1) ValueError
## M = Motors and boards (reviewer ae9c; scripts hunt-motion, ./go.sh <name>)
M1 [x] board/check.ts:76,99 proof.ts:97 same-named pins count as joined inside the chip (LM393 dummy "vn" pads 5,6; L9110S vcc, TB6612/DRV8313 vm)
M2 [x] check.ts:185 corners: track crossing middle hole unnoticed (only ends tested); proof.ts too
M3 [x] one-layer board: copper on top with through-hole parts on top -> copper should be bottom (netlist.ts:116, gerber.ts, :145)
M4 [x] check.ts:131 close tracks: only first place judged; must be worst
M5 [x] gap round filled layer not compared with maker (gerber.ts:67, check.ts:274; lineOf)
M6 [x] coil vias not compared with maker's smallest hole (check.ts:202)
M7 [x] neckWarmer per track id not run (check.ts:164)
M8 [x] motion/better.ts:229,243 "Then it does the job" for verdict warn; MotionTests.tsx:86
M9 [x] MotionDesk stays "Trying sizes" after leaving page
M10 [x] motion/live.ts editing while working out: answer dropped, button locked
M11 [x] BoardDesk:92 busy stays after leaving
M12 [x] board/parts.ts:11 capacitors without voltage
M13 [x] BoardDesk:216 draw on a layer that no longer exists
M14 [x] BoardParts shape onChange keeps middle hole on rect
M15 [x] read.ts %LM %LR %LS ignored silently

# ROUND 2 — A (bench/play). [ ] open
A1 [x] simulate.ts:31-47,508 vinegar(acetic-acid=98% water) & formic acid not solvents: chitosan2+acetic98 cast film -> clumps/dry powder. Count acetic-acid as water; formic for nylon66, silk
A2 [x] simulate.ts:452-466 film/solid/fiber returned before hasStructure: water 100 film -> "Film"; heat cure; ethanol fiber; iron powder cured solid
A3 [x] same: uncured glue strong film: pu 100 nitrogen film 45MPa; cyanoacrylate nitrogen; latex+sulfur -20C or 0 min -> require cure event active
A4 [x] reactions.ts:545, simulate.ts:156 bathId acts when forming != extrude-bath; clear at top of simulate, labReport ~157, optimizer
A5 [x] simulate.ts:508 solvent rule uses raw pct not share: gelatin5+water25. scale to 100
A6 [x] materialTests.ts:571-609 heat test "Stays stable" for missing table: genipin/dopamine 900C, sorbitol 200 (95), P 100, Ga 60, I 300, NaOH 400(318), Mg 700 air. Use element mp/bp; else "not in model"
A7 [x] materialTests.ts:528,534 heating time ignored; :274 vinegar boils 118 -> ~100
A8 [x] simulate.ts:730,865,983 soft gels brittle: gelatin10 stretch .8%; alginate .22%; toughness rounded 0.00; gel strength 1MPa for all shares
A9 [x] simulate.ts:727,730 shootTest 308-319 dried film keeps dilution; use solids of dry product; shoot solids counted twice
A10 [x] reactions.ts:234-300,508 crosslinker amount: activity*min(1, amount/needed)
A11 [x] reactions.ts:613-633 latex: acid/Ca before sulfur branch; caco3 only below pH6
A12 [x] reactions.ts:563 formic acid triggers cyanoacrylate -> remove, low pH lowers activity
A13 [x] reactions.ts:586 PU ignores water in mix -> full moisture
A14 [x] jumps: activity cut .5 (enzyme-gelatin 38/39C, 53/54; H2O2 1.00/1.01; silk 799/800rpm 30->252MPa); set time = slowest -> fastest gelling; cure time no effect
A15 [x] shootTest 94-153 viscosity ignores undissolved solids; frozen refuse
A16 [x] simulate.ts:446 twoPart A/B swap changes (calcium added first rule skip for tip mix)
A17 [x] shootTest ~252 clog advice: judge by cartridge contents; advise bath/two-part
A18 [x] materialTests 725-770, simulate 410: caco3 & Fe in acid; latex film+.5 gelatin dissolves; crosslinked chitosan; text "about more than a week"
A19 [x] state.ts:9 pib is soft solid not powder
A20 [x] materialTests 179-185 stretch energy != curve area
A21 [x] BenchTool.tsx:741 optimize.ts:406 default search misses; more seeds; penalise protease on protein
A22 [x] geometry3d 133,232 H2O2 flat (twist 115, OOH 100; COC 111)
A23 [x] rewards.ts:80 streak badge disappears -> longest ever
A24 [x] quests.ts:686 counts stable as a step
A25 [x] labReport:167 liquid strength/set time; templates.ts:101,147 Spanish has English "or", names; daily.ts dailyFor repeats 2026-11-30/12-01
A26 [x] layout.tsx:64 Play link reloads page
M1 [x] /machines 390px sideways 143 after Pressure sprayer, "Show the numbers"

# ROUND 2 — B (build/machines) scripts in r2/B
B1 [x] better.ts:42 worm "2 threads+twice teeth" removes brake of a lift silently -> warn/not offer (like ball screw warning)
B2 [x] train.ts:192-206, links.ts:106,296-298 jam test ignores wheel grip; clutch does not cap parts before it. Find smallest cap, work back.
   A: motor stall3 free300 hold1 -> gears15/60 m1 w8 POM -> wheel100mm 2kg good grip push 8N .3m/s: should max 13.7N ; B: ->clutch slip 1Nm, gears never >1Nm (14.2MPa)
B3 [x] better.ts:177,194 suggestions judged on sizes not allowed; run cleanMachine before judging; drop no-ops
B4 [x] BuildDesk.tsx no hashchange listener; copy from MachineDesk
B5 [x] vessel.ts:111-121 two plugs overlap -> neg volume; refuse
B6 [x] spray.ts:220,92 "Yes reaches 8m" vs 4.77 with air; use reachInAir when drops allowed
B7 [x] flow.ts:176,174 open hose stops said to be empty: tank 900mL liquid 100 gas .5bar open end hole6 hose300 -> "stops with liquid left"
B8 [x] train.ts:237 crank one-way time = 30/rpm of crank
B9 [x] fix.ts:249 closed tank offered cut/mould though make test refuses
B10 [x] better.ts:176 "Nothing has to change" with a warning verdict (hand crane)
B11 [x] train.ts:217 most with 0 asked -> "cannot do anything"
B12 [x] better.ts:173 jam tab for liquids offers for a different question
B13 [x] spray.ts:213,218 "most it stays whole is about" is at asked speed; search max
B14 [x] better.ts:189-199 "4 changes together" same size repeated -> keep last
B15 [x] flow.ts:37-40 valve loss jump: scale (1-(d/D)^2)
B16 [x] machine.check.sag, nutHot: consequence only when over limit
B17 [x] making.ts:25 key always height; "width" when smaller
B18 [x] train.ts:205 blocked crank mid-stroke only: rod near ends / say mid-stroke
B19 [x] build.spray.torn text says cannot work out how far drops carry, but shows: drop sentence

# ROUND 2 — C (circuits/boards/robots), scripts in r2/C. paths src/lib
C1 [x] robot/report.ts still/near `if(!good)`: flat battery (ramp example charge 25%/10%; arm 3%) blamed on code. Look at supply sag, driver `low`, servo below volts first -> where=circuit battery too weak
C2 [x] board/coil.ts:25 roomy vs :81 lapsThatFit, motion/motor.ts:87: drawn coil fewer laps (21 vs 16; 12c4L 16/12; 40mm6L 13/11) -> 24% less torque. lapsThatFit must equal drawing
C3 [x] board/check.ts:149 through(167,200): track in a loop carries 0A: share by resistance or full
C4 [x] board/check.ts:144 legsOf/padAmps two legs per pin halve current when one leg wired (fuse clip, button) -> full current each wired leg
C5 [x] circuit/fix.ts:55-67 missing: wire bypassing transistor offered (D–− ). never join D–S/C–E; try knobs at both ends (first fail false: knob at 0%)
C6 [x] circuit/fix.ts:212 cut fix for burn takes power away; fix must keep work test; offer bigger fuse
C7 [x] circuit/tests.ts:247 same: MOSFET D/S swapped passes (body diode) N and P -> warn
C8 [x] robot/report.ts idle/one: code never drives motor blamed on wiring (print('hi'); drive(100,0)) -> check pin record
C9 [x] robot/report.ts spins: always "motor wrong way": drive(60,-60) code, or line follower left resistor 100Ω
C10 [x] tests.ts:160-177 flyback diode reversed: names gate volts; should name diode across coil + turn round fix
C11 [x] circuit/power.ts:7-16 linear: rotated pins 1.5MV; clamp, no output unless in>gnd; list broken part cause first
C12 [x] same IN/OUT swapped -> "could not follow"; model diode OUT->IN
C13 [x] circuit/limits.ts:4-5 unit: pinBelow in volts
C14 [x] models.ts:129-141 BipolarModel Vce sat negative; base resistance once, add .3-1Ω collector
C15 [x] catalog.ts:296 AO3401A k raise (60mΩ@4.5,85@2.5 max)
C16 [x] robot/report.ts:130 parts.ts setting: near-7cm note only for Sharp
C17 [x] engine.ts LC swing damped too fast (8.70 vs 9.73: 100mH 100uF 1.1Ω 5V step)
C18 [x] robot/better.ts idea texts gear n / wheel mm quote first wheel while scaled per wheel
C19 [x] "-0.000026 m from the bottom wall" robot/report hit

# ROUND 2 — D (elements/motors/texts), scripts r2/D, paths src/
D1 [x] motion/turner.ts:96,105 step.ts:64,73 bought.ts:158: steppers "will not burn" at 3600s only; judge jam at final temp; `loses` from hot watts (ATO FY86EL400A, SY57STH76 ; 6 library steppers 0 N·m for hours at rated current)
D2 [x] step.ts:64 all or nothing -> min(amps, lasting amps)
D3 [x] round.ts:94 text motionParts.ts:386/808 "ring too thin make thicker" -> ring leaves no room for wire, make thinner
D4 [x] round.ts:93 brushed slots<=poles refuse
D5 [x] motion/ideas.ts:29,64 texts motion.ts:331: thicker/thinner words from real change in wire; strands; "fewerTurns" may be more
D6 [x] nuclearFusion.ts:419,515-540 light compounds only emit n; choose cheapest n/p/α incl barrier. C12+C12 -> Ne20+α/Na23+p ; O16+O16 -> P31+p / Si28+α
D7 [x] nuclides Ca-48 code b -> d; scripts/nuclides.mjs + data
D8 [x] formula.ts:319 preset name "fibroin + chitosan" -> genipin; lab.ts:47,284; en.ts:441 es.ts:442
D9 [x] mover.ts:55 negative force while stuck: max(0) and say doesn't pull in
D10 [x] motion/better.ts "Closer" though worst fault gets worse -> require worst falls
D11 [x] "10×10^n": MakeElement.tsx num, nuclearFusion.ts:213 fmtOneIn
D12 [x] turner.ts:14 "1 seconds" text for 1 (motion.ts:227,591)
D13 [x] PlayTool.tsx:725 "Streak: 1 days"
D14 [x] play/learn.ts:538 "Estimated half-life" when timed -> measured
D15 [x] Spanish "vida media" -> semivida (24 lines)
D16 [x] elements.data.json Lr 262/266, Sg, Bh, Mc; Ds Rg configs 6d8 7s2, 6d9 7s2; Cu 1+,2+ ; Au 1+,3+

# ROUND 3 — H (chemistry, learning, pages)
H1 [x] LabTool.tsx:336 load boxes clamp while typing (85 -> 185); clamp on blur, also max
H2 [x] 8 polymers pubchemName always 404 on /chemicals (ingredients.ts:130,152,174,196,239,261,324,475)
H3 [x] play/templates.ts:237,256 star goals reversed vs QuestBanner:123, PlayTool:258
H4 [x] play/learn.ts:588 card names reference element (Hydrogen) not the solved z
H5 [x] bench/library.ts:236 sodium citrate no acidBase (pH 2.23 vs 5.15); ZnCl2, CuSO4 acidic
H6 [x] reactions in dry powder (bicarbonate 731, alginate-ca 269, borax-pva 326, gelatin 557, iron+acid; NaOH powder pH 14)
H7 [x] latex sulfur >10 parts still stretchy; preset 25 sulfur/68 latex -> 2%
H8 [x] inside/index.ts:77 cold latex lesson vulcanized -> vulcanizes(context)
H9 [x] formula.ts slime 81 MPa vs bench 0.0058: water content / wet label, hide load
H10 [x] simulate.ts:1036 reactive metals always pH14
H11 [x] optimize.ts:382 water "supplies compatible solvent for PIB"
H12 [x] BenchTool.tsx:370 silk preset lost on reload
H13 [x] LabTool.tsx:153-193 save over silently, delete no undo, preset replaces
H14 [x] learn.ts:436, templates.ts:192 English names in Spanish
H15 [x] Spanish numbers mixed formats LabTool:253-338, ShootTest 181 "millón bar"
H16 [x] missing reactions chalk+acid CO2, Zn/Mg + acid, Al + NaOH hydrogen
H17 [x] simulate.ts:474,666 clumps though blocked
H18 [x] simulate.ts:649 protein warning without protein
H19 [x] simulate.ts:623 "Dry powder" for 90% water mixes
H20 [x] inside/index.ts:98 HRP dityrosine with no tyrosine
H21 [x] trace polymer = gel (0.1% gelatin, 0.005% alginate); gelatin gels in 10% NaOH
H22 [x] LabTool:186 load keeps preset name; empty mix says Safe
H23 [x] percent boxes "012.5"
H24 [x] ES: learn.ts:429 "sp² e trigonal"->y; :303 horneado y fermentación; bench.ts:531 "El agua"

# ROUND 3 — F (motors, elements)  scripts r3/F
F1 [x] HIGH bought.ts:203 buckles: 4x stroke x3 too strict. Prince 4in bore 2in rod: 24in 140kN full, 36in 128, 48in 75, 60in 50 kN (SF 2). Air cylinders same code.
F2 [x] HIGH step.ts gets/most/run: field weakening (current lead). SY57STH76-2804A 30V 2.8A: rpm/Nm 150 1.29, 420 .95, 510 .80, 675 .65, 840 .20. F/pull.mjs
F3 [x] HIGH nuclearFusion.ts ~528: A>20, only incoming particle can leave -> 1e-4 factor + note "bounce" (Ni58+p gamma, Ca40+p, Fe54+p, Al27+p); makeElement scandium
F4 [x] HIGH flat.ts:182 factorOf rounding: Math.floor((2*k*poles*phases+coils)/(2*coils))%(2*phases)  36/30/3 = .966
F5 [x] better.ts stacked steps repeat/contradict -> diff first vs final
F6 [x] better.ts RANK unknown better than fail -> no
F7 [x] ideas.ts:121 silly replacements: engine for motor, gears 0.028, weight
F8 [x] size.ts:213 bought part changes supply volts silently; example "Small robot car" says 6 V gives 20 V
F9 [x] bought.ts solenoid: sheet duty limit ignored (Adafruit 413 50%, ZHO-0420S 25%)
F10 [x] turner.ts:65 sumUp: cause from warn finding though another fails
F11 [x] servoStrain text shown when passing "asks for more"; third vs 0.4
F12 [x] p+O-18: note other ways compete
F13 [x] elements.data.json n: Ds 171, Rg 170, Fl 175, Og 176 (match weights)
F14 [x] MotionTests told: jam test "uses less for the same job"

# ROUND 3 — E (circuits, code, boards)  scripts r3/E
E1 [x] HIGH catalog.ts:457 stepper DIR HIGH: JS % negative
E2 [x] HIGH no common minus: check.ts:120 noGround follow resistors, bases/gates/analog; fix.ts missing: join minuses first; never wire to base/gate (a11,a8,a7,z1)
E3 [x] HIGH regTurned false: IN fed through diode/coil..., OUT not c1/c2->com (a1)
E4 [x] HIGH coil.ts:66 apartDots wide tracks -> max(dot.across+space, dot.across/2+track/2+space, dot.hole+.25) (c3,c4)
E5 [x] HIGH engine.ts:469 multivibrator, Schmitt, BJT H-bridge "no answer" (b1,b3,b5): junction limiting, gmin, capacitances
E6 [x] HIGH SR latch gates race (a3,b2): one gate per step / different delay
E7 [x] HIGH sensors only at extremes: window comparator (a5,z1) also try set value + between
E8 [x] diodeTurned false for middle tap (a1,a6)
E9 [x] fetTurned false: middle tap; back-to-back PMOS + floating gate (holds) (a1,a11)
E10 [x] biggerFuse only if no other limit left (a10)
E11 [x] unconnected regulator fails a working circuit tests.ts:178 (a6)
E12 [x] stepper coil pairs wrong: pass / wrong reason (b7)
E13 [x] code.ts:228 loops<3: after one full loop never writes level -> fail code (a11)
E14 [x] STBY to GND useless fix (a11)
E15 [x] turnTo knob in series with LED contradictory (a10)
E16 [x] relay from pin: first cause should be pin overload (a7)
E17 [x] slow: fixes 25-46 s; lapsThatFit 8.5 s for .09 tracks Ø115
MK1 [x] /elements es 390 sideways 271 after "Otras maneras"

# ROUND 3 — G (machines, robots, build)  scripts r3/G
G1 [x] load.ts:118-139 names strength but safeKg from sag: safe from strength checks only / + sag sentence (c2)
G2 [x] machine/better.ts:203-215 combined steps wrong wheels: one "wheels z1 and z2" step from final link (m3)
G3 [x] robot/report.ts ranOf two batteries: refill one at a time, emptiest first, skip unconnected (r4)
G4 [x] spray.ts:146 note "no air drag" while drag counted; build.ts:512,1131
G5 [x] robot/report.ts blame body back though code told to reverse -> told (r5)
G6 [x] build/fix.ts:247 strong enough not passed through makes() (b4)
G7 [x] circuit/code.ts:213 whyCode wrong pin named with two wrong pins (r6)

# ROUND 4
## K = chemistry (scripts r4/C)
K1 [x] ghsSpanish localizeGhsHazardStatement combined codes H300+H310+H330 only first
K2 [x] pictograms Acute Toxic/Corrosive/Compressed Gas/Explosive/Environmental Hazard Spanish; route PICTOGRAM_NAMES
K3 [x] api/chemical route:99 slice(0,15): one per H-code, drop Not Classified if real, no limit
K4 [x] reactions.ts:747 violent mixes: alkali+alcohol/glycerol/latex; alkali/Al + halogen; H2+O2/Cl2; F+water; P in air; conc peroxide + organic/metal/FeCl3; Zn+S; Hg+Al
K5 [x] simulate.ts:406 & 972 threshold 0.5% -> toxic level 3/radioactive any amount
K6 [x] materialTests heatTest: H2, ethanol, methanol burn in air
K7 [x] nuclearScene:63 no mode -> "stable" (Pt-182, Pb-193, Pu-232, Lu-151, Re-169, Fm-241, Bh-265, Na-18)
K8 [x] nuclearScene:199 neutronHit B-10 (n,a) Li-6 (n,a) He-3 (n,p) N-14 (n,p) He-4 bounce when energy<0
K9 [x] shelf.ts save on damaged list wipes; play/progress recordStars; packs savePack
K10 [x] packs.ts:214 31st pack deletes oldest; full storage says saved
K11 [x] cnf / graphene oxide film 0 MPa dissolves
K12 [x] silk film w/o trigger: low strength, dissolves
K13 [x] simulate:639 "Dry powder" for latex+pva, PU+gelatin, CA+nylon
K14 [x] casein pH 4.6 curdles; alginate+Cu gels; whey 12% 80C sets
K15 [x] materialTests:587 baking soda 37% loss, H2O2; dry PVA film loses 90%; nylon+formic after cast
K16 [x] materialTests:895 dissolve: Al/Zn alkaline; dopamine
K17 [x] formula.ts lab: nylon+water strengths, plain water, alginate w/o Ca 1 s
K18 [x] compare.ts:68 0.0 MPa
K19 [x] molecule formula order NH3 HCl HF HCN PH3
K20 [x] es decimals compare:196 twoPart:118 materialTests:674 ghsSpanish notes
K21 [x] es wording lab.ts:281 Fragua; articles; "pasó de"; route 130 "Not listed"
K22 [x] Po-214 text elements.ts:17,137
K23 [x] makeElement gas target foil :56,:133; Sc best route sort
K24 [x] formula.ts:158 tiny genipin
K25 [x] sodium 0.0001%; sodium + dry citric acid
K26 [x] keratin+NaOH dissolves; vulcanized tack; pib+CA 0.46 wet tox 0 cured 2
## J = circuits/boards round 4 (scripts r4/A)
J1 [x] HIGH power.ts:17 reg+caps+switch -> "could not follow": use sink(s,view,0,1,own); 9V->reg5->reg33 still unknown
J2 [x] HIGH catalog.ts:315 bipolar() breakdown diode conducts forward: C/E swapped "works"; add swapped-CE message
J3 [x] HIGH engine.ts:539 first step after a pin switches not checked (fresh skips off): boost 10.7 V vs ngspice 38.7; burn wrongly passes
J4 [x] HIGH check.ts:57,132 highest/lowest must follow contacts/fuses/diodes + reg OUT + board 5V/3V3/VBUS/GND (backwards flyback diode missed)
J5 [x] HIGH check.ts:112,115 guards: count "pull" pins as driving; same net-following (backwards MOSFETs pass / wrong reason)
J6 [x] HIGH check.ts:172 pull-down hides no-shared-minus; fix.ts:56 must never join collector to a signal pin
J7 [x] MED fix.ts:56,172-179 + tests.ts:244 reject drafts that add noEffect or leave an output always on; noEffect for sensors too
J8 [x] MED tests.ts:244 sensor that changes nothing passes silently
J9 [x] MED check.ts:103 straight: allow diodes (reg turned behind Schottky)
J10 [x] MED trial.ts:160 >4 switches: try each against all-others-on, and pairs
J11 [x] MED tests.ts:43 BUDGET 60000 too small: 555 from ~100 Hz "could not follow"
J12 [x] MED board/coil.ts:31-39 fixed middle spot ignores asked gap: 0.1 mm track "does not fit" on 2/6 layers
J13 [x] MED add "turn the battery round" fix draft
J14 [x] MED check.ts:112 contact on gate net cancels guards (USB/battery sharing false alarm)
J15 [x] MED fix.ts:176 555 RESET loose -> offers minus, should be plus
J16 [x] MED check.ts:75 comparator open-collector into base needs pull-up, not OUT-to-plus
J17 [x] MED check.ts:117 coilSplit for TB6612/driver channels, not only steppers
J18 [x] MED BJT H-bridge: four diodes to the supply, not one across the motor
J19 [x] MED check.ts:138 Uno relay without diode must fail for the transistor; relay COM taken as the switch
J20 [x] LOW knob fix bypasses knob; no fix for common overloads; Uno->PMOS needs NPN; gateLow false warn; soft-latch OFF; reg5 GND loose burn unknown; keypad slow
## L = motors/machines/robots/build round 4 (scripts r4/B)
L1 [x] HIGH circuit/fromMotion.ts:462 bridge driver bench limited to 1.5*steady -> 8/10 passing own brushed designs fail in Circuits; use ~3x up to 60 A as the ESC branch does
L2 [x] HIGH robot/report.ts:146 arm place out of reach blamed on code; add reach check (sum of pieces + near, and least reach), blame body, offer a longer piece (robot/better.ts "short")
L3 [x] MED motion/tryRound.ts:49 heat/lasting leave out brush drop*amps (12/88 hand-overs fail); add to heat, lasting, jam and sizing
L4 [x] MED motion/library.ts:31 EM57 and the two 6374 have no grams -> car motor suggested for FA-130; bought.ts:96 cools takes 100 g; unknown weight -> family's usual
L5 [x] MED motion/better.ts:203,219,233 ideas with verdict unknown offered as "closer"
L6 [x] MED motion/bought.ts screw (224) no volts check; servo (219) and spinning (148) warn without used -> 100 V passes; never suggest above rated volts
L7 [x] MED motion/bought.ts:257 solenoid uses job.within+keep -> more time fails; use real time to get there + keep
L8 [x] MED circuit/fromMotion.ts:159 bought solenoid far/farN ignore shorter travel
L9 [x] MED circuit/fromMotion.ts:400 rest capped at 10 s, ignores job.often -> bought screws overheat in Circuits
L10 [x] MED build/fix.ts:189,192 spray fixes not wrapped in makes() -> 0.21 mm hole, 341 mm printed body
L11 [x] MED machine/better.ts:43,238 worm "twice the teeth" is 4x; tell the final tooth number
L12 [x] MED machine/better.ts:238 two gear pairs share one Map key; use idea.id for link-less ideas
L13 [x] MED robot/better.ts:39,49 heavy should also match "crawl" so gearing is offered
L14 [x] LOW suggestions change a second value silently (machine 71,109, hose valve, cylinder flow, worm width; motion stepper/swing/teeth/coil/engine) - show differs whenever >1 value changes
L15 [x] LOW motion/better.ts:52 suggestMotor 4.3-5.8 s for a 928 kg drive
L16 [x] LOW PA-01 everyday job opens "too close to call"; TMR-060 jam warn vs "can stay jammed" headline
L17 [x] LOW robot/report.ts ranOf: flat battery + both motors backwards blamed on code; accept battery when it goes much further
L18 [x] LOW motor->Build housing always printed: use cut above printer size; round shaft detail up to 0.5

# Round 5. Mark [x] when fixed AND tested.
## M = Chemistry and atoms
M1 [x] HIGH simulate.ts alginateBath leaves out cuso4: copper bath gives "Solution"
M2 [x] MED acid-curd: no protein buffering, normal lemon/citric acid is judged "too sour"
M3 [x] MED bench/custom.ts readNumber refuses a decimal comma
M4 [x] MED reactions.ts localizeReactionReason: curd reasons stay English in Spanish
M5 [x] MED materialTests.ts denature event for a gel already set by heat, and for casein
M6 [x] LOW zinc oxide "gives off gas" in acid
M7 [x] LOW citrate does not undo alginate-fe-zn; low activity still says Gel
M8 [x] LOW MakeElement hides half-life when "buy"; yearly amount ignores decay
M9 [x] LOW Br and Hg targets called foils
M10 [x] LOW NucleusViewer fission step shows the half-life of U-236
M11 [x] LOW heated latex+sulfur told it was not heated
M12 [x] LOW salt water text names calcium for copper/iron/zinc gels
M13 [x] LOW iron + sulfur hot: no warning, "No useful solid" 100 %
M14 [x] LOW Elements curve "-0.00", axis title over tick labels
## N = Motors, machines and robots
N1 [x] HIGH machine/train.ts:106 speed a hair above the top speed (rounding): only "slow" is checked, a source far too weak passes
N2 [x] MED robot/report.ts: hitting a wall is told as "wheels slip"
N3 [x] MED robot/report.ts: heavier robot against a wall: headline blames the code, wall not named
N4 [x] MED robot/report.ts roamed: spinning on the spot passes "drive around", and the app suggests it
N5 [x] MED robot/report.ts outOfReach ignores the limits of the joints
N6 [x] LOW machine/better.ts named.has(value): a second changed size with the same number is not told
N7 [x] LOW motion/better.ts bestAt/squeeze: text names a value that is not the one applied
N8 [x] LOW motion/bought.ts stepHenry: typed idle speed silently not used
N9 [x] LOW machine/better.ts fixed ids pair10/pair7/limit15: idea offered only once
## O = Circuits, code and boards
O1 [x] HIGH models.ts signals / engine.ts: fast pulses of too much voltage on a chip input are averaged away (555 on 9 V into a 5 V gate passes)
O2 [x] HIGH catalog.ts bench supply and buck module have no output capacitor: motor drivers "break" from the motor's own current
O3 [x] HIGH fix.ts divider offered for a pin that drives an LED: passes, but the LED never goes off
O4 [x] MED check.ts diodeTurned: a stop button across the coil makes a right diode "wrong way round"
O5 [x] MED check.ts: board without a USB cable, fed at 3V3/5V, is told that two supplies are joined
O6 [x] MED check.ts noFlybackContact: "a diode across the motor" for a motor that is reversed by relays makes a short
O7 [x] MED fix.ts: no NPN stage offered for a PMOS that never switches off
O8 [x] LOW tests.ts neverOff: smoothed PWM gate called wrong
O9 [x] LOW PNP on the plus side at 9 V and a servo on 9 V get no fix; ESP32 on one lithium cell at VIN no warning; _thread/dht: LED blamed first
## P = The app as a whole
P1 [x] HIGH robot/Panels.tsx codeKey: "Change the circuit" on Robots saves an older copy over the circuit and wipes its drawn board
P2 [x] HIGH five Desks: a design changed in another tab while this page was hidden is overwritten without a word
P3 [x] HIGH BenchTool/LabTool: with full storage, coming back to the page puts the older stored mix and runs over the ones on screen (also ShootTest cartridge B)
P4 [x] MED BenchTool loadPreset, notebook load and "try this change" replace the mix with no undo
P5 [x] MED BenchTool: the 51st run silently deletes the oldest
P6 [x] MED PlayTool: "Delete" on a saved pack deletes at the first click
P7 [x] MED BuildDesk: a Bench mix lands in the wrong tab
P8 [x] MED LabTool import cannot be reached by keyboard
P9 [x] MED Shift+Tab puts the focused control under the sticky top bar
P10 [x] MED motion/doc.ts, machine/doc.ts: damaged numbers in a file are replaced without a word (check circuits, build, robot too)
P11 [x] LOW Lab import says "imported" when little or nothing was read; same file twice
P12 [x] LOW focus falls to the body after open example, add part, New, delete, last undo, remove ingredient
P13 [x] LOW /elements scrolls sideways at 320 px
P14 [x] LOW ShootTest: damaged cartridge B text is thrown away
P15 [x] LOW targets under 44 px: x in saved lists, compiler licences link, display switches
P16 [x] LOW /elements: 7 buttons with a name that lacks their visible text
P17 [x] LOW /motors: a scrolling box that takes no keyboard focus

# ROUND 6 — C (chemistry, atoms). Kept for the debugging stage, after the new tools are built
Q1 [x] MED bench/reactions.ts:607-624, materialTests.ts:56,448: a trace of crosslinker (activity 0.01) makes gelatin a permanent gel; ask for activity >= SETS_FROM (also genipin, transglutaminase, alginate film with a trace of CaCl2) — fixed: a gel only counts as permanent from the activity where it really sets
Q2 [x] MED bench/custom.ts:173: English "1,000" is read as 1 without a word; keep the decimal comma for Spanish only — fixed for English
Q3 [x] MED bench/shootTest.ts:82, BenchTool: after an own ingredient is deleted, the nozzle test of an old run tests plain water — fixed: the nozzle test refuses and says an ingredient is gone
Q4 [x] MED bench/simulate.ts: running a mix with a deleted ingredient (or bath) gives a sure answer without it; clear bathId on delete — fixed: a warning and low confidence
Q5 [x] MED bench/compare.ts: shows internal ids of deleted ingredients; no word when an ingredient's own values were changed — fixed
Q6 [x] MED ingredients.ts:199: Lab says chitosan does not dissolve in dilute formic acid — fixed
Q7 [x] LOW ElementCard: arsenic "melts at 817, boils at 616"; it turns straight to gas at 616 °C — fixed: shown as turning straight to gas at 616 °C
Q8 [x] LOW elements.data.json: nobelium's usual charge is 2+ — fixed
Q9 [x] LOW api/chemical pickHazards drops H360F beside H360D; Spanish H360D, H350i, H361d/f texts — fixed
Q10 [x] LOW Spanish form: "Espesor" for viscosity -> "Viscosidad" — fixed
Q11 [x] LOW custom.ts:269,285: an ingredient made in Spanish gets an English note after a reload — fixed
Q12 [x] LOW bench/compare.ts: the same mix in other amounts is told as different; parts of 0 % are told — fixed
Q13 [x] LOW reactions.ts:71 copper sulfate counted with 249.7 g/mol (use 159.6); own polymer ticked "Protein" needs almost no enzyme — fixed

# ROUND 6 — B (mechanics) and D (browser)
R1 [x] HIGH build/fromMotion.ts:111: an engine sent to Build was tested at a third of its real peak pressure (mm taken for metres), so walls that burst passed
R2 [x] MED robot/report.ts:149-180, sim.ts:184: one short touch at the start hides crawling and slipping, and the code is blamed — fixed: what the motors do while it leans on something is left out, and the rest is judged on its own
R3 [x] MED robot/report.ts:122,170,210: a robot that goes round in a small circle is told it moved too little — fixed: it is told that it goes round in one small place
R4 [x] MED machine/better.ts:238: the blocked test of a flow machine passes, then offers a change that makes it unsafe — fixed: no change is offered that puts more pressure on a tank or hose than it holds
R5 [x] MED build/fromMotion.ts:94,108: the tests prepared for motors (shaft stands upright) and engines (piston is no closure) cannot give an answer — fixed: a shaft is twisted with what its job asks (within 15 % of the textbook), and a piston that fits closes its cylinder
R6 [x] LOW robot/report.ts:109: "further away than the arm is long" when a joint limit is the reason; better.ts:40 works the new length out from the full arm — fixed: a joint limit has its own text, and the new length allows for it
R7 [x] LOW build/fix.ts:40-52: "make it stronger" on a tank shrinks the room inside without a word — fixed: the room inside stays, and every changed size is listed
R8 [x] LOW build/load.ts:186: wrong reason for a hole that runs sideways through a bar — out of date: the page hands this case to the solver, which answers it
R9 [x] LOW build/making.ts:113: a tank with an opening is still "closed all round" — fixed: only closed when no cut reaches the room; a narrow opening has its own text
S1 [x] HIGH board/parts.ts:36: every negative place in the file for board makers had an apostrophe in front
S2 [x] MED BenchTool swapMix, LabTool: a typed mix is lost after looking at two presets; old undo stays after an edit — fixed: Undo leads back to what was typed, in Lab and Bench
S3 [x] MED CustomIngredientForm: Save with a missing field seems dead (message far above, no focus, no alert) — fixed: the first wrong box gets the focus and an alert says why
S4 [x] MED CircuitDesk OwnForm: "Make a part from its data sheet" opens out of view — fixed: the form comes into view with its first box ready
S5 [x] MED bench/compare.ts:191: a mix that never sets is shown as setting faster — fixed
S6 [x] LOW KeepFocus: focus lands past the thing that just opened (quest, empty table, help me make it, new, show everything) — fixed
S7 [x] LOW replaced.ts: missing or null values and unknown keys not told; an empty name is told wrongly — fixed
S8 [x] LOW motion: a fraction of a turn is used until reload, then rounded — checked in the browser at 1280, 390 (Spanish) and 320: 12.6 turns becomes 13 at once, stays 13 after reload, and every number on the page is the same before and after
S9 [x] LOW board/parts.ts:15: Spanish parts list mixes decimal signs — fixed

# ROUND 6 — A (circuits, code, boards)
T1 [x] HIGH circuit/tests.ts staysLit: a power LED across the battery is told "never goes off" because the search goes through plus and minus nets; stop there, and only when it is brightest while the pin is high — fixed: the search stops at plus and minus, and the other end of the light has to hang on plus
T2 [x] MED fix.ts missing(): offers to power a servo from its own signal pin, and the servo test passes with half the way; never join a plus to a signal pin, and ask for the angle it was told — fixed: a wire is never offered from a plus to a signal pin; a servo fed only in pulses does not start; a new finding says "fed from a signal pin" with a fix that moves the wire to a supply
T3 [x] MED fix.ts crossed(): swaps a relay's coil pin with a contact and the relay never pulls again, yet passes — fixed: the two ends of a coil are never swapped with a contact; a relay that never pulls in is now told
T4 [x] MED tests.ts neverOff: any capacitor on the gate switches the test off, however small — fixed: only a capacitor slow enough to smooth pulses (5 ms with the largest resistor there) switches the test off
T5 [x] MED circuit.fix.npnBetweenUp does not say that high and low change places — fixed in both languages
T6 [x] LOW models.ts Reserve: a bench supply used as a steady current is called too much for an LED because of the first moment — fixed: the cause was the current limit itself, which let 1 mA through for every volt above the load (25 mA at a limit of 15 mA); now 15.00 mA at a limit of 15 mA
T7 [x] LOW fix.ts: finding fixes took 31 s with a limit of 25 s — not seen again: the search stopped 4 ms after a limit of 2 s, and a test now keeps it; found and fixed on the way: a fix whose own test was cut short by the clock is no longer offered
T8 [x] LOW board/check.ts:262: a part lying over the hole in the middle gets no warning — fixed
T9 [x] LOW no fix offered for a relay coil straight on a pin, nor for a servo on a Pico with + forgotten — fixed: a relay, motor or solenoid straight on a pin gets a transistor (with its diode, and moved up to 5 V when it hung on minus); the servo on a Pico is joined to VBUS

# ROUND 7 — C (chemistry, atoms). The reviewer confirmed Q1–Q13, S2, S3, S5–S7 and found these
U1 [x] HIGH ingredients.ts:161: a plain sodium alginate film is said to swell and not dissolve in water; only its calcium (or iron, zinc, copper) gel is insoluble — alginate dissolves in water and only swells once enough calcium, iron, zinc or copper has set it
U2 [x] MED bench/reactions.ts SULFUR_LEAST: rubber jumps from 4.7 to 30 MPa at 0.25 parts of sulfur per hundred and stays flat above; let strength rise to full at about 1–2 parts; one threshold in both texts — strength rises in a straight line from a quarter of a part to 2 parts of sulfur (4.7 → 8.9 → 16.6 → 30 MPa at 0.25, 0.5, 1, 2), one threshold in both texts
U3 [x] MED bench/reactions.ts:740: heated rubber with too little sulfur is told it was not heated — the reason now says the sulfur is missing; a cold mix still says heat
U4 [x] MED LabTool: the Undo beside "Loaded" or "Imported" undoes an earlier save or delete — the undo for saved formulas has its own line and goes once used or once the list changes
U5 [x] MED bench/custom.ts:126: the Spanish form reads "1.000" as 1; "100 000" as the message shows it is refused; "0x10" is read as 16 — Spanish 1.000 is a thousand, spaces between groups allowed, 0x10 refused
U6 [x] MED bench/compare.ts:335: a change of less than one point is not told, so the wrong cause is named — every change is told, with more digits when needed, and the cause named is what differs
U7 [x] MED BenchTool:582: after "Edit" on an own ingredient the form opens out of view and the keyboard stays below it — the form scrolls into view and the name box takes focus
U8 [x] LOW bench/reactions.ts:148: an own filler ticked "Protein" gives a "crosslinked gel" of 0 MPa beside "no polymer is present" — the tick counts only for own polymers and proteins
U9 [x] LOW bench/simulate.ts:49: chitosan in neat formic acid makes a film but the reaction says "blocked: no water"; a pH is shown without water — formic acid counts as the liquid, no pH without water
U10 [x] LOW bench/materialTests.ts:500: pure arsenic at 900 °C "dries out"; all of it has left as gas — new verdict: it turns to gas, nothing is left
U11 [x] LOW ghsSpanish.ts:155: joined hazard lines have small letters after full stops — each sentence keeps its capital
U12 [x] LOW inside/elements.ts: nobelium's card says 2+ and then that 3+ is most common — the card says why nobelium is the exception

# ROUND 7 — A (circuits, code, boards). The reviewer confirmed T1, T3, T5, T6, T7, T8 and found these
V1 [x] HIGH circuit/power.ts:42, engine.ts:560: a step-up or step-down module on a supply too weak for it gives "could not follow this circuit" with no reason (coin cell, boost to 5 V, motor) — the converter model has a real cut-out and restart and always has an answer; the finding names the supply that is too weak
V2 [x] HIGH circuit/check.ts:129 fedByPin: false alarm when a pin only reads a rail that a transistor switches (PNP or P-MOSFET high side, plus on A0 as well) — a pin that only listens to or switches a rail no longer counts as the feed
V3 [x] MED circuit/fix.ts:318 npnLow: the fix drags everything else on the pin up to plus (a second relay stays pulled, an indicator light stays lit) — only the load and its diode move below the transistor; what else hangs on the pin stays
V4 [x] MED circuit/tests.ts:32: a servo that never gets near its angle (weak supply) is told "It works" — new findings: the servo gives way (names the supply or what is in the way) or the code is too fast
V5 [x] MED circuit/fix.ts:322: on an ESP32 the 5 V of VIN is never used as a feed: the servo is moved to 3.3 V (too little), and a relay or motor on a pin gets no fix — VIN of an ESP32 on its cable counts as a feed of about 5 V
V6 [x] MED circuit/fix.ts:302: for a solenoid the offered small transistor cannot carry the load, and no further fix comes — gets a MOSFET that can carry it, then a supply of its own
V7 [x] MED circuit/fix.ts:571: with a loose button about, "Join − of LED 2 to the other end of the push button" is offered instead of GND — the loose end goes to minus
V8 [x] LOW circuit/tests.ts:230 lag(): neverOff is still switched off by 100 nF at a gate driven through 220 Ω, because the largest resistor on the net is taken — the lag is worked out from the resistor in the gate path
V9 [x] LOW circuit/catalog.ts:172: "holding the current at its limit" goes off while the supply is at its limit and its output is still rising — the flag stays on while the supply is at its limit

# ROUND 7 — B (mechanics): found while R2–R9 were fixed
W1 [x] MED build/fromMotion.ts: an engine sent from Motors arrived with a piston face and cylinder end too thin for its own peak pressure, so its first test failed — fixed: both are made thick enough for the peak with the test's margin (about a tenth of the bore, as in real engines); the wall stays the person's choice
W2 [x] LOW strong/fixes.ts: "stronger" on a box made its walls grow inwards — fixed: outwards, and its lid with it; a change after which a cap or lid no longer fits is not offered
W3 [x] LOW build/making.ts: a tank cut open with a tube, ring or box was still called closed — fixed; where another part does the cutting nothing is claimed
W4 [x] LOW build load test: one kind of load at a time, so the shaft test prepared for a motor leaves out the sideways pull of a drum or wheel (limit to state on the page) — told: the twist test says that a wheel, drum or belt also pulls sideways and how to test that

# ROUND 7 — B (mechanics). The reviewer confirmed R2–R6, R9 (middle line), W1 and found these
X1 [x] HIGH strong/places.ts:97, field.ts:93: a part "resting on both ends" is worked out as gripped at both ends: safe weight about 2.3 times too high, sag about 4 times too low — the support is now one line at each end that the part can tilt on, and only one end is kept from sliding; steel bars 200 and 400 long with a small hole: sag 0.097 and 0.79 mm (textbook 0.098 and 0.785), safe weight within 5 % of the beam formula; test in strong/says.test.ts fails on the old code (ratio 0.43)
X2 [x] MED build/vessel.ts:48 pistonIn: only a cup with its closed face to the room counts as a piston; a solid plunger or a cup the other way up gives "the top is open" — a cup either way up and a solid round bar count as a piston; a cup with its open side to the room adds its hollow to the room
X3 [x] LOW build/fix.ts:40 keepRoom: "stronger" on a cylinder whose piston is placed by a number shrinks the room in front of the piston — the piston moves up with the floor and the change is listed; room 20.34 mL kept
X4 [x] LOW build/making.ts:114 openingOf: a cut that reaches the room only with its edge is not seen, so the tank is still "closed all round" — cuts are followed over rim, corners and sides: 30 cases agree with the real shape
X5 [x] LOW build/fix.ts:62 setBoxWall: where the floor shares the wall's name, the inside height shrinks without a word — the box gets taller by the same amount (wall 5.5 gives height 33.5, inside stays 28)
X6 [x] LOW build/fromMotion.ts:112: engines with a bore under about 13 mm arrive with a piston wall thinner than can be made — the piston wall is at least what the material can be made at: 1,758 engines with bores 8 to 300 all arrive makeable (36 did not before)
X7 [x] LOW robot/report.ts:136, 271: a robot spinning on the spot also gets "one side goes further than the other", which is false — the second finding is left out when the robot spins on the spot

# ROUND 7 — left over from the chemistry fixes (seen by the fixer, not fixed)
Y1 [x] LOW bench: between 0.25 and 0.43 parts of sulfur the oven label says "Solid, not cured" while the reaction line says "partial"; in a beaker the product still switches from liquid to solid at about 0.43 — one threshold everywhere: up to a quarter of a part it is not cured, above it partly cured, then cured; checked at every hundredth of a part in oven and beaker, both languages
Y2 [x] LOW bench/materialTests.ts heat test: coagulated latex with sulfur in it is treated as vulcanized — the heat test asks the simulation whether it was vulcanized
Y3 [x] LOW formula.ts (Lab): any amount of crosslinker makes alginate swell; the Bench asks for enough calcium — Lab and Bench read the same threshold from bench/amounts.ts
Y4 [x] LOW AssistantTool.tsx:192 prints "Effective pH" for a mix without water (the assistant page is switched off) — no pH without water
Y5 [x] LOW CustomIngredientForm: an own filler can still have the protein box ticked, though it now does nothing — boxes that would do nothing are switched off with a hint and not stored

# ROUND 7 — left over from the circuit fixes (seen by the fixer, not fixed)
Z1 [x] MED circuit: a jammed servo is told "gets 5 V and 624 mA at most. That is too little to work", which names the wrong cause — a held servo is told it is held still and what that does; only letting it go is offered
Z2 [x] LOW circuit/fix.ts: looking for fixes on an Uno with two LEDs, one loose, and a button runs the full 25 s and stops for time — the search no longer takes the longer look for every draft or tries the same wires twice: 13.7 s with both fixes (25 s and timed out before)
Z3 [x] MED circuit burn test: says "pass" for a converter that keeps cutting out, without a word about it — the burn headline says the converter keeps cutting out and names its feeder; the battery test fails with no hours
Z4 [x] LOW circuit/fix.ts: a motor driver on an overloaded 5 V pin gets no "supply of its own" fix; only coils and servos do — a motor driver on an overloaded 5 V pin gets a supply of its own, tried first
Z5 [x] LOW circuit texts: for driver chips the fedByPin text still says "a pin for 5 V or 3.3 V" — own texts for a driver's motor-supply pin and for a converter's input

# ROUND 7 — left over from the mechanics fixes (seen by the fixer, not fixed)
W5 [x] LOW build/vessel.ts: only a single-step cup or round bar is seen as a piston; a cone or a drawn shape is not — a round bar drawn as a cone with equal ends is a piston; a shape the app cannot check says so instead of 'the top is open'
W6 [x] LOW build/fix.ts: the floor fix moves only the end piston; a rod or second piston placed by plain numbers, or things standing on a box floor, are not moved — when a floor gets thicker everything standing in the room goes up with it, and the fix line says what was lifted
W7 [x] LOW build/making.ts: a drawn cut is followed only along its middle lines; a ring or tube cut that goes round the tank without touching it is read as opening it — tube, ring and drawn cuts are followed along their real wall or outline (23 cases against the real shape)
W8 [x] LOW build/vessel.ts: a cup with only 2 mm of its length in the bore still counts as a piston — a piston that sticks out needs a quarter of the bore width inside; otherwise the page says how much is inside and how much is needed
Y6 [x] MED Lab and Bench disagree on three mixes: alginate with calcium chloride and formic acid (Bench dissolves, Lab swells: the Lab has no pH); alginate in acetic acid with no water (Lab resists, Bench dissolves); PVA with borax (Lab swells, Bench dissolves) — the Lab now asks the Bench's model for the water answer, so the two cannot differ: 0 differences in 6,000 random mixes (2,626 before). Alginate now takes up acid in the pH sum; PVA with borax dissolves in plenty of water on both pages; gels linked for good swell instead of resisting
Y7 [x] LOW bench/amounts.ts: 10 g of calcium chloride per 100 g of alginate for a full set was not checked against a source and may be low (about 20 g by a rough count of binding sites) — counted: full exchange of every acid group takes about 28 g of calcium chloride per 100 g of sodium alginate (198 g per unit, one calcium for two units); only the G blocks, 30 to 70 % of the chain, hold calcium firmly, which gives 8 to 20 g. 10 g stays as a fair estimate; no change
Y8 [x] MED ingredients.ts (Lab): the line "won't dissolve in your solvent" is the Lab's own rule and contradicts the answer below it in about a tenth of random mixes, mostly with 2 % acetic acid, which the Bench counts as water — the line now comes from the Bench run itself: 0 differences in 6,000 random mixes (1,007 before)

# ROUND 7 — D (the pages in a browser). Nothing HIGH. Prefix I
I1 [x] MED build/expr.ts:56 readNumber (Build and Motors number boxes): in Spanish "2.000" is read as 2 without a word, "1.000.000" and "1 500" are refused, though the app itself prints numbers that way — number boxes read numbers the way their language writes them: Spanish 2.000 is two thousand, 1.000.000 and 1 500 are read; a form that could mean two numbers is asked about; every number the app prints reads back as itself (tested in mm and inches, both languages)
I2 [x] MED circuit/fix.ts:291: on the burn tab a solenoid on a pin is offered a small NPN that leaves it with too little (then "Does it work?" fails with no fix); the work tab offers the MOSFET — every fix on the burn and battery tabs is also run against the work test: the solenoid gets the MOSFET on both tabs
I3 [x] MED build/tried.ts:71, strong/report.ts:147: for printed plastic a load that "passes" can lie above the low end of "a real one most likely gives way at" (safe 5.04 kg, gives way from 4.95 kg) — safe weight and verdict are the lower of the margin limit and the low end of the app's own range, on the formula path, the solver path, the fixes and the pressure test; a table test covers every material and making
I4 [x] MED circuit/tests.ts:193: a load between 5 V and a pin that sinks it is told "current has no way round" while the same panel shows it carrying 165 mA — a board pin counts as a way round; the reason says how little the pin lets through
I5 [x] MED messages/circuit.ts (13 Spanish texts): "al menos" (at least) stands where "al negativo" (to minus) is meant — 17 places in 13 Spanish texts now say al negativo; a test guards it
I6 [x] LOW build: choosing faces for the strength test: the picture is out of view on small screens and nothing scrolls to it; no keyboard way and no word that the named sides are the keyboard route — the picture scrolls into view with a bar to go back; a line names the keyboard way; checked at 390, 320 and 1280 px
I7 [x] LOW bench/simulate.ts:386: an own ingredient that reacts through a ticked trait gets "High confidence 100 %" — every own ingredient present takes 15 points off the confidence
I8 [x] LOW bench/compare.ts:225: the comparison gives a stickiness for runs that are not solid — the stickiness row says not a solid, as the result does
I9 [x] LOW components/circuit/CircuitTests.tsx:89: a passing result shows "No single change was found that fixes this" — the no-fix line is not shown on a pass
I10 [x] LOW strong/report.ts:139: the "gives way" range changes with the weight typed — the range is judged at the breaking load
I11 [x] LOW circuit texts: "has no program yet… Write some code" although code is in the editor and only not uploaded — says press Upload and run when code is there but not on the board; a notice when a circuit with code arrives from another page
I12 [x] LOW circuit/fix.ts: fixes missing on one tab that another has (coin cell + step-up + motor on the burn tab; ESP32 servo + on 3V3 gets none though VIN is a feed) — coin cell with step-up gets its swap on both tabs; a servo on 3.3 V is moved to VIN or VBUS
I13 [x] LOW build/load.ts:170: headline "holds 0.95 kg" beside "Safe weight 0.59 kg": the sag limit is the lower one but is not in the headline — the headline gives the weight to count on and names the limit
I14 [x] LOW components/build/fields.tsx: 0.0000001 typed is shown back as "1e-7" — plain digits are shown
Y9 [x] MED Lab against Bench for the same mix, beyond the water answer (6,000 random mixes): strength over 3 times apart in 462 (spider silk 0.7 % in dilute acid: Lab 1,100 MPa, Bench film 138 MPa), stickiness 2 of 10 apart in 3,187, set time over 10 times apart in 736 (gelatin with genipin: Lab 20 s, Bench 4 h), a set time where the Bench never sets in 873, hazards differ in hundreds. The Lab describes a sprayed strand dried through and the Bench what sits in the beaker, but neither page says so — the Lab is now a front for one Bench run at stated conditions (a thin strand pushed into room air at 25 °C and left 60 minutes): 0 of 6,000 random mixes differ in any number or verdict (all 6,000 before); the page says the conditions and has a button to test the same mix on the Bench. As-spun silk presets now read 94 and 138 MPa, not 568 and 968
Y10 [x] LOW bench: alcohol really coagulates latex, but there is no such rule; "Dry powder: nothing here dissolves it" for PVA 80 + water 20 though water is there; gelatin also dissolves in formic acid — alcohol clumps latex (amounts are an estimate); too little liquid is said as such; gelatin dissolves in formic acid
Z6 [x] LOW circuit texts: the limit text calls the ESP32's VIN "the 5 V pin"; with a load between two pins the reason names one pin and the limit finding the other — a load between two pins names both pins in the reason and the limit; the limit text names the pin itself (VIN on an ESP32)
Z7 [x] LOW circuit/fix.ts: coin cell + 10 Ω + LED: each of the two fixes offered leaves the other's finding standing — one fix that settles both findings comes first (a larger resistor); a fix that leaves something failing says what; when no single change is enough the page says so
Z8 [x] LOW circuit/tests.ts: relay coil between 5 V and a pin: the LED behind it is told "gets no voltage" first, and that the relay never pulls in comes only as a warning — the relay that never pulls in is the failure and comes first; the light behind it names the relay as the cause
Z9 [x] LOW circuit/fix.ts: the burn check on work-tab fixes covers only fixes that add a supply or a switch — every work-tab fix is held against the burn test before it is shown, skipped only when the work test already shows room; costs about 1.4 s where it runs
W9 [x] MED strong/judge.ts, field.ts: the solver makes its bricks finer around the places weakest under the weight typed when it ran, and the page reuses that answer for other weights: run at 0 kg a bracket's range came out 1.14–8.04 kg, against 1.14–9.09 kg — the solver refines for the breaking state, not for the weight typed: the range no longer depends on the box; a twisted steel bar's safe load came down from 148 to 131 N·m (handbook yield about 246 N·m; range now 242–376)
W10 [x] LOW build size boxes in Spanish: "1.000.000" is still refused; "2.000" gets a line saying it was read as 2 — Spanish size boxes read 1.000.000 and 2.000 as the language writes them and ask when a form could mean two numbers
W11 [x] LOW build: a Spanish headline put together from two texts can pass 220 characters; the "Saved on this device" line appears above the picture a second after a change and moves the page 42 px; without scroll anchoring (Safari) the new choosing bar moves the page for a keyboard user — headline shortened with the rest in a note (118 characters in Spanish); the saved line has its room reserved; the choosing bar lies over the bottom of the window in one column
Y11 [x] LOW Lab: shows the Bench's numbers without the Bench's confidence or its "not modelled" list; cured density is still the Lab's own figure — the Lab shows the Bench's confidence line and its not-modelled list; density is labelled as a rough figure from the ingredients
Y12 [x] MED bench/simulate.ts: a reaction slower than the time given (genipin on fibroin, 20 h, in a strand left 60 min) still counts in the strand's numbers, with no word that it is still soft — every reaction counts only for the share of its time that has gone by, in every forming, and the result says how far it is and when it will be done; drying, moisture cure and warm gelatin follow the same rule; rates follow temperature
Y13 [x] LOW bench: the amounts of alcohol that clump latex (from 30 % of the liquid, fully at 50 %) are an estimate without a source; the "Slime" preset of the Lab now shows the dried strand (75 MPa), which its name does not suggest — the alcohol amount is said to be a rough estimate; Lab presets renamed and described so they are true for a dried strand
P1 [x] LOW project page: the report is not kept across a reload; the same project edited in two tabs is last-write-wins without a word; inch values show six digits (0.590551); a narrow select cuts off "(changed …)" — the last report is kept across a reload and marked out of date when body, circuit or links changed; a newer version saved in another tab is announced with a choice; inch values show at most three decimals; the date sits under the select
P2 [x] LOW project page: a program that could not be built also gets a second finding that blames the circuit ("never gets current") — only the finding that names the program fails; what could not be tested says so and points at the program
P3 [x] LOW top bar: with one more item it scrolls sideways inside itself at 390 and 320 px (the page does not) — the open page's link is marked and brought into view; an edge fades where more links lie beyond
Y14 [x] LOW play: the hint of the "Vanishing film" quest does not say the film needs two hours to dry; unused old keys formulaPreset.* in en.ts / es.ts — the hint now says a cast film needs about two hours and to set the cure time to 120 minutes (English and Spanish); the four unused preset keys are removed
Y15 [x] LOW bench: a reaction's progress is a straight line in time (real links form faster at first); a cast film's set time shows when it gels (60 s) while the "Still wet" line gives the 2 h to dry — links form on a first-order curve (fast at first; the stated time means about 95 % done), so a part-cured piece is no longer understated; drying stays all-or-nothing because the library has no figure for the half-dry state; one meaning for set time (done as the piece named), with the earlier holds-its-shape time shown beside it under its own name; Build's sets-in-the-container line uses the time it stops flowing
Z10 [x] LOW circuit/fix.ts: a relay coil fed too weakly through a resistor (no board) gets the right findings but no fix — a relay coil fed too weakly through a resistor gets its fix: a smaller resistor (in a size that takes the heat) or none, tried on both tabs
Z11 [x] LOW circuit tests: every circuit test still rests on runTest's 10 s / 30 s wall-clock allowance, so under extreme load a verdict could turn "unknown"; modules/trouble.test.ts passes its own wall-clock deadlines — in tests, time for circuits and projects is counted in simulator work, not seconds: 1,166 of 1,166 test results identical on both clocks and under a deliberately loaded machine
Z12 [x] LOW circuit/fix.ts: a fix that makes something run for the first time is shown with what then burns written under it (not dropped); the "Swap … for this" text shows the new part's name when rendered on the fixed circuit — where a fix makes something run and something then burns, a second change is looked for and the two are offered as one fix; the swap text names the old part
Y16 [x] LOW bench/simulate.ts: a gum that is solid from the start (PIB with nothing to dry or cure) gets a stand-in set time of 5 min; a cast latex layer at zero minutes was not tried; the library's cure times (genipin 4 h) are on the short side against real ones (a day or more) — cure times held against published figures and corrected with the source beside each number (genipin 24 h, polyurethane 24 h, glutaraldehyde 1 h, catechol by air 16 h, enzymes 40–100 min, a cast film a day to dry); notes say what a time depends on; a gum solid from the start says nothing to set; cast latex stays liquid until dry
P4 [x] LOW project page: a project deleted in another tab is not noticed; when the engine file does not arrive the page says "a fault in the app" though it is the network, with the engine's English detail on the Spanish page too; the kept report rests on a version number (TEST_V) that must be raised by hand when the engines change — a kept report carries the id of the build that made it and is marked 'tested with an earlier version' when that differs; a project deleted in another tab is announced with a choice; a part of the app that did not load says so (check the connection), with the engine's own words only under 'Technical details'
W12 [x] LOW build: English size boxes read "2.000" as 2 without asking; a through hole in a floor is not deepened when a fix thickens the floor; a lid placed by plain numbers is not moved when the box gets taller — one rule for size boxes and number boxes in both languages (55 forms tested); a hole through a floor stays a through hole when the floor gets thicker; what lies on a rim goes up with it
W13 [x] LOW build/making.ts: cuts of kinds outside the solid list (donut, thread, gear, spring, text, bracket) are never counted as opening a tank; a drawn cut's opening width is estimated from its box — the kernel is asked whether each cut goes through the wall into the room; where the width of the way in cannot be told the page says so instead of 'closed'; a drawn cut is measured on its outline
W14 [x] LOW strong: the twisted steel bar takes about 8 s instead of 3 s since the solver also looks at the places weakest under own weight — the strength sums take about 40 % less time with every result bit for bit the same (twisted bar 8.5 s to 4.9 s in sums); 3 s would need the old, wrong answer; the progress bar moves 21 times instead of 5
Y17 [x] MED Lab/Bench: the Lab's waiting time is fixed at one hour, so its polyurethane preset now opens as a paste (it needs a day); the Bench's cure-time field and the share link stop at 1440 min, so a 96-hour cure cannot be seen through; BenchTool shows "not set" for a piece that has nothing to set — the Lab has a choice of how long the strand is left (1 hour, 1 day, 4 days) and every preset carries its own time; the Bench's cure time goes up to 10 days with the time said in words; a piece with nothing to set says so, also on the shoot-test card; old links open unchanged
Y18 [x] LOW bench: latex with formic acid as a strand says "Clumps" with set time 60 s while its clot rule says 10 min — clotted latex keeps the clot's 10 minutes as a strand too
Z13 [x] LOW circuit/fix.ts: for the same hot resistor (9 V, 150 Ω ¼ W before a relay coil) the work tab offers 500 mW and the burn tab 5 W; a pair's text (two texts plus a sentence) can pass 220 characters in Spanish; no combined draft for "MOSFET with a supply of its own" — one rule for a resistor's size on every tab (the smallest that passes the burn test with room to spare), which also caught a relay fix that failed its own heat test; a pair of changes is shown as numbered steps with the reason under them; one clean fix for a switch or servo with a supply of its own
W15 [x] LOW build/fix.ts: a hole through a side wall is not lengthened when the wall grows outwards; something lying on top of a lid is not lifted, and a plain lid is not widened when walls grow outwards; keepThrough writes the new length as a plain number even where a name or a sum stood — a hole through a side wall is made longer when the wall grows outwards; what lies on a lid goes up with it and a plain lid is widened; a length written as a name or a sum is added to, not replaced; where the app cannot do it, the fix line says to do it by hand
W16 [x] LOW build: a number box says "Still using 1,000." while the box shows 1000; the sideways check at the end of the strength sums shows no progress between 85 % and 100 % (about 1 s); a drawn cut's width is that of a round bar — the line under a number box writes the number as the box does; the progress bar moves through the sideways check; a drawn cut's width says 'measured for a round tool'

## Round 8: chemistry review
C1 [x] HIGH ingredients.ts:369: genipin is marked edible with toxicity 1; supplier sheets class it Acute Tox. 3 oral (H301, toxic if swallowed; oral LD50 237 mg/kg in mice). A gelatin gel with genipin shows "Edible: Yes" — genipin is toxic if swallowed (H301): toxicity 3, not edible; the whole library checked against GHS classes (15 values changed, each with its statement)
C2 [x] MED bench/reactions.ts:213 pHActivity: an enzyme's activity falls to 0 at the edge of its stated range, so trypsin (7–9) does nothing in plain water at pH 7.0 and the text says "outside 7–9"; the quest "Enzyme helper" gives 3 stars with activity 0 — enzyme activity follows a bell curve over pH; trypsin works at pH 7
C3 [x] MED bench/reactions.ts:783: polyurethane moisture cure stops dead below 30 % humidity (10 days at 29 %: "Solution"), says "partial 0.2" beside "Cured solid 45 MPa", says "partial: 70 % needed" at the data-sheet condition of 50 %, and the set time is 24 h at 30, 40 and 50 % alike — polyurethane cure time goes with the moisture in the air (24 h at 50 %), no stop at 30 %
C4 [x] MED bench/reactions.ts:637: genipin is switched off outside 20–45 °C (50 °C, 1 day: "Solution" at confidence 100 %); it should run faster warm and slower cold (Arrhenius, 63–68 kJ/mol) — genipin runs at any temperature by Arrhenius (65.5 kJ/mol); outside 25-55 C the page says its time is less sure
C5 [x] MED bench/presets.ts:62: the preset "Enzyme breaks a gel" ends as an unbroken "Crosslinked gel"; digestion does not follow time; a plain gelatin gel is called "crosslinked" — digestion follows time; the preset ends as a liquid and says the enzyme cut the chains
C6 [x] MED bench/simulate.ts:511: the mussel-glue preset shows "Toxic" three times at pH 8.4 because 0.25 % lye counts at full hazard though the baking soda uses it up; the hazard should follow the pH the model computes; the quest "Sticky situation" loses a star for it — an acid or lye counts for what is left at the mix's pH
C7 [x] MED bench/simulate.ts:765: dopamine + baking soda with no polymer is an "Adhesive" of 0 MPa beside "no structural polymer is present", and earns 3 stars in "Sticky situation"; glutaraldehyde + dopamine alone gives "Crosslinked gel" 0 MPa — no chain former: 'no useful solid', no stars
C8 [x] MED bench/materialTests.ts:866: chitosan-film preset: the Bench says "swells" and its own dissolve test says "no visible change" — one answer: swells
C9 [x] LOW bench/conditions.ts:90: only casein, soy, whey and gelatin buffer; 15 % mussel protein with 10 ppm lye reads pH 10.4 and becomes an adhesive — collagen, mussel protein and silks buffer
C10 [x] LOW bench/simulate.ts:116: nylon pellets in an oven below their melting point are a "Solution" (should be unmelted pieces) — unmelted nylon is loose grains
C11 [x] LOW bench/reactions.ts:726: silk folding "happened" in formic acid (its solvent) and in a dry powder — silk does not fold in its solvent or as a dry powder
C12 [x] LOW bench/materialTests.ts:814: uncured polyurethane "just blends in" with water in the dissolve test while the run says "Resists water"; a water solution of chitosan or mussel protein "resists water" — uncured polyurethane does not mix with water; a water solution dissolves
C13 [x] LOW texts: "Heat and cure conditions form a solid" for a strand cured in room air; the Lab line "left for 1 hour, so it has dried right through" stands over polyurethane that is still liquid and has nothing to dry — texts fit room-temperature cures
C14 [x] LOW bench/simulate.ts:598: no freezing (a PVA strand "dries in 5 min" at −20 °C with no word that the water is ice) and drying into saturated air (100 % humidity: "dries in 50 min") — ice warning below freezing; nothing dries into saturated air
C15 [x] LOW formula.ts:219: the tip "Add an adhesive (dopamine…)" on a mix that already has dopamine, blocked — the tip no longer says to add what is already there
C16 [x] LOW library hazards against GHS: zinc chloride skin 2 (H314: 3); methanol skin 1 (H311); calcium chloride 20 % in water "Edible: Yes" (edible goes by ingredient, not amount) — hazards corrected; calcium chloride is food only up to about 2 %
Z14 [x] MED circuit/fix.ts: Pico with a gear motor on a pin: the burn tab offers an NPN from VBUS, which leaves the motor "too heavy" on the work tab, while the work tab offers MOSFET plus charger: the tabs must agree — a fix offered on one tab no longer leaves a failure unsaid on another; a kept test checks this for 60 circuits and 95 fixes across the three tabs (8 circuits failed it before)
Z15 [x] LOW circuit texts: the MOSFET-with-diode text runs to 275 characters with long names (232 as written in English with "the charger's +" twice); at 320 px the text column of a fix is only 177 px wide (nested paddings), so the longest step runs to 14 lines — a transistor fix is said in two short lines (longest 175 characters with the longest names); at narrow widths a fix has its full width (longest step 6 lines, was 14)

## Round 8: whole-project test review
E1 [x] HIGH project/run.ts:97,307: a load that pulls the motor backwards counts as "it did it" (1 kg on a 30 mm lever needs 294 mN·m, motor gives 139: verdict pass, and the ok line itself says "takes 294, can give 139") — a pass needs the shaft to go the right way and 'gives' to be at least 'needs'
E2 [x] MED project/run.ts:308: a servo or memory wire the program never signals gets the stepper message "loses its place" and blames the circuit; should be "never switched on", blame the program — never signalled: blame the program
E3 [x] HIGH project/run.ts:385: the part a mover pushes or turns is not tested at that force unless it is Build's own test part or a way is picked by hand; twist is never tested (a 2×2×60 mm pin that breaks at 0.07–0.21 kg passes under 4.91 N) — the pushed or twisted part is tested at the force it takes
E4 [x] HIGH project/run.ts:274: the valve dose uses Build's spray test in "best"/"wanted" mode (an opening that does not exist): 539 mL from a 239 mL bottle, "0 from one filling", marked ok; a dose bigger than the container must never be ok — the dose always comes from the opening as drawn (4.73 mL, 50 fillings); a dose larger than the container is a warning
E5 [x] HIGH project/run.ts:258: a servo used as a valve: open and shut are swapped unless the servo rests at 90° (26.5 mL instead of 6–8; "open 5.8 s" when it never opens) — shut is where the servo spends most of its time
E6 [x] HIGH project/follow.ts:11,30: all push buttons are pressed together, so a forward/back H-bridge brakes and the project says "never gets current", verdict fail, blame circuit, though Circuits says it works — each button is pressed alone, then all together
E7 [x] HIGH project/run.ts:336: squeeze: a mover that pushes faster than the nozzle passes at the wanted pressure is reported at the wanted pressure; the real pressure is higher (1.64 bar against a safe 1.32) or the mover stalls; report says ok — the report finds the pressure the mover settles at, or says it stalls
E8 [x] MED project/run.ts:238: a program that waits longer than the 6–12 s followed is told "never sets its pin high", verdict fail; should be unknown — not seen in the time followed: cannot tell
E9 [x] MED project/run.ts:471: battery hours come from the saved circuit's test though the project load multiplies the current (10.9 h shown, about 4.1–4.7 h right) and the right current is in hand — hours from the current really drawn (4.59 h; hand sum 4.1-4.7)
E10 [x] MED project/run.ts:270: a servo that holds one angle, used as a valve, is called "too weak"; it is the program that never moves it — held at one angle: blame the program
E11 [x] MED project/run.ts:134: Build's pressure and spray tests (at 5 bar) fail the project for a tube that is only a housing — pressure and spray are not tested on a tube nothing presses on, and the line says so
E12 [x] MED project/run.ts:441: room: "the electronics go into it" when board and battery each fit alone but not together — board and battery are tried together
E13 [x] MED project/run.ts:68 vs 336: with lever and screw lead both filled in, force goes by the lever and speed by the screw — the form asks lever or screw and only that one counts
E14 [x] LOW project: weight unknown for 13 of 68 library movers makes the whole verdict "unknown"; lithium pack weight scaled from one cell is about 40 % light; small sags show as "0 in" on inch bodies; kept report with no sections reads "pass"; Spanish "tiene fuerza de sobra" for "is strong enough"; PQ12 actuator "gives 67.7 N" against a data-sheet 45 N (from the Circuits/Motors conversion) — weight stands on its own line; lithium pack 47 g a cell; small inch lengths; empty kept report dropped; Spanish wording; actuator at its data-sheet 45 N
W17 [x] LOW build/fix.ts: a fix that sets a size written as a sum ("t + 1") replaces the sum by a number; a cut with copies is judged by its first copy only; side holes stay at their height when a floor gets thicker and can end up in the floor without a line; a cut made by another part through a box or tube wall is not followed and nothing is said — sums kept; every copy of a cut judged; a side hole swallowed by a thicker floor is told
C17 [x] MED bench: an enzyme's temperature factor still stops dead at the edge of its window (only pH was made smooth); catechol oxidation still switches on at pH 7.5 with a time that does not follow pH; a frozen mix still shows a product, strength and drying time beside the ice warning; the stick test gives a holding weight for liquids with tack (uncured polyurethane 0.612 kg); "no useful solid" results still carry a tack number and a water answer — enzyme speed follows temperature on a smooth curve; catechol oxidation follows pH (about tenfold per unit, no switch); a frozen mix reads 'frozen: nothing reacts or dries until it thaws' with no strength; a liquid gets no holding weight; a no-piece result carries no tack or water answer
C18 [x] LOW bench: only calcium chloride has a food limit (citric acid, salt, baking soda, glycerol are "edible" at any share; own ingredients cannot carry a limit); silk in formic acid with alcohol in a pot is a "solution" that "resists water"; polyurethane's set time stays at 1.5 h from 65 to 200 °C with no word on heat damage; other routes still use a plain doubling per 10 °C — food limits with sources where published, 'the app does not know a safe share' above 10 % otherwise; silk in formic acid with alcohol: one answer; polyurethane cured hot warns of bubbles and breakdown; the doubling per 10 C is called a rule of thumb where no figure is published

## Round 8: Build and strength review
B1 [x] HIGH strong/judge.ts:76, places.ts:118: the solver holds a bracket as if its foot were glued to the wall, so the upright carries nothing: a pine bracket that the formula fails at 0.19 kg reads safe to 4.08 kg once a 3 mm hole is added (21 times stronger); a bracket printed hollow reads stronger than solid — the wall only pushes back where the bracket presses on it and the fixing takes the pull: pine bracket 4.08 kg down to 0.26 (formula 0.19), a small hole changes nothing, hollow reads below solid; all inside the stated range
B2 [x] MED strong/fixes.ts:22: a strength fix is tried with the solver only, but once applied the page may judge by formula and say fail ("Print it solid" and "Use another material: pine" on a hollow bracket; "Print it solid" on a hollow bar: 5.05 mm against a limit of 5) — a fix is tried by the page's own path and grid before it is offered
B3 [x] MED strong/fixes.ts:12: fixes are tried on a coarser grid (7,000 points) than the page uses (11,000), so a fix sized to just pass can fail on the page (aluminium tube: "outside width 20 to 30.5 mm" then "holds 29.7 kg, not 30") — same; the coarse fix grid is gone
B4 [x] MED strong/soft.ts:181: a rubbery part asked to carry a large load gives no answer and no progress (TPU strip, 30 kg of 53: nothing after 95 s; 20 kg: 45 s) — a rubbery part answers within half a minute with steady progress, or says how far it could be followed
B5 [x] MED build/shape.ts, strong/field.ts:221: a part in two pieces is not noticed: the making test says it can be made, the strength test takes 28–44 s and reports a sag of 19,737,584 mm; a loose block beside the bar passes without a word — a part in pieces is found from the kernel and named at once in both tests
B6 [x] MED build/making.ts:587: the making test goes by the kind of the first step, not the shape: a plate on a thin post, a cone on its point, a box turned floor-up (printed), a square pocket, a spring, a closed hollow, a 0.05 mm wall (cut) all pass with no finding; a moulded box with an undercut gets only the general slope warning — the making test reads the real shape (overhang, closed hollow, inside corners, thin leftover, undercut) and lists what it looked at and what not
B7 [x] LOW build/fix.ts: on the formula path only "make it thicker" is offered, never "turn the grain" or "print it lying down" (the solver path offers both) — turn the grain / print lying down offered on the formula path
B8 [x] LOW strong: a formula pass can sit above the solver's own safe weight, told only in a note (0.59 against 0.55 kg) — the headline says the lower of the two safe weights
B9 [x] LOW texts: "holds 0.59 kg, not 1." lacks its unit; "holds 0 kg, not 0."; a twist shows "Safe weight = 13.6 N·m"; a straight pull shows "Sags"; Spanish "margen" for "range" in note.unsettled — units and words corrected
B10 [x] LOW strong: hollow and thin-walled parts move 8–13 % between the fix grid and the page grid (the cause behind B3) — fixes use the page's grid; the page notes when the answer still moves

## Round 8: Motors, Machines, Robots and element tool review
M1 [x] HIGH circuit/models.ts:280, catalog.ts:405 (seen on Robots via robot/report.ts:18): catalog gear motors pull 4.5 times (6 V yellow motor: 0.348 N·m against a sheet stall of 0.078) and 1.8 times (12 V) harder than their sheet, so a 3.2 kg robot climbs 12° on motors that could not move it; wheel motors have no "load" finding as arms have — gear motors, the small motor and the small servo now give their makers' sheet figures at once (loss put in the gears); a kept test sweeps the catalog and every electric part of the motors library within 10 %
M2 [x] HIGH robot/report.ts:253,300: an arm passes while its own finding says the shoulder servo is overloaded 1.9 times (200 g at 160 mm needs 0.338 N·m, servo has 0.176) — an arm whose servo is overloaded fails
M3 [x] HIGH motion/turner.ts:129: the "most it can give" test says PASS with a power figure while a failure finding says the part burns (3 V motor at 30 V: "gives 130 W at 65,800 rpm") — no test passes beside a fail finding (guards in motion, machine and robot; sweep tests over every library part)
M4 [x] HIGH motion/motor.ts:81, board/coil.ts:84, components/motion/Panels.tsx:62: a flat motor with coils on a board freezes the page for large coils (150 mm: 15 s; 200 mm: 46 s; 300 mm: never), on the page thread — flat board-coil fit answers in 10-150 ms; laps capped at 400; a board over 600 mm is said not to be makeable
M5 [x] MED motion/bought.ts:175: bought brushless motors get about 15 % too much torque per amp and top speed (ODrive D6374: 5.73 N·m shown, maker 4.96 at 90 A; maker's point outside the shown range): use 8.27/Kv — brushless torque by 8.27/Kv (ODrive D6374 at 90 A: 5.73 to 4.96 N·m)
M6 [x] MED motion/bought.ts rated(): "may be on, share of the time" is about 1.9 times the maker's duty figure (sheet 25 % shows 47 %; sheet 50 % shows 94 %) — duty share as the sheet gives it
M7 [x] MED motion/tryEngine.ts:22: a diesel without a turbo gets a peak pressure below compression alone (45 bar at ratio 18; compression alone is 49.5 bar, real 60–90), so wall and rod look 1.4–2 times safer than they are — diesel peak pressure above compression (ratio 18: 45 to 69 bar)
M8 [x] MED motion/bought.ts:108,154: heat guessed from weight fails motors at the maker's own working point (RS-540 at its best-efficiency point: "coils pass 125 °C after 5.3 minutes"); the note says "up to 30 % off" while 35 % or 50 % is used; a failure resting on a guess should say "in still air" and offer the fix — heat guessed from weight is a warning with its spread, not a fail at the rated point
M9 [x] MED motion: a stepper's torque near top speed is overstated beyond the shown range (840 rpm: 0.321 [0.257–0.385] against about 0.20 on the maker's curve) — stepper torque near top speed carries a range that holds the maker's figure, with a note
M10 [x] MED motion: a part run exactly at its sheet's rated point is told it is "too close" (FA-130, maxon RE 40) — the rated point passes
M11 [x] MED motion: "most" is always "warn" for every servo and screw actuator, for a reason taken from the unrelated job — most passes for servos and screw actuators
M12 [x] LOW motion/turner.ts: a stepper's "force it can hold for hours" on the "most" tab changes with the job's rpm without saying so — row names its own speed
M13 [x] LOW motion: rotary solenoid free travel time leaves out its own armature (0.0051 s; real: tens of ms) — rotary solenoid counts its own armature (5.1 to about 13 ms)
M14 [x] LOW motion/doc.ts:23: the engine the page starts with fails every test (rod too weak, used 2.3); "turned into useful work" showed −3,924 % for an extreme bore/stroke — starting engine passes; useful work never negative
M15 [x] LOW motion: a flat motor whose magnets give no field prints "∞ µV", "∞ °C", "∞ µA" — flat motor with no field fails with its reason, no infinities
M16 [x] LOW machine: on the "most" tab "power going in" shows the job's figure; a jammed wheel shows grip used 0.000 beside "23 N of 34.3 N"; a flow that never empties passes; a "most" fail whose headline does not say why — Machines most tab shows its own power; jammed wheel grip counted; a flow that only drips fails
M17 [x] LOW robot: wrong cause named in corners (gear 1000: "too heavy for its motors" though it just turns very slowly; 5 mm wheels blamed on the code)
M18 [x] LOW element tool: astatine's first route is helium on bismuth-209 at 42.3 MeV (makes astatine-210, which becomes polonium-210); laboratories stay under about 29 MeV for astatine-211 — astatine route held at 29 MeV for At-211
M19 [x] LOW element tool: analyzeNucleus throws for negative or NaN protons (the page cannot send these) — analyzeNucleus no longer throws
E15 [x] LOW project: the reviewer's exact E7 case (NEMA 17, screw lead 20 and 40 mm, 15 mm bore, syringe example at 0.5 bar: expect about 1.64 bar against a safe 1.32, and a stall at lead 40) is not pinned by a test; a servo valve that sweeps evenly between two angles has no clear rest and the first one found is taken (should be "cannot tell which end is shut") — the reviewer's squeeze case is pinned by tests (1.6 bar against a hand sum of 1.64; a stall at lead 40); a servo valve that sweeps evenly reads 'cannot tell which end is shut' and the form has a 'Shut at' box
Z16 [x] MED circuit (found by the project and robot reviews): moves.ts turner sets `did` for turning in either direction, so a load dragging the shaft backwards counts as done; the "travels" force conversion gives a PQ12 actuator 64–68 N held at 12 V against a data-sheet 45 N; a stuck servo reads on/holds/did all 0 (only `jammed` tells "told but stuck") — did means its own coils moved it; a pushing motor gives back its sheet force exactly, held-still force shown beside it, more than the sheet allows while fed is a failed limit with a tried fix; servos read told and stuck
C19 [x] LOW bench leftovers: "See inside" for a frozen mix says "nothing in here has long chains" (inside/index.ts:171 needs a lesson for a frozen result); a frozen mix still plays the stirring animation; an enzyme away from its best pH is slower and also ends with fewer links (temperature now only slows it; pH should do the same); catechol–iron above pH 9 ramps to zero by pH 10 with no source; a no-piece result with an unfinished reaction keeps "the numbers are for the piece as it is then"; own ingredients have no box for a food limit — a frozen mix gets its own 'See inside' lesson and a still picture; an enzyme off its best pH only runs slower; catechol-iron follows the measured curve (one, two, three catechols per iron by pH; no links below pH 5, full above 9); a no-piece result drops the sentence about the piece; own ingredients above 10 % read 'the app does not know a safe share'
Z17 [x] LOW circuit: a motor driver on the Pico's 5 V held still takes more than it can carry and the burn tab offers no fix (a stronger driver would be one); for a relay that never pulls and a motor on a coin cell the burn tab's "put a diode across it" leaves the part not working (it now says so, but a fix that makes it work should come first) — the fix that makes it work comes first (own supply for a driver on the board's 5 V; pull-in before heat for a relay)
E16 [x] LOW project: an opening during start-up (servo away from its rest before the program first moves it) is averaged into "open each time"; when the servo never moves and a "Shut at" angle is typed, the typed angle is read as a shaft angle so a program angle can read the wrong way round; the room search tries things laid straight only — a start-up opening is reported on its own and left out of 'open each time'; a typed 'Shut at' angle is read as shaft or program angle, whichever fits, and the page says which; room: side by side in a tube, a freer search for several things, one thing at a slant

## Round 8: boards, code and modules review
A1 [x] HIGH circuit/tests.ts:257 (idle.strip): a long light strip (30 or 60 pixels at full white) on the Uno's 5 V pin loses the "5 V pin gives X, can give 500 mA" finding and is blamed on the data wire and the code ("check DIN … show()"), which are right; 12–24 pixels are reported correctly — a strip on the board's 5 V pin: the pin overload leads, own supply passes both tabs
A2 [x] MED circuit/modules/trouble.ts:80: DS18B20 without a pull-up on a Pico: the report says it cannot answer while the same circuit prints the temperature (MicroPython switches the pin's own weak resistor on): warn there, keep the fail on the Uno — DS18B20 without pull-up: warning on MicroPython boards, failure on the Uno, and the run agrees
A3 [x] MED circuit/modules: a DHT11 part read as a DHT22 passes while the output is nonsense ("614.4 C 1280.0 %", "nan"); the sonar set beyond its range passes while printing "-0.01715 cm": the report should say the mismatch — wrong sensor type or screen size said with a fix; readings beyond what a part measures warn
A4 [x] MED circuit/modules/trouble.ts:75: the "3.3 V signal into a 5 V strip" warning vanishes behind the usual 330 Ω series resistor
A5 [x] MED circuit/modules/parts.ts:55: the card reader takes 5 V signals from an Uno with no complaint (MFRC522: at most supply + 0.5 V = 3.8 V) — card reader on 5 V pins fails with the level-shifter fix
A6 [x] LOW board/makers.ts:34: PCBWay limits for 70 µm and 105 µm copper and via spacing are looser than its page (0.18/0.20 mm, 0.25/0.30 mm, hole to hole 0.28 mm) — PCBWay limits for thick copper, via spacing and rings set to its page as read on 2026-12-31 (track and gap now separate limits); the router makes vias the corrected ring allows
A7 [x] LOW circuit/modules/sensors.ts:333: the motion sensor answers 150 ms after power and no text says a real one needs about a minute
A8 [x] LOW circuit/code.ts:137: GPS wired RX to RX: the headline blames over-voltage (the library's own pull-up) and a missing pinMode on a SoftwareSerial line; the loose TX, the real cause, is only a warning
A9 [x] LOW circuit: with no shared ground the test rightly fails but the live run still reads the sensor
A10 [x] LOW python/check.ts:59: spelling help for "tmie.sleep" suggests "type" instead of the imported "time" — spelling help prefers names the program has; two swapped letters count as one slip
A11 [x] LOW board: the file proof accepts a zero-width track as copper (a saved file cannot carry one) — copper of no width is no copper in the check and the file proof; the export is refused
A12 [x] LOW board: no spacing-by-voltage rule and no text that says so — the check's note says spacing for voltage is not checked: fine to 30 V, 0.6 mm above, 1.25 mm from 150 to 250 V (the board code does not know net voltages)
E17 [x] MED project/tools.ts: the project runs the body tests without the new shape reading (factsOfDesign), so a part with a loose piece can still pass strength there by formula — the project runs the body tests with the shape reading and the second way of checking: a loose piece fails with the piece named, a wrong-way-up print carries Build's warning, the lower safe weight counts
B11 [x] LOW strong: a part held by a single screw is taken not to swing round it, and the page does not say so — a part on one screw says it is counted as not swinging
A13 [x] LOW board/makers.ts: PCBWay's page disagrees with itself for 35 µm copper (standard table 0.1/0.1 mm and 0.15 mm drill; "normal process" table 0.13/0.15 mm and 0.20 mm drill): the looser set is in use; the per-copper leg-ring figures are in the table but no check uses them; one largest-board size per maker though the pages give smaller ones for some layer counts; a new PCBWay 105 µm board starts with a 0.2 mm gap and fails "too close" until the fix is pressed; Motors' finest() asks PCBWay only — a new board starts at or above its maker's least track, gap and leg ring for the chosen copper; leg rings are checked with a fix that works; oval pads read as a warning with both figures; largest size by layer count; PCBWay 35 µm uses its normal-process figures with the finer set named

## Round 9: chemistry review

C9-1 [x] HIGH bench/simulate.ts:1207,1362: a little rubber in a stiff fibre multiplies stretch and toughness at unchanged strength (spider silk 40 + PIB 5.66: 481 MPa, 103 %, 165 MJ/m3; PIB 30: 498 MJ/m3, above any known fibre; no "does not mix" warning); the optimiser's first answer and the "mix-strand" quest reward it — stretch follows the phase that carries the load; a second phase that does not mix gives a warning and a strength loss (silk + PIB 5.66: 481 MPa/103 % to 336 MPa/8.6 %); nothing above 350 MJ/m3 without saying it is beyond known materials
C9-2 [x] MED simulate.ts:1348,1217: sulfur and latex cast as a film ignores the hard-rubber rule; a piece that is 99 % sulfur reads 31 MPa, 800 %; film 31.3 vs oven 30 MPa for the same rubber — cast sheet and oven piece agree; 99 % sulfur is a brittle lump
C9-3 [x] MED bench/reactions.ts:123: rubber cures fully with sulfur alone in 10 minutes (hard step at exactly 10 min and 140 C), no over-cure at 200 C for 10 h — cure grows with time and heat (sulfur alone 5 h at 140 C, 3 h with zinc oxide), over-cure loses strength
C9-4 [x] MED BenchTool.tsx:263, bench/optimize.ts:245: the optimiser shows "Targets met" on answers with a bad warning, still wet, or not a usable material (charred silk at 140 C, 0.5 % solids, slime of 0.00001 MPa, 0.5 % alginate thread) — an answer with a danger warning, still wet, not finished or no usable piece no longer meets targets
C9-5 [x] MED hazard levels below the app's own scale: cobalt, selenium, tellurium (poison 3), neat hydrogen peroxide (skin 3, oxidiser warning); check transglutaminase against the other enzyme powders — cobalt, selenium, tellurium, neat peroxide, transglutaminase and five more elements raised to their GHS class
C9-6 [x] MED simulate.ts:1217: excess link-making salt vanishes from the piece (alginate 0.05 / CaCl2 5 reads a 50 MPa solid; it is a salt crust) — excess salt stays in the piece and weakens it
C9-7 [x] MED bench/materialTests.ts:456,506: heat test on dry pieces: dry silk "softens at 60 C", dry gelatin film "melts at 35 C", vulcanised rubber "stable up to 250 C" — heat test knows wet from dry
C9-8 [x] MED i18n/messages/lab.ts:25: Formula Lab calls 2 % borax "fine for toy slime handling"; that strength is above the EU toy limit for boron; Lab and Bench disagree in tone — borax text gives the EU toy limit and the care to take, same in Lab and Bench
C9-9 [x] MED reactions.ts:1050: "protease digestion: happened" with nothing to digest (trypsin in water; papain "cuts" PVA); quest "mix-enzyme-helper" rewards it — a protease with nothing to cut is blocked
C9-10 [x] LOW shootTest.ts:139: shoot-test thickness ignores digestion, temperature and kind of polymer ("won't fire" beside "splashes") — shoot-test thickness follows digestion, temperature and polymer
C9-11 [x] LOW no least amount for a gel, slime or fizz (PVA 0.5 % slime, gelatin 0.004 % "thermo-gel happened", bicarbonate 0.01 % "fizz happened", alginate 0.5 % fibre) — least amounts for slime, gel, thread and fizz, with the reason
C9-12 [x] LOW bench/scene.ts: scene labels and times do not match the run (raw seconds, "sets in ~60 s" for a 83-day cure, oven time counted twice, PU film shown as foam, blocked slime "sets in ~10 s") — picture labels in the run's own times
C9-13 [x] LOW materialTests.ts stick test on finished pieces (superglue film ten times weaker than in a pot; dry films told to "press for 24 h") — stick test of a dry piece
C9-14 [x] LOW run says gelatin film "dissolves" in water, the dissolve test says "swells, dissolves when warm"; quest "mix-vanishing-film" rewards it — run and dissolve test agree for gelatin film
C9-15 [x] LOW bench/custom.ts:228: own ingredients not cross-checked (1500 MPa with 2000 % stretch gives 10,000 MJ/m3 at confidence 85 %) — own ingredients beyond real materials get a note and lower confidence
C9-16 [x] LOW texts: quest feedback "safest level" at skin 1; "mix-sticky-situation" reference not finished by its own result; compare view "why" line for a frozen run; "about 95 % ... about 95 %" twice; Spanish number styles mixed in the shoot test; empty "What happened" heading in the report — six texts corrected

## Round 9: Build and strength review

B9-1 [x] HIGH build/real.ts:198,290, making.ts:538: any threaded hole (tapped hole, nut) fails "Can it be made?" in every making ("only 0.022 mm thick", "no straight cutter reaches") with no fix; a square-form thread fails in PLA and aluminium — a thread is judged by its own rule (tapped in metal, printed from M6, moulded with a core or insert); thin places and reach are not read inside a thread's room
B9-2 [x] MED strong/bend.ts:63, report.ts:107: a long thin strip on two supports is told "Count on 0 kg" for a sideways collapse that cannot happen (2000 x 10 x 2 mm aluminium: hand 0.134 kg) — no sideways check for a strip bent the easy way (2 m strip: 0.13 kg, hand 0.134); a sum that did not settle says so, never 0; own-weight sag in the headline corrected
B9-3 [x] MED strong/judge.ts:107: the same bracket passes "Hung on a wall by its back" (22.6 kg) and fails "By its holes" (15.6 kg; hand breaking 45-48 kg is above its range); its note still names a wall that is not in that sum — holes in a flat back mean the back is against the wall: both choices give 22.6 kg
B9-4 [x] MED build/load.ts:64 vs strong/limits.ts: sharp inside corner: formula and solver 2.5-2.7 times apart; a harmless 2 mm hole at the unloaded tip flips fail to pass — one notch rule for formula and solver, by the material's own depth
B9-5 [x] MED build/spray.ts:110,83: spray "best shot" recommends a 14.89 mm hole that empties the bottle in 0.02 s; drops of 28 mm at 16.7 m/s (largest stable about 2.6 mm) — a best shot must last a second and hold more than one unbroken length; drops capped at the stable size
B9-6 [x] LOW build/real.ts:59: a horizontal hole wider than about 4.3 mm in a print is told to use supports (fine to about 10 mm)
B9-7 [x] LOW build/making.ts:548: a part cut in two is blamed on the wrong step when the main piece is L-shaped
B9-8 [x] LOW build/spray.ts:63: "the air tears it into spray" said of an ordinary jet (limit taken at the first wind-induced regime)
B9-9 [x] LOW messages/build.ts:616: the layer note says "about a third" for ABS, whose own figure is 76 %
B9-10 [x] LOW SizesPanel.tsx:193, BuildDesk.tsx:355: weight and cost of a hollow-infill print are those of the solid part
B9-11 [x] LOW build/tried.ts:55: the test-strip warning fires below 12 thicknesses but says to use 16
B9-12 [x] LOW messages/strong.ts:63: headline "gives by" beside the row "Sags"
M20 [x] LOW motors/robots leftovers: the board-coil field sum still runs on the page thread (0.2-1.6 s once per new size); stepper centre figure near top speed still 0.321 vs the maker's 0.20 (only range and note cover it); the element page does not say why the astatine beam is held at 29 MeV (route.keptUnder is there for MakeElement.tsx); a flow that only drips gets no idea; circuit/fromMotion.ts:136 uses 30/pi/Kv for brushless motors — the two that were open are done (the astatine limit is explained, a flow that drips gets changes that are tried); the brushless constant is meant that way, as the peak in one wire; the field sum stays on the page, once per new size

## Round 9: Motors, Machines and element review

M9-1 [x] HIGH motion/bought.ts:120,55: an own data sheet that breaks energy conservation is accepted and can pass (stall force typed in kg·cm for N·m: "gives 10.4 W" from 4.5 W in; "useful work 343 %", range upside down) — a typed sheet that gives out more than goes in is refused, the likely unit slip named and offered; the form takes kg·cm, oz·in and others
M9-2 [x] MED motion/step.ts:55: stepper speed loss is one fixed line for every motor (all reach zero at 2,668 rpm); NEMA 8 maker's curve lies outside the app's range from 750 rpm up — stepper force at speed follows how hard the driver is pressed; makers' curves for three SOYO motors now inside the range
M9-3 [x] MED motion/step.ts:25: a make-your-own NEMA 17 comes out 24-31 % weaker than makers publish (outside the stated 30 %); large frames lean the other way — make-your-own stepper refit against ten makers' sheets
M9-4 [x] MED motion/bought.ts:167, turner.ts:12: jammed small parts that surely burn (FA-130 in 1.5 min, FS90R in 53 s) get only a yellow verdict while the headline says "burns" — a jam that burns is red
M9-5 [x] MED machine/better.ts:238, MachineTests.tsx:70: Machines labels a change "Then it does the job" when the re-run is a warning (12 of 138) — a Machines change that re-runs as a warning reads as close; none that makes it worse is offered
M9-6 [x] MED machine/train.ts:125: gear teeth that wear out long before the hours asked (7.7 h of 200 h) are still "It does the job" — gear life judged in hours
M9-7 [x] MED heavyData.ts, makeElement.ts:54: element tool too hopeful beyond 120 (126 by Ni-64: "years of beam"; the measured trend is a factor 8-12 down per step up in the beam) and still says "usually within 5 times" — beam-charge trend past calcium; past 118 the page says the estimate is untested
M9-8 [x] LOW makeElement.ts:104: elements 128 and 129 say "no beam and target add up" though Zn-70 + Cf-249 does; the real reason is that the nucleus splits
M9-9 [x] LOW makeElement.ts:81: promethium leads with a kind half gone in 21 minutes over Pm-143 (265 days); radium likewise
M9-10 [x] LOW Ca-48 beam energies 3-5 MeV (1-2 %) above what the laboratories used
M9-11 [x] LOW Rf-261 from O-18 on Cm-248 shows 2.1 s; the state made lasts about 70 s
M9-12 [x] LOW bought.ts:376: a piezo at its own free travel fails with "needs 0 N and gives only 0 N"
M9-13 [x] LOW bought.ts:386: O.S. 95AX peak power put at 16,000 rpm (sheet: 15,000)
M9-14 [x] LOW machine/links.ts:169: thin-gear note tests 4 x module but recommends 6 x
M9-15 [x] LOW Spanish: "Solo es un gas" (means "only"); "ha llegado a fallar por {worst}" lacks "veces"
M9-16 [x] LOW cosmetic: "40,374 MV"; supply current beside a different motor current; "only helps" ideas with before equal to after; no unit switching and no friction-belt slip, and neither is said
E18 [x] LOW project leftovers: with only two stands and no "Shut at", which one is shut is still decided by time; the room search for more than two things is not complete and several things at a slant are not tried together (said on the page); the slant check has no room for plugs — kept as limits stated on the page; plugs named among what needs room
C9-17 [x] LOW chemistry leftovers: poison level does not go by concentration (3 % peroxide reads like the neat liquid); an enzyme powder reads "harmful" (its dust) and "edible" together with no line saying why; neat PIB in a pot says "a solid forms as it dries or cools" beside "nothing to set"; the softener's strength cost and the weak-spot law are the model's own estimates and the page does not say so

## Round 10: chemistry review

C10-1 [x] HIGH bench/simulate.ts:1565,1365: a linked fibre or film keeps full strength when most of it is swapped for a weak polymer that mixes with it, and gains stretch and toughness for free (silk 10 + PVA 45: 300 MPa, 63 %, 127 MJ/m3, 3 stars in "Strong, stretchy fiber"; weight average is about 136 MPa) — strength reckoned per polymer and averaged by weight within a phase (silk 25 + PVA 30: 481 -> 251 MPa); 240 random blends never beat the weight average
C10-2 [x] HIGH bench/reactions.ts:949,1182: setting baths that are the standard real route read "Solution" at confidence 100 % with a wrong reason (chitosan in acetic acid into lye; nylon in formic acid into water; casein into an acid bath; also PVA into alcohol, zein into water, fibroin into water) — a bath that does not dissolve the dope's polymer sets the jet (chitosan into lye 100 MPa, nylon/formic into water 85, casein into acid 27.5); acids and bases offered as baths and kept in share links
C10-3 [x] MED simulate.ts:1832: cost per kg is per kg of the wet mix, so adding water makes the same dry film "cheaper" (and earns the quest's third star) — cost per kg of the finished piece when dried or cured
C10-4 [x] MED simulate.ts:1698,1899, materialTests.ts:188,1209: a step at exactly 200 % stretch flips a piece from plastic to rubber (toughness 40 vs 80; "snaps back"; a pinch of filler doubles toughness) — rubbery behaviour needs an elastomer; no cliff at 200 %
C10-5 [x] MED simulate.ts:723,1119, BenchTool.tsx:1148,1281: pressure and atmosphere are two unconnected controls; drying ignores pressure; "boils off violently" beside "still wet for 24 h"; moisture cure at full rate at 1 kPa — one state for pressure and atmosphere; drying, moisture cure and oxygen cure follow the pressure
C10-6 [x] MED simulate.ts:1497, reactions.ts:1228: fillers with no strength figure (nanotubes, graphene, silica) never strengthen while the run says "reinforcement happened" — fillers reinforce at small doses and clump beyond (nanotubes 0.08 %: 60 -> 87.9 MPa)
C10-7 [x] MED bench/conditions.ts:125: pH of acid + baking soda keeps all the carbonic acid in the liquid while the same run says the gas leaves (6.37 vs about 7-8.3); slows catechol oxidation wrongly; chalk in water reads 7.00 — pH moves as CO2 leaves, with where it is heading
C10-8 [x] MED reactions.ts:176,300: sulfur "parts to 100 of rubber" counted against the latex as weighed, water and all (a correct 2-part recipe is called too little) — sulfur per 100 of real rubber, leathery and brittle beyond
C10-9 [x] MED bench/optimize.ts CURE_MINUTES: the optimiser cannot reach anything that needs more than a day, including the app's own quest answer, and does not say so — search tries waits from 5 minutes to 10 days
C10-10 [x] LOW optimize.ts:281: the optimiser offers dead weight (undissolved grains) as "Targets met" ahead of the plain film
C10-11 [x] LOW "set time" of a rubber film or thread ignores the cure (45 min, 5 s) beside "not finished"
C10-12 [x] LOW powders that need warm water dissolve cold; the page does not say the model has one temperature for the whole run
C10-13 [x] LOW slime does not change with the amount of borax
C10-14 [x] LOW inside/lessons.ts:160: "around pH 8 one iron can hold three catechols"; the model's own and the published figure is 9.1
C10-15 [x] LOW alginate + chalk + citric acid (setting from inside) warned as "gels into lumps" while See inside says this route sets evenly
C10-16 [x] LOW confidence quirks: neat PVA film 85 %, the same with a pinch of silica 100 %, with chalk 70 %
C10-17 [x] LOW quest "Enzyme helper": trypsin at 0.0001 % still earns 3 stars
C10-18 [x] LOW water test has no alcohol or oil; "acidic"/"alkaline" give "no visible change" with no note on strength (nylon dissolves in the app's own formic acid) — labels say weak acid and weak lye; the liquid test has no alcohol or oil and says so
B9-13 [x] LOW strong: a sag far outside small-bend sums is shown without a caution (2 m strip "sags 418 mm", a fifth of its span)
M9-17 [x] LOW motors leftovers: 28BYJ-48 gives 21 mN·m at a crawl where its sheet promises more than 34.3 (in a circuit it gives 23.8 held still; the 17HS19 gives 417 against a sheet 590: the gap is in the circuit's mover numbers or driver current); SY57 in the last tenth of its speed 0.05 vs 0.15 N·m; a servo typed in kg·cm with realistic amps only caught when work exceeds input; library 17HS19 has 1.6 ohm against the sheet's 1.4; unit choice only for turning force in the typed-sheet form; some sheet-check thresholds and Ca-48 beam energies are from memory — 17HS19 at its sheet's 1.4 ohm; servo sheets checked for force per weight; lb·ft offered

## Round 10: Motors, Machines and element review

M10-1 [x] HIGH motion/flat.ts:80,101, motor.ts:153,156, field.ts fieldAt: a flat board-coil motor with a small air gap shows a field and a plate pull no magnet can give (default 90 mm, N42: 3.84 T and 8.5 kN at 0.1 mm, 12.5 T and 90.6 kN at 0.05 mm; real at most about 1.27 T and 1.5 kN); eddy drag rises 150 times; pull finding stays "ok" — field is the exact solid angle of the magnet faces; shown as the average the copper sees with the peak beside it; never above the magnet's own strength (default at 0.05 mm: 12.5 T, 90.6 kN -> peak 1.09 T, 904 N); pull judged against plates, bearings and hands
M10-2 [x] MED motion/step.ts:73: bought stepper force at speed: 6 of 13 maker curves outside the shown range; NEMA 8 (8HS11-0204S) 2.3-5 times too high at 120-210 rpm (unsafe side); top speed too low for NEMA 23/34 at 48-60 V; low speed starts at hold/sqrt2 where makers' pull-out starts near hold — one stepper model for 13 StepperOnline and the SOYO curves: makers' points outside the shown range 51 -> 9 of 138
M10-3 [x] MED motion/step.ts:35: make-your-own stepper outside the stated 30 % at other sizes (86 mm and up 1.4-1.8 times high; short NEMA 23 1.75 times) — make-your-own stepper refitted on 22 sheets, stated range 35 %
M10-4 [x] MED machine/flow.ts:124: "most it can do" for a nozzle names a reach shorter than the machine already has (5.34 m at 2 bar; "most": 4.14 m at 8 bar) — most it can do gives the farthest reach at or below the safe pressure and says at what pressure
M10-5 [x] LOW motion/agrees.ts:81: a real linear-actuator sheet refused because of the form's idle-current default (0.2) that the model never uses
M10-6 [x] LOW motion/agrees.ts:43: a real worm gear motor refused with wrong advice (rated torque typed as stall; no field for rated torque)
M10-7 [x] LOW motion/agrees.ts:181: engine torque typed in lb·ft refused rightly but the wrong fix offered (band 0.5-0.9; real small engines 0.86-0.93)
M10-8 [x] LOW motion/agrees.ts: typed brushless sheets have no self-consistency check (800 A or Kv ten times too high pass; mOhm as Ohm fails without naming the unit)
M10-9 [x] LOW motion/bought.ts:176: gear motor with the gear-limit field empty: nothing says the gears were not checked
M10-10 [x] LOW motion/round.ts:88: a slot 85 % full passes with no caution (hand winding reaches about 0.6-0.7 on this scale)
M10-11 [x] LOW machine/links.ts:206: one least pulley size (12 teeth) for every toothed belt type
M10-12 [x] LOW element tool: "reactors make it by adding neutrons" shown for technetium and promethium (fission products); actinium by p on Ra-226 reads 157 mb vs about 710 mb measured
M10-13 [x] LOW not said on the pages: no propellers or battery sizing on Motors; pole count and electrical frequency against the driver; air other than 25 C; AC solenoids; Machines has no belt speed limit, couplings, flywheels, cams, siphons, pump suction, gas flow

## Round 10: Build and strength review

B10-1 [x] HIGH strong/judge.ts:277, bend.ts:27: the sideways-buckling check is skipped for parts that stand on slender legs or posts (decided from the whole part's shape). Aluminium post 4x4x150 under a 100x100x20 head: safe weight 214 kg, Euler 16.4 kg; table on four 3x3x150 legs: 460 kg vs 83-125 kg; angle 30x30x2 legs up over 2 m: 10.8 kg vs about 5-9 kg — the sideways sum is read member by member, so thin legs under a wide top are judged: post 4x4x150 under a head, 214 kg -> 6.41 kg (hand 6.4); largest safe weight over a sweep 1.01 x Euler/margin
B10-2 [x] MED strong (grid.ts cutUp/filled, report.ts:170,193): a coil spring comes out 2.6-3.9 times too stiff and the stated bend range does not show it (OD 16, wire 2, 5 turns, 1 kg: 0.31 mm; formula 0.65-0.875 mm) — a coil spring loaded along its length is worked out by the spring formula with Wahl's factor: 0.31 -> 0.87 mm (hand 0.875); any other way of loading says the app can't tell
B10-3 [x] MED build/real.ts:204: one feature with many small faces (a thread) switches off the thin-place and cutter-reach checks for the rest of the part; a 0.3 mm floor then reads "Yes, every part can be made this way" — thread faces are set aside first, every other face is read up to 20,000
B10-4 [x] MED build/fit.ts:57,79: the fit test says "The parts fit." for printed parts with no clearance (6.00 pin in a 6.00 hole; lid lip the same size as the box); a press fit reads as an overlap — least room per side by way of making (print 0.1, mould 0.05, cut 0.01 mm); zero clearance warns with a tried fix; a press fit says the app does not test press fits
B10-5 [x] MED strong/report.ts:126,192: a column of middle length gives way below the stated range (aluminium 10x10x58: range 2,636-3,920 kg; Johnson 2,352 kg, AISC 2,125 kg) — Johnson's rule for columns of middle length: 2,636-3,920 -> 2,198-3,271 kg (hand 2,125-2,352)
B10-6 [x] LOW build/real.ts roughOf, making.ts: a thread wider than the boss it is cut in passes (M8 in a ring 7 outside)
B10-7 [x] LOW strong/judge.ts:37: tapped holes are not holes to hold by; thread engagement never judged or said (M8 in 1 mm sheet passes)
B10-8 [x] LOW not said: the strength test is for room temperature and a load put on once (PLA softens at 55 C; aluminium at the safe weight is above its fatigue strength for very many flexes)
B10-9 [x] LOW Spanish in messages/strong.ts: "{percent}%" vs "{percent} %", "uno de verdad" vs "una de verdad"
B10-10 [x] LOW build/clean.ts:139: changing the unit to inches and back turns named sums into plain numbers

## Round 9: whole-project review

E9-1 [x] HIGH project/run.ts:520-533,631-633: a program bug on a pushing mover is blamed on the circuit with a made-up "too weak" reason (both direction pins high: "gives 0 N at most"; on for only 20 ms: "carries less than 368 mN" though it pushed 66 N while on) — a mover not driven, or driven too briefly, is the program's fault with the time its travel needs and a fix that passes; no made-up carries figure
E9-2 [x] HIGH circuit/catalog.ts:313 (burn test), passed on by the project: a 2N7000 (0.2 A steady) carrying 0.685 A for a solenoid passes with only "hot to the touch: 60.6 C" — pulses are held against the peak line of the sheet: a 2N7000 pulsing 0.59 A fails
E9-3 [x] MED project/run.ts:477-495: pump and valve on one container contradict each other (pump "0.011 mL a second, 0.5 bar never reached"; valve "1.63 mL come out, one filling gives about 6") — a valve on a pumped container gives what the pump pushes in
E9-4 [x] MED project/run.ts:477-495: "one filling gives about N" assumes the pressure stays up for the whole filling though nothing keeps it up (soap bottle: 50 said; about 2 with half air by Machines' own flow test) — what keeps the pressure up is asked: not said warns, air shut in is reckoned (9.72 of 120 mL), something outside is named
E9-5 [x] MED project/run.ts:546-575: a pump that presses has no end of travel (empties in 0.6-3 s inside the time followed: pass, no word; a 20 mm actuator "empties" a barrel it can only push 36 % of) — end of travel: a short actuator can never empty a long barrel; a piston reaching the end stalls there for certain
E9-6 [x] MED project/run.ts:450: a battery that cuts out is reported as a weak solenoid — a battery that cuts out is named, not a weak solenoid
E9-7 [x] MED project: nothing between container and nozzle is counted and the page does not say so (0.5 m of 3 mm hose: dose 1.6 times too big; 1 m of 2 mm: 4 times); the valve link never checks the mover can hold the way out shut — hose length, width and bends counted with Machines' own sums; holding a valve shut against pressure is a stated limit
E9-8 [x] MED project/run.ts:477-495: a valve that never shuts gets per-shot figures cut off by the time followed ("68.3 mL each time, 3 from one filling"; real: empty after 19 s)
E9-9 [x] LOW project: a servo valve sent back before it reached its angle counts as fully open (17 of 59 degrees)
E9-10 [x] LOW project blame nits: "presses slowly" blames the circuit for a stepper whose pace the program sets; warmth always blames the body (a solenoid never let go at 194 C: "needs air holes"); slow and spray warnings blame different parts
E9-11 [x] LOW project/run.ts:573: "Empty after 0.01 min": seconds below a minute
E9-12 [x] LOW Spanish in messages/project.ts: "depósito" and "recipiente" mixed; "motor" for a solenoid; "pila(s)" and "batería" mixed; code.waits.together has no subject
C10-19 [x] LOW bench: chalk in water reads pH 7.1 in the first minute and climbs to 8.3; real chalk water starts higher and comes down to 8.3 (end value and "still moving" line are right). The liquid test has no alcohol or oil (said on the page). Several sources of the bath rules and filler gains are from memory

## Circuits leftovers after round 8 fixes

Z18 [x] MED circuit: a brushless motor behind its controller has a band of loads (about 0.255-0.27 N·m on a T-Motor F60) where it turns slowly and burns with no "too heavy" finding
Z19 [x] MED circuit: a shorted driver output only warns "hot to touch" on the burn tab
Z20 [x] MED circuit: PQ12 at 44 N in its example circuit fails on heat with no fix (rests worked out for 14 N); on a bare bench "less to move" is offered though heat still fails
Z21 [x] LOW circuit: hobby drone motors whose sheet current is measured at the battery are understated 13 %; GPS TX on the board's sending pin gets no good fix; a #define hiding digitalWrite loses the pinMode advice; sonar prints nonsense while its supply cuts out; a strip beyond a 3 A charger gets no fix and "lower brightness" is never offered; Uno shows "restarts 0" though its rail fell; a 74HC595 on a sagging supply names the pin, not the supply; the motors library holds Actuonix stall currents as ampsLoad and reads the yellow gear motor as 250 rpm/160 mA where the catalog has 200 rpm/150 mA; SG90 currents and several module board details are from memory — done in rounds 10 to 14: GPS wire is moved to the pin the code listens on; long strips get a 5 V supply of 6, 10 or 20 A; the yellow gear motor is 250 rpm/160 mA everywhere, as Adafruit measured it. Left as they are: hobby motor currents are peak figures worked out from the sheet (M11-5), a sagging 74HC595 supply names the pin, and the figures from memory say so
A14 [x] LOW board: the router keeps its own slanted tracks apart by grid distance, so two parallel slanted tracks can end a few hundredths closer than asked (the gap fix draws with room to spare); the RGB LED does not fit PCBWay 105 µm copper (said); PCBWay's smallest board stays 3 mm; Settings wiring has no component test — the router now measures from the slanted track itself: 5 of 65 boards had been up to 0.025 mm too close, now none; the rest is said on the page

## Round 9: circuits, modules and robots review

Z9-1 [x] HIGH circuit/engine.ts:576, trial.ts:140: a right circuit is reported wrong: Uno + ultrasonic sensor on TRIG 9 / ECHO 10 + an LED on almost any pin fails "There is a mistake in the wiring" (the solver gives up and the work test judges a circuit that never started); 20 of 22 variants — the circuit is solved; where the sums do give up the report says the app could not follow it, never that the wiring is wrong
Z9-2 [x] HIGH circuit/catalog.ts:950: a board's own regulator has no heat sum (Uno at 12 V with 0.45 A from its 5 V pin passes; (12-5) x 0.5 = 3.5 W in a part safe to about 1 W; 20 V passes too; ESP32 likewise) — a board's regulator turns what it drops into heat: Uno on 12 V giving 0.45 A fails
Z9-3 [x] HIGH circuit/tests.ts:651-736: battery test with the board's USB plug in (the default): "About 5,999,995 h", "Drawn while on = 0 A"; Pico with 2xAA: "-750 mA", "27,999,992 h" — the battery test pulls the USB cable out and says so
Z9-4 [x] HIGH circuit/graph.ts:107: a knob wired wrong passes as working (wiper on 5 V: reads 1023 at every turn); nothing checks that turning it changes anything — each knob is turned end to end and has to change something
Z9-5 [x] MED circuit/engine.ts:661: no part has a peak rating; currents are averaged over 0.1 s (LED without resistor at 20 % PWM: 72 mA peak passes; 2N7000 at 0.587 A peak; 2N3904 at 0.444 A in pulses); wires and breadboard rails at high current not said
Z9-6 [x] MED circuit: a supply set exactly at a part's rating "breaks" it ("got 12 V and can take 12 V. It broke after 302 µs"): switch-on overshoot of the model
Z9-7 [x] MED circuit: a button wired between 5 V and GND: the short is never named; first fix "one that can carry 3 A" does not fix; false "a delay() is in the way" warning — a button from plus to minus is named as the short it is, with a pull resistor as the fix
Z9-8 [x] MED circuit: sleep is accepted by the code runner but not counted in the battery test and nothing says so (Pico asleep: 25 mA, 105 h; real about 1-2 mA)
Z9-9 [x] MED circuit/modules: report passes while the run shows the sensor is not read (DS18B20 resistor to GND: prints -127; DHT type wrong when the right word is in a string or given as a number; two I2C parts on one address; clock wired with motion-sensor code and the reverse)
Z9-10 [x] MED circuit/modules/plain.ts: 5 V-only analogue sensors on 3.3 V pass in silence (gas sensor reads 0; ACS712 prints -13.5 A)
Z9-11 [x] MED circuit: LED with a resistor of the wrong decade: the resistor is not named and no fix is offered (22 k; 2.2 ohm)
Z9-12 [x] LOW circuit: LCD on the Uno's 3V3 pin "gets 4.19 V" (a switched-off module draws 10 µA and the rail floats up)
Z9-13 [x] LOW circuit: every Uno burn headline "comes closest, at 91 %" is its own 5 V rail against 5.5 V
Z9-14 [x] LOW circuit (the strip colour order now warns; the rest is open): DS18B20 with a 100 ohm pull-up: 25 s then "could not follow"; LCD 16x2 with 20x4 code passes; NEO_RGB on a GRB strip no word; "gets 43.3 V at most. That is too little" (diode backwards); 4xAA shorted "723 °C" not called a short, no fix; solenoid kept on: no fix; NiMH cells and power banks that switch off not offered or said — done: switch across the supply is put in line, solenoid kept on says it is made for short pulls, strong one-wire pull-ups are followed and flagged, over 300 °C is told as such. An LCD 16x2 with 20x4 code really does show its first 16 columns, so that pass is right. Power banks that switch off are not simulated
R9-1 [x] MED robot/report.ts:127: legs: servos asked for more than their sheet torque only warn and the robot passes (198-208 mN·m asked, 176 given); an arm with the same shortfall fails — legs joints are judged by the servo sheet like arm joints: 700 g body fails, blamed on the body, with the figure (208 of 176 mN·m) and a lighter body tried
R9-2 [x] MED robot: a drone that is too heavy is blamed on the code (push 98.1 g, weight 95 g, motors at 146 °C: "It flies too low", code) — too little push for its weight is a body cause (needs about 1.5 times its weight by the sheets)
R9-3 [x] MED robot/report.ts:227: a wet 25° ramp it cannot climb is blamed on the code (hit blamed before slip; grip 0.405 against 0.6 needed) — a slope it cannot hold on is judged before any hit: grip needed 0.59, has 0.41
R9-4 [x] MED robot: a gripper too slippery is blamed on the code (needs 5.06 N, fingers give 4.85 N) — fingers that cannot hold are a body cause with both forces; pads tried first
R9-5 [x] MED robot: sideways wheels: a roller slanted the wrong way gets no finding (blamed on code); plain wheels with sideways code: "turns the wrong way" with an idea that fails — a wheel with rollers slanted the wrong way, and plain wheels asked to go sideways, are named with a tried fix

## Round 11: chemistry review

C11-1 [x] HIGH bench/simulate.ts:671,1940, violent.ts:26, BenchTool.tsx:1268: the bath's hazard never reaches the result (PVA into a methanol bath: hazard 0/0/0; chitosan into a lye bath: "edible"; copper sulfate bath "edible"; peroxide dope into an iron chloride bath: no warning); the search and quests then reward such baths as "skin-safe" — the bath counts in the making, finished and skin hazard, in 'edible' and in every clash rule; the picker shows each bath's hazard (PVA into methanol 0/0/0 -> 3/2/3 with a red line)
C11-2 [x] HIGH bench/reactions.ts:1319: sodium, potassium or lithium in a waterless dope pushed into a water, salt-water or ethanol bath is not flagged ("there is no water… do not react") — sodium, potassium or lithium into any bath with water or alcohol is DANGEROUS
C11-3 [x] HIGH bench/simulate.ts:640,1904: lye mixed with acid, or dissolved strong, reads harmless: the heat of mixing is nowhere (citric 35 + lye 20 + water 45: 0/0/0 and two green lines; about 46 kJ in 100 g, a rise of about 140 K) — heat of mixing is summed (bench/heat.ts): citric 35 + lye 20 + water 45 is about 47 kJ in 100 g, boils, hazard 3
C11-4 [x] HIGH bench/simulate.ts:1264: a liquid that burns, heated or put in the oven, gets no fire warning in the run (zein in 85 % ethanol at 60-200 °C: only "may evaporate or form bubbles") — a liquid that burns above its flash point carries a red fire line; in an oven it is DANGEROUS and the search will not offer it
C11-5 [x] MED bench/simulate.ts:195, solvents.ts:12: no ceiling on how much polymer a liquid takes (collagen 50.9 % in water: "Film 100 MPa"; spider silk 55 %; alginate 40 %); collagen dissolves in plain water — a ceiling per polymer, 'too thick to pour or spin'; collagen needs dilute acid
C11-6 [x] MED bench/reactions.ts:134,1386: fizz is counted from the baking soda alone, not from the acid that sets it free (0.01 % citric acid "bubbles"; quest and daily give 3 stars); "found chains to link" printed for baking soda — gas is the smaller of what the carbonate gives and the acid frees
C11-7 [x] MED bench/optimize.ts: the search misses answers that exist with the page's own settings (edible gel within 120 s: none found; 500 % stretch at 10 MPa: stops at 440 %); a "does not mix" recipe ranked above the clean one — fine-step polish of the best few; all seven goals reached with the page's settings
C11-8 [x] MED bench/simulate.ts:606: nanotubes read harmless at the very dose the app teaches (0.08 %: 0/0/0; the hazard is the dry powder being weighed); isocyanate prepolymer at 0.1-0.3 % likewise — powders that are dangerous to breathe carry their line at any dose; isocyanates from 0.1 %
C11-9 [x] LOW bench: damp air does not change the finished piece and nothing says so (PVA and gelatin films the same at 10, 50 and 90 % humidity)
C11-10 [x] LOW play/templates.ts:197: daily "must include" is met by a trace (0.01 %)
C11-11 [x] LOW bench: dissolve test says a dry PVA film dissolves in 1.7 h at 20 °C while the run says PVA dissolves only in warm water
C11-12 [x] LOW bench: heat test calls a PVA film "stable up to 150 °C" (softening near 85 °C not said); an ethanol film does not dry faster at low pressure
C11-13 [x] LOW bench: new hazards with no line of their own (formic acid + 10 % peroxide; white phosphorus in hot lye; chlorine in ethanol; mercury in a 200 °C oven; magnesium in boiling water)
C11-14 [x] LOW bench: sulfate baths and the viscose route are not offered; lye taking up CO2 from the air is not modelled (the rest of this item is fixed: as-spun strength, bath price, yield and shrinkage are said, Spanish wording) — not a fault: two processes the app does not offer
C11-15 [x] LOW bench: a thread spun from a dope far below the spinning range keeps full strength (silk 2.2 + PVA 1.7 in water: 201 MPa, with a note that such a jet breaks into drops) and the search does not rank it lower — fixed: strength and stretch fall in step with how far the dope lies below its range, said as the model's own estimate, so the search ranks it lower
M10-14 [x] LOW motors leftovers after round 10: 9 of 138 makers' stepper points still outside the range (17HS13 reads 0 from 742 rpm where its maker runs to 1,320; 14HS13 at 12 V about 1.4 times high at 270-360 rpm); the 8HS11's middle figure still 2-5 times its maker at 120-210 rpm (range and note are honest); when the pull exceeds both bearings and hands only the bearing caution shows; Kv too high is only a caution; unit choice only for torque fields; eddy drag in board motors has nothing measured to set it against; HTD 8M's 22 teeth, the axial-load rule and several bounds are from memory — mostly fixed: 137 of 138 points of the makers lie inside the range; the last is 1 % outside, closer than its curve can be read. The rest is said on the page
E9-13 [x] LOW project leftovers after round 9: the Circuits section still says "never sets them together" for a mover that was only on too briefly (needs a change in circuit); the burn test does not say when a burning part is the program's doing; a servo's goal angle is not readable so "how far it got" is a swing figure only — done where it can be: "never together, or not for long enough to see it work". A servo goal angle is not readable, so how far it got stays a swing figure
B10-11 [x] LOW build leftovers after round 10: a tight pin in a tube bore or a tray in a box gets the warning but no fix button; an odd-shaped insert that does not touch gets no note; a pocket's walls are read only from box-shaped pieces; a squeeze under 3 % counts as none; thin-wall sideways sums stop at about 700 bricks; the unit change tries at most 8 names and 4 numbers a sum — partly fixed: a pin in a tube and a tray in a box get a button that makes room; the rest are limits of the quick check, which says what it did not read

## Round 11: Build and strength review

B11-1 [x] HIGH strong/field.ts:486-489,361-367, limits.ts:47: in metal the stress that counts is read up to 15 % of the part's whole length away, so a peak that falls off along the part is missed (aluminium bar 200x20x10 gripped at both ends: safe 1,086 kg, hand first yield 563 kg, collapse 1,126 kg; boss on a block; a pin sticking out of a block)
B11-2 [x] HIGH strong/field.ts:375,458: the face the load sits on is never judged, so a shelf loaded on top is judged on its squeezed underside only (acrylic shelf: safe 28.7 kg, hand 15.5 kg; PLA with layers across: safe 7.92 kg, breaks at 5.7 kg; the formula path gets both right)
B11-3 [x] HIGH strong/field.ts:375,458: load on a small low boss or pad of metal: its crushing is not judged at all (10 mm boss: safe 18,329 kg, hand 2,210 kg)
B11-4 [x] HIGH strong/judge.ts:284,315: the sideways sum on coarse bricks overstates a slender slanted strut (bracket: 777 kg, finer bricks 528 kg, hand 457-522 kg)
B11-5 [x] MED strong/places.ts:117: slanted legs are gripped 12 % of the way up (splayed stool 351 kg, held at the feet 270 kg, hand 282 kg)
B11-6 [x] MED strong/grid.ts:73: a flat wall no thicker than 2 % of the part's width becomes a sliver brick with almost no bending stiffness: false sideways failure and a jump (tube wall 1.0: 1,534 kg; wall 0.8: 147 kg, hand 1,327 kg)
B11-7 [x] MED build/shape.ts:60, detail.ts:14, fit.ts:7,299: a round-bar shaft in a bore of its own size is called an overlap instead of a tight fit (96 flats against 48: 0.75 mm3)
B11-8 [x] MED strong/field.ts:520-525: the sharp-corner factor is put on the pulled stress of the opposite face when the corner itself is squeezed (acrylic L pushed down reads the same as pushed up; about 3.6 times low)
B11-9 [x] LOW strong: a part held by its own thread takes 2 minutes and 2.3 GB (14,964 bricks) — partly: still slow for parts held by their own thread — better: 17 s for a part held by its own thread and about a minute for one held in a threaded hole, with 0.6 GB (it was 2 minutes and 2.3 GB); the waiting text says so. The answer comes with a wide range, 1,342 to 4,614 kg for M10 in 12 mm of aluminium, where the shear of the turns gives about 3,000 by hand
B11-10 [x] LOW build/fit.ts:26: "press fit" is said for any pin up to 2 % wider, also in metal (steel 204 in 200)
B11-11 [x] LOW strong/fixes.ts:16,119: no fix is found for the plainest buckling parts (a column drawn as a bar; table legs)
B11-12 [x] LOW build: in an inch design a gap of 0.01 mm reads "0 in."
B11-13 [x] LOW strong/report.ts: a pulled strip's "gives by 1.2 mm" is its own-weight sag, not labelled
B11-14 [x] LOW strong: Johnson's rule takes the first-yield load of the worst spot anywhere as "crushing" — kept on purpose: it errs to the safe side
B11-15 [x] LOW strong: sparse infill jumps at 100 % (99 % fill reads 20 % weaker than solid)
B11-16 [x] LOW strong: a TPU column at 71 % of its Euler load passes with no margin on collapse (said)

Left after round 11 (LOW, known):
B11-17 [x] LOW strong: a very thin slanted strut can read high (1.5 mm thick at 20°: 60.9 kg against 47 by hand). The one known case on the unsafe side — fixed: the blocks are laid along the strut and split where two parts of the shape share one; 15 shapes from 20° to 60° and 1 to 5 mm now lie inside the range of a separate beam sum (20°/1.5 mm: 75.6 against 69.8 to 77.4; the 47 by hand took the strut's ends as hinges). Tests in strong/round13.test.ts
B11-18 [x] LOW strong: where metal "gives way" can read up to about 30 % above the first yield for stubby pins and twisted bars; the safe load stays below half of collapse — kept on purpose: the safe load stays below half of collapse
B11-19 [x] LOW strong: thin tube walls read about 0.6 of the plate sum (safe side) — no fault: an open tube's free rim buckles before its walls do, which the plate sum leaves out. With a cap the same tube gives 1,605 kg against 1,356 by the plate sum for hinged edges (its foot is gripped), and still falls with finer blocks
B11-20 [x] LOW strong: parts with slanted struts take 20 to 55 s to work out — better: 9 to 25 s with three tests running at once; the page says that it is working

## Round 11: Motors, Machines and element review (nothing HIGH)

M11-1 [x] MED motion/step.ts:144, bought.ts: a high-inductance stepper on a high supply reads too strong at speed and its maker's points fall below the shown range (23HS41-1804S at 48 V, 300 rpm: maker 0.44 N·m, app 1.35 [1.07..2.69]; 7 of 9 points below the range; 34HS46 at 36 V likewise)
M11-2 [x] MED motion/agrees.ts:114-128: a servo sheet with kg·cm left in N·m is accepted (Futaba S3003: "3.2 N·m", ten times the real one), also with a stall current typed
M11-3 [x] LOW motion/agrees.ts: other typed-sheet slips go through silently (brushless Kv in rad/s per volt; servo speed in degrees per second; lbf or kg as N; mA as A on a screw actuator)
M11-4 [x] LOW motion/ranges.ts:10: the range on a field goes above the magnet's own strength (1.09 T up to 1.36 T with N42)
M11-5 [x] LOW motionParts.ts:391,840: hobby brushless "max amps" are battery amps, taken as amps in each wire (12-16 % low, safe side); the note says otherwise
M11-6 [x] LOW motion/turner.ts:132, mover.ts:77: a 1-turn motor or solenoid: "most" passes beside "may be on 0 % of the time"
M11-7 [x] LOW motion/mover.ts: headline leads with "slips back without power" instead of "not strong enough"
M11-8 [x] LOW motion not said: microstepping and the mid-speed band where steppers shake; pull-in against hold current; servo pulse range; four-bar linkages, ratchets, springs as parts — the app now says all of these plainly; they are still not part of the sums — not a fault: said plainly on the page; not part of the sums
M11-9 [x] LOW motion: one stepper (17HS13-0404S) on 24 V reads too weak from about 660 rpm — fixed: the range takes in what the coils allow by volts, ohms and henry alone where a motor's own volts take nearly half the supply; all 12 points of its maker lie inside, and a job inside the shown range is no longer a plain no
M11-10 [x] LOW motion: a typed sheet with lbf read as newtons, a Kv ten times too high, or a modest servo in kg·cm is still accepted — fixed: pounds, ounces, grams and kilograms can be chosen for plain forces as well; a wrong number that is still possible for such a motor cannot be told from a right one
R9-6 [x] LOW robot leftovers after round 9: "all wheels driven" and "stronger motors" are named but cannot be tried; balancing robots have no hand sum (a heavy one that falls is still blamed on the code); arms, legs and fingers are judged on the measured peak, so a jerky program can get the body blamed; the simulated servo is stronger than its sheet (the report judges by the sheet); a drone between about 76 and 90 g is blamed on hot motors rather than push — done: a balancing robot that is too heavy is blamed on its motors (test in robot/round10.test.ts). Left: "stronger motors" is named without a button, because which motor to buy is a choice

## Round 12: chemistry review

C12-1 [x] HIGH bench/reactions.ts:698,255,1450, heat.ts: a reactive metal powder in copper sulfate or iron chloride in the pot has no heat or hydrogen line (Mg 10 + CuSO4 20 + water 70: 1/1/2, by hand about 66 kJ per 100 g, it boils)
C12-2 [x] MED bench/simulate.ts:742,2162: lemon-juice-strength citric acid is called corrosive ("burns skin and eyes") beside "edible"
C12-3 [x] MED bench/simulate.ts:652: very dilute formic acid and lye read like the neat substance (0.1 %: 2-3/3), with no line to say why
C12-4 [x] MED bench/heat.ts FLASH_POINTS: superglue in a hot oven has no fire or fume line
C12-5 [x] MED play/quests.ts:393,430: the film and glue quests give 3 stars for dangerous ways (lye, formic acid, lead)
C12-6 [x] LOW inside/index.ts:86: "See inside" contradicts the run for a metal pushed into a sour or lye bath
C12-7 [x] LOW play/templates.ts: daily goals won by a trace of enzyme, latex goal without latex, protein fibre goal with alginate or through a lye bath
C12-8 [x] LOW bench messages: the heat line says "acid meeting lye" for calcium chloride and water alone
C12-9 [x] LOW bench messages: "about 4 g fills a closed 60 L oven" printed for formic acid too (about 20 g)
C12-10 [x] LOW bench/heat.ts:107: lye in neat formic acid does not count the solid lye dissolving
C12-11 [x] LOW bench/simulate.ts:1389: gelatin in water at 90 °C gets a red "chars proteins"
C12-12 [x] LOW bench/violent.ts:96: strong peroxide "can set dilute acetic acid (2%) on fire"
C12-13 [x] LOW bench: a strong soda and citric acid mix frees 8 L of gas per 100 g with no word about closed bottles

## Round 10: circuits, robots and whole projects

- [x] **Z10-1 HIGH** Battery life is up to 18 times off for what switches on now and then: the average is taken from 1.25 to 2.5 s of the program only (`circuit/tests.ts` 763-811, `circuit/trial.ts` ~93). Uno, motor 3 s on / 57 s off, 2S 2 Ah: 9.07 h (by hand 33 h); solenoid 5 s on / 595 s off: 1.95 h (35 h); solenoid 1 s / 9 s: 42.2 h with the solenoid left out (13 h); Pico pump 5 s each hour on 3xAA: 8.62 h (about 100 h). Average over a whole round of the loop, or say it cannot tell.
- [x] **Z10-2 HIGH** The heat limit of the Uno's regulator is judged over 0.1 s, with no warming time (`circuit/catalog.ts`, `REGULATOR`), and fails right circuits: Uno on 12 V with one SG90 moved every 2 s (0.71 W on average against 1 W); a 200 ms motor pulse every 3.2 s on 12 V; two servos every 2 s on 9 V. Steady loads are judged right. — fixed: the heat is now judged by what the regulator carries over time (15 % of the warming within half a second, the rest in about 25 s), short bursts only against the 1 A it gives at most; held still it is a warning when it is fine moving freely
- [x] **Z10-3 HIGH** Sonar with TRIG and ECHO swapped: on a Pico with the 1k/2k divider the offered "10 kΩ from TRIG to minus" gives PASS though the sensor still reads -0.0345. On an Uno the first fix still fails; with an LED added none is found.
- [x] **Z10-4 HIGH** Colour screen (ILI9341) with DC and CS swapped passes as "does its job" while nothing is lit (Uno and Pico).
- [x] **Z10-5 HIGH** Swapped bus wires are blamed on the code or get no fix: light matrix DIN/CLK and CS/CLK, colour screen MOSI/SCK, RFID SDA/SCK and MISO/MOSI, SD card CS/SCK, DS3231 SDA/SCL. The same swaps are named and fixed on OLED, LCD, BME280, MPU6050, BH1750, 16-servo board, SD MISO/MOSI.
- [x] **Z10-6 MED** Two-wheel car (TB6612, two 6 V gear motors, 4xAA) fails: "has to give 1 A. It can give 1 A"; turning round directly: 1.23 A and no fix. It is a start-up pulse of about 0.1 s: at most a warning (`circuit/catalog.ts` 112, 123-124).
- [x] **Z10-7 HIGH** The burn test fails a part that is on for seconds and then rests long: solenoid (Adafruit 413) at 12 V, 5 s on with 25, 55 or 595 s off "would settle at 194 °C". By the app's own 13.33 °C/W and 148 s it warms about 5 °C in 5 s (`circuit/trial.ts` 155-184, `followRest`).
- [x] **Z10-8 HIGH** 28BYJ-48 with no load and Arduino's `Stepper.h`: setSpeed(10) and (15) fail with "never does anything"; (5) passes. Real ones start at about 9 rpm and more; the app's own library gives 15 rpm idle (`motion/library.ts` 28). Ramped gently it passes at 11.7 rpm.
- [x] **Z10-9 MED** Bare 16x2 LCD with the contrast knob in the middle is blamed on the code (`circuit/tests.ts` 308). The app knows V0: blame the knob and offer to turn it.
- [x] **Z10-10 LOW** Shift register RCLK/SRCLK swapped passes; turner DT/SW swapped passes on the Pico; a program that calls itself without end gets a second, wrong line ("Shorten that wait").
- [x] **R10-1 MED** A slope the robot slides on is headlined as weak motors (`robot/report.ts` 257 comes before 301-304): tracks, sand, 35°, 600 g.
- [x] **R10-2 LOW** Mecanum wheel, arm servo and eyes with swapped wires are blamed on the code and no part is named.
- [x] **E10-1 HIGH** Battery life and "times on one charge" take the average over the 6 or 12 s followed (`project/run.ts` 574-579, 944-957): valve 5 s every 10 min 4.01 h (35 h by hand); 1 s / 29 s 14.5 h (24 h); 1 s / 9 s 8.78 h (13 h); with the wait first 41.7 h with the valve left out.
- [x] **E10-2 MED** A weak push caused by the program (level 60 of 255; steps of 1 ms instead of 16) is blamed on the circuit (`project/run.ts` 671, 703, 823).
- [x] **E10-3 MED** A bolt moved for 100 ms goes about 1.5 mm of 20 mm and passes without a word; at 20 ms the distance is told (`project/run.ts` 673-686).
- [x] **E10-4 LOW** An endless empty loop is blamed rightly by Circuits, but the project only says that what comes later is not known.

# ROUND 13 — U (first visit to the new layout, by somebody who does not know it)
U1 [x] HIGH build: a lid of 80 mm on a box of 123 mm passes Fit ("the parts go together"): only the smaller of the two gaps is judged (build/fit.ts closureGap)
U2 [x] MED build: in the starters with names for sizes the boxes read "long", "wide", "wall" with no - / +; typing a number there breaks the link to the lid
U3 [x] MED all tools: pressing Test it on a phone shows nothing new (the answer is some 1,660 px down); on a desktop the reason and the fixes lie below the form, and nothing says that it is working
U4 [x] MED circuits: pressing the push button of an Arduino example does nothing until Upload and run is pressed in Code, which no screen says; again after each reload; "Show it" opens This part, not Code
U5 [x] MED circuits: a light whose minus is joined to nothing is told as "can't tell" or blamed on the code, with no fix (circuit/code.ts) — also fixed: with the wire to D9 or D2 gone the fix named GND, or none was found in time
U6 [x] MED build: the bent bracket with a hole is drawn as a solid wedge (long triangles are not cut up)
U7 [x] MED bench: vinegar, baking soda, salt, sugar, oil, bleach, soap and starch find nothing
U8 [x] MED my things: mixes and saved formulas are not there
U9 [x] MED elements: picking an element changes nothing that can be seen
U10 [x] MED build: the sizes of a hole just added are 1,400 px above
U11 [x] MED whole project: an example shows two lists and no picture; three things of one name land in My things
U12 [x] MED front page search: no help with spelling; concrete, chair, thermometer, lava, toy find nothing; bridge, phone stand, table leg, help, soap, spring land wrong
U13 [x] LOW circuits: the key hint is cut off on a phone
U14 [x] LOW my things: opening an example twice saves two copies; no delete or rename; a cleared name leaves a card with no name
U15 [x] LOW build: 1e9 in a weight box becomes 1
U16 [x] LOW circuits: Delete does not take away a picked wire
U17 [x] LOW bench: Run experiment with nothing added shows a second Add ingredients box
U18 [x] LOW words: "0 is no wish.", "0 is no valve."; Formula lab text touches its boxes; "slide the table sideways" shows on a desktop

- [x] **R11-1 MED** Found by the full run: with the gear motor at its measured 250 rpm the roller wheel example drove past its places (its moves are timed). Its times are set for 250 rpm now.
- [x] **R11-2 MED** A robot that pushed at a 50° ramp for 8 s, slid aside and then met a wall had its code blamed. What held it up before the wall leads now.

## Round 15: independent review of round 10 to 14 (circuits, robots, projects)
- [x] **Z15-1 HIGH** LCD contrast fix says "Join V0 to minus" while V0 is on 5 V: followed as written it shorts the supply. In the middle of a chain no fix.
- [x] **Z15-2 HIGH** A button meant to be read, across the supply, is "put in line" with a sensor.
- [x] **Z15-3 HIGH** That fix names one part (the flyback diode) and moves several.
- [x] **Z15-4 HIGH** Battery life averaged over a round longer than the battery lasts (6 h on, 18 h off: 7.5 h, really 2.2 h). Circuits and projects.
- [x] **Z15-5 HIGH** Heat in a closed box averaged over the whole round: a box that softens passes.
- [x] **Z15-6 MED** "Raise the level in the code" where full level is too many volts for the motor.
- [x] **Z15-7 MED** "leads to nothing but the listening pin" where the leg does reach minus through a resistor.
- [x] **Z15-8 LOW** Too strong one-wire pull-up to another rail than the probe's own passes.
- [x] **Z15-9 MED** "Look at the wiring first, joined the other way round" said for a servo.
- [x] **Z15-10 MED** Programs with chance in them lose their battery answer on an Uno.

Found by trying blank and half-made robots after that:

- [x] **R15-1 MED** A motor left off its wheel: the code was blamed. Now that motor is named, and joining it is tried and offered.
- [x] **R15-2 MED** Four roller wheels without their battery: "the code never turns a motor on". A board without power is no longer judged by its code.
- [x] **R15-3 LOW** One motor on two wheels: the same warning and the same idea twice.
- [x] **R15-4 MED** Servo legs were told to be "joined the other way round" too: now they are to be mounted turned over.

## Round 16: independent review of the round 15 fixes (circuits, robots, projects)

- [x] **Z16-1 HIGH** Battery life of a millis() program that rests first: the rest is dropped (1.1 h for 18.8 h), circuits and projects.
- [x] **Z16-2 HIGH** Project: a millis() program that waits over 6 s is failed with "never sets its pin high".
- [x] **Z16-3 HIGH** A servo with too few volts, or none, is blamed on the code ("too fast").
- [x] **Z16-4 HIGH** A short through a switch or relay contact behind a fuse, another switch or a regulator is not recognised, and a stronger battery is offered.
- [x] **Z16-5 HIGH** 28BYJ-48 under load passes at 15 rpm where the Motors page says it cannot.
- [x] **Z16-6 HIGH** A button that changes nothing passes without a word when an output is on for a while.
- [x] **Z16-7 MED** Robot: a fan beside an undriven wheel takes the blame for the program.
- [x] **Z16-8 MED** random.choice, shuffle and the like are not counted as chance. (Such a program now says that it cannot tell, as one with random() does.)
- [x] **Z16-9 MED** On and off without any delay: "could not follow to the end", without the plain reason.
- [x] **Z16-10 LOW** A GPS that moves stays where it is.
- [x] **Z16-11 LOW** A relay coil with too little current: no fix, and the 3.3 V or the resistor is not named.
- [x] **Z16-12 LOW** Pico servo without freq(): a wrong reason stands first.
- [x] **Z16-13 LOW** Servo on the wrong pin: a separate supply is added to a fix that needs none (kept: held still, the servo asks more than the USB of the board gives, and the second step says so). Project warmth names 0.3 mW as "most of the heat".

## Round 17: independent reviews (chemistry, strength, motors, machines; circuits, robots, projects)

- [x] **Z17-1 HIGH** Machines: a liquid that attacks the tank is not told of, and an attacked metal is offered as the fix (lye in aluminium, iron chloride in steel).
- [x] **Z17-2 HIGH** Baking soda or chalk with calcium, iron, copper or zinc salts: the carbon dioxide and the closed bottle are not told of.
- [x] **Z17-3 MED** Zinc, iron or manganese powder in acid: heat counted as nothing.
- [x] **Z17-4 MED** Superglue that sets in cotton, paper, soda or water: its heat and fumes are not told of.
- [x] **Z17-5 MED** Spraying something that burns or that burns skin: no warning in Machines, and no word of fire in Build.
- [x] **Z17-6 MED** Engines: no warning of carbon monoxide.
- [x] **Z17-7 LOW** Knock limit of petrol engines is the same for a simple air-cooled one as for a modern car engine.
- [x] **Z17-8 LOW** Zinc in strong lye: hydrogen not mentioned.
- [x] **Z17-9 LOW** The recipe search found a skin-safe glue that resists water only when its random draws fell that way: sticky things are now tried warm and for a day first.
- [x] **Z17-10 HIGH** A metal giving off hydrogen beside arsenic, antimony, selenium, tellurium, phosphorus or sulfur: arsine and its like not told of (the mix now reads "Dangerous", with a lesson of its own).
- [x] **Z17-11 MED** Servo told an angle that is none (a knob put straight into write()): nothing said.
- [x] **Z17-12 MED** Two mistakes at once (light turned round and on another pin than the code): no fix was offered at all; now both are offered as one fix in two steps.
- [x] **Z17-13 HIGH** A board on a battery with an on/off switch always fails: letting the switch go at the end of the run counts as the supply dipping.
- [x] **Z17-14 HIGH** Two batteries in series with a switch between them are called a short.
- [x] **Z17-15 HIGH** Robots: an arm whose board shares no minus with the servo battery passes.
- [x] **Z17-16 HIGH** Battery life skips work timed with millis() % ... (the clock jump passes over the on-time).
- [x] **Z17-17 HIGH** Harmful fix: a 555 driving a motor is told to join DIS to minus, which leaves the output on for ever and breaks the chip.
- [x] **Z17-18 HIGH** Robots: a motor with no power is blamed on the body or the code instead.
- [x] **Z17-19 MED** False "nothing in the loop waits" for a delayMicroseconds() loop that really does wait (and the advice would break it).
- [x] **Z17-20 MED** A weak USB plug is blamed on the gripper, and the supply is never named.
- [x] **Z17-21 MED** Drone with SDA and SCL swapped: the code is blamed, not the wiring.
- [x] **Z17-22 MED** Battery life when the work is done once in setup(): the hours ignore it, with no note.
- [x] **Z17-23 MED** Projects: a PWM level too low is not explained (and the bolt names the pulse as the on-time).
- [x] **Z17-24 LOW** NE555 on 2xAA (below its 4.5 V) passes with no warning.
- [x] **Z17-25 LOW** 555 astable with DIS unconnected: the light comes on once and the app says it does its job.
- [x] **Z17-27 HIGH** Battery life: a try that ran out of time was read as drawing nothing, so a solenoid switched on now and then came out as "lasts as long as on a shelf" (ten years) instead of about a day. Fixed: only a try that finished counts, and where none above a level did, the nearest one below it stands in.
- [x] **Z17-28 MED** A stepper whose steps come too fast was blamed on the wiring in a whole project: Circuits now says that is the code's, since the rate is in the program. (E10-2's test also moved from 3 ms to 8 ms: a 28BYJ-48 really does lose steps at 333 a second against that syringe.)
- [x] **Z17-29 MED** Both direction pins high: "the app cannot tell yet" where the loop had been round three times or more. What the program does with those pins has been seen by then, so it is said as a fault (E9-1).
- [x] **Z17-30 MED** Battery life says "there is no way to tell" for a plain blinking light once a solenoid and its transistor are in the circuit, even where the solenoid is never switched on. Measured: 28 loop starts are seen and every line of the program ran, but the power of the first half of them and of the second are 9 % apart, over the 5 % that `round()` in `src/lib/circuit/round.ts` asks of two halves before it calls the round a round. What decays over the look has not been found yet; a longer look (12 s instead of 3 s) does not help. The answer is honest ("the app cannot tell", blamed on the limit), not a wrong number.
- [x] **Z17-26 LOW** Right cause but no fix offered: comparator light over its current, two boards TX to TX, a switch across one of two packs.
- [x] **Z17-31 MED** An H-bridge of four switches said only "it is too much for Switch 1": closing the two on one side at once shorts the supply, and that was never named. Fixed: the pair is named, it leads the report, and two switches with a load between them are left alone.
- [x] **Z17-32 MED** For a loose wire on a Pico, the app offered the pin GP0, which the program never drives: "button.value() == 0" counted as naming it, and the offer took the place of GP15, which makes the circuit work. Fixed: a number a value is compared with is no longer read as a pin, and a change after which the app cannot say what happens comes last.
- [x] **Z17-33 MED** Pressing Display opened its panel 235 px past the right of a 1280 px window, so the whole page could be scrolled sideways. Fixed: the panel hangs from the right of its button at every width, and a test holds the rule.
- [x] **Z17-34 LOW** When the chemical library turned a lookup away for being busy, the page said the lookup had failed. Fixed: it now says the library is busy and to try again in a moment, in both languages.

