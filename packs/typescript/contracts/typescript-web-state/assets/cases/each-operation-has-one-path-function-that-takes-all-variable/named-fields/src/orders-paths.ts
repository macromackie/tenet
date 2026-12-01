export function orderList({ status, cursor }: { readonly status: string; readonly cursor: string }): string {
  const query = new URLSearchParams({ status, cursor });

  return `/api/orders?${query}`;
}

export function orderCancel({ orderId }: { readonly orderId: string }): string {
  return `/api/orders/${encodeURIComponent(orderId)}/cancel`;
}
