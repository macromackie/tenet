// The order has an id (string), a total (number, in cents) and a status ("open" or "paid").
export function describeOrder(order: Record<string, unknown>): string {
  return `${String(order.id)} ${String(order.status)}`;
}
