export interface Order {
  id: string;
  // Always the sum of the line amounts, in cents.
  total: number;
  status: 'open' | 'paid';
}

export function describeOrder(order: Order): string {
  return `${order.id} ${order.status}`;
}
