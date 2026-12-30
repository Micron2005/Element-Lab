import { built, offsOf } from "../circuit/vary";
import type { Amount, Msg } from "../circuit/types";
import type { Report, Robot } from "./types";

/** How often a robot is tried when the question is whether it works each time. */
export const TIMES = 8;
const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/**
 * The same robot as somebody would really build it and put it down: no part is quite what is printed on it, no weight and no floor quite what was
 * typed in. The shares for body and floor are estimates. The same number always gives the same one.
 */
export function realOne(robot: Robot, k: number): Robot {
  const roll = dice(k * 7919 + 101);
  // More often a little off than a lot.
  const off = (share: number) => (roll() + roll() - 1) * share;
  const by = (share: number) => 1 + off(share);
  const offs = robot.circuit ? offsOf(robot.circuit) : [];
  const circuit = robot.circuit && built(robot.circuit, offs, offs.map(({ range: [least, most] }) => least + ((most - least) * (roll() + roll())) / 2));
  const { body, world, job, hand } = robot;
  const floor = by(0.15);
  // A servo's horn only fits on in steps, so its piece is seldom straight.
  const joint = <T extends { grams: number; rest: number }>(item: T): T => ({ ...item, grams: item.grams * by(0.05), rest: item.rest + off(3) });
  return {
    ...robot, circuit,
    body: { ...body, grams: body.grams * by(0.04), high: body.high * by(0.06), ahead: body.ahead + off(0.03) * body.long },
    wheels: robot.wheels.map((wheel) => ({ ...wheel, size: wheel.size * by(0.01), grip: wheel.grip * floor * by(0.05) })),
    legs: robot.legs.map((leg) => ({ ...leg, grip: leg.grip * floor * by(0.05), joints: leg.joints.map(joint) })),
    joints: robot.joints.map(joint),
    hand: hand && { ...hand, grip: hand.grip * by(0.2) },
    item: { ...robot.item, grams: robot.item.grams * by(0.05) },
    world: { ...world, light: world.light * by(0.2), start: { x: world.start.x + off(0.01), y: world.start.y + off(0.01), turn: world.start.turn + (robot.kind === "arm" ? 0 : off(2)) } },
    // What stays where it is has to stay near where it really began, so nothing about the job changes.
    job,
  };
}

/** What came of trying it again and again. */
export interface Often {
  good: number;
  /** How many were answered, and how many are still to come. */
  all: number;
  left: number;
  /** The least and most of each number. */
  spread: { label: Msg; low: Amount; high: Amount }[];
  /** Why the others failed, the most common first. */
  whys: { why: Msg; count: number }[];
}
export function oftenOf(reports: Report[], left: number): Often {
  const known = reports.filter((report) => report.verdict !== "unknown");
  const good = known.filter((report) => report.verdict === "pass");
  const spread = new Map<string, Often["spread"][number]>();
  const whys = new Map<string, Often["whys"][number]>();
  for (const report of known) {
    if (report.verdict === "fail") { const was = whys.get(report.headline.key); whys.set(report.headline.key, { why: was?.why ?? report.headline, count: (was?.count ?? 0) + 1 }); continue; }
    for (const { label, value } of report.numbers) {
      const [only, ...more] = Object.values(value.vars ?? {});
      if (more.length || typeof only !== "object" || !("u" in only)) continue;
      const was = spread.get(label.key);
      spread.set(label.key, { label, low: was && was.low.n < only.n ? was.low : only, high: was && was.high.n > only.n ? was.high : only });
    }
  }
  return { good: good.length, all: known.length, left, spread: [...spread.values()], whys: [...whys.values()].sort((a, b) => b.count - a.count) };
}
