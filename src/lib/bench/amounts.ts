/**
 * How much of a linker it takes before chains count as held. The Bench and the Lab both read it here,
 * so the two pages say the same about the same mix.
 */

/** How far a reaction must go before it counts as having set the mix. */
export const SETS_FROM = 0.1;

/** Grams of a salt of calcium, iron, zinc or copper that set one gram of alginate all the way. */
export const SALT_PER_ALGINATE = 0.1;

/** How far a linker goes round the chains it has to hold: 1 when there is as much as they need, 0 with none. */
export function linkerShare(linkers: number, chains: number, perGram: number): number {
  const needed = chains * perGram;
  return needed <= 0 ? 1 : Math.min(1, Math.max(0, linkers / needed));
}

/** Whether this much salt holds this much alginate at all. Below it the alginate still dissolves. */
export function saltHoldsAlginate(salt: number, alginate: number): boolean {
  return salt > 0 && linkerShare(salt, alginate, SALT_PER_ALGINATE) >= SETS_FROM;
}
