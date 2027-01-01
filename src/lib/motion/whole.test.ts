import { expect, it } from "vitest";
import { usedNumber } from "../build/expr";
import { cleanDesign, emptyDesign, ENGINE_LIMITS, isWhole, MOTOR_LIMITS, PULL_LIMITS, ROUND_LIMITS, SWING_LIMITS } from "./doc";

it("what is typed is used as it will be when the design is opened again", () => {
  const all = { motor: MOTOR_LIMITS, round: ROUND_LIMITS, pull: PULL_LIMITS, swing: SWING_LIMITS, engine: ENGINE_LIMITS } as Record<string, Record<string, [number, number]>>;
  let counted = 0;
  for (const [kind, limits] of Object.entries(all)) for (const [key, [least, most]] of Object.entries(limits)) {
    const base = emptyDesign("x", kind as "motor");
    const used = usedNumber(String(Math.min(most, least + 0.6)), least, most, isWhole(key))!;
    const edited = { ...base, [kind]: { ...(base as unknown as Record<string, object>)[kind], [key]: used } };
    expect((cleanDesign(JSON.parse(JSON.stringify(edited))) as unknown as Record<string, Record<string, number>>)[kind][key], `${kind} ${key}`).toBe(used);
    if (Number.isInteger(used) && !Number.isInteger(least + 0.6)) counted += 1;
  }
  expect(counted).toBeGreaterThan(5);
  expect(usedNumber("120.5", 1, 3000, isWhole("turns"))).toBe(121);
  expect(usedNumber("0.6", 1, 3000, true)).toBeUndefined();
  expect(usedNumber("0.35", 0.03, 8, isWhole("wire"))).toBe(0.35);
});
