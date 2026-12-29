import type { PartDef } from "@/lib/circuit/catalog";
import { STEP, type Shape } from "@/lib/circuit/layout";
import type { CircuitPart } from "@/lib/circuit/types";
import type { Shown } from "@/lib/circuit/modules/device";
import { bandsOf } from "@/lib/circuit/view";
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

export const LIGHTS: Record<string, string> = { red: "#ff4b3e", yellow: "#ffd23e", green: "#46e070", blue: "#4a8dff", white: "#f4f8ff" };
const LEAD = "#a9b4b8";
const line = { fill: "none", stroke: "#dbe7e5", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

type Art = (props: { part: CircuitPart; def: PartDef; w: number; h: number; show: Show }) => React.ReactNode;
const Glow = ({ colour, light, r = 30, y = 0 }: { colour: string; light: number; r?: number; y?: number }) => (light > 0.01 ? <circle cy={y} r={r} fill={colour} opacity={Math.min(0.55, 0.15 + light * 0.5)} className="circuit-glow" /> : null);
const Spin = ({ show, children }: { show: Show; children: React.ReactNode }) => <g className={show.spin ? `circuit-spin is-${Math.abs(show.spin)}${show.spin < 0 ? " is-back" : ""}` : undefined}>{children}</g>;
const Box = ({ w, h, fill, r = 4, edge = "#00000055" }: { w: number; h: number; fill: string; r?: number; edge?: string }) => <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={r} fill={fill} stroke={edge} />;
const Legs = ({ from, to = 36 }: { from: number; to?: number }) => <path d={`M${-to} 0H${-from}M${from} 0H${to}`} stroke={LEAD} strokeWidth={3} />;
const lampOf = (part: CircuitPart) => LIGHTS[part.options.colour] ?? LIGHTS.white;

const REAL: Record<PartDef["look"], Art> = {
  cells: ({ part, w, h }) => {
    const n = Number(part.options.cells) || 1;
    const wide = (w - 6) / n;
    return <><Box w={w} h={h} fill="#20292c" />{Array.from({ length: n }, (_, k) => <g key={k} transform={`translate(${-w / 2 + 3 + wide * k} 0)`}><rect x={1} y={-h / 2 + 6} width={wide - 2} height={h - 12} rx={3} fill="#c98a3a" /><rect x={1} y={-h / 2 + 14} width={wide - 2} height={h - 20} rx={2} fill="#262b2d" /><rect x={wide / 2 - 2} y={-h / 2 + 3} width={4} height={4} fill="#c7ced0" /></g>)}</>;
  },
  coin: () => <><path d="M18 -12H48M18 12H48" stroke={LEAD} strokeWidth={3} /><circle r={23} fill="#b9c2c6" stroke="#7d888c" strokeWidth={2} /><circle r={17} fill="none" stroke="#8e999d" /><path d="M-5 0H5M0 -5V5" stroke="#5a6468" strokeWidth={2} /></>,
  block: ({ w, h }) => <><Box w={w} h={h} fill="#2a3134" /><rect x={-w / 2} y={-h / 2} width={w * 0.36} height={h} rx={4} fill="#c98a3a" /><circle cx={w / 2 - 9} cy={-12} r={5} fill="#c7ced0" /><circle cx={w / 2 - 9} cy={12} r={6} fill="none" stroke="#c7ced0" strokeWidth={2.5} /></>,
  pouch: ({ w, h }) => <><Box w={w} h={h} fill="#c3c9cc" /><rect x={-w / 2 + 5} y={-h / 2 + 5} width={w - 22} height={h - 10} rx={3} fill="#dfe4e6" /><rect x={w / 2 - 14} y={-h / 2} width={14} height={h} rx={3} fill="#d9a22f" /></>,
  usb: ({ w, h }) => <><Box w={w} h={h} fill="#e7eceb" r={8} /><rect x={w / 2 - 34} y={-6} width={26} height={12} rx={2} fill="#3b4549" /><rect x={w / 2 - 31} y={-2} width={20} height={4} fill="#d9dfdf" /><path d="M-36 0H-14M-30 0l6-7h5M-26 0l6 7h5" stroke="#6f7c80" fill="none" strokeWidth={2} /></>,
  bench: ({ w, h, show }) => <><Box w={w} h={h} fill="#46545a" /><rect x={-w / 2 + 5} y={-h / 2 + 6} width={w - 32} height={h - 12} rx={3} fill="#0b1713" /><text x={-w / 2 + 9} y={5} fontSize={12} fill="#6ff0b0" className="circuit-digits">{show.text}</text><circle cx={w / 2 - 13} cy={-9} r={5} fill="#cfd6d8" /><circle cx={w / 2 - 13} cy={9} r={5} fill="#cfd6d8" /></>,
  resistor: ({ part }) => <><Legs from={18} /><rect x={-20} y={-8} width={40} height={16} rx={7} fill="#d8bf92" stroke="#00000044" />{bandsOf(part.values.ohms).map((colour, k) => <rect key={k} x={[-13, -7, -1, 10][k]} y={-8} width={3.6} height={16} fill={colour} />)}</>,
  knob: ({ part }) => <><path d="M-24 36V14M0 36V14M24 36V14" stroke={LEAD} strokeWidth={3} /><rect x={-30} y={-24} width={60} height={42} rx={5} fill="#2f66b0" stroke="#00000044" /><g transform={`translate(0 -4) rotate(${-135 + part.values.turn * 2.7})`}><circle r={17} fill="#e8edee" stroke="#8a969a" /><path d="M0 -3V-15" stroke="#26343a" strokeWidth={3.4} strokeLinecap="round" /></g></>,
  cap: ({ part, h }) => (part.options.type === "can"
    ? <><Legs from={14} /><rect x={-19} y={-h / 2 - 3} width={38} height={h + 6} rx={5} fill="#27508a" /><rect x={9} y={-h / 2 - 3} width={9} height={h + 6} fill="#dce5ea" /><path d="M11.5 0h4" stroke="#27508a" strokeWidth={2} /></>
    : <><Legs from={8} /><ellipse rx={15} ry={12} fill="#d98a35" stroke="#00000044" /></>),
  coil: () => <><Legs from={18} /><rect x={-19} y={-7} width={38} height={14} rx={3} fill="#3a4245" />{[-15, -10, -5, 0, 5, 10, 15].map((x) => <path key={x} d={`M${x} -9q4 9 0 18`} stroke="#d48a4c" strokeWidth={3} fill="none" />)}</>,
  fuse: ({ show }) => <><Legs from={18} /><rect x={-20} y={-8} width={40} height={16} rx={4} fill="#9fc4cf" opacity={0.35} stroke="#c7dde3" /><rect x={-22} y={-8} width={9} height={16} rx={2} fill="#b9c2c6" /><rect x={13} y={-8} width={9} height={16} rx={2} fill="#b9c2c6" /><path d={show.blown ? "M-13 0h7l2 4M13 0h-7l-2 -4" : "M-13 0q6 -6 13 0t13 0"} stroke={show.blown ? "#5a6468" : "#e9f3f5"} strokeWidth={1.8} fill="none" /></>,
  disc: ({ show }) => <><Legs from={8} /><rect x={-15} y={-14} width={30} height={26} rx={8} fill={show.blown ? "#e2552f" : "#e0ae2f"} stroke="#00000044" /><path d="M-7 4L7 -7" stroke="#6d4c10" strokeWidth={2} /></>,
  diode: ({ part }) => <><Legs from={16} /><rect x={-17} y={-8} width={34} height={16} rx={3} fill={part.kind === "zener" ? "#c2622f" : "#24292b"} stroke="#ffffff22" /><rect x={8} y={-8} width={5} height={16} fill={part.kind === "zener" ? "#24292b" : "#d6dcde"} /></>,
  led: ({ part, def, w, show }) => {
    const three = def.kind === "rgb";
    const top = Math.max(...(show.rgb ?? [0]));
    const colour = three ? (top > 0.01 ? `rgb(${show.rgb!.map((level) => Math.round((255 * level) / top)).join(" ")})` : "#e9eef0") : lampOf(part);
    return <><Glow colour={colour} light={three ? top : show.light} y={three ? -4 : 0} />{three ? <path d={`M${-w / 2 + 12} 36V8M-12 36V8M12 36V8M${w / 2 - 12} 36V8`} stroke={LEAD} strokeWidth={3} /> : <Legs from={12} />}<g transform={three ? "translate(0 -4)" : undefined}><circle r={15} fill={colour} opacity={0.4 + 0.6 * Math.min(1, (three ? top : show.light) * 1.6)} stroke={colour} strokeWidth={1.5} /><path d="M11 -10V10" stroke="#ffffff88" strokeWidth={2.5} /><circle cx={-5} cy={-5} r={3.4} fill="#fff" opacity={0.65} /></g></>;
  },
  to92: ({ def, w }) => <>{def.kind === "hall" ? <path d={`M${-w / 2 + 12} 36V10M0 36V10M${w / 2 - 12} 36V10`} stroke={LEAD} strokeWidth={3} /> : <path d="M12 -36V-12M-36 0H-14M12 36V12" stroke={LEAD} strokeWidth={3} />}<path d="M-16 -17H9A17 17 0 0 1 9 17H-16Z" fill="#262b2d" stroke="#ffffff2e" /></>,
  to220: ({ def, w }) => (["nmos", "pmos"].includes(def.kind)
    ? <><path d="M12 -36V-14M-36 0H-14M12 36V14" stroke={LEAD} strokeWidth={3} /><rect x={-20} y={-20} width={10} height={40} rx={2} fill="#b4bdc1" /><rect x={-13} y={-20} width={33} height={40} rx={2} fill="#262b2d" stroke="#ffffff2e" /></>
    : <><path d={`M${-w / 2 + 12} 36V14M0 36V14M${w / 2 - 12} 36V14`} stroke={LEAD} strokeWidth={3} /><rect x={-24} y={-26} width={48} height={16} rx={2} fill="#b4bdc1" /><circle cy={-19} r={3.5} fill="#10191b" /><rect x={-24} y={-13} width={48} height={30} rx={2} fill="#262b2d" stroke="#ffffff2e" /></>),
  button: ({ show }) => <><Legs from={20} /><Box w={42} h={42} fill="#3b464a" r={5} />{[[-15, -15], [15, -15], [-15, 15], [15, 15]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r={2.4} fill="#8a969a" />)}<circle r={12.5} fill={show.on ? "#35c9a9" : "#d9574a"} stroke="#00000066" strokeWidth={show.on ? 3 : 1.5} /></>,
  slide: ({ show }) => <><Legs from={20} /><Box w={44} h={24} fill="#4a565a" /><rect x={-16} y={-6} width={32} height={12} rx={3} fill="#161d1f" /><rect x={show.on ? 1 : -15} y={-10} width={14} height={20} rx={3} fill={show.on ? "#35c9a9" : "#cfd6d8"} /></>,
  relay: ({ w, h, show }) => <><Box w={w} h={h} fill="#2e6fc0" /><g transform="translate(8 0)"><path d={show.on ? "M22 0L2 -20" : "M22 0L2 20"} stroke="#eaf2ff" strokeWidth={2.6} /><circle cx={22} r={3} fill="#eaf2ff" /></g><path d="M-40 -12h14v24h-14" stroke={show.on ? "#7dffd9" : "#a8c8f0"} fill="none" strokeWidth={2} /></>,
  module: ({ part, def, w, h, show }) => (!(["distance", "boost", "buck"].includes(def.kind)) ? <ModuleArt part={part} w={w} h={h} shown={show.shown} on={show.on} /> : <><path d={`M${-w / 2 + 12} 36V20M0 36V20M${w / 2 - 12} 36V20`} stroke={LEAD} strokeWidth={3} /><Box w={w} h={h} fill={def.kind === "distance" ? "#23292b" : "#1f5f86"} />{def.kind === "distance" ? <><circle cx={-16} cy={-4} r={9} fill="#0c1112" stroke="#7a868a" /><circle cx={16} cy={-4} r={9} fill="#0c1112" stroke="#7a868a" /></> : <><rect x={-26} y={-17} width={22} height={22} rx={3} fill="#33393b" /><rect x={4} y={-15} width={16} height={12} fill="#14191b" /><circle cx={24} cy={8} r={5} fill="#c7ced0" /></>}<circle cx={w / 2 - 6} cy={-h / 2 + 6} r={2} fill={show.on ? "#6ff0b0" : "#ffffff33"} /></>),
  buzzer: ({ show }) => <><Legs from={20} /><circle r={21} fill="#24292b" stroke="#5a6468" strokeWidth={2} /><circle r={4.5} fill="#0a0d0e" stroke="#7a868a" />{show.on && <g className="circuit-sound" fill="none" stroke="#7dffd9" strokeWidth={2}><path d="M-9 -27a28 28 0 0 1 18 0" /><path d="M-13 -34a36 36 0 0 1 26 0" /></g>}</>,
  motor: ({ show }) => <><Legs from={22} /><circle r={23} fill="#b7c0c4" stroke="#7d888c" strokeWidth={2} /><Spin show={show}><circle r={13} fill="#e6ebec" stroke="#8a969a" /><path d="M0 -12V12" stroke="#d9574a" strokeWidth={4} /></Spin><circle r={3} fill="#3b464a" /></>,
  gearmotor: ({ show }) => <><Legs from={22} /><rect x={-25} y={-22} width={50} height={44} rx={7} fill="#e0b62f" stroke="#00000044" /><Spin show={show}><circle r={17} fill="#272d2f" /><path d="M-15 0H15M0 -15V15" stroke="#e0b62f" strokeWidth={4} /></Spin><circle r={4} fill="#f2f5f5" /></>,
  servo: ({ w, h, show }) => <><Box w={w} h={h} fill="#2766b8" /><g transform={`translate(16 0) rotate(${show.angle - 90})`}><rect x={-6} y={-36} width={12} height={42} rx={6} fill="#eef2f3" stroke="#8a969a" /><circle r={5} fill="#9aa6aa" /></g></>,
  solenoid: ({ show }) => <><Legs from={22} /><rect x={-24} y={-15} width={48} height={30} rx={2} fill="#8f9a9e" /><rect x={-16} y={-10} width={32} height={20} fill="#c77e43" /><rect x={show.on ? -14 : -2 - 12 * show.out} y={-4} width={44} height={8} rx={2} fill="#e6ebec" stroke="#5a6468" /></>,
  stepper: ({ w, h, show }) => <><path d={`M${-w / 2 + 12} 36V18M-12 36V18M12 36V18M${w / 2 - 12} 36V18`} stroke={LEAD} strokeWidth={3} /><Box w={56} h={h} fill="#262b2d" edge="#ffffff33" /><circle r={16} fill="#aeb8bc" /><g transform={`rotate(${show.angle})`}><circle r={8} fill="#e6ebec" /><path d="M0 0V-14" stroke="#d9574a" strokeWidth={3.4} /></g></>,
  threeleads: ({ show }) => <><path d="M-24 36V12M0 36V20M24 36V12" stroke={LEAD} strokeWidth={3} /><circle r={26} fill="#2f3a3e" stroke="#7d888c" strokeWidth={2} />{Array.from({ length: 9 }, (_, k) => <rect key={k} x={-3} y={-21} width={6} height={10} rx={1.5} fill="#d48a4c" transform={`rotate(${40 * k})`} />)}<Spin show={show}><circle r={24.5} fill="none" stroke="#c5ced1" strokeWidth={3} strokeDasharray="12 3.4" /><circle r={7} fill="#e6ebec" /><path d="M0 0V-7" stroke="#d9574a" strokeWidth={3} /></Spin></>,
  swinger: ({ show }) => <><Legs from={20} /><circle r={22} fill="#3a4245" stroke="#7d888c" strokeWidth={2} /><circle r={15} fill="none" stroke="#d48a4c" strokeWidth={5} /><g transform={`rotate(${show.angle})`}><rect x={-4} y={-30} width={8} height={34} rx={4} fill="#eef2f3" stroke="#8a969a" /><circle r={5} fill="#9aa6aa" /></g></>,
  rod: ({ show }) => <><Legs from={24} /><rect x={-26} y={-9} width={34} height={18} rx={3} fill="#30393d" stroke="#7d888c" /><rect x={-26} y={-20} width={20} height={12} rx={3} fill="#8f9a9e" /><rect x={6} y={-4} width={8 + 22 * show.out} height={8} rx={2} fill="#dfe6e8" stroke="#5a6468" /><circle cx={14 + 22 * show.out} r={5} fill="#aeb8bc" stroke="#5a6468" /></>,
  wire: ({ show }) => <><Legs from={24 - 5 * show.out} /><path d={`M${-(24 - 5 * show.out)} 0H${24 - 5 * show.out}`} stroke={show.out > 0.1 ? "#ffb27a" : "#cfd8da"} strokeWidth={2.5} /><circle cx={-(24 - 5 * show.out)} r={4} fill="#c9a24a" /><circle cx={24 - 5 * show.out} r={4} fill="#c9a24a" /></>,
  chip: ({ w, h }) => <><Box w={w} h={h} fill="#1b2123" edge="#ffffff33" /><path d={`M-7 ${-h / 2}a7 7 0 0 0 14 0`} fill="#0c1112" /></>,
  ldr: () => <><Legs from={15} /><circle r={16} fill="#e6dcc2" stroke="#9d9274" /><path d="M-9 -7H9V-2H-9V3H9V8H-9" fill="none" stroke="#b0522f" strokeWidth={2.2} /></>,
  bead: ({ def, show }) => <><Legs from={10} />{def.kind === "tilt" ? <><rect x={-14} y={-9} width={28} height={18} rx={4} fill="#c2a14c" /><circle cx={show.on ? 6 : -6} r={5} fill="#f0f4f5" /></> : <ellipse rx={12} ry={11} fill="#2b3134" stroke="#7a868a" />}</>,
  router: ({ w, h }) => <><path d={`M${-w / 2 + 12} ${-h / 2 + 14}L${-w / 2 + 4} ${-h / 2 - 16}M${w / 2 - 12} ${-h / 2 + 14}L${w / 2 - 4} ${-h / 2 - 16}`} stroke="#8d989c" strokeWidth={4} strokeLinecap="round" /><rect x={-w / 2} y={-h / 2 + 10} width={w} height={h - 10} rx={7} fill="#e4e8ea" stroke="#9aa5a9" /><path d="M-12 -2a17 17 0 0 1 24 0M-7 4a10 10 0 0 1 14 0" fill="none" stroke="#4a5a60" strokeWidth={2.5} /><circle cy={10} r={2.6} fill="#4a5a60" />{[-20, -10, 10, 20].map((x) => <circle key={x} cx={x} cy={h / 2 - 7} r={2} fill="#3fae6a" />)}</>,
  phone: ({ w, h }) => <><rect x={-w / 2 + 8} y={-h / 2} width={w - 16} height={h} rx={9} fill="#14191b" stroke="#7d888c" strokeWidth={1.5} /><rect x={-w / 2 + 13} y={-h / 2 + 8} width={w - 26} height={h - 22} rx={3} fill="#24505c" /><path d={`M${-w / 2 + 19} ${-h / 2 + 18}h${w - 40}M${-w / 2 + 19} ${-h / 2 + 27}h${w - 48}`} stroke="#cfe6ea" strokeWidth={3} strokeLinecap="round" /><circle cy={h / 2 - 7} r={3} fill="#7d888c" /></>,
  board: ({ def, w, h, show }) => <><Box w={w} h={h} fill={def.kind === "pico" ? "#1f7a4d" : def.kind === "uno" ? "#13707d" : "#23292c"} r={8} /><rect x={-16} y={-h / 2 - 5} width={32} height={20} rx={3} fill="#c2cbce" /><rect x={-22} y={-22} width={44} height={def.kind === "uno" ? 74 : 44} rx={3} fill="#14191b" stroke="#ffffff22" />{def.kind === "uno" && <g transform={`translate(0 ${-h / 2 + 34})`}><Glow colour="#ffb347" light={show.light} r={13} /><rect x={-4} y={-2.5} width={8} height={5} rx={1} fill="#ffb347" opacity={0.25 + 0.75 * show.light} /></g>}</>,
};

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
  return <>{Draw({ part, def, ...size, show })}{symbols && show.shown && show.shown.is !== "files" && <g transform="scale(0.86)"><ModuleArt part={part} {...size} shown={show.shown} on={show.on} /></g>}</>;
}
/** Parts whose pins are named on the drawing, inside the body. */
export const marksInside = (def: PartDef, symbols: boolean) => def.look === "chip" || def.look === "board" || ["relay", "relayBoard", "shifter", "servos16"].includes(def.kind) || def.look === "servo" || (symbols && !symbolOf(def));
