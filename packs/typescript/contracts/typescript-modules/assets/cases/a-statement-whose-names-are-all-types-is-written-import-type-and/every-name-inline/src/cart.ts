import { type Cart, type Line } from './types.ts';

export function readSize(cart: Cart, line: Line): number {
  return cart.size + line.count;
}
