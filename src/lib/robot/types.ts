import type { Circuit, Msg } from "../circuit/types";

/** Metres, unless a name says millimetres. Ahead is +x and left is +y, on the robot as in the room. Angles are in degrees, turning left. */
export type Spot = [x: number, y: number];

export interface Wheel {
  id: string;
  kind: "wheel" | "ball" | "track";
  /** Small rollers all round it: none, straight across so that it also slides sideways, or slanted so that it pushes ahead and to one side. */
  rollers: Rollers;
  /** A track: how much of it lies on the floor, in mm. */
  long: number;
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
export const ROLLERS = ["none", "across", "left", "right"] as const;
export type Rollers = (typeof ROLLERS)[number];
/** Ahead and below: how far something is, in cm. Lean: how it tilts, turns and is shaken. Height: the air gets thinner as it goes up. */
export const SEES = ["ahead", "down", "floor", "light", "bump", "wheel", "tilt", "lean", "height", "nothing"] as const;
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
/** Which way a joint of a leg moves: round to the front and back, up and down, or out to the side about its own length. */
export const WAYS = ["turn", "lift", "roll"] as const;
export type Way = (typeof WAYS)[number];
export interface LegJoint extends Joint { way: Way }
export interface Leg {
  id: string;
  /** Where it starts, from the middle of the body, in mm, and which way it points. */
  x: number;
  y: number;
  turn: number;
  /** How well its foot holds on a clean hard floor. */
  grip: number;
  joints: LegJoint[];
}
export interface Prop {
  id: string;
  motor: string;
  flip: boolean;
  /** Where it is, in mm, and how high above the floor when it stands. */
  x: number;
  y: number;
  up: number;
  /** Across, and how far it would screw itself ahead in one turn, in mm. */
  size: number;
  pitch: number;
  blades: number;
  /** Broad blades, as on most drones, or slim ones, as on most model planes. */
  broad: boolean;
  /** Seen from above it turns to the left or to the right. */
  way: "left" | "right";
  grams: number;
}
/** Two fingers at the end of an arm, closed by one motor. */
export interface Hand {
  motor: string;
  flip: boolean;
  gear: number;
  /** How far apart they are when open, in mm, and how many degrees of the motor close them. */
  open: number;
  way: number;
  /** How well the fingers hold: what slides on them first pushes back with this share of the squeeze. */
  grip: number;
  grams: number;
}
/** Something to pick up and put down again. */
export interface Item {
  grams: number;
  /** Between the fingers, in mm. */
  wide: number;
  /** The squeeze that breaks it, in newtons. */
  breaks: number;
}
export interface Thing {
  id: string;
  /** A step is a flat block that legs can climb. Wheels run into it. */
  kind: "wall" | "ramp" | "lamp" | "step";
  x: number;
  y: number;
  long: number;
  wide: number;
  turn: number;
  /** A ramp: how steep, in degrees. It goes up the way it points. A lamp: how bright it is a metre away, in lux. A step: how high, in mm. */
  much: number;
}
export const KINDS = ["wheels", "balance", "legs", "drone", "arm"] as const;
export type Kind = (typeof KINDS)[number];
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
  /** Stay: keep standing, or in the air, about where it began. Carry: take something from the first place to the second. */
  kind: "spots" | "line" | "roam" | "stay" | "carry";
  /** Where the robot, or the end of the arm, has to be, one after another. */
  spots: Spot[];
  /** How close is close enough, in mm. */
  near: number;
  seconds: number;
  /** How high a drone has to be, in metres. */
  high: number;
  /** Seconds that somebody holds it up at the start, as anyone does with one that cannot stand until its code runs. */
  held: number;
}
export interface Robot {
  v: 1;
  id: string;
  name: string;
  kind: Kind;
  circuit: Circuit | null;
  body: { grams: number; long: number; wide: number; /** How high the middle of all the weight is, and where it is ahead of the middle, in mm. */ high: number; ahead: number; /** From its underside to its top, in mm. */ tall: number };
  wheels: Wheel[];
  eyes: Eye[];
  joints: Joint[];
  legs: Leg[];
  props: Prop[];
  hand: Hand | null;
  item: Item;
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
  /** How high it is in metres, how far its nose is down and how far it leans to the right, in degrees. Only for those that can do so. */
  up?: [number, number, number];
  /** How far apart the fingers are, in mm, and where what they carry is. */
  grab?: [number, number, number];
  /** Rounds a minute of each wheel or propeller, or the angle of each joint. */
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

