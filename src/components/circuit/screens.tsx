"use client";

import type { Shown } from "@/lib/circuit/modules/device";
import type { CircuitPart } from "@/lib/circuit/types";
import { useT } from "../LocaleProvider";
import { Bits, Block, Disc, Feet, Header, Pcb, Print, Smd, Tact } from "./shades";

type Dots = Extract<Shown, { is: "dots" | "colours" }>;
const made = new WeakMap<object, string>();
/** A picture of the dots on a screen. Each is only made once. */
function picture(shown: Dots, on: [number, number, number], off: [number, number, number]): string {
  const key = shown.data;
  const known = made.get(key);
  if (known) return known;
  if (typeof document === "undefined") return "";
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [shown.w, shown.h];
  const paper = canvas.getContext("2d");
  if (!paper) return "";
  const image = paper.createImageData(shown.w, shown.h);
  for (let k = 0; k < shown.w * shown.h; k += 1) {
    const colour = shown.is === "colours" ? shown.data.subarray(k * 3, k * 3 + 3) : shown.data[k] ? on : off;
    image.data.set(colour, k * 4);
    image.data[k * 4 + 3] = 255;
  }
  paper.putImageData(image, 0, 0);
  const url = canvas.toDataURL();
  made.set(key, url);
  return url;
}
const Picture = ({ shown, x, y, w, h, on = [150, 220, 255], off = [4, 8, 12] }: { shown: Dots; x: number; y: number; w: number; h: number; on?: [number, number, number]; off?: [number, number, number] }) =>
  <image href={picture(shown, on, off)} x={x} y={y} width={w} height={h} preserveAspectRatio="none" style={{ imageRendering: "pixelated" }} />;

/** Letters of a screen, each in its own place, with the signs a program drew itself. */
function Letters({ shown, w, h }: { shown: Extract<Shown, { is: "text" }>; w: number; h: number }) {
  const cols = Math.max(1, ...shown.rows.map((row) => row.length));
  const [cw, ch] = [w / cols, h / shown.rows.length];
  return <>{shown.rows.map((row, y) => [...row].map((letter, x) => {
    const at = [-w / 2 + x * cw, -h / 2 + y * ch] as const;
    const own = letter.charCodeAt(0) - 0xe000;
    if (own >= 0 && own < 8) return <g key={`${x} ${y}`}>{Array.from({ length: 40 }, (_, k) => ((shown.glyphs[own * 8 + Math.floor(k / 5)] >> (4 - (k % 5))) & 1 ? <rect key={k} x={at[0] + cw * (0.1 + 0.16 * (k % 5))} y={at[1] + ch * (0.08 + 0.105 * Math.floor(k / 5))} width={cw * 0.15} height={ch * 0.095} fill="#eef6ff" /> : null))}</g>;
    return letter === " " ? null : <text key={`${x} ${y}`} x={at[0] + cw / 2} y={at[1] + ch * 0.76} textAnchor="middle" fontSize={Math.min(cw * 1.55, ch * 0.86)} fill="#eef6ff" className="circuit-digits">{letter}</text>;
  }))}</>;
}

/** Middles of the lights of a strip, in a row, a ring or a square. */
function lamps(count: number, shape: string, w: number, h: number): { at: [number, number][]; r: number } {
  if (shape === "ring") { const r = Math.min(w, h) / 2 - 7; return { at: Array.from({ length: count }, (_, k) => [r * Math.sin((2 * Math.PI * k) / count), -r * Math.cos((2 * Math.PI * k) / count)]), r: Math.min(6, (Math.PI * r) / count * 0.85) }; }
  // A long strip is folded, so that every light can be seen.
  const across = shape === "square" ? Math.ceil(Math.sqrt(count)) : Math.min(count, count > 30 ? 30 : count);
  const down = Math.ceil(count / across);
  const step = Math.min((w - 8) / across, (h - 8) / down);
  return { at: Array.from({ length: count }, (_, k) => [((k % across) - (across - 1) / 2) * step, (Math.floor(k / across) - (down - 1) / 2) * step]), r: step * 0.4 };
}

/** Glass over a screen, which mirrors a little. */
const Glass = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => <rect x={x} y={y} width={w} height={h} fill="url(#cs-screen)" />;

/** The drawing of one module, with what it shows. */
export function ModuleArt({ part, w, h, pins, shown, on }: { part: CircuitPart; w: number; h: number; pins: number; shown: Shown | undefined; on: boolean }) {
  const legs = <Header n={pins} h={h} />;
  const power = <><rect x={w / 2 - 10} y={-h / 2 + 5} width={5} height={3} rx={0.6} fill={on ? "#6dff97" : "#33463a"} />{on && <circle cx={w / 2 - 7.5} cy={-h / 2 + 6.5} r={5} fill="#46e070" opacity={0.3} />}</>;
  switch (part.kind) {
    case "oled": {
      const high = part.options.rows === "32" ? 34 : 68;
      const at = { x: -w / 2 + 6, y: -high / 2 - 8, w: w - 12, h: high };
      return <><Pcb w={w} h={h} fill="#173d86" tracks={false} />{legs}<Block x={0} y={at.y + at.h / 2} w={at.w} h={at.h + 4} r={1} fill="#0a0e11" lifts={1.5} />{shown?.is === "dots" && shown.lit && <Picture shown={shown} x={at.x + 2} y={at.y + 2} w={at.w - 4} h={at.h - 4} />}<Glass {...at} /></>;
    }
    case "lcd": case "lcdWires": {
      const text = shown?.is === "text" ? shown : undefined;
      const lines = part.options.size === "20 × 4" ? 4 : 2;
      const [a, b] = [Math.min(w - 20, lines === 4 ? 232 : 212), Math.min(h - 22, lines === 4 ? 92 : 46)];
      return <><Pcb w={w} h={h} fill="#16653a" holes tracks={false} />{legs}<Block w={a + 14} h={b + 12} r={2} fill="#1d2123" lifts={2.5} /><rect x={-a / 2 - 7} y={-b / 2 - 6} width={a + 14} height={2} fill="#fff" opacity={0.18} /><rect x={-a / 2 - 2} y={-b / 2 - 2} width={a + 4} height={b + 4} fill={text?.lit ? "#2456d8" : "#1b2a4a"} />{text && <g opacity={text.lit ? 1 : 0.45}><Letters shown={text} w={a} h={b} /></g>}<Glass x={-a / 2 - 2} y={-b / 2 - 2} w={a + 4} h={b + 4} /></>;
    }
    case "tft": return <><Pcb w={w} h={h} fill="#9c241d" holes tracks={false} />{legs}<Block y={-5} w={w - 20} h={h - 28} r={2} fill="#101417" lifts={2} />{shown?.is === "colours" && shown.lit && <Picture shown={shown} x={-(h - 34) * 0.375} y={-h / 2 + 12} w={(h - 34) * 0.75} h={h - 34} />}<Glass x={-w / 2 + 10} y={-h / 2 + 9} w={w - 20} h={h - 28} /></>;
    case "matrix": {
      const blocks = Number(part.options.blocks) || 1;
      const side = Math.min((w - 6) / blocks, h - 18);
      const left = (-side * blocks) / 2;
      const top = -h / 2 + 5;
      return <><Pcb w={w} h={h} fill="#1d5a9a" tracks={false} />{legs}{Array.from({ length: blocks }, (_, k) => <Block key={k} x={left + side * (k + 0.5)} y={top + side / 2} w={side - 1} h={side - 1} r={1.5} fill="#15191b" lifts={2} />)}
        {Array.from({ length: 64 * blocks }, (_, k) => { const [x, y] = [k % (8 * blocks), Math.floor(k / (8 * blocks))]; const lit = shown?.is === "dots" && shown.data[k]; const at = { cx: left + ((x + 0.5) * side) / 8, cy: top + ((y + 0.5) * side) / 8 }; return <g key={k}>{lit ? <circle {...at} r={side / 13} fill="#ff3c2d" opacity={0.35} /> : null}<circle {...at} r={side / 19} fill={lit ? "#ff5a48" : "#4a2320"} />{lit ? <circle {...at} r={side / 45} fill="#ffd9d2" /> : null}</g>; })}</>;
    }
    case "strip": {
      const count = Math.round(part.values.count);
      const { at, r } = lamps(count, part.options.shape, w, h - 4);
      const data = shown?.is === "colours" ? shown.data : undefined;
      const ring = part.options.shape === "ring";
      return <><Feet n={pins} from={h / 2 - 4} to={h / 2 + 12} />{ring ? <><circle r={Math.min(w, h) / 2 - 7} cx={1.5} cy={2} fill="none" stroke="#000" strokeWidth={15} opacity={0.4} /><circle r={Math.min(w, h) / 2 - 7} fill="none" stroke="#1b2022" strokeWidth={15} /><circle r={Math.min(w, h) / 2 - 0.5} fill="none" stroke="#fff" strokeWidth={0.8} opacity={0.2} /></> : <Block w={w} h={h} r={1.5} fill="#1b2022" />}{at.map(([x, y], k) => {
        const colour = data ? [0, 1, 2].map((c) => data[k * 3 + c] ?? 0) : [0, 0, 0];
        const top = Math.max(...colour);
        // What the eye sees is far less uneven than the numbers are.
        const share = Math.sqrt(top / 255);
        const paint = `rgb(${colour.map((c) => Math.round((255 * c) / (top || 1))).join(" ")})`;
        return <g key={k}>{top > 0 && <circle cx={x} cy={y} r={r * (1.1 + 0.6 * share)} fill={paint} opacity={0.35 * share} />}<rect x={x - r} y={y - r} width={2 * r} height={2 * r} rx={r * 0.15} fill="#f3f6f6" stroke="#8a969a" strokeWidth={0.4} /><circle cx={x} cy={y} r={r * 0.78} fill="#d9d8c0" stroke="#a9a68a" strokeWidth={0.4} />{top > 0 ? <circle cx={x} cy={y} r={r * 0.78} fill={paint} opacity={0.35 + 0.65 * share} /> : <rect x={x - r * 0.2} y={y - r * 0.25} width={r * 0.4} height={r * 0.4} fill="#6d6a55" />}</g>;
      })}</>;
    }
    case "shifter": case "servos16": {
      const rows = Math.round(h / 24);
      const ends = Array.from({ length: rows }, (_, k) => (1 - rows + 2 * k) * 12);
      if (part.kind === "servos16") return <><Pcb w={w} h={h} fill="#1d4f9f" />{ends.map((y) => [-1, 1].map((side) => <g key={`${side}${y}`}><circle cx={side * (w / 2 - 1)} cy={y} r={3.6} fill="url(#cs-gold)" /><circle cx={side * (w / 2 - 1)} cy={y} r={1.7} fill="#0b1315" /></g>))}<Smd x={0} y={0} w={18} h={44} /><Bits at={[[0, -34], [0, 34], [-6, 42, true], [6, -44, true]]} /></>;
      return <>{ends.map((y) => <g key={y}><rect x={-w / 2 - 3} y={y - 4} width={6} height={8} fill="url(#cs-metal)" /><rect x={w / 2 - 3} y={y - 4} width={6} height={8} fill="url(#cs-metal)" /></g>)}<Block w={w} h={h} r={2} fill="url(#cs-black)" lifts={3} /><path d={`M-7 ${-h / 2}a7 7 0 0 0 14 0`} fill="#0a0d0e" /><g transform="rotate(90)"><Print y={2.5} size={7} fill="#8f9a9e">74HC595</Print></g></>;
    }
    case "sonar": return <><Pcb w={w} h={h} fill="#1b5fae" tracks={false} />{legs}{[-1, 1].map((side) => <g key={side}><Disc x={(side * w) / 4} y={-5} r={17} fill="#b9c2c6" lifts={2.5} /><circle cx={(side * w) / 4} cy={-5} r={14.5} fill="url(#cs-sheet)" stroke="#6d777b" strokeWidth={0.6} /><circle cx={(side * w) / 4} cy={-5} r={11.5} fill="url(#cs-mesh)" /><circle cx={(side * w) / 4} cy={-5} r={11.5} fill="url(#cs-dish)" /></g>)}<Block y={-14} w={14} h={6} r={3} fill="url(#cs-sheet)" over="none" lifts={0.8} /><Print x={0} y={3} size={6}>T · R</Print></>;
    case "dht": {
      const blue = part.options.type !== "DHT22";
      return <><Feet n={pins} from={h / 2} to={h / 2 + 12} half={16} /><Block w={Math.min(w, 44)} h={h} r={3} fill={blue ? "#2f8fd0" : "#eef1f1"} over="gloss" />{[-14, -7, 0, 7, 14].map((y) => [-13, 0, 13].map((x) => <rect key={`${x}${y}`} x={x - 5} y={y - 1.8} width={10} height={3.6} rx={1.6} fill={blue ? "#124a72" : "#8f9a9e"} />))}</>;
    }
    case "wire1": case "infrared": return <><Feet n={pins} from={14} to={h / 2 + 12} half={12} /><path d="M-19 14V-4A19 19 0 0 1 19 -4V14Z" fill="#000" opacity={0.4} transform="translate(1.5 2.2)" /><path d="M-19 14V-4A19 19 0 0 1 19 -4V14Z" fill="url(#cs-black)" stroke="#ffffff30" strokeWidth={0.7} />{part.kind === "infrared" ? <Disc y={-4} r={10} fill="#262d31" over="ball" lifts={0} /> : <Print y={4} size={7} fill="#8f9a9e">18B20</Print>}</>;
    case "pir": return <><Pcb w={w} h={h} fill="#16653a" holes={false} tracks={false} />{legs}<Block y={-4} w={42} h={42} r={2} fill="#e3e8e8" lifts={2} /><circle cy={-4} r={20} fill="#f4f7f7" stroke="#b9c4c6" strokeWidth={0.7} /><path d="M-19 -4h38M-15.5 -16h31M-15.5 8h31M-7 -23V15M7 -23V15M-14 -18L14 10M14 -18L-14 10" stroke="#c3cfd1" strokeWidth={0.8} fill="none" /><circle cy={-4} r={20} fill="url(#cs-ball)" opacity={0.7} />{part.options.moving === "yes" && <circle cy={-4} r={21} fill="none" stroke="#7dffd9" strokeWidth={2} />}</>;
    case "scale": return <><Pcb w={w} h={h} fill="#8c1d2c" />{legs}<Smd x={0} y={-6} w={28} h={11} /><Bits at={[[-24, -4, true], [24, -6, true], [-32, 2, true]]} />{power}</>;
    case "turner": case "stick": {
      const pressed = part.options.press === "yes";
      const cap = pressed ? "#2bb596" : "#262c2f";
      if (part.kind === "turner") return <><Pcb w={w} h={h} fill="#1b2022" tracks={false} />{legs}<Block y={-4} w={36} h={36} r={2} fill="url(#cs-sheet)" over="none" /><Disc y={-4} r={12.5} fill="#8f9a9e" lifts={0} /><g transform={`translate(0 -4) rotate(${part.values.place * 18})`}><circle r={9.5} fill="url(#cs-metal-side)" stroke="#5f696d" strokeWidth={1.4} strokeDasharray="1.2 0.8" /><path d="M-8.4 -4H8.4A9.3 9.3 0 0 0 -8.4 -4" fill="#59646a" /><path d="M0 -4V-9" stroke={pressed ? "#2bb596" : "#d9574a"} strokeWidth={2.4} /></g></>;
      return <><Pcb w={w} h={h} fill="#1b2022" tracks={false} />{legs}<Block y={-4} w={44} h={40} r={3} fill="#2c3437" /><circle cy={-4} r={18} fill="#0d1112" /><g transform={`translate(${part.values.x * 0.09} ${-4 - part.values.y * 0.09})`}><Disc r={14} fill={cap} over="ball" lifts={3} /><circle r={9} fill="none" stroke="#ffffff26" strokeWidth={1.2} /></g></>;
    }
    case "keypad": return <><Lead8 h={h} /><Block w={w} h={h} r={5} fill="#1d2224" lifts={2.5} /><rect x={-w / 2 + 4} y={-h / 2 + 4} width={w - 8} height={h - 8} rx={3} fill="#c9ced1" /><rect x={-w / 2 + 4} y={-h / 2 + 4} width={w - 8} height={h - 8} rx={3} fill="url(#cs-dull)" />{[..."123A456B789C*0#D"].map((key, k) => { const [x, y] = [((k & 3) - 1.5) * (w / 4.4), ((k >> 2) - 1.5) * (h / 4.4)]; const down = part.options.press === key; return <g key={key} data-key={key}><Block x={x} y={y} w={w / 4.9} h={h / 5.1} r={3} fill={down ? "#35c9a9" : (k & 3) === 3 || k > 11 ? "#bf3a2a" : "#215cab"} over={down ? "none" : "dull"} lifts={down ? 0 : 1.2} /><text x={x} y={y + 5} textAnchor="middle" fontSize={14} fill={down ? "#06241d" : "#fff"} style={{ fill: down ? "#06241d" : "#fff" }} className="circuit-digits">{key}</text></g>; })}</>;
    case "rfid": return <><Pcb w={w} h={h} fill="#1c4c9c" holes tracks={false} />{legs}{[0, 4, 8].map((k) => <rect key={k} x={-w / 2 + 14 + k} y={-h / 2 + 12 + k} width={w * 0.62 - 2 * k} height={h - 36 - 2 * k} rx={4} fill="none" stroke="#c9a24a" strokeWidth={1.6} />)}<Smd x={w / 2 - 34} y={-6} w={18} h={18} four /><Block x={w / 2 - 34} y={-28} w={20} h={7} r={3} fill="url(#cs-sheet)" over="none" lifts={1} /><Bits at={[[w / 2 - 16, 0, true], [w / 2 - 16, -12, true], [w / 2 - 36, 12], [w / 2 - 50, -26, true]]} />{part.options.held !== "none" && <g transform="rotate(-8)"><Block y={-1} w={68} h={42} r={4} fill="#f4f7f8" over="gloss" lifts={4} /><rect x={-28} y={-14} width={11} height={9} rx={1.5} fill="url(#cs-gold)" /><path d="M-28 4h34M-28 11h20" stroke="#8a969a" strokeWidth={2.4} /></g>}</>;
    case "sd": return <><Pcb w={w} h={h} fill="#1b5fae" holes={false} />{legs}{part.options.card === "yes" && <Block y={-h / 2 + 2} w={28} h={18} r={2} fill="#15191b" lifts={0} />}<Block y={-4} w={42} h={32} r={1.5} fill="url(#cs-sheet)" over="none" lifts={2} /><path d="M-16 -14h32M-16 -10h32" stroke="#6d777b" strokeWidth={0.8} /><rect x={-14} y={2} width={8} height={4} fill="#59646a" /><rect x={6} y={2} width={8} height={4} fill="#59646a" />{power}</>;
    case "gps": return <><Pcb w={w} h={h} fill="#1b5078" holes={false} />{legs}<Block y={-5} w={35} h={35} r={1.5} fill="#cdb98f" lifts={2.5} /><rect x={-13} y={-18} width={26} height={26} fill="url(#cs-sheet)" /><circle cx={3} cy={-3} r={2.4} fill="#6d777b" /><circle cx={3} cy={-3} r={1.2} fill="#e8eded" />{on && part.options.sky === "yes" && <><circle cx={w / 2 - 8} cy={-14} r={6} fill="#46e070" opacity={0.3} /><circle cx={w / 2 - 8} cy={-14} r={2.4} fill="#6dff97" /></>}</>;
    case "gas": return <><Pcb w={w} h={h} fill="#1b5fae" holes={false} />{legs}<Disc y={-5} r={18.5} fill="#d5dbdd" lifts={2.5} /><circle cy={-5} r={14.5} fill="url(#cs-mesh)" stroke="#6d777b" strokeWidth={0.8} /><circle cy={-5} r={14.5} fill="url(#cs-ball)" opacity={0.6} />{power}</>;
    case "sound": return <><Pcb w={w} h={h} fill="#9c241d" holes={false} />{legs}<Disc y={-6} r={14} fill="#c3cacd" lifts={2.5} /><circle cy={-6} r={11} fill="#2a3134" stroke="#6d777b" strokeWidth={0.8} />{[[0, -6], [-5, -9], [5, -9], [-5, -3], [5, -3], [0, -12], [0, 0]].map(([x, y]) => <circle key={`${x} ${y}`} cx={x} cy={y} r={1.3} fill="#070a0b" />)}{power}</>;
    case "soil": return <><Pcb w={w} h={h} fill="#15191b" holes={false} tracks={false} />{legs}{[-18, -13, -8, -3].map((y) => <path key={y} d={`M${-w / 2 + 6} ${y}h${w * 0.55}`} stroke="#3a4448" strokeWidth={2.6} strokeLinecap="round" />)}<Smd x={w / 2 - 14} y={-10} w={12} h={10} /><Bits at={[[w / 2 - 14, 2], [w / 2 - 26, 4, true]]} /></>;
    case "touch": return <><Pcb w={w} h={h} fill="#9c241d" holes={false} tracks={false} />{legs}{[16, 12.5, 9].map((r) => <circle key={r} cy={-5} r={r} fill="none" stroke={part.options.press === "yes" ? "#35c9a9" : "#f0dcd8"} strokeWidth={1} />)}<circle cy={-5} r={7} fill={part.options.press === "yes" ? "#35c9a9" : "url(#cs-gold)"} />{power}</>;
    case "lineEye": return <><Pcb w={w} h={h} fill="#1b5fae" holes={false} />{legs}<Block x={0} y={-9} w={28} h={17} r={1.5} fill="#14181a" /><Disc x={-6.5} y={-9} r={4.6} fill="#a8c4e6" lifts={0} /><Disc x={6.5} y={-9} r={4.6} fill="#20272b" lifts={0} /><Tact x={w / 2 - 10} y={-6} size={10} cap="#f4f6f6" />{power}</>;
    default: return <><Pcb w={w} h={h} fill={part.kind === "mpu6050" || part.kind === "clock" ? "#1c4c9c" : "#5e2478"} />{legs}{part.kind === "clock" && <><Disc x={-w / 4} y={-5} r={14} fill="#c4cbce" over="none" /><circle cx={-w / 4} cy={-5} r={12} fill="url(#cs-sheet)" stroke="#7d888c" strokeWidth={0.6} /></>}<Smd x={part.kind === "clock" ? w / 4 - 4 : 0} y={-6} w={part.kind === "bme280" ? 11 : 15} h={part.kind === "bme280" ? 11 : 15} four={part.kind === "mpu6050"} />{part.kind === "bme280" && <circle cx={2.5} cy={-8} r={1.3} fill="#070a0b" />}<Bits at={part.kind === "clock" ? [[w / 4 + 10, -4, true]] : [[-18, -8, true], [18, -6, true], [-26, -2, true], [16, -16]]} />{power}</>;
  }
}
/** The flat cable of a keypad. */
const Lead8 = ({ h }: { h: number }) => <><rect x={-93} y={h / 2 - 4} width={186} height={8} rx={1.5} fill="#e3e8e8" stroke="#8f9a9e" strokeWidth={0.6} /><path d={Array.from({ length: 8 }, (_, k) => `M${(k - 3.5) * 24} ${h / 2 + 12}V${h / 2 + 3}`).join("")} stroke="#c9d1d4" strokeWidth={3} /></>;

/** The same in the panel, large, and in words for who does not see it. */
export function ShownNow({ shown }: { shown: Shown }) {
  const { locale, t } = useT();
  if (shown.is === "files") return (
    <div className="circuit-shown">
      <h4>{t("circuit.shown.files")}</h4>
      {shown.list.length === 0 ? <p className="build-hint">{t("circuit.shown.noFiles")}</p> : shown.list.map((file) => <details key={file.name}><summary>{t("circuit.shown.file", { name: file.name, size: file.size.toLocaleString(locale) })}</summary><pre tabIndex={0}>{file.text}</pre></details>)}
    </div>
  );
  if (shown.is === "text") return <div className="circuit-shown"><h4>{t("circuit.shown.screen")}</h4><pre tabIndex={0}>{shown.rows.map((row) => row.replace(/[\uE000-\uE007]/g, "▪").trimEnd()).join("\n").trim() || t("circuit.shown.empty")}</pre></div>;
  // A row of lights is better read off the drawing.
  if (shown.w * shown.h < 64 || (shown.is === "colours" && shown.w < 200)) return null;
  const url = picture(shown, [150, 220, 255], [4, 8, 12]);
  // eslint-disable-next-line @next/next/no-img-element -- made on the page itself, dot by dot
  return <div className="circuit-shown"><h4>{t("circuit.shown.screen")}</h4>{shown.lit && url ? <img src={url} width={shown.w} height={shown.h} alt={t("circuit.shown.picture")} /> : <p className="build-hint">{t("circuit.shown.empty")}</p>}</div>;
}
