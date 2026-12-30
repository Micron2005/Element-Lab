# Science Lab

**One place to design, test and learn about how things work, from atoms and materials to parts, circuits and code. It runs in the browser.**

### [Try it live →](https://element-lab-seven.vercel.app)

![A virtual Arduino Uno with a button and an LED, running its own code](docs/images/circuits.jpg)

Mix a material, build a part from it, wire up a circuit, write the code that runs it, and test all of it before you buy anything. When a test fails, Science Lab says why and what would fix it. It also says when it can't tell.

It works for any project, and you don't need to know how to do it already.

## What you can do

| Tool | What it does |
| --- | --- |
| [**Bench**](https://element-lab-seven.vercel.app/bench) | Mix 60+ ingredients and any of the 118 elements, set temperature, pressure and pH, then run the experiment and test the material. "See inside" shows what it is made of, down to the atoms |
| [**Build**](https://element-lab-seven.vercel.app/build) | Design 3D parts from real materials, or from ones you mixed on the Bench. Draw outlines, sink screw holes, cut threads and gears, press in letters and round off edges. Choose whether they are 3D printed, cut or moulded, then test load, fit, pressure and spray. The strength test takes any shape, shows in colour where it is loaded and how it bends, and tries changes that would hold. Download STL files for printing |
| [**Circuits**](https://element-lab-seven.vercel.app/circuits) | Wire up more than 80 kinds of virtual parts, from batteries and LEDs to motors, screens, sensors, driver chips and boards. Press the buttons, see the current flow, and find out what burns |
| [**Motors**](https://element-lab-seven.vercel.app/motors) | Make your own motor, solenoid, servo, actuator or engine, or pick one of the real ones in the library. Run it, jam it, and see what breaks first and which changes would help. Then put it in a circuit, a machine or a housing |
| [**Machines**](https://element-lab-seven.vercel.app/machines) | Put gears, belts, screws, levers and shafts behind a motor or a hand, or send a liquid through a hose. See if it does the job and what gives way first |
| [**Robots**](https://element-lab-seven.vercel.app/robots) | Give your own circuit and code a body: wheels, tracks, legs, propellers, or an arm with a gripper. Send it through a room, and watch it in 3D to see if it would work each time |
| [**Elements**](https://element-lab-seven.vercel.app/elements) | Explore binding energy, stability, decay, fission and fusion for known and hypothetical nuclei. Ask "could I make this element?" and see which beam and target it takes, how likely it is and how long it would last |
| [**Lab**](https://element-lab-seven.vercel.app/lab) | Design a material formula and estimate its strength, stretch, tack, cost and safety |
| [**Chemicals**](https://element-lab-seven.vercel.app/chemicals) | Look up compound properties and hazard classifications from PubChem |
| [**Play**](https://element-lab-seven.vercel.app/play) | Quests and a daily challenge, checked by the same models the lab uses |

![A pressure bottle in Build, with its weakest place marked](docs/images/build.jpg)

## Test your own code

Put an Arduino Uno, a Raspberry Pi Pico or an ESP32 in a circuit, write or open your code, and press **Upload and run**. Arduino code is compiled in your browser and runs on a virtual copy of the Uno's chip. The Pico and the ESP32 run MicroPython. Both are wired to the rest of your circuit. You can pause, go through the code line by line, and send and read messages.

"Does it work?" then presses the buttons for you and reports:

- what works, what doesn't, and whether the mistake is in the **code** or in the **wiring**, with the line or the pin;
- what gets too much current, voltage or heat;
- problems that are easy to miss, such as a button that counts one press twice or a pin that can't dim;
- "The app can't tell", when the answer depends on something it did not see happen.

What it does not do yet:

- Arduino code runs on the Uno only, and Python on the Pico and the ESP32 only.
- Arduino code can use the standard functions and the usual libraries for the screens, light strips, sensors and cards in the app, about 30 of them, unchanged. If a sketch needs another one, it says so.
- Add-on modules answer the way their data sheets say. They have not been compared with real ones yet.
- Wi-Fi and Bluetooth work for Python on a Pico W and an ESP32, with a pretend router, phone and sites. Nothing goes to the real internet. Range, joining times and radio currents are typical values, never compared with real boards.
- How long each step of Python takes is only roughly right.
- Messages sent from one board to another over a wire are not followed.
- It has not been compared with real boards yet.

## Match it to the real thing

No two real motors, prints or resistors are quite alike, so no app can say exactly what yours will do. Science Lab closes that gap in two ways:

- **Ranges.** Motors, load and pressure tests say between which numbers a real one will most likely land. In Circuits, **Will it work with real parts?** builds your circuit up to 24 times with parts that are a little off, as real ones are, and names the part that decides it.
- **Match my real one.** Type in what you measured on a motor you built, or the weight that broke a test strip you printed. The results then follow yours, and measurements that can't be right are pointed out.

Test the real thing before you trust it with anything that could hurt someone.

## Design the circuit board

Any circuit can become a board of your own. In **Circuits**, choose **Board**: set the shape and the number of layers, place the parts, and draw the tracks or let the app help. It checks tracks that are too thin for their current, gaps, holes, edges, and whether the board still matches your circuit, and it says what to change and why. **Finished, in 3D** shows it with lacquer, gold pads and every part on it, as you would hold it in your hand. Coils made on the Motors page become copper on the board. The files it gives you (Gerber, drill, parts list) are read back in and compared before you can download them.

## How it works

- **Reactions.** Results depend on solvent, pH, temperature, pressure and mixing order. ([`simulate.ts`](src/lib/bench/simulate.ts))
- **Parts.** Strengths come from published data sheets, and the formulas are checked against hand-worked cases. ([`src/lib/build`](src/lib/build))
- **Strength.** A part is cut into hundreds of small bricks and the forces between them are balanced, with printed layers, wood grain, hollow filling and rubbery stretch counted in. It agrees with textbook answers for bending and buckling within 10 %, and with measured strips of hollow PLA within a third or so. Knocks, drops, heat and wear are not counted, and no whole part made in the app has been broken on purpose to compare. ([`src/lib/strong`](src/lib/strong))
- **Fluids.** Nozzle tests account for viscosity, density and surface tension. ([`physics.ts`](src/lib/physics.ts))
- **Circuits.** Every voltage and current is worked out as the circuit runs, with heat and breakage from data sheets, and checked against ngspice. ([`src/lib/circuit`](src/lib/circuit))
- **Motors and engines.** Magnetic fields are worked out from the shape of the magnets and coils, and checked against three measured machines (within 13 %). Engines are checked against 30 real ones: most petrol four-strokes come out within 15 %, and kinds that miss by too much are marked as not proven. ([`src/lib/motion`](src/lib/motion))
- **Machines and robots.** Gears, belts, screws and hoses follow textbook formulas. A robot runs the whole circuit and code while its body moves through the room, so a weak battery or a slow sensor shows. Propellers follow 182 measured ones: nine in ten are within 22 %. No whole machine or robot has been compared with a real one. ([`src/lib/machine`](src/lib/machine), [`src/lib/robot`](src/lib/robot))
- **Boards.** Track width follows the usual IPC formula, and the limits of several board makers are built in. ([`src/lib/board`](src/lib/board))
- **Code.** The same compiler version as in the Arduino program, built for the browser, and the Uno's chip simulated one instruction at a time with [avr8js](https://github.com/wokwi/avr8js). Python is checked line for line against MicroPython itself. Your code never leaves your device unless you share it. ([`src/lib/code`](src/lib/code), [`src/lib/python`](src/lib/python), [`scripts/uno`](scripts/uno))
- **Nuclei.** Weights, half-lives and ways of decaying are the measured ones for about 3,300 nuclei (NUBASE2020). Beyond those a simple liquid-drop model takes over. The chance of making a new element is fitted to published experiments: usually within 5 times, at worst 50 times. ([`nuclear.ts`](src/lib/nuclear.ts), [`nuclearFusion.ts`](src/lib/nuclearFusion.ts), [`makeElement.ts`](src/lib/makeElement.ts))

The models are kept separate from the interface and covered by about 2,000 automated tests. The app is in English and Spanish, works on phones and with a keyboard, and has reduced-motion and display settings.

## Run it on your own computer

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/Micron2005/Element-Lab.git
cd Element-Lab
npm install
npm run dev       # then open http://localhost:3000
npm test          # runs the automated tests
```

No keys or accounts are needed. An AI assistant exists but is switched off for now. To try it, set `ASSISTANT_ENABLED` to `true` in `src/lib/features.ts`, copy `.env.example` to `.env.local` and add an Anthropic or OpenAI API key.

Built with TypeScript, Next.js, React, Tailwind CSS, three.js, Manifold and Vitest.

## What comes next

Testing a whole project at once (body, circuit, code and motors), more boards that run your code, and more ways to compare results with real parts. See the [roadmap](docs/ROADMAP.md).

## Good to know

Every result is an estimate from simplified models and published data, not a lab measurement or proof that something is safe. Treat it as a way to find problems early, then test the real thing carefully.

## Credits

The letters you can press into parts in Build are outlines of [Geist Regular](https://github.com/vercel/geist-font), Copyright 2024 The Geist Project Authors, under the [SIL Open Font License 1.1](https://openfontlicense.org).
