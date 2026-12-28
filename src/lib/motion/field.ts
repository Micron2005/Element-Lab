/**
 * The field of magnets in air, for any shape that is flat on both ends and magnetised through its thickness.
 * Each end is a sheet of magnetic charge, which is exact for a magnet whose strength is the same all through.
 * Steel behind the magnets is worked out with mirror images, as if it never fills up; `steelNeeded` says when it would.
 */

/** Metres, tesla, radians. */
export interface Block {
  shape: "arc" | "disc" | "block";
  /** arc: from this radius to that one. */
  inner?: number;
  outer?: number;
  /** arc: how much of the circle it covers. */
  span?: number;
  /** disc: across. block: along the radius and across it. */
  across?: number;
  long?: number;
  wide?: number;
  /** disc and block: how far its middle is from the shaft. */
  at?: number;
}

/** Small pieces of one end: x, y, area, in a row. */
export function pieces(block: Block, fine = 14): Float64Array {
  const out: number[] = [];
  if (block.shape === "arc") {
    const [a, b, span] = [block.inner!, block.outer!, block.span!];
    const nr = fine;
    const na = Math.max(4, Math.min(96, Math.round((span * (a + b)) / 2 / ((b - a) / nr))));
    for (let i = 0; i < nr; i += 1) for (let k = 0; k < na; k += 1) {
      const [r0, r1] = [a + ((b - a) * i) / nr, a + ((b - a) * (i + 1)) / nr];
      const angle = -span / 2 + ((k + 0.5) * span) / na;
      const r = (r0 + r1) / 2;
      out.push(r * Math.cos(angle), r * Math.sin(angle), (r * (r1 - r0) * span) / na);
    }
  } else if (block.shape === "disc") {
    const big = block.across! / 2;
    const rings = fine;
    for (let i = 0; i < rings; i += 1) {
      const [r0, r1] = [(big * i) / rings, (big * (i + 1)) / rings];
      const n = Math.max(6, Math.round(2 * Math.PI * (i + 0.5)));
      for (let k = 0; k < n; k += 1) {
        const angle = ((k + 0.5) * 2 * Math.PI) / n;
        const r = (r0 + r1) / 2;
        out.push(block.at! + r * Math.cos(angle), r * Math.sin(angle), (Math.PI * (r1 * r1 - r0 * r0)) / n);
      }
    }
  } else {
    const [l, w] = [block.long!, block.wide!];
    const step = Math.sqrt((l * w) / (fine * fine));
    const [nl, nw] = [Math.max(4, Math.round(l / step)), Math.max(4, Math.round(w / step))];
    for (let i = 0; i < nl; i += 1) for (let k = 0; k < nw; k += 1) out.push(block.at! - l / 2 + ((i + 0.5) * l) / nl, -w / 2 + ((k + 0.5) * w) / nw, (l * w) / (nl * nw));
  }
  return Float64Array.from(out);
}

/** One end of a ring of magnets: at what height, and how strongly, north up counting as plus. */
export interface Sheet { z: number; strength: number }

export interface Ring {
  magnet: Block;
  poles: number;
  /** Strength of the material, in tesla: about 1.2 for N35, 1.32 for N42, 1.45 for N52, 0.4 for ferrite. */
  br: number;
  thick: number;
  /** Height of the face that looks at the coils. */
  face: number;
  /** Which way the coils are: 1 when they are above the ring, -1 below. */
  towards: 1 | -1;
  steel: boolean;
}

/** Every sheet that counts, mirror images in the steel included. */
export function sheetsOf(rings: Ring[], images = 12): Sheet[] {
  const own = rings.flatMap(({ br, thick, face, towards }): Sheet[] => [{ z: face, strength: br * towards }, { z: face - towards * thick, strength: -br * towards }]);
  const planes = rings.filter((ring) => ring.steel).map((ring) => ring.face - ring.towards * ring.thick);
  if (!planes.length) return own;
  // A charge in front of steel sees itself in the steel with its sign turned.
  let last = planes.map((plane) => own.map(({ z, strength }) => ({ z: 2 * plane - z, strength: -strength })));
  const all = [...own, ...last.flat()];
  if (planes.length === 2) for (let n = 1; n < images; n += 1) {
    last = [last[1].map(({ z, strength }) => ({ z: 2 * planes[0] - z, strength: -strength })), last[0].map(({ z, strength }) => ({ z: 2 * planes[1] - z, strength: -strength }))];
    all.push(...last.flat());
  }
  // Two sheets in the same place are one, and those that cancel are none.
  const sum = new Map<string, Sheet>();
  for (const sheet of all) {
    const key = sheet.z.toFixed(7);
    const was = sum.get(key);
    if (was) was.strength += sheet.strength;
    else sum.set(key, { ...sheet });
  }
  return [...sum.values()].filter((sheet) => Math.abs(sheet.strength) > 1e-9);
}

/** The part of the field that goes up, at one place. */
export function fieldAt(rings: Ring[], x: number, y: number, z: number, cut = rings.map((ring) => pieces(ring.magnet)), sheets = rings.map((ring) => sheetsOf([ring]))): number {
  let sum = 0;
  rings.forEach((ring, n) => {
    const bits = cut[n];
    for (let k = 0; k < ring.poles; k += 1) {
      const angle = (-2 * Math.PI * k) / ring.poles;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const [px, py] = [x * c - y * s, x * s + y * c];
      const sign = k % 2 ? -1 : 1;
      for (const sheet of sheets[n]) {
        const h = z - sheet.z;
        let part = 0;
        for (let i = 0; i < bits.length; i += 3) {
          const [dx, dy] = [px - bits[i], py - bits[i + 1]];
          const d = dx * dx + dy * dy + h * h;
          part += bits[i + 2] / (d * Math.sqrt(d));
        }
        sum += (sign * sheet.strength * h * part) / (4 * Math.PI);
      }
    }
  });
  return sum;
}
