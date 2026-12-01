import { CURRENCY } from './cart.ts';

export function readPrice(cents: number): string {
  return `${cents} ${CURRENCY}`;
}
