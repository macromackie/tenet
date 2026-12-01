export type Order = { readonly id: string; readonly total: number };

export function OrderList({ orders }: { readonly orders: readonly Order[] }) {
  return <ul>{orders.map((order) => <li key={order.id}>{order.total}</li>)}</ul>;
}
