import { BEARING, BELT, CHAIN, GRIP, ROPE, STOCK } from "./stock";
import type { Link, LinkKind, LinkOf, Msg, Shaft, StockId } from "./types";

/** What goes in and what comes out: something that turns, or something that goes straight. */
export const ENDS: Record<LinkKind, ["turns" | "straight", "turns" | "straight"]> = {
  gears: ["turns", "turns"], worm: ["turns", "turns"], belt: ["turns", "turns"], chain: ["turns", "turns"], shaft: ["turns", "turns"], limiter: ["turns", "turns"],
  rack: ["turns", "straight"], screw: ["turns", "straight"], drum: ["turns", "straight"], wheel: ["turns", "straight"], crank: ["turns", "straight"], arm: ["turns", "straight"],
  lever: ["straight", "straight"], tackle: ["straight", "straight"],
};
export interface Setting { /** How uneven the load is. */ hits: number; hours: number; minutes: number; /** Force on it once, as when it jams, or for its whole life. */ once: boolean; /** Pull sideways on a shaft from the parts beside it, N. */ side: number }
export interface Check {
  id: string;
  /** Where a soft sign turns into a failure, as a share like `used`. Without it the kind of sign decides. */
  fails?: number;
  /** And where it starts to be close, likewise. */
  nears?: number;
  /** Share of what it takes that is used. */
  used: number;
  text: Msg;
  /** A sign that it is not made well, whatever the load. */
  fixed?: boolean;
}

/** A gear narrower than this many times its module is thin. */
export const THIN = 6;
/** Teeth that last under one in this many of the hours wanted fail the job. Tooth life is known to about two or three times either way. */
export const SHORT = 3;
/** Past this many hours nobody has measured much, so it only says "more than". */
const LONG = 200000;
const RAD = Math.PI / 180;
const TILT = Math.cos(20 * RAD);
const per = (rpm: number) => (rpm * Math.PI) / 30;
/** Lewis's number for how strong a tooth is for its size, 20° teeth. */
export const lewis = (z: number) => Math.max(0.1, 0.484 - 2.87 / z);
/** How far apart the middles are: gears, belts and chains. */
export const gearGap = ({ z1, z2, module }: { z1: number; z2: number; module: number }) => ((z1 + z2) * module) / 2;
/** How a worm slides: its slope and what rubbing takes, in radians. */
export function wormOf({ starts, module, dia, of, oiled }: LinkOf<"worm">) {
  const slope = Math.atan((starts * module) / dia);
  const rub = Math.atan((oiled ? (STOCK[of].plastic ? 0.08 : 0.06) : STOCK[of].plastic ? 0.2 : 0.18) / TILT);
  // Standing still it rubs more than turning: worms under about 5° are known to hold.
  return { slope, rub, holds: slope <= rub * 1.3 };
}
export function screwOf({ dia, lead, balls, nut, oiled }: LinkOf<"screw">) {
  // One thread step is about a fifth of its width on lead screws of this size.
  const middle = balls ? dia : dia * 0.9;
  const slope = Math.atan(lead / (Math.PI * middle));
  const rub = balls ? 0.006 : Math.atan((oiled ? 0.11 : nut === "pom" ? 0.16 : 0.2) / Math.cos(15 * RAD));
  return { middle, core: dia * 0.8, slope, rub, holds: slope <= rub };
}
const ROLLS = 0.96;
/** The longest arm the push of the rod works on while the crank goes round once, as a share of the crank. */
export function reachOfCrank(arm: number, rod: number): number {
  const share = Math.min(0.99, arm / rod);
  let most = 0;
  for (let k = 0; k < 90; k += 1) {
    const a = k * 2 * RAD;
    const tilt = Math.asin(share * Math.sin(a));
    most = Math.max(most, Math.sin(a + tilt) / Math.cos(tilt));
  }
  return most;
}
const tackleGain = (lines: number, balls: boolean) => { const e = balls ? 0.97 : 0.9; return (1 - e ** lines) / (1 - e); };

/** Turns of the way in for each one out, or m of one for each m or radian of the other: how speed changes, without losses. */
export function ratioOf(link: Link): number {
  switch (link.kind) {
    case "gears": case "belt": case "chain": return link.z2 / link.z1;
    case "worm": return link.z2 / link.starts;
    case "shaft": case "limiter": return 1;
    // From here radians in for each metre out.
    case "rack": return 2000 / (link.module * link.z1);
    case "screw": return (2000 * Math.PI) / link.lead;
    case "drum": return 2000 / (link.dia + link.rope);
    case "wheel": return 2000 / link.dia;
    case "crank": return 1000 / (link.arm * reachOfCrank(link.arm, link.rod));
    case "arm": return 1000 / link.long;
    case "lever": return link.near / link.far;
    case "tackle": return link.lines;
  }
}
/** Of a thread this steep with this rubbing. From a right angle on, turning only presses it harder against its nut. */
const through = (slope: number, rub: number) => (slope + rub >= Math.PI / 2 ? 0.001 : Math.max(0.001, Math.tan(slope) / Math.tan(slope + rub)));
const steep = ({ slope, rub }: { slope: number; rub: number }): Check[] => (slope + rub < Math.PI / 2 ? [] : [{ id: "steep", used: 99, fixed: true, text: { key: "machine.check.steep" } }]);
/** Share of the work that comes through. */
export function yieldOf(link: Link): number {
  switch (link.kind) {
    case "gears": return STOCK[link.of].plastic ? 0.94 : 0.97;
    case "rack": return STOCK[link.of].plastic ? 0.92 : 0.95;
    case "worm": { const { slope, rub } = wormOf(link); return through(slope, rub) * 0.97; }
    case "belt": return 0.96;
    case "chain": return 0.97;
    case "shaft": return link.bearing === "none" ? 0.9 : link.bearing === "plain" ? 0.96 : 0.99;
    case "limiter": return 1;
    case "screw": { const { slope, rub } = screwOf(link); return through(slope, rub); }
    case "drum": case "wheel": return ROLLS;
    case "crank": return 0.93;
    case "arm": return 0.99;
    case "lever": return 0.97;
    case "tackle": return tackleGain(link.lines, link.balls) / link.lines;
  }
}
/** What must go in for this to come out. */
export function back(link: Link, out: Shaft): Shaft {
  const [ratio, share] = [ratioOf(link), yieldOf(link)];
  const turnsIn = ENDS[link.kind][0] === "turns";
  if (out.turns) return { turns: true, torque: out.torque / ratio / share, rpm: out.rpm * ratio };
  return turnsIn ? { turns: true, torque: out.force / ratio / share, rpm: (out.speed * ratio * 30) / Math.PI } : { turns: false, force: out.force / ratio / share, speed: out.speed * ratio };
}
/** What comes out when this goes in. */
export function forth(link: Link, into: Shaft): Shaft {
  const [ratio, share] = [ratioOf(link), yieldOf(link)];
  const given = into.turns ? into.torque : into.force;
  const push = (link.kind === "limiter" ? Math.min(link.slips, given) : given) * ratio * share;
  if (ENDS[link.kind][1] === "turns") return { turns: true, torque: push, rpm: (into.turns ? into.rpm : 0) / ratio };
  return { turns: false, force: push, speed: into.turns ? per(into.rpm) / ratio : into.speed / ratio };
}
/** It stays where it is when the power goes. */
export const holdsStill = (link: Link): boolean => (link.kind === "worm" ? wormOf(link).holds : link.kind === "screw" ? screwOf(link).holds : false);

/** Pull across the shafts of this part, N: on the way in and on the way out. Its neighbours that are shafts have to carry it. */
export function sideOf(link: Link, into: Shaft, out: Shaft): [number, number] {
  const turn = (shaft: Shaft, dia: number) => (shaft.turns ? (2000 * shaft.torque) / dia : 0);
  switch (link.kind) {
    case "gears": { const f = turn(out, link.module * link.z2) / TILT; return [f, f]; }
    case "worm": { const f = turn(out, link.module * link.z2) / TILT; return [f * 0.45, f]; }
    // A toothed belt is put on tight, so both sides pull.
    case "belt": { const f = 1.5 * turn(out, (BELT[link.type].pitch * link.z2) / Math.PI); return [f, f]; }
    case "chain": { const f = 1.05 * turn(out, (CHAIN[link.type].pitch * link.z2) / Math.PI); return [f, f]; }
    case "rack": return [out.turns ? 0 : out.force / TILT, 0];
    case "wheel": return [out.turns ? 0 : Math.hypot(out.force, link.kg * 9.81), 0];
    case "drum": case "arm": return [out.turns ? 0 : out.force, 0];
    case "crank": return [out.turns ? 0 : out.force * 1.05, 0];
    default: return [0, 0];
  }
}

const n = (value: number, u: string) => ({ n: value, u });
/** Bends a bar: N·m on a flat bar `wide` across the bend and `tall` along it, in MPa. */
const bend = (moment: number, wide: number, tall: number) => (6000 * moment) / (wide * tall ** 2);
const holds = (of: StockId, once: boolean) => (once ? STOCK[of].once : STOCK[of].long);

/** Hours until faces that press together with `press` MPa are worn, when `face` lasts fifty million turns. */
const faceHours = (press: number, face: number, rpm: number, plastic: boolean) => ((plastic ? 1e7 : 5e7) * (face / press) ** (plastic ? 6 : 13.2)) / Math.max(1e-9, rpm * 60);
function teeth(prefix: string, { z, module, width, of, force, speed, set }: { z: number; module: number; width: number; of: StockId; force: number; speed: number; set: Setting }): Check {
  // Barth: a tooth that comes in fast hits. Cut ones fit better than printed or moulded ones.
  const fast = set.once ? 1 : STOCK[of].plastic ? 1 + speed / 6.1 : 1 + speed / 9;
  const mpa = (force * fast * (set.once ? 1 : set.hits)) / (width * module * lewis(z));
  const most = holds(of, set.once);
  return { id: `${prefix}teeth`, used: mpa / most, text: { key: "machine.check.teeth", vars: { stress: n(mpa, "MPa"), most: n(most, "MPa"), z } } };
}

export function checksOf(link: Link, into: Shaft, out: Shaft, set: Setting): Check[] {
  const list: Check[] = [];
  const hit = set.once ? 1 : set.hits;
  const torqueIn = into.turns ? into.torque : 0;
  const rpmIn = into.turns ? into.rpm : 0;
  const torqueOut = out.turns ? out.torque : 0;
  const forceOut = out.turns ? 0 : out.force;
  const once = set.once ? ".once" : "";
  switch (link.kind) {
    case "gears": {
      const [d1, d2] = [link.module * link.z1, link.module * link.z2];
      const force = (2000 * torqueOut) / d2;
      const speed = (per(rpmIn) * d1) / 2000;
      list.push(teeth("", { z: Math.min(link.z1, link.z2), module: link.module, width: link.width, of: link.of, force, speed, set }));
      if (!set.once && rpmIn > 0) {
        const stock = STOCK[link.of];
        const u = Math.max(link.z1, link.z2) / Math.min(link.z1, link.z2);
        const elastic = Math.sqrt((stock.stiff * 1000) / (2 * Math.PI * (1 - (stock.plastic ? 0.38 : 0.3) ** 2)));
        const press = 2.49 * elastic * Math.sqrt(((force * hit) / (link.width * Math.min(d1, d2))) * ((u + 1) / u));
        const hours = faceHours(press, stock.face, Math.max(rpmIn, out.turns ? out.rpm : 0), stock.plastic);
        // The share is told on the scale of the pressing, where a little more wears much faster (the 13th power in steel). So what fails is set
        // in hours: lasting under a third of the hours wanted is too short for any doubt in the sum to mend. From there to three times the
        // hours it warns, and past that it is fine. (It was one scale for all signs: a failure only 2300 times short, close up to 8 times over.)
        list.push({ id: "wear", fails: SHORT ** (stock.plastic ? 1 / 6 : 1 / 13.2), nears: SHORT ** -(stock.plastic ? 1 / 6 : 1 / 13.2), used: (set.hours / hours) ** (stock.plastic ? 1 / 6 : 1 / 13.2), text: { key: hours > LONG ? "machine.check.wear.long" : "machine.check.wear", vars: { hours: n(Math.min(hours, LONG), "h"), want: n(set.hours, "h") } } });
      }
      const least = Math.min(link.z1, link.z2);
      if (least < 12) list.push({ id: "few", used: 12 / least, fixed: true, text: { key: "machine.check.few", vars: { z: least } } });
      // Sold spur gears are 6 to 10 times their module wide, and books ask for 9 or more (from memory). The note names the same least that it tests.
      if (link.width < THIN * link.module) list.push({ id: "thin", used: 0.99, fixed: true, text: { key: "machine.check.thin", vars: { width: n(link.width, "mm"), least: n(THIN * link.module, "mm") } } });
      break;
    }
    case "worm": {
      list.push(...steep(wormOf(link)));
      const d2 = link.module * link.z2;
      list.push(teeth("", { z: Math.max(28, link.z2), module: link.module, width: link.width, of: link.of, force: (2000 * torqueOut) / d2, speed: 0, set }));
      // Everything rubbing takes turns into heat in one small place.
      // It takes about twenty minutes to get warm all through.
      const lost = Math.max(0, torqueIn * per(rpmIn) * (1 - yieldOf(link))) * (1 - Math.exp(-set.minutes / 20));
      const sheds = 0.02 * ((d2 + link.dia) / 25) ** 1.7 * (STOCK[link.of].plastic ? 25 : 60);
      if (!set.once) list.push({ id: "hot", used: lost / sheds, text: { key: "machine.check.hot", vars: { lost: n(lost, "W"), sheds: n(sheds, "W") } } });
      break;
    }
    case "belt": {
      const { pitch, pull, least } = BELT[link.type];
      const [d1, d2] = [(pitch * link.z1) / Math.PI, (pitch * link.z2) / Math.PI];
      const force = (2000 * torqueOut) / d2;
      const small = Math.min(link.z1, link.z2);
      const wrap = Math.PI - 2 * Math.asin(Math.min(0.99, Math.abs(d2 - d1) / (2 * link.centre)));
      const touch = Math.floor((small * wrap) / (2 * Math.PI));
      const share = touch >= 6 ? 1 : Math.max(0.2, 1 - 0.2 * (6 - touch));
      const most = pull * link.width * share * (set.once ? 2.5 : 1);
      list.push({ id: "belt", used: (force * hit) / most, text: { key: `machine.check.belt${once}`, vars: { force: n(force * hit, "N"), most: n(most, "N"), teeth: touch } } });
      if (link.centre < (d1 + d2) / 2 + 2) list.push({ id: "close", used: 2, fixed: true, text: { key: "machine.check.close", vars: { least: n(Math.ceil((d1 + d2) / 2 + 2), "mm") } } });
      if (small < least) list.push({ id: "sharp", used: least / small, fixed: true, text: { key: "machine.check.sharp", vars: { z: small, least } } });
      break;
    }
    case "chain": {
      const { pitch, breaks } = CHAIN[link.type];
      const [d1, d2] = [(pitch * link.z1) / Math.PI, (pitch * link.z2) / Math.PI];
      const force = (2000 * torqueOut) / d2;
      const speed = (per(rpmIn) * d1) / 2000;
      const most = breaks / (set.once ? 2 : 8 + speed * 1.5);
      list.push({ id: "chain", used: (force * hit) / most, text: { key: `machine.check.chain${once}`, vars: { force: n(force * hit, "N"), most: n(most, "N"), breaks: n(breaks, "N") } } });
      if (!set.once) {
        const quick = 12000 / pitch ** 0.75;
        list.push({ id: "fast", used: rpmIn / quick, text: { key: "machine.check.fast", vars: { rpm: n(rpmIn, "rpm"), most: n(quick, "rpm") } } });
      }
      const small = Math.min(link.z1, link.z2);
      if (link.centre < (d1 + d2) / 2 + pitch) list.push({ id: "close", used: 2, fixed: true, text: { key: "machine.check.close", vars: { least: n(Math.ceil((d1 + d2) / 2 + pitch), "mm") } } });
      if (small < 11) list.push({ id: "sharp", used: 11 / small, fixed: true, text: { key: "machine.check.sharp", vars: { z: small, least: 11 } } });
      break;
    }
    case "shaft": {
      const inner = Math.min(link.bore, link.dia * 0.95);
      const [d, i] = [link.dia / 1000, inner / 1000];
      const ring = Math.PI * (d ** 4 - i ** 4);
      const side = set.side;
      const far = link.out > 0;
      const moment = far ? (side * link.out) / 1000 : (side * link.long) / 4000;
      const pull = (moment * d * 32) / ring / 1e6;
      const shear = (torqueIn * d * 16) / ring / 1e6;
      const mpa = Math.sqrt(pull ** 2 + 3 * shear ** 2) * hit;
      const most = holds(link.of, set.once) * (set.once ? 1 : 0.8);
      list.push({ id: "shaft", used: mpa / most, text: { key: `machine.check.shaft${far ? ".out" : ""}`, vars: { stress: n(mpa, "MPa"), most: n(most, "MPa"), side: n(side, "N") } } });
      if (!set.once) {
        const stiff = STOCK[link.of].stiff * 1e9;
        const twist = ((torqueIn * (link.long + link.out)) / 1000 / ((stiff / 2.6) * (ring / 32))) / RAD;
        list.push({ id: "twist", used: twist / 3, text: { key: "machine.check.twist", vars: { angle: n(twist, "°") } } });
        const sag = far ? (side * (link.out / 1000) ** 2 * ((link.out + link.long) / 1000)) / (3 * stiff * (ring / 64)) : (side * (link.long / 1000) ** 3) / (48 * stiff * (ring / 64));
        const least = Math.max(0.1, (link.long + link.out) / 300);
        list.push({ id: "sag", used: (sag * 1000) / least, text: { key: sag * 1000 > least ? "machine.check.sag" : "machine.check.sag.ok", vars: { sag: n(sag * 1000, "mm"), most: n(least, "mm") } } });
      }
      const carries = (far ? (side * (link.long + link.out)) / link.long : side / 2) * hit;
      if (link.bearing === "plain") {
        const press = carries / link.dia ** 2;
        const pv = press * ((per(rpmIn) * link.dia) / 2000);
        list.push({ id: "bush", used: set.once ? press / 25 : Math.max(press / 7, pv / 1), text: { key: "machine.check.bush", vars: { press: n(press, "MPa"), pv: Number(pv.toPrecision(2)) } } });
      } else if (link.bearing !== "none") {
        const bearing = BEARING[link.bearing];
        if (Math.abs(bearing.bore - link.dia) > 0.05) list.push({ id: "fit", used: 2, fixed: true, text: { key: "machine.check.fit", vars: { bore: n(bearing.bore, "mm"), dia: n(link.dia, "mm") } } });
        if (set.once || rpmIn < 1) list.push({ id: "dent", used: carries / bearing.still, text: { key: "machine.check.dent", vars: { force: n(carries, "N"), most: n(bearing.still, "N") } } });
        else {
          // ISO 281: nine of ten last this long.
          const hours = carries > 0 ? ((bearing.turning / carries) ** 3 * 1e6) / (60 * rpmIn) : Infinity;
          list.push({ id: "bearing", used: Math.max((set.hours / hours) ** (1 / 3), carries / bearing.still), text: { key: hours > LONG ? "machine.check.bearing.long" : "machine.check.bearing", vars: { hours: n(Math.min(LONG, hours), "h"), force: n(carries, "N") } } });
        }
      } else if (!set.once && rpmIn > 0) {
        const press = carries / link.dia ** 2;
        const pv = press * ((per(rpmIn) * link.dia) / 2000);
        list.push({ id: "rub", used: pv / 0.1, text: { key: pv > 0.1 ? "machine.check.rub" : "machine.check.rub.ok" } });
      }
      break;
    }
    case "limiter":
      list.push({ id: "slip", used: set.once ? 0 : (torqueIn * hit) / link.slips, text: { key: "machine.check.slip", vars: { torque: n(torqueIn * hit, "N·m"), slips: n(link.slips, "N·m") } } });
      break;
    case "rack": {
      const speed = out.turns ? 0 : out.speed;
      list.push(teeth("", { z: link.z1, module: link.module, width: link.width, of: link.of, force: forceOut, speed, set }));
      if (link.z1 < 12) list.push({ id: "few", used: 12 / link.z1, fixed: true, text: { key: "machine.check.few", vars: { z: link.z1 } } });
      break;
    }
    case "screw": {
      const { middle, core } = screwOf(link);
      list.push(...steep(screwOf(link)));
      const stock = STOCK[link.of];
      const load = forceOut * hit;
      // Euler, one end held and the other only steadied, with half of it kept in hand. Short ones are crushed instead.
      const folds = Math.min((Math.PI ** 2 * stock.stiff * 1000 * (Math.PI / 64) * core ** 4) / (0.7 * link.long) ** 2, stock.once * (Math.PI / 4) * core ** 2);
      list.push({ id: "folds", used: load / (folds / 2), text: { key: "machine.check.folds", vars: { force: n(load, "N"), folds: n(folds, "N") } } });
      if (!link.balls) {
        // The nut is one and a half times as long as the screw is thick, and the threads touch over half their depth on both sides.
        const area = Math.PI * middle * 1.5 * link.dia * 0.4;
        const press = load / area;
        const slide = (per(rpmIn) * middle) / 2000;
        const most = set.once ? (link.nut === "pom" ? 25 : 60) : link.nut === "pom" ? 5 : 10;
        const pv = link.nut === "pom" ? 0.1 : 0.4;
        list.push({ id: "nut", used: set.once ? press / most : Math.max(press / most, (press * slide) / pv), text: { key: press / most > (press * slide) / pv || set.once ? "machine.check.nut" : press * slide > pv ? "machine.check.nutHot" : "machine.check.nutHot.ok", vars: { press: n(press, "MPa"), most: n(most, "MPa") } } });
      } else {
        const most = 60 * link.dia ** 1.6;
        list.push({ id: "balls", used: load / most, text: { key: "machine.check.balls", vars: { force: n(load, "N"), most: n(most, "N") } } });
      }
      if (!set.once && rpmIn > 0) {
        const wobble = (15.4 / (2 * Math.PI)) * Math.sqrt((stock.stiff * 1e9 * core ** 2 * 1e-6) / (16 * stock.density * 1000)) / (link.long / 1000) ** 2 * 60;
        list.push({ id: "wobble", used: rpmIn / (0.8 * wobble), text: { key: "machine.check.wobble", vars: { rpm: n(rpmIn, "rpm"), most: n(0.8 * wobble, "rpm") } } });
      }
      break;
    }
    case "drum": case "tackle": {
      const { breaks, bend: least } = ROPE[link.line];
      const force = link.kind === "drum" ? forceOut : into.turns ? 0 : into.force;
      const most = (breaks * (Math.PI / 4) * link.rope ** 2) / (set.once ? 1.5 : 5);
      list.push({ id: "rope", used: (force * hit) / most, text: { key: `machine.check.rope${once}`, vars: { force: n(force * hit, "N"), most: n(most, "N") } } });
      if (link.kind === "drum" && link.dia < least * link.rope) list.push({ id: "tight", used: (least * link.rope) / link.dia, fixed: true, text: { key: "machine.check.tight", vars: { least: n(least * link.rope, "mm") } } });
      break;
    }
    case "wheel": {
      const most = GRIP[link.grip] * link.kg * 9.81;
      list.push({ id: "grip", used: (forceOut * hit) / most, text: { key: "machine.check.grip", vars: { force: n(forceOut * hit, "N"), most: n(most, "N"), kg: n(link.kg * 1000, "g") } } });
      break;
    }
    case "crank": {
      if (link.rod < 1.5 * link.arm) list.push({ id: "rod", used: (1.5 * link.arm) / link.rod, fixed: true, text: { key: "machine.check.rod", vars: { least: n(1.5 * link.arm, "mm") } } });
      const mpa = bend((forceOut * hit * link.arm) / 1000, link.wide, link.tall);
      list.push({ id: "bar", used: mpa / holds(link.of, set.once), text: { key: "machine.check.bar", vars: { stress: n(mpa, "MPa"), most: n(holds(link.of, set.once), "MPa") } } });
      const inertia = Math.min(link.wide * link.tall ** 3, link.tall * link.wide ** 3) / 12;
      const folds = Math.min((Math.PI ** 2 * STOCK[link.of].stiff * 1000 * inertia) / link.rod ** 2, STOCK[link.of].once * link.wide * link.tall);
      list.push({ id: "folds", used: (forceOut * hit) / (folds / 2), text: { key: "machine.check.rodFolds", vars: { force: n(forceOut * hit, "N"), folds: n(folds, "N") } } });
      break;
    }
    case "arm": case "lever": {
      const long = link.kind === "arm" ? link.long : link.far;
      const mpa = bend((forceOut * hit * long) / 1000, link.wide, link.tall);
      list.push({ id: "bar", used: mpa / holds(link.of, set.once), text: { key: "machine.check.bar", vars: { stress: n(mpa, "MPa"), most: n(holds(link.of, set.once), "MPa") } } });
      if (!set.once) {
        const all = link.kind === "arm" ? long ** 3 : long ** 2 * (long + link.near);
        const sag = (forceOut * all) / (3 * STOCK[link.of].stiff * 1000 * ((link.wide * link.tall ** 3) / 12));
        list.push({ id: "bends", used: sag / (long / 20), text: { key: "machine.check.bends", vars: { sag: n(sag, "mm") } } });
      }
      break;
    }
  }
  return list;
}
