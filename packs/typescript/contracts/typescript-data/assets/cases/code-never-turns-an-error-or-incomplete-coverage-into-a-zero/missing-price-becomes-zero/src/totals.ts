export function priceAll(ids: readonly string[], prices: Map<string, number>): number[] {
  return ids.map((id) => prices.get(id) ?? 0);
}

export function total(ids: readonly string[], prices: Map<string, number>): number {
  let sum = 0;

  for (const price of priceAll(ids, prices)) {
    sum += price;
  }

  return sum;
}
