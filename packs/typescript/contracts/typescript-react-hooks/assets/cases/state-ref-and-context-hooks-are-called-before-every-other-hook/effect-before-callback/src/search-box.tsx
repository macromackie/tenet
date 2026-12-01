import { useCallback, useEffect, useState } from 'react';

export function SearchBox() {
  const [query, setQuery] = useState('');

  useEffect(() => {
    document.title = query;
  }, [query]);

  const onClear = useCallback(() => setQuery(''), []);

  return <button onClick={onClear} type="button">{query}</button>;
}
