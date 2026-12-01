/** Named results of the fake runner shared by the gate tests. */

/** A check that catches the planted bug and holds on correct code. */
export const CATCHES_BUG = { 'as-is': 'holds', 'ceil-instead-of-floor': 'violated', 'trunc-for-floor': 'holds' } as const;

/** A check that fails on correct code: a false alarm. */
export const FALSE_ALARM = { 'as-is': 'violated', 'ceil-instead-of-floor': 'violated', 'trunc-for-floor': 'holds' } as const;

/** A check that passes everywhere and catches nothing. */
export const LAX = { 'as-is': 'holds', 'ceil-instead-of-floor': 'holds', 'trunc-for-floor': 'holds' } as const;

/** The clause every gate test examines. */
export const CLAUSE = 'a-refund-never-exceeds-its-charge';

/** The multiplier of the Park and Miller generator that random tables are drawn from. */
export const RANDOM_MULTIPLIER = 48_271;

/** The modulus of the Park and Miller generator. */
export const RANDOM_MODULUS = 2_147_483_647;

/** The most candidate checks a random table holds. */
export const MAX_RANDOM_CHECKS = 3;

/** How many random tables each property is tried on. */
export const RANDOM_TRIALS = 200;
