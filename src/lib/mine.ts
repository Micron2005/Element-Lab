import { deviceShelf, type Listed } from "./shelf";
import type { Tool } from "./find";

export interface Mine extends Listed { tool: Tool }

/** Everything kept in this browser, of every tool, the newest first. Loaded when it is asked for: each list comes with its tool. */
export async function mine(): Promise<Mine[]> {
  const [build, circuit, motion, machine, robot, project] = await Promise.all([
    import("./build/store"), import("./circuit/store"), import("./motion/store"), import("./machine/store"), import("./robot/store"), import("./project/store"),
  ]);
  const shelf = deviceShelf();
  const of = (tool: Tool, list: () => Listed[]): Mine[] => {
    try {
      return list().map((item) => ({ ...item, tool }));
    } catch {
      return [];
    }
  };
  return [
    ...of("build", () => build.listDesigns(shelf)), ...of("circuits", () => circuit.circuits.list(shelf)), ...of("motors", () => motion.motions.list(shelf)),
    ...of("machines", () => machine.machines.list(shelf)), ...of("robots", () => robot.robots.list(shelf)), ...of("project", () => project.projects.list(shelf)),
  ].sort((a, b) => b.at - a.at);
}

/** How long ago, in words: "yesterday", "3 days ago". */
export function ago(at: number, now: number, locale: string): string {
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  const say = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (!at || days < 0) return "";
  if (days < 14) return say.format(-days, "day");
  if (days < 60) return say.format(-Math.round(days / 7), "week");
  return say.format(-Math.round(days / 30.4), "month");
}
