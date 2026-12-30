import { BOARDS, type PartDef } from "@/lib/circuit/catalog";
import type { CircuitPart } from "@/lib/circuit/types";
import { bandsOf } from "@/lib/circuit/view";
import type { Show } from "./art";
import { ModuleArt } from "./screens";
import { Bits, Block, Disc, Feet, Lead, Legs, Pcb, Print, Screw, Smd, Tact, UsbPort } from "./shades";

export type Art = (props: { part: CircuitPart; def: PartDef; w: number; h: number; show: Show }) => React.ReactNode;
export const LIGHTS: Record<string, string> = { red: "#ff4b3e", yellow: "#ffd23e", green: "#46e070", blue: "#4a8dff", white: "#f4f8ff" };
export const lampOf = (part: CircuitPart) => LIGHTS[part.options.colour] ?? LIGHTS.white;
export const Glow = ({ colour, light, r = 30, y = 0 }: { colour: string; light: number; r?: number; y?: number }) => (light > 0.01 ? <circle cy={y} r={r} fill={colour} opacity={Math.min(0.55, 0.15 + light * 0.5)} className="circuit-glow" /> : null);
export const Spin = ({ show, children }: { show: Show; children: React.ReactNode }) => <g className={show.spin ? `circuit-spin is-${Math.abs(show.spin)}${show.spin < 0 ? " is-back" : ""}` : undefined}>{children}</g>;

/** Tin can of a capacitor or a small motor seen from its end: a rolled rim round a flat face. */
const CanEnd = ({ r }: { r: number }) => <><Disc r={r} fill="#aab3b7" over="ball" /><circle r={r - 2.5} fill="url(#cs-sheet)" stroke="#6d777b" strokeWidth={0.7} /></>;
/** Teeth of a small toothed wheel. */
const cog = (r: number, n: number, deep: number) => `M${Array.from({ length: n * 4 }, (_, k) => { const at = (k / (n * 4)) * 2 * Math.PI; const out = k % 4 < 2 ? r : r - deep; return `${(out * Math.cos(at)).toFixed(2)} ${(out * Math.sin(at)).toFixed(2)}`; }).join("L")}Z`;

/** One round cell lying in its holder. */
const Cell = ({ x, w, h }: { x: number; w: number; h: number }) => {
  // It lies upright on the drawing, so the light falls across it.
  const top = -h / 2 + 8;
  const long = h - 14;
  return <g transform={`translate(${x} 0)`}><rect x={-w * 0.16} y={top - 3} width={w * 0.32} height={4} rx={1} fill="url(#cs-metal-side)" /><rect x={-w / 2} y={top} width={w} height={long} rx={2.4} fill="#1f2527" /><rect x={-w / 2} y={top} width={w} height={long * 0.27} rx={2.4} fill="#d58a35" /><path d={`M${-w / 2} ${top + long * 0.27}h${w}`} stroke="#f3d9ae" strokeWidth={0.8} /><path d={`M${-w * 0.14} ${top + long * 0.14}h${w * 0.28}M0 ${top + long * 0.14 - w * 0.14}v${w * 0.28}`} stroke="#4b2c08" strokeWidth={1.4} /><rect x={-w / 2} y={top} width={w} height={long} rx={2.4} fill="url(#cs-tube-up)" /></g>;
};

/** What is printed on a small capacitor: two digits, and how many zeros follow, in picofarads. */
const codeOf = (farads = 1e-7) => { const pico = Math.max(1, farads * 1e12); if (pico < 10) return String(Math.round(pico * 10) / 10); const zeros = Math.floor(Math.log10(pico) + 1e-9) - 1; const two = Math.round(pico / 10 ** zeros); return two > 99 ? `10${zeros + 1}` : `${two}${zeros}`; };
export const REAL: Record<PartDef["look"], Art> = {
  cells: ({ part, w, h }) => {
    const n = Number(part.options.cells) || 1;
    const wide = (w - 8) / n;
    return <><Block w={w} h={h} fill="#262d30" /><rect x={-w / 2 + 3} y={-h / 2 + 3} width={w - 6} height={h - 6} rx={2} fill="#0e1213" />{Array.from({ length: n }, (_, k) => <Cell key={k} x={-w / 2 + 4 + wide * (k + 0.5)} w={Math.min(wide - 1.5, 38)} h={h} />)}</>;
  },
  coin: () => <><Lead d="M18 -12H48M18 12H48" /><Block w={50} h={46} r={6} fill="#22282a" /><Disc r={21} fill="#c4cbce" over="none" /><circle r={21} fill="url(#cs-sheet)" /><circle r={17.5} fill="none" stroke="#7d888c" strokeWidth={0.8} /><circle r={16.8} fill="none" stroke="#fff" strokeWidth={0.6} opacity={0.7} /><Print y={-5} size={7} fill="#5a6468">+</Print><Print y={4} size={7} fill="#5a6468">CR2032</Print><Print y={11} size={5} fill="#5a6468">3 V</Print><path d="M-25 -7h12v14h-12" fill="url(#cs-metal)" stroke="#5f696d" strokeWidth={0.6} /></>,
  block: ({ w, h }) => <><Block w={w} h={h} fill="#23292c" over="gloss" /><path d={`M${-w / 2 + 3} ${-h / 2}H${-w / 2 + w * 0.36}V${h / 2}H${-w / 2 + 3}a3 3 0 0 1 -3 -3V${-h / 2 + 3}a3 3 0 0 1 3 -3`} fill="#d58a35" /><rect x={-w / 2} y={-h / 2} width={w} height={h} rx={3} fill="url(#cs-gloss)" /><Print x={-w / 2 + w * 0.18} y={5} size={13} fill="#3a2207">9V</Print><rect x={w / 2 - 17} y={-h / 2 + 3} width={16} height={h - 6} rx={2} fill="#151a1b" />
    <Disc x={w / 2 - 9} y={-12} r={5.4} fill="#d5dbdd" lifts={1} /><circle cx={w / 2 - 9} cy={-12} r={2.4} fill="#3c4549" /><path d={polygon(w / 2 - 9, 12, 6.6, 6)} fill="url(#cs-sheet)" stroke="#5f696d" strokeWidth={0.7} /><circle cx={w / 2 - 9} cy={12} r={3.6} fill="#14191b" /></>,
  pouch: ({ part, w, h }) => <><Block w={w} h={h} r={5} fill="#c9ced1" over="gloss" /><rect x={-w / 2 + 6} y={-h / 2 + 5} width={w - 28} height={h - 10} rx={3} fill="none" stroke="#8d979b" strokeWidth={0.8} opacity={0.7} /><Print x={-8} y={-3} size={7.5} fill="#465055">Li-Po</Print><Print x={-8} y={8} size={6.5} fill="#465055">{`${(3.7 * (Number(part.options.cells) || 1)).toFixed(1)} V`}</Print><rect x={w / 2 - 15} y={-h / 2} width={15} height={h} rx={3} fill="#dba52f" /><rect x={w / 2 - 15} y={-h / 2} width={15} height={h} rx={3} fill="url(#cs-gloss)" /><path d={`M${w / 2 - 8} -12h8`} stroke="#d13b2e" strokeWidth={3.4} /><path d={`M${w / 2 - 8} 12h8`} stroke="#15191b" strokeWidth={3.4} /></>,
  usb: ({ w, h }) => <><Block w={w} h={h} r={9} fill="#eef1f1" over="gloss" /><path d={`M${-w / 2} -9h-9M${-w / 2} 9h-9`} stroke="url(#cs-sheet)" strokeWidth={4.5} /><path d={`M${-w / 2} -9h-9M${-w / 2} 9h-9`} stroke="#c9d1d4" strokeWidth={4.5} /><Block x={w / 2 - 19} w={30} h={15} r={1.5} fill="url(#cs-sheet)" over="none" lifts={0} /><rect x={w / 2 - 31} y={-4.5} width={24} height={9} fill="#14191b" /><rect x={w / 2 - 31} y={-1} width={24} height={4} fill="#f2f5f5" /><path d={`M${w / 2 - 28} 0h3m2 0h3m2 0h3m2 0h3`} stroke="#d9a441" strokeWidth={1.6} /><path d="M-32 0H-10M-27 0l6-7h5M-23 0l6 7h5" stroke="#8d979b" fill="none" strokeWidth={1.6} /><circle cx={-33} r={2.6} fill="#8d979b" /></>,
  bench: ({ w, h, show }) => <><Block w={w} h={h} fill="#59686e" /><rect x={-w / 2 + 2} y={-h / 2 + 2} width={w - 4} height={4} rx={1.5} fill="#fff" opacity={0.12} /><rect x={-w / 2 + 5} y={-h / 2 + 7} width={w - 33} height={h - 14} rx={3} fill="#081410" stroke="#11191b" strokeWidth={1.6} /><text x={-w / 2 + 9} y={5} fontSize={12} fill="#6ff0b0" className="circuit-digits">{show.text}</text><rect x={-w / 2 + 5} y={-h / 2 + 7} width={w - 33} height={h - 14} rx={3} fill="url(#cs-screen)" />
    <Disc x={w / 2 - 13} y={-12} r={6.5} fill="#c8372b" /><Disc x={w / 2 - 13} y={-12} r={2.6} fill="#d9a441" lifts={0} /><Disc x={w / 2 - 13} y={12} r={6.5} fill="#22282a" /><Disc x={w / 2 - 13} y={12} r={2.6} fill="#d9a441" lifts={0} /></>,
  resistor: ({ part }) => {
    const body = "M-20 -5.5Q-20 -8.5 -16 -8.5Q-12 -8.5 -10 -6.4H10Q12 -8.5 16 -8.5Q20 -8.5 20 -5.5V5.5Q20 8.5 16 8.5Q12 8.5 10 6.4H-10Q-12 8.5 -16 8.5Q-20 8.5 -20 5.5Z";
    return <><Legs from={18} /><path d={body} fill="#000" opacity={0.4} transform="translate(1.4 2)" /><path d={body} fill="#dcc293" stroke="#00000055" strokeWidth={0.7} />{bandsOf(part.values.ohms).map((colour, k) => <rect key={k} x={[-16.5, -7.6, -1.6, 13.4][k]} y={k % 3 ? -6.3 : -8.4} width={3.4} height={k % 3 ? 12.6 : 16.8} fill={colour} />)}<path d={body} fill="url(#cs-tube)" /></>;
  },
  knob: ({ part }) => <><Feet n={3} from={12} /><Block y={-3} w={60} h={44} r={3} fill="#2c66b4" over="gloss" /><Disc y={-4} r={19.5} fill="#cfd6d8" over="ball" /><g transform={`translate(0 -4) rotate(${-135 + part.values.turn * 2.7})`}><path d={cog(15.5, 26, 1.4)} fill="#22282a" /><circle r={12.5} fill="#2f373a" /><path d="M0 -4V-13.5" stroke="#fff" strokeWidth={2.6} strokeLinecap="round" /></g><circle cy={-4} r={15.5} fill="url(#cs-ball)" opacity={0.55} /></>,
  cap: ({ part, h }) => (part.options.type === "can"
    ? <><Legs from={14} /><Block w={39} h={h + 7} r={5} fill="#1f3f78" over="none" /><rect x={8} y={-h / 2 - 3.5} width={9.5} height={h + 7} fill="#c8d5de" /><path d="M10.5 -8h4.5M10.5 0h4.5M10.5 8h4.5" stroke="#1f3f78" strokeWidth={2} /><Print x={-6} y={-1} size={6.5} fill="#dfe8ee">UF</Print><path d={`M-15 ${-h / 2 - 3.5}V${h / 2 + 3.5}`} stroke="#00000055" strokeWidth={1.6} /><rect x={-19.5} y={-h / 2 - 3.5} width={39} height={h + 7} rx={5} fill="url(#cs-tube)" /></>
    : <><Legs from={8} /><ellipse cx={1.5} cy={2} rx={15} ry={11.5} fill="#000" opacity={0.4} /><ellipse rx={15} ry={11.5} fill="#d98a35" stroke="#00000055" strokeWidth={0.7} /><ellipse rx={15} ry={11.5} fill="url(#cs-ball)" /><Print y={2.5} size={7} fill="#4a2a08">{codeOf(part.values.farads)}</Print></>),
  coil: () => <><Legs from={18} /><Block w={42} h={17} r={2.5} fill="#3a4245" /><rect x={-17} y={-9.5} width={34} height={19} rx={2} fill="url(#cs-wound)" /><rect x={-17} y={-9.5} width={34} height={19} rx={2} fill="url(#cs-tube)" /><Block x={-19} w={4} h={19} r={1} fill="#22282a" lifts={0} /><Block x={19} w={4} h={19} r={1} fill="#22282a" lifts={0} /></>,
  fuse: ({ show }) => <><Legs from={20} /><rect x={-20} y={-8} width={40} height={16} rx={3} fill="#cfe6ee" opacity={0.22} stroke="#dff0f5" strokeWidth={0.7} />{show.blown ? <><path d="M-13 0h6l2.5 3M13 0h-6l-2.5 -3" stroke="#7d888c" strokeWidth={1.3} fill="none" /><circle r={6.5} fill="#1a1412" opacity={0.65} /><circle cx={-3} cy={-2} r={3.5} fill="#0b0908" opacity={0.6} /></> : <path d="M-13 0q6 -3 13 0t13 0" stroke="url(#cs-metal)" strokeWidth={1.6} fill="none" />}<rect x={-20} y={-8} width={40} height={16} rx={3} fill="url(#cs-tube)" opacity={0.7} /><rect x={-24} y={-9} width={11} height={18} rx={1.5} fill="url(#cs-metal)" stroke="#5f696d" strokeWidth={0.6} /><rect x={13} y={-9} width={11} height={18} rx={1.5} fill="url(#cs-metal)" stroke="#5f696d" strokeWidth={0.6} /></>,
  disc: ({ show }) => <><Legs from={8} /><Block w={30} h={27} r={9} fill={show.blown ? "#e2552f" : "#e3b235"} over="ball" /><Print y={2.5} size={7} fill="#5a3d08">X050</Print></>,
  diode: ({ part }) => {
    const glass = part.kind === "zener";
    return <><Legs from={16} />{glass ? <><rect x={-15} y={-7} width={30} height={14} rx={6} fill="#d0693a" stroke="#00000055" strokeWidth={0.7} /><rect x={-5} y={-4} width={10} height={8} fill="#7a3415" /><rect x={8} y={-7} width={4} height={14} fill="#15191b" /><rect x={-15} y={-7} width={30} height={14} rx={6} fill="url(#cs-tube)" /></> : <><Block w={36} h={17} r={2} fill="#202527" over="none" /><rect x={9} y={-8.5} width={4.5} height={17} fill="#e3e7e8" /><rect x={-18} y={-8.5} width={36} height={17} rx={2} fill="url(#cs-tube)" opacity={0.75} /></>}</>;
  },
  led: ({ part, def, w, show }) => {
    const three = def.kind === "rgb";
    const top = Math.max(...(show.rgb ?? [0]));
    const colour = three ? (top > 0.01 ? `rgb(${show.rgb!.map((level) => Math.round((255 * level) / top)).join(" ")})` : "#e9eef0") : lampOf(part);
    const light = three ? top : show.light;
    return <><Glow colour={colour} light={light} y={three ? -4 : 0} />{three ? <Lead d={`M${-w / 2 + 12} 36V6L-6 0M-12 36V8L-2 0M12 36V8L2 0M${w / 2 - 12} 36V6L6 0`} thick={2.6} /> : <Legs from={10} />}
      <g transform={three ? "translate(0 -4)" : undefined}><path d="M12 -11.8A17 17 0 1 0 12 11.8Z" fill="#000" opacity={0.35} transform="translate(1.5 2.2)" /><path d="M12 -11.8A17 17 0 1 0 12 11.8Z" fill={colour} fillOpacity={0.5 + 0.3 * light} stroke={colour} strokeWidth={0.9} />
        {/* The little cup inside, with the wire over it. */}
        <path d="M-8 -5h7l3 5l-3 5h-7z" fill="url(#cs-sheet)" opacity={0.55} /><path d="M6 -4h3v8h-3z" fill="url(#cs-sheet)" opacity={0.55} /><path d="M-3 0q5 -6 10 -1" stroke="#fff" strokeWidth={0.7} fill="none" opacity={0.7} />
        <circle r={13} fill="none" stroke="#fff" strokeWidth={0.7} opacity={0.35} />{light > 0.01 && <circle cx={-2} r={5 + 7 * light} fill="#fff" opacity={0.35 + 0.6 * Math.min(1, light)} className="circuit-core" />}<path d="M12 -11.8A17 17 0 1 0 12 11.8Z" fill="url(#cs-ball)" /></g></>;
  },
  to92: ({ def }) => <>{def.kind === "hall" ? <Feet n={3} from={17} half={10} /> : <Lead d="M12 -36V-8M-36 0H-10M12 36V8" />}<path d="M-16 -17H9A17 17 0 0 1 9 17H-16Z" fill="#000" opacity={0.4} transform="translate(1.5 2.2)" /><path d="M-16 -17H9A17 17 0 0 1 9 17H-16Z" fill="url(#cs-black)" stroke="#ffffff30" strokeWidth={0.7} /><path d="M-16 -17H-12V17H-16Z" fill="#fff" opacity={0.12} /><Print x={3} y={2.5} size={6.5} fill="#aab3b7">{{ npn: "NPN", pnp: "PNP" }[def.kind as string] ?? "H"}</Print></>,
  to220: ({ def, w }) => {
    const sideways = ["nmos", "pmos"].includes(def.kind);
    const body = <><Block y={-19} w={50} h={18} r={1.5} fill="url(#cs-sheet)" over="none" /><circle cy={-20} r={4.2} fill="#10191b" stroke="#7d888c" strokeWidth={0.8} /><Block y={3} w={50} h={30} r={1.5} fill="url(#cs-black)" lifts={1.5} /><path d="M-24 -10h48" stroke="#fff" strokeWidth={0.8} opacity={0.25} /></>;
    return sideways
      ? <><Lead d="M12 -36V-14M-36 0H-14M12 36V14" /><Block x={-17} w={12} h={42} r={1.5} fill="url(#cs-sheet)" over="none" /><circle cx={-17} r={3} fill="#10191b" /><Block x={4} w={32} h={42} r={1.5} fill="url(#cs-black)" lifts={1.5} /><Print x={4} y={2.5} size={7} fill="#aab3b7">{def.kind === "nmos" ? "N-FET" : "P-FET"}</Print></>
      : <><Lead d={`M${-w / 2 + 12} 36V14M0 36V14M${w / 2 - 12} 36V14`} />{body}<Print y={6} size={7.5} fill="#aab3b7">{def.kind === "reg5" ? "5 V" : "3.3 V"}</Print></>;
  },
  button: ({ show }) => <><Legs from={20} /><Block w={42} h={42} r={2.5} fill="url(#cs-sheet)" over="none" /><rect x={-19} y={-19} width={38} height={38} rx={2} fill="#23292b" /><rect x={-19} y={-19} width={38} height={38} rx={2} fill="url(#cs-dull)" />{[[-15, -15], [15, -15], [-15, 15], [15, 15]].map(([x, y]) => <Disc key={`${x}${y}`} x={x} y={y} r={2.3} fill="#8a969a" lifts={0} />)}<circle r={14.5} fill="#0e1213" /><Disc r={show.on ? 12 : 13} fill={show.on ? "#2bb596" : "#d6503f"} over={show.on ? "dish" : "ball"} lifts={show.on ? 0 : 3} /></>,
  slide: ({ show }) => <><Legs from={20} /><Block w={46} h={25} r={2} fill="url(#cs-sheet)" over="none" /><rect x={-17} y={-6.5} width={34} height={13} rx={1.5} fill="#0b0f10" /><Block x={show.on ? 8 : -8} w={15} h={18} r={1.5} fill={show.on ? "#2bb596" : "#2f373a"} lifts={2} /><path d={`M${show.on ? 4 : -12} -7v14m4 -14v14m4 -14v14`} stroke="#00000070" strokeWidth={1.3} /><circle cx={-20} cy={-9} r={1.6} fill="#5f696d" /><circle cx={20} cy={9} r={1.6} fill="#5f696d" /></>,
  relay: ({ def, w, h, show }) => <>{def.kind === "relayBoard" && <Pcb w={w} h={h} fill="#1b5fae" />}<Block x={def.kind === "relayBoard" ? -4 : 0} w={def.kind === "relayBoard" ? w * 0.6 : w} h={def.kind === "relayBoard" ? h * 0.72 : h} r={2.5} fill="#2468bd" over="gloss" />{def.kind === "relayBoard" && <><Block x={w / 2 - 9} w={15} h={h - 10} r={1} fill="#2a8f58" />{[-24, 0, 24].map((y) => <Screw key={y} x={w / 2 - 9} y={y} r={4.5} />)}<circle cx={-w / 2 + 9} cy={h / 2 - 9} r={2.2} fill={show.on ? "#ff5a4c" : "#5a2420"} /></>}
    <g transform="translate(4 0)" opacity={0.85}><path d={show.on ? "M20 0L2 -14" : "M20 0L2 14"} stroke="#eaf2ff" strokeWidth={2} /><circle cx={20} r={2.4} fill="#eaf2ff" /><circle cx={0} cy={-15} r={2} fill="#a8c8f0" /><circle cx={0} cy={15} r={2} fill="#a8c8f0" /><path d="M-26 -10h12v20h-12M-22 -6h8M-22 -2h8M-22 2h8M-22 6h8" stroke={show.on ? "#7dffd9" : "#a8c8f0"} fill="none" strokeWidth={1.6} /></g></>,
  module: ({ part, def, w, h, show }) => {
    const pins = def.pins(part).length;
    if (!["distance", "boost", "buck"].includes(def.kind)) return <ModuleArt part={part} w={w} h={h} pins={pins} shown={show.shown} on={show.on} />;
    return <><Feet n={3} from={h / 2 - 2} />{def.kind === "distance"
      ? <><Block w={w} h={h} r={3} fill="#1c2123" />{[-17, 17].map((x) => <g key={x}><Block x={x} y={-3} w={26} h={30} r={3} fill="#272e31" lifts={1} /><Disc x={x} y={-4} r={9.5} fill={x < 0 ? "#20304a" : "#0a0e10"} lifts={0} /></g>)}</>
      : <><Pcb w={w} h={h} fill="#17558f" holes={false} /><Block x={-15} y={-3} w={24} h={24} r={3} fill="#4b5458" /><circle cx={-15} cy={-3} r={8.5} fill="url(#cs-wound)" /><circle cx={-15} cy={-3} r={3.5} fill="#3a4245" /><Smd x={12} y={-9} w={14} h={10} /><Disc x={24} y={8} r={6.5} fill="#c7ced0" /><path d="M19.5 11.5a6.5 6.5 0 0 0 9 0z" fill="#22282a" /><Bits at={[[4, 6], [10, 11, true], [28, -10, true]]} /></>}<circle cx={w / 2 - 6} cy={-h / 2 + 6} r={2} fill={show.on ? "#6ff0b0" : "#ffffff33"} /></>;
  },
  buzzer: ({ show }) => <><Legs from={20} /><Disc r={22} fill="#24292b" /><circle r={16.5} fill="none" stroke="#00000080" strokeWidth={1.2} /><circle r={15.5} fill="none" stroke="#ffffff22" strokeWidth={0.8} /><Disc r={5.5} fill="#070a0b" over="dish" lifts={0} /><Print x={-13} y={-6} size={9} fill="#c7ced0">+</Print>{show.on && <g className="circuit-sound" fill="none" stroke="#7dffd9" strokeWidth={2}><path d="M-9 -27a28 28 0 0 1 18 0" /><path d="M-13 -34a36 36 0 0 1 26 0" /></g>}</>,
  motor: ({ show }) => <><Legs from={22} /><path d="M-21 -7h-5v14h5M21 -7h5v14h-5" fill="#22282a" /><CanEnd r={23.5} />{[45, 225].map((turn) => <g key={turn} transform={`rotate(${turn})`}><Screw x={15} y={0} r={2.8} /></g>)}<Disc r={8} fill="#d9b04c" lifts={1} /><Spin show={show}><circle r={4.8} fill="url(#cs-sheet)" stroke="#4c5559" strokeWidth={0.7} /><path d="M-4.5 -1.8H4.5" stroke="#4c5559" strokeWidth={1.2} /><path d="M0 0V-11" stroke="#d9574a" strokeWidth={2.6} strokeLinecap="round" /></Spin></>,
  gearmotor: ({ show }) => <><Legs from={22} /><Block w={52} h={46} r={6} fill="#e8b92b" over="gloss" />{[[-21, -18], [21, -18], [-21, 18], [21, 18]].map(([x, y]) => <Screw key={`${x}${y}`} x={x} y={y} r={2.3} />)}<Spin show={show}><Disc r={18.5} fill="#1c2123" over="none" /><path d={cog(18.5, 30, 1.5)} fill="#1f2527" /><circle r={13.5} fill="#e3b235" />{[0, 60, 120, 180, 240, 300].map((turn) => <path key={turn} d="M-2.6 -12.5L-1.6 -5H1.6L2.6 -12.5Z" fill="#22282a" transform={`rotate(${turn})`} />)}</Spin><circle r={18.5} fill="url(#cs-ball)" opacity={0.35} /><Disc r={4.2} fill="#f2f5f5" lifts={0} /></>,
  servo: ({ w, h, show }) => <><path d={`M${-w / 2 + 6} ${-h / 2 + 4}h${w - 12}v${h - 8}h${-w + 12}z`} fill="#1d58a8" /><Block w={w} h={h - 18} r={2} fill="#1f5cb0" over="gloss" />{[-1, 1].map((side) => <circle key={side} cx={side * (w / 2 - 6)} cy={-h / 2 + 15} r={2.3} fill="#0b1315" />)}<Print x={-18} y={3} size={7} fill="#dbe8f7">SERVO</Print><Disc x={16} r={14} fill="#2465bd" over="ball" lifts={1} /><g transform={`translate(16 0) rotate(${show.angle - 90})`}><path d="M-6.5 0L-4 -33a4 4 0 0 1 8 0L6.5 0A6.5 6.5 0 0 1 -6.5 0Z" fill="#000" opacity={0.35} transform="translate(1.5 2.5)" /><path d="M-6.5 0L-4 -33a4 4 0 0 1 8 0L6.5 0A6.5 6.5 0 0 1 -6.5 0Z" fill="#f4f6f6" stroke="#8a969a" strokeWidth={0.7} />{[-31, -25, -19, -13].map((y) => <circle key={y} cy={y} r={1.2} fill="#59646a" />)}<Screw x={0} y={0} r={3.8} /></g></>,
  solenoid: ({ show }) => {
    const at = show.on ? -14 : -14 + 12 * (1 - show.out);
    return <><Legs from={22} /><Block w={50} h={32} r={1.5} fill="url(#cs-iron)" over="none" /><rect x={-18} y={-11.5} width={36} height={23} rx={1} fill="url(#cs-wound)" /><rect x={-18} y={-11.5} width={36} height={23} rx={1} fill="url(#cs-tube)" /><rect x={at} y={-5} width={46} height={10} rx={1.5} fill="url(#cs-metal)" stroke="#5f696d" strokeWidth={0.7} /><path d={`M${at + 40} -5v10`} stroke="#5f696d" strokeWidth={1.2} /></>;
  },
  stepper: ({ def, part, h, show }) => <><Feet n={def.pins(part).length} from={h / 2 - 1} half={18} /><Block w={56} h={h} r={6} fill="#23292b" /><path d={`M-28 ${-h / 2 + 8}h56M-28 ${h / 2 - 8}h56`} stroke="#ffffff20" strokeWidth={0.8} />{[[-22, -18], [22, -18], [-22, 18], [22, 18]].map(([x, y]) => <Screw key={`${x}${y}`} x={x} y={y} r={3} />)}<Disc r={16.5} fill="#b9c2c5" lifts={1} /><circle r={14.5} fill="url(#cs-sheet)" stroke="#7d888c" strokeWidth={0.6} /><g transform={`rotate(${show.angle})`}><path d="M-6 -2.5A6.5 6.5 0 1 0 6 -2.5Z" fill="url(#cs-sheet)" stroke="#4c5559" strokeWidth={0.8} /><path d="M0 0V-14" stroke="#d9574a" strokeWidth={2.6} strokeLinecap="round" /></g></>,
  threeleads: ({ show }) => <><Lead d="M-24 36V12M0 36V20M24 36V12" /><Disc r={27} fill="#2f3a3e" over="dull" />{Array.from({ length: 9 }, (_, k) => <g key={k} transform={`rotate(${40 * k})`}><path d="M-1.8 -9V-20M-5.5 -20.5h11" stroke="#8d979b" strokeWidth={2.6} /><rect x={-4.4} y={-19} width={8.8} height={9} rx={1.2} fill="url(#cs-wound)" transform="rotate(90 0 -14.5)" /></g>)}<Spin show={show}><circle r={25} fill="none" stroke="#dfe5e7" strokeWidth={4} /><circle r={25} fill="none" stroke="#8d979b" strokeWidth={2.5} strokeDasharray="9.5 1.7" /><Disc r={7.5} fill="#d5dbdd" lifts={0} /><circle r={2.6} fill="#4c5559" /><path d="M0 -4V-8" stroke="#d9574a" strokeWidth={3} /></Spin></>,
  swinger: ({ show }) => <><Legs from={20} /><Disc r={23} fill="#2b3235" over="dull" /><circle r={15} fill="none" stroke="#7a3d14" strokeWidth={9} /><circle r={15} fill="none" stroke="#dd8d50" strokeWidth={7.5} strokeDasharray="0.9 0.7" /><circle r={15} fill="none" stroke="#fff" strokeWidth={1} opacity={0.3} /><g transform={`rotate(${show.angle})`}><rect x={-4} y={-30} width={8} height={34} rx={4} fill="#000" opacity={0.35} transform="translate(1.5 2.5)" /><rect x={-4} y={-30} width={8} height={34} rx={4} fill="url(#cs-metal-side)" stroke="#6d777b" strokeWidth={0.7} /><Disc r={5} fill="#d9b04c" lifts={0} /></g></>,
  rod: ({ show }) => <><Legs from={24} /><Block x={-9} w={36} h={19} r={2} fill="#30393d" /><rect x={-27} y={-9.5} width={36} height={19} rx={2} fill="url(#cs-tube)" opacity={0.6} /><Block x={-17} y={-14} w={21} h={13} r={2.5} fill="#8f9a9e" /><rect x={-27.5} y={-20.5} width={21} height={13} rx={2.5} fill="url(#cs-tube)" /><rect x={7} y={-4} width={8 + 22 * show.out} height={8} fill="url(#cs-metal)" stroke="#5f696d" strokeWidth={0.6} /><Disc x={15 + 22 * show.out} r={5.5} fill="#c3cacd" lifts={1} /><circle cx={15 + 22 * show.out} r={2} fill="#22282a" /></>,
  wire: ({ show }) => <><Legs from={24 - 5 * show.out} /><path d={`M${-(24 - 5 * show.out)} 0H${24 - 5 * show.out}`} stroke={show.out > 0.1 ? "#ffb27a" : "#cfd8da"} strokeWidth={2.2} />{[-1, 1].map((side) => <Block key={side} x={side * (24 - 5 * show.out)} w={8} h={8} r={2} fill="url(#cs-gold)" over="none" lifts={1} />)}</>,
  chip: ({ part, def, w, h }) => {
    const rows = Math.round(h / 24);
    const name = CHIP_NAMES[part.kind];
    return <>{Array.from({ length: rows }, (_, k) => { const y = (1 - rows + 2 * k) * 12; return <g key={k}><rect x={-w / 2 - 3} y={y - 4} width={6} height={8} fill="url(#cs-metal)" /><rect x={w / 2 - 3} y={y - 4} width={6} height={8} fill="url(#cs-metal)" /></g>; })}<Block w={w} h={h} r={2} fill="url(#cs-black)" lifts={3} /><rect x={-w / 2 + 3} y={-h / 2 + 2.5} width={w - 6} height={h - 5} rx={1.5} fill="#ffffff0b" stroke="#ffffff14" strokeWidth={0.7} /><path d={`M-7 ${-h / 2}a7 7 0 0 0 14 0`} fill="#0a0d0e" stroke="#ffffff18" strokeWidth={0.7} /><circle cx={-w / 2 + 8} cy={-h / 2 + 7} r={2} fill="#0a0d0e" stroke="#ffffff22" strokeWidth={0.5} />{name && h >= 70 && <g transform="rotate(-90)"><Print y={2.5} size={7} fill="#8f9a9e">{name}</Print></g>}{def.group === "drive" && <rect x={-9} y={-9} width={18} height={18} rx={1} fill="#ffffff10" />}</>;
  },
  ldr: () => <><Legs from={15} /><Disc r={17} fill="#e9dfc4" over="dull" /><path d="M-10 -8.5H8.5V-4.3H-8.5V0H8.5V4.3H-8.5V8.5H10" fill="none" stroke="#b4431f" strokeWidth={2.3} strokeLinejoin="round" /><path d="M-13.5 -5V5M13.5 -5V5" stroke="#d5dcde" strokeWidth={2.6} /><circle r={17} fill="url(#cs-screen)" /></>,
  bead: ({ def, show }) => <><Legs from={10} />{def.kind === "tilt" ? <><Block w={30} h={19} r={4} fill="url(#cs-gold)" over="tube" /><circle cx={show.on ? 6 : -6} r={5} fill="#f4f7f8" /><circle cx={show.on ? 6 : -6} r={5} fill="url(#cs-ball)" /></> : <><ellipse cx={1.5} cy={2} rx={12.5} ry={11.5} fill="#000" opacity={0.4} /><ellipse rx={12.5} ry={11.5} fill="#1c2224" /><ellipse rx={12.5} ry={11.5} fill="url(#cs-ball)" opacity={0.8} /></>}</>,
  router: ({ w, h }) => <>{[-1, 1].map((side) => <g key={side}><path d={`M${side * (w / 2 - 12)} ${-h / 2 + 14}L${side * (w / 2 - 4)} ${-h / 2 - 18}`} stroke="#14191b" strokeWidth={6} strokeLinecap="round" /><path d={`M${side * (w / 2 - 12) - 1} ${-h / 2 + 12}L${side * (w / 2 - 4) - 1} ${-h / 2 - 18}`} stroke="#5f696d" strokeWidth={1.4} strokeLinecap="round" /></g>)}<Block y={5} w={w} h={h - 10} r={7} fill="#eef1f2" over="gloss" /><path d={`M${-w / 2 + 8} ${h / 2 - 15}h${w - 16}`} stroke="#00000022" strokeWidth={1} /><path d="M-12 -2a17 17 0 0 1 24 0M-7 4a10 10 0 0 1 14 0" fill="none" stroke="#59666b" strokeWidth={2.5} strokeLinecap="round" /><circle cy={10} r={2.6} fill="#59666b" />{[-20, -10, 10, 20].map((x) => <g key={x}><circle cx={x} cy={h / 2 - 7} r={4} fill="#46e070" opacity={0.3} /><circle cx={x} cy={h / 2 - 7} r={1.8} fill="#46e070" /></g>)}</>,
  phone: ({ w, h }) => <><Block w={w - 16} h={h} r={9} fill="#101415" over="none" /><rect x={-w / 2 + 8} y={-h / 2} width={w - 16} height={h} rx={9} fill="none" stroke="url(#cs-sheet)" strokeWidth={1.8} /><rect x={-w / 2 + 11} y={-h / 2 + 3.5} width={w - 22} height={h - 7} rx={6} fill="#1d4d5c" /><path d={`M${-w / 2 + 18} ${-h / 2 + 20}h${w - 40}M${-w / 2 + 18} ${-h / 2 + 29}h${w - 48}`} stroke="#cfe6ea" strokeWidth={3} strokeLinecap="round" /><rect x={-w / 2 + 18} y={-h / 2 + 38} width={w - 36} height={14} rx={3} fill="#35c9a9" /><circle cy={-h / 2 + 8} r={1.8} fill="#070a0b" /><rect x={-w / 2 + 11} y={-h / 2 + 3.5} width={w - 22} height={h - 7} rx={6} fill="url(#cs-screen)" /></>,
  board: ({ def, w, h, show }) => {
    const { left, pins } = BOARDS[def.kind] ?? { left: 0, pins: [] };
    const high = h / 24;
    const pads = [...Array.from({ length: left }, (_, k) => [-1, k] as const), ...Array.from({ length: pins.length - left }, (_, k) => [1, k] as const)];
    const colour = def.kind === "pico" ? "#1b7145" : def.kind === "uno" ? "#0c6b78" : "#1a1f22";
    return (
      <>
        <Pcb w={w} h={h} fill={colour} r={def.kind === "uno" ? 5 : 7} holes={def.kind !== "uno"} />
        {def.kind === "uno" && [-1, 1].map((side) => { const n = side < 0 ? left : pins.length - left; return <Block key={side} x={side * (w / 2 - 6)} y={(n - high) * 12} w={12} h={n * 24 - 3} r={1} fill="#14181a" lifts={2} />; })}
        {pads.map(([side, k]) => { const y = (1 - high + 2 * k) * 12; return <g key={`${side}${k}`}><circle cx={side * (w / 2 - (def.kind === "uno" ? 5 : 1))} cy={y} r={3.6} fill="url(#cs-gold)" /><circle cx={side * (w / 2 - (def.kind === "uno" ? 5 : 1))} cy={y} r={1.7} fill="#0b1315" /></g>; })}
        {def.kind === "uno" ? <Uno h={h} light={show.light} /> : def.kind === "pico" ? <Pico h={h} light={show.light} /> : <Esp h={h} light={show.light} />}
      </>
    );
  },
};

const polygon = (x: number, y: number, r: number, n: number) => `M${Array.from({ length: n }, (_, k) => `${(x + r * Math.cos((2 * Math.PI * k) / n)).toFixed(2)} ${(y + r * Math.sin((2 * Math.PI * k) / n)).toFixed(2)}`).join("L")}Z`;
const CHIP_NAMES: Record<string, string> = { timer: "555", opamp: "OP-AMP", compare: "COMP", gate: "LOGIC", levels: "LEVEL", levelsFast: "LEVEL" };
/** The light on the board that a program can switch, and one that says it has power. */
const Lamp = ({ x, y, light, colour = "#ffb347" }: { x: number; y: number; light: number; colour?: string }) => <g transform={`translate(${x} ${y})`}><Glow colour={colour} light={light} r={13} /><rect x={-4} y={-2.5} width={8} height={5} rx={0.8} fill="#dfe4e5" /><rect x={-2.6} y={-2.5} width={5.2} height={5} fill={colour} opacity={0.3 + 0.7 * light} /></g>;

function Uno({ h, light }: { h: number; light: number }) {
  const top = -h / 2;
  return (
    <>
      <UsbPort x={-18} y={top + 14} w={40} h={44} /><Block x={30} y={top + 14} w={30} h={42} r={2} fill="#15191b" /><rect x={15} y={top - 4} width={30} height={8} rx={2} fill="#2b3235" />
      <Disc x={-26} y={top + 58} r={9} fill="#c9d0d2" lifts={2} /><path d={`M-33 ${top + 63}a9 9 0 0 0 14 0z`} fill="#1c2224" /><Disc x={-4} y={top + 58} r={9} fill="#c9d0d2" lifts={2} /><path d={`M-11 ${top + 63}a9 9 0 0 0 14 0z`} fill="#1c2224" />
      <Tact x={28} y={top + 58} size={16} cap="#c8372b" />
      <Block x={-24} y={top + 86} w={22} h={9} r={4.5} fill="url(#cs-sheet)" over="none" lifts={1} /><Smd x={14} y={top + 90} w={16} h={16} four />
      <Lamp x={34} y={top + 80} light={light} /><Lamp x={34} y={top + 92} light={0.7} colour="#46e070" /><Print x={22} y={top + 113} size={6} fill="#ffffffb8">L · ON</Print>
      {/* The long chip in its socket. */}
      {Array.from({ length: 14 }, (_, k) => <path key={k} d={`M-19 ${top + 134 + k * 12}h38`} stroke="#c3cacd" strokeWidth={3.6} />)}
      <Block y={top + 212} w={31} h={172} r={2} fill="url(#cs-black)" lifts={3} /><path d={`M-5 ${top + 126}a5 5 0 0 0 10 0`} fill="#070a0b" /><circle cx={-10} cy={top + 134} r={1.8} fill="#070a0b" /><g transform={`translate(0 ${top + 212}) rotate(90)`}><Print y={2.5} size={8} fill="#8f9a9e">ATMEGA328P</Print></g>
      <Bits at={[[-34, top + 108], [-34, top + 116], [34, top + 122, true], [34, top + 134, true], [-34, top + 140, true], [34, top + 176, true]]} />
      <Print y={h / 2 - 26} size={13} fill="#ffffffd0">UNO</Print>
    </>
  );
}
function Pico({ h, light }: { h: number; light: number }) {
  const top = -h / 2;
  return (
    <>
      <UsbPort y={top + 6} w={34} h={28} /><Lamp x={-26} y={top + 34} light={light} colour="#7dff8f" />
      <Block x={18} y={top + 62} w={20} h={24} r={2} fill="url(#cs-sheet)" over="none" lifts={1} /><Block x={18} y={top + 62} w={11} h={14} r={1.5} fill="#f4f6f6" lifts={1} /><Print x={18} y={top + 84} size={5.5} fill="#ffffffb8">BOOTSEL</Print>
      <Smd x={-16} y={top + 88} w={14} h={18} /><Smd x={0} y={top + 178} w={46} h={46} four /><Print y={top + 176} size={7} fill="#9aa5a9">RP2040</Print><circle cx={0} cy={top + 188} r={3} fill="none" stroke="#9aa5a9" strokeWidth={0.7} />
      <Block y={top + 236} w={20} h={11} r={2} fill="url(#cs-sheet)" over="none" lifts={1} /><Smd x={-4} y={top + 126} w={16} h={12} />
      <Bits at={[[-32, top + 130], [-32, top + 140], [30, top + 128, true], [34, top + 150, true], [-34, top + 178, true], [34, top + 184, true], [-20, top + 214], [20, top + 216], [30, top + 226, true], [-30, top + 232, true]]} />
      <Print y={top + 300} size={13} fill="#ffffffd0">Pico</Print><path d={`M-10 ${h / 2 - 8}v-9M0 ${h / 2 - 8}v-9M10 ${h / 2 - 8}v-9`} stroke="url(#cs-gold)" strokeWidth={1} /><circle cx={-10} cy={h / 2 - 18} r={2.6} fill="#dcb14a" /><circle cy={h / 2 - 18} r={2.6} fill="#dcb14a" /><circle cx={10} cy={h / 2 - 18} r={2.6} fill="#dcb14a" />
    </>
  );
}
function Esp({ h, light }: { h: number; light: number }) {
  const top = -h / 2;
  return (
    <>
      <rect x={-37} y={top + 8} width={74} height={112} fill="#0d1112" /><path d={`M-30 ${top + 30}V${top + 14}H-20V${top + 28}H-10V${top + 14}H0V${top + 28}H10V${top + 14}H20V${top + 28}H30V${top + 14}`} fill="none" stroke="#c9a24a" strokeWidth={2.4} />
      <Block y={top + 76} w={66} h={80} r={2} fill="url(#cs-sheet)" over="none" lifts={2} /><rect x={-30} y={top + 39} width={60} height={74} rx={1.5} fill="none" stroke="#fff" strokeWidth={0.7} opacity={0.7} /><Print y={top + 74} size={9} fill="#59646a">ESP32</Print><Print y={top + 85} size={5.5} fill="#59646a">Wi-Fi + Bluetooth</Print>
      <Block x={-20} y={top + 150} w={22} h={18} r={1} fill="url(#cs-black)" lifts={1} /><rect x={-31} y={top + 141} width={22} height={5} fill="url(#cs-metal)" /><Smd x={16} y={top + 152} w={20} h={20} four />
      <Bits at={[[-30, top + 176], [-18, top + 176], [30, top + 178, true], [22, top + 180, true], [-32, top + 192, true]]} />
      <Lamp x={-24} y={top + 214} light={light} colour="#4a8dff" /><Lamp x={24} y={top + 214} light={0.7} colour="#ff4b3e" />
      <Tact x={-28} y={h / 2 - 22} size={15} /><Tact x={28} y={h / 2 - 22} size={15} /><Print x={-28} y={h / 2 - 36} size={6}>EN</Print><Print x={28} y={h / 2 - 36} size={6}>BOOT</Print><UsbPort y={h / 2 - 8} w={28} h={26} />
    </>
  );
}
