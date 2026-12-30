import type { OutlinePoint } from "./types";

export type P2 = [number, number];
export const MAX_POINTS = 200;
/** How far a point may lie from the middle, in millimetres. */
export const DRAWN_MOST = 1000;
/** What a new drawing starts from: a small house, easy to change. */
export const startOutline = (): OutlinePoint[] => [{ x: -20, y: -15, r: 3 }, { x: 20, y: -15, r: 3 }, { x: 20, y: 5, r: 3 }, { x: 0, y: 20, r: 6 }, { x: -20, y: 5, r: 3 }];
/** For one that is spun: a small bowl seen from the side, right of the line it turns about. */
export const startProfile = (): OutlinePoint[] => [{ x: 0, y: 0, r: 0 }, { x: 14, y: 0, r: 2 }, { x: 22, y: 20, r: 0 }, { x: 19, y: 20, r: 0 }, { x: 12, y: 3, r: 2 }, { x: 0, y: 3, r: 0 }];

const plain = (points: [number, number, number?][]): OutlinePoint[] => points.map(([x, y, r = 0]) => ({ x, y, r }));
/** Drawings to start from. The last two are made to be spun. */
export const READY = {
  box: () => plain([[-20, -10, 2], [20, -10, 2], [20, 10, 2], [-20, 10, 2]]),
  ell: () => plain([[-20, -20], [20, -20], [20, -12], [-12, -12, 4], [-12, 20], [-20, 20]]),
  tee: () => plain([[-4, -20], [4, -20], [4, 12, 3], [20, 12], [20, 20], [-20, 20], [-20, 12], [-4, 12, 3]]),
  star: () => plain(Array.from({ length: 10 }, (_, i): [number, number, number] => { const a = Math.PI / 2 + (i * Math.PI) / 5; const r = i % 2 ? 9 : 20; return [Math.round(r * Math.cos(a) * 100) / 100, Math.round(r * Math.sin(a) * 100) / 100, 0.5]; })),
  arrow: () => plain([[-20, -5], [2, -5], [2, -14], [20, 0, 1], [2, 14], [2, 5], [-20, 5]]),
  bowl: () => startProfile(),
  knob: () => plain([[0, 0], [8, 0, 1], [8, 6, 2], [14, 12, 4], [14, 20, 4], [0, 22]]),
} as const;
export type ReadyId = keyof typeof READY;

const area2 = (loop: readonly P2[]) => loop.reduce((sum, [x, y], i) => { const [u, v] = loop[(i + 1) % loop.length]; return sum + x * v - u * y; }, 0);
export const areaOf = (loop: readonly P2[]): number => Math.abs(area2(loop)) / 2;

/** How large the round of this corner can be, so that it stays within half of each side beside it. */
export function mostRound(points: readonly OutlinePoint[], i: number): number {
  const n = points.length;
  const [a, b, c] = [points[(i + n - 1) % n], points[i], points[(i + 1) % n]];
  const [u, v] = [[a.x - b.x, a.y - b.y], [c.x - b.x, c.y - b.y]];
  const [p, q] = [Math.hypot(u[0], u[1]), Math.hypot(v[0], v[1])];
  if (p < 1e-9 || q < 1e-9) return 0;
  const angle = Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (p * q))));
  return angle > Math.PI - 1e-6 || angle < 1e-6 ? 0 : (Math.min(p, q) / 2) * Math.tan(angle / 2);
}

/** The drawn line as many short straight ones, always going round to the left. */
export function loopOf(points: readonly OutlinePoint[], smooth: boolean): P2[] {
  const n = points.length;
  const out: P2[] = [];
  const add = (x: number, y: number) => { const last = out[out.length - 1]; if (!last || Math.hypot(last[0] - x, last[1] - y) > 1e-6) out.push([x, y]); };
  if (smooth && n > 2) {
    // A soft curve through every point. The knots are spread by the root of each distance, which keeps it from looping.
    const at = (i: number) => points[(i + 2 * n) % n];
    for (let i = 0; i < n; i += 1) {
      const p = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      const t = [0];
      for (let k = 1; k < 4; k += 1) t.push(t[k - 1] + Math.max(1e-6, Math.sqrt(Math.hypot(p[k].x - p[k - 1].x, p[k].y - p[k - 1].y))));
      const mix = (a: P2, b: P2, from: number, to: number, s: number): P2 => { const k = (s - from) / (to - from); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; };
      const q = p.map(({ x, y }): P2 => [x, y]);
      const steps = 16;
      for (let k = 0; k < steps; k += 1) {
        const s = t[1] + ((t[2] - t[1]) * k) / steps;
        const [a, b, c] = [mix(q[0], q[1], t[0], t[1], s), mix(q[1], q[2], t[1], t[2], s), mix(q[2], q[3], t[2], t[3], s)];
        const spot = mix(mix(a, b, t[0], t[2], s), mix(b, c, t[1], t[3], s), t[1], t[2], s);
        add(...spot);
      }
    }
  } else {
    for (let i = 0; i < n; i += 1) {
      const [a, b, c] = [points[(i + n - 1) % n], points[i], points[(i + 1) % n]];
      const r = Math.min(b.r, mostRound(points, i));
      if (r < 1e-4) { add(b.x, b.y); continue; }
      const [p, q] = [Math.hypot(a.x - b.x, a.y - b.y), Math.hypot(c.x - b.x, c.y - b.y)];
      const [u, v] = [[(a.x - b.x) / p, (a.y - b.y) / p], [(c.x - b.x) / q, (c.y - b.y) / q]];
      const half = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]))) / 2;
      const [back, out2] = [r / Math.tan(half), r / Math.sin(half)];
      const middle = [u[0] + v[0], u[1] + v[1]];
      const long = Math.hypot(middle[0], middle[1]);
      const [cx, cy] = [b.x + (middle[0] / long) * out2, b.y + (middle[1] / long) * out2];
      const from = Math.atan2(b.y + u[1] * back - cy, b.x + u[0] * back - cx);
      let sweep = Math.atan2(b.y + v[1] * back - cy, b.x + v[0] * back - cx) - from;
      if (sweep > Math.PI) sweep -= 2 * Math.PI;
      if (sweep < -Math.PI) sweep += 2 * Math.PI;
      const steps = Math.max(2, Math.ceil(Math.abs(sweep) / (Math.PI / 24)));
      for (let k = 0; k <= steps; k += 1) { const w = from + (sweep * k) / steps; add(cx + r * Math.cos(w), cy + r * Math.sin(w)); }
    }
  }
  while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 1e-6) out.pop();
  return area2(out) < 0 ? out.reverse() : out;
}

/** Does the line cross or touch itself somewhere? Then it has no clear inside. */
export function crosses(loop: readonly P2[]): boolean {
  const n = loop.length;
  const side = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const order = loop.map((a, i) => { const b = loop[(i + 1) % n]; return { i, a, b, low: Math.min(a[0], b[0]), high: Math.max(a[0], b[0]) }; }).sort((p, q) => p.low - q.low);
  for (let k = 0; k < n; k += 1) for (let m = k + 1; m < n && order[m].low <= order[k].high; m += 1) {
    const [p, q] = [order[k], order[m]];
    if (Math.abs(p.i - q.i) === 1 || Math.abs(p.i - q.i) === n - 1) continue;
    if (Math.max(p.a[1], p.b[1]) < Math.min(q.a[1], q.b[1]) || Math.max(q.a[1], q.b[1]) < Math.min(p.a[1], p.b[1])) continue;
    const [w, x, y, z] = [side(p.a, p.b, q.a), side(p.a, p.b, q.b), side(q.a, q.b, p.a), side(q.a, q.b, p.b)];
    if (((w >= 0 && x <= 0) || (w <= 0 && x >= 0)) && ((y >= 0 && z <= 0) || (y <= 0 && z >= 0)) && !(w === 0 && x === 0 && y === 0 && z === 0 && p.high < q.low)) return true;
  }
  return false;
}

export function boxOfLoop(loop: readonly P2[]): [P2, P2] {
  const [xs, ys] = [loop.map((p) => p[0]), loop.map((p) => p[1])];
  return [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]];
}
