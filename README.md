# Element Lab

**An interactive virtual science lab for chemistry, materials science, electronics and nuclear physics, running in the browser.**

### [Try it live →](https://element-lab-seven.vercel.app)

![Element explorer simulating a superheavy nucleus](docs/images/elements.jpg)

Mix materials and see what forms, build molecules, or split a nucleus and watch it decay. It's made for makers and anyone curious about how things work. Results are computed by simulation models in the code, and the app is clear that they are estimates.

## What you can do

| Tool | What it does |
| --- | --- |
| [**Play**](https://element-lab-seven.vercel.app/play) | Game-style quests and a daily challenge, checked by the same models the lab uses |
| [**Bench**](https://element-lab-seven.vercel.app/bench) | Combine 60+ ingredients, set temperature, pressure and pH, then run the experiment and test the material |
| [**Build**](https://element-lab-seven.vercel.app/build) | Design 3D parts from real materials, or ones mixed on the Bench, then test load, fit, pressure and spray. When a part fails, it says why and offers fixes. Download STL files |
| [**Circuits**](https://element-lab-seven.vercel.app/circuits) | Wire virtual parts, from batteries and LEDs to motor drivers, press the buttons and see the current flow. When something burns or does nothing, it says why and offers fixes it has tested. An Arduino Uno runs your own code, and you are told whether a mistake is in the code or in the wiring |
| [**Lab**](https://element-lab-seven.vercel.app/lab) | Design a material formula and estimate its strength, stretch, tack, cost and safety |
| [**Elements**](https://element-lab-seven.vercel.app/elements) | Explore binding energy, stability, decay, fission and fusion for known and hypothetical nuclei |
| [**Chemicals**](https://element-lab-seven.vercel.app/chemicals) | Look up compound properties and hazard classifications from PubChem |

![Lab quests](docs/images/quests.jpg)

## Under the hood

- **Nuclear model.** Binding energies come from the semi-empirical (liquid-drop) mass formula, with measured values for light nuclei in fusion calculations. ([`nuclear.ts`](src/lib/nuclear.ts), [`nuclearFusion.ts`](src/lib/nuclearFusion.ts))
- **Reaction engine.** Results depend on solvent, pH, temperature, pressure and mixing order. ([`simulate.ts`](src/lib/bench/simulate.ts))
- **Formula search.** An optimizer looks for mixtures and conditions that meet a chosen goal. ([`optimize.ts`](src/lib/bench/optimize.ts))
- **Fluid model.** Nozzle tests account for viscosity, density and surface tension. ([`physics.ts`](src/lib/physics.ts))
- **Part testing.** Strengths come from published data sheets, and the formulas are checked against hand-worked cases. ([`src/lib/build`](src/lib/build))
- **Circuit engine.** Works out every voltage and current as it runs, with heat and breakage from data sheets, and is checked against ngspice. ([`src/lib/circuit`](src/lib/circuit))
- **Arduino code.** The compiler the Arduino program uses, built for the browser, and a virtual copy of the Uno's chip that runs the result one instruction at a time, joined to the circuit. Code never leaves the device. ([`src/lib/code`](src/lib/code), [`scripts/uno`](scripts/uno))
- **Accessible and bilingual.** English and Spanish, with reduced-motion support and display settings.
- **Tested.** The simulation code is kept separate from the interface and covered by over 800 automated tests.

## Tech

TypeScript · Next.js 16 · React 19 · Tailwind CSS 4 · three.js · Manifold · Vitest · PubChem API · Anthropic and OpenAI APIs · Vercel

## Run it locally

```bash
git clone https://github.com/Micron2005/Element-Lab.git
cd Element-Lab
npm install
npm run dev       # http://localhost:3000
npm test
```

No setup is needed for the simulations. The AI assistant is switched off for now. To use it, set `ASSISTANT_ENABLED` to `true` in `src/lib/features.ts`, copy `.env.example` to `.env.local` and add an Anthropic or OpenAI API key.

## Status

In active development, and live now.

All results are estimates from simplified models and published property ranges, not lab measurements.
