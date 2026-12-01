import type { Order, Refund, Summary } from './types.ts';

export function summarizeOrders(orders: Order[]): Summary {
  const totals = new Map<string, number>();
  let count = 0;
  for (const order of orders) {
    const current = totals.get(order.customer) ?? 0;
    totals.set(order.customer, current + order.amount);
    count += 1;
  }
  const customers = [...totals.entries()].map(([customer, amount]) => ({ customer, amount }));
  customers.sort((left, right) => right.amount - left.amount);
  return { count, customers, largest: customers[0] ?? null };
}

export function summarizeRefunds(orders: Refund[]): Summary {
  const totals = new Map<string, number>();
  let count = 0;
  for (const order of orders) {
    const current = totals.get(order.customer) ?? 0;
    totals.set(order.customer, current + order.amount);
    count += 1;
  }
  const customers = [...totals.entries()].map(([customer, amount]) => ({ customer, amount }));
  customers.sort((left, right) => right.amount - left.amount);
  return { count, customers, largest: customers[0] ?? null };
}
