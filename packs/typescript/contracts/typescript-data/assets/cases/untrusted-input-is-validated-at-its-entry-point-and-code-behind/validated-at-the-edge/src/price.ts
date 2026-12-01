import type { Order } from './order.ts';

export function price(order: Order): number {
  return order.quantity * 10;
}
