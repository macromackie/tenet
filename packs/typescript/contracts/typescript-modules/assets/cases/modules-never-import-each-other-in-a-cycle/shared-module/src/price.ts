import { CURRENCY } from './currency.ts';

// This module once imported './cart.ts'.
export function readPrice(cents: number): string {
  return `${cents} ${CURRENCY}`;
}
