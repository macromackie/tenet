type Order = { readonly id: string; readonly name: string };

export function OrderList({ orders }: { readonly orders: readonly Order[] }) {
  return (
    <ol>
      {orders.map((order, i) => (
        <li key={`order-${i}`}>{order.name}</li>
      ))}
    </ol>
  );
}
