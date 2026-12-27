import { simulate } from "../bench/simulate";
import type { Conditions, Experiment } from "../bench/types";
import { insideFor } from ".";

const CONDITIONS: Conditions = {
  tempC: 22, pressureKPa: 101.3, atmosphere: "air", humidityPct: 50,
  mixRpm: 300, mixMinutes: 5, cureMinutes: 60, forming: "beaker",
};

function mix(parts: Record<string, number>, conditions: Partial<Conditions> = {}): Experiment {
  return {
    parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })),
    conditions: { ...CONDITIONS, ...conditions },
  };
}

export const runTests = { mix, view: (experiment: Experiment) => insideFor(experiment, simulate(experiment), "en") };
