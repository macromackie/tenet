export function readPrice(prices: ReadonlyMap<string, number>, sku: string): number {
  const price = prices.get(sku);
  if (!prices.has(sku) || price === undefined || price != price) {
    throw new Error(`no price for ${sku}!`);
  }

  return price !== 0 ? price : 0;
}
