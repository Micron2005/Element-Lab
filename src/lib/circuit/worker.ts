import { Sim, Unsettled } from "./engine";
import type { Ask, Ran } from "./live";
import type { Circuit } from "./types";

/** Sends readings this often, and never works longer than this at a stretch, so a press of a button is never kept waiting. */
const EVERY_MS = 50;
const WORK_MS = 35;

const port = self as unknown as { onmessage: ((event: MessageEvent<Ask>) => void) | null; postMessage: (ran: Ran) => void };
let sim: Sim | null = null;
let going = false;
let speed = 1;
let last = 0;

function tick() {
  if (!sim || !going) return;
  const now = performance.now();
  const wanted = Math.min(200, now - last) / 1000;
  last = now;
  const from = sim.t;
  const goal = from + wanted * speed;
  try {
    while (sim.t < goal && performance.now() - now < WORK_MS) sim.run(goal, 50);
    port.postMessage(readings(sim, wanted > 0 ? (sim.t - from) / wanted : speed));
  } catch (error) {
    going = false;
    port.postMessage(error instanceof Unsettled ? { stuck: true } : { stuck: true, fault: error instanceof Error ? error.message : String(error) });
    return;
  }
  setTimeout(tick, Math.max(0, EVERY_MS - (performance.now() - now)));
}
const readings = (from: Sim, pace: number): Ran => ({ t: from.t, parts: Object.fromEntries(from.ids.map((id) => [id, from.state(id)!])), breaks: [...from.breaks], pace });

function begin(circuit: Circuit) {
  const was = going;
  sim = new Sim(circuit);
  going = true;
  last = performance.now();
  if (!was) tick();
}
port.onmessage = ({ data }) => {
  try {
    if (data.do === "run") begin(data.circuit);
    else if (data.do === "set") sim?.update(data.circuit);
    else if (data.do === "pace") speed = data.speed;
    else if (data.do === "pause") going = false;
    else if (sim && !going) {
      going = true;
      last = performance.now();
      tick();
    }
  } catch (error) {
    going = false;
    port.postMessage({ stuck: true, fault: error instanceof Error ? error.message : String(error) });
  }
};
