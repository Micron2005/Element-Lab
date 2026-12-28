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
| [**Build**](https://element-lab-seven.vercel.app/build) | Design 3D parts from real materials, or from ones you mixed on the Bench. Choose whether they are 3D printed, cut or moulded, then test load, fit, pressure and spray. Download STL files for printing |
| [**Circuits**](https://element-lab-seven.vercel.app/circuits) | Wire up 50 kinds of virtual parts, from batteries and LEDs to motors, sensors, driver chips and boards. Press the buttons, see the current flow, and find out what burns |
| [**Motors**](https://element-lab-seven.vercel.app/motors) | Say what it should do and get a motor or engine to start from. Change any part, run it, jam it, and see what breaks first and which changes would help |
| [**Elements**](https://element-lab-seven.vercel.app/elements) | Explore binding energy, stability, decay, fission and fusion for known and hypothetical nuclei |
| [**Lab**](https://element-lab-seven.vercel.app/lab) | Design a material formula and estimate its strength, stretch, tack, cost and safety |
| [**Chemicals**](https://element-lab-seven.vercel.app/chemicals) | Look up compound properties and hazard classifications from PubChem |
| [**Play**](https://element-lab-seven.vercel.app/play) | Quests and a daily challenge, checked by the same models the lab uses |

![A pressure bottle in Build, with its weakest place marked](docs/images/build.jpg)

## Test your own Arduino code

Put an Arduino Uno in a circuit, write or open a sketch, and press **Upload and run**. The code is compiled in your browser and runs on a virtual copy of the Uno's chip, wired to the rest of your circuit. You can pause it, step through it line by line, and send and read serial messages.

"Does it work?" then presses the buttons for you and reports:

- what works, what doesn't, and whether the mistake is in the **code** or in the **wiring**, with the line or the pin;
- what gets too much current, voltage or heat;
- problems that are easy to miss, such as a button that counts one press twice or a pin that can't dim;
- "The app can't tell", when the answer depends on something it did not see happen.

What it does not do yet:

- Only the Uno runs your code. The Pico and ESP32 can be wired and their pins set by hand.
- It comes with the standard Arduino functions and the Servo, Stepper and EEPROM libraries. If a sketch needs another one, it says so.
- Messages sent from one board to another over a wire are not followed.
- It has not been compared with a real Uno yet.

## How it works

- **Reactions.** Results depend on solvent, pH, temperature, pressure and mixing order. ([`simulate.ts`](src/lib/bench/simulate.ts))
- **Parts.** Strengths come from published data sheets, and the formulas are checked against hand-worked cases. ([`src/lib/build`](src/lib/build))
- **Fluids.** Nozzle tests account for viscosity, density and surface tension. ([`physics.ts`](src/lib/physics.ts))
- **Circuits.** Every voltage and current is worked out as the circuit runs, with heat and breakage from data sheets, and checked against ngspice. ([`src/lib/circuit`](src/lib/circuit))
- **Motors and engines.** Magnetic fields are worked out from the shape of the magnets and coils, and checked against three measured machines (within 13 %). Engines are checked against 30 real ones: most petrol four-strokes come out within 15 %, and kinds that miss by too much are marked as not proven. ([`src/lib/motion`](src/lib/motion))
- **Code.** The same compiler version as in the Arduino program, built for the browser, and the Uno's chip simulated one instruction at a time with [avr8js](https://github.com/wokwi/avr8js). Your code never leaves your device unless you share it. ([`src/lib/code`](src/lib/code), [`scripts/uno`](scripts/uno))
- **Nuclei.** Binding energies come from the liquid-drop mass formula, with measured values for light nuclei in fusion. ([`nuclear.ts`](src/lib/nuclear.ts), [`nuclearFusion.ts`](src/lib/nuclearFusion.ts))

The models are kept separate from the interface and covered by about 970 automated tests. The app is in English and Spanish, works on phones and with a keyboard, and has reduced-motion and display settings.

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

Coils and motors, then designing circuit boards, then all of it working together. See the [roadmap](docs/ROADMAP.md).

## Good to know

Every result is an estimate from simplified models and published data, not a lab measurement or proof that something is safe. Treat it as a way to find problems early, then test the real thing carefully.
