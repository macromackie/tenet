/** Rounds a price to whole cents. */
export function roundPrice(value: number): number {
  return Math.round(value);
}

/** Holds the prices of one catalog. */
export class Catalog {
  prices: number[] = [];
}

/** Doubles a price for the express tier. */
export const express = (value: number): number => value * 2;
