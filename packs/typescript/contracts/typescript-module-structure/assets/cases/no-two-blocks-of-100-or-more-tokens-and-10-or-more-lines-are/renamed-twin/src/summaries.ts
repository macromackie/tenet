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

export function summarizeRefunds(refunds: Refund[]): Summary {
  const sums = new Map<string, number>();
  let total = 0;
  for (const refund of refunds) {
    const before = sums.get(refund.customer) ?? 0;
    sums.set(refund.customer, before + refund.amount);
    total += 1;
  }
  const rows = [...sums.entries()].map(([name, value]) => ({ customer: name, amount: value }));
  rows.sort((a, b) => a.amount - b.amount);
  return { count: total, customers: rows, largest: rows[0] ?? null };
}
