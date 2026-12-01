export function OrderList({
  orders,
  error,
}: {
  readonly orders: readonly { readonly id: string; readonly total: string }[] | undefined;
  readonly error: string | undefined;
}) {
  const rows = orders ?? [];

  if (rows.length === 0) {
    return <p>No orders yet</p>;
  }

  return (
    <ul>
      {rows.map((order) => (
        <li key={order.id}>{order.total}</li>
      ))}
    </ul>
  );
}
