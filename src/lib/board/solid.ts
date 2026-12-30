import { partDef } from "../circuit/catalog";
import type { OwnPart } from "../circuit/types";
import { bandsOf } from "../circuit/view";
import type { Pose } from "../build/resolve";
import { type Bit, Kit, loop, type P2, type P3, Solid } from "../solid/solid";
import type { Foot, Pad } from "./footprints";
import { middleRing, outline } from "./gerber";
import { words, wordWide } from "./letters";
import { type Item, type Laid, onBoard } from "./netlist";
import type { XY } from "./types";

/** A finished board with its parts on it, to look at. Millimetres; on the drawing down is plus, here up is. */
export interface Stood { item: string; bits: Bit[]; pose: Pose }

const flat = ([x, y]: XY): P2 => [x, -y];
const LEAD = ["#c9d1d4", "tin"] as const;
const BLACK = "#1d2022";
const LIGHT: Record<string, string> = { red: "#e8382c", yellow: "#f0b81e", green: "#2fbf58", blue: "#2f6fe0", white: "#eef2f4" };

/** Letters on a part, as wide as there is room. */
function print(kit: Kit, text: string, at: P2, wide: number, high: number, z: number, colour = "#c9cdcf", upright = false) {
  const plain = text.toUpperCase().normalize("NFD").replace(/[^A-Z0-9+./_ -]/g, "");
  if (!plain) return;
  const size = Math.min(high, (wide / wordWide(plain, 1)) * 0.96);
  if (size < 0.35) return;
  const place = ([x, y]: XY): P2 => (upright ? [at[0] + y, at[1] + x] : [at[0] + x, at[1] - y]);
  kit.of(colour, "painted").strips(words(plain, [0, 0], size).map((points) => ({ points: points.map(place), width: size * 0.13 })), z);
}
/** A leg of a flat chip: out of its side, down, and a foot on the pad. */
function gull(kit: Kit, pad: Pad, [l, t, r, b]: Foot["body"], tall: number) {
  const metal = kit.of(...LEAD);
  const [x, y] = flat(pad.at);
  const [w, h] = [pad.size[0] / 2, pad.size[1] / 2];
  const side = w >= h;
  const thick = 0.18;
  const half = (side ? h : w) * 0.72;
  const [edge, out, end] = side ? (x < 0 ? [l, x - w * 0.55, -1] : [r, x + w * 0.55, 1]) : (y < 0 ? [-b, y - h * 0.55, -1] : [-t, y + h * 0.55, 1]);
  const knee = edge + end * Math.min(0.45, Math.abs(out - edge) * 0.4);
  const span = (a: number, c: number): P2 => [Math.min(a, c), Math.max(a, c)];
  const put = (a: P2, z: P2) => (side ? metal.block(a, [y - half, y + half], z) : metal.block([x - half, x + half], a, z));
  if (Math.abs(out) <= Math.abs(edge)) { put(span(edge - end * 0.35, edge + end * 0.02), [0, tall * 0.25]); return; }
  put(span(edge - end * 0.2, knee), [tall * 0.45, tall * 0.45 + thick]);
  put(span(knee - end * thick, knee), [0, tall * 0.45 + thick]);
  put(span(knee - end * thick, out), [0, thick]);
}
const chip = (kit: Kit, { pads, body, tall }: Foot, text: string) => {
  const [l, t, r, b] = body;
  for (const pad of pads) if (Math.abs(pad.at[0]) > 0.01 || Math.abs(pad.at[1]) > 0.01) gull(kit, pad, body, tall);
  kit.of(BLACK).block([l, r], [-b, -t], [0.1, tall], 0.1, Math.min(0.2, tall * 0.15));
  kit.of("#0c0e0f").drum([l + (r - l) * 0.16, -t - (r - l) * 0.16], Math.min(0.45, (r - l) * 0.07), [tall - 0.05, tall + 0.004], 0, 16);
  const long = b - t > (r - l) * 1.2;
  print(kit, text, [0, 0], (long ? b - t : r - l) * 0.75, Math.min(1.3, (long ? r - l : b - t) * 0.26), tall + 0.012, "#a9afb2", long);
};
/** A board on two rows of sockets: with its chips, and its plug at the end. */
function module(kit: Kit, { pads, body: [l, t, r, b] }: Foot, colour: string, lift: number, extra: (z: number) => void) {
  const rows = [...new Set(pads.map((pad) => Math.round(pad.at[0] * 100) / 100))];
  for (const x of rows) {
    const mine = pads.filter((pad) => Math.abs(pad.at[0] - x) < 0.02).map((pad) => -pad.at[1]);
    if (mine.length < 2) continue;
    kit.of(BLACK).block([x - 1.25, x + 1.25], [Math.min(...mine) - 1.27, Math.max(...mine) + 1.27], [0, lift]);
    for (const y of mine) { kit.of("#d9b04c", "gold").drum([x, y], 0.85, [lift + 1, lift + 1.05], 0, 16); kit.of("#d9b04c", "gold").block([x - 0.32, x + 0.32], [y - 0.32, y + 0.32], [lift + 1, lift + 1.8]); }
  }
  kit.of(colour, "pcb").block([l, r], [-b, -t], [lift, lift + 1], 1.2);
  extra(lift + 1);
}
const usb = (kit: Kit, y: number, z: number) => kit.of("#c3cacd", "stainless").block([-3.9, 3.9], [y - 5.6, y + 1.2], [z, z + 2.7], 0.6, 0.2);

/** Everything that stands on the board at one part, in its own places. */
function bodyOf(item: Item, own: readonly OwnPart[], thick: number): Bit[] {
  const kit = new Kit();
  const { foot, part, need } = item;
  const kind = need?.kind ?? part!.kind;
  const { pads, tall, id } = foot;
  const [l, t, r, b] = foot.body;
  const [mx, my] = [(l + r) / 2, -(t + b) / 2];
  const lead = kit.of(...LEAD);
  const pins = pads.map((pad) => flat(pad.at));
  const through = pads.some((pad) => pad.hole);
  // Solder where a leg comes out at the other side, and a leg down to it.
  if (!foot.coils || id !== "coils") for (const pad of pads) if (pad.hole && !(foot.off && id === "wires")) {
    const [x, y] = flat(pad.at);
    const wide = Math.min(...pad.size) / 2;
    lead.turned([x, y, -thick], [x, y, -thick - 1], [[wide * 0.92, 0], [wide * 0.55, 0.35], [pad.hole * 0.42, 0.95], [pad.hole * 0.34, 1.5], [0, 1.5]], false, 18);
    if (id !== "uno") lead.bar([x, y, -thick], [x, y, 0.4], pad.hole * 0.36, pad.hole * 0.36, 10);
  }
  const legs = (z: number, wide = 0.25) => pins.forEach(([x, y]) => lead.block([x - wide, x + wide], [y - wide, y + wide], [0, z]));
  /** Legs that start closer together under the body than where they go in. */
  const model = part?.options.model ?? "";
  const gate = part?.options.gate ?? "";
  const def = part && partDef(part.kind, own);
  const label = model || gate || (def?.sheet?.label ?? "").split(/[ (]/).filter((word) => /\d/.test(word)).pop() || item.mark;

  if (foot.coils) return [];
  if (id.startsWith("ax") || id.startsWith("do")) {
    const [a, c] = [pins[0], pins[pins.length - 1]];
    const rad = tall / 2;
    const z = rad + 0.15;
    if (id === "ax5") kit.of("#e9e6dc", "painted").block([l, r], [-b, -t], [0.2, tall], 0.6, 0.5);
    lead.wire([[a[0], a[1], 0], [a[0], a[1], z], [c[0], c[1], z], [c[0], c[1], 0]], rad > 2 ? 0.55 : 0.32);
    if (id === "ax5") print(kit, "5W", [mx, my], 8, 3, tall + 0.02, "#3a3f42");
    else if (id.startsWith("ax")) {
      const long = r - l;
      const from: P3 = [l, my, z];
      const swell = (at: number) => (at < long * 0.2 || at > long * 0.8 ? rad : rad * 0.84);
      kit.of("#d8bd8c", "painted").turned(from, [r, my, z], [[0, 0], [rad * 0.6, 0.02], [rad * 0.95, long * 0.05], [rad, long * 0.12], [rad * 0.98, long * 0.19], [rad * 0.84, long * 0.26], [rad * 0.84, long * 0.74], [rad * 0.98, long * 0.81], [rad, long * 0.88], [rad * 0.95, long * 0.95], [rad * 0.6, long - 0.02], [0, long]], true);
      const ohms = need?.value ?? part!.values.ohms;
      bandsOf(ohms).forEach((colour, k) => { const at = long * [0.12, 0.34, 0.5, 0.88][k]; const wide = long * 0.075; kit.of(colour, colour === "#c9a441" ? "gold" : "painted").turned(from, [r, my, z], [[swell(at) - 0.05, at - wide / 2], [swell(at) + 0.03, at - wide / 2], [swell(at) + 0.03, at + wide / 2], [swell(at) - 0.05, at + wide / 2]]); });
    } else {
      const glass = id === "do35";
      kit.of(glass ? "#c8602f" : BLACK, glass ? "painted" : "plastic").turned([l, my, z], [r, my, z], [[0, 0], [rad * 0.8, 0], [rad, rad * 0.25], [rad, r - l - rad * 0.25], [rad * 0.8, r - l], [0, r - l]]);
      // The banded end is the one that lets nothing in.
      kit.of(glass ? BLACK : "#d5d9db", "painted").turned([l, my, z], [r, my, z], [[rad, (r - l) * 0.12], [rad + 0.03, (r - l) * 0.12], [rad + 0.03, (r - l) * 0.28], [rad, (r - l) * 0.28]]);
    }
  } else if (id.startsWith("dip")) {
    for (const [x, y] of pins) {
      const end = Math.sign(x);
      const side = end < 0 ? l : r;
      lead.block([Math.min(side - end * 0.3, x), Math.max(side - end * 0.3, x)], [y - 0.65, y + 0.65], [2.05, 2.3]);
      lead.block([x - 0.13, x + 0.13], [y - 0.65, y + 0.65], [0.7, 2.3]);
      lead.block([x - 0.13, x + 0.13], [y - 0.23, y + 0.23], [0, 0.7]);
    }
    kit.of(BLACK).block([l, r], [-b, -t], [0.6, 2.2], 0.1).block([l, r], [-b, -t], [2.2, 4.1], 0.1, 0.35);
    kit.of("#0b0d0e").drum([0, -t - 0.9], 0.95, [4.04, 4.105], 0, 24).drum([l + 1.2, -t - 1.3], 0.45, [4.04, 4.105], 0, 16);
    print(kit, label, [0, 0], (b - t) * 0.72, 1.4, 4.115, "#a9afb2", true);
  } else if (/^(can|buzz|coil10|bead)/.test(id)) {
    const rad = (r - l) / 2;
    if (id.startsWith("can")) {
      kit.of("#223f74", "painted").turned([mx, my, 0.3], [mx, my, 1], [[0, 0], [rad * 0.94, 0], [rad, 0.4], [rad, 1.1], [rad * 0.94, 1.5], [rad, 1.9], [rad, tall - 0.8], [rad * 0.93, tall - 0.3], [rad * 0.8, tall - 0.3]], false, 44);
      kit.of("#c9d1d4", "aluminium").drum([mx, my], rad * 0.86, [tall - 0.6, tall - 0.08], 0, 44);
      kit.of("#7d868a", "painted").strips([{ points: [[mx - rad * 0.6, my], [mx + rad * 0.6, my]], width: rad * 0.05 }, { points: [[mx, my - rad * 0.6], [mx, my + rad * 0.6]], width: rad * 0.05 }], tall - 0.07);
      // The pale stripe marks minus.
      const by = Math.atan2(pins[1][1] - my, pins[1][0] - mx);
      const patch = (a: number, z: number): P3 => [mx + (rad + 0.03) * Math.cos(by + a), my + (rad + 0.03) * Math.sin(by + a), z];
      for (let k = -4; k < 4; k += 1) kit.of("#c5d0d8", "painted").face(patch(k * 0.09, 2.3), patch((k + 1) * 0.09, 2.3), patch((k + 1) * 0.09, tall - 1.1), patch(k * 0.09, tall - 1.1));
    } else if (id === "buzz") {
      kit.of(BLACK).turned([mx, my, 0.2], [mx, my, 1], [[0, 0], [rad, 0], [rad, tall - 0.8], [rad - 0.6, tall - 0.2], [1.1, tall - 0.2], [1.1, tall - 2], [0, tall - 2]], false, 48);
      print(kit, "+", [pins[0][0] + 0.6, my + rad * 0.45], 2, 2, tall + 0.02, "#d5d9db");
    } else if (id === "coil10") {
      kit.of("#3b4144", "painted").drum([mx, my], rad, [0.3, 1.6], 0.2).drum([mx, my], rad, [tall - 1.6, tall], 0.3);
      kit.of("#c7743a", "copper").drum([mx, my], rad * 0.9, [1.6, tall - 1.6]);
    } else if (kind === "tilt") kit.of("#d9b04c", "gold").drum([mx, my], rad, [0.4, tall], 0.5);
    else kit.of("#1b1f21", "painted").ball([mx, my, 0.4 + rad], rad, [-90, 90], tall / 2);
  } else if (id === "disc5" || id === "pol") {
    const [colour, thin, wide] = id === "pol" ? ["#dfae2c", 1.4, 3.6] : ["#cf8332", 1.15, 2.4];
    for (const [x, y] of pins) lead.wire([[x, y, 0], [x, y, 0.8], [mx + (x - mx) * 0.6, my, 2.4]], 0.27);
    kit.of(colour, "painted").turned([mx, my - thin, 1 + wide], [mx, my, 1 + wide], [[0, 0], [wide * 0.55, 0.06], [wide * 0.85, thin * 0.35], [wide, thin], [wide * 0.85, thin * 1.65], [wide * 0.55, 2 * thin - 0.06], [0, 2 * thin]], true, 36);
  } else if (id === "led5" || id === "rgb5") {
    const colour = id === "rgb5" ? LIGHT.white : LIGHT[part!.options.colour] ?? LIGHT.white;
    const bulb = kit.of(colour, "lens", false);
    bulb.drum([mx, my], 2.9, [1, 2], 0.1);
    bulb.drum([mx, my], 2.5, [2, 6.5]);
    bulb.ball([mx, my, 6.5], 2.5, [0, 90]);
    legs(1.4, 0.25);
    lead.block([mx - 0.9, mx - 0.1], [my - 0.3, my + 0.3], [2.2, 5]).block([mx + 0.3, mx + 0.7], [my - 0.3, my + 0.3], [2.2, 5.2]);
  } else if (id === "ldr") {
    kit.of("#e4d9bb", "painted").drum([mx, my], (r - l) / 2, [0.6, 2.6], 0.2);
    const line: P2[] = [[-1.5, -1.2], [1.3, -1.2], [1.3, -0.6], [-1.3, -0.6], [-1.3, 0], [1.3, 0], [1.3, 0.6], [-1.3, 0.6], [-1.3, 1.2], [1.5, 1.2]];
    kit.of("#b4431f", "painted").strips([{ points: line.map(([x, y]): P2 => [mx + x, my + y]), width: 0.32 }], 2.62);
  } else if (id === "to92") {
    const cut = Array.from({ length: 21 }, (_, k): P2 => { const a = ((-42 + (264 * k) / 20) * Math.PI) / 180; return [mx + 2.35 * Math.cos(a), -0.2 + 2.1 * Math.sin(a)]; });
    pins.forEach(([x, y], k) => lead.wire([[x, y, 0], [x, y, 0.6], [mx + (k - 1) * 1.27, -0.1, 2.2]], 0.24, 8));
    kit.of(BLACK).prism(cut, [], [1.9, 6.6]);
  } else if (id.startsWith("to220")) {
    pins.forEach(([x, y]) => lead.block([x - 0.4, x + 0.4], [y - 0.25, y + 0.25], [0, 4.6]).block([x - 0.65, x + 0.65], [y - 0.25, y + 0.25], [2.4, 4.6]));
    kit.of(BLACK).block([l, r], [-0.9, 2], [4.2, 13], 0.2, 0.3);
    // The metal back that carries heat away, with a hole to screw it down.
    const back = kit.of("#c9d1d4", "tin");
    const hole = loop(1.85, [mx, 16.2], 24);
    const [y0, y1] = [1.9, 3.2];
    const turn = new Solid().prism([[l, 4.4], [r, 4.4], [r, 18.8], [l, 18.8]], [hole], [y0, y1]).done();
    back.add(turn, ([x, y, z]) => [x, z, y], true);
    const face = new Kit();
    print(face, label, [mx, 9], 8.4, 1.5, 0, "#a9afb2");
    for (const bit of face.bits()) kit.of("#a9afb2", "painted").add(bit.mesh, ([x, y]) => [x, -0.92, y], false, ([x, y, z]) => [x, -z, y]);
  } else if (/^(0805|1206|2010|2512)$/.test(id)) {
    const cap = kind === "cap";
    const end = (r - l) * 0.2;
    const high = cap ? (b - t) * 0.72 : tall;
    lead.block([l - 0.02, l + end], [-b - 0.02, -t + 0.02], [0, high + 0.02]).block([r - end, r + 0.02], [-b - 0.02, -t + 0.02], [0, high + 0.02]);
    if (kind === "led") { kit.of("#e8ebe9", "painted").block([l + end, r - end], [-b, -t], [0, high * 0.5]); kit.of(LIGHT[part!.options.colour] ?? LIGHT.white, "lens", false).block([l + end, r - end], [-b, -t], [high * 0.5, high + 0.2], 0.1, 0.1); }
    else kit.of(cap ? "#a5855c" : "#17191a", "painted").block([l + end, r - end], [-b, -t], [0, high]);
    if (!cap && kind === "resistor") {
      const ohms = need?.value ?? part!.values.ohms;
      const power = Math.floor(Math.log10(ohms) + 1e-9);
      const text = ohms < 10 ? ohms.toFixed(1).replace(".", "R") : `${Math.round(ohms / 10 ** (power - 1))}${power - 1}`;
      print(kit, text, [mx, my], (r - l) * 0.5, (b - t) * 0.5, high + 0.012, "#e6e9ea");
    }
  } else if (id === "clip") {
    for (const x of [mx - 7.7, mx + 7.7]) { lead.block([x - 2.9, x + 2.9], [my - 3, my + 3], [0.2, 0.7]); for (const side of [-1, 1]) lead.block([x - 2.5, x + 2.5], [my + side * 2.85 - 0.25, my + side * 2.85 + 0.25], [0.6, 8.2]); }
    kit.of("#c9d1d4", "tin").bar([mx - 10, my, 4.2], [mx - 4.8, my, 4.2], 2.65).bar([mx + 4.8, my, 4.2], [mx + 10, my, 4.2], 2.65);
    lead.bar([mx - 5, my, 4.2], [mx + 5, my, 4.2], 0.12);
    kit.of("#dfeef2", "acrylic", false).bar([mx - 4.8, my, 4.2], [mx + 4.8, my, 4.2], 2.5);
  } else if (id === "knob") {
    kit.of("#c9d1d4", "stainless").block([l, r - 1.2], [-b + 0.3, -t - 0.3], [0.3, 6.5], 0.3);
    kit.of("#2a2f31").block([l + 0.4, l + 2.4], [-b + 0.4, -t - 0.4], [0.2, 6.9]);
    kit.of("#c9d1d4", "stainless").drum([mx - 0.4, my], 3.4, [6.5, 11.5], 0.2);
    kit.of("#2a2f31").drum([mx - 0.4, my], 3, [11.5, tall], 0.4);
    kit.of("#e8ecec", "painted").strips([{ points: [[mx - 0.4, my], [mx - 0.4, my + 2.6]], width: 0.5 }], tall + 0.02);
  } else if (id === "trimmer") {
    kit.of("#2360b0", "painted").block([l, r], [-b, -t], [0.4, tall], 0.2, 0.2);
    kit.of("#d9b04c", "brass").drum([l + 1.4, my], 1.1, [tall, tall + 0.7], 0.1, 24);
    kit.of("#5a441a", "painted").strips([{ points: [[l + 0.6, my], [l + 2.2, my]], width: 0.3 }], tall + 0.72);
    print(kit, "3296", [mx + 1, my], 6, 1.6, tall + 0.02, "#e6eef7");
  } else if (id === "push6") {
    kit.of("#c9d1d4", "stainless").block([l, r], [-b, -t], [3.1, 3.5], 0.3);
    kit.of("#1b1f21").block([l, r], [-b, -t], [0.3, 3.1], 0.3).drum([mx, my], 1.75, [3.5, tall], 0.2);
    for (const [x, y] of [[-2.2, -2.2], [2.2, -2.2], [2.2, 2.2], [-2.2, 2.2]]) kit.of("#2a2f31").drum([mx + x, my + y], 0.45, [3.5, 3.7], 0, 14);
  } else if (id === "srd") {
    kit.of("#2467c0", "painted").block([l, r], [-b, -t], [0.3, tall], 0.6, 0.4);
    print(kit, "RELAY", [mx, my + 3], 13, 2.4, tall + 0.02, "#eaf1fa");
    print(kit, "SRD-05VDC", [mx, my - 1], 13, 1.5, tall + 0.02, "#eaf1fa");
    print(kit, "10A 250VAC", [mx, my - 4], 13, 1.3, tall + 0.02, "#eaf1fa");
  } else if (id === "cr2032") {
    const rad = Math.min(r - l, b - t) / 2;
    kit.of("#24292b").turned([mx, my, 0.2], [mx, my, 1], [[0, 0], [rad, 0], [rad, 4.4], [rad - 1.2, 4.4], [rad - 1.2, 1.4], [0, 1.4]], false, 56);
    kit.of("#c9d1d4", "stainless").drum([mx, my], 10, [1.7, 4.8], 0.35, 56).block([mx - rad, mx - rad + 7], [my - 2.6, my + 2.6], [4.8, 5.2], 0.4);
    print(kit, "CR2032", [mx + 1.5, my + 1.4], 11, 2, 4.82, "#6b7579");
    print(kit, "3V", [mx + 1.5, my - 2.4], 6, 2, 4.82, "#6b7579");
  } else if (id === "screws") {
    kit.of("#2a8f58", "painted").block([l, r], [-b, -t], [0.2, 7.5], 0.2).block([l, r], [my - 3, my + 3], [7.5, tall], 0.2, 0.3);
    for (const [x, y] of pins) {
      kit.of("#c9d1d4", "tin").drum([x, y], 1.9, [tall - 0.6, tall + 0.05], 0.1, 28);
      kit.of("#4b5357", "painted").strips([{ points: [[x - 1.4, y - 0.4], [x + 1.4, y + 0.4]], width: 0.5 }], tall + 0.07);
      kit.of("#0d1112").block([x - 1.7, x + 1.7], [-b - 0.03, -b + 0.4], [1.2, 5]);
      kit.of("#c9d1d4", "tin").block([x - 1.5, x + 1.5], [-b, -b + 0.5], [1.3, 1.9]);
    }
  } else if (id === "header") {
    kit.of(BLACK).block([l, r], [-b, -t], [0, 2.5], 0.3);
    for (const [x, y] of pins) kit.of("#d9b04c", "gold").block([x - 0.32, x + 0.32], [y - 0.32, y + 0.32], [2.5, tall], 0, 0.15);
  } else if (id.startsWith("wires")) {
    const wide = id === "wiresBig" ? 1.6 : 0.75;
    pads.forEach((pad, k) => {
      const [x, y] = flat(pad.at);
      const colour = pad.pin === "plus" || pad.pin === "vcc" ? "#cc3328" : pad.pin === "minus" || pad.pin === "gnd" ? "#1d2123" : ["#cc3328", "#1d2123", "#d9a51f", "#2867c4", "#2f9a55", "#e8ecec", "#8b4fb8"][k % 7];
      lead.turned([x, y, -0.2], [x, y, 1], [[Math.min(...pad.size) * 0.46, 0], [Math.min(...pad.size) * 0.3, 0.5], [wide * 0.6, 1.1], [0, 1.1]], false, 18);
      lead.turned([x, y, -thick], [x, y, -thick - 1], [[Math.min(...pad.size) * 0.46, 0], [wide * 0.5, 0.9], [0, 0.9]], false, 18);
      kit.of(colour, "rubber").wire(Array.from({ length: 9 }, (_, n): P3 => { const a = n / 8; return [x, y + 9 * a * a * wide * 1.3, 0.9 + 7 * wide * Math.sin(a * 1.5)]; }), wide, 14);
    });
  } else if (id === "pico") module(kit, foot, "#1b7145", 8.5, (z) => {
    usb(kit, -t, z);
    kit.of(BLACK).block([-3.5, 3.5], [-6.5, 0.5], [z, z + 0.9], 0.1, 0.1).block([-6, -3], [9, 13], [z, z + 0.8], 0.1, 0.1).block([2, 5], [5, 8], [z, z + 0.8], 0.1, 0.1);
    print(kit, "RP2040", [0, -3], 5.4, 1.1, z + 0.92, "#a9afb2");
    kit.of("#f0f3f3", "painted").block([2.6, 5.6], [15, 19], [z, z + 1.8], 0.3, 0.2);
    print(kit, "PICO", [0, -b + 9], 10, 1.8, z + 0.02, "#f2f5f5");
  });
  else if (id === "esp32") module(kit, foot, "#17191b", 8.5, (z) => {
    usb(kit, -b + 4.4, z);
    kit.of("#0d0f10", "painted").block([-9, 9], [-t - 25.5, -t], [z, z + 0.8]);
    kit.of("#c9d1d4", "stainless").block([-8, 8], [-t - 24.5, -t - 6.5], [z + 0.8, z + 3], 0.4, 0.2);
    print(kit, "ESP32", [0, -t - 14], 12, 2.4, z + 3.02, "#5a6468");
    print(kit, "WI-FI + BT", [0, -t - 18], 12, 1.2, z + 3.02, "#5a6468");
    kit.of("#d9b04c", "gold").strips([{ points: [[-7.5, -t - 5.5], [-7.5, -t - 1], [-4.5, -t - 1], [-4.5, -t - 4.5], [-1.5, -t - 4.5], [-1.5, -t - 1], [1.5, -t - 1], [1.5, -t - 4.5], [4.5, -t - 4.5], [4.5, -t - 1], [7.5, -t - 1]], width: 0.6 }], z + 0.82);
    kit.of(BLACK).block([-6, -1], [-t - 34, -t - 29], [z, z + 0.9], 0.1, 0.1).block([3, 6.5], [-t - 34, -t - 28], [z, z + 1.6], 0.1, 0.1);
    for (const x of [-7.5, 7.5]) { kit.of("#c9d1d4", "stainless").block([x - 1.8, x + 1.8], [-b + 2, -b + 5], [z, z + 1.5]); kit.of(BLACK).drum([x, -b + 3.5], 0.8, [z + 1.5, z + 2], 0, 18); }
  });
  else if (id === "a4988") module(kit, foot, "#8d1f2a", 8.5, (z) => { kit.of(BLACK).block([-2.5, 2.5], [-2.5, 2.5], [z, z + 0.9], 0.1, 0.1); kit.of("#c9d1d4", "tin").drum([4.4, -7.4], 1.5, [z, z + 1], 0.1, 24); print(kit, "A4988", [0, 0], 4.4, 1, z + 0.92, "#a9afb2"); });
  else if (id === "uno") for (const [x, y] of pins) lead.bar([x, y, -thick - 9], [x, y, 0.5], 0.32, 0.32, 8);
  else if (!through) {
    chip(kit, foot, label);
    if (id === "sot223") lead.block([1.5, 3.6], [-1.5, 1.5], [0, 0.25]);
  } else kit.of(BLACK).block([l, r], [-b, -t], [0.2, Math.max(1, tall)], 0.3, 0.2);
  return kit.bits();
}

/** All parts that have a place on the board, each with where it stands. */
export function standing(laid: Laid, own: readonly OwnPart[]): Stood[] {
  const { board, items } = laid;
  return items.filter((item) => !item.waiting).map((item) => {
    const spot = (x: number, y: number): P2 => { const [a, b] = onBoard(item.place, [x, -y]); return [a, -b]; };
    const [o, ex, ey] = [spot(0, 0), spot(1, 0), spot(0, 1)];
    const up = item.place.side === "bottom" ? -1 : 1;
    return {
      item: item.id, bits: bodyOf(item, own, board.thick),
      pose: { r: [[ex[0] - o[0], ey[0] - o[0], 0], [ex[1] - o[1], ey[1] - o[1], 0], [0, 0, up]], t: [o[0], o[1], up > 0 ? board.thick : 0] } as Pose,
    };
  });
}
/** The bare board: its rim and the walls of its holes, and its two faces to print on. */
export function plate({ board, pads }: Laid): { rim: Bit[]; top: Bit["mesh"]; bottom: Bit["mesh"]; box: [number, number, number, number] } {
  const line = outline(board).map(flat);
  const bores = pads.filter((pad) => pad.hole);
  const holes = [
    ...board.holes.map((hole) => loop(hole.across / 2, flat(hole.at), 28)),
    ...bores.map((pad) => loop(pad.hole / 2, flat(pad.at), 14)),
    ...(board.middle ? [middleRing(board).map(flat)] : []),
  ];
  const kit = new Kit();
  kit.of("#b9b27a", "fr4").prism(line, holes, [0, board.thick], false);
  // A board with one layer has no metal in its holes.
  if (board.layers > 1) for (const pad of bores) { const [x, y] = flat(pad.at); kit.of("#d9b04c", "gold").turned([x, y, -0.02], [x, y, board.thick], [[pad.hole / 2 - 0.03, board.thick + 0.04], [pad.hole / 2 - 0.03, 0]], false, 14); }
  const [xs, ys] = [line.map(([x]) => x), line.map(([, y]) => y)];
  return { rim: kit.bits(), top: new Solid().sheet(line, holes, board.thick, true).done(), bottom: new Solid().sheet(line, holes, 0, false).done(), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
}
