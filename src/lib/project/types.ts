import type { Course } from "../circuit/round";
import type { Design, Length, Side, TestId as BodyTestId, TestReport as BodyReport } from "../build/types";
import type { Amount, Circuit, Ref, TestId as CircuitTestId, TestReport as CircuitReport } from "../circuit/types";

/** What a mover does to the body: nothing, pushes on a part, turns a part, presses on what is in a container, or opens its way out. */
export type Does = "free" | "push" | "twist" | "squeeze" | "valve";
export const DOES: Does[] = ["free", "push", "twist", "squeeze", "valve"];

/** The ways a part can be pushed: towards one of its sides, or straight into or out of the face it is pushed on. */
export type Way = Side | "in" | "out";
export const WAYS: Way[] = ["bottom", "top", "left", "right", "front", "back", "in", "out"];

/** How one mover of the circuit belongs to the body. Lengths are in mm. */
export interface Link {
  /** The id of a part of the circuit. */
  mover: string;
  does: Does;
  /** The id of a part of the body. */
  part?: string;
  /** For push: which way it pushes on the part, as the strength test of Build names the ways. Left out: the way that test is set. */
  way?: Way;
  /** For squeeze: how far across the piston is. */
  bore?: number;
  /** For a turning mover that pushes, or a pushing one that turns: the length of the lever or the radius of the drum. */
  arm?: number;
  /** For a turning mover that pushes through a screw: how far the nut goes in one turn. */
  lead?: number;
  /** For a turning mover that pushes: which of the two it works through. Left out: the lever when one is given, else the screw. One sum goes by one of them only. */
  by?: Through;
  /** For a mover that turns to an angle and opens the way out: the angle, in degrees, at which the way out is shut. Left out: the angle it stays at longest. */
  shut?: number;
  /** For a mover that opens the way out: what keeps the pressure in the container up while it empties. Left out: not said, and the answer says that it rests on it. */
  keeps?: Keeps;
  /** With air shut in: how much of the container is air, in percent. Left out: half of it. */
  air?: number;
  /** A hose between the container and the way out: how long it is and how wide inside, in mm, and how many bends it has. Left out: the way out sits on the container. */
  hose?: number;
  hoseWide?: number;
  bends?: number;
}
/** `steady`: something outside the project keeps it up (a hand, a spring, a regulator). `air`: air shut in with the liquid, which swells as it empties. */
export type Keeps = "steady" | "air";
export const KEEPS: Keeps[] = ["steady", "air"];
export type Through = "lever" | "screw";
export const THROUGH: Through[] = ["lever", "screw"];

/** A body from Build and a circuit from Circuits, kept by their ids, so a change in either is tested the next time. */
export interface Project {
  v: 1;
  id: string;
  name: string;
  body: string | null;
  circuit: string | null;
  /** The part of the body the electronics sit in. Null: outside the body. */
  sits: string | null;
  links: Link[];
}

/** Text to show later in the reader's language. It can hold what the messages of Build and of Circuits hold. */
export interface Msg {
  key: string;
  vars?: Record<string, string | number | Msg | Length | Amount | Ref>;
}
export const msg = (key: string, vars?: Msg["vars"]): Msg => (vars ? { key, vars } : { key });

export type Level = "ok" | "warn" | "fail" | "unknown";
/** Which piece to change. "limit": the app cannot tell. "fault": the app itself went wrong. */
export type Blame = "body" | "circuit" | "code" | "joined" | "limit" | "fault";
/** The tool that changes it. */
export type Opens = "build" | "circuits" | "project";
export interface Figure { label: Msg; value: Msg }

export interface Finding {
  id: string;
  level: Level;
  text: Msg;
  blame?: Blame;
  open?: Opens;
  numbers?: Figure[];
  /** What this answer leaves out or takes for granted. */
  notes?: Msg[];
  /** Said for the reader to know, and not counted in the verdict: nothing in the project depends on it. */
  aside?: true;
}
/**
 * One verdict from all that was found. What is said aside is not counted. Anything that could not be told keeps it from being a pass,
 * and so does an answer with nothing in it: then nothing was checked.
 */
export const verdictOf = (all: readonly Finding[]): "pass" | "fail" | "unknown" => {
  const counted = all.filter((item) => !item.aside);
  return counted.some((item) => item.level === "fail") ? "fail" : counted.some((item) => item.level === "unknown") || !counted.length ? "unknown" : "pass";
};
export type SectionId = "body" | "circuit" | "together";
export interface Section { id: SectionId; findings: Finding[] }
export interface ProjectReport {
  verdict: "pass" | "fail" | "unknown";
  sections: Section[];
}

/** What a mover read at one moment. Keys are those the circuit's own parts give: did, pulled, push, needs, rpm, torque, angle, holds and so on. */
export type Reading = Record<string, number>;
/** One mover over the time it was followed. */
export interface Track {
  /** The moments looked at, in seconds, and what it read then. */
  t: number[];
  read: Reading[];
  /** Amps through it at those moments. */
  amps: number[];
  /** The largest of each reading at any moment in between as well, and what it read at the end. */
  most: Reading;
  last: Reading;
  mostAmps: number;
  /** While it had current: how long in all, and the longest it had it without a break, in seconds. Left out by a follower that does not count it. */
  fed?: { total: number; longest: number };
  /** It got current, or for one with a signal wire: it was told where to go. */
  on: boolean;
  /** Each time it was pulled in: from when to when, in seconds. Null: it still was at the end. */
  pulls: [from: number, to: number | null][];
}
export interface Followed {
  /** How long it was followed, in seconds. */
  seconds: number;
  /** False when it was too much work to follow to the end, or the sums had no answer. */
  finished: boolean;
  movers: Record<string, Track>;
  /** Average amps out of each supply. */
  drawn: Record<string, number>;
  /** Average watts out of all supplies, and average watts that became heat in every part by its id. */
  watts: number;
  heat: Record<string, number>;
  /** When the push buttons went down and up again the first time, in seconds. Null when there are none. */
  pressed: [from: number, to: number] | null;
  /** With more than one push button or sensor: how many were set off one after the other, before all of them together. 0 with one or none. */
  inTurn: number;
  /** How many of them there are. */
  inputs: number;
  /** How often the slowest program had got through its loop by the end. Null without a program. */
  rounds: number | null;
  /** How long one round of the slowest program took, in seconds. Null without a program, or when it never got round. */
  round: number | null;
  /** A board runs a program, and whether that ever set a pin high. */
  coded: boolean;
  drove: boolean;
  /** A program gives something part of the power, by switching a pin on and off quickly. Left out where none does. */
  dims?: boolean;
  /** Parts that broke while it ran. */
  broke: string[];
  /** Movers that only came on later, when the program was followed for a whole round. */
  later?: string[];
  /** Parts that got more volts or amps than they stand. Told only when it ran with all the power the program holds back. */
  over?: string[];
  /** The averages over one whole round of the program, which may take far longer than it was followed. Null when none could be made out, and left out where nothing repeats. */
  whole?: { /** 0 when it goes on the same for ever. */ seconds: number; drawn: Record<string, number>; watts: number; heat: Record<string, number>; /** Seconds and amps one after the other, for each supply, where a round is long enough for that to matter. */ steps: Record<string, Course>; /** While a small closed box is at its warmest: what is given in all, and what each part gives off. */ busiest: { watts: number; heat: Record<string, number> } } | null;
}

/** Which step runs now, for the page to show. */
export interface Step { at: SectionId; text: Msg; n: number; of: number }

/** The slow engines. The page runs them in workers; tests call them directly. */
export interface Tools {
  /** One of Build's five tests, with contacts and the strength solver where they are needed. */
  bodyTest: (design: Design, id: BodyTestId) => Promise<BodyReport>;
  circuitTest: (circuit: Circuit, id: CircuitTestId) => Promise<CircuitReport>;
  /** Runs the circuit with its code. */
  follow: (circuit: Circuit, seconds: number, how?: { /** As if the program never switched a pin off only for a moment, as it does to give a motor part of the power. */ full?: boolean; /** As if every step and wait of the program took this many times as long. */ slower?: number }) => Promise<Followed>;
  /** The volume of each part of the body in mm³, as Build's engine gives it. Left out for a part that cannot be built. */
  volumes: (design: Design) => Promise<Record<string, number>>;
  tell?: (step: Step) => void;
}
