export function readPrice(prices: ReadonlyMap<string, number>, sku: string): number {
  return prices.get(sku)!;
}
