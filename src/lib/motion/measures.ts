/**
 * What somebody measured on the real one. Every real motor differs a little from the next, and from any sum, so the sums can be set by the
 * one on the table: four things are off at most (how hard its magnetism grips, its wire, its rubbing, how it cools), and each has something that shows it.
 */
export const MEASURES = ["ohms", "volts", "rpm", "free", "amps", "grams", "lever", "left", "torque", "hotA", "hotV", "minutes", "hot", "air"] as const;
export type Measure = (typeof MEASURES)[number];
export type Real = Partial<Record<Measure, number>>;
export const MEASURE_LIMITS: Record<Measure, [number, number]> = {
  ohms: [0.0005, 1e5], volts: [0.1, 1000], rpm: [1, 3e5], free: [1e-5, 1000], amps: [1e-4, 3000], grams: [0.001, 1e7], lever: [0.5, 5000], left: [0, 500], torque: [1e-4, 1e5], hotA: [1e-4, 3000], hotV: [0.05, 1000], minutes: [0.05, 600], hot: [1, 400], air: [-30, 60],
};
