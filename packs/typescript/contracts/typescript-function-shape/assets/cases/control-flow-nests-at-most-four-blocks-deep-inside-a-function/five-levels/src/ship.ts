type Order = { readonly lines: readonly { readonly sku: string; readonly count: number }[]; readonly paid: boolean };

export function countShippable(orders: readonly Order[], open: boolean): number {
  let count = 0;
  if (open) {
    for (const order of orders) {
      for (const line of order.lines) {
        try {
          if (order.paid) {
            count += line.count;
          }
        } catch (error) {
          throw new Error('count failed', { cause: error });
        }
      }
    }
  }

  return count;
}
