"use client";

import type { Shown } from "@/lib/circuit/modules/device";
import type { CircuitPart } from "@/lib/circuit/types";
import { useT } from "../LocaleProvider";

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

const Board = ({ w, h, fill }: { w: number; h: number; fill: string }) => <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={4} fill={fill} stroke="#00000055" />;
/** Middles of the lights of a strip, in a row, a ring or a square. */
function lamps(count: number, shape: string, w: number, h: number): { at: [number, number][]; r: number } {
  if (shape === "ring") { const r = Math.min(w, h) / 2 - 7; return { at: Array.from({ length: count }, (_, k) => [r * Math.sin((2 * Math.PI * k) / count), -r * Math.cos((2 * Math.PI * k) / count)]), r: Math.min(6, (Math.PI * r) / count * 0.85) }; }
  // A long strip is folded, so that every light can be seen.
  const across = shape === "square" ? Math.ceil(Math.sqrt(count)) : Math.min(count, count > 30 ? 30 : count);
  const down = Math.ceil(count / across);
  const step = Math.min((w - 8) / across, (h - 8) / down);
  return { at: Array.from({ length: count }, (_, k) => [((k % across) - (across - 1) / 2) * step, (Math.floor(k / across) - (down - 1) / 2) * step]), r: step * 0.4 };
}

/** The drawing of one module, with what it shows. */
export function ModuleArt({ part, w, h, shown, on }: { part: CircuitPart; w: number; h: number; shown: Shown | undefined; on: boolean }) {
  const legs = <path d={`M${-w / 2 + 12} ${h / 2 + 12}V${h / 2 - 4}M${w / 2 - 12} ${h / 2 + 12}V${h / 2 - 4}`} stroke="#a9b4b8" strokeWidth={3} />;
  const chip = (x: number, y: number, a: number, b: number) => <rect x={x - a / 2} y={y - b / 2} width={a} height={b} rx={1.5} fill="#15191b" stroke="#ffffff22" />;
  switch (part.kind) {
    case "oled": { const high = part.options.rows === "32" ? 34 : 68; return <>{legs}<Board w={w} h={h} fill="#123a5c" /><rect x={-w / 2 + 6} y={-high / 2 - 6} width={w - 12} height={high} fill="#04080c" />{shown?.is === "dots" && shown.lit && <Picture shown={shown} x={-w / 2 + 8} y={-high / 2 - 4} w={w - 16} h={high - 4} />}</>; }
    case "lcd": case "lcdWires": { const text = shown?.is === "text" ? shown : undefined; const lines = part.options.size === "20 × 4" ? 4 : 2; const [a, b] = [Math.min(w - 20, lines === 4 ? 232 : 212), Math.min(h - 22, lines === 4 ? 92 : 46)]; return <>{legs}<Board w={w} h={h} fill="#1c6b3f" /><rect x={-a / 2 - 6} y={-b / 2 - 5} width={a + 12} height={b + 10} rx={2} fill="#1a1d1f" /><rect x={-a / 2 - 2} y={-b / 2 - 2} width={a + 4} height={b + 4} fill={text?.lit ? "#2456d8" : "#1b2a4a"} />{text && <g opacity={text.lit ? 1 : 0.45}><Letters shown={text} w={a} h={b} /></g>}</>; }
    case "tft": return <>{legs}<Board w={w} h={h} fill="#a3271f" /><rect x={-w / 2 + 10} y={-h / 2 + 8} width={w - 20} height={h - 26} fill="#101417" />{shown?.is === "colours" && shown.lit && <Picture shown={shown} x={-(h - 32) * 0.375} y={-h / 2 + 11} w={(h - 32) * 0.75} h={h - 32} />}</>;
    case "matrix": { const blocks = Number(part.options.blocks) || 1; const side = Math.min((w - 6) / blocks, h - 12); return <>{legs}<Board w={w} h={h} fill="#14181a" />{shown?.is === "dots" ? <Picture shown={shown} x={(-side * blocks) / 2} y={-side / 2 - 2} w={side * blocks} h={side} on={[255, 60, 45]} off={[52, 20, 18]} /> : <rect x={(-side * blocks) / 2} y={-side / 2 - 2} width={side * blocks} height={side} fill="#341412" />}</>; }
    case "strip": {
      const count = Math.round(part.values.count);
      const { at, r } = lamps(count, part.options.shape, w, h - 4);
      const data = shown?.is === "colours" ? shown.data : undefined;
      const ring = part.options.shape === "ring";
      return <>{legs}{ring ? <circle r={Math.min(w, h) / 2 - 7} fill="none" stroke="#e9efef" strokeWidth={14} /> : <Board w={w} h={h} fill="#e9efef" />}{at.map(([x, y], k) => {
        const colour = data ? [0, 1, 2].map((c) => data[k * 3 + c] ?? 0) : [0, 0, 0];
        const top = Math.max(...colour);
        // What the eye sees is far less uneven than the numbers are.
        const share = Math.sqrt(top / 255);
        return <g key={k}><circle cx={x} cy={y} r={r} fill="#c9d2d3" stroke="#8a969a" strokeWidth={0.6} />{top > 0 && <circle cx={x} cy={y} r={r * (0.75 + 0.5 * share)} fill={`rgb(${colour.map((c) => Math.round((255 * c) / top)).join(" ")})`} opacity={0.3 + 0.7 * share} />}</g>;
      })}</>;
    }
    case "shifter": return <><rect x={-w / 2} y={-h / 2} width={w} height={h} rx={3} fill="#20272a" stroke="#ffffff33" /><path d={`M-7 ${-h / 2}a7 7 0 0 0 14 0`} fill="#0c1112" /></>;
    case "servos16": return <><Board w={w} h={h} fill="#1c4f9c" />{chip(0, 0, 18, 44)}</>;
    case "sonar": return <>{legs}<Board w={w} h={h} fill="#1d5fa8" />{[-1, 1].map((side) => <g key={side}><circle cx={(side * w) / 4} cy={-3} r={16} fill="#b9c2c6" stroke="#7d888c" /><circle cx={(side * w) / 4} cy={-3} r={11} fill="#454f53" /></g>)}</>;
    case "dht": return <>{legs}<Board w={w} h={h} fill="#e8edf0" /><path d={`M${-w / 2 + 8} -12h${w - 16}M${-w / 2 + 8} -4h${w - 16}M${-w / 2 + 8} 4h${w - 16}M${-w / 2 + 8} 12h${w - 16}`} stroke="#9fb0b6" strokeWidth={3} /></>;
    case "wire1": case "infrared": return <>{legs}<path d="M0 34V10" stroke="#a9b4b8" strokeWidth={3} /><path d="M-19 14V-4A19 19 0 0 1 19 -4V14Z" fill="#24292b" stroke="#ffffff2e" />{part.kind === "infrared" && <circle cy={-4} r={9} fill="#3a4448" stroke="#0c1112" />}</>;
    case "pir": return <>{legs}<Board w={w} h={h} fill="#1c6b3f" /><circle cy={-4} r={21} fill="#eef3f3" stroke="#b9c4c6" /><path d="M-15 -4h30M-10 -16h20M-10 8h20M-8 -20V12M8 -20V12" stroke="#c9d4d6" strokeWidth={1.5} fill="none" />{part.options.moving === "yes" && <circle cy={-4} r={21} fill="none" stroke="#7dffd9" strokeWidth={2} />}</>;
    case "scale": return <>{legs}<Board w={w} h={h} fill="#8a1f3a" />{chip(0, -4, 26, 12)}<path d={`M${-w / 2 + 8} -18h${w - 16}`} stroke="#c9d2d4" strokeWidth={7} strokeLinecap="round" /></>;
    case "turner": case "stick": { const [x, y] = part.kind === "stick" ? [part.values.x * 0.09, -part.values.y * 0.09] : [0, 0]; return <>{legs}<Board w={w} h={h} fill="#23292b" /><circle cy={-3} r={20} fill="#3b464a" /><g transform={part.kind === "turner" ? `translate(0 -3) rotate(${part.values.place * 18})` : `translate(${x} ${y - 3})`}><circle r={14} fill={part.options.press === "yes" ? "#35c9a9" : "#cfd6d8"} stroke="#7d888c" />{part.kind === "turner" && <path d="M0 -4V-13" stroke="#23292b" strokeWidth={3} />}</g></>; }
    case "keypad": return <><rect x={-w / 2} y={-h / 2} width={w} height={h} rx={5} fill="#e4e9ea" stroke="#00000055" />{[..."123A456B789C*0#D"].map((key, k) => { const [x, y] = [((k & 3) - 1.5) * (w / 4.4), ((k >> 2) - 1.5) * (h / 4.4) - 2]; const down = part.options.press === key; return <g key={key} data-key={key}><rect x={x - w / 9.6} y={y - h / 10} width={w / 4.8} height={h / 5} rx={3} fill={down ? "#35c9a9" : (k & 3) === 3 || k > 11 ? "#c8412f" : "#2463b4"} /><text x={x} y={y + 5} textAnchor="middle" fontSize={14} fill={down ? "#06241d" : "#fff"} className="circuit-digits">{key}</text></g>; })}</>;
    case "rfid": return <>{legs}<Board w={w} h={h} fill="#1f4fa3" /><rect x={-w / 2 + 10} y={-h / 2 + 8} width={w - 20} height={h - 30} rx={6} fill="none" stroke="#c9b26a" strokeWidth={4} />{part.options.held !== "none" && <g transform="rotate(-8)"><rect x={-34} y={-22} width={68} height={42} rx={5} fill="#f4f7f8" stroke="#8a969a" /><path d="M-26 -10h22M-26 -2h14" stroke="#8a969a" strokeWidth={3} /></g>}</>;
    case "sd": return <>{legs}<Board w={w} h={h} fill="#1d5fa8" /><rect x={-20} y={-20} width={40} height={30} rx={2} fill="#b9c2c6" />{part.options.card === "yes" && <path d="M-14 -24h22l6 7v20h-28Z" fill="#20272a" stroke="#7d888c" />}</>;
    case "gps": return <>{legs}<Board w={w} h={h} fill="#1f5f86" /><rect x={-17} y={-21} width={34} height={34} rx={2} fill="#d9cdb4" stroke="#8f8468" /><circle cy={-4} r={3} fill="#8f8468" />{on && part.options.sky === "yes" && <circle cx={w / 2 - 8} cy={-14} r={3} fill="#46e070" />}</>;
    case "gas": return <>{legs}<Board w={w} h={h} fill="#1d5fa8" /><circle cy={-4} r={18} fill="#c9d0d2" stroke="#7d888c" strokeWidth={2} /><circle cy={-4} r={12} fill="#8d979a" /></>;
    case "sound": return <>{legs}<Board w={w} h={h} fill="#8a1f1f" /><circle cy={-5} r={14} fill="#c9d0d2" stroke="#7d888c" /><circle cy={-5} r={9} fill="#20272a" /></>;
    case "soil": return <>{legs}<Board w={w} h={h} fill="#14181a" /><path d={`M${-w / 2 + 8} -16h${w - 16}M${-w / 2 + 8} -6h${w - 16}`} stroke="#4b565a" strokeWidth={5} /></>;
    case "touch": return <>{legs}<Board w={w} h={h} fill="#8a1f1f" /><circle cy={-4} r={15} fill={part.options.press === "yes" ? "#35c9a9" : "#c0453a"} stroke="#e9c9c4" strokeWidth={2} /></>;
    case "lineEye": return <>{legs}<Board w={w} h={h} fill="#1d5fa8" /><rect x={-14} y={-16} width={28} height={16} rx={2} fill="#15191b" /><circle cx={-6} cy={-8} r={4} fill="#9ab6d8" /><circle cx={6} cy={-8} r={4} fill="#2b3438" /></>;
    default: return <>{legs}<Board w={w} h={h} fill={part.kind === "mpu6050" || part.kind === "clock" ? "#1c4f9c" : "#6a2a86"} />{chip(0, -4, 20, 16)}{on && <circle cx={w / 2 - 8} cy={-h / 2 + 8} r={2.5} fill="#46e070" />}</>;
  }
}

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
