import type { PartDef } from "@/lib/circuit/catalog";
import { STEP, type Shape } from "@/lib/circuit/layout";
import type { CircuitPart } from "@/lib/circuit/types";
import type { Shown } from "@/lib/circuit/modules/device";
import { type Art, Glow, lampOf, REAL, Spin } from "./real";
import { ModuleArt } from "./screens";

/** What a drawing needs to know of a running part, rounded so it is only drawn again when it looks different. */
export interface Show {
  /** 0 to 1, or red, green and blue. */
  light: number;
  rgb?: [number, number, number];
  /** How fast it turns, from -8 to 8. */
  spin: number;
  angle: number;
  /** 0 to 1: how far a rod has moved. */
  out: number;
  on: boolean;
  blown: boolean;
  text: string;
  /** What its screen shows, or its lights. */
  shown?: Shown;
}
export const STILL: Show = { light: 0, spin: 0, angle: 0, out: 0, on: false, blown: false, text: "" };

const line = { fill: "none", stroke: "#dbe7e5", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const ends = (inner: number) => `M-36 0H${-inner}M${inner} 0H36`;
const zigzag = "M-36 0H-20l3-8 6 16 7-16 7 16 7-16 6 16 4-8H36";
const Arrow = ({ d }: { d: string }) => <path d={d} {...line} strokeWidth={1.5} />;
const triangle = <path d="M-9 -10L9 0L-9 10Z" {...line} />;
const Named = ({ children }: { children: string }) => <text y={5} textAnchor="middle" fontSize={15} fill="#dbe7e5">{children}</text>;
const supplySign = (cells: boolean) => <><path d="M60 -12H12V-8M60 12H12V8" {...line} />{cells ? <><path d="M0 -8H24" {...line} /><path d="M5 -3H19" {...line} strokeWidth={3.6} /><path d="M0 3H24" {...line} /><path d="M5 8H19" {...line} strokeWidth={3.6} /></> : <><circle cx={12} r={13} {...line} /><path d="M12 -9V-3M9 -6H15M9 6H15" {...line} /></>}</>;

/** Proper symbols. Everything without one of its own is a box with named pins, as on a real diagram. */
const SYMBOL: Record<string, Art> = {
  aa: () => supplySign(true), coin: () => supplySign(true), nine: () => supplySign(true), lithium: () => supplySign(true), usb: () => supplySign(false), bench: () => supplySign(false),
  resistor: () => <path d={zigzag} {...line} />,
  ldr: () => <><path d={zigzag} {...line} /><Arrow d="M-16 -28l8 9m0-5v5h-5M-4 -28l8 9m0-5v5h-5" /></>,
  ntc: () => <><path d={zigzag} {...line} /><path d="M-18 14h6L14 -14" {...line} /></>,
  knob: () => <><path d={zigzag.replace("M-36 0H-20", "M-24 36V0H-20").replace("H36", "H24V36")} {...line} /><Arrow d="M0 36V10m-5 6l5-6 5 6" /></>,
  cap: ({ part }) => <><path d={`${ends(4)}M-4 -13V13`} {...line} />{part.options.type === "can" ? <><path d="M9 -13Q0 0 9 13" {...line} /><path d="M-16 -14v8M-20 -10h8" {...line} strokeWidth={1.4} /></> : <path d="M4 -13V13" {...line} />}</>,
  coil: () => <path d="M-36 0H-20a5 5 0 0 1 10 0a5 5 0 0 1 10 0a5 5 0 0 1 10 0a5 5 0 0 1 10 0H36" {...line} />,
  solenoid: () => <><path d="M-36 0H-20a5 5 0 0 1 10 0a5 5 0 0 1 10 0a5 5 0 0 1 10 0a5 5 0 0 1 10 0H36" {...line} /><path d="M-20 -13H20M-20 -17H20" {...line} /></>,
  fuse: () => <><path d="M-36 0H36" {...line} /><rect x={-18} y={-7} width={36} height={14} {...line} /></>,
  polyfuse: () => <><path d="M-36 0H36" {...line} /><rect x={-18} y={-7} width={36} height={14} {...line} /><path d="M-22 13h6L16 -13" {...line} /></>,
  diode: () => <><path d={`${ends(9)}M9 -10V10`} {...line} />{triangle}</>,
  schottky: () => <><path d={`${ends(9)}M4 -6V-10H9V10H14V6`} {...line} />{triangle}</>,
  zener: () => <><path d={`${ends(9)}M5 -13L9 -10V10L13 13`} {...line} />{triangle}</>,
  led: ({ part, show }) => <><Glow colour={lampOf(part)} light={show.light} /><path d={`${ends(9)}M9 -10V10`} {...line} />{triangle}<Arrow d="M4 -13l7-8m-5 1l5-1-1 5M12 -11l7-8m-5 1l5-1-1 5" /></>,
  button: ({ show }) => <><path d={`${ends(14)}M-14 ${show.on ? -3 : -11}H14M0 ${show.on ? -3 : -11}v-9M-6 -20H6`} {...line} /><circle cx={-14} r={2.5} {...line} /><circle cx={14} r={2.5} {...line} /></>,
  switch: ({ show }) => <><path d={`${ends(14)}M-14 0L${show.on ? "14 0" : "12 -15"}`} {...line} /><circle cx={-14} r={2.5} {...line} /><circle cx={14} r={2.5} {...line} /></>,
  tilt: ({ show }) => <><path d={`${ends(14)}M-14 0L${show.on ? "14 0" : "12 -13"}`} {...line} /><circle r={19} {...line} strokeDasharray="3 4" /></>,
  motor: ({ show }) => <><path d={ends(18)} {...line} /><circle r={18} {...line} /><Spin show={show}><path d="M0 -15v5M0 15v-5" {...line} /></Spin><Named>M</Named></>,
  gearmotor: ({ show }) => <><path d={ends(18)} {...line} /><circle r={18} {...line} /><circle r={22} {...line} strokeDasharray="4 5" strokeWidth={2.4} /><Spin show={show}><path d="M0 -15v5M0 15v-5" {...line} /></Spin><Named>M</Named></>,
  buzzer: ({ show }) => <path d={`${ends(12)}M-12 8V-4A12 12 0 0 1 12 -4V8Z${show.on ? "M-6 -22a14 14 0 0 1 12 0M-10 -28a20 20 0 0 1 20 0" : ""}`} {...line} />,
  npn: () => <><circle r={20} {...line} strokeWidth={1.2} /><path d="M-36 0H-7M-7 -11V11M-7 -4L12 -15V-36M-7 4L12 15V36M5 14.5l7 .5-3-6" {...line} /></>,
  pnp: () => <><circle r={20} {...line} strokeWidth={1.2} /><path d="M-36 0H-7M-7 -11V11M-7 -4L12 -15V-36M-7 4L12 15V36M1 4.500l-7-.5 4 6" {...line} /></>,
  nmos: () => <><circle r={20} {...line} strokeWidth={1.2} /><path d="M-36 0H-10M-10 -11V11M-5 -13V-6M-5 -3V3M-5 6V13M-5 -10H12V-36M-5 10H12V36M12 10V0H-5M1 -3.500L-4 0l5 3.500" {...line} /></>,
  pmos: () => <><circle r={20} {...line} strokeWidth={1.2} /><path d="M-36 0H-10M-10 -11V11M-5 -13V-6M-5 -3V3M-5 6V13M-5 -10H12V-36M-5 10H12V36M12 10V0H-5M5 -3.500l5 3.500-5 3.500" {...line} /></>,
};
/** Your own motors use the symbol of what they are. */
const symbolOf = (def: PartDef) => SYMBOL[def.kind] ?? (def.moves && def.moves !== "warms" ? SYMBOL[def.look] : undefined);
const box: Art = ({ w, h, def }) => <><rect x={-w / 2} y={-h / 2} width={w} height={h} rx={2} {...line} />{def.kind === "relay" && <path d="M-36 -9h16v18h-16M-28 -9L-28 9" {...line} strokeWidth={1.2} />}</>;

export function PartArt({ part, def, shape, show, symbols }: { part: CircuitPart; def: PartDef; shape: Shape; show: Show; symbols: boolean }) {
  const size = { w: shape.w * STEP, h: shape.h * STEP };
  const Draw = symbols ? symbolOf(def) ?? box : REAL[def.look];
  // What a screen shows matters in a diagram as well.
  return <>{Draw({ part, def, ...size, show })}{symbols && show.shown && show.shown.is !== "files" && <g transform="scale(0.86)"><ModuleArt part={part} {...size} pins={def.pins(part).length} shown={show.shown} on={show.on} /></g>}</>;
}
/** Parts whose pins are named on the drawing, inside the body. */
export const marksInside = (def: PartDef, symbols: boolean) => def.look === "chip" || def.look === "board" || ["relay", "relayBoard", "shifter", "servos16"].includes(def.kind) || def.look === "servo" || (symbols && !symbolOf(def));
