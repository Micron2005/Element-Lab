import { actOnAir, airNow, type Fetched } from "../air/now";
import { brainsFor, programs, roomOf, type Coded } from "../code/brains";
import { Sim, Unsettled } from "./engine";
import type { Ask, BoardNow, Programs, Ran } from "./live";
import type { Circuit } from "./types";

/** Sends readings this often, and never works longer than this at a stretch, so a press of a button is never kept waiting. */
const EVERY_MS = 50;
const WORK_MS = 35;

const port = self as unknown as { onmessage: ((event: MessageEvent<Ask>) => void) | null; postMessage: (ran: Ran) => void };
let sim: Sim | null = null;
let brains = new Map<string, Coded>();
let going = false;
let speed = 1;
let last = 0;
/** What screens showed when it was last sent. A picture is only sent again when it is another one. */
let sent = new Map<string, unknown>();
let air = "";
let fetched: Fetched[] = [];

function tick() {
  if (!sim || !going) return;
  const now = performance.now();
  const wanted = Math.min(200, now - last) / 1000;
  last = now;
  const from = sim.t;
  const goal = from + wanted * speed;
  const stopped = () => [...brains.values()].some((brain) => brain.stopped);
  try {
    while (sim.t < goal && !stopped() && performance.now() - now < WORK_MS) sim.run(goal, 50);
    port.postMessage(readings(sim, wanted > 0 ? (sim.t - from) / wanted : speed));
  } catch (error) {
    going = false;
    port.postMessage(error instanceof Unsettled ? { stuck: true } : { stuck: true, fault: error instanceof Error ? error.message : String(error) });
    return;
  }
  if (stopped()) {
    going = false;
    return;
  }
  setTimeout(tick, Math.max(0, EVERY_MS - (performance.now() - now)));
}
function readings(from: Sim, pace: number): Ran {
  const parts = from.glance();
  for (const [id, part] of Object.entries(parts)) {
    if (!part.show) { sent.delete(id); continue; }
    if (sent.get(id) === part.show) parts[id] = { ...part, show: "same" };
    else sent.set(id, part.show);
  }
  const boards: Record<string, BoardNow> = {};
  for (const [id, brain] of brains) {
    const { use, lost, baud } = brain;
    brain.lost = false;
    boards[id] = { said: brain.hear(), lost, baud, line: use.line, stuckFor: Math.max(0, from.t - use.since), dips: use.dips, full: use.full, crashed: use.crashes > 0, fault: use.fault, absent: use.absent, ended: use.ended, strapped: use.strapped >= 0, pulses: use.pins.some((pin) => pin.pwmLine || pin.servo || pin.tone) };
    // The board has a light of its own.
    if (parts[id]) parts[id] = { ...parts[id], read: { ...parts[id].read, glow: brain.glow() } };
  }
  const room = roomOf(brains);
  const seen = room ? airNow(room, from.t) : null;
  const text = JSON.stringify(seen);
  const got = fetched;
  fetched = [];
  const more = { ...(text === air ? {} : { air: seen }), ...(got.length ? { fetched: got } : {}) };
  air = text;
  return { ...more, t: from.t, parts, breaks: [...from.breaks], pace, boards };
}

function begin(circuit: Circuit, made: Programs) {
  const was = going;
  programs.clear();
  for (const [code, program] of made) programs.set(code, program);
  brains = brainsFor(circuit);
  sent = new Map();
  [air, fetched] = ["", []];
  sim = new Sim(circuit, undefined, brains);
  going = true;
  last = performance.now();
  if (!was) tick();
}
port.onmessage = ({ data }) => {
  try {
    if (data.do === "run") begin(data.circuit, data.programs);
    else if (data.do === "set") { sim?.update(data.circuit); roomOf(brains)?.update(data.circuit); }
    else if (data.do === "air") { const room = roomOf(brains); if (room && sim) actOnAir(room, data.act, sim.t, (answer) => { fetched.push(answer); }); }
    else if (data.do === "pace") speed = data.speed;
    else if (data.do === "pause") going = false;
    else if (data.do === "type") brains.get(data.part)?.type(data.text);
    else {
      for (const brain of brains.values()) brain.free();
      if (data.do === "step") brains.get(data.part)?.step();
      if (!sim || going) return;
      going = true;
      last = performance.now();
      tick();
    }
  } catch (error) {
    going = false;
    port.postMessage({ stuck: true, fault: error instanceof Error ? error.message : String(error) });
  }
};
