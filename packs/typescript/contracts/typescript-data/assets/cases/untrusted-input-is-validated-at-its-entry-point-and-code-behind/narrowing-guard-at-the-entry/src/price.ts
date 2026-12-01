export type Order = { quantity: number; sku: string };

export function price(order: Order): number {
  return order.quantity * 10;
}
