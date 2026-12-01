export function orderList({ status }: { readonly status: string }): string {
  return `/api/orders?${new URLSearchParams({ status })}`;
}

export async function loadOrders(status: string): Promise<unknown> {
  const response = await fetch(orderList({ status }));

  return response.json();
}
