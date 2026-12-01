export function orderItems(orderId: string, region: string, currency: string): string {
  return `/api/orders/${encodeURIComponent(orderId)}/items?${new URLSearchParams({ region, currency })}`;
}
