import type { Prop } from "./types";

/** Air at 20 °C beside the sea, in kg/m³. */
export const AIR = 1.204;

/**
 * How hard a propeller pushes and what it takes to turn, standing still in the air, as the shares that push = C·air·turns²·size⁴ and power = C·air·turns³·size⁵
 * give. Fitted to 182 propellers with two blades, 57 to 480 mm across, measured by the University of Illinois (UIUC Propeller Database).
 * Half of them are within 10 %, nine in ten within 22 %, and the worst 45 % off. More blades follow the 5 and 9 inch ones that were measured with 2, 3 and 4.
 */
export function sharesOf({ size, pitch, blades, broad }: Pick<Prop, "size" | "pitch" | "blades" | "broad">): { push: number; power: number } {
  const steep = Math.min(1.3, Math.max(0.2, pitch / size));
  const inches = size / 25.4;
  const push = broad ? 0.0688 + 0.1118 * Math.min(1, steep) : 0.0479 + 0.0913 * Math.min(1, steep);
  const power = broad ? 0.023 - 0.0319 * steep + 0.1348 * steep ** 2 + 0.0806 / inches : 0.0093 + 0.0179 * steep + 0.0612 * steep ** 2 + 0.0171 / inches;
  const more = Math.min(4, Math.max(2, blades)) - 2;
  return { push: push * [1, 1.3, 1.52][more], power: power * [1, 1.35, 1.62][more] };
}
/** The push in newtons and what holds the motor back in N·m, at this many radians a second, while the air comes at it from above with this many m/s. */
export function pullOf(prop: Prop, spin: number, against = 0): { push: number; holds: number } {
  const turns = spin / (2 * Math.PI);
  const [d, n] = [prop.size / 1000, Math.abs(turns)];
  if (n < 0.5) return { push: 0, holds: 0 };
  const { push, power } = sharesOf(prop);
  // At the speed at which it only screws through the air it pushes no more. Blades lift a little even without a pitch.
  const free = n * (prop.pitch / 1000 + 0.15 * d);
  const left = Math.min(1.5, Math.max(-0.5, 1 - against / free));
  const back = turns < 0;
  // Turned the wrong way round, a blade is upside down and back to front. It does about half as well.
  return { push: (back ? -0.5 : 1) * push * AIR * n ** 2 * d ** 4 * (back ? 1 : left), holds: (Math.sign(turns) * (power * AIR * n ** 2 * d ** 5 * (back ? 1 : 0.4 + 0.6 * Math.max(0, left)))) / (2 * Math.PI) };
}
/** Close to the floor the air has nowhere to go, and it pushes harder. After Cheeseman and Bennett. */
export const nearFloor = (prop: Prop, high: number) => 1 / (1 - Math.min(0.23, (prop.size / 2000 / (4 * Math.max(0.01, high))) ** 2));
/** How hard it is to spin up: a thin bar as long as it is across, with more weight near the middle. */
export const heavyOf = (prop: Prop) => ((prop.grams / 1000) * (prop.size / 1000) ** 2) / 16;
