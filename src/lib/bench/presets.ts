import { DEFAULT_CONDITIONS } from "./conditions";
import type { Locale } from "../i18n";
import { BENCH_PRESET_TEXT_ES } from "../i18n/data/es/benchPresets";
import type { Experiment } from "./types";

export interface BenchPreset {
  id: string;
  name: string;
  experiment: Experiment;
}

export const benchPresets: BenchPreset[] = [
  {
    id: "baking-soda-vinegar",
    name: "Baking soda + vinegar fizz",
    experiment: {
      parts: [
        // C11-6: the acid sets the gas free, and the library's vinegar is a 2 % solution: 97 parts of it hold acid for
        // about 2.7 parts of baking soda (0.032 mol), which gives ten times the gas the water keeps dissolved. It was
        // 10 parts of soda and 10 of vinegar in 80 of water: acid for 0.3 parts of soda, hardly a bubble.
        { id: "sodium-bicarbonate", pct: 3 },
        { id: "acetic-acid", pct: 97 },
      ],
      conditions: {
        ...DEFAULT_CONDITIONS,
        mixRpm: 300,
        forming: "beaker",
      },
    },
  },
  {
    id: "sodium-water",
    name: "Sodium meets water (danger demo)",
    experiment: {
      parts: [
        { id: "sodium-metal", pct: 5 },
        { id: "water", pct: 95 },
      ],
      conditions: {
        ...DEFAULT_CONDITIONS,
        forming: "beaker",
      },
    },
  },
  {
    id: "chitosan-film",
    name: "Chitosan film",
    experiment: {
      parts: [
        { id: "chitosan", pct: 3 },
        { id: "alginate", pct: 2 },
        { id: "acetic-acid", pct: 60 },
        { id: "water", pct: 35 },
      ],
      conditions: {
        ...DEFAULT_CONDITIONS,
        // A cast layer with water in it takes a day to dry into a film at room conditions.
        cureMinutes: 1440,
        forming: "cast-film",
      },
    },
  },
  {
    id: "enzyme-breaks-gel",
    name: "Enzyme breaks a gel",
    experiment: {
      parts: [
        { id: "gelatin", pct: 45 },
        { id: "water", pct: 48 },
        { id: "trypsin", pct: 5 },
        { id: "sodium-bicarbonate", pct: 2 },
      ],
      conditions: {
        ...DEFAULT_CONDITIONS,
        tempC: 30,
        // C5: the enzyme needs about an hour and a half here to cut the gel to a liquid: the example is given two.
        cureMinutes: 120,
        forming: "beaker",
      },
    },
  },
  {
    id: "alginate-fiber",
    name: "Alginate fiber in calcium bath",
    experiment: {
      parts: [
        { id: "alginate", pct: 8 },
        { id: "water", pct: 92 },
      ],
      conditions: {
        ...DEFAULT_CONDITIONS,
        mixRpm: 300,
        forming: "extrude-bath",
        bathId: "cacl2",
      },
    },
  },
  {
    id: "mussel-glue",
    name: "Mussel-inspired wet glue (buffered Fe³⁺)",
    experiment: {
      parts: [
        { id: "mfp5", pct: 15 },
        { id: "water", pct: 80.6 },
        { id: "fecl3", pct: 1 },
        // Enough lye for about pH 8.7: there the air needs most of a day (it is about ten times slower per pH unit
        // below 9, see catecholPHSlowdown; with 0.25 % the mix is at pH 8 and would need three days).
        { id: "sodium-hydroxide", pct: 0.4 },
        { id: "sodium-bicarbonate", pct: 3 },
      ],
      conditions: {
        ...DEFAULT_CONDITIONS,
        // Iron holds it within a minute; the air needs most of a day to make it as sticky as it gets.
        cureMinutes: 1440,
        forming: "beaker",
      },
    },
  },
  {
    id: "enzyme-gelatin",
    name: "Enzyme-crosslinked gelatin gel",
    experiment: {
      parts: [
        { id: "gelatin", pct: 40 },
        { id: "water", pct: 58 },
        { id: "transglutaminase", pct: 2 },
      ],
      conditions: {
        ...DEFAULT_CONDITIONS,
        tempC: 50,
        // The enzyme needs two and a half hours here to make nearly all of its links.
        cureMinutes: 180,
        forming: "beaker",
      },
    },
  },
  {
    id: "vulcanized-latex",
    name: "Vulcanized latex",
    experiment: {
      parts: [
        { id: "latex", pct: 93 },
        { id: "sulfur", pct: 2 },
        { id: "zno", pct: 5 },
      ],
      conditions: {
        ...DEFAULT_CONDITIONS,
        tempC: 150,
        mixRpm: 300,
        // With zinc oxide and no accelerator the cure takes about 3 hours at 140 °C, half of that at 150 °C: see cureSeconds.
        cureMinutes: 90,
        forming: "heat-cure",
      },
    },
  },
  {
    id: "spider-web",
    name: "Silk fiber (β-sheet bath)",
    experiment: {
      parts: [
        // C11-5: 45 parts of silk in 50 of water, where there were 55 in 40: a spider's gland holds about half
        // silk, and more than that is a paste nobody can push through a nozzle.
        { id: "spider-silk", pct: 45 },
        { id: "water", pct: 50 },
        { id: "ethanol", pct: 5 },
      ],
      conditions: {
        ...DEFAULT_CONDITIONS,
        mixRpm: 900,
        mixMinutes: 3,
        cureMinutes: 10,
        forming: "extrude-bath",
        bathId: "ethanol",
      },
    },
  },
  {
    id: "borax-slime",
    name: "Borax slime",
    experiment: {
      parts: [
        { id: "pva", pct: 12 },
        { id: "borax", pct: 2 },
        { id: "water", pct: 86 },
      ],
      conditions: {
        ...DEFAULT_CONDITIONS,
        forming: "beaker",
      },
    },
  },
];

export function localizeBenchPreset(preset: BenchPreset, locale: Locale): BenchPreset {
  if (locale !== "es") return preset;
  return { ...preset, ...BENCH_PRESET_TEXT_ES[preset.id] };
}
