export type OrdersRead =
  | { readonly status: 'pending' }
  | { readonly status: 'failed'; readonly message: string }
  | { readonly status: 'ready'; readonly orders: readonly { readonly id: string; readonly total: string }[] };

export function OrderList({ read }: { readonly read: OrdersRead }) {
  if (read.status === 'pending') {
    return <p role="status">Loading orders</p>;
  }

  if (read.status === 'failed') {
    return <p role="alert">{read.message}</p>;
  }

  if (read.orders.length === 0) {
    return <p>No orders yet</p>;
  }

  return (
    <ul>
      {read.orders.map((order) => (
        <li key={order.id}>{order.total}</li>
      ))}
    </ul>
  );
}
