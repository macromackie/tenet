/** Formats a price as text, from cents or from a string. */
export function format(value: number): string;
export function format(value: string): string;
export function format(value: number | string): string {
  return String(value);
}

export const DEFAULT_PRICE = 100;

export type Price = { cents: number };

function helper(value: number): number {
  return value + 1;
}

/** Prints a price to the console for the support team. */
// eslint-disable-next-line no-console
export function show(value: number): void {
  console.log(value);
}

export const bumped = helper(DEFAULT_PRICE);
