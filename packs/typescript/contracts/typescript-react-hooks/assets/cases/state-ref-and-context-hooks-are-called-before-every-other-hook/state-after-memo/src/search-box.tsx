import { useMemo, useRef, useState } from 'react';

export function SearchBox({ items }: { readonly items: readonly string[] }) {
  const [query, setQuery] = useState('');
  const matches = useMemo(() => items.filter((item) => item.includes(query)), [items, query]);
  const input = useRef<HTMLInputElement>(null);

  return <input onChange={(event) => setQuery(event.target.value)} placeholder={`${matches.length}`} ref={input} value={query} />;
}
