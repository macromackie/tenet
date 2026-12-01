export function orderList({ status }: { readonly status: string }): string {
  return `/api/orders?${new URLSearchParams({ status })}`;
}

export function orderCancel({ orderId }: { readonly orderId: string }): string {
  return `/api/orders/${encodeURIComponent(orderId)}/cancel`;
}
