"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { readAny, type Mark, type ReadLayer } from "@/lib/board/read";
import { unzip } from "@/lib/board/zip";
import { nice } from "@/lib/build/format";
import { Tick } from "../../build/fields";
import { useT } from "../../LocaleProvider";

const COLORS: Record<ReadLayer["kind"], string> = { copper: "#ef6a5b", mask: "#3f8f6b", paste: "#a9b6bd", print: "#f2f2ec", edge: "#ffd54f", drill: "#0b1315", other: "#b58cf2" };
const UNDER = ["#ef6a5b", "#5aa2f0", "#d9b23c", "#59c27c", "#b58cf2", "#e58bc4"];
const MOST = 20_000_000;
const PLAIN = /\.(gbr|ger|gtl|gbl|gts|gbs|gto|gbo|gtp|gbp|gko|gm\d*|g\d+|drl|xln|txt|art|pho|exc|nc)$/i;

const boundsOf = (layers: ReadLayer[]): [number, number, number, number] => {
  const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x: number, y: number, r: number) => { box[0] = Math.min(box[0], x - r); box[1] = Math.min(box[1], y - r); box[2] = Math.max(box[2], x + r); box[3] = Math.max(box[3], y + r); };
  for (const { marks, holes } of layers) {
    for (const mark of marks) if ("rings" in mark) for (const ring of mark.rings) for (const [x, y] of ring) add(x, y, 0); else { add(...mark.a, mark.r); add(...mark.b, mark.r); }
    for (const { at, across } of holes) add(...at, across / 2);
  }
  return box;
};

/** Files for a board maker, from here or from any other program, drawn as the machines would. Nothing leaves the device. */
export default function BoardOpen() {
  const { locale, t } = useT();
  const words = locale === "es" ? "es" : "en-US";
  const [read, setRead] = useState<{ layers: ReadLayer[]; other: string[] } | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<number>>(() => new Set());
  const [problem, setProblem] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useMemo(() => (read ? boundsOf(read.layers) : null), [read]);

  async function open(files: FileList | null) {
    if (!files?.length) return;
    setProblem("");
    try {
      const all: { name: string; text: string }[] = [];
      for (const file of files) {
        if (file.size > MOST) throw new Error("size");
        if (/\.zip$/i.test(file.name)) all.push(...(await unzip(new Uint8Array(await file.arrayBuffer()))).filter((item) => PLAIN.test(item.name)));
        else all.push({ name: file.name, text: await file.text() });
      }
      const layers: ReadLayer[] = [];
      const other: string[] = [];
      for (const { name, text } of all) { const made = readAny(name, text); if (made && (made.marks.length || made.holes.length)) layers.push(made); else other.push(name); }
      const rank = { mask: 0, copper: 1, paste: 2, print: 3, edge: 4, other: 5, drill: 6 };
      layers.sort((a, b) => rank[a.kind] - rank[b.kind] || b.level - a.level);
      setRead(layers.length ? { layers, other } : null);
      setHidden(new Set(layers.flatMap((layer, k) => (["mask", "paste"].includes(layer.kind) || /bot|\.gb/i.test(layer.name) && layer.kind === "print" ? [k] : []))));
      if (!layers.length) setProblem("board.open.none");
    } catch (error) {
      setRead(null);
      setProblem(error instanceof Error && error.message === "size" ? "board.open.big" : "board.open.bad");
    }
  }
  useEffect(() => {
    const board = canvas.current;
    if (!board || !read || !box) return;
    const wide = Math.min(1600, board.parentElement!.clientWidth * Math.min(2, window.devicePixelRatio || 1));
    const [w, h] = [Math.max(0.1, box[2] - box[0]), Math.max(0.1, box[3] - box[1])];
    const scale = Math.min(wide / (w * 1.06), 1400 / (h * 1.06));
    [board.width, board.height] = [Math.ceil(w * 1.06 * scale), Math.ceil(h * 1.06 * scale)];
    const paint = board.getContext("2d");
    if (!paint) return;
    paint.fillStyle = "#101a1c";
    paint.fillRect(0, 0, board.width, board.height);
    // Each layer is drawn on a sheet of its own, so that what one takes away leaves the others alone.
    const sheet = document.createElement("canvas");
    [sheet.width, sheet.height] = [board.width, board.height];
    const pen = sheet.getContext("2d")!;
    pen.lineCap = pen.lineJoin = "round";
    const X = (x: number) => (x - box[0] + w * 0.03) * scale;
    const Y = (y: number) => (box[3] - y + h * 0.03) * scale;
    const draw = (mark: Mark) => {
      pen.globalCompositeOperation = mark.dark ? "source-over" : "destination-out";
      pen.beginPath();
      if ("rings" in mark) { for (const ring of mark.rings) { ring.forEach(([x, y], k) => (k ? pen.lineTo(X(x), Y(y)) : pen.moveTo(X(x), Y(y)))); pen.closePath(); } pen.fill("evenodd"); return; }
      pen.lineWidth = Math.max(0.6, 2 * mark.r * scale);
      pen.moveTo(X(mark.a[0]), Y(mark.a[1]));
      pen.lineTo(X(mark.b[0]) + 0.01, Y(mark.b[1]));
      pen.stroke();
    };
    read.layers.forEach((layer, k) => {
      if (hidden.has(k)) return;
      pen.globalCompositeOperation = "source-over";
      pen.clearRect(0, 0, sheet.width, sheet.height);
      pen.fillStyle = pen.strokeStyle = colorOf(read.layers, k);
      layer.marks.forEach(draw);
      pen.globalCompositeOperation = "source-over";
      for (const hole of layer.holes) { pen.beginPath(); pen.arc(X(hole.at[0]), Y(hole.at[1]), Math.max(0.6, (hole.across / 2) * scale), 0, 2 * Math.PI); pen.fill(); }
      paint.globalAlpha = layer.kind === "copper" ? 0.75 : 1;
      paint.drawImage(sheet, 0, 0);
    });
    paint.globalAlpha = 1;
  }, [read, hidden, box]);
  const skipped = read ? [...new Set(read.layers.flatMap((layer) => layer.skipped))] : [];
  return (
    <div className="board-more">
      <p>{t("board.open.copy")}</p>
      <div className="build-row"><label className="button button-secondary build-upload"><input type="file" multiple accept=".zip,.gbr,.ger,.gtl,.gbl,.gts,.gbs,.gto,.gbo,.gtp,.gbp,.gko,.gm1,.g1,.g2,.g3,.g4,.drl,.xln,.txt" onChange={(event) => { void open(event.target.files); event.target.value = ""; }} />{t("board.open")}</label></div>
      {problem && <p className="build-problem" role="alert">{t(problem)}</p>}
      {read && box && (
        <>
          <p role="status">{t("board.open.size", { wide: nice(box[2] - box[0], words), high: nice(box[3] - box[1], words), holes: read.layers.reduce((sum, layer) => sum + layer.holes.length, 0) })}</p>
          <canvas ref={canvas} className="board-canvas" role="img" aria-label={t("board.open.picture")} />
          <div className="board-layers">{read.layers.map((layer, k) => <span key={k}><i style={{ background: colorOf(read.layers, k) }} /><Tick label={`${t(`board.kind.${layer.kind}`)}: ${layer.name}`} checked={!hidden.has(k)} onChange={(on) => setHidden((now) => { const next = new Set(now); if (on) next.delete(k); else next.add(k); return next; })} /></span>)}</div>
          {read.other.length > 0 && <p className="build-hint">{t("board.open.other", { list: read.other.slice(0, 6).join(", ") })}</p>}
          {skipped.length > 0 && <p className="build-problem">{t("board.open.skipped", { list: skipped.slice(0, 6).join(", ") })}</p>}
        </>
      )}
    </div>
  );
}
function colorOf(layers: ReadLayer[], k: number): string {
  const layer = layers[k];
  if (layer.kind !== "copper") return layer.kind === "drill" ? "#e9f1f0" : COLORS[layer.kind];
  const copper = layers.filter((item) => item.kind === "copper").sort((a, b) => a.level - b.level);
  const n = copper.indexOf(layer);
  return n === copper.length - 1 && n > 0 ? UNDER[1] : UNDER[n === 0 ? 0 : 1 + (n % 5)];
}
