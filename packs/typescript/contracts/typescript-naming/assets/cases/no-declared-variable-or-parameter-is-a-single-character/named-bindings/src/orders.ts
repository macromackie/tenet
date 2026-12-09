export function readIds(orders: readonly { readonly id: string }[]): readonly string[] {
  return orders.map((order) => order.id);
}

export function readSecond(pairs: readonly (readonly [string, number])[]): readonly number[] {
  return pairs.map(([_, count]) => count);
}
