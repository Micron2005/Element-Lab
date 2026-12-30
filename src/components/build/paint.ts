/** From pale through orange to dark red, darker all the way, so that it can be read without telling colours apart. */
export const PAINT = { steps: [[0, "#e6ebe8"], [0.45, "#f6c667"], [0.8, "#e8743b"], [1, "#a8141f"]] as const, held: "#2f7fd0", pushed: "#7a5bd6" };
export const PAINTS = { ramp: `linear-gradient(90deg, ${PAINT.steps.map(([at, colour]) => `${colour} ${at * 100}%`).join(", ")})`, held: PAINT.held, pushed: PAINT.pushed };
