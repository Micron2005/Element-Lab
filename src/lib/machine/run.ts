import { runFlow } from "./flow";
import { runTrain } from "./train";
import type { Answer, Machine, MachineTest } from "./types";

export const runMachine = (machine: Machine, test: MachineTest): Answer => (machine.kind === "flows" ? runFlow(machine, test) : runTrain(machine, test));
