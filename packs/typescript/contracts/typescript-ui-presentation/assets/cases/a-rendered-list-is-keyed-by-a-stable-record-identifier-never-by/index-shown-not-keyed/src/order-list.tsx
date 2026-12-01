type Order = { readonly id: string; readonly name: string };

export function OrderList({ orders }: { readonly orders: readonly Order[] }) {
  return (
    <ol>
      {orders.map((order, position) => (
        <li key={order.id}>
          {String(position + 1)} {order.name}
        </li>
      ))}
    </ol>
  );
}
