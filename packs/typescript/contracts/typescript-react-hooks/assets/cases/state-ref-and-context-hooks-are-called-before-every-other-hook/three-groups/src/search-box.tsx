import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export function SearchBox({ items }: { readonly items: readonly string[] }) {
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => items.filter((item) => item.includes(query)), [items, query]);
  const onClear = useCallback(() => setQuery(''), []);

  useEffect(() => {
    input.current?.focus();
  }, []);

  return (
    <div>
      <input onChange={(event) => setQuery(event.target.value)} ref={input} value={query} />
      <button onClick={onClear} type="button">{matches.length}</button>
    </div>
  );
}
