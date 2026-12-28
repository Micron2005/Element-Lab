import { describe, expect, it } from "vitest";
import { boughtMover, boughtTurner, fromItem, outputAt } from "./bought";
import { LIBRARY, type LibraryItem } from "./library";
import { TURN } from "./turner";

/** What the app works out for a part, beside what its own data sheet says: each pair has to agree within a tenth. */
function pairs(item: LibraryItem): [what: string, sheet: number, ours: number][] {
  const bought = { ...fromItem(item), supply: item.n.volts ?? 12, limit: 0 };
  const { n } = bought;
  const turner = boughtTurner(bought);
  const mover = boughtMover(bought);
  switch (item.family) {
    case "brushed": case "geared": {
      const jam = turner!.jam();
      return [["idle speed", n.idleRpm, turner!.top], ["stall force", n.stallNm, jam.torque], ["stall amps", n.stallAmps, jam.amps], ["idle amps", n.idleAmps, turner!.run(0, n.idleRpm * TURN, 20).amps]];
    }
    case "brushless": return [["speed for each volt", n.kv, turner!.top / Math.max(0.1, n.volts - (n.idleAmps || 0) * n.ohms)], ["most amps", n.maxAmps, turner!.jam().amps]];
    case "step": return [["holding force", n.holdNm, turner!.most(0)], ["amps", n.amps, turner!.jam().amps]];
    case "servo": return [["force", n.stallNm, mover!.force(1)], ["60 degrees", n.sec60, mover!.go({ load: 0, mass: 0, way: 60 }).there!]];
    case "screw": return [["force", n.pushN, mover!.force(1)], ["speed", n.speedIdle, n.far / mover!.go({ load: 0, mass: 0, way: n.far }).there!], ...(n.speedLoad ? [["speed under load", n.speedLoad, n.far / mover!.go({ load: n.pushN, mass: 0, way: n.far }).there!] as [string, number, number]] : [])];
    case "solenoid": return [["far", n.farN, mover!.force(n.far)], ...(n.midN ? [["middle", n.midN, mover!.force(n.far / 2)] as [string, number, number]] : []), ...(n.nearN ? [["near", n.nearN, mover!.force(0)] as [string, number, number]] : [])];
    case "rotary": return [["start", n.startNm, mover!.force(n.angle)], ["end", n.endNm, mover!.force(0)]];
    case "voice": return [["force for each amp", n.each, mover!.force(1) / mover!.electric!.amps]];
    case "swing": return [["force for each amp", n.each, mover!.force(1) / mover!.electric!.amps]];
    case "magnet": return [["hold", n.holdN, mover!.force(0)], ["watts", n.watts, mover!.electric!.takes]];
    case "wire": return [["pull", n.pullN, mover!.force(1)], ["way", (n.long * n.shrink) / 100, mover!.far]];
    case "piezo": return [["way", n.freeUm / 1000, mover!.far], ["force", n.blockN, mover!.force(mover!.far)]];
    case "engine": case "car": {
      const curve = item.curve;
      const rpm = item.family === "car" ? (n.kw * 1000) / (n.peakNm * TURN) : n.kwRpm;
      return [["best power", n.kw, (outputAt(item.family, n, rpm, curve) * rpm * TURN) / 1000], ...(n.peakNm ? [["best force", n.peakNm, Math.max(...Array.from({ length: 200 }, (_, k) => outputAt(item.family as "car", n, (n.maxRpm * (k + 1)) / 200, curve)))] as [string, number, number]] : [])];
    }
    default: return [];
  }
}
describe("every library part gives back its own data sheet", () => {
  it.each(LIBRARY.map((item) => [item.id, item] as const))("%s", (_, item) => {
    for (const [what, sheet, ours] of pairs(item)) expect(ours / sheet, `${what}: sheet ${sheet}, ours ${ours}`).toSatisfy((ratio: number) => Math.abs(ratio - 1) <= 0.1);
  });
});
