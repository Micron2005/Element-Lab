import { describe, expect, it } from "vitest";
import { startBoard } from "../board/doc";
import { feetOf } from "../board/footprints";
import { lay } from "../board/netlist";
import { plate, standing } from "../board/solid";
import type { MeshData } from "../build/shape";
import { CATALOG } from "../circuit/catalog";
import { makePart } from "../circuit/doc";
import type { Circuit } from "../circuit/types";
import { loop, Solid } from "./solid";

const volume = ({ points: p, triangles: t }: MeshData) => {
  let sum = 0;
  for (let k = 0; k < t.length; k += 3) { const [a, b, c] = [t[k] * 6, t[k + 1] * 6, t[k + 2] * 6]; sum += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6; }
  return sum;
};
/** Every corner has to look the way its triangle faces, or light falls on it from the wrong side. */
const lit = ({ points: p, triangles: t }: MeshData) => {
  for (let k = 0; k < t.length; k += 3) {
    const at = [0, 1, 2].map((j) => Array.from(p.slice(t[k + j] * 6, t[k + j] * 6 + 6)));
    const [u, v] = [1, 2].map((j) => [0, 1, 2].map((x) => at[j][x] - at[0][x]));
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (Math.hypot(...n) < 1e-6) continue;
    for (const corner of at) if (n[0] * corner[3] + n[1] * corner[4] + n[2] * corner[5] < -1e-7) return false;
  }
  return true;
};
const near = (mesh: MeshData, right: number, share = 0.02) => { expect(lit(mesh)).toBe(true); expect(Math.abs(volume(mesh) / right - 1)).toBeLessThan(share); };

describe("bodies that are only looked at", () => {
  it("are closed, the right size and turned the right way out", () => {
    near(new Solid().block([-1, 2], [0, 4], [1, 3]).done(), 24, 1e-6);
    near(new Solid().block([0, 10], [0, 10], [0, 2], 1).done(), 200 - 2 * (4 - Math.PI));
    near(new Solid().block([0, 10], [0, 10], [0, 2], 1, 0.3).done(), 195, 0.02);
    near(new Solid().bar([1, 2, 3], [4, 6, 3], 0.5).done(), Math.PI * 0.25 * 5);
    near(new Solid().drum([3, 3], 2, [0, 5]).done(), Math.PI * 20);
    near(new Solid().ball([1, 1, 1], 2).done(), (4 / 3) * Math.PI * 8, 0.04);
    near(new Solid().tyre([0, 0, 0], [0, 1, 0], 5, 1).done(), 2 * Math.PI ** 2 * 5, 0.04);
    near(new Solid().prism([[0, 0], [0, 10], [10, 10], [10, 0]], [loop(2, [5, 5], 64)], [0, 1]).done(), 100 - 4 * Math.PI);
  });
});

describe("a finished board", () => {
  const boardOf = (kind: string, foot: string, side: "top" | "bottom") => {
    const def = CATALOG.find((item) => item.kind === kind)!;
    const part = makePart(kind, [], { id: "x", options: Object.fromEntries(def.options.map((item) => [item.key, item.values[0]])) });
    const circuit: Circuit = { v: 1, id: "c", name: "c", parts: [part], wires: [], own: [], tests: { kind: "none" } as unknown as Circuit["tests"] };
    return lay(circuit, startBoard({ size: [90, 90], places: { x: { at: [0, 0], turn: 90, side, foot } } }));
  };
  // A router and a phone have no legs, so they are never on a board.
  const all = CATALOG.filter((def) => def.pins(makePart(def.kind)).length).flatMap((def) => { const part = makePart(def.kind); return feetOf(part, []).map((foot) => [def.kind, foot] as const); });
  it.each(all.map(([kind, foot]) => [kind, foot.id, foot.tall] as const))("shows %s as %s at its own height", (kind, foot, tall) => {
    for (const side of ["top", "bottom"] as const) {
      const [stood] = standing(boardOf(kind, foot, side), []);
      expect(stood.bits.length).toBeGreaterThan(0);
      let high = 0;
      if (side === "top") for (const { mesh } of stood.bits) {
        expect(mesh.points.every(Number.isFinite)).toBe(true);
        expect(lit(mesh)).toBe(true);
        for (let k = 2; k < mesh.points.length; k += 6) high = Math.max(high, mesh.points[k]);
      }
      if (side === "top" && tall && !foot.startsWith("wires")) { expect(high).toBeLessThan(tall * 1.15 + 2); expect(high).toBeGreaterThan(tall * 0.75 - 0.3); }
      // Seen from below it is turned over, not mirrored.
      const { r } = stood.pose;
      expect(r[0][0] * r[1][1] * r[2][2] - r[0][1] * r[1][0] * r[2][2]).toBeCloseTo(1, 9);
      expect(r[2][2]).toBe(side === "top" ? 1 : -1);
    }
  });
  it("has a hole for every leg and a face on both sides", () => {
    const laid = boardOf("resistor", "ax025", "top");
    const { top, bottom, rim, box } = plate(laid);
    expect(box).toEqual([-45, -45, 45, 45]);
    const area = (mesh: MeshData) => { let sum = 0; for (let k = 0; k < mesh.triangles.length; k += 3) { const [a, b, c] = [0, 1, 2].map((j) => mesh.points.slice(mesh.triangles[k + j] * 6, mesh.triangles[k + j] * 6 + 2)); sum += ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; } return sum; };
    expect(area(top)).toBeGreaterThan(7900);
    expect(area(top)).toBeLessThan(8100);
    expect(area(bottom)).toBeCloseTo(-area(top), 3);
    expect(rim.every(({ mesh }) => mesh.points.every(Number.isFinite))).toBe(true);
    // Metal in the holes only where a board maker puts it.
    expect(rim.length).toBe(2);
    expect(plate({ ...laid, board: { ...laid.board, layers: 1 } }).rim).toHaveLength(1);
  });
});
