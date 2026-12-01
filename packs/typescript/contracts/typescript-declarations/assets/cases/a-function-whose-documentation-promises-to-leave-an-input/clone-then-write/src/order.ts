export type Line = { sku: string; price: number };
export type Order = { lines: Line[]; total: number };

/**
 * Prices each line from the catalogue. Does not modify `order`, also when it throws.
 */
export function priceOrder(order: Order, catalogue: ReadonlyMap<string, number>): Order {
  const lines = order.lines.map((line) => ({ ...line }));
  let total = 0;

  for (const line of lines) {
    const price = catalogue.get(line.sku);

    if (price === undefined) {
      throw new Error(`unknown sku ${line.sku}`);
    }

    line.price = price;
    total += price;
  }

  return { lines, total };
}
