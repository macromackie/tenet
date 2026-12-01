type Order = { readonly id: string; readonly name: string };

export function OrderList({ orders }: { readonly orders: readonly Order[] }) {
  return <ul>{orders.map((order, index) => <li key={index}>{order.name}</li>)}</ul>;
}
