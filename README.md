# Element Lab

**An interactive virtual science lab for chemistry, materials science and nuclear physics, running in the browser.**

### [Try it live →](https://element-lab-seven.vercel.app)

![Element explorer simulating a superheavy nucleus](docs/images/elements.jpg)

Mix materials and see what forms, build molecules, or split a nucleus and watch it decay. It's made for students, teachers and anyone curious. Results are computed by simulation models in the code, and the app is clear that they are estimates.

## What you can do

| Tool | What it does |
| --- | --- |
| [**Play**](https://element-lab-seven.vercel.app/play) | Game-style quests and a daily challenge, checked by the same models the lab uses |
| [**Bench**](https://element-lab-seven.vercel.app/bench) | Combine 60+ ingredients, set temperature, pressure and pH, then run the experiment and test the material |
| [**Lab**](https://element-lab-seven.vercel.app/lab) | Design a material formula and estimate its strength, stretch, tack, cost and safety |
| [**Elements**](https://element-lab-seven.vercel.app/elements) | Explore binding energy, stability, decay, fission and fusion for known and hypothetical nuclei |
| [**Chemicals**](https://element-lab-seven.vercel.app/chemicals) | Look up compound properties and hazard classifications from PubChem |
| [**Assistant**](https://element-lab-seven.vercel.app/assistant) | Ask an AI lab assistant about experiments and results |

![Lab quests](docs/images/quests.jpg)

## Under the hood

- **Nuclear model.** Binding energies come from the semi-empirical (liquid-drop) mass formula, with measured values for light nuclei in fusion calculations. ([`nuclear.ts`](src/lib/nuclear.ts), [`nuclearFusion.ts`](src/lib/nuclearFusion.ts))
- **Reaction engine.** Results depend on solvent, pH, temperature, pressure and mixing order. ([`simulate.ts`](src/lib/bench/simulate.ts))
- **Formula search.** An optimizer looks for mixtures and conditions that meet a chosen goal. ([`optimize.ts`](src/lib/bench/optimize.ts))
- **Fluid model.** Nozzle tests account for viscosity, density and surface tension. ([`physics.ts`](src/lib/physics.ts))
- **Accessible and bilingual.** English and Spanish, with reduced-motion support and display settings.
- **Tested.** The simulation code is kept separate from the interface and covered by about 280 automated tests.

## Tech

TypeScript · Next.js 16 · React 19 · Tailwind CSS 4 · Vitest · PubChem API · Anthropic and OpenAI APIs · Vercel

## Run it locally

```bash
git clone https://github.com/Micron2005/Element-Lab.git
cd Element-Lab
npm install
npm run dev       # http://localhost:3000
npm test
```

No setup is needed for the simulations. To turn on the assistant, copy `.env.example` to `.env.local` and add an Anthropic or OpenAI API key.

## Status

In active development, and live now.

All results are estimates from simplified models and published property ranges, not lab measurements.
