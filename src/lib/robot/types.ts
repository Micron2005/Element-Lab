import type { Circuit, Msg } from "../circuit/types";

/** Metres, unless a name says millimetres. Ahead is +x and left is +y, on the robot as in the room. Angles are in degrees, turning left. */
export type Spot = [x: number, y: number];

export interface Wheel {
  id: string;
  kind: "wheel" | "ball";
  /** The part of the circuit that turns it. Empty when it only rolls along. */
  motor: string;
  /** The servo that points it left and right. Empty when it is fixed. */
  steer: string;
  /** Where it touches the floor, from the middle of the robot, in mm. */
  x: number;
  y: number;
  /** Across, in mm. */
  size: number;
  grip: number;
  /** Turns of the motor for one turn of the wheel. */
  gear: number;
  /** Its motor is joined the other way round. */
  flip: boolean;
}
export const SEES = ["ahead", "floor", "light", "bump", "wheel", "tilt", "nothing"] as const;
export type Sees = (typeof SEES)[number];
export interface Eye {
  /** The part of the circuit it is. */
  part: string;
  sees: Sees;
  /** Where it sits, in mm from the middle, and which way it looks. */
  x: number;
  y: number;
  turn: number;
  /** For one of your own that looks ahead: how far it sees, in cm. */
  far: number;
  /** For one that watches a wheel: which, and how many marks go by in one turn. */
  wheel: string;
  marks: number;
}
export interface Joint {
  id: string;
  motor: string;
  gear: number;
  flip: boolean;
  /** Length in mm and weight in grams of the piece that hangs on it. */
  long: number;
  grams: number;
  /** Its angle to the piece before it at the start. With a servo that is where the servo is in its middle. */
  rest: number;
  low: number;
  high: number;
}
export interface Thing {
  id: string;
  kind: "wall" | "ramp" | "lamp";
  x: number;
  y: number;
  long: number;
  wide: number;
  turn: number;
  /** A ramp: how steep, in degrees. It goes up the way it points. A lamp: how bright it is a metre away, in lux. */
  much: number;
}
export type Kind = "wheels" | "arm";
export interface World {
  long: number;
  wide: number;
  /** How well the floor lets rubber hold on, against a clean hard floor. */
  floor: "hard" | "carpet" | "wet" | "sand";
  /** Lux on the floor. */
  light: number;
  things: Thing[];
  /** A dark line on a light floor. Closed when it ends where it began. */
  line: Spot[];
  lineWide: number;
  start: { x: number; y: number; turn: number };
}
export interface Job {
  kind: "spots" | "line" | "roam";
  /** Where the robot, or the end of the arm, has to be, one after another. */
  spots: Spot[];
  /** How close is close enough, in mm. */
  near: number;
  seconds: number;
}
export interface Robot {
  v: 1;
  id: string;
  name: string;
  kind: Kind;
  circuit: Circuit | null;
  body: { grams: number; long: number; wide: number; /** How high the middle of all the weight is, and where it is ahead of the middle, in mm. */ high: number; ahead: number };
  wheels: Wheel[];
  eyes: Eye[];
  joints: Joint[];
  /** Grams at the end of the arm. */
  load: number;
  /** The arm swings up and down, or lies flat so that nothing pulls on it. */
  flat: boolean;
  world: World;
  job: Job;
}

/** How everything was at one moment, to draw it. */
export interface Frame {
  t: number;
  /** x, y and turn of the robot. */
  at: [number, number, number];
  /** Rounds a minute of each wheel, or the angle of each joint. */
  turns: number[];
  /** What each eye saw, as its own number: cm, lux, %, or 1 when pressed or on. */
  eyes: number[];
  /** Watts out of the supplies. */
  watts: number;
  /** The line of code each board was at. */
  line: number;
}
export interface Finding { id: string; level: "ok" | "warn" | "fail" | "unknown"; text: Msg; used?: number; about?: string }
export type Where = "body" | "code" | "circuit" | "told" | "limit" | "fault";
export interface Report {
  verdict: "pass" | "fail" | "unknown";
  /** Where to look for the cause. */
  where?: Where;
  headline: Msg;
  findings: Finding[];
  notes: Msg[];
  numbers: { label: Msg; value: Msg }[];
}
export interface Ran {
  frames: Frame[];
  said: { t: number; text: string }[];
  /** When each spot was reached. */
  reached: number[];
  report: Report;
}

