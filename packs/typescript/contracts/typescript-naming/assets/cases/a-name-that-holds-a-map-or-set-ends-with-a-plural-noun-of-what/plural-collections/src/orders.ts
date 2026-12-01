type Order = { readonly id: string };

const orders = new Map<string, Order>();
const seenOrderIds = new Set<string>();

export function remember(order: Order): number {
  orders.set(order.id, order);
  seenOrderIds.add(order.id);

  return orders.size;
}
