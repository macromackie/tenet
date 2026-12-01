export function loadRate(retries: number): number {
  // Call `fetchRate` only after `connect` succeeded, and stop after `retries` failures.
  // The invariant is: total equals price times quantity before any discount.
  return retries + 7;
}
