import { makeStore } from "../shelf";
import { cleanRobot } from "./doc";
import type { Robot } from "./types";

export const ROBOT_KEY = "elementlab.robot.designs";
export const ROBOT_OPEN_KEY = "elementlab.robot.open";
export const robots = makeStore<Robot>(ROBOT_KEY, ROBOT_OPEN_KEY, cleanRobot);

const FILE_KIND = "element-lab-robot";
export const toFile = (robot: Robot): string => JSON.stringify({ kind: FILE_KIND, robot }, null, 1);
export function fromFile(content: string): Robot | null {
  try {
    const raw = JSON.parse(content) as { kind?: unknown; robot?: unknown } | null;
    return raw?.kind === FILE_KIND ? cleanRobot(raw.robot) : null;
  } catch {
    return null;
  }
}
