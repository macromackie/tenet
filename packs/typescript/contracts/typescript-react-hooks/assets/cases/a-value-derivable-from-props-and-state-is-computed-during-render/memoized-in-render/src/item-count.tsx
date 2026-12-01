import { useMemo } from 'react';

export function ItemCount({ items }: { readonly items: readonly string[] }) {
  const count = useMemo(() => items.filter((item) => item !== '').length, [items]);

  return <p>{count}</p>;
}
