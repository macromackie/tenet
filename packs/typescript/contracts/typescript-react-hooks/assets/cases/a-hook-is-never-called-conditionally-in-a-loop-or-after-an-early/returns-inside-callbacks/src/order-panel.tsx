import { useCallback, useState } from 'react';

export function OrderPanel({ orders }: { readonly orders: readonly string[] }) {
  const [filter, setFilter] = useState('');
  const onReset = useCallback(() => {
    if (filter === '') {
      return;
    }

    setFilter('');
  }, [filter]);
  const [count] = useState(orders.length);

  return <button onClick={onReset} type="button">{count}</button>;
}
