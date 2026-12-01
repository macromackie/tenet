type Order = { readonly lines: readonly { readonly count: number }[]; readonly paid: boolean };

export function summarize(orders: readonly Order[], open: boolean): unknown {
  if (open) {
    for (const order of orders) {
      if (order.paid) {
        return order.lines.map((line) => {
          if (line.count > 0) {
            for (const step of [1, 2]) {
              if (step > line.count) {
                return { nested: { deeper: { deepest: { count: step } } } };
              }
            }
          }

          return { count: line.count };
        });
      }
    }
  }

  return { nested: { deeper: { deepest: {} } } };
}
