import { EMPTY_CART } from './types.ts';

export function readSize(cart: typeof EMPTY_CART = EMPTY_CART): number {
  return cart.size;
}
