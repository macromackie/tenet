import { useMemo, useState } from 'react';

export function OrderPanel({ orders }: { readonly orders: readonly string[] }) {
  const [filter, setFilter] = useState('');
  const shown = useMemo(() => orders.filter((order) => order.includes(filter)), [orders, filter]);

  if (orders.length === 0) {
    return <p>No orders</p>;
  }

  return <input onChange={(event) => setFilter(event.target.value)} placeholder={`${shown.length}`} value={filter} />;
}
