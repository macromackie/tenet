/** Maps a clause `State` to its semantic terminal `Tone`. */
import type { State } from '../../model/index.mts';
import type { Tone } from '../paint/index.mts';

const STATE_TONES = {
  holds: 'holds',
  unverified: 'unverified',
  violated: 'violated',
} as const satisfies Readonly<Record<State, Tone>>;

/** Input of `pickStateTone`. */
type PickStateToneInput = { readonly state: State };

/** Picks the semantic `Tone` for a clause `State`. */
export function pickStateTone({ state }: PickStateToneInput): Tone {
  return STATE_TONES[state];
}
