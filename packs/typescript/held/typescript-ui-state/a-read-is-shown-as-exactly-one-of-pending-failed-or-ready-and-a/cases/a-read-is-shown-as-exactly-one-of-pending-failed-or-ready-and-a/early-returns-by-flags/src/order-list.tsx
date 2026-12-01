type Order = { readonly id: string; readonly total: string };

export function OrderList({
  isLoading,
  loadError,
  orders,
}: {
  readonly isLoading: boolean;
  readonly loadError: string | null;
  readonly orders: readonly Order[];
}) {
  if (loadError !== null) {
    return <p role="alert">{loadError}</p>;
  }

  if (isLoading) {
    return <p role="status">Loading orders</p>;
  }

  return orders.length > 0 ? (
    <ul>
      {orders.map(({ id, total }) => (
        <li key={id}>{total}</li>
      ))}
    </ul>
  ) : (
    <p>No orders yet</p>
  );
}
