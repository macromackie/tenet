import { useEffect, useState } from 'react';

export function useQuery(initial: string): readonly [string, (next: string) => void] {
  const [query, setQuery] = useState(initial);

  useEffect(() => {
    document.title = query;
  }, [query]);

  return [query, setQuery];
}
