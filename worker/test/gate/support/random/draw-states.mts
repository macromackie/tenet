/** The Park and Miller generator that random test scripts are drawn from. */

import { RANDOM_MODULUS, RANDOM_MULTIPLIER } from '../constants.mts';

/** Input of `drawStates`. The same seed always gives the same states. */
export type DrawStatesInput = { readonly count: number; readonly seed: number };

/** The next `count` states of the Park and Miller generator after `seed`. */
export function drawStates({ count, seed }: DrawStatesInput): readonly number[] {
  const states: number[] = [];
  let state = seed;

  for (let drawn = 0; drawn < count; drawn += 1) {
    state = (state * RANDOM_MULTIPLIER) % RANDOM_MODULUS;

    states.push(state);
  }

  return states;
}
