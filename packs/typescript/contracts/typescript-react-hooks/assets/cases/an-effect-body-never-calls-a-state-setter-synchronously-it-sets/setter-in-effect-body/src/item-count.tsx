import { useEffect, useState } from 'react';

export function ItemCount({ items }: { readonly items: readonly string[] }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    setCount(items.length);
  }, [items]);

  return <p>{count}</p>;
}
