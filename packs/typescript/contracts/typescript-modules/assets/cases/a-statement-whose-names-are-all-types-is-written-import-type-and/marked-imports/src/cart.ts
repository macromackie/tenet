import type { Cart } from './types.ts';
import { type Price, readPrice } from './price.ts';

export function readLabel(cart: Cart): Price {
  return { cents: readPrice(cart.size).length };
}
