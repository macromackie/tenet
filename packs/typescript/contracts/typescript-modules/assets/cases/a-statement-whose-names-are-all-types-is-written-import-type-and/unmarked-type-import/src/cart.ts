import { Cart } from './types.ts';

export function readSize(cart: Cart): number {
  return cart.size;
}
