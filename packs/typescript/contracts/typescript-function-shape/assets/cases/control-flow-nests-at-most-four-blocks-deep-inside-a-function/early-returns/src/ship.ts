type Order = { readonly lines: readonly { readonly sku: string; readonly count: number }[]; readonly paid: boolean };

export function countShippable(orders: readonly Order[]): number {
  let count = 0;
  for (const order of orders) {
    if (!order.paid) {
      continue;
    }

    for (const line of order.lines) {
      if (line.count > 0) {
        count += line.count;
      }
    }
  }

  return count;
}
