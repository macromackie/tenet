import type { Refund, Summary } from './types.ts';

// Totals per customer, largest first.
export function summarizeRefunds(orders: Refund[]): Summary {
  // One running total for each customer.
  const totals = new Map<string, number>();
  let count = 0;
  for (const order of orders) {
    const current = totals.get(order.customer) ?? 0;
    totals.set(
      order.customer,
      current + order.amount
    );
    count += 1;
  }
  const customers = [...totals.entries()].map(
    ([customer, amount]) => ({ customer, amount })
  );
  // Largest total first.
  customers.sort((left, right) => right.amount - left.amount);
  return { count, customers, largest: customers[0] ?? null };
}
