/**
 * @deprecated Use the new catalog.
 */
export class Catalog {
  prices: number[] = [];
}

// Doubles a price for the express tier.
export const express = (value: number): number => value * 2;
