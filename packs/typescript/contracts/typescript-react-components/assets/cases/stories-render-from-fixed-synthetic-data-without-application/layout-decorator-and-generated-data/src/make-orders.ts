import type { Order } from './order-list.tsx';

export function makeOrders(count: number): readonly Order[] {
  return Array.from({ length: count }, (_, position) => ({ id: `order-${position}`, total: (position + 1) * 25 }));
}
