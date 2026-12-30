import { describe, expect, it } from "vitest";
import { apply, less, looks, size, Tree, turned, type M3, type Piece, type Touch, type V3 } from "./tree";

const ONE: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const box = (mass: number, [x, y, z]: V3, more: Partial<Piece> = {}): Piece => ({ on: -1, at: [0, 0, 0], stands: ONE, pin: [0, 0, 1], mass, mid: [0, 0, 0], round: [(mass * (y * y + z * z)) / 12, (mass * (x * x + z * z)) / 12, (mass * (x * x + y * y)) / 12], low: -1e9, high: 1e9, start: 0, ...more });
const energy = (tree: Tree) => tree.pieces.reduce((sum, piece, k) => {
  const v = tree.speedAt(k, tree.mids[k]);
  const w = tree.spinOf(k);
  const R = tree.axes[k];
  const own = [0, 3, 6].map((_, c) => R[c] * w[0] + R[3 + c] * w[1] + R[6 + c] * w[2]);
  return sum + 0.5 * piece.mass * size(v) ** 2 + 0.5 * own.reduce((all, one, c) => all + piece.round[c] * one * one, 0) + piece.mass * 9.81 * tree.mids[k][2];
}, 0);
/** The corners of a box against a flat floor. */
const floor = (tree: Tree, [x, y, z]: V3, rub: number, out: V3 = [0, 0, 1]): Touch[] => [1, -1].flatMap((a) => [1, -1].flatMap((b) => [1, -1].flatMap((c) => {
  const spot = tree.spot(0, [(a * x) / 2, (b * y) / 2, (c * z) / 2]);
  const deep = -(spot[0] * out[0] + spot[1] * out[1] + spot[2] * out[2]);
  return deep > -0.01 ? [{ key: `${a}${b}${c}`, piece: 0, spot, out, deep, rub }] : [];
})));

describe("stiff pieces on pins", () => {
  it("falls as anything falls, turning or not", () => {
    const tree = new Tree([box(2, [0.1, 0.2, 0.3])], [0, 0, 0], ONE);
    tree.start([1, 0, 0, 3, 1, 2]);
    for (let k = 0; k < 1000; k += 1) tree.step(1e-3);
    expect(tree.place[0]).toBeCloseTo(1, 6);
    expect(tree.place[2]).toBeCloseTo(-4.905, 1);
  });
  it("keeps its energy and its spin when nothing touches it, with arms that flap", () => {
    const arm = (on: number, at: V3, pin: V3, start: number) => box(0.3, [0.2, 0.02, 0.02], { on, at, pin, mid: [0.1, 0, 0], start });
    const tree = new Tree([box(1, [0.2, 0.1, 0.05]), arm(0, [0.1, 0, 0], [0, -1, 0], 0.4), arm(1, [0.2, 0, 0], [0, 0, 1], 0.7), arm(0, [-0.1, 0, 0], [1, 0, 0], 0)], [0, 0, 1], ONE);
    tree.start([0.2, -0.1, 3, 2, 1, -3, 4, -5, 2]);
    const [before, spin] = [energy(tree), () => tree.pieces.reduce((sum, piece, k) => { const v = tree.speedAt(k, tree.mids[k]); return [sum[0] + piece.mass * v[0], sum[1] + piece.mass * v[1]] as [number, number]; }, [0, 0] as [number, number])];
    const [px, py] = spin();
    for (let k = 0; k < 5000; k += 1) tree.step(1e-4);
    expect(energy(tree)).toBeCloseTo(before, 1);
    expect(spin()[0]).toBeCloseTo(px, 2);
    expect(spin()[1]).toBeCloseTo(py, 2);
  });
  it("swings like a pendulum", () => {
    // A heavy block that hardly moves, and a thin rod under it: half a swing takes π·√(2·long / 3·g).
    const tree = new Tree([box(1e6, [1, 1, 1]), box(0.1, [0.3, 1e-3, 1e-3], { on: 0, at: [0, 0, 0], pin: [0, -1, 0], mid: [0.15, 0, 0], start: -Math.PI / 2 + 0.05 })], [0, 0, 0], ONE);
    const from = tree.angles[1];
    let t = 0;
    const hang = { piece: 0, spot: [0, 0, 0] as V3, force: [0, 0, (1e6 + 0.1) * 9.81] as V3 };
    for (; t < 2; t += 1e-3) { tree.step(1e-3, { push: [hang] }); if (tree.speeds[6] > 0) break; }
    expect(t).toBeCloseTo(Math.PI * Math.sqrt((2 * 0.3) / (3 * 9.81)), 2);
    expect(from).toBeGreaterThan(-Math.PI / 2);
  });
  it("leans round like a top", () => {
    // A fast disc on one end of a light rod goes round at m·g·r / (I·ω).
    const wheel: Piece = { ...box(1, [0, 0, 0]), mid: [0.1, 0, 0], round: [0.002, 0.001, 0.001] };
    const tree = new Tree([wheel], [0, 0, 0], ONE);
    tree.start([0, 0, 0, 600, 0, 0]);
    const pivot = (): Touch[] => [1, 2, 3].map((k) => ({ key: `p${k}`, piece: 0, spot: tree.pins[0], out: [[0, 0, 1], [1, 0, 0], [-1, 0, 0]][k - 1] as unknown as V3, deep: 0, rub: k === 1 ? 100 : 0 }));
    for (let k = 0; k < 5000; k += 1) tree.step(1e-4, { touches: pivot() });
    const way = Math.atan2(tree.axes[0][3], tree.axes[0][0]);
    expect(way).toBeCloseTo((0.5 * 1 * 9.81 * 0.1) / (0.002 * 600), 1);
  });
  it("stays on a slope until it is too steep for it to hold, and then slides", () => {
    const slide = (steep: number, rub: number) => {
      const out: V3 = [-Math.sin(steep), 0, Math.cos(steep)];
      const stand = turned([0, -1, 0], steep);
      const tree = new Tree([box(1, [0.2, 0.2, 0.05])], apply(stand, [0, 0, 0.025]), stand);
      for (let k = 0; k < 1000; k += 1) tree.step(1e-3, { touches: floor(tree, [0.2, 0.2, 0.05], rub, out) });
      return size(less(tree.place, apply(stand, [0, 0, 0.025])));
    };
    expect(slide(Math.atan(0.45), 0.5)).toBeLessThan(0.002);
    const a = Math.atan(0.6);
    expect(slide(a, 0.3)).toBeCloseTo(0.5 * 9.81 * (Math.sin(a) - 0.3 * Math.cos(a)), 1);
  });
  it("lands from a fall and stays there, with its weight on the floor", () => {
    const tree = new Tree([box(3, [0.3, 0.2, 0.1])], [0, 0, 0.3], turned([1, 0, 0], 0.1));
    for (let k = 0; k < 2000; k += 1) tree.step(1e-3, { touches: floor(tree, [0.3, 0.2, 0.1], 0.6) });
    expect(tree.place[2]).toBeCloseTo(0.05, 3);
    expect(Math.abs(looks(tree.axes[0]).side)).toBeLessThan(0.01);
    expect([...tree.pushed.values()].reduce((sum, item) => sum + item[2], 0)).toBeCloseTo(3 * 9.81, 1);
  });
  it("turns itself against what it turns", () => {
    const tree = new Tree([box(1, [0.1, 0.1, 0.1]), box(0.5, [0.1, 0.1, 0.02], { on: 0, at: [0, 0, 0.1] })], [0, 0, 0], ONE);
    for (let k = 0; k < 100; k += 1) tree.step(1e-3, { turns: [{ piece: 1, heavy: 0, gain: 0.01 * 1e-3 }] });
    const [a, b] = [tree.pieces[0].round[2], tree.pieces[1].round[2]];
    expect(tree.spinOf(0)[2] * a).toBeCloseTo(-tree.spinOf(1)[2] * b, 8);
    expect(tree.spinOf(1)[2] * b).toBeCloseTo(0.001, 6);
  });
});
