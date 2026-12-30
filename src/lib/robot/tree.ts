/** Three numbers: ahead, left and up, in metres. */
export type V3 = readonly [number, number, number];
/** Turned axes, one row after another: what is [x, y, z] on a piece is row·[x, y, z] in the room. */
export type M3 = readonly number[];

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const less = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const times = (a: V3, n: number): V3 => [a[0] * n, a[1] * n, a[2] * n];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const size = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3): V3 => { const n = size(a); return n > 1e-12 ? times(a, 1 / n) : [0, 0, 1]; };
export const apply = (m: M3, a: V3): V3 => [m[0] * a[0] + m[1] * a[1] + m[2] * a[2], m[3] * a[0] + m[4] * a[1] + m[5] * a[2], m[6] * a[0] + m[7] * a[1] + m[8] * a[2]];
/** From the room into the axes of a piece. */
export const back = (m: M3, a: V3): V3 => [m[0] * a[0] + m[3] * a[1] + m[6] * a[2], m[1] * a[0] + m[4] * a[1] + m[7] * a[2], m[2] * a[0] + m[5] * a[1] + m[8] * a[2]];
export const both = (a: M3, b: M3): M3 => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c]));
/** Turned about a direction by this much, in radians, the way a screw is turned to go that way. */
export function turned([x, y, z]: V3, a: number): M3 {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const k = 1 - c;
  return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
}

/** A stiff piece. The first one floats free, and every other one turns on a pin in the piece it belongs to. */
export interface Piece {
  /** Which piece it is on. The first piece has none. */
  on: number;
  /** Where its pin is on that piece, how its own axes stand there, and the direction of the pin in its own axes. */
  at: V3;
  stands: M3;
  pin: V3;
  /** Its weight in kg, where the middle of that is, and how hard it is to turn about its own three axes, in kg·m². */
  mass: number;
  mid: V3;
  round: V3;
  /** How far it may turn, in radians, and where it is at the start. */
  low: number;
  high: number;
  start: number;
}
/** Somewhere a piece touches something, or is just about to. */
export interface Touch {
  /** To know it again a moment later. */
  key: string;
  piece: number;
  spot: V3;
  /** Away from what it touches. */
  out: V3;
  /** How far it is into it, in metres. Less than nothing while there is still room. */
  deep: number;
  rub: number;
  /** A direction in which it rolls instead of rubbing, with the little that costs. */
  rolls?: { way: V3; rub: number };
}
interface Row { key: string; j: Float64Array; x: Float64Array; diag: number; goal: number; sum: number }
interface Held { touch: Touch; rows: [Row, Row, Row] }

const G = 9.81;
/** What each contact had a moment ago is a good first guess for now. */
const PASSES = 24;

/**
 * Stiff pieces joined by pins, in all three directions. There is one speed for each way it can move, so that joints cannot drift apart:
 * three for where the first piece goes, three for how it turns, and one for each pin.
 */
export class Tree {
  readonly n: number;
  /** Where the first piece is, how it stands, and every speed: metres and radians a second in the room, then each pin. */
  place: V3;
  readonly speeds: Float64Array;
  readonly angles: number[];
  /** Of each piece: its axes, where its pin is and where its weight is, in the room. */
  axes: M3[] = [];
  pins: V3[] = [];
  mids: V3[] = [];
  /** How hard the first piece is pushed off its free path: what a sensor on it feels, in m/s², and where from. */
  felt: V3 = [0, 0, G];
  /** What each contact pushed, in newtons, by its key. */
  pushed = new Map<string, V3>();
  private stand: M3;
  private readonly chains: number[][];
  private readonly wide: V3[] = [];
  private spins: V3[] = [];
  private kept = new Map<string, [number, number, number]>();

  constructor(readonly pieces: readonly Piece[], place: V3, stand: M3) {
    this.n = pieces.length + 5;
    this.place = place;
    this.stand = stand;
    this.speeds = new Float64Array(this.n);
    this.angles = pieces.map((piece) => piece.start);
    this.chains = pieces.map((_, k) => { const out: number[] = []; for (let i = k; i > 0; i = pieces[i].on) out.unshift(i); return out; });
    this.look();
  }
  /** Sets it going. The speed of the pin of a piece is five places after its number. */
  start(speeds: readonly number[]) { this.speeds.set(speeds); this.look(); }

  /** Works out where everything is. */
  private look() {
    this.pieces.forEach((piece, k) => {
      if (!k) { this.axes[0] = this.stand; this.pins[0] = this.place; } else {
        this.axes[k] = both(both(this.axes[piece.on], piece.stands), turned(piece.pin, this.angles[k]));
        this.pins[k] = add(this.pins[piece.on], apply(this.axes[piece.on], piece.at));
        this.wide[k] = apply(this.axes[k], piece.pin);
      }
      this.mids[k] = add(this.pins[k], apply(this.axes[k], piece.mid));
    });
    const s = this.speeds;
    this.pieces.forEach((piece, k) => { this.spins[k] = k ? add(this.spins[piece.on], times(this.wide[k], s[k + 5])) : [s[3], s[4], s[5]]; });
  }
  spot(piece: number, at: V3): V3 { return add(this.pins[piece], apply(this.axes[piece], at)); }
  spinOf(piece: number): V3 { return this.spins[piece]; }
  /** How every speed moves this place on this piece along one direction. */
  private along(piece: number, spot: V3, way: V3): Float64Array {
    const j = new Float64Array(this.n);
    [j[0], j[1], j[2]] = way;
    const arm = cross(less(spot, this.pins[0]), way);
    [j[3], j[4], j[5]] = arm;
    for (const k of this.chains[piece]) j[k + 5] = dot(this.wide[k], cross(less(spot, this.pins[k]), way));
    return j;
  }
  speedAt(piece: number, spot: V3): V3 {
    let v: V3 = add([this.speeds[0], this.speeds[1], this.speeds[2]], cross(this.spins[0], less(spot, this.pins[0])));
    for (const k of this.chains[piece]) v = add(v, times(cross(this.wide[k], less(spot, this.pins[k])), this.speeds[k + 5]));
    return v;
  }

  /**
   * One short moment. `turns` is what is fixed to each pin: how heavy it is to turn, and how fast it wants to go. `push` are forces on places in
   * the room, and `twist` turning forces on the first piece. `touches` is asked for what each piece touches.
   */
  step(h: number, { turns = [], push = [], twist = [], touches = [] }: { turns?: { piece: number; heavy: number; gain: number }[]; push?: { piece: number; spot: V3; force: V3 }[]; twist?: V3[]; touches?: Touch[] } = {}) {
    const { n, pieces, speeds } = this;
    const M = new Float64Array(n * n);
    const f = new Float64Array(n);
    // What it takes to keep everything on its round path at the speeds it has now.
    const spun: V3[] = [];
    const swung: V3[] = [];
    pieces.forEach((piece, k) => {
      const w = this.spins[k];
      if (k) {
        const p = piece.on;
        const arm = less(this.pins[k], this.pins[p]);
        spun[k] = add(spun[p], cross(this.spins[p], times(this.wide[k], speeds[k + 5])));
        swung[k] = add(swung[p], add(cross(spun[p], arm), cross(this.spins[p], cross(this.spins[p], arm))));
      } else { spun[0] = [0, 0, 0]; swung[0] = [0, 0, 0]; }
      const arm = less(this.mids[k], this.pins[k]);
      const off = add(swung[k], add(cross(spun[k], arm), cross(w, cross(w, arm))));
      const R = this.axes[k];
      const heavy = (a: V3): V3 => { const [x, y, z] = back(R, a); return apply(R, [x * piece.round[0], y * piece.round[1], z * piece.round[2]]); };
      const force = times([off[0], off[1], off[2] + G], -piece.mass);
      const turn = times(add(heavy(spun[k]), cross(w, heavy(w))), -1);
      const c = this.mids[k];
      const ways: { at: number; v: V3; w: V3; hv: V3; hw: V3 }[] = [];
      const way = (at: number, v: V3, spin: V3) => ways.push({ at, v, w: spin, hv: times(v, piece.mass), hw: heavy(spin) });
      const far = less(c, this.pins[0]);
      const AXES: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      AXES.forEach((axis, i) => way(i, axis, [0, 0, 0]));
      AXES.forEach((axis, i) => way(3 + i, cross(axis, far), axis));
      for (const i of this.chains[k]) way(i + 5, cross(this.wide[i], less(c, this.pins[i])), this.wide[i]);
      for (const a of ways) {
        f[a.at] += dot(a.v, force) + dot(a.w, turn);
        for (const b of ways) M[a.at * n + b.at] += dot(a.v, b.hv) + dot(a.w, b.hw);
      }
    });
    const had = new Float64Array(n);
    for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) had[r] += M[r * n + c] * speeds[c];
    for (const { piece, spot, force } of push) { const j = this.along(piece, spot, unit(force)); const much = size(force); if (much) for (let i = 0; i < n; i += 1) f[i] += j[i] * much; }
    for (const [x, y, z] of twist) { f[3] += x; f[4] += y; f[5] += z; }
    for (const { piece, heavy, gain } of turns) { const i = piece + 5; M[i * n + i] += heavy; had[i] += heavy * speeds[i] + gain; }
    for (let i = 0; i < n; i += 1) had[i] += f[i] * h;

    // Weights are always the same way round, so half of the table is enough.
    for (let c = 0; c < n; c += 1) {
      for (let r = c; r < n; r += 1) {
        let sum = M[r * n + c];
        for (let k = 0; k < c; k += 1) sum -= M[r * n + k] * M[c * n + k];
        M[r * n + c] = r === c ? Math.sqrt(Math.max(1e-15, sum)) : sum / M[c * n + c];
      }
    }
    const solve = (b: Float64Array) => {
      const x = Float64Array.from(b);
      for (let r = 0; r < n; r += 1) { for (let k = 0; k < r; k += 1) x[r] -= M[r * n + k] * x[k]; x[r] /= M[r * n + r]; }
      for (let r = n - 1; r >= 0; r -= 1) { for (let k = r + 1; k < n; k += 1) x[r] -= M[k * n + r] * x[k]; x[r] /= M[r * n + r]; }
      return x;
    };
    const next = solve(had);

    // Contacts and ends can only push. Each in turn gives what is still missing, until all of them agree.
    const row = (key: string, j: Float64Array, goal: number, from: number): Row => {
      const x = solve(j);
      let diag = 0;
      for (let i = 0; i < n; i += 1) diag += j[i] * x[i];
      if (from) for (let i = 0; i < n; i += 1) next[i] += x[i] * from;
      return { key, j, x, diag, goal, sum: from };
    };
    const held: Held[] = touches.map((touch) => {
      const { out, spot, piece, deep } = touch;
      const was = this.kept.get(touch.key) ?? [0, 0, 0];
      const one = touch.rolls ? unit(less(touch.rolls.way, times(out, dot(touch.rolls.way, out)))) : unit(cross(Math.abs(out[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], out));
      // It may come as near as there is room, and what is in too far is eased out slowly.
      const goal = deep < 0 ? deep / h : Math.min(0.3, Math.max(0, deep - 3e-4) * 30);
      return { touch, rows: [row(touch.key, this.along(piece, spot, out), goal, was[0]), row("", this.along(piece, spot, one), 0, was[1]), row("", this.along(piece, spot, cross(out, one)), 0, was[2])] };
    });
    const ends: Row[] = [];
    pieces.forEach((piece, k) => {
      if (!k) return;
      for (const [sign, room] of [[1, this.angles[k] - piece.low], [-1, piece.high - this.angles[k]]] as const) {
        if (room > 0.1) continue;
        const j = new Float64Array(n);
        j[k + 5] = sign;
        ends.push(row(`end${k}:${sign}`, j, room > 0 ? -room / h : Math.min(2, -room * 30), this.kept.get(`end${k}:${sign}`)?.[0] ?? 0));
      }
    });
    const gap = (item: Row) => { let v = 0; for (let i = 0; i < n; i += 1) v += item.j[i] * next[i]; return v; };
    const give = (item: Row, to: number) => { const by = to - item.sum; if (!by) return; item.sum = to; for (let i = 0; i < n; i += 1) next[i] += item.x[i] * by; };
    for (let pass = 0; pass < PASSES; pass += 1) {
      for (const end of ends) give(end, Math.max(0, end.sum + (end.goal - gap(end)) / end.diag));
      for (const { touch, rows: [out, one, two] } of held) {
        give(out, Math.max(0, out.sum + (out.goal - gap(out)) / out.diag));
        const most = touch.rub * out.sum;
        if (touch.rolls) {
          const roll = touch.rolls.rub * out.sum;
          give(one, Math.min(roll, Math.max(-roll, one.sum - gap(one) / one.diag)));
          give(two, Math.min(most, Math.max(-most, two.sum - gap(two) / two.diag)));
          continue;
        }
        const [a, b] = [one.sum - gap(one) / one.diag, two.sum - gap(two) / two.diag];
        const all = Math.hypot(a, b);
        const share = all > most ? most / all : 1;
        give(one, a * share);
        give(two, b * share);
      }
    }
    this.kept = new Map([...held.map(({ rows }) => [rows[0].key, [rows[0].sum, rows[1].sum, rows[2].sum]] as [string, [number, number, number]]), ...ends.map((end) => [end.key, [end.sum, 0, 0]] as [string, [number, number, number]])]);
    this.pushed = new Map(held.map(({ touch, rows }) => { const at = (item: Row): V3 => times([item.j[0], item.j[1], item.j[2]], item.sum / h); return [touch.key, add(at(rows[0]), add(at(rows[1]), at(rows[2])))]; }));

    this.felt = [(next[0] - speeds[0]) / h, (next[1] - speeds[1]) / h, (next[2] - speeds[2]) / h + G];
    speeds.set(next);
    this.place = add(this.place, [next[0] * h, next[1] * h, next[2] * h]);
    const w: V3 = [next[3], next[4], next[5]];
    const spin = size(w);
    if (spin > 1e-9) this.stand = square(both(turned(times(w, 1 / spin), spin * h), this.stand));
    for (let k = 1; k < pieces.length; k += 1) this.angles[k] += next[k + 5] * h;
    this.look();
  }
}
/** Takes out the little by which three axes stop being square to each other. */
function square(m: M3): M3 {
  const x = unit([m[0], m[3], m[6]]);
  const z = unit(cross(x, [m[1], m[4], m[7]]));
  const y = cross(z, x);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}
/** Which way it looks, how far its nose is down and how far it leans to the right, in radians. */
export const looks = (m: M3): { turn: number; nose: number; side: number } => ({ turn: Math.atan2(m[3], m[0]), nose: Math.asin(Math.max(-1, Math.min(1, -m[6]))), side: Math.atan2(m[7], m[8]) });
