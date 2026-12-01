type Order = { readonly id: string };

const cache = new Map<string, Order>();

export function remember(order: Order): number {
  cache.set(order.id, order);

  return cache.size;
}
