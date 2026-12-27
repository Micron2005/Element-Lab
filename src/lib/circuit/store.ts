import { makeStore } from "../shelf";
import { cleanCircuit } from "./clean";
import type { Circuit } from "./types";

export const CIRCUIT_KEY = "elementlab.circuit.designs";
export const CIRCUIT_OPEN_KEY = "elementlab.circuit.open";
export const circuits = makeStore<Circuit>(CIRCUIT_KEY, CIRCUIT_OPEN_KEY, cleanCircuit);
