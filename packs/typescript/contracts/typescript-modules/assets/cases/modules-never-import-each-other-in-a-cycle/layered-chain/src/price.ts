import { CURRENCY } from './currency.ts';

export function readPrice(cents: number): string {
  return `${cents} ${CURRENCY}`;
}
