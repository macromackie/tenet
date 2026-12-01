import { useContext, useEffect } from 'react';
import { ThemeContext } from './theme.ts';
import { useQuery } from './use-query.ts';

export function SearchBox() {
  const theme = useContext(ThemeContext);
  const [query, setQuery] = useQuery('');

  useEffect(() => {
    document.body.dataset.theme = theme;
  }, [theme]);

  return <input onChange={(event) => setQuery(event.target.value)} value={query} />;
}
