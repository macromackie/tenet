/** Formats a 0..1 share as a whole percentage string such as `81%`. */

const HUNDRED_PERCENT = 100;
const HALF = 0.5;
const PAIR = 2;

type ComputeRoundedInput = { readonly value: number };

/** Input of `formatPercent`. */
type FormatPercentInput = { readonly share: number };

/** Rounds a non-negative finite number using round-half-to-even, matching Rust's `{:.0}` formatting. */
function computeHalfEven({ value }: ComputeRoundedInput): number {
  const floored = Math.floor(value);
  const fraction = value - floored;

  if (fraction < HALF) {
    return floored;
  }

  if (fraction > HALF) {
    return floored + 1;
  }

  if (floored % PAIR === 0) {
    return floored;
  }

  return floored + 1;
}

/** Formats a share from 0 to 1 as a clamped whole percent such as `81%`. */
export function formatPercent({ share }: FormatPercentInput): string {
  const positive = Math.max(0, share * HUNDRED_PERCENT);
  const scaled = Math.min(HUNDRED_PERCENT, positive);
  const rounded = computeHalfEven({ value: scaled });

  return `${String(rounded)}%`;
}
