export function readIds(orders: readonly { readonly id: string }[]): readonly string[] {
  return orders.map((x) => x.id);
}
