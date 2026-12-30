import { memo } from "react";
import { words } from "@/lib/board/letters";

/** Light and shade shared by all drawings of parts, put on the page once. Light comes from the upper left. */
const stops = (list: [number, string, number?][]) => list.map(([at, colour, much]) => <stop key={at} offset={at} stopColor={colour} stopOpacity={much} />);
export const Shades = memo(function Shades() {
  const down = { x1: 0, y1: 0, x2: 0, y2: 1 };
  const across = { x1: 0, y1: 0, x2: 1, y2: 0 };
  const slant = { x1: 0, y1: 0, x2: 1, y2: 1 };
  return (
    <svg width={0} height={0} className="circuit-shades" aria-hidden="true">
      <defs>
        {/* Tinned metal, dull metal, copper and gold, each as a round bar lying flat. */}
        <linearGradient id="cs-metal" {...down}>{stops([[0, "#e9edef"], [0.25, "#ffffff"], [0.5, "#aab3b7"], [0.8, "#6d777b"], [1, "#a4adb1"]])}</linearGradient>
        <linearGradient id="cs-metal-side" {...across}>{stops([[0, "#e3e8ea"], [0.25, "#ffffff"], [0.5, "#aab3b7"], [0.8, "#6d777b"], [1, "#a4adb1"]])}</linearGradient>
        <linearGradient id="cs-sheet" {...slant}>{stops([[0, "#eef1f2"], [0.35, "#c3cacd"], [0.55, "#dfe4e6"], [1, "#8d979b"]])}</linearGradient>
        <linearGradient id="cs-iron" {...down}>{stops([[0, "#a9b1b4"], [0.3, "#c4cbce"], [1, "#5d676b"]])}</linearGradient>
        <linearGradient id="cs-copper" {...down}>{stops([[0, "#e9a56c"], [0.25, "#ffd0a2"], [0.55, "#c7743a"], [1, "#7c4019"]])}</linearGradient>
        <linearGradient id="cs-gold" {...slant}>{stops([[0, "#fff0b5"], [0.5, "#dcb14a"], [1, "#94701c"]])}</linearGradient>
        <linearGradient id="cs-black" {...down}>{stops([[0, "#454d51"], [0.12, "#2a3033"], [0.8, "#171b1d"], [1, "#0b0d0e"]])}</linearGradient>
        {/* Laid over a colour: a round tube, the same upright, a flat glossy face, a flat dull one and a ball. */}
        <linearGradient id="cs-tube" {...down}>{stops([[0, "#fff", 0.1], [0.2, "#fff", 0.62], [0.42, "#fff", 0.06], [0.6, "#000", 0.06], [1, "#000", 0.5]])}</linearGradient>
        <linearGradient id="cs-tube-up" {...across}>{stops([[0, "#000", 0.2], [0.22, "#fff", 0.55], [0.42, "#fff", 0.05], [0.65, "#000", 0.08], [1, "#000", 0.5]])}</linearGradient>
        <linearGradient id="cs-gloss" {...slant}>{stops([[0, "#fff", 0.34], [0.42, "#fff", 0.06], [0.44, "#fff", 0], [1, "#000", 0.26]])}</linearGradient>
        <linearGradient id="cs-dull" {...slant}>{stops([[0, "#fff", 0.16], [0.5, "#fff", 0], [1, "#000", 0.26]])}</linearGradient>
        <radialGradient id="cs-ball" cx={0.34} cy={0.28} r={0.85}>{stops([[0, "#fff", 0.8], [0.16, "#fff", 0.35], [0.45, "#fff", 0], [1, "#000", 0.5]])}</radialGradient>
        <radialGradient id="cs-dish" cx={0.62} cy={0.68} r={0.8}>{stops([[0, "#fff", 0.28], [0.5, "#fff", 0], [1, "#000", 0.5]])}</radialGradient>
        <linearGradient id="cs-screen" {...slant}>{stops([[0, "#fff", 0.2], [0.33, "#fff", 0.05], [0.34, "#fff", 0], [1, "#fff", 0]])}</linearGradient>
        <radialGradient id="cs-burnt">{stops([[0, "#050302", 0.95], [0.4, "#1a0f08", 0.75], [0.75, "#2a1a10", 0.3], [1, "#2a1a10", 0]])}</radialGradient>
        <pattern id="cs-mesh" width={3} height={3} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width={3} height={3} fill="#747e82" /><circle cx={1.5} cy={1.5} r={0.95} fill="#1c2224" /></pattern>
        <pattern id="cs-wound" width={2.6} height={8} patternUnits="userSpaceOnUse"><rect width={2.6} height={8} fill="#8a4a1e" /><rect x={0.3} width={1.7} height={8} fill="#dd8d50" /><rect x={0.6} width={0.6} height={8} fill="#ffcf9f" /></pattern>
        <pattern id="cs-ribs" width={3} height={3} patternUnits="userSpaceOnUse"><rect width={3} height={3} fill="#22282a" /><rect width={1.4} height={3} fill="#4a5357" /></pattern>
      </defs>
    </svg>
  );
});

type Over = "tube" | "tube-up" | "gloss" | "dull" | "ball" | "dish" | "none";
/** A block with its shadow, and light on it. x and y are its middle. */
export function Block({ x = 0, y = 0, w, h, r = 3, fill, over = "dull", lifts = 2, edge = "#00000066" }: { x?: number; y?: number; w: number; h: number; r?: number; fill: string; over?: Over; lifts?: number; edge?: string }) {
  const box = { x: x - w / 2, y: y - h / 2, width: w, height: h, rx: r };
  return <>{lifts > 0 && <rect {...box} x={box.x + lifts * 0.7} y={box.y + lifts} fill="#000" opacity={0.4} />}<rect {...box} fill={fill} stroke={edge} strokeWidth={0.8} />{over !== "none" && <rect {...box} fill={`url(#cs-${over})`} />}</>;
}
export function Disc({ x = 0, y = 0, r, fill, over = "ball", lifts = 2, edge = "#00000066" }: { x?: number; y?: number; r: number; fill: string; over?: Over; lifts?: number; edge?: string }) {
  return <>{lifts > 0 && <circle cx={x + lifts * 0.7} cy={y + lifts} r={r} fill="#000" opacity={0.4} />}<circle cx={x} cy={y} r={r} fill={fill} stroke={edge} strokeWidth={0.8} />{over !== "none" && <circle cx={x} cy={y} r={r} fill={`url(#cs-${over})`} />}</>;
}
/** A round wire of tinned copper. */
export const Lead = ({ d, thick = 3 }: { d: string; thick?: number }) => <><path d={d} stroke="#5f696d" strokeWidth={thick} fill="none" strokeLinejoin="round" /><path d={d} stroke="#c9d1d4" strokeWidth={thick * 0.62} fill="none" strokeLinejoin="round" /><path d={d} stroke="#fff" strokeWidth={thick * 0.2} fill="none" opacity={0.8} transform="translate(-0.4 -0.4)" /></>;
export const Legs = ({ from, to = 36 }: { from: number; to?: number }) => <Lead d={`M${-to} 0H${-from}M${from} 0H${to}`} />;
/** Legs that go down from the bottom, one for each pin in a row. Those that stand wider than the body are bent out to their place. */
export const Feet = ({ n, from, to = 36, half = 400 }: { n: number; from: number; to?: number; half?: number }) => <Lead d={Array.from({ length: n }, (_, k) => { const x = (k - (n - 1) / 2) * 24; const at = Math.max(-half, Math.min(half, x)); return at === x ? `M${x} ${to}V${from}` : `M${x} ${to}V${from + 7}L${at} ${from}V${from - 6}`; }).join("")} />;
/** Printing on a part, drawn with strokes: it is part of the picture, not something to read out. */
export const Print = ({ x = 0, y = 0, size = 6, fill = "#ffffffb0", children }: { x?: number; y?: number; size?: number; fill?: string; children: string }) => <path className="circuit-print" fill="none" stroke={fill} strokeWidth={size * 0.11} strokeLinecap="round" strokeLinejoin="round" d={words(children, [x, y - size * 0.36], size * 0.7).map((line) => `M${line.map(([a, b]) => `${a.toFixed(2)} ${b.toFixed(2)}`).join("L")}`).join("")} />;
/** A chip lying on a board: black, with little legs on two or four sides. */
export function Smd({ x, y, w, h, four = false }: { x: number; y: number; w: number; h: number; four?: boolean }) {
  const teeth = (long: number) => Array.from({ length: Math.max(2, Math.floor(long / 3)) }, (_, k, all = Math.max(2, Math.floor(long / 3))) => ((k + 0.5) / all - 0.5) * (long - 1.5));
  return (
    <>
      <path d={teeth(h).map((at) => `M${x - w / 2 - 2} ${y + at}H${x + w / 2 + 2}`).join("") + (four ? teeth(w).map((at) => `M${x + at} ${y - h / 2 - 2}V${y + h / 2 + 2}`).join("") : "")} stroke="#d5dcde" strokeWidth={1.2} />
      <Block x={x} y={y} w={w} h={h} r={0.8} fill="url(#cs-black)" lifts={0.8} />
      <circle cx={x - w / 2 + 2.4} cy={y - h / 2 + 2.4} r={0.9} fill="#778086" />
    </>
  );
}
/** Small brown and black bits that stand round a chip. */
export const Bits = ({ at }: { at: [number, number, boolean?][] }) => <>{at.map(([x, y, up], k) => { const [w, h] = up ? [3, 5.4] : [5.4, 3]; return <g key={k}><rect x={x - w / 2} y={y - h / 2} width={w} height={h} fill="#dfe4e5" /><rect x={x - w / 2 + (up ? 0 : 1.3)} y={y - h / 2 + (up ? 1.3 : 0)} width={up ? w : w - 2.6} height={up ? h - 2.6 : h} fill={k % 3 === 1 ? "#1c2022" : "#a58458"} /></g>; })}</>;
/** A circuit board: lacquer over faint copper tracks, with holes for screws. */
export function Pcb({ w, h, fill, r = 4, holes = w > 60 && h > 60, tracks = true }: { w: number; h: number; fill: string; r?: number; holes?: boolean; tracks?: boolean }) {
  const [a, b, m] = [w / 2, h / 2, Math.min(w, h)];
  return (
    <>
      <Block w={w} h={h} r={r} fill={fill} over="none" lifts={2.5} />
      {tracks && <path d={`M${-a + 5} ${-b * 0.35}h${w * 0.18}l${m * 0.12} ${m * 0.12}h${w * 0.2}M${a - 5} ${-b * 0.5}h${-w * 0.2}l${-m * 0.1} ${m * 0.1}M${-a + 5} ${b * 0.2}h${w * 0.12}l${m * 0.16} ${m * 0.16}h${w * 0.2}l${m * 0.08} ${m * 0.08}M${a - 5} ${b * 0.1}h${-w * 0.14}l${-m * 0.14} ${m * 0.14}V${b - 4}M${-a * 0.1} ${-b + 4}v${m * 0.18}l${m * 0.1} ${m * 0.1}`} stroke="#fff" strokeWidth={1.1} fill="none" opacity={0.13} />}
      <rect x={-a} y={-b} width={w} height={h} rx={r} fill="url(#cs-dull)" />
      {holes && [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => <g key={`${x}${y}`}><circle cx={x * (a - 6)} cy={y * (b - 6)} r={3.6} fill="url(#cs-gold)" /><circle cx={x * (a - 6)} cy={y * (b - 6)} r={2.1} fill="#0b1315" /></g>)}
    </>
  );
}
/** A row of pins at the bottom edge of a board. */
export function Header({ n, h }: { n: number; h: number }) {
  if (!n) return null;
  const wide = (n - 1) * 24 + 14;
  return <><Lead d={Array.from({ length: n }, (_, k) => `M${(k - (n - 1) / 2) * 24} ${h / 2 + 12}V${h / 2 - 2}`).join("")} /><Block y={h / 2 - 3} w={wide} h={7} r={1} fill="#1b2022" lifts={1} />{Array.from({ length: n }, (_, k) => <rect key={k} x={(k - (n - 1) / 2) * 24 - 1.7} y={h / 2 - 4.7} width={3.4} height={3.4} fill="url(#cs-gold)" />)}</>;
}
/** A socket for a USB cable, seen from above. */
export const UsbPort = ({ x = 0, y, w = 26, h = 18 }: { x?: number; y: number; w?: number; h?: number }) => <><Block x={x} y={y} w={w} h={h} r={2} fill="url(#cs-sheet)" over="none" /><path d={`M${x - w * 0.28} ${y - h * 0.15}h${w * 0.18}v${h * 0.3}h${-w * 0.18}M${x + w * 0.1} ${y - h * 0.15}h${w * 0.18}v${h * 0.3}h${-w * 0.18}`} stroke="#6d777b" strokeWidth={0.9} fill="none" /></>;
/** A push button for a finger tip: steel frame, round cap. */
export const Tact = ({ x, y, size = 10, cap = "#1d2224" }: { x: number; y: number; size?: number; cap?: string }) => <><Block x={x} y={y} w={size} h={size} r={1} fill="url(#cs-sheet)" over="none" lifts={1} /><Disc x={x} y={y} r={size * 0.27} fill={cap} lifts={0} /></>;
/** The cross in the head of a screw. */
export const Screw = ({ x, y, r = 4 }: { x: number; y: number; r?: number }) => <><Disc x={x} y={y} r={r} fill="#c3cacd" lifts={0.8} /><path d={`M${x - r * 0.55} ${y}h${r * 1.1}M${x} ${y - r * 0.55}v${r * 1.1}`} stroke="#3c4549" strokeWidth={r * 0.3} /></>;
