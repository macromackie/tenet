import { useEffect, useState } from 'react';

export function ItemCount({ items }: { readonly items: readonly string[] }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    const next = items.filter((item) => item !== '').length;

    setCount(next);
  }, [items]);

  return <p>{count}</p>;
}
