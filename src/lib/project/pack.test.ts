import { describe, expect, it } from "vitest";
import type { Hollow } from "./hollows";
import { goesIn, goesInTogether } from "./pack";
import type { Outline } from "./weights";

/**
 * Whether boards and batteries go into the room inside a part (E16 in docs/BUGS.md): each by itself, also at a slant, and all of them at once.
 * Every "yes" here is a lay-out that can be drawn, and its sizes are given beside it.
 */
const box = (x: number, y: number, z: number): Hollow => ({ id: "h", name: "H", shape: "box", inside: [x, y, z], volume: x * y * z, skin: 0, closed: false });
const tube = (bore: number, long: number): Hollow => ({ id: "h", name: "H", shape: "tube", inside: [bore, bore, long], volume: (Math.PI / 4) * bore ** 2 * long, skin: 0, closed: false });
const block = (a: number, b: number, c: number): Outline => ({ shape: "block", size: [a, b, c] });
const round = (long: number, across: number): Outline => ({ shape: "round", size: [long, across, across] });
/** An Arduino Uno, a 9 V block, a Raspberry Pi Pico, an AA cell and an 18650 cell, at the sizes the app counts with. */
const [uno, nine, pico, aa, cell] = [block(68.6, 53.4, 15), block(48.5, 26.5, 17.5), block(51, 21, 4), round(50.5, 14.5), round(65, 18.4)];

describe("several things in a box", () => {
  it("are tried on edge and turned a quarter, and not only lying flat", () => {
    // The board flat and the battery on its long edge beside it: 53.4 + 17.5 = 70.9 mm wide, 26.5 mm high.
    // Flat beside it the battery would need 53.4 + 26.5 = 79.9 mm, and on top of it 15 + 17.5 = 32.5 mm.
    expect(goesInTogether([uno, nine], box(70, 72, 28))).toBe("yes");
    expect(goesInTogether([uno, nine], box(70, 70.8, 28))).toBe("no");
    // The battery standing on its end behind the board: 68.6 + 17.5 = 86.1 mm long, 48.5 mm high.
    expect(goesInTogether([uno, nine], box(86.1, 54, 48.5))).toBe("yes");
    // Turned a quarter in the plane: the board lies across a room that is too short for it the other way.
    expect(goesInTogether([uno, nine], box(54, 86.1, 48.5))).toBe("yes");
  });

  it("three that only go in when one lies past the other two are found", () => {
    // 33 x 16 x 21 in the corner. 38 x 7 x 8 beside it along the long wall: 16 + 7 = 23 mm wide. 13 x 23 x 28 across the end: 38 + 13 = 51 mm long.
    // The first search puts the largest in a corner and cuts the room that is left into three: none of those three is long enough for the 38 mm.
    const things = [block(38, 7, 8), block(28, 13, 23), block(33, 16, 21)];
    expect(goesInTogether(things, box(52, 23, 28))).toBe("yes");
    // One millimetre shorter and the end piece has no place: 38 + 13 = 51 mm. No other way is found, and that is not called "no".
    expect(goesInTogether(things, box(50, 23, 28))).toBe("unknown");
    // More than the room holds never goes in.
    expect(goesInTogether([...things, block(40, 20, 20)], box(52, 23, 28))).toBe("no");
  });
});

describe("several things in a tube", () => {
  it("lie side by side across the bore as well as one behind the other", () => {
    // Two AA cells side by side: 2 x 14.5 = 29 mm across, 50.5 mm long. One behind the other they would need 101 mm.
    expect(goesInTogether([aa, aa], tube(30, 60))).toBe("yes");
    expect(goesInTogether([aa, aa], tube(28.9, 101))).toBe("yes");
    // Too narrow for two abreast and too short for two in a row: no way is found, and whether one exists at a slant is not known.
    expect(goesInTogether([aa, aa], tube(28.9, 100))).toBe("unknown");
    // Three cells that touch one another go through a bore of (1 + 2/√3) x 14.5 = 31.24 mm.
    expect(goesInTogether([aa, aa, aa], tube(31.3, 51))).toBe("yes");
    expect(goesInTogether([aa, aa, aa], tube(31.1, 51))).toBe("unknown");
    // A small board on its edge beside a cell: 4 + 14.5 = 18.5 mm wide and 21 mm high, 28.0 mm corner to corner. The board is 51 mm long.
    expect(goesInTogether([pico, aa], tube(28.1, 51))).toBe("yes");
    expect(goesInTogether([pico, aa], tube(27.9, 51))).toBe("unknown");
    // And still one behind the other where the bore is narrow: 50.5 + 51 = 101.5 mm.
    expect(goesInTogether([pico, aa], tube(22, 101.5))).toBe("yes");
  });
});

describe("one thing by itself", () => {
  it("goes in straight on any of its sides", () => {
    expect(goesIn(uno, box(15, 68.6, 53.4))).toBe("straight");
    expect(goesIn(cell, tube(18.4, 65))).toBe("straight");
    expect(goesIn(pico, tube(21.4, 51))).toBe("straight");
  });

  it("is found at a slant where it does not go in straight", () => {
    // A strip of 78 x 5 mm across the corners of a square of 60 mm: (78 + 5) / √2 = 58.7 mm each way.
    expect(goesIn(block(78, 5, 2), box(60, 60, 10))).toBe("slant");
    // A Pico leaning in a small box: 51 x 4 mm across a wall of 45 x 32 mm takes 31.05 mm of the height. By the same sum, 30 mm is not enough for it leaning that way.
    expect(goesIn(pico, box(45, 22, 32))).toBe("slant");
    expect(goesIn(pico, box(45, 22, 30))).toBe("no");
    // A cell across the corners of a flat box: (65 + 18.4) / √2 = 59 mm each way.
    expect(goesIn(cell, box(60, 60, 20))).toBe("slant");
    // A strip leaning in a short, wide tube: half of it reaches (40 + 1) / √2 = 29 mm along and 29.4 mm out to its corners.
    expect(goesIn(block(80, 10, 2), tube(60, 60))).toBe("slant");
  });

  it("is said not to go in only where no slant helps, for sure", () => {
    // 68.6 x 53.4 x 15 mm into 56 x 46 x 28 mm: too long and too wide, and too thick to gain anything by leaning.
    expect(goesIn(uno, box(56, 46, 28))).toBe("no");
    // One millimetre too long, and thick: leaning or turning it only makes it longer along the wall.
    expect(goesIn(uno, box(67.5, 60, 40))).toBe("no");
    expect(goesIn(cell, box(50, 50, 19))).toBe("no");
    expect(goesIn(cell, tube(50, 50))).toBe("no");
    expect(goesIn(block(80, 10, 2), tube(40, 40))).toBe("no");
    // A rod of 16 mm does not lie along the 17.3 mm from corner to corner of a cube of 10 mm: it is 1 mm thick, and its own corners stick out.
    expect(goesIn(block(16, 1, 1), box(10, 10, 10))).toBe("no");
    // More of it than there is room: 8,000 mm³ into 7,942 mm³.
    expect(goesIn(block(20, 20, 20), box(19, 19, 22))).toBe("no");
  });

  it("is not called either way where it misses by a hundredth of a millimetre", () => {
    expect(goesIn(block(20, 20, 20), box(19.99, 100, 100))).toBe("unknown");
  });

  it("agrees with the sum for a flat thing turned in its own plane, where that sum is exact", () => {
    // In a room no higher than the thing is thick only a turn in the plane helps, and for that there is a formula.
    /** How wide a room of length a has to be for p x q to lie turned in it, p being longer than a. */
    const wide = (p: number, q: number, a: number) => (2 * p * q * a + (p * p - q * q) * Math.sqrt(p * p + q * q - a * a)) / (p * p + q * q);
    const flat = (p: number, q: number, a: number, b: number) => (p <= a && q <= b) || (q <= b && p > a && b >= wide(p, q, a));
    let seed = 7;
    const next = (low: number, high: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.round(low + (seed / 0x7fffffff) * (high - low)); };
    const seen = { straight: 0, slant: 0, no: 0, unknown: 0 };
    for (let n = 0; n < 80; n += 1) {
      // Long narrow strips in rooms that are nearly square: there a turn in the plane helps most often.
      const [p, q] = [next(40, 90), next(3, 12)];
      const [a, b] = [next(40, 80), next(35, 80)].sort((x, y) => y - x);
      const got = goesIn(block(p, q, 2), box(a, b, 2));
      seen[got] += 1;
      if (flat(p, q, a, b)) expect(["straight", "slant"], `${p} x ${q} in ${a} x ${b}`).toContain(got);
      // One case misses by a hundredth of a millimetre (74 x 5 into 61 x 50 takes 50.01): that close, it is not called either way.
      else if (q <= b && p > a && wide(p, q, a) - b < 0.05) expect(got, `${p} x ${q} in ${a} x ${b}`).toBe("unknown");
      else expect(got, `${p} x ${q} in ${a} x ${b}`).toBe("no");
    }
    // The cases are of every kind.
    expect(seen.straight).toBeGreaterThan(5);
    expect(seen.slant).toBeGreaterThan(0);
    expect(seen.no).toBeGreaterThan(5);
  });
});
