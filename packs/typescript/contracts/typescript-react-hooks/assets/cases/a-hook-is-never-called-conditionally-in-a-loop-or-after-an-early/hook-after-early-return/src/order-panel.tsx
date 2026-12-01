import { useMemo, useState } from 'react';

export function OrderPanel({ orders }: { readonly orders: readonly string[] }) {
  const [filter, setFilter] = useState('');

  if (orders.length === 0) {
    return <p>No orders</p>;
  }

  const shown = useMemo(() => orders.filter((order) => order.includes(filter)), [orders, filter]);

  return <input onChange={(event) => setFilter(event.target.value)} placeholder={`${shown.length}`} value={filter} />;
}
