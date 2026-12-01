export function readPrice(prices: ReadonlyMap<string, number>, sku: string): number {
  const price = prices.get(sku);
  if (price === undefined) {
    throw new Error(`no price for ${sku}`);
  }

  return price;
}
