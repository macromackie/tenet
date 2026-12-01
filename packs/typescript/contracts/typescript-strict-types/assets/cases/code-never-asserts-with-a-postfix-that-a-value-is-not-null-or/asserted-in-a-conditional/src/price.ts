export function readPrice(prices: ReadonlyMap<string, number>, sku: string, known: boolean): number {
  return known ? prices.get(sku)! : 0;
}
