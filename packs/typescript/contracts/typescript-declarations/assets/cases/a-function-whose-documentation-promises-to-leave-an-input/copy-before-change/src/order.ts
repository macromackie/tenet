export type Line = { readonly sku: string; readonly price: number };
export type Order = { readonly lines: readonly Line[]; readonly total: number };

/**
 * Prices each line from the catalogue. Does not modify `order`.
 */
export function priceOrder(order: Order, catalogue: ReadonlyMap<string, number>): Order {
  const lines = order.lines.map((line) => ({ ...line, price: catalogue.get(line.sku) ?? 0 }));
  const total = lines.reduce((sum, line) => sum + line.price, 0);

  return { lines, total };
}
