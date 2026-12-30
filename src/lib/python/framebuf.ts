import { fn } from "./builtins";
import { Arr, Bytes, Cls, List, Mod, Thing, Tuple, type Value } from "./values";
import type { Vm } from "./vm";

/** Drawing into memory, as MicroPython's framebuf does it, dot for dot (extmod/modframebuf.c, MIT licence). */
interface Fb { buf: number[]; w: number; h: number; kind: number; stride: number }
const [VLSB, RGB565, GS4, HLSB, HMSB, GS2, GS8] = [0, 1, 2, 3, 4, 5, 6];
/** font_petme128_8x8 of MicroPython: 96 letters of eight columns, the lowest bit on top. */
const FONT = "00000000000000000000004f4f0000000007070000070700147f7f14147f7f1400242e6b6b3a1200006333180c66630000327f4d4d777250000000040603010000001c3e63410000000041633e1c0000082a3e1c1c3e2a080008083e3e080800000080e0600000000008080808080800000000606000000000406030180c0602003e7f49457f3e000040447f7f40400000627351494f460000226349497f360000181814167f7f1000276745457d3900003e7f49497b3200000303797d07030000367f49497f360000266f49497f3e000000002424000000000080e46400000000081c3663414100001414141414140000414163361c080000020351590f0600003e7f414d4f2e00007c7e0b0b7e7c00007f7f49497f3600003e7f4141632200007f7f41633e1c00007f7f4949414100007f7f0909010100003e7f41497b3a00007f7f08087f7f000000417f7f410000002060417f3f0100007f7f1c36634100007f7f4040404000007f7f060c067f7f007f7f0e1c7f7f00003e7f41417f3e00007f7f09090f0600001e3f21617f5e00007f7f19396f460000266f49497b32000001017f7f010100003f7f40407f3f00001f3f60603f1f00007f7f3018307f7f0063771c1c77630000070f78780f0700006171594d47430000007f7f414100000002060c18306040000041417f7f000000080c06060c0800c0c0c0c0c0c0c0c0000001030604000000207454547c7800007f7f44447c380000387c44446c280000387c44447f7f0000387c54545c580000087e7f090302000098bca4a4fc7c00007f7f04047c78000000007d7d0000000040c08080fd7d00007f7f30386c44000000417f7f400000007c7c1830187c7c007c7c04047c780000387c44447c380000fcfc24243c180000183c2424fcfc00007c7c04040c080000485c545474200004043f7f44642000003c7c40407c3c00001c3c60603c1c00001c7c3018307c1c00446c38386c4400009cbca0a0fc7c00004464745c4c44000008083e77414100000000ffff000000004141773e0808000002030103020301aa55aa55aa55aa55";
const column = (letter: number, k: number) => parseInt(FONT.substr((letter * 8 + k) * 2, 2), 16);

function put(f: Fb, x: number, y: number, col: number) {
  if (x < 0 || y < 0 || x >= f.w || y >= f.h) return;
  const { buf, stride, kind } = f;
  const on = (at: number, bit: number) => { buf[at] = (buf[at] & ~(1 << bit)) | (col ? 1 << bit : 0); };
  if (kind === VLSB) on((y >> 3) * stride + x, y & 7);
  else if (kind === HLSB || kind === HMSB) on((x + y * stride) >> 3, kind === HMSB ? x & 7 : 7 - (x & 7));
  else if (kind === RGB565) { const at = 2 * (x + y * stride); buf[at] = col & 255; buf[at + 1] = (col >> 8) & 255; } else if (kind === GS8) buf[x + y * stride] = col & 255;
  else if (kind === GS4) { const at = (x + y * stride) >> 1; buf[at] = x % 2 ? (col & 15) | (buf[at] & 0xf0) : ((col & 15) << 4) | (buf[at] & 15); } else { const at = (x + y * stride) >> 2; const by = (x & 3) << 1; buf[at] = ((col & 3) << by) | (buf[at] & ~(3 << by)); }
}
function get({ buf, stride, kind }: Fb, x: number, y: number): number {
  if (kind === VLSB) return (buf[(y >> 3) * stride + x] >> (y & 7)) & 1;
  if (kind === HLSB || kind === HMSB) return (buf[(x + y * stride) >> 3] >> (kind === HMSB ? x & 7 : 7 - (x & 7))) & 1;
  if (kind === RGB565) { const at = 2 * (x + y * stride); return buf[at] | (buf[at + 1] << 8); }
  if (kind === GS8) return buf[x + y * stride];
  if (kind === GS4) return x % 2 ? buf[(x + y * stride) >> 1] & 15 : buf[(x + y * stride) >> 1] >> 4;
  return (buf[(x + y * stride) >> 2] >> ((x & 3) << 1)) & 3;
}
function fill(f: Fb, x: number, y: number, w: number, h: number, col: number) {
  for (let v = Math.max(0, y); v < Math.min(f.h, y + h); v += 1) for (let u = Math.max(0, x); u < Math.min(f.w, x + w); u += 1) put(f, u, v, col);
}
function line(f: Fb, x1: number, y1: number, x2: number, y2: number, col: number) {
  let [dx, dy, sx, sy] = [Math.abs(x2 - x1), Math.abs(y2 - y1), x2 - x1 > 0 ? 1 : -1, y2 - y1 > 0 ? 1 : -1];
  const steep = dy > dx;
  let [a, b] = steep ? [y1, x1] : [x1, y1];
  if (steep) [dx, dy, sx, sy] = [dy, dx, sy, sx];
  let e = 2 * dy - dx;
  for (let k = 0; k < Math.min(dx, 70000); k += 1) {
    if (steep) put(f, b, a, col); else put(f, a, b, col);
    while (e >= 0) { b += sy; e -= 2 * dx; }
    a += sx;
    e += 2 * dy;
  }
  put(f, x2, y2, col);
}
function ellipse(f: Fb, cx: number, cy: number, rx: number, ry: number, col: number, solid: boolean, mask: number) {
  const dot = (x: number, y: number) => {
    for (const [bit, right, up] of [[1, true, true], [2, false, true], [4, false, false], [8, true, false]] as const) {
      if (!(mask & bit)) continue;
      const v = up ? cy - y : cy + y;
      if (solid) fill(f, right ? cx : cx - x, v, x + 1, 1, col); else put(f, right ? cx + x : cx - x, v, col);
    }
  };
  if (!rx && !ry) { if (mask) put(f, cx, cy, col); return; }
  const [aa, bb] = [2 * rx * rx, 2 * ry * ry];
  let [x, y, xc, yc, e, sx, sy] = [rx, 0, ry * ry * (1 - 2 * rx), rx * rx, 0, bb * rx, 0];
  while (sx >= sy) { dot(x, y); y += 1; sy += aa; e += yc; yc += aa; if (2 * e + xc > 0) { x -= 1; sx -= bb; e += xc; xc += bb; } }
  [x, y, xc, yc, e, sx, sy] = [0, ry, ry * ry, rx * rx * (1 - 2 * ry), 0, 0, aa * ry];
  while (sx <= sy) { dot(x, y); x += 1; sx += bb; e += xc; xc += bb; if (2 * e + yc > 0) { y -= 1; sy -= aa; e += yc; yc += aa; } }
}
function poly(f: Fb, x: number, y: number, p: number[], col: number, solid: boolean) {
  const n = p.length >> 1;
  if (!n) return;
  const edges = Array.from({ length: n }, (_, k) => { const [a, b] = [k ? n - k : 0, n - 1 - k]; return [p[2 * a], p[2 * a + 1], p[2 * b], p[2 * b + 1]]; });
  if (!solid) { for (const [a, b, c, d] of edges) line(f, x + a, y + b, x + c, y + d, col); return; }
  const tall = p.filter((_, k) => k % 2 && k < 2 * n);
  for (let row = Math.max(Math.min(...tall), -y); row <= Math.min(Math.max(...tall), f.h - y); row += 1) {
    const nodes: number[] = [];
    for (const [a, b, c, d] of edges) {
      if (b !== d && ((b > row && d <= row) || (b <= row && d > row))) nodes.push(Math.trunc((32 * a + Math.trunc((32 * (c - a) * (row - b)) / (d - b)) + 16) / 32));
      else if (row === Math.max(b, d)) { if (b < d) put(f, x + c, y + d, col); else if (d < b) put(f, x + a, y + b, col); else line(f, x + a, y + b, x + c, y + d, col); }
    }
    nodes.sort((a, b) => a - b);
    for (let k = 0; k + 1 < nodes.length; k += 2) fill(f, x + nodes[k], y + row, nodes[k + 1] - nodes[k] + 1, 1, col);
  }
}

export function framebuf(vm: Vm): Mod {
  const mod = new Mod("framebuf");
  const cls = new Cls("FrameBuffer", [vm.kinds.object]);
  mod.d.set("FrameBuffer", cls);
  const bytes = (v: Value): number[] => { const raw = vm.raw(v); if (raw instanceof Bytes) return raw.d; if (raw instanceof Thing && Array.isArray((raw.data as { d?: number[] })?.d)) return (raw.data as { d: number[] }).d; throw vm.error("TypeError", "object with buffer protocol required"); };
  const make = (args: Value[]): Fb => {
    const buf = bytes(args[0]);
    const [w, h, kind] = args.slice(1, 4).map((v) => vm.int(v));
    let stride = args.length > 4 ? vm.int(args[4]) : w;
    let deep = h;
    let bits = 1;
    if (w < 1 || h < 1 || w > 0xffff || h > 0xffff || stride < w || kind < 0 || kind > GS8) throw vm.error("ValueError", "");
    if (kind === VLSB) deep = (h + 7) & ~7;
    else if (kind === HLSB || kind === HMSB) stride = (stride + 7) & ~7;
    else if (kind === GS2) { stride = (stride + 3) & ~3; bits = 2; } else if (kind === GS4) { stride = (stride + 1) & ~1; bits = 4; } else bits = kind === GS8 ? 8 : 16;
    if ((deep - 1) * stride + (kind === VLSB ? stride : w) > (buf.length * 8) / bits) throw vm.error("ValueError", "");
    return { buf, w, h, kind, stride };
  };
  cls.make = (_, args) => { if (args.length < 4 || args.length > 5) throw vm.error("TypeError", args.length < 4 ? "function missing 4 required positional arguments" : "function expected at most 5 arguments"); return new Thing(cls, make(args)); };
  const from = (v: Value): Fb => { const raw = vm.raw(v); if (raw instanceof Thing && raw.cls === cls) return raw.data as Fb; if (raw instanceof Tuple || raw instanceof List) return make(raw.a); throw vm.error("TypeError", "object with buffer protocol required"); };
  /** About a tenth of a microsecond for each dot, as the C code takes on a Pico. */
  const on = (name: string, least: number, most: number, f: (f: Fb, n: number[], args: Value[]) => Value | void) => cls.d.set(name, fn(name, least + 1, most + 1, (_, [self, ...args]) => {
    const fb = from(self);
    return f(fb, args.map((v) => { const raw = vm.raw(v); return typeof raw === "number" || typeof raw === "boolean" ? Number(raw) : 0; }), args) ?? null;
  }, 6));
  const took = (dots: number) => { vm.time += dots * 6e-8 * vm.board.slow; };
  on("fill", 1, 1, (f, [c]) => { fill(f, 0, 0, f.w, f.h, c); took((f.w * f.h) / 4); });
  on("fill_rect", 5, 5, (f, [x, y, w, h, c]) => { fill(f, x, y, w, h, c); took(Math.max(0, w * h)); });
  on("rect", 5, 6, (f, [x, y, w, h, c, solid]) => {
    if (solid) fill(f, x, y, w, h, c);
    else { fill(f, x, y, w, 1, c); fill(f, x, y + h - 1, w, 1, c); fill(f, x, y, 1, h, c); fill(f, x + w - 1, y, 1, h, c); }
    took(solid ? w * h : 2 * (w + h));
  });
  on("pixel", 2, 3, (f, [x, y, c], args) => { if (args.length > 2) { put(f, x, y, c); return null; } return x >= 0 && y >= 0 && x < f.w && y < f.h ? get(f, x, y) : null; });
  on("hline", 4, 4, (f, [x, y, w, c]) => { fill(f, x, y, w, 1, c); took(w); });
  on("vline", 4, 4, (f, [x, y, h, c]) => { fill(f, x, y, 1, h, c); took(h); });
  on("line", 5, 5, (f, [a, b, c, d, col]) => { line(f, a, b, c, d, col); took(2 * Math.max(Math.abs(c - a), Math.abs(d - b))); });
  on("ellipse", 5, 7, (f, [x, y, rx, ry, c, solid, mask], args) => { ellipse(f, x, y, Math.min(rx, 4000), Math.min(ry, 4000), c, Boolean(solid), args.length > 6 ? mask & 15 : 15); took(solid ? 4 * rx * ry : 8 * (rx + ry)); });
  on("poly", 4, 5, (f, [x, y, , c, solid], args) => { const list = vm.raw(args[2]); if (!(list instanceof Arr) && !(list instanceof Bytes)) throw vm.error("TypeError", "object with buffer protocol required"); poly(f, x, y, list instanceof Bytes ? list.d : list.a.map((v) => vm.int(v)), c, Boolean(solid)); });
  on("scroll", 2, 2, (f, [dx, dy]) => {
    if (Math.abs(dx) >= f.w || Math.abs(dy) >= f.h) return;
    const [xs, ys] = [dx < 0 ? [0, f.w + dx, 1] : [f.w - 1, dx - 1, -1], dy < 0 ? [0, f.h + dy, 1] : [f.h - 1, dy - 1, -1]];
    for (let y = ys[0]; y !== ys[1]; y += ys[2]) for (let x = xs[0]; x !== xs[1]; x += xs[2]) put(f, x, y, get(f, x - dx, y - dy));
    took(2 * f.w * f.h);
  });
  on("blit", 3, 5, (f, [, x, y, key], args) => {
    const source = from(args[0]);
    const colours = args.length > 4 && args[4] !== null ? from(args[4]) : null;
    for (let v = Math.max(0, -y); v < source.h && v + y < f.h; v += 1) for (let u = Math.max(0, -x); u < source.w && u + x < f.w; u += 1) {
      let col = get(source, u, v);
      if (colours) col = get(colours, col, 0);
      if (args.length < 4 || col !== key) put(f, u + x, v + y, col);
    }
    took(2 * source.w * source.h);
  });
  on("text", 3, 4, (f, [, x, y, c], args) => {
    const text = vm.raw(args[0]);
    if (typeof text !== "string") throw vm.error("TypeError", `can't convert '${vm.name(text)}' object to str implicitly`);
    [...new TextEncoder().encode(text)].forEach((byte, n) => {
      const letter = (byte < 32 || byte > 127 ? 127 : byte) - 32;
      for (let k = 0; k < 8; k += 1) for (let bits = column(letter, k), row = 0; bits; bits >>= 1, row += 1) if (bits & 1) put(f, x + n * 8 + k, y + row, args.length > 3 ? c : 1);
    });
    took(text.length * 64);
  });
  for (const [name, v] of [["MVLSB", VLSB], ["MONO_VLSB", VLSB], ["RGB565", RGB565], ["GS2_HMSB", GS2], ["GS4_HMSB", GS4], ["GS8", GS8], ["MONO_HLSB", HLSB], ["MONO_HMSB", HMSB]] as const) mod.d.set(name, v);
  mod.d.set("FrameBuffer1", fn("FrameBuffer1", 3, 4, (_, args) => new Thing(cls, make([...args.slice(0, 3), VLSB, ...args.slice(3)]))));
  return mod;
}
