import { forceSure, heatSure } from "./fitted";
import { hotter, OUTSIDE, type Store, warmBoth } from "./heat";
import { GRADES } from "./motor";
import { type Mover, type Stroke, tryMover } from "./mover";
import { type PullDesign, type PullFacts, pullFacts, type SwingDesign, swingFacts, swingWide } from "./pull";
import { a, HEAT_OFF, m, row } from "./turner";
import type { Design, Report, Test } from "./types";

const STANDS = 130;
/** How far off it was for real ones, see the trial in the plan: 5 lifting magnets, 11 loudspeaker coils, solenoids of 7 sizes. */
export const pullOff = (d: PullDesign) => ({ voice: 0.2, plunger: 0.35, hold: 0.45 })[d.works];

/** The electric half of any coil that moves something: current, heat, and what is safe. */
function coilSide(volts: number, limit: number, ohms: number, coil: Store, body: Store | null) {
  const amps = (r: number) => (limit > 0 ? Math.min(limit, volts / r) : volts / r);
  const chain = body ? 1 / (1 / coil.loses + 1 / body.loses) : coil.loses;
  const room = (STANDS - OUTSIDE) * chain;
  const hot = ohms * hotter(STANDS);
  const loss = (share: number) => share * amps(hot) ** 2 * hot;
  const safe = Math.sqrt((room * 0.7) / hot);
  const step = 10 ** (Math.floor(Math.log10(safe)) - 1);
  return {
    amps, first: amps(ohms),
    // Judged with the coil half warm: that is how it is after a few strokes.
    warm: amps(ohms * hotter(60)),
    electric: { volts, amps: amps(ohms), takes: amps(ohms) ** 2 * ohms, holds: amps(ohms * hotter(60)) ** 2 * ohms * hotter(60) },
    safe: Number((Math.floor(safe / step) * step).toPrecision(2)),
    heat: { stands: STANDS, room, loss: (moving: number, kept: number) => loss(moving + kept), run: (moving: number, kept: number, seconds: number) => warmBoth(coil, body ?? { heat: 1, loses: 1e6 }, (now) => { const r = ohms * hotter(now); return [(moving + kept) * amps(r) ** 2 * r, 0]; }, seconds, STANDS) },
  };
}

/** Follows current, speed and place from the moment the switch closes. Null when it stops short. */
export function travel(d: { volts: number; limit: number }, ohms: number, force: (left: number, amps: number) => number, linked: (left: number, amps: number) => number, stroke: Stroke, ownKg: number, back: (left: number) => number, most: number): number | null {
  const way = stroke.way / 1000;
  const kg = Math.max(1e-7, stroke.mass + ownKg);
  // Looked up on a grid, since each value takes some work.
  const [N, top] = [14, most * 1.02];
  const grid = (of: (left: number, amps: number) => number) => {
    const table = Array.from({ length: N + 1 }, (_, i) => Array.from({ length: N + 1 }, (__, k) => of((stroke.way * i ** 2) / N ** 2, (top * k) / N)));
    return (left: number, amps: number) => {
      const [x, y] = [Math.min(N - 1e-9, Math.sqrt(Math.max(0, left) / stroke.way) * N), Math.min(N - 1e-9, Math.max(0, (amps / top) * N))];
      const [i, k] = [Math.floor(x), Math.floor(y)];
      const [u, v] = [x - i, y - k];
      return (table[i][k] * (1 - u) + table[i + 1][k] * u) * (1 - v) + (table[i][k + 1] * (1 - u) + table[i + 1][k + 1] * u) * v;
    };
  };
  const [pull, flux] = [grid(force), grid(linked)];
  let [t, i, x, v] = [0, 0, 0, 0];
  let still = 0;
  for (let k = 0; k < 40000; k += 1) {
    const left = (way - x) * 1000;
    const [di, dx] = [top / N / 2, stroke.way / 400];
    const henry = Math.max(1e-9, (flux(left, i + di) - flux(left, Math.max(0, i - di))) / (i + di - Math.max(0, i - di)));
    const shift = (flux(Math.max(0, left - dx), i) - flux(left, i)) / ((left - Math.max(0, left - dx) || 1) / 1000);
    const drive = d.volts - i * ohms - shift * v;
    const net = pull(left, i) - back(left) - stroke.load;
    const speeding = net > 0 || v > 0 ? net / kg : 0;
    const dt = Math.min(henry / ohms / 25, Math.max(1e-6, way / 300 / Math.max(1e-4, Math.abs(v))), Math.sqrt(way / 150 / Math.max(1, Math.abs(speeding))), 0.002);
    i = Math.max(0, i + (drive / henry) * dt);
    if (d.limit > 0) i = Math.min(i, d.limit);
    i = Math.min(i, top);
    v = Math.max(0, v + speeding * dt);
    x += v * dt;
    t += dt;
    if (x >= way) return t;
    if (v === 0) { still += dt; if (still > Math.max(0.05, (12 * henry) / ohms)) return null; } else still = 0;
    if (t > 60) return null;
  }
  return null;
}

export function pullMover(d: PullDesign): Mover {
  const facts: PullFacts = pullFacts(d);
  const side = coilSide(d.volts, d.limit, facts.ohms, facts.coil, facts.body);
  const hold = d.works === "hold";
  const voice = d.works === "voice";
  // A voice coil rests at one end of its way and goes through the middle.
  const at = (left: number) => (voice ? left - d.stroke / 2 : left);
  const spring = voice || hold ? 0 : d.spring;
  const force = (left: number) => facts.force(at(left), side.warm) - spring;
  const size: Report["numbers"] = [row("ohmsAll", facts.ohms, "Ω"), { label: m("num.fill"), value: m("amount", { n: a(facts.fill * 100, "%") }) }, ...(voice ? [row("gapTesla", facts.tesla, "T"), { label: m("num.each"), value: m("amount", { n: a(facts.force(0, 1), "N/A") }) }] : [{ label: m("num.ampTurns"), value: m("amount", { n: a(d.turns * side.first, "A·t") }) }]), row("moving", facts.movingKg * 1000, "g"), row("weightAll", (facts.copperKg + facts.ironKg + facts.magnetKg + (voice ? 0 : facts.movingKg)) * 1000, "g")];
  return {
    problem: facts.problem, unit: "N", far: hold ? 0 : d.stroke, force: facts.problem ? () => 0 : hold ? (left) => facts.force(left, side.warm) : force,
    back: voice ? "itself" : spring > 0 ? "spring" : "nothing",
    go: (stroke) => {
      if (hold) return { there: 0, home: 0 };
      if (stroke.way > d.stroke * 1.0001 || facts.problem) return { there: null, home: null };
      const there = travel(d, facts.ohms * hotter(60), (left, amps) => facts.force(at(left), amps), (left, amps) => facts.linked(at(left), amps), stroke, facts.movingKg, () => spring, side.first);
      if (voice) return { there, home: there };
      // Sent back by its spring; the load helps or not, which is not counted.
      return { there, home: spring > 0 ? Math.sqrt((2 * (stroke.mass + facts.movingKg) * stroke.way) / 1000 / spring) * 1.3 : 0 };
    },
    electric: side.electric, heat: side.heat, jam: "burns", safe: side.safe, off: forceSure(d, pullOff(d)), heatOff: heatSure(d, HEAT_OFF), ohmsSure: d.fit?.ohms !== undefined, ...(voice ? { br: GRADES[d.grade].br } : {}), size, extra: () => [],
    notes: [m(d.fit ? "note.matched" : hold ? "note.hold" : voice ? "note.voice" : "note.plunger", { off: a(pullOff(d) * 100, "%") })],
  };
}
export function swingMover(d: SwingDesign): Mover {
  const facts = swingFacts(d);
  const side = coilSide(d.volts, d.limit, facts.ohms, facts.coil, null);
  const half = d.angle / 2;
  const turn = (left: number) => ((left - half) * Math.PI) / 180;
  // Weakest at the stops, where the magnet already points along the coil's field. The spring pulls to the middle.
  const spring = (left: number) => ((d.spring / 1000) * (half - left)) / Math.max(1, half);
  const force = (left: number) => facts.each * side.warm * Math.cos(turn(left)) - spring(left);
  const [fill, wide] = [facts.copperKg, swingWide(d)];
  void fill;
  return {
    problem: facts.problem ?? (d.angle > 170 ? "motion.cannot.swingFar" : null), unit: "N·m", far: d.angle, force, back: "itself",
    go: (stroke) => {
      if (stroke.way > d.angle * 1.0001) return { there: null, home: null };
      // Full force for the first half of the way and full the other way for the second, as a good driver does.
      const mass = stroke.mass + facts.inertia;
      const spots = Array.from({ length: 9 }, (_, k) => (stroke.way * k) / 8);
      const least = Math.min(...spots.map(force));
      if (least <= stroke.load) return { there: null, home: null };
      const way = (stroke.way * Math.PI) / 180;
      const usual = spots.reduce((sum, left) => sum + force(left), 0) / 9;
      const there = Math.sqrt((2 * way * mass) / Math.max(1e-12, usual - stroke.load) + (2 * way * mass) / (usual + stroke.load));
      return { there, home: there };
    },
    electric: side.electric, heat: side.heat, jam: "burns", safe: side.safe, off: forceSure(d, 0.15), heatOff: heatSure(d, HEAT_OFF), ohmsSure: d.fit?.ohms !== undefined,
    size: [row("ohmsAll", facts.ohms, "Ω"), { label: m("num.eachTurn"), value: m("amount", { n: a(facts.each * 1000, "mN·m/A") }) }, row("wide", wide, "mm"), row("weightAll", (facts.copperKg + facts.magnetKg) * 1000, "g")],
    extra: () => [], notes: [m(d.fit ? "note.matched" : "note.swing")],
  };
}
export const tryPull = (design: Design, test: Test): Report => tryMover(pullMover(design.pull), design, test);
export const trySwing = (design: Design, test: Test): Report => tryMover(swingMover(design.swing), design, test);
